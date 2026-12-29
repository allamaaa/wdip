import { latLon, toEnu, type LatLon } from "../../src/geo/geodesy.ts";
import { meters, metersToNauticalMiles } from "../../src/units/quantity.ts";

/**
 * Distance from a point to the line joining two places, in nautical miles. Works in a tangent plane at the midpoint,
 * which is off by well under 0.1% at regional distances: fine for deciding what to include, not for navigation.
 */
export function distanceToCorridorNmi(p: LatLon, a: LatLon, b: LatLon): number {
  const origin = latLon((a.latDeg + b.latDeg) / 2, (a.lonDeg + b.lonDeg) / 2);
  const [P, A, B] = [p, a, b].map((x) => toEnu(origin, 0, x, 0)) as [ReturnType<typeof toEnu>, ReturnType<typeof toEnu>, ReturnType<typeof toEnu>];
  const [dx, dy] = [B.eastM - A.eastM, B.northM - A.northM];
  const lengthSq = dx * dx + dy * dy;
  const along = lengthSq === 0 ? 0 : ((P.eastM - A.eastM) * dx + (P.northM - A.northM) * dy) / lengthSq;
  const t = Math.min(1, Math.max(0, along));
  return metersToNauticalMiles(meters(Math.hypot(P.eastM - (A.eastM + t * dx), P.northM - (A.northM + t * dy))));
}

/** Distance to the nearest leg of the path through all the points, in the given order. */
export function distanceToPathNmi(p: LatLon, route: readonly LatLon[]): number {
  if (route.length === 1) return distanceToCorridorNmi(p, route[0]!, route[0]!);
  return Math.min(...route.slice(1).map((b, i) => distanceToCorridorNmi(p, route[i]!, b)));
}
