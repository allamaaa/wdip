/**
 * Everything that the pilot can operate on the panel, and what it does. The 2D panel and the 3D cockpit both use these functions, so that
 * a knob does the same in either.
 */
import type { AutopilotButton } from "../autopilot/autopilot.ts";
import { altitudeText, parseAltitude } from "../autopilot/selectors.ts";
import type { NavName, Tuned } from "../nav/radios.ts";
import { COM_BAND, frequencyText, NAV_BAND, parseFrequency, turnKilohertz, turnMegahertz, type Band } from "../nav/tuning.ts";
import { FLAP_DETENTS_DEG } from "../sim/aircraft.ts";
import type { Action } from "../sim/pilotControls.ts";
import type { Session } from "../sim/session.ts";

export type RadioName = NavName | "com";
export type KnobId =
  | "altimeterSetting" | "headingCard" | "headingBug" | "hsi.course" | "altitudeOuter" | "altitudeInner"
  | `${NavName}.obs` | `${RadioName}.outer` | `${RadioName}.inner`;
export type ButtonId = `${RadioName}.swap` | `${NavName}.ident` | `source.${NavName}` | `autopilot.${AutopilotButton}` | "disconnect" | "timerStart" | "timerReset";
/** Buttons that work only while they are held. */
export type HoldId = "steering";
export type LeverId = "throttle" | "mixture" | "trim" | "flaps";
export type EntryId = `${RadioName}.standby` | "altitude";
export type ControlId = KnobId | ButtonId | HoldId | LeverId | EntryId;

export interface Knob {
  readonly label: string;
  /** Moves by whole degrees. Turned quickly, it takes larger steps, so that half a circle is one movement of the hand. */
  readonly quick: boolean;
  turn(detents: number): void;
}
export interface Button { readonly label: string; press(): void }
export interface Hold { readonly label: string; readonly action: Action }
export interface Lever {
  readonly label: string;
  /** From 0 to 1: idle to full, lean to rich, flaps down to up, nose up to nose down. */
  position(): number;
  /** The position in words. */
  shown(): string;
  moveTo(position: number): void;
  /** One notch of the mouse wheel. */
  step(notches: number): void;
}
export interface Entry {
  readonly label: string;
  readonly maxLength: number;
  /** The present value, or null without a flight. */
  shown(): string | null;
  /** Uses the typed text. Returns false, and changes nothing, if it is not valid. */
  enter(text: string): boolean;
}
export interface PanelControls {
  readonly knobs: Readonly<Record<KnobId, Knob>>;
  readonly buttons: Readonly<Record<ButtonId, Button>>;
  readonly holds: Readonly<Record<HoldId, Hold>>;
  readonly levers: Readonly<Record<LeverId, Lever>>;
  readonly entries: Readonly<Record<EntryId, Entry>>;
}

export const RADIO_NAMES: Readonly<Record<RadioName, string>> = { nav1: "NAV 1", nav2: "NAV 2", com: "COM" };
export const BANDS: Readonly<Record<RadioName, Band>> = { nav1: NAV_BAND, nav2: NAV_BAND, com: COM_BAND };
const percent = (part: number): string => `${Math.round(part * 100)}%`;
export const trimText = (trim: number): string => { const v = Math.round(trim * 100); return v === 0 ? "0" : `${Math.abs(v)} ${v > 0 ? "nose up" : "nose down"}`; };
/** One detent of the altimeter's setting knob, in inches of mercury. */
const ALTIMETER_KNOB_STEP = 0.01;
const AUTOPILOT_BUTTONS: Readonly<Record<AutopilotButton, string>> = {
  AP: "Autopilot on or off", FD: "Flight director on or off", HDG: "Heading mode", NAV: "Navigation mode", APR: "Approach mode", BC: "Back course mode",
  ALT: "Altitude hold", VS: "Vertical speed mode", UP: "Raise the vertical reference", DN: "Lower the vertical reference",
};

/**
 * @param session the present flight. Without one, nothing happens.
 * @param held the actions held now: trimming during control wheel steering does not disconnect the autopilot.
 * @param listening the receivers whose Morse identifiers the pilot listens to.
 */
export function panelControls(session: () => Session | null, held: ReadonlySet<Action>, listening: Set<NavName>): PanelControls {
  const knob = (label: string, turn: (s: Session, detents: number) => void, quick = false): Knob => ({ label, quick, turn: (n) => { const s = session(); if (s) turn(s, n); } });
  const button = (label: string, press: (s: Session) => void): Button => ({ label, press: () => { const s = session(); if (s) press(s); } });
  const settings = (s: Session, radio: RadioName): Tuned => (radio === "com" ? s.radios.com : s.radios[radio].settings);
  const tune = (s: Session, radio: RadioName, change: (t: Tuned) => Partial<Tuned>): void => {
    const now = settings(s, radio), { active, standby } = { ...now, ...change(now) };
    if (radio === "com") s.radios.com = { active, standby };
    else s.radios[radio].set({ active, standby });
  };
  const radio = (name: RadioName): { outer: Knob; inner: Knob; swap: Button; standby: Entry } => {
    const title = RADIO_NAMES[name], band = BANDS[name];
    return {
      outer: knob(`${title} megahertz knob`, (s, n) => tune(s, name, (t) => ({ standby: turnMegahertz(t.standby, n, band) }))),
      inner: knob(`${title} kilohertz knob`, (s, n) => tune(s, name, (t) => ({ standby: turnKilohertz(t.standby, n, band) }))),
      swap: button(`${title}: swap active and standby`, (s) => tune(s, name, (t) => ({ active: t.standby, standby: t.active }))),
      standby: {
        label: `${title} standby frequency`, maxLength: 7,
        shown: () => { const s = session(); return s && frequencyText(settings(s, name).standby, band); },
        enter: (text) => {
          const standby = parseFrequency(text, band), s = session();
          if (standby !== null && s) tune(s, name, () => ({ standby }));
          return standby !== null;
        },
      },
    };
  };
  const ident = (name: NavName): Button => button(`${RADIO_NAMES[name]}: listen to the Morse identifier`, () => { if (!listening.delete(name)) listening.add(name); });
  const autopilot = (name: AutopilotButton): Button => button(AUTOPILOT_BUTTONS[name], (s) => s.autopilot.press(name));
  const altitude = (step: number) => (s: Session, n: number): void => s.autopilot.selectAltitude(s.autopilot.selectedAltitude + n * step);
  const nav1 = radio("nav1"), nav2 = radio("nav2"), com = radio("com");

  const lever = (label: string, position: (s: Session) => number, moveTo: (s: Session, p: number) => void, step: number, shown: (s: Session) => string): Lever => ({
    label,
    shown: () => { const s = session(); return s ? shown(s) : ""; },
    position: () => { const s = session(); return s ? position(s) : 0; },
    moveTo: (p) => { const s = session(); if (s) moveTo(s, Math.min(1, Math.max(0, p))); },
    step: (n) => { const s = session(); if (s) moveTo(s, Math.min(1, Math.max(0, position(s) + n * step))); },
  });
  const last = FLAP_DETENTS_DEG.length - 1;

  return {
    knobs: {
      altimeterSetting: knob("Altimeter setting knob", (s, n) => s.sixPack.setAltimeter(s.sixPack.read().altimeterSettingInHg + n * ALTIMETER_KNOB_STEP)),
      headingCard: knob("Heading indicator realign knob", (s, n) => s.sixPack.turnHeadingCard(n), true),
      headingBug: knob("Heading bug knob", (s, n) => s.autopilot.setHeadingBug(s.autopilot.headingBug + n), true),
      "hsi.course": knob("HSI course knob", (s, n) => s.radios.hsi.turnCourse(n), true),
      altitudeOuter: knob("Altitude knob, steps of 1,000 feet", altitude(1000)), altitudeInner: knob("Altitude knob, steps of 100 feet", altitude(100)),
      "nav1.obs": knob("NAV 1 course knob", (s, n) => s.radios.nav1.turnObs(n), true), "nav2.obs": knob("NAV 2 course knob", (s, n) => s.radios.nav2.turnObs(n), true),
      "nav1.outer": nav1.outer, "nav1.inner": nav1.inner, "nav2.outer": nav2.outer, "nav2.inner": nav2.inner, "com.outer": com.outer, "com.inner": com.inner,
    },
    buttons: {
      "nav1.swap": nav1.swap, "nav2.swap": nav2.swap, "com.swap": com.swap, "nav1.ident": ident("nav1"), "nav2.ident": ident("nav2"),
      "source.nav1": button("DME and autopilot use NAV 1", (s) => { s.radios.source = "nav1"; }),
      "source.nav2": button("DME and autopilot use NAV 2", (s) => { s.radios.source = "nav2"; }),
      "autopilot.AP": autopilot("AP"), "autopilot.HDG": autopilot("HDG"), "autopilot.NAV": autopilot("NAV"), "autopilot.APR": autopilot("APR"), "autopilot.BC": autopilot("BC"),
      "autopilot.FD": autopilot("FD"), "autopilot.ALT": autopilot("ALT"), "autopilot.VS": autopilot("VS"), "autopilot.UP": autopilot("UP"), "autopilot.DN": autopilot("DN"),
      disconnect: button("Disconnect the autopilot", (s) => s.autopilot.disconnect()),
      timerStart: button("Timer: start or stop", (s) => s.timer.startStop()), timerReset: button("Timer: back to zero", (s) => s.timer.reset()),
    },
    holds: { steering: { label: "Control wheel steering: hold it and fly by hand", action: "controlWheelSteering" } },
    levers: {
      throttle: lever("Throttle", (s) => s.controls.current.throttle, (s, throttle) => s.controls.set({ throttle }), 0.02, (s) => percent(s.controls.current.throttle)),
      mixture: lever("Mixture", (s) => s.controls.current.mixture, (s, mixture) => s.controls.set({ mixture }), 0.02, (s) => percent(s.controls.current.mixture)),
      // The wheel rolls forward, which is up, for nose down. Trimming by hand disconnects the autopilot, with this wheel as with the switch.
      trim: lever("Elevator trim", (s) => (1 - s.controls.current.pitchTrim) / 2, (s, p) => {
        if (!held.has("controlWheelSteering")) s.autopilot.disconnect();
        s.controls.set({ pitchTrim: 1 - 2 * p });
      }, 0.0025, (s) => trimText(s.controls.current.pitchTrim)),
      flaps: lever("Flaps", (s) => 1 - FLAP_DETENTS_DEG.findIndex((d) => d === s.controls.current.flapsDeg) / last,
        (s, p) => s.controls.set({ flapsDeg: FLAP_DETENTS_DEG[Math.round((1 - p) * last)]! }), 1 / last, (s) => `${s.controls.current.flapsDeg}\u00B0`),
    },
    entries: {
      "nav1.standby": nav1.standby, "nav2.standby": nav2.standby, "com.standby": com.standby,
      altitude: {
        label: "Selected altitude", maxLength: 6, shown: () => { const s = session(); return s && altitudeText(s.autopilot.selectedAltitude); },
        enter: (text) => { const value = parseAltitude(text); if (value !== null) session()?.autopilot.selectAltitude(value); return value !== null; },
      },
    },
  };
}
