import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { latLon } from "../../src/geo/geodesy.ts";
import { waypointsFileSchema } from "../../src/navdata/index.ts";
import { variationModel } from "../../src/navdata/variation.ts";

const file = waypointsFileSchema.parse(JSON.parse(readFileSync(new URL("../../public/navdata/v1/waypoints.json", import.meta.url), "utf8")));
const variationAt = variationModel(file);

test("reproduces the variation that the FAA publishes for every fix, within its rounding to 0.1 deg", () => {
  let compared = 0;
  for (const w of file.waypoints) {
    if (w.position.method === "unavailable" || w.magneticVariation.method === "unavailable") continue;
    expect(Math.abs(variationAt(w.position.value) - w.magneticVariation.value), w.key).toBeLessThan(0.1);
    compared++;
  }
  expect(compared).toBeGreaterThan(100);
});

test("agrees with the World Magnetic Model at both airports", () => {
  // Independent values: npm package geomagnetism 0.2.0 (WMM coefficients of NOAA) for 2026-12-29.
  expect(Math.abs(variationAt(latLon(47.95, -97.18)) - 2.764)).toBeLessThan(0.1);
  expect(Math.abs(variationAt(latLon(46.92, -96.82)) - 2.511)).toBeLessThan(0.1);
});

test("refuses to guess from too few fixes", () => {
  expect(() => variationModel({ ...file, waypoints: file.waypoints.slice(0, 2) })).toThrow("at least three");
});
