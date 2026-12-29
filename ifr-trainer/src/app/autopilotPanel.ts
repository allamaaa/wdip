/** The autopilot unit on the page: mode display, buttons, heading and altitude selectors, control wheel steering and disconnect. */
import type { Annunciations, Autopilot, AutopilotButton } from "../autopilot/autopilot.ts";
import { altitudeText, headingText, parseAltitude, parseHeading } from "../autopilot/selectors.ts";
import type { Action } from "../sim/pilotControls.ts";
import { create, setText } from "./elements.ts";
import { EntryField } from "./entryField.ts";
import { makeKnob } from "./knob.ts";
import { makeHoldButton } from "./touch.ts";

const BUTTONS: readonly (readonly [AutopilotButton, string])[] = [
  ["AP", "Autopilot on or off"], ["HDG", "Heading mode"], ["NAV", "Navigation mode"], ["APR", "Approach mode"], ["BC", "Back course mode"],
  ["FD", "Flight director on or off"], ["ALT", "Altitude hold"], ["VS", "Vertical speed mode"], ["UP", "Raise the vertical reference"], ["DN", "Lower the vertical reference"],
];
/** A disconnection stays on the display this long. */
const DISCONNECT_NOTICE_MS = 5000;

const signed = (v: number): string => (v > 0 ? `+${v}` : String(v).replace("-", "\u2212"));

/** The words on the display. */
export function modeText(a: Annunciations, headingBug: number, selectedAltitude: number): { system: string; roll: string; rollArmed: string; pitch: string; pitchArmed: string } {
  const reference = a.verticalReference ?? 0;
  const pitch = { PIT: `PIT ${signed(Math.round(reference) + 0)}\u00B0`, VS: `VS ${signed(reference)}`, ALT: `ALT ${altitudeText(Math.round(reference))}`, ALTS: `CAP ${altitudeText(reference)}`, GS: "GS" };
  return {
    system: a.steering ? "CWS" : a.engaged ? "AP" : a.flightDirector ? "FD" : "",
    roll: a.lateral === null ? "" : a.lateral === "HDG" ? `HDG ${headingText(headingBug)}` : a.lateral,
    rollArmed: a.lateralArmed ?? "",
    pitch: a.vertical === null ? "" : pitch[a.vertical],
    pitchArmed: [a.altitudeArmed ? `ALT ${altitudeText(selectedAltitude)}` : "", a.glideslopeArmed ? "GS" : ""].filter(Boolean).join("  "),
  };
}

export class AutopilotPanel {
  readonly element = create("section", "autopilot", "", "Autopilot");
  readonly #autopilot: () => Autopilot | null;
  readonly #buttons = new Map<AutopilotButton, HTMLButtonElement>();
  readonly #fields: readonly EntryField[];
  readonly #system = create("b", "system");
  readonly #roll = create("b", "mode roll");
  readonly #pitch = create("b", "mode pitch");
  readonly #rollArmed = create("span", "armed");
  readonly #pitchArmed = create("span", "armed");
  readonly #trim = create("span", "armed trim");
  #seen = 0;
  #noticeUntil = 0;

  /** @param held the actions held now, to which the control wheel steering button adds its own. */
  constructor(autopilot: () => Autopilot | null, held: Set<Action>) {
    this.#autopilot = autopilot;
    const change = (f: (a: Autopilot) => void): void => { const a = autopilot(); if (a) f(a); };
    const display = create("div", "modes", "", "Autopilot modes: active above, armed below");
    display.setAttribute("role", "status");
    this.#trim.ariaHidden = "true"; // it comes and goes too often to be read out
    display.append(this.#system, this.#roll, this.#pitch, this.#trim, this.#rollArmed, this.#pitchArmed);

    const buttons = create("div", "mode-buttons");
    for (const [name, label] of BUTTONS) {
      const b = create("button", "", name, label);
      b.addEventListener("click", () => change((a) => a.press(name)));
      this.#buttons.set(name, b);
      buttons.append(b);
    }

    const selector = (name: string, title: string, field: EntryField, outer: [string, (a: Autopilot, detents: number) => void], inner: [string, (a: Autopilot, detents: number) => void]): HTMLElement => {
      const group = create("div", "selector"), knobs = create("div", "knobs"), box = create("div", "selected");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", title);
      for (const [className, [label, turn]] of [["outer", outer], ["inner", inner]] as const) {
        const knob = create("button", className, "", label);
        makeKnob(knob, (detents) => change((a) => turn(a, detents)));
        knobs.append(knob);
      }
      box.append(create("h2", "", name), field.element);
      group.append(box, knobs);
      return group;
    };
    const heading = new EntryField("standby", "Selected heading", 3, () => { const a = autopilot(); return a && headingText(a.headingBug); }, (text) => {
      const value = parseHeading(text);
      if (value !== null) change((a) => a.setHeadingBug(value));
      return value !== null;
    });
    const altitude = new EntryField("standby", "Selected altitude", 6, () => { const a = autopilot(); return a && altitudeText(a.selectedAltitude); }, (text) => {
      const value = parseAltitude(text);
      if (value !== null) change((a) => a.selectAltitude(value));
      return value !== null;
    });
    this.#fields = [heading, altitude];
    const selectors = [
      selector("HDG bug", "Heading selector", heading,
        ["Heading bug knob, steps of 10 degrees", (a, n) => a.setHeadingBug(a.headingBug + n * 10)], ["Heading bug knob, steps of 1 degree", (a, n) => a.setHeadingBug(a.headingBug + n)]),
      selector("ALT sel", "Altitude selector", altitude,
        ["Altitude knob, steps of 1,000 feet", (a, n) => a.selectAltitude(a.selectedAltitude + n * 1000)], ["Altitude knob, steps of 100 feet", (a, n) => a.selectAltitude(a.selectedAltitude + n * 100)]),
    ];

    const wheel = create("div", "wheel-buttons"), steering = create("button", "", "CWS", "Control wheel steering: hold it and fly by hand");
    const disconnect = create("button", "disconnect", "DISC", "Disconnect the autopilot");
    makeHoldButton(steering, held, "controlWheelSteering");
    disconnect.addEventListener("click", () => change((a) => a.disconnect()));
    wheel.append(disconnect, steering);
    this.element.append(display, buttons, ...selectors, wheel);
  }

  /** @param alert sounds the disconnect alert. */
  draw(now: number, alert: () => void): void {
    const a = this.#autopilot();
    if (!a) return;
    const shown = a.annunciations, words = modeText(shown, a.headingBug, a.selectedAltitude);
    if (a.disconnects > this.#seen) {
      alert();
      this.#noticeUntil = now + DISCONNECT_NOTICE_MS;
    }
    this.#seen = a.disconnects;
    if (shown.engaged) this.#noticeUntil = 0;
    const off = now < this.#noticeUntil;
    setText(this.#system, off ? "AP OFF" : words.system);
    this.#system.classList.toggle("warning", off);
    setText(this.#roll, words.roll);
    this.#roll.classList.toggle("lost", shown.signalLost);
    setText(this.#rollArmed, words.rollArmed);
    setText(this.#pitch, words.pitch);
    setText(this.#pitchArmed, words.pitchArmed);
    setText(this.#trim, shown.trimming === null ? "" : shown.trimming === "up" ? "TRIM \u25B2" : "TRIM \u25BC");
    const lit = new Set<string | null>([
      shown.engaged ? "AP" : null, shown.flightDirector ? "FD" : null, shown.lateral, shown.vertical === "ALTS" ? "ALT" : shown.vertical,
    ]);
    for (const [name, b] of this.#buttons) {
      if (name === "UP" || name === "DN") continue;
      b.setAttribute("aria-pressed", String(lit.has(name)));
      b.classList.toggle("armed", shown.lateralArmed === name);
    }
    for (const field of this.#fields) field.draw();
  }

  /** A new flight starts with a new autopilot, whose disconnections count from zero. */
  reset(): void {
    this.#seen = 0;
    this.#noticeUntil = 0;
  }
}
