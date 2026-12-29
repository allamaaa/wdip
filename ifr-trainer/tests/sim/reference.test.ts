import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { latLon } from "../../src/geo/geodesy.ts";
import type { Controls } from "../../src/sim/flightModel.ts";
import { degTrue } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { aircraft, Flight, inAir } from "../../tools/flight/flight.ts";

const json = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), "utf8"));
const scenario = json("reference-scenario") as {
  start: Record<"latDeg" | "lonDeg" | "headingTrue" | "groundElevationFt" | "altitudeFt" | "calibratedKt" | "windFromTrue" | "windKt", number>;
  seconds: number; inputs: { at: number; set: Record<string, number> }[]; record: string[];
};
const native = json("native-reference") as { jsbsim: string; files: Record<string, string>; trim: { pitchTrim: number; throttle: number }; samples: number[][] };

const CONTROL: Record<string, (v: number) => Partial<Controls>> = {
  "fcs/elevator-cmd-norm": (v) => ({ yokePitch: -v }), "fcs/aileron-cmd-norm": (v) => ({ yokeRoll: v }),
  "fcs/rudder-cmd-norm": (v) => ({ rudder: -v }), "fcs/throttle-cmd-norm": (v) => ({ throttle: v }), "fcs/flap-cmd-norm": (v) => ({ flapsDeg: v * 30 }),
};

test("the reference was flown with the present aircraft files", () => {
  const hashes = Object.fromEntries(Object.entries(aircraft).map(([name, text]) => [name, createHash("sha256").update(text).digest("hex")]));
  expect(native.files).toEqual(hashes);
});

test("90 seconds of maneuvers match the native build of JSBSim", async () => {
  const s = scenario.start;
  const flight = await Flight.start(
    inAir(s.altitudeFt, s.calibratedKt, { position: latLon(s.latDeg, s.lonDeg), headingTrue: degTrue(s.headingTrue), groundElevation: feetMsl(s.groundElevationFt) }),
    {}, { windFromTrue: degTrue(s.windFromTrue), windKt: s.windKt },
  );
  expect(flight.controls.pitchTrim).toBeCloseTo(-native.trim.pitchTrim, 9);
  expect(flight.controls.throttle).toBeCloseTo(native.trim.throttle, 9);
  for (let second = 0; second <= scenario.seconds; second++) {
    for (const input of scenario.inputs.filter((i) => i.at === second)) {
      for (const [name, value] of Object.entries(input.set)) flight.controls = { ...flight.controls, ...CONTROL[name]!(value) };
    }
    scenario.record.forEach((name, i) => {
      expect(Math.abs(flight.model.get(name) - native.samples[second]![i]!), `${name} at ${second} s`).toBeLessThan(1e-6);
    });
    flight.run(1);
  }
});
