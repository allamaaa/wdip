/** The 2D panel: gauges, radios, autopilot and levers as parts of the page. It also serves keyboards and screen readers. */
import { headingText } from "../autopilot/selectors.ts";
import type { AutopilotLights } from "../cockpit/annunciator.ts";
import { trimText, type Knob, type KnobId, type PanelControls } from "../cockpit/controls.ts";
import type { StackReading } from "../cockpit/faces.ts";
import { DIALS, type GaugeValues } from "../cockpit/reading.ts";
import { Gauge, type Dial } from "../gauges/gauge.ts";
import type { InstrumentId, LargeSlot, Panel } from "../instruments/panel.ts";
import { timerText } from "../instruments/timer.ts";
import { FLAP_DETENTS_DEG } from "../sim/aircraft.ts";
import type { Action } from "../sim/pilotControls.ts";
import type { Session } from "../sim/session.ts";
import { AutopilotPanel } from "./autopilotPanel.ts";
import { button, create, element, input, show } from "./elements.ts";
import { makeKnob } from "./knob.ts";
import { RadioPanel } from "./radioPanel.ts";

/** The round instruments of this panel, with their ids on the page. Small ones are words here. */
const CANVASES = {
  airspeed: "airspeed", attitude: "attitude", altimeter: "altimeter", nav1: "nav1-indicator", turn: "turn", heading: "heading", hsi: "hsi", vertical: "vertical", nav2: "nav2-indicator",
  tachometer: "tachometer", bearing: "bearing",
} as const satisfies Partial<Record<InstrumentId, string>>;
type Shown = keyof typeof CANVASES;
/** Knobs of an instrument: at its lower left, then at its lower right. */
const KNOBS: Partial<Readonly<Record<Shown, readonly (readonly [element: string, knob: KnobId])[]>>> = {
  altimeter: [["setting-knob", "altimeterSetting"]], nav1: [["obs1-knob", "nav1.obs"]], nav2: [["obs2-knob", "nav2.obs"]],
  heading: [["heading-knob", "headingCard"], ["bug-knob", "headingBug"]], hsi: [["course-knob", "hsi.course"], ["bug-knob", "headingBug"]],
};
/** Slots among the radios, row by row, and those beside the levers. */
const MAIN_SLOTS = ["a1", "b1", "c1", "d1", "a2", "b2", "c2", "d2"] as const, SIDE_SLOTS = ["c3", "d3"] as const satisfies readonly LargeSlot[];
const DESCRIBE_MS = 500;

export class FlatPanel {
  readonly #slots = new Map<LargeSlot, HTMLElement>([...MAIN_SLOTS, ...SIDE_SLOTS].map((slot) => [slot, create("div", "gauge")]));
  readonly #knobs: PanelControls["knobs"];
  #panel: Panel | null = null;
  #gauges: readonly { readonly id: Shown; readonly canvas: HTMLCanvasElement; readonly gauge: Gauge<unknown> }[] = [];
  readonly #radios: RadioPanel;
  readonly #autopilot: AutopilotPanel;
  readonly #flaps: readonly HTMLButtonElement[];
  readonly #held: ReadonlySet<Action>;
  #describedAt = 0;

  constructor(controls: PanelControls, held: Set<Action>) {
    this.#held = held;
    this.#knobs = controls.knobs;
    element("gauges", HTMLDivElement).append(...MAIN_SLOTS.map((slot) => this.#slots.get(slot)!));
    element("side-gauges", HTMLDivElement).append(...SIDE_SLOTS.map((slot) => this.#slots.get(slot)!));
    this.#radios = new RadioPanel(controls);
    this.#autopilot = new AutopilotPanel(controls, held);
    element("gauges", HTMLDivElement).append(...this.#radios.elements, this.#autopilot.element);
    for (const [id, press] of [["timer-start", "timerStart"], ["timer-reset", "timerReset"]] as const) button(id).addEventListener("click", controls.buttons[press].press);
    const { throttle, mixture, trim, flaps } = controls.levers;
    for (const [id, lever] of [["throttle", throttle], ["touch-throttle", throttle], ["mixture", mixture]] as const) input(id).addEventListener("input", () => lever.moveTo(input(id).valueAsNumber));
    input("trim").addEventListener("input", () => trim.moveTo((1 - input("trim").valueAsNumber) / 2));
    this.#flaps = FLAP_DETENTS_DEG.map((deg, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = String(deg);
      b.addEventListener("click", () => flaps.moveTo(1 - i / (FLAP_DETENTS_DEG.length - 1)));
      return b;
    });
    element("flap-buttons", HTMLDivElement).append(...this.#flaps);
  }

  /** Puts the instruments and their knobs into the slots. */
  #fit(panel: Panel): void {
    this.#panel = panel;
    this.#gauges = [...this.#slots].flatMap(([slot, place]) => {
      const id = panel[slot] as Shown | null;
      place.className = `gauge${id === "nav1" || id === "nav2" ? " nav" : id ? "" : " blank"}`;
      if (!id) { place.replaceChildren(); return []; }
      const canvas = document.createElement("canvas");
      canvas.id = CANVASES[id];
      canvas.setAttribute("role", "img");
      place.replaceChildren(canvas, ...(KNOBS[id] ?? []).map(([name, knob], i) => knobButton(name, this.#knobs[knob], i === 1)));
      return [{ id, canvas, gauge: new Gauge(canvas, DIALS[id] as Dial<unknown>) }];
    });
    this.#describedAt = 0;
  }

  draw(now: number, s: Session, values: GaugeValues, stack: StackReading, lights: AutopilotLights): void {
    const c = s.controls.current;
    if (this.#panel !== s.panel) this.#fit(s.panel);
    for (const { id, gauge } of this.#gauges) gauge.draw(values[id]);
    this.#radios.draw(stack);
    this.#autopilot.draw(lights);
    const { compass } = s.instruments();
    show("compass", compass === null ? "---" : headingText(compass));
    show("timer", timerText(values.timer));
    show("timer-start", s.timer.running ? "Stop" : "Start");
    this.#set("mixture", c.mixture);
    this.#set("trim", c.pitchTrim);
    this.#set("throttle", c.throttle);
    show("throttle-value", `${Math.round(c.throttle * 100)}%`);
    show("mixture-value", `${Math.round(c.mixture * 100)}%`);
    show("trim-value", trimText(c.pitchTrim));
    show("flap-value", `${Math.round(s.state.sensors.flapsDeg)}\u00B0`);
    this.#flaps.forEach((b, i) => b.setAttribute("aria-pressed", String(FLAP_DETENTS_DEG[i] === c.flapsDeg)));
    show("fuel-left", values.fuel.leftGallons.toFixed(0));
    show("fuel-right", values.fuel.rightGallons.toFixed(0));
    if (now - this.#describedAt > DESCRIBE_MS) {
      this.#describedAt = now;
      const words = describe(values);
      for (const { id, canvas } of this.#gauges) canvas.setAttribute("aria-label", words[id]);
    }
  }

  /** What stays in sight with either panel: the yoke indicator, and the throttle for fingers. */
  drawAlways(s: Session): void {
    const c = s.controls.current;
    this.#set("touch-throttle", c.throttle);
    // The dot shows the yoke as the pilot sees it: pulling moves it down, toward the pilot.
    document.getElementById("yoke-dot")?.setAttribute("transform", `translate(${c.yokeRoll * 50} ${c.yokePitch * 50})`);
    document.getElementById("rudder-dot")?.setAttribute("transform", `translate(${c.rudder * 50} 0)`);
    button("brake-light").setAttribute("aria-pressed", String(c.brakes > 0.5));
  }

  /** A slider that the pilot is moving is left alone. */
  #set(id: string, value: number): void {
    if (document.activeElement !== input(id) || this.#held.size) input(id).valueAsNumber = value;
  }
}

function knobButton(id: string, knob: Knob, right: boolean): HTMLButtonElement {
  const b = create("button", `knob${right ? " right" : ""}`, "", knob.label);
  b.id = id;
  makeKnob(b, knob);
  return b;
}

/** The instruments in words. */
function describe(v: GaugeValues): Readonly<Record<Shown, string>> {
  const dots = (part: number, plus: string, minus: string): string => `${Math.abs(part * 5).toFixed(1)} dots ${part < 0 ? minus : plus}`;
  const nav = (name: string, { reading: n, obs }: GaugeValues["nav1"], glideslope: string): string =>
    `${name} course ${headingText(obs)}, ${n.navFlag ? "NAV flag" : `needle ${dots(n.lateral, "right", "left")}${n.toFrom ? `, ${n.toFrom}` : ""}`}${glideslope}`;
  const { hsi } = v, compassFlag = hsi.card.flag ? "heading flag, " : "";
  const pointer = (name: "nav1" | "nav2"): string => (v[name].reading.receiving === "vor" ? headingText(v.bearing.card.heading + v.bearing.pointers[name]) : "parked");
  return {
    airspeed: `Airspeed ${v.airspeed.airspeedKt.toFixed(0)} knots`,
    attitude: `Attitude pitch ${Math.round(v.attitude.pitchDeg) + 0}, bank ${Math.round(v.attitude.rollDeg) + 0} degrees`,
    altimeter: `Altitude ${v.altimeter.altitudeFt.toFixed(0)} feet, setting ${v.altimeter.altimeterSettingInHg.toFixed(2)}`,
    turn: `Turn rate ${v.turn.turnRateDegSec.toFixed(1)} degrees per second, ball ${v.turn.ballDeg.toFixed(0)}`,
    heading: `Heading ${v.heading.headingIndicated.toFixed(0)} degrees, bug ${headingText(v.heading.headingBug)}`,
    hsi: `HSI ${compassFlag}heading ${hsi.card.heading.toFixed(0)} degrees, bug ${headingText(hsi.headingBug)}, ${nav("NAV 1", { reading: hsi.reading, obs: hsi.course }, hsi.reading.glideslopeFlag ? ", glideslope flag" : `, glideslope ${Math.abs(hsi.reading.vertical * 2).toFixed(1)} dots ${hsi.reading.vertical < 0 ? "down" : "up"}`)}`,
    bearing: `Bearing indicator, ${compassFlag}heading ${v.bearing.card.heading.toFixed(0)} degrees, pointer to NAV 1 ${pointer("nav1")}, to NAV 2 ${pointer("nav2")}`,
    vertical: `Vertical speed ${v.vertical.verticalSpeedFpm.toFixed(0)} feet per minute`,
    nav1: nav("NAV 1", v.nav1, v.nav1.reading.glideslopeFlag ? ", glideslope flag" : `, glideslope ${dots(v.nav1.reading.vertical, "up", "down")}`),
    nav2: nav("NAV 2", v.nav2, ""),
    tachometer: `Engine ${v.tachometer.toFixed(0)} RPM`,
  };
}
