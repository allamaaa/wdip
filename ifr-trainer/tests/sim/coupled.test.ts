/**
 * Coupled ILS approaches: the criterion of Milestone 4. The limits and height ranges come from FAA AC 120-29A, appendix 2, 6.2.1: the
 * localizer within 50 microamperes (a third of full scale) from 1,000 to 200 ft, and the glideslope within 75 (half of full scale) from
 * 700 to 200 ft, on at least nine approaches to three facilities, without sustained oscillation.
 */
import { describe, expect, test } from "vitest";
import { degTrue } from "../../src/units/angles.ts";
import { flyCoupledIls } from "../../tools/flight/coupledFlight.ts";
import { nav } from "../navData.ts";

describe.each([["KGFK/35L", 0], ["KFAR/18", 180], ["KFAR/36", 0]] as const)("coupled ILS %s", (runway, course) => {
  test.each([["calm air", 0, "right"], ["15 kt from the left", 270, "left"], ["15 kt from the right", 90, "right"]] as const)("in %s", async (name, windFrom, side) => {
    const f = await flyCoupledIls(nav, `runway:${runway}`, side, name === "calm air" ? {} : { windFromTrue: degTrue((course + windFrom) % 360), windKt: 15 });
    expect(f.status).toBe("running");
    expect(f.modes.at(-1)).toBe("APR GS");
    // Without turbulence the autopilot has no excuse: a tenth of what the circular allows.
    expect(f.localizer.max).toBeLessThan(1 / 30);
    expect(f.glideslope.max).toBeLessThan(1 / 20);
    expect(f.overshoot).toBeLessThan(0.35);
    expect(f.swings).toBeLessThanOrEqual(1);
    expect(f.largestBankDeg).toBeLessThan(20);
    expect(f.largestAltitudeErrorFt).toBeLessThan(10);
    expect(Math.abs(f.rightFt)).toBeLessThan(25);
    expect(Math.abs(f.abovePathFt)).toBeLessThan(8);
    expect(f.below.localizer).toBeLessThan(0.05);
    expect(f.below.glideslope).toBeLessThan(0.1);
  });
});
