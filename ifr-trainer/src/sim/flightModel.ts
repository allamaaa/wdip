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

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

export class FlightModel {
  readonly #sim: JSBSimSdk;
  readonly #known: ReadonlySet<string>;
  readonly #messages: string[];

  private constructor(sim: JSBSimSdk, messages: string[]) {
    this.#sim = sim;
    this.#messages = messages;
    this.#known = new Set(sim.getPropertyCatalog().map((line) => line.trim().replace(/ \([RW]+\)$/, "")));
  }

  /** Loads the aircraft and places it. A new flight always gets a new instance, so nothing is left over from the last one. */
  static async create(
    runtime: Runtime, aircraft: AircraftSource, start: Start, weather: Weather, controls: Controls,
    options: { readonly seed?: number; readonly extraPayloadLb?: number } = {},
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
    const model = new FlightModel(sim, messages);
    model.#begin(start, weather, controls, options.seed ?? 1, options.extraPayloadLb ?? 0);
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

  #begin(start: Start, weather: Weather, controls: Controls, seed: number, extraPayloadLb: number): void {
    // Passengers in the rear seats, for flights at a higher weight.
    this.#set("inertia/pointmass-weight-lbs[2]", extraPayloadLb / 2);
    this.#set("inertia/pointmass-weight-lbs[3]", extraPayloadLb / 2);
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
    if (start.kind === "air") this.#set("ic/vc-kts", start.calibratedKt);
    this.#applyInitialConditions();
    this.#set("propulsion/set-running", -1);
    if (start.kind === "air") {
      try {
        this.#sim.doTrim(TrimMode.tFull);
      } catch {
        throw new Error("the aircraft cannot fly steadily at this speed and altitude");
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
    const fps = weather.windKt * FPS_PER_KT, from = weather.windFromTrue * DEG;
    const attitude = (["phi", "theta", "psi"] as const).map((angle) => this.get(`attitude/${angle}-rad`));
    const north = this.get("velocities/v-north-fps") - fps * Math.cos(from);
    const east = this.get("velocities/v-east-fps") - fps * Math.sin(from);
    const down = this.get("velocities/v-down-fps");
    const velocity = (): void => {
      this.#set("ic/vn-fps", north);
      this.#set("ic/ve-fps", east);
      this.#set("ic/vd-fps", down);
    };
    velocity();
    this.#set("ic/phi-rad", attitude[0]!);
    this.#set("ic/theta-rad", attitude[1]!);
    this.#set("ic/psi-true-rad", attitude[2]!);
    velocity(); // Again: setting the attitude can turn the velocity with it.
    this.#set("ic/vw-mag-fps", fps);
    this.#set("ic/vw-dir-deg", (weather.windFromTrue + 180) % 360); // The direction it blows to, see above.
    this.#applyInitialConditions();
  }

  /** Lets the aircraft sink onto its landing gear, with the engine idling and the brakes on. */
  #settle(): void {
    this.#set("fcs/left-brake-cmd-norm", 1);
    this.#set("fcs/right-brake-cmd-norm", 1);
    for (let i = 0; i < 5 * STEP_HZ; i++) this.#sim.run();
  }

  #wind(weather: Weather): void {
    const fps = weather.windKt * FPS_PER_KT;
    this.#set("atmosphere/wind-north-fps", -fps * Math.cos(weather.windFromTrue * DEG));
    this.#set("atmosphere/wind-east-fps", -fps * Math.sin(weather.windFromTrue * DEG));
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
