import geodesicLib from "geographiclib-geodesic";
import { describe, expect, it } from "vitest";
import { geodesicDirect, geodesicInverse, latLon, toEnu } from "../../src/geo/geodesy.ts";
import { angleDifference, degTrue } from "../../src/units/angles.ts";
import { meters, metersToFeet, metersToNauticalMiles } from "../../src/units/quantity.ts";

/** Karney's algorithm, used only as an independent reference for our Vincenty implementation. */
const reference = geodesicLib.Geodesic.WGS84;

/** Deterministic pseudo-random points around the simulated region. */
function* points(count: number): Generator<{ latDeg: number; lonDeg: number }> {
  let seed = 12345;
  const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < count; i++) yield { latDeg: 45 + 5 * next(), lonDeg: -100 + 6 * next() };
}

describe("geodesics", () => {
  it("matches GeographicLib within 1 mm and 1e-6 degrees over the region", () => {
    const pts = [...points(400)];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      const ours = geodesicInverse(a, b);
      const ref = reference.Inverse(a.latDeg, a.lonDeg, b.latDeg, b.lonDeg);
      expect(Math.abs(ours.distance - ref.s12!)).toBeLessThan(0.001);
      expect(Math.abs(angleDifference(ours.initialBearing, degTrue(ref.azi1!)))).toBeLessThan(1e-6);
      expect(Math.abs(angleDifference(ours.finalBearing, degTrue(ref.azi2!)))).toBeLessThan(1e-6);
    }
  });
  it("direct inverts inverse within 1 mm", () => {
    const pts = [...points(200)];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      const inv = geodesicInverse(a, b);
      const back = geodesicDirect(a, inv.initialBearing, inv.distance);
      const miss = back.latDeg === b.latDeg && back.lonDeg === b.lonDeg ? 0 : geodesicInverse(b, back).distance;
      expect(miss).toBeLessThan(0.001);
    }
  });
  it("one minute of latitude is one nautical mile within 0.6%", () => {
    const d = geodesicInverse(latLon(47, -97), latLon(47 + 1 / 60, -97)).distance;
    expect(metersToNauticalMiles(d)).toBeCloseTo(1, 1);
    expect(Math.abs(metersToNauticalMiles(d) - 1)).toBeLessThan(0.006);
  });
  it("crosses the antimeridian", () => {
    const r = geodesicInverse(latLon(0, 179.5), latLon(0, -179.5));
    expect(r.distance).toBeCloseTo(111319.49, 1);
    expect(r.initialBearing).toBeCloseTo(90, 9);
  });
  it("refuses coincident points and bad coordinates", () => {
    expect(() => geodesicInverse(latLon(47, -97), latLon(47, -97))).toThrow(RangeError);
    expect(() => latLon(91, 0)).toThrow(RangeError);
    expect(() => latLon(0, 181)).toThrow(RangeError);
  });
});

describe("local ENU frame", () => {
  const origin = latLon(47.95, -97.18);
  it("has east, north and up along the axes", () => {
    const e = toEnu(origin, 0, geodesicDirect(origin, degTrue(90), meters(1000)), 0);
    const n = toEnu(origin, 0, geodesicDirect(origin, degTrue(0), meters(1000)), 0);
    const u = toEnu(origin, 0, origin, 100);
    expect(e.eastM).toBeCloseTo(1000, 3);
    expect(Math.abs(e.northM)).toBeLessThan(0.1);
    expect(n.northM).toBeCloseTo(1000, 3);
    expect(Math.abs(n.eastM)).toBeLessThan(1e-6);
    expect(u).toEqual({ eastM: expect.closeTo(0, 6), northM: expect.closeTo(0, 6), upM: expect.closeTo(100, 6) });
  });
  it("includes Earth curvature (about 0.883 ft per nmi squared)", () => {
    const p = toEnu(origin, 0, geodesicDirect(origin, degTrue(180), meters(18520)), 0);
    expect(metersToFeet(meters(-p.upM)) / 100).toBeCloseTo(0.883, 2);
  });
});
