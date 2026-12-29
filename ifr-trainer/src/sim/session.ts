import type { LatLon } from "../geo/geodesy.ts";
import { Compass } from "../instruments/compass.ts";
import { SixPack, type SixPackReading } from "../instruments/sixPack.ts";
import type { DegMag, VariationEastDeg } from "../units/angles.ts";
import { MAX_TOUCHDOWN_SINK_FPM, type AircraftSource } from "./aircraft.ts";
import { FlightModel, STEP_SEC, type Controls, type FlightState, type Runtime, type Start, type Weather } from "./flightModel.ts";
import { PilotControls, type Action } from "./pilotControls.ts";

/** A slow frame is not caught up beyond this, so a stalled browser tab slows the flight instead of freezing it. */
const MAX_CATCH_UP_SEC = 0.1;

export type Status = "running" | "paused" | "crashed";

/** One flight: the aircraft, its instruments and the pilot's controls, advanced together in fixed steps. */
export class Session {
  readonly controls: PilotControls;
  readonly sixPack: SixPack;
  readonly #model: FlightModel;
  readonly #variationAt: (at: LatLon) => VariationEastDeg;
  readonly #compass = new Compass();
  #state: FlightState;
  #status: Status = "running";
  #pendingSec = 0;

  private constructor(model: FlightModel, controls: Controls, variationAt: (at: LatLon) => VariationEastDeg) {
    this.#model = model;
    this.#variationAt = variationAt;
    this.#state = model.read();
    this.controls = new PilotControls(controls);
    this.sixPack = new SixPack(this.#state.sensors, this.#state.truth.position, variationAt(this.#state.truth.position));
  }

  static async begin(
    runtime: Runtime, aircraft: AircraftSource, start: Start, weather: Weather,
    variationAt: (at: LatLon) => VariationEastDeg, seed: number,
  ): Promise<Session> {
    const controls: Controls = {
      yokePitch: 0, yokeRoll: 0, rudder: 0, throttle: 0, mixture: 1, flapsDeg: 0, pitchTrim: 0, brakes: 0,
    };
    const model = await FlightModel.create(runtime, aircraft, start, weather, controls, { seed });
    return new Session(model, start.kind === "air" ? model.trimmedControls(controls) : controls, variationAt);
  }

  get status(): Status {
    return this.#status;
  }

  get state(): FlightState {
    return this.#state;
  }

  setPaused(paused: boolean): void {
    if (this.#status !== "crashed") this.#status = paused ? "paused" : "running";
    this.#pendingSec = 0;
  }

  /** Advances by the time since the last frame, in whole steps. The remainder is kept for the next frame. */
  advance(elapsedSec: number, held: ReadonlySet<Action>): void {
    if (this.#status !== "running") return;
    this.#pendingSec += Math.min(Math.max(0, elapsedSec), MAX_CATCH_UP_SEC);
    while (this.#pendingSec >= STEP_SEC && this.#status === "running") {
      this.#pendingSec -= STEP_SEC;
      this.step(held);
    }
  }

  /** Exactly one step of 1/120 s. */
  step(held: ReadonlySet<Action>): void {
    this.#model.setControls(this.controls.update(held, STEP_SEC));
    this.#model.step();
    const before = this.#state.truth;
    this.#state = this.#model.read();
    const { sensors, truth } = this.#state;
    this.sixPack.update(sensors, truth.position, STEP_SEC);
    this.#compass.update(sensors, this.sixPack.read().airspeedKt, this.#variationAt(truth.position), STEP_SEC);
    const hardLanding = !before.wheelsOnGround && truth.wheelsOnGround && before.verticalSpeedFpm < -MAX_TOUCHDOWN_SINK_FPM;
    if (truth.structureContact || hardLanding) this.#status = "crashed";
  }

  instruments(): SixPackReading & { readonly compass: DegMag | null } {
    return { ...this.sixPack.read(), compass: this.#compass.read() };
  }

  end(): void {
    this.#model.destroy();
  }
}
