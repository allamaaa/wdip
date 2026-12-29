import { expect, test } from "vitest";
import { degTrue } from "../../src/units/angles.ts";
import { flyCoupledIls } from "../../tools/flight/coupledFlight.ts";
import { nav } from "../navData.ts";

/** Same limits as in smooth air: a third of full scale for the localizer and half for the glideslope (FAA AC 120-29A, appendix 2, 6.2.1). */
test.each([
  ["KGFK/35L", "left", 300, 1], ["KGFK/35L", "right", 60, 2], ["KFAR/18", "right", 240, 3], ["KFAR/18", "left", 120, 4], ["KFAR/36", "right", 60, 4], ["KFAR/36", "left", 300, 5],
] as const)("coupled ILS %s from the %s in moderate turbulence, wind from %i, pattern %i", async (runway, side, windFrom, seed) => {
  const f = await flyCoupledIls(nav, `runway:${runway}`, side, { windFromTrue: degTrue(windFrom), windKt: 15, turbulence: "moderate" }, { seed });
  expect(f.status).toBe("running");
  expect(f.modes.at(-1)).toBe("APR GS");
  expect(f.localizer.max).toBeLessThan(1 / 3);
  expect(f.glideslope.max).toBeLessThan(1 / 2);
  expect(f.largestAltitudeErrorFt).toBeLessThan(50);
  expect(Math.abs(f.rightFt)).toBeLessThan(100);
  expect(Math.abs(f.abovePathFt)).toBeLessThan(25);
});
