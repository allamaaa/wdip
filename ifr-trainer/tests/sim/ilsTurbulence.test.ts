import { expect, test } from "vitest";
import { degTrue } from "../../src/units/angles.ts";
import { flyIls } from "../../tools/flight/instrumentPilot.ts";
import { nav } from "../navData.ts";

test.each([1, 2, 3])("ILS KGFK/35L in moderate turbulence and wind stays within the 3/4 scale of FAA-S-ACS-8C, pattern %i", async (seed) => {
  const f = await flyIls(nav, "runway:KGFK/35L", { windFromTrue: degTrue(300), windKt: 15, turbulence: "moderate" }, seed);
  expect(f.status).toBe("running");
  expect(f.localizer.max).toBeLessThan(0.75);
  expect(f.glideslope.max).toBeLessThan(0.75);
});
