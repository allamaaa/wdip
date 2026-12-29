import { Autopilot, type AutopilotInputs } from "../autopilot/autopilot.ts";
import type { LatLon } from "../geo/geodesy.ts";
import { Compass } from "../instruments/compass.ts";
import { SixPack, type SixPackReading } from "../instruments/sixPack.ts";
import { Radios, type RadioSettings } from "../nav/radios.ts";
import type { Stations } from "../nav/stations.ts";
import type { DegMag, VariationEastDeg } from "../units/angles.ts";
import { MAX_TOUCHDOWN_SINK_FPM, type AircraftSource } from "./aircraft.ts";
import { FlightModel, STEP_SEC, type Controls, type FlightState, type Runtime, type Start, type Weather } from "./flightModel.ts";
import { PilotControls, type Action } from "./pilotControls.ts";

/** A slow frame is not caught up beyond this, so a stalled browser tab slows the flight instead of freezing it. */
const MAX_CATCH_UP_SEC = 0.1;

/** What surrounds the aircraft and does not change during a flight. */
export interface World {
  readonly variationAt: (at: LatLon) => VariationEastDeg;
  readonly stations: Stations;
}

export type Status = "running" | "paused" | "crashed";

/** One flight: the aircraft, its instruments and the pilot's controls, advanced together in fixed steps. */
export class Session {
  readonly controls: PilotControls;
  readonly sixPack: SixPack;
  readonly radios: Radios;
  readonly autopilot: Autopilot;
  readonly #model: FlightModel;
  readonly #world: World;
  readonly #compass = new Compass();
  #state: FlightState;
  #status: Status = "running";
  #pendingSec = 0;

  private constructor(model: FlightModel, controls: Controls, world: World, radios: RadioSettings) {
    this.#model = model;
    this.#world = world;
    this.#state = model.read();
    this.controls = new PilotControls(controls);
    this.sixPack = new SixPack(this.#state.sensors, this.#state.truth.position, world.variationAt(this.#state.truth.position));
    this.radios = new Radios(radios, world.stations);
    // Long enough for the needles to settle: the receivers were on before the flight.
    this.radios.update(this.#state.truth, 60);
    this.autopilot = new Autopilot(this.#autopilotInputs());
  }

  static async begin(
    runtime: Runtime, aircraft: AircraftSource, start: Start, weather: Weather, world: World, radios: RadioSettings, seed: number,
  ): Promise<Session> {
    const controls: Controls = {
      yokePitch: 0, yokeRoll: 0, rudder: 0, throttle: 0, mixture: 1, flapsDeg: 0, pitchTrim: 0, brakes: 0,
    };
    const model = await FlightModel.create(runtime, aircraft, start, weather, controls, { seed });
    return new Session(model, start.kind === "air" ? model.trimmedControls(controls) : controls, world, radios);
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
    const { autopilot, controls } = this, steering = held.has("controlWheelSteering");
    // The trim switch disconnects the autopilot, as in real installations. During control wheel steering it only trims.
    if (!steering && (held.has("trimNoseUp") || held.has("trimNoseDown"))) autopilot.disconnect();
    const servos = autopilot.update(this.#autopilotInputs(), controls.current, steering, STEP_SEC);
    this.#model.setControls(controls.update(held, STEP_SEC, servos));
    this.#model.step();
    const before = this.#state.truth;
    this.#state = this.#model.read();
    const { sensors, truth } = this.#state;
    this.sixPack.update(sensors, truth.position, STEP_SEC);
    this.#compass.update(sensors, this.sixPack.read().airspeedKt, this.#world.variationAt(truth.position), STEP_SEC);
    // The antennas are where the aircraft really is. Everything after them sees only the received signals.
    this.radios.update(truth, STEP_SEC);
    const hardLanding = !before.wheelsOnGround && truth.wheelsOnGround && before.verticalSpeedFpm < -MAX_TOUCHDOWN_SINK_FPM;
    if (truth.structureContact || hardLanding) this.#status = "crashed";
  }

  /** The autopilot sees the panel, not the aircraft. */
  #autopilotInputs(): AutopilotInputs {
    const { source } = this.radios, { reading, settings } = this.radios[source];
    return { instruments: this.sixPack.read(), nav: reading, course: settings.obs, station: `${source} ${settings.active}` };
  }

  instruments(): SixPackReading & { readonly compass: DegMag | null } {
    return { ...this.sixPack.read(), compass: this.#compass.read() };
  }

  end(): void {
    this.#model.destroy();
  }
}
