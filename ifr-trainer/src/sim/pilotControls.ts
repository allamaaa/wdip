import { FLAP_DETENTS_DEG } from "./aircraft.ts";
import type { Servos } from "../autopilot/autopilot.ts";
import type { Controls } from "./flightModel.ts";

/** Everything a key can do. The two directions of one control are separate actions. */
export const HELD_ACTIONS = [
  "noseDown", "noseUp", "rollLeft", "rollRight", "rudderLeft", "rudderRight", "throttleUp", "throttleDown",
  "trimNoseDown", "trimNoseUp", "brakes", "controlWheelSteering",
  // These move the pilot's head, not the aircraft.
  "lookLeft", "lookRight", "lookUp", "lookDown",
] as const;
export const PRESSED_ACTIONS = ["flapsUp", "flapsDown", "autopilotDisconnect", "pause", "map", "view"] as const;
export type HeldAction = (typeof HELD_ACTIONS)[number];
export type PressedAction = (typeof PRESSED_ACTIONS)[number];
export type Action = HeldAction | PressedAction;

/** Speeds of the controls, in fractions of full deflection per second. */
const YOKE_PITCH_PER_SEC = 0.5;
const YOKE_ROLL_PER_SEC = 0.8;
const RUDDER_PER_SEC = 0.8;
const RECENTER_PER_SEC = 2.5;
const THROTTLE_PER_SEC = 0.3;
const TRIM_PER_SEC = 0.04;
const BRAKES_PER_SEC = 2;
/** The yoke follows a joystick this fast: quicker than any useful input, but it cannot jump. */
const STICK_PER_SEC = 4;
/** Speed of the autopilot servos. */
const SERVO_PER_SEC = 0.8;

const towards = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Position of a joystick, from -1 to 1. Positive pitch is pulled, positive roll is to the right. */
export interface Stick { readonly pitch: number; readonly roll: number }

/** Fine near the center, and still full deflection at the edge. */
export const stickCurve = (x: number): number => 0.35 * x + 0.65 * x ** 3;

/** Turns held keys and the joystick into control positions that move smoothly, as a hand would move them. */
export class PilotControls {
  #controls: Controls;
  /** While a joystick is held it moves the yoke, and the yoke keys do nothing. Null when it is released. */
  stick: Stick | null = null;

  constructor(initial: Controls) {
    this.#controls = initial;
  }

  get current(): Controls {
    return this.#controls;
  }

  /**
   * @param servos where the autopilot holds the yoke, or null when it is off. The pilot is stronger: on each axis where a key or the joystick
   * moves the yoke the servo slips, and it takes the yoke back when the pilot lets go.
   */
  update(held: ReadonlySet<Action>, dtSec: number, servos: Servos | null = null): Controls {
    const c = this.#controls;
    const direction = (plus: Action, minus: Action): number => Number(held.has(plus)) - Number(held.has(minus));
    /** Moves while a key is held, and returns to the center when it is released or when both are held. */
    const spring = (value: number, want: number, perSec: number, servo?: number): number => {
      if (want === 0 && servo !== undefined) return towards(value, servo, SERVO_PER_SEC * dtSec);
      const returning = want === 0 || value * want < 0;
      return towards(value, want, (returning ? RECENTER_PER_SEC : perSec) * dtSec);
    };
    const lever = (value: number, want: number, perSec: number, low: number): number =>
      want === 0 ? value : towards(value, want > 0 ? 1 : low, perSec * dtSec);
    const { stick } = this;
    this.#controls = {
      ...c,
      yokePitch: stick ? towards(c.yokePitch, stickCurve(stick.pitch), STICK_PER_SEC * dtSec)
        : spring(c.yokePitch, direction("noseUp", "noseDown"), YOKE_PITCH_PER_SEC, servos?.yokePitch),
      yokeRoll: stick ? towards(c.yokeRoll, stickCurve(stick.roll), STICK_PER_SEC * dtSec)
        : spring(c.yokeRoll, direction("rollRight", "rollLeft"), YOKE_ROLL_PER_SEC, servos?.yokeRoll),
      rudder: spring(c.rudder, direction("rudderRight", "rudderLeft"), RUDDER_PER_SEC),
      throttle: lever(c.throttle, direction("throttleUp", "throttleDown"), THROTTLE_PER_SEC, 0),
      pitchTrim: lever(c.pitchTrim + (servos?.trimStep ?? 0), direction("trimNoseUp", "trimNoseDown"), TRIM_PER_SEC, -1),
      brakes: towards(c.brakes, held.has("brakes") ? 1 : 0, BRAKES_PER_SEC * dtSec),
    };
    return this.#controls;
  }

  /** Moves the flap lever by one detent. */
  moveFlaps(direction: 1 | -1): void {
    const index = FLAP_DETENTS_DEG.findIndex((d) => d === this.#controls.flapsDeg);
    const next = FLAP_DETENTS_DEG[index + direction];
    if (next !== undefined) this.set({ flapsDeg: next });
  }

  /** Moves everything at once, when an instructor puts the aircraft into another flight. */
  replace(controls: Controls): void {
    this.#controls = controls;
  }

  /** For levers moved with the mouse. */
  set(change: Partial<Pick<Controls, "throttle" | "mixture" | "flapsDeg" | "pitchTrim">>): void {
    this.#controls = { ...this.#controls, ...change };
  }
}
