/** The 2D panel: gauges, radios, autopilot and levers as parts of the page. It also serves keyboards and screen readers. */
import { headingText } from "../autopilot/selectors.ts";
import type { AutopilotLights } from "../cockpit/annunciator.ts";
import type { KnobId, PanelControls } from "../cockpit/controls.ts";
import type { StackReading } from "../cockpit/faces.ts";
import { DIALS, type GaugeValues } from "../cockpit/reading.ts";
import { Gauge, type Dial } from "../gauges/gauge.ts";
import { timerText } from "../instruments/timer.ts";
import { FLAP_DETENTS_DEG } from "../sim/aircraft.ts";
import type { Action } from "../sim/pilotControls.ts";
import type { Session } from "../sim/session.ts";
import { AutopilotPanel } from "./autopilotPanel.ts";
import { button, element, input, show } from "./elements.ts";
import { makeKnob } from "./knob.ts";
import { RadioPanel } from "./radioPanel.ts";

const CANVASES = {
  airspeed: "airspeed", attitude: "attitude", altimeter: "altimeter", nav1: "nav1-indicator", turn: "turn", heading: "heading", vertical: "vertical", nav2: "nav2-indicator", tachometer: "tachometer",
} as const satisfies Partial<Record<keyof GaugeValues, string>>;
type Shown = keyof typeof CANVASES;
const KNOBS: Readonly<Record<string, KnobId>> = { "setting-knob": "altimeterSetting", "obs1-knob": "nav1.obs", "obs2-knob": "nav2.obs", "heading-knob": "headingCard", "bug-knob": "headingBug" };
const DESCRIBE_MS = 500;

export class FlatPanel {
  readonly #gauges = (Object.keys(CANVASES) as Shown[]).map((id) => ({ id, canvas: element(CANVASES[id], HTMLCanvasElement), gauge: new Gauge(element(CANVASES[id], HTMLCanvasElement), DIALS[id] as Dial<unknown>) }));
  readonly #radios: RadioPanel;
  readonly #autopilot: AutopilotPanel;
  readonly #flaps: readonly HTMLButtonElement[];
  readonly #held: ReadonlySet<Action>;
  #describedAt = 0;

  constructor(controls: PanelControls, held: Set<Action>) {
    this.#held = held;
    this.#radios = new RadioPanel(controls);
    this.#autopilot = new AutopilotPanel(controls, held);
    element("gauges", HTMLDivElement).append(...this.#radios.elements, this.#autopilot.element);
    for (const [id, knob] of Object.entries(KNOBS)) {
      button(id).setAttribute("aria-label", controls.knobs[knob].label);
      makeKnob(button(id), controls.knobs[knob].turn);
    }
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

  draw(now: number, s: Session, values: GaugeValues, stack: StackReading, lights: AutopilotLights): void {
    const c = s.controls.current;
    for (const { id, gauge } of this.#gauges) gauge.draw(values[id]);
    this.#radios.draw(stack);
    this.#autopilot.draw(lights);
    show("compass", values.compass === null ? "---" : headingText(values.compass));
    show("timer", timerText(values.timer));
    show("timer-start", s.timer.running ? "Stop" : "Start");
    this.#set("mixture", c.mixture);
    this.#set("trim", c.pitchTrim);
    this.#set("throttle", c.throttle);
    show("throttle-value", `${Math.round(c.throttle * 100)}%`);
    show("mixture-value", `${Math.round(c.mixture * 100)}%`);
    const trim = Math.round(c.pitchTrim * 100);
    show("trim-value", trim === 0 ? "0" : `${Math.abs(trim)} ${trim > 0 ? "nose up" : "nose down"}`);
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

/** The instruments in words. */
function describe(v: GaugeValues): Readonly<Record<Shown, string>> {
  const dots = (part: number, plus: string, minus: string): string => `${Math.abs(part * 5).toFixed(1)} dots ${part < 0 ? minus : plus}`;
  const nav = (name: string, { reading: n, obs }: GaugeValues["nav1"], glideslope: string): string =>
    `${name} course ${obs.toFixed(0)}, ${n.navFlag ? "NAV flag" : `needle ${dots(n.lateral, "right", "left")}${n.toFrom ? `, ${n.toFrom}` : ""}`}${glideslope}`;
  return {
    airspeed: `Airspeed ${v.airspeed.airspeedKt.toFixed(0)} knots`,
    attitude: `Attitude pitch ${Math.round(v.attitude.pitchDeg) + 0}, bank ${Math.round(v.attitude.rollDeg) + 0} degrees`,
    altimeter: `Altitude ${v.altimeter.altitudeFt.toFixed(0)} feet, setting ${v.altimeter.altimeterSettingInHg.toFixed(2)}`,
    turn: `Turn rate ${v.turn.turnRateDegSec.toFixed(1)} degrees per second, ball ${v.turn.ballDeg.toFixed(0)}`,
    heading: `Heading ${v.heading.headingIndicated.toFixed(0)} degrees, bug ${headingText(v.heading.headingBug)}`,
    vertical: `Vertical speed ${v.vertical.verticalSpeedFpm.toFixed(0)} feet per minute`,
    nav1: nav("NAV 1", v.nav1, v.nav1.reading.glideslopeFlag ? ", glideslope flag" : `, glideslope ${dots(v.nav1.reading.vertical, "up", "down")}`),
    nav2: nav("NAV 2", v.nav2, ""),
    tachometer: `Engine ${v.tachometer.toFixed(0)} RPM`,
  };
}
