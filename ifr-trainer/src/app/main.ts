import createJsbsim from "@0x62/jsbsim-wasm/wasm/module";
import wasmUrl from "@0x62/jsbsim-wasm/wasm/binary?url";
import { fetchFrom } from "../files.ts";
import { geodesicDirect, geodesicInverse } from "../geo/geodesy.ts";
import { loadNavData, PRACTICE_NOTICE, requireValue, type NavData } from "../navdata/index.ts";
import { loadScenery, type Scenery } from "../scenery/index.ts";
import { fetchAircraft, type AircraftSource } from "../sim/aircraft.ts";
import type { NavName, RadioSettings } from "../nav/radios.ts";
import { approachStart, startRadios } from "../nav/start.ts";
import type { Turbulence, Weather } from "../sim/flightModel.ts";
import type { Action, Stick } from "../sim/pilotControls.ts";
import { Session, type FlightStart, type World } from "../sim/session.ts";
import { buildWorld } from "../sim/world.ts";
import { degTrue } from "../units/angles.ts";
import { feetMsl, meters, METERS_PER_FOOT } from "../units/quantity.ts";
import { Annunciator } from "../cockpit/annunciator.ts";
import { panelControls } from "../cockpit/controls.ts";
import { layoutOf } from "../cockpit/layout.ts";
import { gaugeValues, stackReading } from "../cockpit/reading.ts";
import { soundDisconnectAlert } from "./audio.ts";
import { CockpitPanel } from "./cockpitPanel.ts";
import { button, create, element, input, select, show } from "./elements.ts";
import { FlatPanel } from "./flatPanel.ts";
import { PanelChoice } from "./panelChoice.ts";
import { IdentAudio } from "./identAudio.ts";
import { ACTION_NAMES, ACTIONS, assignKey, COCKPIT_ACTIONS, DEFAULT_KEYS, isTextEntry, Keyboard, keyLabel, parseKeyMap, type KeyMap } from "./keys.ts";
import { makeHoldButton, makeStick, watchForTouch } from "./touch.ts";
import type { WorldView } from "../view/worldView.ts";
import { InstructorClient } from "../instructor/client.ts";
import { buildChart } from "../instructor/chart.ts";
import { InstructorHost } from "../instructor/host.ts";
import { CHANNEL, requestSchema } from "../instructor/messages.ts";
import { InstructorMap } from "./instructorMap.ts";
import { mapFooter } from "./mapFooter.ts";

const AIR_START_ALTITUDE = feetMsl(3000);
const AIR_START_KT = 100;
const SCENERY = "./scenery/v1/";
const KEYS_STORAGE = "ifr-trainer.keys.v1", PANEL_STORAGE = "ifr-trainer.panel.v1";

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
    const [{ WorldView }, { loadModel, MODEL_FOLDER }] = await Promise.all([import("../view/worldView.ts"), import("../view/cockpit/modelFile.ts")]);
    // Without the cabin there is no 3D cockpit, but the 2D panel and the view outside do not need it.
    const cabin = await loadModel(fetchFrom(`./${MODEL_FOLDER}`)).catch((error: unknown) => { console.error(error); return null; });
    view = new WorldView(element("view", HTMLCanvasElement), scenery, nav.airports.values(), fetchFrom(SCENERY), cabin, {
      // Phones have little memory, and close pages that use too much. Their graphics are too slow for the shadows of the sun.
      ...(matchMedia("(pointer: coarse)").matches && { largestPhotographPixels: 512, sunlit: false }),
    });
  } catch (error) {
    console.error(error);
    element("view-message", HTMLParagraphElement).hidden = false;
    show("view-message", "This browser cannot show the view outside or the 3D cockpit: they need WebGL 2. The instruments work without it.");
  }
  const possible = view?.hasCockpit ?? false;
  button("cockpit-button").disabled = !possible;
  if (view && !possible) button("cockpit-button").title = "The 3D cockpit could not be loaded. Load the page again to try once more.";
  show3d(possible && chosenPanel() === "3d");
}
button("outside").addEventListener("click", () => {
  const open = element("app", HTMLDivElement).classList.toggle("outside");
  button("outside").setAttribute("aria-pressed", String(open));
});

// --- 2D panel or 3D cockpit ------------------------------------------------------------------------------------------

const app = element("app", HTMLDivElement);
const is3d = (): boolean => app.classList.contains("cockpit");
/** The last choice of the user. Without one: 3D on computers, 2D on phones, where the parts of a 3D panel are small for a finger. */
function chosenPanel(): string {
  try {
    const saved = localStorage.getItem(PANEL_STORAGE);
    if (saved) return saved;
  } catch { /* nothing can be saved here */ }
  return matchMedia("(pointer: coarse)").matches ? "2d" : "3d";
}
function show3d(on: boolean): void {
  try {
    if (on) void view?.cockpit; // It is built now, and not in the middle of the flight.
  } catch (error) {
    console.error(error);
    message("The 3D cockpit does not work in this browser. The 2D panel does.");
    on = false;
  }
  app.classList.toggle("cockpit", on);
  button("cockpit-button").setAttribute("aria-pressed", String(on));
  element("view", HTMLCanvasElement).setAttribute("aria-label", on ? "3D cockpit with the view outside. The 2D panel has the same instruments and controls for keyboards and screen readers." : "View through the windshield");
  // The yoke indicator is needed with either panel.
  (on ? element("window", HTMLDivElement) : app.querySelector("aside")!).append(element("yoke", HTMLDivElement));
  if (!on) cockpitPanel.release();
}
button("cockpit-button").addEventListener("click", () => {
  show3d(!is3d());
  try { localStorage.setItem(PANEL_STORAGE, is3d() ? "3d" : "2d"); } catch { /* the choice holds until the page is closed */ }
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
    annunciator.reset();
    cockpitPanel.release();
    keyboard.held.clear();
    app.hidden = false;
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
  if (action === "view") cockpitPanel.nextView();
  if (session.status !== "running") return;
  if (action === "flapsUp") session.controls.moveFlaps(-1);
  if (action === "flapsDown") session.controls.moveFlaps(1);
  if (action === "autopilotDisconnect") session.autopilot.disconnect();
}

const savedKeys = (): string | null => { try { return localStorage.getItem(KEYS_STORAGE); } catch { return null; } };
const keyboard = new Keyboard(parseKeyMap(savedKeys()), pressed);
keyboard.attach(window, (action) => session !== null && document.querySelector("dialog[open]") === null && (is3d() || !COCKPIT_ACTIONS.has(action)));

// --- Panel -----------------------------------------------------------------------------------------------------------

const listening = new Set<NavName>();
const controls = panelControls(() => session, keyboard.held, listening), annunciator = new Annunciator(soundDisconnectAlert);
const flatPanel = new FlatPanel(controls, keyboard.held);
const cockpitPanel = new CockpitPanel(element("view", HTMLCanvasElement), element("views", HTMLDivElement), controls, keyboard.held, (stick) => moveYoke(stick), () => (is3d() && view ? view.cockpit : null));
const identAudio = new IdentAudio();
const SILENT: ReadonlySet<NavName> = new Set();
button("touch-disconnect").addEventListener("click", controls.buttons.disconnect.press);
// Keys must keep flying the aircraft after a click on the panel.
app.addEventListener("pointerup", () => {
  setTimeout(() => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && !isTextEntry(focused)) focused.blur();
  });
});

watchForTouch(() => document.documentElement.classList.add("touch"));
const moveYoke = (stick: Stick | null): void => { if (session) session.controls.stick = stick; };
const part = (id: string): SVGElement => { const e = document.getElementById(id); if (!(e instanceof SVGElement)) throw new Error(`the page has no drawing "${id}"`); return e; };
makeStick(element("stick", HTMLDivElement), moveYoke);
// The yoke indicator also flies the aircraft: with the mouse, every control of the cockpit can be used.
makeStick(part("yoke-pad"), moveYoke, 0.5);
makeHoldButton(part("rudder-left"), keyboard.held, "rudderLeft");
makeHoldButton(part("rudder-right"), keyboard.held, "rudderRight");
makeHoldButton(button("brake-light"), keyboard.held, "brakes");
for (const [id, action] of [
  ["touch-rudder-left", "rudderLeft"], ["touch-rudder-right", "rudderRight"], ["touch-brakes", "brakes"],
  ["touch-trim-down", "trimNoseDown"], ["touch-trim-up", "trimNoseUp"],
] as const) makeHoldButton(button(id), keyboard.held, action);
element("touch", HTMLDivElement).addEventListener("contextmenu", (event) => event.preventDefault());

const twoDigits = (n: number): string => String(Math.floor(n)).padStart(2, "0");
/** Draws whichever panel is chosen, and the view outside. */
function draw(now: number, dtSec: number, s: Session): void {
  const { timeSec } = s.state, lights = annunciator.update(s.autopilot, now), three = is3d();
  show("clock", `${twoDigits(timeSec / 3600)}:${twoDigits((timeSec / 60) % 60)}:${twoDigits(timeSec % 60)}`);
  flatPanel.drawAlways(s);
  const gauges = gaugeValues(s), stack = stackReading(s, lights, listening, cockpitPanel.pressed);
  if (!three) flatPanel.draw(now, s, gauges, stack, lights);
  if (!view || mapShown() || !(three || app.classList.contains("outside"))) return;
  const drawn = s.drawn(), { position, altitude, headingTrue, pitchDeg, rollDeg } = drawn;
  const head = three ? cockpitPanel.update({ gauges, layout: layoutOf(s.panel), stack, controls: s.controls.current, flapsDeg: s.state.sensors.flapsDeg, timeSec: s.state.timeSec }, dtSec, view.viewport) : null;
  view.draw({ position, heightM: altitude * METERS_PER_FOOT, headingTrueDeg: headingTrue, pitchDeg, rollDeg }, drawn.timeSec, head);
}

let previous: number | null = null;
function frame(now: number): void {
  if (session) {
    const elapsedSec = previous === null ? 0 : (now - previous) / 1000;
    try {
      session.advance(elapsedSec, keyboard.held);
      draw(now, elapsedSec, session);
      identAudio.update(session.radios, session.status === "running" ? listening : SILENT);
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

const panelChoice = new PanelChoice(element("instruments", HTMLFieldSetElement));
const startDialog = element("start-dialog", HTMLDialogElement), keysDialog = element("keys-dialog", HTMLDialogElement);
show("notice", PRACTICE_NOTICE);
startDialog.addEventListener("cancel", (event) => { if (!session) event.preventDefault(); });
element("start-form", HTMLFormElement).addEventListener("submit", (event) => {
  event.preventDefault();
  if (!loaded) return;
  const { aircraft, world } = loaded, { start, weather, radios } = chosenStart(loaded), { panel } = panelChoice;
  // A new seed gives new turbulence on every flight.
  begin = (kept) => Session.begin({ wasmUrl, module: createJsbsim }, aircraft, start, weather, world, kept ?? radios, 1 + Math.floor(Math.random() * 1e6), panel);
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
