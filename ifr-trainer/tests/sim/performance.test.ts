import { expect, test } from "vitest";
import { AIRSPEED_LIMITS_KT, MAX_RPM } from "../../src/sim/aircraft.ts";
import { climbRateFpm, levelFlight, MAX_WEIGHT_PAYLOAD_LB, maxLevelSpeed, REFERENCE, stallSpeedKcas } from "../../tools/flight/performance.ts";

/** Tolerances and their reasons: PROGRESS.md, Milestone 2. */
test("stall speeds are within 5 kt of the reference, and the airspeed markings show them", async () => {
  const clean = await stallSpeedKcas(0, MAX_WEIGHT_PAYLOAD_LB), flaps = await stallSpeedKcas(30, MAX_WEIGHT_PAYLOAD_LB);
  expect(Math.abs(clean - REFERENCE.stallCleanKcas)).toBeLessThan(5);
  expect(Math.abs(flaps - REFERENCE.stallFlapsKcas)).toBeLessThan(5);
  expect(Math.round(clean)).toBe(AIRSPEED_LIMITS_KT.stallClean);
  expect(Math.round(flaps)).toBe(AIRSPEED_LIMITS_KT.stallFlaps30);
});

test("the climb rate at maximum weight is within 15 % of the reference, and a light aircraft climbs better", async () => {
  const heavy = await climbRateFpm(50, MAX_WEIGHT_PAYLOAD_LB);
  expect(Math.abs(heavy / REFERENCE.climbSeaLevelFpm - 1)).toBeLessThan(0.15);
  expect(await climbRateFpm(50, 0)).toBeGreaterThan(heavy + 200);
});

test("the top speed within the engine limit is within 5 % of the reference", async () => {
  const top = await maxLevelSpeed(50, MAX_WEIGHT_PAYLOAD_LB);
  expect(top.rpm).toBeLessThanOrEqual(MAX_RPM);
  expect(Math.abs(top.trueAirspeedKt / REFERENCE.maxSpeedSeaLevelKt - 1)).toBeLessThan(0.05);
});

test("more speed needs more power, on the front side of the power curve", async () => {
  const levels = await Promise.all([80, 90, 100, 110, 120].map((kt) => levelFlight(3000, kt, 0)));
  const powers = levels.map((l) => l!.powerHp);
  expect(powers).toEqual([...powers].sort((a, b) => a - b));
});
