import createJsbsim from "@0x62/jsbsim-wasm/wasm/module";
import wasmUrl from "@0x62/jsbsim-wasm/wasm/binary?url";
import { fetchFrom } from "../files.ts";
import { geodesicDirect, geodesicInverse } from "../geo/geodesy.ts";
import { loadNavData, PRACTICE_NOTICE, requireValue, type NavData } from "../navdata/index.ts";
import { loadScenery, type Scenery } from "../scenery/index.ts";
import { FLAP_DETENTS_DEG, FUEL_LB_PER_GALLON, fetchAircraft, type AircraftSource } from "../sim/aircraft.ts";
import { headingText } from "../autopilot/selectors.ts";
import type { NavName, RadioSettings } from "../nav/radios.ts";
import { approachStart, startRadios } from "../nav/start.ts";
import type { Turbulence, Weather } from "../sim/flightModel.ts";
import type { Action } from "../sim/pilotControls.ts";
import { Session, type FlightStart, type World } from "../sim/session.ts";
import { buildWorld } from "../sim/world.ts";
import { degTrue } from "../units/angles.ts";
import { feetMsl, meters, METERS_PER_FOOT } from "../units/quantity.ts";
import {
  airspeedDial, ALTIMETER_KNOB_STEP, altimeterDial, attitudeDial, headingDial, tachometerDial, turnCoordinatorDial, verticalSpeedDial,
} from "./gauges/dials.ts";
import { Gauge } from "./gauges/gauge.ts";
import { navDial } from "./gauges/navDials.ts";
import { soundDisconnectAlert } from "./audio.ts";
import { AutopilotPanel } from "./autopilotPanel.ts";
import { IdentAudio } from "./identAudio.ts";
import { ACTION_NAMES, ACTIONS, assignKey, DEFAULT_KEYS, isTextEntry, Keyboard, keyLabel, parseKeyMap, type KeyMap } from "./keys.ts";
import { makeKnob } from "./knob.ts";
import { RadioPanel } from "./radioPanel.ts";
import { makeHoldButton, makeStick, watchForTouch } from "./touch.ts";
import type { WorldView } from "../view/worldView.ts";
import { InstructorClient } from "../instructor/client.ts";
import { buildChart } from "../instructor/chart.ts";
import { InstructorHost } from "../instructor/host.ts";
import { CHANNEL, requestSchema } from "../instructor/messages.ts";
import { create } from "./elements.ts";
import { InstructorMap } from "./instructorMap.ts";
import { mapFooter } from "./mapFooter.ts";

const AIR_START_ALTITUDE = feetMsl(3000);
const AIR_START_KT = 100;
const SCENERY = "./scenery/v1/";
const KEYS_STORAGE = "ifr-trainer.keys.v1";

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`the page has no ${type.name} "${id}"`);
  return found;
}
const button = (id: string): HTMLButtonElement => element(id, HTMLButtonElement);
const input = (id: string): HTMLInputElement => element(id, HTMLInputElement);
const select = (id: string): HTMLSelectElement => element(id, HTMLSelectElement);
const show = (id: string, value: string): void => {
  const target = document.getElementById(id);
  if (target && target.textContent !== value) target.textContent = value;
};
const message = (value: string): void => show("message", value);

// --- Data ------------------------------------------------------------------------------------------------------------

interface Loaded { readonly nav: NavData; readonly aircraft: AircraftSource; readonly world: World; readonly scenery: Scenery }
let loaded: Loaded | null = null;
let session: Session | null = null;
let begin: ((radios: RadioSettings | null) => Promise<Session>) | null = null;

const thresholds = (nav: NavData) => [...nav.airports.values()].flatMap((airport) => airport.runways.flatMap((runway) =>
  runway.ends.map((end, i) => ({ airport, end, opposite: runway.ends[i === 0 ? 1 : 0] }))));

async function load(): Promise<void> {
  const [nav, aircraft, scenery] = await Promise.all([
    loadNavData(fetchFrom("./navdata/v1/")), fetchAircraft("./aircraft/kestrel170/"), loadScenery(fetchFrom(SCENERY)),
  ]);
  loaded = { nav, aircraft, world: buildWorld(nav, scenery.ground), scenery };
  const runways = select("start-runway");
  for (const { airport, end } of thresholds(nav)) runways.add(new Option(`${airport.ident} runway ${end.ident}`, end.key));
  runways.value = "runway:KGFK/35L";
  await openWindow(loaded);
  runways.addEventListener("change", offerApproach);
  offerApproach();
  const { cycle, effectiveDate, expirationDate } = nav.manifest;
  const expired = Date.now() >= Date.parse(`${expirationDate}T09:01:00Z`);
  show("cycle", `FAA data cycle ${cycle}, valid ${effectiveDate} to ${expirationDate}${expired ? " (expired)" : ""}.`);
  const { imagery } = scenery.file;
  show("scenery-source", `Terrain: USGS 3D Elevation Program.${imagery ? ` Photographs: ${imagery.title.split(".")[0]}, retrieved ${imagery.retrievedOn}.` : " No photographs."}`);
  show("load-status", "");
  element("start-fields", HTMLDivElement).hidden = false;
  button("start").disabled = false;
}

/** The start on the localizer exists only for runways with an ILS approach. */
function offerApproach(): void {
  const kind = select("start-kind"), option = kind.querySelector<HTMLOptionElement>("option[value=approach]");
  if (!loaded || !option) return;
  option.disabled = approachStart(loaded.nav, select("start-runway").value) === null;
  if (option.disabled && option.selected) kind.value = "air";
}

/** Reads the start screen. The flight can be repeated from the result. */
function chosenStart({ nav, world }: Loaded): { start: FlightStart; weather: Weather; radios: RadioSettings } {
  const chosen = thresholds(nav).find(({ end }) => end.key === select("start-runway").value);
  if (!chosen) throw new Error("unknown runway");
  const threshold = requireValue(chosen.end.landingThreshold, "threshold");
  const { initialBearing: bearing } = geodesicInverse(threshold, requireValue(chosen.opposite.landingThreshold, "opposite threshold"));
  const position = geodesicDirect(threshold, bearing, meters(30));
  const common = { position, headingTrue: bearing }, kind = select("start-kind").value;
  const approach = kind === "approach" ? approachStart(nav, chosen.end.key) : null;
  if (kind === "approach" && !approach) throw new Error("this runway has no ILS approach");
  const localizer = chosen.airport.localizers.find((l) => l.runwayEnd === chosen.end.key)?.ident ?? null;
  return {
    radios: startRadios(world.stations, approach?.position ?? position, localizer),
    start: kind === "ground"
      ? { ...common, kind: "ground" }
      : approach
        ? { kind: "air", position: approach.position, headingTrue: approach.courseTrue, altitude: approach.altitude, calibratedKt: AIR_START_KT }
        : { ...common, kind: "air", altitude: AIR_START_ALTITUDE, calibratedKt: AIR_START_KT },
    weather: {
      windFromTrue: degTrue(input("wind-from").valueAsNumber), windKt: input("wind-speed").valueAsNumber,
      turbulence: select("turbulence").value as Turbulence, altimeterSettingInHg: input("qnh").valueAsNumber,
    },
  };
}

// --- Window ----------------------------------------------------------------------------------------------------------

let view: WorldView | null = null;
/** Without WebGL, or when a file is damaged, the flight goes on without a view, as in cloud. */
async function openWindow({ nav, scenery }: Loaded): Promise<void> {
  try {
    const { WorldView } = await import("../view/worldView.ts");
    view = new WorldView(element("view", HTMLCanvasElement), scenery, nav.airports.values(), fetchFrom(SCENERY), {
      // Phones have little memory, and close pages that use too much.
      ...(matchMedia("(pointer: coarse)").matches && { largestPhotographPixels: 512 }),
    });
  } catch (error) {
    console.error(error);
    element("view-message", HTMLParagraphElement).hidden = false;
    show("view-message", "This browser cannot show the view outside: it needs WebGL 2. The instruments work without it.");
  }
}
button("outside").addEventListener("click", () => {
  const open = element("app", HTMLDivElement).classList.toggle("outside");
  button("outside").setAttribute("aria-pressed", String(open));
});

// --- Instructor's map ------------------------------------------------------------------------------------------------

const host = new InstructorHost(crypto.randomUUID(), {
  session: () => session, setPaused, variationAt: (at) => loaded!.world.variationAt(at), hidden: () => document.visibilityState === "hidden",
});
const channel = new BroadcastChannel(CHANNEL);
host.connect((report) => channel.postMessage(report));
channel.addEventListener("message", ({ data }) => {
  const request = requestSchema.safeParse(data);
  if (request.success) host.receive(request.data, performance.now());
});
const mapClient = new InstructorClient((request) => host.receive(request, performance.now()));
host.connect((report) => mapClient.receive(report, performance.now()));

/** The map in this page. The flight goes on below it. */
let map: InstructorMap | null = null;
function showMap(open: boolean): void {
  if (!loaded) return;
  const place = element("map", HTMLDivElement);
  if (open && !map) {
    const own = create("button", "own-window", "Open in its own window"), hint = create("p", "source");
    own.addEventListener("click", () => {
      if (window.open("./instructor.html", "ifr-trainer-instructor", "popup,width=1200,height=800")) showMap(false);
      else hint.textContent = "The browser has blocked the window. Allow it for this page, or open instructor.html yourself.";
    });
    // Pages inside another page may usually not open windows.
    if (window !== window.top) { own.hidden = true; hint.textContent = "For a second window, open the progress page once more and choose \u201CInstructor map\u201D there."; }
    map = new InstructorMap(buildChart(loaded.nav, loaded.world.stations), loaded.scenery.file, fetchFrom(SCENERY), mapClient, [own, hint, ...mapFooter(loaded.nav, loaded.scenery.file)]);
    place.append(map.element);
  }
  place.hidden = !open;
  button("map-button").setAttribute("aria-pressed", String(open));
}
const mapShown = (): boolean => !element("map", HTMLDivElement).hidden;
button("map-button").addEventListener("click", () => showMap(!mapShown()));

// --- Flight ----------------------------------------------------------------------------------------------------------

/** @param radios settings to keep, or null for those that belong to the start. */
async function startFlight(radios: RadioSettings | null): Promise<void> {
  if (!begin) return;
  try {
    const next = await begin(radios);
    session?.end();
    session = next;
    autopilotPanel.reset();
    keyboard.held.clear();
    element("app", HTMLDivElement).hidden = false;
    element("start-dialog", HTMLDialogElement).close();
    message("");
    button("pause").textContent = "Pause";
  } catch (error) {
    show("load-status", `The flight could not start: ${error instanceof Error ? error.message : String(error)}.`);
  }
}

function setPaused(paused: boolean): void {
  if (!session || session.status === "crashed") return;
  session.setPaused(paused);
  button("pause").textContent = paused ? "Resume" : "Pause";
  message(paused ? "Paused" : "");
}

function pressed(action: Action): void {
  if (!session) return;
  if (action === "map") showMap(!mapShown());
  if (action === "pause") setPaused(session.status === "running");
  if (session.status !== "running") return;
  if (action === "flapsUp") session.controls.moveFlaps(-1);
  if (action === "flapsDown") session.controls.moveFlaps(1);
  if (action === "autopilotDisconnect") session.autopilot.disconnect();
}

const savedKeys = (): string | null => { try { return localStorage.getItem(KEYS_STORAGE); } catch { return null; } };
const keyboard = new Keyboard(parseKeyMap(savedKeys()), pressed);
keyboard.attach(window, () => session !== null && document.querySelector("dialog[open]") === null);

// --- Panel -----------------------------------------------------------------------------------------------------------

const canvas = (id: string): HTMLCanvasElement => element(id, HTMLCanvasElement);
const sixPack = [
  new Gauge(canvas("airspeed"), airspeedDial), new Gauge(canvas("altimeter"), altimeterDial),
  new Gauge(canvas("turn"), turnCoordinatorDial), new Gauge(canvas("vertical"), verticalSpeedDial),
];
const attitude = new Gauge(canvas("attitude"), attitudeDial), heading = new Gauge(canvas("heading"), headingDial);
const tachometer = new Gauge(canvas("tachometer"), tachometerDial);
const navIndicators = {
  nav1: new Gauge(canvas("nav1-indicator"), navDial("NAV 1", true)), nav2: new Gauge(canvas("nav2-indicator"), navDial("NAV 2", false)),
};
const radioPanel = new RadioPanel(() => session?.radios ?? null);
const autopilotPanel = new AutopilotPanel(() => session?.autopilot ?? null, keyboard.held);
element("gauges", HTMLDivElement).append(...radioPanel.elements, autopilotPanel.element);
const identAudio = new IdentAudio();
const SILENT: ReadonlySet<NavName> = new Set();

makeKnob(button("setting-knob"), (detents) => {
  if (session) session.sixPack.setAltimeter(session.sixPack.read().altimeterSettingInHg + detents * ALTIMETER_KNOB_STEP);
});
makeKnob(button("obs1-knob"), (detents) => session?.radios.nav1.turnObs(detents));
makeKnob(button("obs2-knob"), (detents) => session?.radios.nav2.turnObs(detents));
makeKnob(button("heading-knob"), (detents) => session?.sixPack.turnHeadingCard(detents));
makeKnob(button("bug-knob"), (detents) => session?.autopilot.setHeadingBug(session.autopilot.headingBug + detents));
button("touch-disconnect").addEventListener("click", () => pressed("autopilotDisconnect"));

for (const [id, lever] of [["throttle", "throttle"], ["touch-throttle", "throttle"], ["mixture", "mixture"], ["trim", "pitchTrim"]] as const) {
  input(id).addEventListener("input", () => {
    // Trimming by hand disconnects the autopilot, with this wheel as with the switch.
    if (lever === "pitchTrim" && !keyboard.held.has("controlWheelSteering")) session?.autopilot.disconnect();
    session?.controls.set({ [lever]: input(id).valueAsNumber });
  });
}
const flapButtons = FLAP_DETENTS_DEG.map((deg) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = String(deg);
  b.addEventListener("click", () => session?.controls.set({ flapsDeg: deg }));
  return b;
});
element("flap-buttons", HTMLDivElement).append(...flapButtons);
// Keys must keep flying the aircraft after a click on the panel.
element("app", HTMLDivElement).addEventListener("pointerup", () => {
  setTimeout(() => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && !isTextEntry(focused)) focused.blur();
  });
});

watchForTouch(() => document.documentElement.classList.add("touch"));
makeStick(element("stick", HTMLDivElement), (stick) => { if (session) session.controls.stick = stick; });
for (const [id, action] of [
  ["touch-rudder-left", "rudderLeft"], ["touch-rudder-right", "rudderRight"], ["touch-brakes", "brakes"],
  ["touch-trim-down", "trimNoseDown"], ["touch-trim-up", "trimNoseUp"],
] as const) makeHoldButton(button(id), keyboard.held, action);
element("touch", HTMLDivElement).addEventListener("contextmenu", (event) => event.preventDefault());

const twoDigits = (n: number): string => String(Math.floor(n)).padStart(2, "0");
let describedAt = 0;

function draw(now: number, s: Session): void {
  const r = s.instruments(), { sensors, timeSec } = s.state, c = s.controls.current;
  for (const gauge of sixPack) gauge.draw(r);
  attitude.draw({ ...r, bars: s.autopilot.annunciations.bars });
  heading.draw({ ...r, headingBug: s.autopilot.headingBug });
  tachometer.draw(sensors.engineRpm);
  for (const name of ["nav1", "nav2"] as const) {
    const { reading, settings } = s.radios[name];
    navIndicators[name].draw({ reading, obs: settings.obs });
  }
  radioPanel.draw();
  autopilotPanel.draw(now, soundDisconnectAlert);
  show("compass", r.compass === null ? "---" : String(Math.round(r.compass) || 360).padStart(3, "0"));
  show("clock", `${twoDigits(timeSec / 3600)}:${twoDigits((timeSec / 60) % 60)}:${twoDigits(timeSec % 60)}`);
  for (const [id, value] of [["throttle", c.throttle], ["touch-throttle", c.throttle], ["mixture", c.mixture], ["trim", c.pitchTrim]] as const) {
    if (document.activeElement !== input(id) || keyboard.held.size) input(id).valueAsNumber = value;
  }
  show("throttle-value", `${Math.round(c.throttle * 100)}%`);
  show("mixture-value", `${Math.round(c.mixture * 100)}%`);
  const trim = Math.round(c.pitchTrim * 100);
  show("trim-value", trim === 0 ? "0" : `${Math.abs(trim)} ${trim > 0 ? "nose up" : "nose down"}`);
  show("flap-value", `${Math.round(sensors.flapsDeg)}°`);
  flapButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(FLAP_DETENTS_DEG[i] === c.flapsDeg)));
  show("fuel-left", (sensors.fuelLeftLb / FUEL_LB_PER_GALLON).toFixed(0));
  show("fuel-right", (sensors.fuelRightLb / FUEL_LB_PER_GALLON).toFixed(0));
  // The dot shows the yoke as the pilot sees it: pulling moves it down, toward the pilot.
  document.getElementById("yoke-dot")?.setAttribute("transform", `translate(${c.yokeRoll * 50} ${c.yokePitch * 50})`);
  document.getElementById("rudder-dot")?.setAttribute("transform", `translate(${c.rudder * 50} 0)`);
  document.getElementById("brake-light")?.classList.toggle("on", c.brakes > 0.5);
  if (now - describedAt > 500) {
    describedAt = now;
    const say = (id: string, value: string): void => canvas(id).setAttribute("aria-label", value);
    say("airspeed", `Airspeed ${r.airspeedKt.toFixed(0)} knots`);
    say("attitude", `Attitude pitch ${Math.round(r.pitchDeg) + 0}, bank ${Math.round(r.rollDeg) + 0} degrees`);
    say("altimeter", `Altitude ${r.altitudeFt.toFixed(0)} feet, setting ${r.altimeterSettingInHg.toFixed(2)}`);
    say("turn", `Turn rate ${r.turnRateDegSec.toFixed(1)} degrees per second, ball ${r.ballDeg.toFixed(0)}`);
    say("heading", `Heading ${r.headingIndicated.toFixed(0)} degrees, bug ${headingText(s.autopilot.headingBug)}`);
    say("vertical", `Vertical speed ${r.verticalSpeedFpm.toFixed(0)} feet per minute`);
    for (const name of ["nav1", "nav2"] as const) {
      const { reading: n, settings } = s.radios[name], dots = (v: number, plus: string, minus: string): string => `${Math.abs(v * 5).toFixed(1)} dots ${v < 0 ? minus : plus}`;
      say(`${name}-indicator`, `${name === "nav1" ? "NAV 1" : "NAV 2"} course ${settings.obs.toFixed(0)}, `
        + (n.navFlag ? "NAV flag" : `needle ${dots(n.lateral, "right", "left")}${n.toFrom ? `, ${n.toFrom}` : ""}`)
        + (name === "nav2" ? "" : n.glideslopeFlag ? ", glideslope flag" : `, glideslope ${dots(n.vertical, "up", "down")}`));
    }
    say("tachometer", `Engine ${sensors.engineRpm.toFixed(0)} RPM`);
  }
}

let previous: number | null = null;
function frame(now: number): void {
  if (session) {
    try {
      session.advance(previous === null ? 0 : (now - previous) / 1000, keyboard.held);
      draw(now, session);
      if (view && !mapShown() && element("app", HTMLDivElement).classList.contains("outside")) {
        const { position, altitude, headingTrue, pitchDeg, rollDeg, timeSec } = session.drawn();
        view.draw({ position, heightM: altitude * METERS_PER_FOOT, headingTrueDeg: headingTrue, pitchDeg, rollDeg }, timeSec);
      }
      identAudio.update(session.radios, session.status === "running" ? radioPanel.listening : SILENT);
      if (session.status === "crashed") message("The aircraft struck the ground. Reset the flight or start a new one.");
    } catch (error) {
      session = null;
      message(`The simulation stopped: ${error instanceof Error ? error.message : String(error)}. Reset the flight.`);
    }
  }
  previous = now;
  host.update(now);
  if (map && mapShown()) map.draw(now);
  requestAnimationFrame(frame);
}

// --- Dialogs ---------------------------------------------------------------------------------------------------------

const startDialog = element("start-dialog", HTMLDialogElement), keysDialog = element("keys-dialog", HTMLDialogElement);
show("notice", PRACTICE_NOTICE);
startDialog.addEventListener("cancel", (event) => { if (!session) event.preventDefault(); });
element("start-form", HTMLFormElement).addEventListener("submit", (event) => {
  event.preventDefault();
  if (!loaded) return;
  const { aircraft, world } = loaded, { start, weather, radios } = chosenStart(loaded);
  // A new seed gives new turbulence on every flight.
  begin = (kept) => Session.begin({ wasmUrl, module: createJsbsim }, aircraft, start, weather, world, kept ?? radios, 1 + Math.floor(Math.random() * 1e6));
  void startFlight(null);
});
button("pause").addEventListener("click", () => setPaused(session?.status === "running"));
button("reset").addEventListener("click", () => void startFlight(session?.radios.settings ?? null));
button("new").addEventListener("click", () => { setPaused(true); startDialog.showModal(); });

let waiting: Action | null = null;
function saveKeys(map: KeyMap): void {
  keyboard.map = map;
  try { localStorage.setItem(KEYS_STORAGE, JSON.stringify(map)); } catch { /* the keys still work until the page is closed */ }
}
/** Rebuilds the list. The button of `focused` gets the focus, because a removed button loses it, and key presses with it. */
function listKeys(focused: Action | null = null): void {
  element("key-list", HTMLUListElement).replaceChildren(...ACTIONS.map((action) => {
    const item = document.createElement("li"), b = document.createElement("button");
    b.type = "button";
    b.textContent = waiting === action ? "Press a key" : keyLabel(keyboard.map[action]);
    b.classList.toggle("waiting", waiting === action);
    b.setAttribute("aria-label", `${ACTION_NAMES[action]}: ${b.textContent}`);
    b.addEventListener("click", () => { waiting = action; listKeys(action); });
    item.append(ACTION_NAMES[action], b);
    return item;
  }));
  if (focused) element("key-list", HTMLUListElement).querySelectorAll("button")[ACTIONS.indexOf(focused)]?.focus();
}
keysDialog.addEventListener("keydown", (event) => {
  if (!waiting) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.code !== "Escape" && event.code !== "Tab") saveKeys(assignKey(keyboard.map, waiting, event.code));
  const assigned = waiting;
  waiting = null;
  listKeys(assigned);
});
keysDialog.addEventListener("close", () => { waiting = null; });
button("keys").addEventListener("click", () => { setPaused(true); listKeys(); keysDialog.showModal(); });
button("keys-default").addEventListener("click", () => { saveKeys(DEFAULT_KEYS); listKeys(); });
button("keys-close").addEventListener("click", () => keysDialog.close());

startDialog.showModal();
load().catch((error: unknown) => show("load-status", `Loading failed: ${error instanceof Error ? error.message : String(error)}. Reload the page.`));
requestAnimationFrame(frame);
