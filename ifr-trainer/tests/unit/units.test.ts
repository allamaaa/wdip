import { describe, expect, it } from "vitest";
import {
  angleDifference, degMag, degTrue, magneticToTrue, normalize180, normalize360, reciprocalMagnetic, reciprocalTrue,
  trueToMagnetic, variationEast,
} from "../../src/units/angles.ts";
import {
  feet, feetToMeters, kilohertz, kilohertzToMegahertzText, megahertzTextToKilohertz, meters, metersToFeet,
  metersToNauticalMiles, nauticalMiles, nauticalMilesToMeters,
} from "../../src/units/quantity.ts";

describe("lengths", () => {
  it("uses the exact international foot and nautical mile", () => {
    expect(feetToMeters(feet(1))).toBe(0.3048);
    expect(nauticalMilesToMeters(nauticalMiles(1))).toBe(1852);
    expect(metersToFeet(meters(1852))).toBeCloseTo(6076.11549, 5);
    expect(metersToNauticalMiles(meters(1852))).toBe(1);
  });
  it("rejects non-finite values", () => {
    expect(() => feet(NaN)).toThrow(RangeError);
    expect(() => meters(Infinity)).toThrow(RangeError);
  });
});

describe("frequencies", () => {
  it("converts MHz text to exact kHz", () => {
    expect(megahertzTextToKilohertz("109.1")).toBe(109100);
    expect(megahertzTextToKilohertz("118.075")).toBe(118075);
    expect(megahertzTextToKilohertz("121")).toBe(121000);
  });
  it.each(["", "abc", "109.1234", "-109.1", "109.", "1e2"])("rejects %j", (t) => {
    expect(() => megahertzTextToKilohertz(t)).toThrow(RangeError);
  });
  it("rejects fractional or non-positive kHz", () => {
    expect(() => kilohertz(109100.5)).toThrow(RangeError);
    expect(() => kilohertz(0)).toThrow(RangeError);
  });
  it("formats MHz with the digits the channel needs", () => {
    expect(kilohertzToMegahertzText(kilohertz(109100))).toBe("109.10");
    expect(kilohertzToMegahertzText(kilohertz(118075))).toBe("118.075");
  });
});

describe("angles", () => {
  it.each([[0, 0], [360, 0], [-1, 359], [725, 5], [-720, 0], [-1e-15, 0]])("normalize360(%d) = %d", (a, b) => {
    expect(normalize360(a)).toBe(b);
  });
  it.each([[180, -180], [-180, -180], [190, -170], [-190, 170], [0, 0]])("normalize180(%d) = %d", (a, b) => {
    expect(normalize180(a)).toBe(b);
  });
  it("gives the signed shortest turn across north", () => {
    expect(angleDifference(degTrue(5), degTrue(355))).toBe(10);
    expect(angleDifference(degTrue(355), degTrue(5))).toBe(-10);
  });
  it("applies 'east is least'", () => {
    // 10° east variation: a true course of 100° reads 090° on the compass.
    expect(trueToMagnetic(degTrue(100), variationEast(10))).toBe(90);
    expect(trueToMagnetic(degTrue(100), variationEast(-10))).toBe(110);
    expect(magneticToTrue(degMag(355), variationEast(10))).toBe(5);
  });
  it("round-trips true -> magnetic -> true", () => {
    for (let t = 0; t < 360; t += 7) {
      for (const v of [-20, -0.5, 0, 3, 17.5]) {
        expect(magneticToTrue(trueToMagnetic(degTrue(t), variationEast(v)), variationEast(v))).toBeCloseTo(t, 10);
      }
    }
  });
  it("computes reciprocals", () => {
    expect(reciprocalTrue(degTrue(270))).toBe(90);
    expect(reciprocalMagnetic(degMag(10))).toBe(190);
  });
});
