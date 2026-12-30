/**
 * Typed wrapper around JSBSim. Everything JSBSim-specific (property names, sign conventions, units) stays in this file.
 *
 * Sign conventions here are the pilot's: pulling, rolling right and right pedal are positive. JSBSim's elevator and rudder
 * commands have the opposite sign.
 */
import { JSBSimSdk, TrimMode, type JSBSimModuleFactory } from "@0x62/jsbsim-wasm";
import { DEG, degTrue, type DegTrue } from "../units/angles.ts";
import { feet, feetMsl, type Feet, type FeetMsl } from "../units/quantity.ts";
import type { LatLon } from "../geo/geodesy.ts";
import type { AircraftSource } from "./aircraft.ts";

/** Fixed integration step. Rendering never changes it. */
export const STEP_HZ = 120;
export const STEP_SEC = 1 / STEP_HZ;

/** Positions of the controls. All of them are mechanical positions, not rates. */
export interface Controls {
  /** -1 full forward (nose down) to +1 full aft (nose up). */
  readonly yokePitch: number;
  /** -1 full left to +1 full right. */
  readonly yokeRoll: number;
  /** -1 full left pedal to +1 full right pedal. Also steers the nose wheel. */
  readonly rudder: number;
  /** 0 idle to 1 full. */
  readonly throttle: number;
  /** 0 idle cut-off to 1 full rich. */
  readonly mixture: number;
  /** Selected flap position in degrees, 0 to 30. */
  readonly flapsDeg: number;
  /** -1 full nose down to +1 full nose up. */
  readonly pitchTrim: number;
  /** 0 released to 1 fully applied, both wheels. */
  readonly brakes: number;
}

export interface Weather {
  /** Direction the wind blows FROM, relative to TRUE north, as in a METAR. */
  readonly windFromTrue: DegTrue;
  readonly windKt: number;
  readonly turbulence: Turbulence;
  readonly altimeterSettingInHg: number;
}
export type Turbulence = "none" | "light" | "moderate" | "severe";

export type Start = {
  readonly position: LatLon;
  readonly headingTrue: DegTrue;
  /** Elevation of the ground below. */
  readonly groundElevation: FeetMsl;
} & (
  | { readonly kind: "ground" }
  | { readonly kind: "air"; readonly altitude: FeetMsl; readonly calibratedKt: number; readonly flapsDeg?: number }
);
/** Like a start in the air, with the true instead of the calibrated airspeed. */
type TrueAirspeedStart = Omit<Extract<Start, { kind: "air" }>, "calibratedKt"> & { readonly trueKt: number };

/** Steady level flight that `findSteady` has found, relative to the air. */
export interface SteadyFlight { readonly calm: Motion; readonly controls: Controls }
class CannotFlySteadily extends Error {}

/** Physical quantities at the present step. Instruments may use only `sensors`; the rest is the truth, for tests and review. */
export interface FlightState {
  readonly timeSec: number;
  readonly sensors: Sensors;
  readonly truth: Truth;
}

/** What the aircraft's instruments can physically sense. */
export interface Sensors {
  readonly staticPressurePsf: number;
  readonly totalPressurePsf: number;
  readonly pitchDeg: number;
  readonly rollDeg: number;
  readonly headingTrue: DegTrue;
  /** Body rates relative to the earth's surface: roll right, pitch up and yaw right are positive. */
  readonly rollRateDegSec: number;
  readonly pitchRateDegSec: number;
  readonly yawRateDegSec: number;
  /** Sideways and downward components, at the pilot, of the force that holds occupants up, in g. Level flight: 0 and -1. */
  readonly specificForceRightG: number;
  readonly specificForceDownG: number;
  readonly engineRpm: number;
  readonly exhaustF: number;
  readonly fuelFlowGph: number;
  readonly oilF: number;
  readonly oilPsi: number;
  readonly fuelLeftLb: number;
  readonly fuelRightLb: number;
  readonly flapsDeg: number;
  readonly pitchTrim: number;
}

export interface Truth {
  readonly position: LatLon;
  readonly altitude: FeetMsl;
  readonly heightAboveGround: Feet;
  readonly calibratedKt: number;
  readonly trueAirspeedKt: number;
  readonly groundSpeedKt: number;
  readonly eastKt: number;
  readonly northKt: number;
  readonly verticalSpeedFpm: number;
  readonly angleOfAttackDeg: number;
  readonly sideslipDeg: number;
  readonly loadFactorG: number;
  readonly weightLb: number;
  readonly powerHp: number;
  readonly wheelsOnGround: boolean;
  /** Something other than a wheel touches the ground. */
  readonly structureContact: boolean;
}

const FPS_PER_KT = 1852 / 3600 / 0.3048;
const PSF_PER_INHG = 70.72619; // 3386.389 Pa/inHg divided by 47.880259 Pa/psf
const G_FPS2 = 9.80665 / 0.3048;

/**
 * MIL-F-8785C: wind at 20 ft that sets the strength of low-altitude turbulence, and the probability-of-exceedance index that
 * sets it at altitude. 15, 30 and 45 kt are the specification's own values for light, moderate and severe.
 */
const TURBULENCE: Record<Exclude<Turbulence, "none">, { windAt20FtKt: number; severity: number }> = {
  light: { windAt20FtKt: 15, severity: 3 },
  moderate: { windAt20FtKt: 30, severity: 4 },
  severe: { windAt20FtKt: 45, severity: 6 },
};

/**
 * Fixed aileron and rudder rigging, like the ground-adjustable tabs of a real aircraft: it cancels propeller torque in cruise, so
 * that the aircraft flies straight with the yoke released. Values found by JSBSim's trim at 3,000 ft and 105 KCAS.
 */
const RIGGING = { aileron: 0.0312, rudder: -0.003 };

const WHEELS = [0, 1, 2].map((i) => (i ? `gear/unit[${i}]/WOW` : "gear/unit/WOW"));
const STRUCTURE = [3, 4, 5, 6].map((i) => `contact/unit[${i}]/WOW`);

export interface Runtime {
  readonly wasmUrl: string | URL;
  /** The Emscripten module factory, or its URL. */
  readonly module: JSBSimModuleFactory | URL;
}

/** Where the aircraft is and how it moves over the ground. Angles in radians, rates about the body axes in radians per second. */
interface Motion {
  readonly latDeg: number; readonly lonDeg: number; readonly altitudeFt: number; readonly groundFt: number;
  readonly roll: number; readonly pitch: number; readonly heading: number;
  readonly northFps: number; readonly eastFps: number; readonly downFps: number;
  readonly rollRate: number; readonly pitchRate: number; readonly yawRate: number;
}

/** Motion of the air over the ground. */
interface WindVector { readonly northFps: number; readonly eastFps: number }
const windVector = ({ windKt, windFromTrue }: Weather): WindVector =>
  ({ northFps: -windKt * FPS_PER_KT * Math.cos(windFromTrue * DEG), eastFps: -windKt * FPS_PER_KT * Math.sin(windFromTrue * DEG) });

interface Options {
  readonly seed?: number;
  readonly extraPayloadLb?: number;
  /** Left and right tank. Full without it. */
  readonly fuelLb?: readonly [number, number];
}
/** Everything needed to make another aircraft like this one. */
interface Origin { readonly runtime: Runtime; readonly aircraft: AircraftSource; readonly weather: Weather; readonly options: Options }

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

export class FlightModel {
  readonly #sim: JSBSimSdk;
  readonly #known: ReadonlySet<string>;
  readonly #messages: string[];
  #steadyWind: WindVector = { northFps: 0, eastFps: 0 };

  #origin: Origin;

  private constructor(sim: JSBSimSdk, messages: string[], origin: Origin) {
    this.#sim = sim;
    this.#origin = origin;
    this.#messages = messages;
    this.#known = new Set(sim.getPropertyCatalog().map((line) => line.trim().replace(/ \([RW]+\)$/, "")));
  }

  /** Loads the aircraft and places it. A new flight always gets a new instance, so nothing is left over from the last one. */
  static async create(
    runtime: Runtime, aircraft: AircraftSource, start: Start | TrueAirspeedStart, weather: Weather, controls: Controls,
    options: Options = {},
  ): Promise<FlightModel> {
    const messages: string[] = [];
    const sim = await JSBSimSdk.create({
      wasmUrl: runtime.wasmUrl,
      ...(runtime.module instanceof URL ? { moduleUrl: runtime.module } : { moduleFactory: runtime.module }),
      log: { console: false, stripAnsi: true, onLog: (entry) => void messages.push(entry.message) },
    });
    sim.setDebugLevel(0);
    sim.writeDataFile("aircraft/kestrel170/kestrel170.xml", aircraft["kestrel170.xml"]);
    sim.writeDataFile("engine/kestrel_engine.xml", aircraft["kestrel_engine.xml"]);
    sim.writeDataFile("engine/kestrel_propeller.xml", aircraft["kestrel_propeller.xml"]);
    sim.configurePaths({ aircraftPath: "aircraft", enginePath: "engine", systemsPath: "systems" });
    if (!sim.loadModel("kestrel170")) throw new Error(`JSBSim could not load the aircraft: ${messages.slice(-5).join(" | ")}`);
    sim.setDt(STEP_SEC);
    const model = new FlightModel(sim, messages, { runtime, aircraft, weather, options });
    try {
      model.#begin(start, weather, controls, options);
    } catch (error) {
      sim.destroy();
      throw error;
    }
    return model;
  }

  /** JSBSim silently reads an unknown property as 0 and creates it on writing. Both are errors here. */
  get(property: string): number {
    if (!this.#known.has(property)) throw new Error(`JSBSim has no property "${property}"`);
    return this.#sim.getPropertyValue(property);
  }

  #set(property: string, value: number): void {
    if (!this.#known.has(property)) throw new Error(`JSBSim has no property "${property}"`);
    if (!Number.isFinite(value)) throw new RangeError(`${property} must be finite, got ${value}`);
    this.#sim.setPropertyValue(property, value);
  }

  #begin(start: Start | TrueAirspeedStart, weather: Weather, controls: Controls, { seed = 1, extraPayloadLb = 0, fuelLb }: Options): void {
    // Passengers in the rear seats, for flights at a higher weight.
    this.#set("inertia/pointmass-weight-lbs[2]", extraPayloadLb / 2);
    this.#set("inertia/pointmass-weight-lbs[3]", extraPayloadLb / 2);
    if (fuelLb) {
      this.#set("propulsion/tank/contents-lbs", fuelLb[0]);
      this.#set("propulsion/tank[1]/contents-lbs", fuelLb[1]);
    }
    // With a standard temperature profile, the altimeter setting is the sea level pressure.
    this.#set("atmosphere/P-sl-psf", weather.altimeterSettingInHg * PSF_PER_INHG);
    this.#set("ic/lat-geod-deg", start.position.latDeg);
    this.#set("ic/long-gc-deg", start.position.lonDeg);
    this.#set("ic/terrain-elevation-ft", start.groundElevation);
    this.#set("ic/psi-true-deg", start.headingTrue);
    this.#set("fcs/roll-trim-cmd-norm", RIGGING.aileron);
    this.#set("fcs/yaw-trim-cmd-norm", RIGGING.rudder);
    this.setControls(controls);
    if (start.kind === "ground") {
      this.#set("ic/h-agl-ft", 4.5); // Just above the wheels' rest height: it settles onto the gear below.
      this.#set("ic/vc-kts", 0);
    } else {
      this.#set("ic/h-sl-ft", start.altitude);
      this.#set("fcs/flap-pos-deg", start.flapsDeg ?? 0);
    }
    if (start.kind === "air") {
      if ("trueKt" in start) this.#set("ic/vt-kts", start.trueKt);
      else this.#set("ic/vc-kts", start.calibratedKt);
    }
    this.#applyInitialConditions();
    this.#set("propulsion/set-running", -1);
    if (start.kind === "air") {
      try {
        this.#sim.doTrim(TrimMode.tFull);
      } catch {
        throw new CannotFlySteadily("the aircraft cannot fly steadily at this speed and altitude");
      }
      // The trim moved these: read them back with `trimmedControls`.
      this.#enterWind(weather);
    } else {
      this.#wind(weather); // Not before: the initial conditions replace the wind with their own.
      this.#settle();
    }
    this.#set("simulation/randomseed", seed);
    this.#turbulence(weather.turbulence);
  }

  #applyInitialConditions(): void {
    if (!this.#sim.runIc()) throw new Error("JSBSim rejected the starting position");
  }

  /**
   * Moves the trimmed aircraft from calm air into the wind. A steady wind does not change the flight relative to the air, so the
   * attitude stays and the wind is added to the ground velocity.
   *
   * The aircraft is not trimmed in the wind, because JSBSim 1.2.4 is inconsistent: its initial conditions take ic/vw-* as the
   * vector that is added to the ground velocity to give the airspeed (FGInitialCondition.cpp, SetWindNEDFpsIC), but
   * FGFDMExec::Initialize passes it on as the vector that is subtracted (FGAuxiliary.cpp, vAeroUVW). The flight uses the second.
   */
  #enterWind(weather: Weather): void {
    this.#steadyWind = windVector(weather);
    const calm = this.#motion();
    this.#put({ ...calm, northFps: calm.northFps + this.#steadyWind.northFps, eastFps: calm.eastFps + this.#steadyWind.eastFps });
  }

  #motion(): Motion {
    const get = (p: string): number => this.get(p);
    return {
      latDeg: get("position/lat-geod-deg"), lonDeg: get("position/long-gc-deg"), altitudeFt: get("position/h-sl-ft"), groundFt: get("position/terrain-elevation-asl-ft"),
      roll: get("attitude/phi-rad"), pitch: get("attitude/theta-rad"), heading: get("attitude/psi-rad"),
      northFps: get("velocities/v-north-fps"), eastFps: get("velocities/v-east-fps"), downFps: get("velocities/v-down-fps"),
      rollRate: get("velocities/p-rad_sec"), pitchRate: get("velocities/q-rad_sec"), yawRate: get("velocities/r-rad_sec"),
    };
  }

  /** Puts the aircraft somewhere else, or into another motion, in the steady wind. Engine, fuel, controls and time go on. */
  #put(m: Motion): void {
    this.#set("ic/lat-geod-deg", m.latDeg);
    this.#set("ic/long-gc-deg", m.lonDeg);
    this.#set("ic/terrain-elevation-ft", m.groundFt);
    this.#set("ic/h-sl-ft", m.altitudeFt);
    const velocity = (): void => {
      this.#set("ic/vn-fps", m.northFps);
      this.#set("ic/ve-fps", m.eastFps);
      this.#set("ic/vd-fps", m.downFps);
    };
    velocity();
    this.#set("ic/phi-rad", m.roll);
    this.#set("ic/theta-rad", m.pitch);
    this.#set("ic/psi-true-rad", m.heading);
    velocity(); // Again: setting the attitude can turn the velocity with it.
    this.#set("ic/p-rad_sec", m.rollRate);
    this.#set("ic/q-rad_sec", m.pitchRate);
    this.#set("ic/r-rad_sec", m.yawRate);
    const { northFps, eastFps } = this.#steadyWind;
    this.#set("ic/vw-mag-fps", Math.hypot(northFps, eastFps));
    this.#set("ic/vw-dir-deg", degTrue(Math.atan2(eastFps, northFps) / DEG)); // The direction it blows to, see `#enterWind`.
    this.#applyInitialConditions();
  }

  /** Elsewhere, in the same motion. An aircraft on its wheels stands on the ground there. */
  moveTo({ latDeg, lonDeg }: LatLon, ground: FeetMsl): void {
    const m = this.#motion(), onWheels = this.read().truth.wheelsOnGround;
    this.#put({ ...m, latDeg, lonDeg, groundFt: ground, altitudeFt: onWheels ? ground + this.get("position/h-agl-ft") : m.altitudeFt });
  }

  /** Turns the aircraft together with its motion through the air. The wind stays, so the ground speed changes. */
  turnTo(headingTrue: DegTrue): void {
    const m = this.#motion(), wind = this.#steadyWind, turn = headingTrue * DEG - m.heading;
    const north = m.northFps - wind.northFps, east = m.eastFps - wind.eastFps, c = Math.cos(turn), s = Math.sin(turn);
    this.#put({ ...m, heading: headingTrue * DEG, northFps: wind.northFps + north * c - east * s, eastFps: wind.eastFps + north * s + east * c });
  }

  /** To another altitude with the same dynamic pressure, so that the lift stays the same: thinner air needs a higher true airspeed. */
  climbTo(altitude: FeetMsl): void {
    const m = this.#motion(), wind = this.#steadyWind, density = this.get("atmosphere/rho-slugs_ft3");
    this.#put({ ...m, altitudeFt: altitude });
    const faster = Math.sqrt(density / this.get("atmosphere/rho-slugs_ft3"));
    this.#put({
      ...m, altitudeFt: altitude, downFps: m.downFps * faster,
      northFps: wind.northFps + (m.northFps - wind.northFps) * faster, eastFps: wind.eastFps + (m.eastFps - wind.eastFps) * faster,
    });
  }

  /**
   * Finds steady level flight on the present heading: attitude, throttle and trim. A second aircraft like this one tries it, so this
   * flight is not touched. Null if the aircraft cannot fly like that.
   */
  async findSteady(altitude: FeetMsl, speed: { readonly calibratedKt: number } | { readonly groundSpeedKt: number }, controls: Controls): Promise<SteadyFlight | null> {
    const { runtime, aircraft, weather, options } = this.#origin, here = this.#motion(), wind = this.#steadyWind;
    let airspeed: { calibratedKt: number } | { trueKt: number };
    if ("calibratedKt" in speed) airspeed = speed;
    else {
      // The nose points where the aircraft moves through the air. Its motion there and the wind together give the ground speed.
      const ahead = wind.northFps * Math.cos(here.heading) + wind.eastFps * Math.sin(here.heading);
      const root = ahead ** 2 - (wind.northFps ** 2 + wind.eastFps ** 2) + (speed.groundSpeedKt * FPS_PER_KT) ** 2;
      const trueKt = (Math.sqrt(root) - ahead) / FPS_PER_KT;
      if (!(trueKt > 0)) return null; // Also when there is no root: the wind across is stronger than that.
      airspeed = { trueKt };
    }
    const common = {
      kind: "air", position: { latDeg: here.latDeg, lonDeg: here.lonDeg }, headingTrue: degTrue(here.heading / DEG), groundElevation: feetMsl(here.groundFt), altitude,
      flapsDeg: controls.flapsDeg,
    } as const;
    const neutral = { ...controls, yokePitch: 0, yokeRoll: 0, rudder: 0, brakes: 0 };
    let trial: FlightModel;
    try {
      trial = await FlightModel.create(runtime, aircraft, { ...common, ...airspeed }, { ...weather, windKt: 0, turbulence: "none" }, neutral, {
        ...options, fuelLb: [this.get("propulsion/tank/contents-lbs"), this.get("propulsion/tank[1]/contents-lbs")],
      });
    } catch (error) {
      if (error instanceof CannotFlySteadily) return null;
      throw error;
    }
    const found = { calm: trial.#motion(), controls: trial.trimmedControls(neutral) };
    trial.destroy();
    return found;
  }

  /** Continues here in the steady flight that was found, in the present wind. The controls must be set to match. */
  enterSteady({ calm }: SteadyFlight): void {
    const { latDeg, lonDeg, groundFt } = this.#motion(), wind = this.#steadyWind;
    this.#put({ ...calm, latDeg, lonDeg, groundFt, northFps: calm.northFps + wind.northFps, eastFps: calm.eastFps + wind.eastFps });
  }

  /** Lets the aircraft sink onto its landing gear, with the engine idling and the brakes on. */
  #settle(): void {
    this.#set("fcs/left-brake-cmd-norm", 1);
    this.#set("fcs/right-brake-cmd-norm", 1);
    for (let i = 0; i < 5 * STEP_HZ; i++) this.#sim.run();
  }

  #wind(weather: Weather): void {
    this.#steadyWind = windVector(weather);
    this.#set("atmosphere/wind-north-fps", this.#steadyWind.northFps);
    this.#set("atmosphere/wind-east-fps", this.#steadyWind.eastFps);
    this.#set("atmosphere/wind-down-fps", 0);
  }

  #turbulence(turbulence: Turbulence): void {
    if (turbulence === "none") {
      this.#set("atmosphere/turb-type", 0);
      return;
    }
    const { windAt20FtKt, severity } = TURBULENCE[turbulence];
    this.#set("atmosphere/turbulence/milspec/windspeed_at_20ft_AGL-fps", windAt20FtKt * FPS_PER_KT);
    this.#set("atmosphere/turbulence/milspec/severity", severity);
    this.#set("atmosphere/turb-type", 3); // Dryden spectrum per MIL-F-8785C
  }

  /** Height of the ground below the aircraft. The ground is level there: a slope lifts the aircraft, but does not tilt it. */
  setGround(elevation: FeetMsl): void {
    this.#set("position/terrain-elevation-asl-ft", elevation);
  }

  setWeather(weather: Weather): void {
    this.#origin = { ...this.#origin, weather };
    this.#wind(weather);
    this.#turbulence(weather.turbulence);
    this.#set("atmosphere/P-sl-psf", weather.altimeterSettingInHg * PSF_PER_INHG);
  }

  setControls(c: Controls): void {
    this.#set("fcs/elevator-cmd-norm", -clamp(c.yokePitch, -1, 1));
    this.#set("fcs/aileron-cmd-norm", clamp(c.yokeRoll, -1, 1));
    this.#set("fcs/rudder-cmd-norm", -clamp(c.rudder, -1, 1));
    this.#set("fcs/steer-cmd-norm", clamp(c.rudder, -1, 1));
    this.#set("fcs/throttle-cmd-norm", clamp(c.throttle, 0, 1));
    this.#set("fcs/mixture-cmd-norm", clamp(c.mixture, 0, 1));
    this.#set("fcs/flap-cmd-norm", clamp(c.flapsDeg, 0, 30) / 30);
    this.#set("fcs/pitch-trim-cmd-norm", -clamp(c.pitchTrim, -1, 1));
    this.#set("fcs/left-brake-cmd-norm", clamp(c.brakes, 0, 1));
    this.#set("fcs/right-brake-cmd-norm", clamp(c.brakes, 0, 1));
  }

  /** Control positions that the automatic trim found, for a start in the air. */
  trimmedControls(previous: Controls): Controls {
    return {
      ...previous,
      yokePitch: 0,
      pitchTrim: clamp(-this.get("fcs/elevator-cmd-norm") - this.get("fcs/pitch-trim-cmd-norm"), -1, 1),
      yokeRoll: 0,
      rudder: 0,
      throttle: this.get("fcs/throttle-cmd-norm"),
    };
  }

  /** Advances the simulation by exactly 1/120 s. */
  step(): void {
    if (!this.#sim.run()) throw new Error(`JSBSim stopped: ${this.#messages.slice(-3).join(" | ")}`);
  }

  read(): FlightState {
    const get = (p: string): number => this.get(p);
    const rad = 1 / DEG;
    const state: FlightState = {
      timeSec: get("simulation/sim-time-sec"),
      sensors: {
        staticPressurePsf: get("atmosphere/P-psf"),
        totalPressurePsf: get("propulsion/pt-lbs_sqft"),
        pitchDeg: get("attitude/theta-deg"),
        rollDeg: get("attitude/phi-deg"),
        headingTrue: degTrue(get("attitude/psi-deg")),
        rollRateDegSec: get("velocities/p-rad_sec") * rad,
        pitchRateDegSec: get("velocities/q-rad_sec") * rad,
        yawRateDegSec: get("velocities/r-rad_sec") * rad,
        specificForceRightG: get("accelerations/a-pilot-y-ft_sec2") / G_FPS2,
        specificForceDownG: get("accelerations/a-pilot-z-ft_sec2") / G_FPS2,
        engineRpm: get("propulsion/engine/engine-rpm"),
        exhaustF: get("propulsion/engine/egt-degF"),
        fuelFlowGph: get("propulsion/engine/fuel-flow-rate-gph"),
        oilF: get("propulsion/engine/oil-temperature-degF"),
        oilPsi: get("propulsion/engine/oil-pressure-psi"),
        fuelLeftLb: get("propulsion/tank/contents-lbs"),
        fuelRightLb: get("propulsion/tank[1]/contents-lbs"),
        flapsDeg: get("fcs/flap-pos-deg"),
        pitchTrim: -get("fcs/pitch-trim-cmd-norm"),
      },
      truth: {
        position: { latDeg: get("position/lat-geod-deg"), lonDeg: get("position/long-gc-deg") },
        altitude: feetMsl(get("position/h-sl-ft")),
        heightAboveGround: feet(get("position/h-agl-ft")),
        calibratedKt: get("velocities/vc-kts"),
        trueAirspeedKt: get("velocities/vtrue-kts"),
        groundSpeedKt: get("velocities/vg-fps") / FPS_PER_KT,
        eastKt: get("velocities/v-east-fps") / FPS_PER_KT,
        northKt: get("velocities/v-north-fps") / FPS_PER_KT,
        verticalSpeedFpm: get("velocities/h-dot-fps") * 60,
        angleOfAttackDeg: get("aero/alpha-rad") * rad,
        sideslipDeg: get("aero/beta-rad") * rad,
        loadFactorG: get("accelerations/Nz"),
        weightLb: get("inertia/weight-lbs"),
        powerHp: get("propulsion/engine/power-hp"),
        wheelsOnGround: WHEELS.some((p) => get(p) > 0),
        structureContact: STRUCTURE.some((p) => get(p) > 0),
      },
    };
    if (!Number.isFinite(state.truth.altitude + state.sensors.pitchDeg + state.truth.calibratedKt)) throw new Error("the flight model diverged");
    return state;
  }

  destroy(): void {
    this.#sim.destroy();
  }
}
