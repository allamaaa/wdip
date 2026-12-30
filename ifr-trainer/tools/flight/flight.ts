/** Flies the aircraft without a display, for the tests and the performance report. Runs in Node. */
import { readFileSync } from "node:fs";
import { wasmBinaryUrl, wasmModuleUrl } from "@0x62/jsbsim-wasm/wasm";
import { latLon } from "../../src/geo/geodesy.ts";
import { loadScenery } from "../../src/scenery/index.ts";
import { AIRCRAFT_FILES, type AircraftSource } from "../../src/sim/aircraft.ts";
import { FlightModel, STEP_HZ, type Controls, type FlightState, type Runtime, type Start, type Weather } from "../../src/sim/flightModel.ts";
import { degTrue } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";

export const runtime: Runtime = { wasmUrl: wasmBinaryUrl, module: wasmModuleUrl };
export const aircraft = Object.fromEntries(AIRCRAFT_FILES.map((f) =>
  [f, readFileSync(new URL(`../../public/aircraft/kestrel170/${f}`, import.meta.url), "utf8")])) as AircraftSource;

/** The ground of the simulator. */
export const { ground } = await loadScenery(async (name) => new Uint8Array(readFileSync(new URL(`../../public/scenery/v1/${name}`, import.meta.url))).buffer);

export const CALM: Weather = { windFromTrue: degTrue(0), windKt: 0, turbulence: "none", altimeterSettingInHg: 29.92 };
export const NEUTRAL: Controls = {
  yokePitch: 0, yokeRoll: 0, rudder: 0, throttle: 0, mixture: 1, flapsDeg: 0, pitchTrim: 0, brakes: 0,
};
const place = { position: latLon(47.94, -97.18), headingTrue: degTrue(0), groundElevation: feetMsl(0) };
export const onGround = (over: Partial<Start> = {}): Start => ({ ...place, kind: "ground", ...over }) as Start;
export const inAir = (altitude: number, calibratedKt: number, over: object = {}): Start =>
  ({ ...place, kind: "air", altitude: feetMsl(altitude), calibratedKt, ...over });

export class Flight {
  controls: Controls;
  state: FlightState;
  readonly model: FlightModel;
  constructor(model: FlightModel, controls: Controls) {
    this.model = model;
    this.controls = controls;
    this.state = model.read();
  }
  static async start(start: Start, controls: Partial<Controls> = {}, weather: Partial<Weather> = {}, options: Parameters<typeof FlightModel.create>[5] = {}): Promise<Flight> {
    const c = { ...NEUTRAL, ...controls };
    const model = await FlightModel.create(runtime, aircraft, start, { ...CALM, ...weather }, c, options);
    return new Flight(model, start.kind === "air" ? model.trimmedControls(c) : c);
  }
  /** Runs for a time. `pilot` may change the controls at every step. */
  run(seconds: number, pilot?: (s: FlightState, c: Controls) => Partial<Controls>, each?: (s: FlightState) => void): FlightState {
    for (let i = 0; i < Math.round(seconds * STEP_HZ); i++) {
      if (pilot) this.controls = { ...this.controls, ...pilot(this.state, this.controls) };
      this.model.setControls(this.controls);
      this.model.step();
      this.state = this.model.read();
      each?.(this.state);
    }
    return this.state;
  }
}
