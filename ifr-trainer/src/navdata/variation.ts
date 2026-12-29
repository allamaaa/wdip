import { DEG, variationEast, type VariationEastDeg } from "../units/angles.ts";
import type { LatLon } from "../geo/geodesy.ts";
import type { WaypointsFile } from "./schema.ts";

/**
 * Present magnetic variation anywhere in the region, as a plane fitted to the values that the FAA publishes for every fix of
 * the current cycle. This is what a compass senses. It is neither an airport's variation of record nor a VOR's declination.
 */
export function variationModel(file: WaypointsFile): (at: LatLon) => VariationEastDeg {
  const points = file.waypoints.flatMap((w) =>
    w.position.method === "unavailable" || w.magneticVariation.method === "unavailable"
      ? [] : [{ ...w.position.value, variation: w.magneticVariation.value as number }]);
  if (points.length < 3) throw new Error("at least three fixes with a published variation are needed");
  const mean = (f: (p: (typeof points)[number]) => number): number => points.reduce((sum, p) => sum + f(p), 0) / points.length;
  const lat0 = mean((p) => p.latDeg), lon0 = mean((p) => p.lonDeg), variation0 = mean((p) => p.variation);
  const shrink = Math.cos(lat0 * DEG);
  const x = (p: LatLon): number => (p.lonDeg - lon0) * shrink;
  const y = (p: LatLon): number => p.latDeg - lat0;
  // Least squares about the mean: a 2 x 2 system for the eastward and northward slopes.
  const xx = mean((p) => x(p) ** 2), yy = mean((p) => y(p) ** 2), xy = mean((p) => x(p) * y(p));
  const xv = mean((p) => x(p) * (p.variation - variation0)), yv = mean((p) => y(p) * (p.variation - variation0));
  const determinant = xx * yy - xy * xy;
  if (determinant < 1e-9) throw new Error("the fixes lie on one line, so the variation cannot be fitted");
  const east = (xv * yy - yv * xy) / determinant, north = (yv * xx - xv * xy) / determinant;
  return (at) => variationEast(variation0 + east * x(at) + north * y(at));
}
