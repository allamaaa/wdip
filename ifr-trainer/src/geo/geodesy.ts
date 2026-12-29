import { DEG, degTrue, normalize180, type DegTrue } from "../units/angles.ts";
import { meters, type Meters } from "../units/quantity.ts";

/** Geodetic position: decimal degrees, WGS 84, north and east positive. */
export interface LatLon {
  readonly latDeg: number;
  readonly lonDeg: number;
}

/** WGS 84 defining parameters (NIMA TR8350.2). */
export const WGS84_A = 6378137;
export const WGS84_F = 1 / 298.257223563;
const B = WGS84_A * (1 - WGS84_F);
const E2 = WGS84_F * (2 - WGS84_F);

export function latLon(latDeg: number, lonDeg: number): LatLon {
  if (!(latDeg >= -90 && latDeg <= 90)) throw new RangeError(`latitude out of range: ${latDeg}`);
  if (!(lonDeg >= -180 && lonDeg <= 180)) throw new RangeError(`longitude out of range: ${lonDeg}`);
  return { latDeg, lonDeg };
}

export interface GeodesicInverse {
  readonly distance: Meters;
  /** True azimuth at the start point, toward the end point. */
  readonly initialBearing: DegTrue;
  /** True azimuth of the same line where it reaches the end point, still pointing away from the start. */
  readonly finalBearing: DegTrue;
}

const MAX_ITERATIONS = 200;
const CONVERGENCE_RAD = 1e-12;

function series(cosSqAlpha: number): { A: number; Bc: number } {
  const uSq = (cosSqAlpha * (WGS84_A ** 2 - B ** 2)) / B ** 2;
  return {
    A: 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq))),
    Bc: (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq))),
  };
}

function deltaSigmaOf(Bc: number, sinSigma: number, cosSigma: number, cos2SigmaM: number): number {
  return (
    Bc * sinSigma *
    (cos2SigmaM +
      (Bc / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM ** 2) -
          (Bc / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)))
  );
}

/**
 * Inverse geodesic by Vincenty (1975). Sub-millimeter at simulator distances.
 * Throws for coincident points (bearing undefined) and for near-antipodal points (no convergence).
 */
export function geodesicInverse(from: LatLon, to: LatLon): GeodesicInverse {
  const L = normalize180(to.lonDeg - from.lonDeg) * DEG;
  const U1 = Math.atan((1 - WGS84_F) * Math.tan(from.latDeg * DEG));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(to.latDeg * DEG));
  const [sinU1, cosU1, sinU2, cosU2] = [Math.sin(U1), Math.cos(U1), Math.sin(U2), Math.cos(U2)];
  let lambda = L;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const sinL = Math.sin(lambda);
    const cosL = Math.cos(lambda);
    const y = cosU2 * sinL;
    const x = cosU1 * sinU2 - sinU1 * cosU2 * cosL;
    const sinSigma = Math.hypot(y, x);
    if (sinSigma === 0) throw new RangeError("bearing is undefined between coincident points");
    const cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosL;
    const sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinL) / sinSigma;
    const cosSqAlpha = 1 - sinAlpha ** 2;
    const cos2SigmaM = cosSqAlpha === 0 ? 0 : cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    const previous = lambda;
    lambda =
      L +
      (1 - C) * WGS84_F * sinAlpha *
        (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
    if (Math.abs(lambda - previous) < CONVERGENCE_RAD) {
      const { A, Bc } = series(cosSqAlpha);
      return {
        distance: meters(B * A * (sigma - deltaSigmaOf(Bc, sinSigma, cosSigma, cos2SigmaM))),
        initialBearing: degTrue(Math.atan2(y, x) / DEG),
        finalBearing: degTrue(Math.atan2(cosU1 * sinL, -sinU1 * cosU2 + cosU1 * sinU2 * cosL) / DEG),
      };
    }
  }
  throw new RangeError("geodesic did not converge (near-antipodal points)");
}

/** Direct geodesic by Vincenty (1975). */
export function geodesicDirect(from: LatLon, bearing: DegTrue, distance: Meters): LatLon {
  const alpha1 = bearing * DEG;
  const tanU1 = (1 - WGS84_F) * Math.tan(from.latDeg * DEG);
  const cosU1 = 1 / Math.hypot(1, tanU1);
  const sinU1 = tanU1 * cosU1;
  const sigma1 = Math.atan2(tanU1, Math.cos(alpha1));
  const sinAlpha = cosU1 * Math.sin(alpha1);
  const cosSqAlpha = 1 - sinAlpha ** 2;
  const { A, Bc } = series(cosSqAlpha);
  let sigma = distance / (B * A);
  let sinSigma = 0;
  let cosSigma = 1;
  let cos2SigmaM = 1;
  for (let i = 0; ; i++) {
    if (i === MAX_ITERATIONS) throw new RangeError("direct geodesic did not converge");
    cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    sinSigma = Math.sin(sigma);
    cosSigma = Math.cos(sigma);
    const next = distance / (B * A) + deltaSigmaOf(Bc, sinSigma, cosSigma, cos2SigmaM);
    const done = Math.abs(next - sigma) < CONVERGENCE_RAD;
    sigma = next;
    if (done) break;
  }
  cos2SigmaM = Math.cos(2 * sigma1 + sigma);
  sinSigma = Math.sin(sigma);
  cosSigma = Math.cos(sigma);
  const t = sinU1 * sinSigma - cosU1 * cosSigma * Math.cos(alpha1);
  const lat = Math.atan2(
    sinU1 * cosSigma + cosU1 * sinSigma * Math.cos(alpha1),
    (1 - WGS84_F) * Math.hypot(sinAlpha, t),
  );
  const lambda = Math.atan2(sinSigma * Math.sin(alpha1), cosU1 * cosSigma - sinU1 * sinSigma * Math.cos(alpha1));
  const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
  const L =
    lambda -
    (1 - C) * WGS84_F * sinAlpha *
      (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
  return latLon(lat / DEG, normalize180(from.lonDeg + L / DEG));
}

/** Local East-North-Up coordinates, meters, on the plane tangent to the ellipsoid at an origin. */
export interface Enu {
  readonly eastM: number;
  readonly northM: number;
  readonly upM: number;
}

type Vec3 = readonly [number, number, number];

function toEcef(p: LatLon, heightM: number): Vec3 {
  const [lat, lon] = [p.latDeg * DEG, p.lonDeg * DEG];
  const n = WGS84_A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  return [
    (n + heightM) * Math.cos(lat) * Math.cos(lon),
    (n + heightM) * Math.cos(lat) * Math.sin(lon),
    (n * (1 - E2) + heightM) * Math.sin(lat),
  ];
}

/** Heights are ellipsoidal. `upM` includes Earth curvature: a point at the same height 10 nmi away is ~27 m "below". */
export function toEnu(origin: LatLon, originHeightM: number, p: LatLon, heightM: number): Enu {
  const o = toEcef(origin, originHeightM);
  const q = toEcef(p, heightM);
  const [dx, dy, dz] = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
  const [lat, lon] = [origin.latDeg * DEG, origin.lonDeg * DEG];
  const [sLat, cLat, sLon, cLon] = [Math.sin(lat), Math.cos(lat), Math.sin(lon), Math.cos(lon)];
  return {
    eastM: -sLon * dx + cLon * dy,
    northM: -sLat * cLon * dx - sLat * sLon * dy + cLat * dz,
    upM: cLat * cLon * dx + cLat * sLon * dy + sLat * dz,
  };
}
