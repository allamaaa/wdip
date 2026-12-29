import createJsbsim from "@0x62/jsbsim-wasm/wasm/module";
import wasmUrl from "@0x62/jsbsim-wasm/wasm/binary?url";
import { geodesicDirect, geodesicInverse, type LatLon } from "../geo/geodesy.ts";
import { fetchFrom, loadNavData, PRACTICE_NOTICE, requireValue, type NavData } from "../navdata/index.ts";
import { variationModel } from "../navdata/variation.ts";
import { FLAP_DETENTS_DEG, FUEL_LB_PER_GALLON, fetchAircraft, type AircraftSource } from "../sim/aircraft.ts";
import type { Start, Turbulence, Weather } from "../sim/flightModel.ts";
import type { Action } from "../sim/pilotControls.ts";
import { Session } from "../sim/session.ts";
import { degTrue, type VariationEastDeg } from "../units/angles.ts";
import { feetMsl, meters } from "../units/quantity.ts";
import {
  airspeedDial, ALTIMETER_KNOB_STEP, altimeterDial, attitudeDial, headingDial, tachometerDial, turnCoordinatorDial, verticalSpeedDial,
} from "./gauges/dials.ts";
import { Gauge } from "./gauges/gauge.ts";
import { ACTION_NAMES, ACTIONS, assignKey, DEFAULT_KEYS, Keyboard, keyLabel, parseKeyMap, type KeyMap } from "./keys.ts";
import { makeKnob } from "./knob.ts";

const AIR_START_ALTITUDE = feetMsl(3000);
const AIR_START_KT = 100;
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

interface Loaded { readonly nav: NavData; readonly aircraft: AircraftSource; readonly variationAt: (at: LatLon) => VariationEastDeg }
let loaded: Loaded | null = null;
let session: Session | null = null;
let begin: (() => Promise<Session>) | null = null;

const thresholds = (nav: NavData) => [...nav.airports.values()].flatMap((airport) => airport.runways.flatMap((runway) =>
  runway.ends.map((end, i) => ({ airport, end, opposite: runway.ends[i === 0 ? 1 : 0] }))));

async function load(): Promise<void> {
  const [nav, aircraft] = await Promise.all([loadNavData(fetchFrom("./navdata/v1/")), fetchAircraft("./aircraft/kestrel170/")]);
  loaded = { nav, aircraft, variationAt: variationModel(nav.waypoints) };
  const runways = select("start-runway");
  for (const { airport, end } of thresholds(nav)) runways.add(new Option(`${airport.ident} runway ${end.ident}`, end.key));
  runways.value = "runway:KGFK/35L";
  const { cycle, effectiveDate, expirationDate } = nav.manifest;
  const expired = Date.now() >= Date.parse(`${expirationDate}T09:01:00Z`);
  show("cycle", `FAA data cycle ${cycle}, valid ${effectiveDate} to ${expirationDate}${expired ? " (expired)" : ""}.`);
  show("load-status", "");
  element("start-fields", HTMLDivElement).hidden = false;
  button("start").disabled = false;
}

/** Reads the start screen. The flight can be repeated from the result. */
function chosenStart({ nav }: Loaded): { start: Start; weather: Weather } {
  const chosen = thresholds(nav).find(({ end }) => end.key === select("start-runway").value);
  if (!chosen) throw new Error("unknown runway");
  const threshold = requireValue(chosen.end.landingThreshold, "threshold");
  const { initialBearing: bearing } = geodesicInverse(threshold, requireValue(chosen.opposite.landingThreshold, "opposite threshold"));
  const groundElevation = feetMsl(requireValue(chosen.end.thresholdElevationFtMsl, "threshold elevation"));
  const position = geodesicDirect(threshold, bearing, meters(30));
  const common = { position, headingTrue: bearing, groundElevation };
  return {
    start: select("start-kind").value === "ground"
      ? { ...common, kind: "ground" }
      : { ...common, kind: "air", altitude: AIR_START_ALTITUDE, calibratedKt: AIR_START_KT },
    weather: {
      windFromTrue: degTrue(input("wind-from").valueAsNumber), windKt: input("wind-speed").valueAsNumber,
      turbulence: select("turbulence").value as Turbulence, altimeterSettingInHg: input("qnh").valueAsNumber,
    },
  };
}

// --- Flight ----------------------------------------------------------------------------------------------------------

async function startFlight(): Promise<void> {
  if (!begin) return;
  try {
    const next = await begin();
    session?.end();
    session = next;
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
  if (action === "pause") setPaused(session.status === "running");
  if (session.status !== "running") return;
  if (action === "flapsUp") session.controls.moveFlaps(-1);
  if (action === "flapsDown") session.controls.moveFlaps(1);
}

const savedKeys = (): string | null => { try { return localStorage.getItem(KEYS_STORAGE); } catch { return null; } };
const keyboard = new Keyboard(parseKeyMap(savedKeys()), pressed);
keyboard.attach(window, () => session !== null && document.querySelector("dialog[open]") === null);

// --- Panel -----------------------------------------------------------------------------------------------------------

const canvas = (id: string): HTMLCanvasElement => element(id, HTMLCanvasElement);
const sixPack = [
  new Gauge(canvas("airspeed"), airspeedDial), new Gauge(canvas("attitude"), attitudeDial), new Gauge(canvas("altimeter"), altimeterDial),
  new Gauge(canvas("turn"), turnCoordinatorDial), new Gauge(canvas("heading"), headingDial), new Gauge(canvas("vertical"), verticalSpeedDial),
];
const tachometer = new Gauge(canvas("tachometer"), tachometerDial);

makeKnob(button("setting-knob"), (detents) => {
  if (session) session.sixPack.setAltimeter(session.sixPack.read().altimeterSettingInHg + detents * ALTIMETER_KNOB_STEP);
});
makeKnob(button("heading-knob"), (detents) => session?.sixPack.turnHeadingCard(detents));

for (const [id, lever] of [["throttle", "throttle"], ["mixture", "mixture"], ["trim", "pitchTrim"]] as const) {
  input(id).addEventListener("input", () => session?.controls.set({ [lever]: input(id).valueAsNumber }));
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
  setTimeout(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
});

const twoDigits = (n: number): string => String(Math.floor(n)).padStart(2, "0");
let describedAt = 0;

function draw(now: number, s: Session): void {
  const r = s.instruments(), { sensors, timeSec } = s.state, c = s.controls.current;
  for (const gauge of sixPack) gauge.draw(r);
  tachometer.draw(sensors.engineRpm);
  show("compass", r.compass === null ? "---" : String(Math.round(r.compass) || 360).padStart(3, "0"));
  show("clock", `${twoDigits(timeSec / 3600)}:${twoDigits((timeSec / 60) % 60)}:${twoDigits(timeSec % 60)}`);
  for (const [id, value] of [["throttle", c.throttle], ["mixture", c.mixture], ["trim", c.pitchTrim]] as const) {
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
    say("heading", `Heading ${r.headingIndicated.toFixed(0)} degrees`);
    say("vertical", `Vertical speed ${r.verticalSpeedFpm.toFixed(0)} feet per minute`);
    say("tachometer", `Engine ${sensors.engineRpm.toFixed(0)} RPM`);
  }
}

let previous: number | null = null;
function frame(now: number): void {
  if (session) {
    try {
      session.advance(previous === null ? 0 : (now - previous) / 1000, keyboard.held);
      draw(now, session);
      if (session.status === "crashed") message("The aircraft struck the ground. Reset the flight or start a new one.");
    } catch (error) {
      session = null;
      message(`The simulation stopped: ${error instanceof Error ? error.message : String(error)}. Reset the flight.`);
    }
  }
  previous = now;
  requestAnimationFrame(frame);
}

// --- Dialogs ---------------------------------------------------------------------------------------------------------

const startDialog = element("start-dialog", HTMLDialogElement), keysDialog = element("keys-dialog", HTMLDialogElement);
show("notice", PRACTICE_NOTICE);
startDialog.addEventListener("cancel", (event) => { if (!session) event.preventDefault(); });
element("start-form", HTMLFormElement).addEventListener("submit", (event) => {
  event.preventDefault();
  if (!loaded) return;
  const { aircraft, variationAt } = loaded, { start, weather } = chosenStart(loaded);
  // A new seed gives new turbulence on every flight.
  begin = () => Session.begin({ wasmUrl, module: createJsbsim }, aircraft, start, weather, variationAt, 1 + Math.floor(Math.random() * 1e6));
  void startFlight();
});
button("pause").addEventListener("click", () => setPaused(session?.status === "running"));
button("reset").addEventListener("click", () => void startFlight());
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
