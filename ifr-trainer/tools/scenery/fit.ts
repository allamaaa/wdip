/** Makes the ground meet the runways: USGS heights and FAA threshold elevations differ by a few feet. */
import { geodesicInverse, type LatLon } from "../../src/geo/geodesy.ts";
import { Ground, type GridShape } from "../../src/scenery/ground.ts";
import { DEG } from "../../src/units/angles.ts";

export interface ControlPoint { readonly end: string; readonly position: LatLon; readonly heightM: number }

/** The shift is complete up to the first distance from the nearest threshold, and fades out at the second. */
const FULL_WITHIN_M = 3000, NONE_BEYOND_M = 6000;
/** Two sources that differ by more than this describe different ground. */
export const MAX_SHIFT_M = 3;
const TOLERANCE_M = 0.002, MAX_ROUNDS = 50;

/**
 * Shifts the heights near the control points, so that the surface passes through each of them. The shift between them is an average,
 * weighted by the inverse square of the distance. Hence crossing runways share one surface.
 */
export function fitGround(shape: GridShape, heights: Float64Array, points: readonly ControlPoint[]): Float64Array {
  const fitted = Float64Array.from(heights), ground = new Ground(shape, fitted);
  const near: { at: number; weights: number[]; share: number }[] = [];
  for (let row = 0; row < shape.rows; row++) {
    for (let column = 0; column < shape.columns; column++) {
      const p = ground.position(row, column);
      const distances = points.map(({ position: q }) => {
        const north = (p.latDeg - q.latDeg) * 111_200, east = (p.lonDeg - q.lonDeg) * 111_320 * Math.cos(q.latDeg * DEG);
        return Math.hypot(north, east);
      });
      const nearest = Math.min(...distances);
      if (nearest >= NONE_BEYOND_M) continue;
      const weights = distances.map((d) => 1 / Math.max(d, 1) ** 2), sum = weights.reduce((a, b) => a + b, 0);
      const t = Math.min(1, Math.max(0, (NONE_BEYOND_M - nearest) / (NONE_BEYOND_M - FULL_WITHIN_M)));
      near.push({ at: row * shape.columns + column, weights: weights.map((w) => w / sum), share: t * t * (3 - 2 * t) });
    }
  }
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const missing = points.map((p) => p.heightM - ground.heightM(p.position));
    if (round === 0) missing.forEach((m, i) => { if (Math.abs(m) > MAX_SHIFT_M) throw new Error(`${points[i]!.end}: FAA and USGS elevations differ by ${m.toFixed(1)} m`); });
    if (missing.every((m) => Math.abs(m) < TOLERANCE_M)) return fitted;
    for (const { at, weights, share } of near) fitted[at]! += share * weights.reduce((sum, w, i) => sum + w * missing[i]!, 0);
  }
  throw new Error("the ground could not be fitted to the runways");
}

/** Largest slope along a runway, rise over run, between points 100 m apart. */
export function steepest(ground: Ground, from: LatLon, to: LatLon): number {
  const steps = Math.round(geodesicInverse(from, to).distance / 100);
  const height = (i: number): number => ground.heightM({
    latDeg: from.latDeg + (to.latDeg - from.latDeg) * i / steps, lonDeg: from.lonDeg + (to.lonDeg - from.lonDeg) * i / steps,
  });
  return Math.max(...Array.from({ length: steps }, (_, i) => Math.abs(height(i + 1) - height(i)) / 100));
}
