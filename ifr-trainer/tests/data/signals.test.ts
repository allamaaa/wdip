import { describe, expect, test } from "vitest";
import { geodesicDirect, latLon, type LatLon } from "../../src/geo/geodesy.ts";
import { requireValue, type Leg } from "../../src/navdata/index.ts";
import { parseRestrictions } from "../../src/nav/restrictions.ts";
import { dmeSignal, glideslopeSignal, inMarkerBeam, localizerSignal, vorSignal } from "../../src/nav/signals.ts";
import { lineOfSightNmi, SERVICE_VOLUMES } from "../../src/nav/serviceVolumes.ts";
import { courseFrame } from "../../src/nav/stations.ts";
import { degTrue } from "../../src/units/angles.ts";
import { METERS_PER_FOOT, METERS_PER_NAUTICAL_MILE, meters } from "../../src/units/quantity.ts";
import { nav, stations } from "../navData.ts";

const from = (at: LatLon, bearing: number, nmi: number): LatLon => geodesicDirect(at, degTrue(bearing), meters(nmi * METERS_PER_NAUTICAL_MILE));
const at = (position: LatLon, altitude: number) => ({ position, altitude });
const loc = (ident: string) => stations.locs.find((l) => l.ident === ident)!;
const vor = (ident: string) => stations.vors.find((v) => v.ident === ident)!;
const dme = (ident: string) => stations.dmes.find((d) => d.ident === ident)!;
const waypoint = (key: string): LatLon => requireValue(nav.waypoints.waypoints.find((w) => w.key === key)!.position, key);
const runwayEnd = (key: string) => {
  const end = [...nav.airports.values()].flatMap((a) => a.runways.flatMap((r) => r.ends)).find((e) => e.key === key)!;
  return { threshold: requireValue(end.landingThreshold, key), elevation: requireValue(end.thresholdElevationFtMsl, key) };
};
const ILS = [["IGFK", "runway:KGFK/35L"], ["IAAM", "runway:KFAR/18"], ["IFAR", "runway:KFAR/36"]] as const;

test("every facility in the data can be received, and no restriction is left unread", () => {
  expect(stations.leftOut).toEqual([]);
  expect(stations.locs.map((l) => l.ident).sort()).toEqual(["IAAM", "IFAR", "IGFK"]);
  const published = nav.navaids.vhf.flatMap((n) => n.remarks).filter((r) => /\b(VOR|DME) UNUSBL/.test(r));
  expect(published.length).toBeGreaterThan(5);
  for (const remark of published) expect(parseRestrictions([remark], remark.startsWith("VOR") ? "VOR" : "DME").length, remark).toBeGreaterThan(0);
});

test("no frequency is shared by two stations of one kind, so a tuned frequency has one meaning", () => {
  for (const list of [stations.vors, stations.dmes, stations.locs]) {
    const used = list.map((s) => s.frequency);
    expect(new Set(used).size).toBe(used.length);
  }
  for (const l of stations.locs) expect(stations.vors.some((v) => v.frequency === l.frequency)).toBe(false);
});

describe("published radials and distances", () => {
  // The FAA publishes many fixes as a radial and distance from a station. The receivers must read the same there.
  const legs = [...nav.airports.values()].flatMap((a) => a.approaches.flatMap((p) =>
    [...p.transitions.flatMap((t) => t.legs), ...p.final, ...p.missed].map((leg: Leg) => ({ ...leg, coded: p.provenance.method === "published" }))));
  const navaidKey = new Map(nav.navaids.vhf.map((n) => [n.key, n.ident]));

  test("VOR radials agree within 0.1 deg if coded in the CIFP, and within 0.5 deg if read from a chart, which gives whole degrees", () => {
    let compared = 0;
    for (const { navaidFix: f, fix, coded } of legs) {
      const v = f && vor(navaidKey.get(f.navaid) ?? "");
      if (!v || !fix || f.bearingMag === null || !f.distanceNmi || !fix.startsWith("waypoint:")) continue;
      const radial = vorSignal(v, at(waypoint(fix), v.elevation + 3000))?.radial;
      const difference = Math.abs(((radial! - f.bearingMag + 540) % 360) - 180);
      expect(difference, `${fix} from ${v.ident}`).toBeLessThanOrEqual(coded ? 0.1 : 0.5);
      compared++;
    }
    expect(compared).toBeGreaterThan(5);
  });
  test("DME distances agree within 0.1 nmi", () => {
    let compared = 0;
    for (const { navaidFix: f, fix } of legs) {
      const ident = f && (navaidKey.get(f.navaid) ?? /\/([^/]+)$/.exec(f.navaid)?.[1]);
      const d = ident ? dme(ident) : undefined;
      if (!d || !fix || !f?.distanceNmi || !fix.startsWith("waypoint:")) continue;
      expect(Math.abs(dmeSignal(d, at(waypoint(fix), d.elevation + 1500))! - f.distanceNmi), `${fix} from ${d.ident}`).toBeLessThanOrEqual(0.1);
      compared++;
    }
    expect(compared).toBeGreaterThan(5);
  });
});

describe("localizers", () => {
  test.each(ILS)("%s: full scale is 350 ft beside the threshold, and the needle points to the course", (ident, end) => {
    const l = loc(ident), { threshold, elevation } = runwayEnd(end);
    expect(Math.abs(localizerSignal(l, at(threshold, elevation + 50))!)).toBeLessThan(0.03);
    const beside = (side: number) => localizerSignal(l, at(geodesicDirect(threshold, degTrue(l.courseTrue + side * 90), meters(350 * METERS_PER_FOOT)), elevation + 50))!;
    // To the left of the course the needle is on the right.
    expect(beside(-1)).toBeCloseTo(1, 1);
    expect(beside(1)).toBeCloseTo(-1, 1);
  });
  test("deflection grows evenly with the angle, by the published width", () => {
    const l = loc("IFAR");
    expect(l.halfWidthDeg * 2).toBeCloseTo(3.84, 6);
    for (const angle of [-1.92, -0.96, 0.96, 1.92]) {
      const p = from(l.position, l.courseTrue + 180 - angle, 8);
      expect(localizerSignal(l, at(p, l.elevation + 2000))).toBeCloseTo(-angle / 1.92, 3);
    }
  });
  test("the sides of the beam stay fixed to the ground on the back course, which makes the needle read in reverse", () => {
    const l = loc("IGFK");
    // Flying south toward the airport from the north, 1 deg to the east: that is left of the pilot's track, and the needle is on the left too.
    expect(localizerSignal(l, at(from(l.position, l.courseTrue + 1, 6), 2500))).toBeCloseTo(-1 / l.halfWidthDeg, 2);
    expect(localizerSignal(l, at(from(l.position, l.courseTrue - 1, 6), 2500))).toBeCloseTo(1 / l.halfWidthDeg, 2);
  });
  test("is unusable outside its published limits", () => {
    const l = loc("IGFK"), usable = (angle: number, nmi: number, height: number) => localizerSignal(l, at(from(l.position, l.courseTrue + 180 + angle, nmi), l.elevation + height)) !== null;
    expect([usable(9, 17.8, 3000), usable(9, 18.3, 3000), usable(11, 12, 3000), usable(34, 9.8, 3000), usable(36, 5, 3000)]).toEqual([true, false, false, true, false]);
    expect([usable(0, 8, 4400), usable(0, 8, 4600), usable(0, 17, 100)]).toEqual([true, false, false]);
    // Back course of IGFK, from its NASR remark: 25 deg and 15 nmi. No status is published for the others.
    expect([usable(180, 14.8, 3000), usable(180, 15.2, 3000), usable(156, 10, 3000), usable(154, 10, 3000)]).toEqual([true, false, true, false]);
    for (const other of ["IAAM", "IFAR"]) expect(localizerSignal(loc(other), at(from(loc(other).position, loc(other).courseTrue, 5), 2900))).toBeNull();
  });
});

describe("glideslopes", () => {
  const onCourse = (ident: string, beforeGlideslopeFt: number) => {
    const l = loc(ident);
    return from(l.position, l.courseTrue + 180, ((l.glideslope!.beforeLocalizer + beforeGlideslopeFt) * METERS_PER_FOOT) / METERS_PER_NAUTICAL_MILE);
  };
  /** Altitude at which the needle is centered. */
  const pathAltitude = (ident: string, p: LatLon): number => {
    const l = loc(ident), g = l.glideslope!, before = courseFrame(l, l.courseTrue, p, l.elevation).back - g.beforeLocalizer;
    // Between half and one and a half times the angle there is always a signal.
    let low = g.origin + before * Math.tan((g.angleDeg / 2 / 180) * Math.PI) + (before / 6076) ** 2, high = g.origin + before * Math.tan((g.angleDeg * 1.5 / 180) * Math.PI);
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (glideslopeSignal(l, at(p, middle))! > 0) low = middle; else high = middle;
    }
    return low;
  };
  test.each([["IGFK", 2.76], ["IAAM", 3], ["IFAR", 3]] as const)("%s: %s deg, with full scale 0.7 deg above and below", (ident, angle) => {
    const g = loc(ident).glideslope!;
    expect(g.angleDeg).toBe(angle);
    const d = 5 * 6076.12, p = onCourse(ident, d);
    const height = (a: number) => g.origin + Math.tan((a * Math.PI) / 180) * d;
    const curvature = pathAltitude(ident, p) - height(angle);
    expect(curvature).toBeGreaterThan(15);
    expect(curvature).toBeLessThan(30); // earth curvature: 0.66 ft per square statute mile
    for (const offset of [-0.7, -0.35, 0.35, 0.7]) expect(glideslopeSignal(loc(ident), at(p, height(angle + offset) + curvature))).toBeCloseTo(-offset / 0.7, 1);
  });
  test.each(ILS)("%s: the straight path crosses the threshold at the published height, and the beam flares above it by its geometry", (ident, end) => {
    const { threshold, elevation } = runwayEnd(end);
    const published = requireValue([...nav.airports.values()].flatMap((a) => a.localizers).find((l) => l.ident === ident)!.glideslope!.thresholdCrossingHeightFt, "TCH");
    // The beam is a cone around the antenna, which stands beside the runway. On the centerline the cone is therefore a hyperbola.
    const l = loc(ident), g = l.glideslope!, aircraft = courseFrame(l, l.courseTrue, threshold, l.elevation), antenna = courseFrame(l, l.courseTrue, g.position, l.elevation);
    const before = aircraft.back - antenna.back, side = aircraft.right - antenna.right;
    expect(Math.abs(side)).toBeGreaterThan(250); // AIM 1-1-9 d: 250 to 650 ft beside the centerline
    expect(Math.abs(side)).toBeLessThan(650);
    const flare = Math.tan((g.angleDeg * Math.PI) / 180) * (Math.hypot(before, side) - before);
    expect(pathAltitude(ident, threshold) - elevation).toBeCloseTo(published + flare, 1);
  });
  test("crosses HISER at the charted 2,536 ft plus the earth curvature that the chart leaves out", () => {
    const hiser = nav.airports.get("KGFK")!.approaches.find((a) => a.ident === "I35L")!.final.find((l) => l.roles.includes("FAF"))!;
    const charted = hiser.altitude;
    expect(JSON.stringify(charted)).toContain("2536");
    const above = pathAltitude("IGFK", waypoint(hiser.fix!)) - 2536;
    expect(above).toBeGreaterThan(20);
    expect(above).toBeLessThan(35);
  });
  test("is unusable outside its published limits", () => {
    const l = loc("IGFK"), g = l.glideslope!;
    const usable = (nmi: number, elevationDeg: number, side = 0) => {
      const p = geodesicDirect(onCourse("IGFK", nmi * 6076.12), degTrue(l.courseTrue + 90), meters(Math.tan((side * Math.PI) / 180) * nmi * METERS_PER_NAUTICAL_MILE));
      return glideslopeSignal(l, at(p, g.origin + Math.tan((elevationDeg * Math.PI) / 180) * nmi * 6076.12 + (nmi * 1.1508) ** 2 * 0.667)) !== null;
    };
    expect([usable(9.9, 2.76), usable(10.2, 2.76), usable(5, 0.9), usable(5, 0.7), usable(5, 4.7), usable(5, 5)]).toEqual([true, false, true, false, true, false]);
    expect([usable(5, 2.76, 7), usable(5, 2.76, 9), usable(5, 2.76, -7), usable(5, 2.76, -9)]).toEqual([true, false, true, false]);
    expect(glideslopeSignal(l, at(from(l.position, l.courseTrue, 5), 2400))).toBeNull(); // back course
  });
});

describe("VOR and DME", () => {
  test("radials count from the station's own north, not from today's magnetic north", () => {
    const gfk = vor("GFK");
    expect(gfk.declination).toBe(9);
    expect(vorSignal(gfk, at(from(gfk.position, 99, 20), 4000))!.radial).toBeCloseTo(90, 4);
  });
  test("is unusable in the cone above the station, beyond its range and in its restricted sectors", () => {
    const v = vor("GFK"), d = dme("GFK");
    const usable = (radial: number, nmi: number, height: number) => vorSignal(v, at(from(v.position, radial + 9, nmi), v.elevation + height)) !== null;
    expect([usable(0, 0, 3000), usable(0, 0.2, 3000), usable(0, 0.4, 3000)]).toEqual([false, false, true]);
    // Line of sight: 77.8 nmi from 4,000 ft and 95.3 nmi from 6,000 ft. The FAA guarantees 40 and 70 nmi.
    expect([usable(10, 77, 4000), usable(10, 79, 4000), usable(10, 94, 6000), usable(10, 97, 6000)]).toEqual([true, false, true, false]);
    // NASR: 212-220 beyond 30 nmi below 6,000 ft; 345-355 beyond 40 nmi.
    expect([usable(216, 32, 4900), usable(216, 32, 5400), usable(210, 32, 4900), usable(350, 45, 6000), usable(343, 45, 6000)]).toEqual([false, true, true, false, true]);
    expect(dmeSignal(d, at(d.position, d.elevation + 6076.12))).toBeCloseTo(1, 3); // overhead: the height
  });
  test("follows the line of sight near the ground", () => {
    const v = vor("GFK"), usable = (nmi: number, height: number) => vorSignal(v, at(from(v.position, 100, nmi), v.elevation + height)) !== null;
    expect([usable(1, 0), usable(12, 100), usable(13, 100), usable(38, 1000)]).toEqual([true, true, false, true]);
  });
  test("a VOR is received at least where the FAA guarantees it, farther from higher up, and never beyond the line of sight", () => {
    for (const n of nav.navaids.vhf) if (n.provides.azimuth) {
      const reach = vor(n.ident).volume, guaranteed = SERVICE_VOLUMES[n.serviceVolume.vor!]!;
      let last = 0;
      for (let h = 0; h <= 12000; h += 50) {
        expect(reach(h), `${n.ident} ${h} ft`).toBeGreaterThanOrEqual(guaranteed(h));
        expect(reach(h), `${n.ident} ${h} ft`).toBeLessThanOrEqual(lineOfSightNmi(h) + 1e-9);
        expect(reach(h), `${n.ident} ${h} ft`).toBeGreaterThanOrEqual(last);
        last = reach(h);
      }
    }
  });
  test("a terminal VOR reaches less far than the others", () => {
    expect(vor("DTL").volume(1000)).toBeCloseTo(25, 9);
    expect(vor("DTL").volume(4000)).toBeCloseTo(50, 9); // twice as far from four times the height
    expect(vor("TVF").volume(4000)).toBeCloseTo(lineOfSightNmi(4000), 9);
  });
  test("a DME keeps its published service volume", () => {
    for (const n of nav.navaids.vhf) if (n.provides.distance) for (const h of [500, 2000, 6000, 12000]) expect(dme(n.ident).volume(h), n.ident).toBe(SERVICE_VOLUMES[n.serviceVolume.dme!]!(h));
  });
  test("a station without azimuth gives only distance", () => {
    for (const ident of ["DVL", "PKD", "HML", "RDR"]) {
      expect(vor(ident), ident).toBeUndefined();
      expect(dme(ident), ident).toBeDefined();
    }
  });
});

test("the outer marker beam at HISER is 2,000 ft long on the glideslope and does not reach far to the side", () => {
  const m = stations.markers.find((x) => x.type === "OM" && x.courseTrue === loc("IGFK").courseTrue)!;
  const inside = (alongFt: number, sideFt: number, altitude = 2540) => {
    const p = geodesicDirect(m.position, m.courseTrue, meters(alongFt * METERS_PER_FOOT));
    return inMarkerBeam(m, at(geodesicDirect(p, degTrue(m.courseTrue + 90), meters(sideFt * METERS_PER_FOOT)), altitude));
  };
  expect([inside(-1050, 0), inside(-950, 0), inside(0, 0), inside(950, 0), inside(1050, 0)]).toEqual([false, true, true, true, false]);
  expect([inside(0, 1650), inside(0, 1850)]).toEqual([true, false]);
  expect(inside(950, 0, 1900)).toBe(false); // narrower lower down
  expect(inMarkerBeam(m, at(latLon(47.9, -97.18), 2540))).toBe(false);
});
