import { describe, expect, test } from "vitest";
import { latLon } from "../../src/geo/geodesy.ts";
import { airspeedFromPressureKt, altitudeFromPressureFt } from "../../src/instruments/atmosphere.ts";
import { Compass } from "../../src/instruments/compass.ts";
import { SixPack } from "../../src/instruments/sixPack.ts";
import type { Sensors } from "../../src/sim/flightModel.ts";
import { degTrue, variationEast } from "../../src/units/angles.ts";

const PSF = (pascal: number): number => pascal / 47.88025898;
const STEP = 1 / 120;
const PLACE = latLon(47.95, -97.18);
const level: Sensors = {
  staticPressurePsf: PSF(90812), totalPressurePsf: PSF(92442), pitchDeg: 0, rollDeg: 0, headingTrue: degTrue(90),
  rollRateDegSec: 0, pitchRateDegSec: 0, yawRateDegSec: 0, specificForceRightG: 0, specificForceDownG: -1,
  engineRpm: 2300, exhaustF: 1300, fuelFlowGph: 8, oilF: 150, oilPsi: 65, fuelLeftLb: 100, fuelRightLb: 100, flapsDeg: 0, pitchTrim: 0,
};
const run = (pack: SixPack, seconds: number, at: (t: number) => Sensors, place: (t: number) => typeof PLACE = () => PLACE): void => {
  for (let i = 1; i <= Math.round(seconds / STEP); i++) pack.update(at(i * STEP), place(i * STEP), STEP);
};
const pack = (sensors = level): SixPack => new SixPack(sensors, PLACE, variationEast(3));

describe("altimeter and airspeed indicator", () => {
  // Pressures of the ICAO standard atmosphere, from its published table.
  test.each([[0, 101325], [1000, 97717], [5000, 84307], [10000, 69682]])("shows %i ft at the standard pressure of that altitude", (ft, pascal) => {
    expect(Math.abs(altitudeFromPressureFt(PSF(pascal), 29.92126) - ft)).toBeLessThan(2);
  });

  test("0.01 inHg of setting is 9.2 ft near sea level", () => {
    const at = (setting: number): number => altitudeFromPressureFt(PSF(101325), setting);
    // Hydrostatic: R T / (g P) = 8434.5 m of air per atmosphere, or 924.9 ft per inHg.
    expect(at(29.93) - at(29.92)).toBeCloseTo(9.249, 1);
    expect(at(29.42)).toBeLessThan(0);
  });

  test("shows 100 kt for the impact pressure of 100 kt at sea level", () => {
    const v = (100 * 1852) / 3600, mach = v / 340.294;
    const impact = 0.5 * 1.225 * v * v * (1 + mach ** 2 / 4 + mach ** 4 / 40);
    expect(airspeedFromPressureKt(PSF(101325 + impact), PSF(101325))).toBeCloseTo(100, 2);
    expect(airspeedFromPressureKt(PSF(101325), PSF(101325))).toBe(0);
  });

  test("the setting stays within its window and on whole hundredths", () => {
    const p = pack();
    p.setAltimeter(35);
    expect(p.read().altimeterSettingInHg).toBe(31);
    p.setAltimeter(29.92 + 0.01 * 3);
    expect(p.read().altimeterSettingInHg).toBe(29.95);
  });
});

describe("vertical speed indicator", () => {
  test("settles in 6 to 9 seconds after a climb begins", () => {
    // 500 ft/min of pressure altitude at a constant rate.
    const at = (t: number): Sensors => {
      const ft = (500 / 60) * t + 3000;
      return { ...level, staticPressurePsf: PSF(101325 * (1 - ft / 145442.16) ** 5.25588) };
    };
    const p = pack(at(0));
    run(p, 6, at);
    expect(p.read().verticalSpeedFpm).toBeGreaterThan(445);
    expect(p.read().verticalSpeedFpm).toBeLessThan(475);
    const q = pack(at(0));
    run(q, 9, at);
    expect(q.read().verticalSpeedFpm).toBeGreaterThan(475);
    expect(q.read().verticalSpeedFpm).toBeLessThan(501);
  });
});

describe("turn coordinator", () => {
  test("a steady standard-rate turn puts the wing on the mark", () => {
    const bank = (16 * Math.PI) / 180;
    const p = pack();
    run(p, 5, () => ({ ...level, rollDeg: 16, yawRateDegSec: 3 * Math.cos(bank), pitchRateDegSec: 3 * Math.sin(bank) }));
    expect(p.read().turnRateDegSec).toBeCloseTo(3, 2);
  });
  test("rolling moves it before the turn begins, in the same direction", () => {
    const p = pack();
    run(p, 0.5, () => ({ ...level, rollRateDegSec: -10 }));
    expect(p.read().turnRateDegSec).toBeLessThan(-2);
  });
  test("the ball falls to the low side of a slip", () => {
    // Left wing low without turning: the lift tilts left, and gravity pulls the ball to the left.
    const p = pack();
    run(p, 3, () => ({ ...level, rollDeg: -10, specificForceRightG: Math.sin((10 * Math.PI) / 180), specificForceDownG: -Math.cos((10 * Math.PI) / 180) }));
    expect(p.read().ballDeg).toBeCloseTo(-10, 1);
  });
});

describe("heading indicator", () => {
  test("starts at the magnetic heading: east variation is subtracted", () => {
    expect(pack().read().headingIndicated).toBeCloseTo(87, 9);
  });
  test("reads low by the earth's rotation: 15.04 deg/h times the sine of the latitude", () => {
    const p = pack();
    run(p, 900, () => level);
    expect(p.read().headingIndicated - 87).toBeCloseTo(-15.041 * 0.25 * Math.sin((47.95 * Math.PI) / 180), 2);
  });
  test("flying east adds the convergence of the meridians", () => {
    const still = pack(), moving = pack();
    run(still, 60, () => level);
    run(moving, 60, () => level, (t) => latLon(47.95, -97.18 + t / 600));
    expect(moving.read().headingIndicated - still.read().headingIndicated).toBeCloseTo(-0.1 * Math.sin((47.95 * Math.PI) / 180), 6);
  });
  test("the knob turns the card, through north", () => {
    const p = pack({ ...level, headingTrue: degTrue(2) });
    expect(p.read().headingIndicated).toBeCloseTo(359, 9);
    p.turnHeadingCard(4);
    expect(p.read().headingIndicated).toBeCloseTo(3, 9);
  });
});

describe("compass", () => {
  const steady = (c: Compass, seconds: number, s: Sensors): void => { for (let i = 0; i < seconds / STEP; i++) c.update(s, 100, variationEast(3), STEP); };
  test("reads the magnetic heading in steady flight, and nothing in a turn or just after it", () => {
    const c = new Compass();
    steady(c, 4, level);
    expect(c.read()).toBeCloseTo(87, 9);
    steady(c, 0.1, { ...level, rollDeg: 15, yawRateDegSec: 2.9 });
    expect(c.read()).toBeNull();
    steady(c, 1, level);
    expect(c.read()).toBeNull();
  });
  test("reads nothing while accelerating", () => {
    const c = new Compass();
    for (let i = 0; i < 600; i++) c.update(level, 60 + i * STEP * 2, variationEast(3), STEP);
    expect(c.read()).toBeNull();
  });
});
