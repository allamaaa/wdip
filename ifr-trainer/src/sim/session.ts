import { Autopilot, type AutopilotInputs } from "../autopilot/autopilot.ts";
import type { LatLon } from "../geo/geodesy.ts";
import { BearingIndicator, type Pointers } from "../instruments/bearingIndicator.ts";
import { Compass } from "../instruments/compass.ts";
import { isFitted, STANDARD, type Panel } from "../instruments/panel.ts";
import { SixPack, type SixPackReading } from "../instruments/sixPack.ts";
import { SlavedCompass, type CompassCard } from "../instruments/slavedCompass.ts";
import { Timer } from "../instruments/timer.ts";
import { Radios, type RadioSettings } from "../nav/radios.ts";
import type { Stations } from "../nav/stations.ts";
import { angleDifference, degTrue, type DegMag, type DegTrue, type VariationEastDeg } from "../units/angles.ts";
import { feetMsl, type FeetMsl } from "../units/quantity.ts";
import { MAX_TOUCHDOWN_SINK_FPM, type AircraftSource } from "./aircraft.ts";
import { FlightModel, STEP_SEC, type Controls, type FlightState, type Runtime, type Start, type Weather } from "./flightModel.ts";
import { PilotControls, type Action } from "./pilotControls.ts";

/** A slow frame is not caught up beyond this, so a stalled browser tab slows the flight instead of freezing it. */
const MAX_CATCH_UP_SEC = 0.1;

/** What surrounds the aircraft and does not change during a flight. */
export interface World {
  readonly variationAt: (at: LatLon) => VariationEastDeg;
  readonly stations: Stations;
  readonly groundAt: (at: LatLon) => FeetMsl;
  /** Whether the height of the ground is known there. */
  readonly covers: (at: LatLon) => boolean;
}

/** A change that an instructor makes to the flight. Everything not named goes on as it was. */
export type Reposition =
  | { readonly position: LatLon }
  | { readonly headingTrue: DegTrue }
  | { readonly altitude: FeetMsl }
  | { readonly groundSpeedKt: number };
/** The aircraft cannot be put there. The message is for the instructor. */
export class RepositionRefused extends Error {}

/** Lowest height above the ground for an aircraft in the air, and the highest altitude. Chosen, not specified. */
export const LEAST_HEIGHT_FT = 100;
export const HIGHEST_FT = 10_000;
/** Airspeed of an aircraft that is lifted from the ground into the air, as at a start in the air. */
export const LIFTED_KT = 100;

/** The world gives the height of the ground. */
export type FlightStart = Start extends infer S ? S extends Start ? Omit<S, "groundElevation"> : never : never;

/** Position and attitude at the moment of a picture, which falls between two steps. */
export interface Drawn { readonly position: LatLon; readonly altitude: FeetMsl; readonly headingTrue: DegTrue; readonly pitchDeg: number; readonly rollDeg: number; readonly timeSec: number }

export type Status = "running" | "paused" | "crashed";

/** One flight: the aircraft, its instruments and the pilot's controls, advanced together in fixed steps. */
export class Session {
  readonly controls: PilotControls;
  readonly sixPack: SixPack;
  readonly radios: Radios;
  readonly autopilot: Autopilot;
  readonly timer = new Timer();
  /** The instruments that the pilot sees. The autopilot is wired to them. */
  readonly panel: Panel;
  readonly #model: FlightModel;
  readonly #world: World;
  readonly #compass = new Compass();
  readonly #slaved: SlavedCompass;
  readonly #bearings = new BearingIndicator();
  #state: FlightState;
  #before: FlightState;
  #status: Status = "running";
  #pendingSec = 0;
  #ended = false;

  private constructor(model: FlightModel, controls: Controls, world: World, radios: RadioSettings, panel: Panel) {
    this.panel = panel;
    this.#model = model;
    this.#world = world;
    this.#state = this.#before = model.read();
    this.controls = new PilotControls(controls);
    const { sensors, truth: { position } } = this.#state, variation = world.variationAt(position);
    this.sixPack = new SixPack(sensors, position, variation);
    this.#slaved = new SlavedCompass(sensors, position, variation);
    this.radios = new Radios(radios, world.stations);
    // Long enough for the needles to settle: the receivers were on before the flight.
    this.radios.update(this.#state.truth, 60);
    this.#pointToStations(60);
    this.autopilot = new Autopilot(this.#autopilotInputs());
  }

  static async begin(
    runtime: Runtime, aircraft: AircraftSource, start: FlightStart, weather: Weather, world: World, radios: RadioSettings, seed: number, panel: Panel = STANDARD,
  ): Promise<Session> {
    const controls: Controls = {
      yokePitch: 0, yokeRoll: 0, rudder: 0, throttle: 0, mixture: 1, flapsDeg: 0, pitchTrim: 0, brakes: 0,
    };
    const model = await FlightModel.create(runtime, aircraft, { ...start, groundElevation: world.groundAt(start.position) }, weather, controls, { seed });
    return new Session(model, start.kind === "air" ? model.trimmedControls(controls) : controls, world, radios, panel);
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
    this.#before = this.#state;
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
    this.#model.setGround(this.#world.groundAt(this.#state.truth.position));
    this.#model.step();
    this.#before = this.#state;
    const before = this.#state.truth;
    this.#state = this.#model.read();
    const { sensors, truth } = this.#state;
    this.sixPack.update(sensors, truth.position, STEP_SEC);
    this.timer.update(STEP_SEC);
    const variation = this.#world.variationAt(truth.position);
    this.#compass.update(sensors, this.sixPack.read().airspeedKt, variation, STEP_SEC);
    this.#slaved.update(sensors, truth.position, variation, STEP_SEC);
    // The antennas are where the aircraft really is. Everything after them sees only the received signals.
    this.radios.update(truth, STEP_SEC);
    this.#pointToStations(STEP_SEC);
    const hardLanding = !before.wheelsOnGround && truth.wheelsOnGround && before.verticalSpeedFpm < -MAX_TOUCHDOWN_SINK_FPM;
    if (truth.structureContact || hardLanding) this.#status = "crashed";
  }

  /** Moves the aircraft, as an instructor does. Also while paused. @throws {RepositionRefused} and then nothing has changed. */
  async reposition(change: Reposition): Promise<void> {
    this.#refuseAfterCrash();
    const { truth } = this.#state, onGround = truth.wheelsOnGround;
    if ("position" in change) {
      if (!this.#world.covers(change.position)) throw new RepositionRefused("There is no terrain data there. Stay inside the dashed line.");
      const ground = this.#world.groundAt(change.position);
      if (!onGround) this.#refuseLow(truth.altitude, ground);
      this.#model.moveTo(change.position, ground);
    } else if ("headingTrue" in change) {
      this.#model.turnTo(change.headingTrue);
    } else if ("altitude" in change) {
      this.#refuseLow(change.altitude, this.#world.groundAt(truth.position));
      if (change.altitude > HIGHEST_FT) throw new RepositionRefused(`The highest altitude here is ${HIGHEST_FT.toLocaleString("en-US")} ft.`);
      if (onGround) await this.#flySteadily(change.altitude, { calibratedKt: LIFTED_KT });
      else this.#model.climbTo(change.altitude);
    } else {
      if (onGround) throw new RepositionRefused("The aircraft is on the ground. Set an altitude first.");
      await this.#flySteadily(truth.altitude, change);
    }
    this.#jumped("position" in change ? "position" : "headingTrue" in change ? "heading" : "altitude" in change && !onGround ? "altitude" : "speed");
  }

  async #flySteadily(altitude: FeetMsl, speed: { readonly calibratedKt: number } | { readonly groundSpeedKt: number }): Promise<void> {
    const found = await this.#model.findSteady(altitude, speed, this.controls.current);
    const kt = "calibratedKt" in speed ? `an airspeed of ${speed.calibratedKt} kt` : `a ground speed of ${Math.round(speed.groundSpeedKt)} kt`;
    if (!found) throw new RepositionRefused(`The aircraft cannot fly level with ${kt} at ${Math.round(altitude).toLocaleString("en-US")} ft, with these flaps, this mixture and this wind.`);
    this.#refuseAfterCrash(); // The flight went on during the search.
    this.#model.enterSteady(found);
    this.controls.replace(found.controls);
    this.#model.setControls(found.controls);
  }

  #refuseAfterCrash(): void {
    if (this.#status === "crashed" || this.#ended) throw new RepositionRefused("The flight has ended. Reset it or start a new one.");
  }
  #refuseLow(altitude: FeetMsl, ground: FeetMsl): void {
    const feet = (n: number): string => n.toLocaleString("en-US");
    if (altitude < ground + LEAST_HEIGHT_FT) throw new RepositionRefused(`The ground there is at ${feet(Math.round(ground))} ft. The aircraft needs at least ${feet(Math.ceil((ground + LEAST_HEIGHT_FT) / 10) * 10)} ft.`);
  }

  /** The instruments show the new place at once, also while paused. Needles and gyros do not take the jump for a movement. */
  #jumped(changed: Parameters<Autopilot["jump"]>[2]): void {
    this.#state = this.#before = this.#model.read();
    const { sensors, truth } = this.#state;
    this.sixPack.jump(sensors, truth.position);
    const variation = this.#world.variationAt(truth.position);
    this.#compass.update(sensors, this.sixPack.read().airspeedKt, variation, STEP_SEC);
    this.#slaved.jump(sensors, truth.position, variation);
    this.radios.update(truth, 60);
    this.#pointToStations(60);
    this.autopilot.jump(this.#autopilotInputs(), this.controls.current, changed);
  }

  /** For the outside view. Drawing whole steps only would make the ground jerk, since pictures and steps do not coincide. */
  drawn(): Drawn {
    const part = this.#status === "running" ? this.#pendingSec / STEP_SEC : 1, a = this.#before, b = this.#state;
    const between = (from: number, to: number): number => from + (to - from) * part;
    const turn = (from: number, to: number): number => from + angleDifference(degTrue(to), degTrue(from)) * part;
    return {
      position: { latDeg: between(a.truth.position.latDeg, b.truth.position.latDeg), lonDeg: between(a.truth.position.lonDeg, b.truth.position.lonDeg) },
      altitude: feetMsl(between(a.truth.altitude, b.truth.altitude)), headingTrue: degTrue(turn(a.sensors.headingTrue, b.sensors.headingTrue)),
      pitchDeg: between(a.sensors.pitchDeg, b.sensors.pitchDeg), rollDeg: between(a.sensors.rollDeg, b.sensors.rollDeg), timeSec: between(a.timeSec, b.timeSec),
    };
  }

  #pointToStations(dtSec: number): void {
    const { nav1, nav2 } = this.radios;
    this.#bearings.update({ nav1: nav1.radial, nav2: nav2.radial }, this.#slaved.read().heading, dtSec);
  }

  /** The autopilot sees the panel, not the aircraft: heading from the HSI if there is one, and with NAV 1 also the course. */
  #autopilotInputs(): AutopilotInputs {
    const { source } = this.radios, { settings, reading } = this.radios[source], instruments = this.sixPack.read(), station = `${source} ${settings.active}`;
    if (!isFitted(this.panel, "hsi")) return { instruments, nav: reading, course: settings.obs, station };
    const { hsi } = this.radios, onHsi = source === "nav1";
    return { instruments: { ...instruments, headingIndicated: this.#slaved.read().heading }, nav: onHsi ? hsi.reading : reading, course: onHsi ? hsi.course : settings.obs, station };
  }

  instruments(): SixPackReading & { readonly compass: DegMag | null; /** Of HSI and bearing indicator. */ readonly card: CompassCard; readonly bearings: Pointers } {
    const card = this.#slaved.read();
    return { ...this.sixPack.read(), compass: this.#compass.read(), card, bearings: this.#bearings.read(card.heading) };
  }

  end(): void {
    this.#ended = true;
    this.#model.destroy();
  }
}
