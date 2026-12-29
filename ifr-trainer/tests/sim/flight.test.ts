import { describe, expect, test } from "vitest";
import { geodesicInverse } from "../../src/geo/geodesy.ts";
import { airspeedFromPressureKt, altitudeFromPressureFt } from "../../src/instruments/atmosphere.ts";
import type { Controls, FlightState } from "../../src/sim/flightModel.ts";
import { angleDifference, degTrue } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { CALM, Flight, inAir, onGround } from "../../tools/flight/flight.ts";
import { holdPitch } from "../../tools/flight/performance.ts";

const limit = (v: number): number => Math.min(1, Math.max(-1, v));
const holdBank = (s: FlightState, bankDeg: number): number => limit(0.03 * (bankDeg - s.sensors.rollDeg) - 0.01 * s.sensors.rollRateDegSec);

describe("signs of the controls", () => {
  const after = async (seconds: number, controls: Partial<Controls>): Promise<FlightState> => (await Flight.start(inAir(3000, 100))).run(seconds, () => controls);
  test("pulling raises the nose, pushing lowers it", async () => {
    expect((await after(1, { yokePitch: 0.1 })).sensors.pitchDeg).toBeGreaterThan(2);
    expect((await after(1, { yokePitch: -0.1 })).sensors.pitchDeg).toBeLessThan(-2);
  });
  test("right yoke rolls right, right pedal yaws right", async () => {
    const roll = await after(2, { yokeRoll: 0.2 });
    expect(roll.sensors.rollDeg).toBeGreaterThan(10);
    const yaw = await after(1, { rudder: 0.3 });
    expect(angleDifference(yaw.sensors.headingTrue, degTrue(0))).toBeGreaterThan(1);
  });
  test("nose-up trim raises the nose with the yoke released", async () => {
    const f = await Flight.start(inAir(3000, 100));
    expect(f.run(2, (_, c) => ({ pitchTrim: Math.min(c.pitchTrim + 0.001, -0.1) })).sensors.pitchDeg).toBeGreaterThan(2);
  });
  test("flaps go to the selected detent in the time that the model gives them", async () => {
    const f = await Flight.start(inAir(3000, 80));
    expect(f.run(1, () => ({ flapsDeg: 10 })).sensors.flapsDeg).toBeCloseTo(5, 0);
    expect(f.run(2).sensors.flapsDeg).toBeCloseTo(10, 6);
  });
});

describe("steady flight", () => {
  test("a trimmed aircraft holds altitude and speed for two minutes with the wings held level", async () => {
    const f = await Flight.start(inAir(3000, 100));
    f.run(120, (s) => ({ yokeRoll: holdBank(s, 0) }), (s) => {
      expect(Math.abs(s.truth.altitude - 3000)).toBeLessThan(5);
      expect(Math.abs(s.truth.calibratedKt - 100)).toBeLessThan(0.5);
    });
  });
  test("released controls keep it nearly straight for 20 seconds", async () => {
    const s = (await Flight.start(inAir(3000, 105))).run(20);
    expect(Math.abs(s.sensors.rollDeg)).toBeLessThan(5);
  });
  test("a coordinated turn turns at g tan(bank) / V", async () => {
    const f = await Flight.start(inAir(3000, 100));
    const pilot = (s: FlightState): Partial<Controls> => ({
      yokeRoll: holdBank(s, 16), rudder: limit(0.1 * s.truth.sideslipDeg),
      yokePitch: limit(0.002 * (3000 - s.truth.altitude) - 0.0004 * s.truth.verticalSpeedFpm),
    });
    const from = f.run(40, pilot).sensors.headingTrue;
    const s = f.run(10, pilot);
    const theory = ((9.80665 * Math.tan((s.sensors.rollDeg * Math.PI) / 180)) / ((s.truth.trueAirspeedKt * 1852) / 3600)) * (180 / Math.PI);
    expect(Math.abs(angleDifference(s.sensors.headingTrue, from) / 10 - theory)).toBeLessThan(0.1);
  });
  test("fuel burns from both tanks, and the aircraft gets lighter by the same amount", async () => {
    const f = await Flight.start(inAir(3000, 100));
    const before = f.state, after = f.run(60);
    const burned = before.sensors.fuelLeftLb + before.sensors.fuelRightLb - after.sensors.fuelLeftLb - after.sensors.fuelRightLb;
    expect(burned).toBeGreaterThan(0.4); // 4 to 12 gallons per hour
    expect(burned).toBeLessThan(1.2);
    expect(before.truth.weightLb - after.truth.weightLb).toBeCloseTo(burned, 1);
    expect(after.sensors.fuelLeftLb).toBeCloseTo(after.sensors.fuelRightLb, 6);
  });
  test("the engine stops without fuel mixture and restarts in the air", async () => {
    const f = await Flight.start(inAir(3000, 90));
    expect(f.run(5, () => ({ mixture: 0 })).truth.powerHp).toBeLessThan(0);
    expect(f.run(5, () => ({ mixture: 1 })).truth.powerHp).toBeGreaterThan(40);
  });
});

describe("wind and pressure", () => {
  // The ground velocity is the velocity through the air plus that of the wind: the wind triangle, for every quadrant.
  test.each([[0, 270, 20], [0, 0, 20], [0, 180, 20], [90, 0, 25], [350, 310, 40], [220, 140, 15]])(
    "on heading %i, a wind from %i at %i kt gives the track and ground speed of the wind triangle", async (heading, windFrom, windKt) => {
      const f = await Flight.start(inAir(3000, 100, { headingTrue: degTrue(heading) }), {}, { windFromTrue: degTrue(windFrom), windKt });
      const from = f.state;
      expect(from.truth.calibratedKt).toBeCloseTo(100, 1);
      expect(Math.abs(from.truth.sideslipDeg)).toBeLessThan(0.01);
      const s = f.run(60, (x) => ({ yokeRoll: holdBank(x, 0) }));
      expect(Math.abs(s.truth.calibratedKt - 100)).toBeLessThan(0.5);
      expect(Math.abs(angleDifference(s.sensors.headingTrue, degTrue(heading)))).toBeLessThan(1);
      const rad = Math.PI / 180, air = from.truth.trueAirspeedKt;
      const north = air * Math.cos(heading * rad) - windKt * Math.cos(windFrom * rad);
      const east = air * Math.sin(heading * rad) - windKt * Math.sin(windFrom * rad);
      const track = geodesicInverse(from.truth.position, s.truth.position);
      expect(Math.abs(angleDifference(degTrue(track.initialBearing), degTrue(((Math.atan2(east, north) / rad) + 360) % 360)))).toBeLessThan(1);
      expect(Math.abs((track.distance / 1852) * 60 - Math.hypot(north, east))).toBeLessThan(0.7);
    });
  test("wind blows over a parked aircraft: a headwind shows on the airspeed indicator", async () => {
    const f = await Flight.start(onGround(), { brakes: 1 }, { windFromTrue: degTrue(0), windKt: 30 });
    const s = f.run(5);
    expect(Math.abs(airspeedFromPressureKt(s.sensors.totalPressurePsf, s.sensors.staticPressurePsf) - 30)).toBeLessThan(1);
    expect(s.truth.groundSpeedKt).toBeLessThan(0.2);
  });
  test("a wind change in flight takes effect", async () => {
    const f = await Flight.start(inAir(3000, 100));
    f.model.setWeather({ ...CALM, windFromTrue: degTrue(180), windKt: 20 });
    expect(f.run(0.1).truth.calibratedKt).toBeLessThan(85); // Suddenly 20 kt from behind.
  });
  test.each([29.92, 29.1, 30.6])("with the altimeter set to the sea level pressure of %f, it shows the altitude with its temperature error", async (setting) => {
    const f = await Flight.start(inAir(3000, 100), {}, { altimeterSettingInHg: setting });
    // The simulated air has 15 C at sea level at any pressure. The altimeter assumes the standard temperature of that pressure,
    // which is lower by the factor (p / 29.92)^0.1903, and reads low or high by the same factor.
    const expected = 3000 * (setting / 29.92126) ** 0.190263;
    expect(Math.abs(altitudeFromPressureFt(f.state.sensors.staticPressurePsf, setting) - expected)).toBeLessThan(3);
  });
  test("the airspeed computed from the pressures is the calibrated airspeed", async () => {
    for (const kt of [70, 100, 120]) {
      const { sensors, truth } = (await Flight.start(inAir(5000, kt))).state;
      expect(airspeedFromPressureKt(sensors.totalPressurePsf, sensors.staticPressurePsf)).toBeCloseTo(truth.calibratedKt, 1);
    }
  });
  test("turbulence grows with its setting, and the same seed repeats it exactly", async () => {
    const shake = async (turbulence: "none" | "light" | "moderate" | "severe", seed: number): Promise<number> => {
      const f = await Flight.start(inAir(3000, 95), {}, { turbulence }, { seed });
      let sum = 0;
      f.run(20, (s) => ({ yokeRoll: holdBank(s, 0) }), (s) => { sum += (s.truth.loadFactorG - 1) ** 2; });
      return Math.sqrt(sum / 2400);
    };
    const [none, light, moderate, severe, again, other] = await Promise.all([
      shake("none", 7), shake("light", 7), shake("moderate", 7), shake("severe", 7), shake("moderate", 7), shake("moderate", 8),
    ]);
    expect(none).toBeLessThan(0.01);
    expect(light).toBeGreaterThan(0.05);
    expect(moderate).toBeGreaterThan(light);
    expect(severe).toBeGreaterThan(moderate);
    expect(again).toBe(moderate);
    expect(other).not.toBe(moderate);
  });
});

describe("on the ground", () => {
  test("rests on its wheels at the elevation of the field", async () => {
    const f = await Flight.start(onGround({ groundElevation: feetMsl(842) }), { brakes: 1 });
    const from = f.state.truth.position, s = f.run(20);
    expect(s.truth).toMatchObject({ wheelsOnGround: true, structureContact: false });
    expect(s.truth.altitude - s.truth.heightAboveGround).toBeCloseTo(842, 1);
    expect(geodesicInverse(from, s.truth.position).distance).toBeLessThan(0.1);
    expect(Math.abs(s.truth.verticalSpeedFpm)).toBeLessThan(1);
  });
  test("steers with the pedals, and the brakes stop it", async () => {
    const f = await Flight.start(onGround(), { throttle: 0.4 });
    const turned = f.run(8, () => ({ rudder: 0.5 }));
    expect(angleDifference(turned.sensors.headingTrue, degTrue(0))).toBeGreaterThan(10);
    expect(f.run(6, () => ({ rudder: 0, throttle: 0, brakes: 1 })).truth.groundSpeedKt).toBeLessThan(0.2);
  });
  test("takes off and climbs away", async () => {
    const f = await Flight.start(onGround(), { throttle: 1 });
    const s = f.run(45, (x) => ({ yokeRoll: holdBank(x, 0), yokePitch: x.truth.calibratedKt > 55 ? holdPitch(x, 8) : 0 }));
    expect(s.truth.heightAboveGround).toBeGreaterThan(200);
    expect(s.truth.wheelsOnGround).toBe(false);
  });
});

test("an unknown JSBSim property is an error, not zero", async () => {
  const f = await Flight.start(inAir(3000, 100));
  expect(() => f.model.get("velocities/vc-knots")).toThrow("no property");
});
