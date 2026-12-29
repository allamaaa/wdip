import type { Quantity } from "./quantity.ts";

/** Direction relative to true (geographic) north, degrees in [0, 360). */
export type DegTrue = Quantity<"deg-true">;
/** Direction relative to magnetic north, degrees in [0, 360). */
export type DegMag = Quantity<"deg-mag">;
/**
 * Angle from true north to a magnetic reference, degrees, EAST POSITIVE.
 * Used both for magnetic variation (changes with time and place) and for a navaid's station declination
 * (fixed when the station was aligned). The type is shared; the field name says which one it is.
 */
export type VariationEastDeg = Quantity<"deg-variation-east">;

export const DEG = Math.PI / 180;

/** Normalizes to [0, 360). */
export function normalize360(deg: number): number {
  if (!Number.isFinite(deg)) throw new RangeError(`angle must be finite, got ${deg}`);
  const r = deg % 360;
  const positive = r < 0 ? r + 360 : r;
  // A tiny negative input rounds up to exactly 360, which is outside the half-open range. `+ 0` also clears -0.
  return positive >= 360 ? 0 : positive + 0;
}

/** Normalizes to [-180, 180). */
export function normalize180(deg: number): number {
  return normalize360(deg + 180) - 180;
}

/** Signed shortest turn from `from` to `to`; positive is clockwise. Both must share a north reference. */
export function angleDifference<T extends DegTrue | DegMag>(to: T, from: T): number {
  return normalize180(to - from);
}

export const degTrue = (deg: number): DegTrue => normalize360(deg) as DegTrue;
export const degMag = (deg: number): DegMag => normalize360(deg) as DegMag;

export function variationEast(deg: number): VariationEastDeg {
  if (!Number.isFinite(deg) || Math.abs(deg) > 180) throw new RangeError(`variation out of range: ${deg}`);
  return (deg + 0) as VariationEastDeg;
}

/** magnetic = true - east variation ("east is least"). */
export const trueToMagnetic = (t: DegTrue, v: VariationEastDeg): DegMag => degMag(t - v);
/** true = magnetic + east variation. */
export const magneticToTrue = (m: DegMag, v: VariationEastDeg): DegTrue => degTrue(m + v);

export const reciprocalTrue = (t: DegTrue): DegTrue => degTrue(t + 180);
export const reciprocalMagnetic = (m: DegMag): DegMag => degMag(m + 180);
