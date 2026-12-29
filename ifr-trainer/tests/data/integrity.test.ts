import { describe, expect, it } from "vitest";
import { geodesicInverse, type LatLon } from "../../src/geo/geodesy.ts";
import { requireValue, type AirportFile, type Localizer, type RunwayEnd, type Sourced, type VhfNavaid } from "../../src/navdata/schema.ts";
import { DEG, normalize180 } from "../../src/units/angles.ts";
import { meters, metersToFeet, metersToNauticalMiles } from "../../src/units/quantity.ts";
import { build, loadBuildInputs } from "../../tools/pipeline/build/build.ts";
import { deriveCourseWidthDeg } from "../../tools/pipeline/build/airport.ts";
import { indexOutput } from "../../tools/pipeline/verify/lookup.ts";

/**
 * Checks the finished data against geometry and against FAA tables that the build does not use. Nothing here compares a
 * value with itself. Tolerances are justified in PROGRESS.md.
 */
const inputs = loadBuildInputs();
const { airports, navaids, waypoints } = build(inputs);
const index = indexOutput(airports, navaids, waypoints);
const v = <T>(s: Sourced<T>): T => requireValue(s, "value");
const get = <T>(key: string): T => {
  if (!index.has(key)) throw new Error(`no ${key}`);
  return index.get(key) as T;
};
const nmi = (a: LatLon, b: LatLon): number => (a.latDeg === b.latDeg && a.lonDeg === b.lonDeg ? 0 : metersToNauticalMiles(geodesicInverse(a, b).distance));
const bearing = (a: LatLon, b: LatLon): number => geodesicInverse(a, b).initialBearing;

const position = (key: string): LatLon => (key.startsWith("runway:") ? v(get<RunwayEnd>(key).landingThreshold) : v(get<{ position: Sourced<LatLon> }>(key).position));
const dmePosition = (key: string): LatLon => {
  if (key.startsWith("vhf:")) return v(get<VhfNavaid>(key).dmePosition);
  return key.startsWith("localizer:") ? v(get<Localizer>(key).dme!.position) : position(key);
};
/** What turns a radial of this station into a true bearing. */
const reference = (key: string): number => {
  if (key.startsWith("vhf:")) return v(get<VhfNavaid>(key).stationDeclination);
  const l = get<Localizer>(key);
  return normalize180(v(l.courseTrue) - v(l.courseMag));
};

const procedures = airports.flatMap((a) => a.approaches.map((p) => ({ name: `${a.ident} ${p.ident}`, coded: p.provenance.method === "published", p })));
type Leg = AirportFile["approaches"][number]["final"][number];
const sequences = procedures.flatMap(({ name, coded, p }) => [...p.transitions.map((t) => t.legs), p.final].map((legs) => ({ name, coded, legs })));
const legs = sequences.flatMap(({ name, coded, legs: l }) => l.map((leg, i) => ({ at: `${name} ${leg.path} ${leg.fix ?? "-"}`, coded, leg, previous: l[i - 1] as Leg | undefined })));

describe("runways", () => {
  const runways = airports.flatMap((a) => a.runways.map((r) => ({ at: `${a.ident} ${r.id}`, a, r })));
  it.each(runways)("$at: published length equals the distance between its ends within 1 ft", ({ r }) => {
    const [p, q] = r.ends;
    expect(Math.abs(metersToFeet(geodesicInverse(v(p.pavementEnd), v(q.pavementEnd)).distance) - v(r.lengthFt))).toBeLessThan(1);
  });
  it.each(runways)("$at: magnetic bearing plus variation of record gives the true bearing within 0.5 deg", ({ a, r }) => {
    const [p, q] = r.ends;
    expect(Math.abs(normalize180(bearing(v(p.pavementEnd), v(q.pavementEnd)) - v(p.magneticBearing) - v(a.variationOfRecord)))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(normalize180(bearing(v(q.pavementEnd), v(p.pavementEnd)) - v(q.magneticBearing) - v(a.variationOfRecord)))).toBeLessThanOrEqual(0.5);
  });
  it.each(runways)("$at: the airport elevation is the highest point of the landing area", ({ a, r }) => {
    for (const e of r.ends) expect(v(e.thresholdElevationFtMsl)).toBeLessThanOrEqual(v(a.elevationFtMsl) + 0.5);
  });
});

describe("localizers and glideslopes", () => {
  const localizers = airports.flatMap((a) => a.localizers.map((l) => ({ key: l.key, l, end: get<RunwayEnd>(l.runwayEnd) })));
  it.each(localizers)("$key: the published true course is the line from the threshold to the antenna within 0.02 deg", ({ l, end }) => {
    expect(Math.abs(normalize180(bearing(v(end.landingThreshold), v(l.position)) - v(l.courseTrue)))).toBeLessThan(0.02);
  });
  it.each(localizers)("$key: the outer marker lies on the course within 0.1 deg", ({ l }) => {
    for (const m of l.markers) expect(Math.abs(normalize180(bearing(v(m.position), v(l.position)) - v(l.courseTrue)))).toBeLessThan(0.1);
  });
  it.each(localizers)("$key: angle, antenna position and elevation give the published crossing height within 5 ft", ({ l, end }) => {
    const g = l.glideslope!;
    const line = geodesicInverse(v(end.landingThreshold), v(g.position));
    const along = metersToFeet(line.distance) * Math.cos((line.initialBearing - v(l.courseTrue)) * DEG);
    const height = v(g.elevationFtMsl) + along * Math.tan(v(g.angleDeg) * DEG) - v(end.thresholdElevationFtMsl);
    expect(Math.abs(height - v(g.thresholdCrossingHeightFt))).toBeLessThan(5);
  });
  it("the derivation rule reproduces the one width that the FAA does publish within 0.01 deg", () => {
    const published = localizers.filter(({ l }) => l.courseWidthDeg.method === "published");
    expect(published.map(({ key }) => key)).toEqual(["localizer:KFAR/IFAR"]);
    for (const { l, end } of published) {
      expect(Math.abs(deriveCourseWidthDeg(metersToFeet(geodesicInverse(v(l.position), v(end.landingThreshold)).distance)) - v(l.courseWidthDeg))).toBeLessThan(0.01);
    }
  });
  it("a derived width is never called published", () => {
    for (const { l } of localizers.filter((x) => x.key !== "localizer:KFAR/IFAR")) expect(l.courseWidthDeg).toMatchObject({ method: "derived", rule: expect.stringMatching(/350 ft/) as string });
  });
});

describe("frequencies and channels", () => {
  /** ICAO Annex 10, Volume I, Table A: the VHF frequency paired with a DME channel. */
  const paired = (channel: string): number => {
    const m = /^(\d+)([XY])$/.exec(channel)!;
    const n = Number(m[1]);
    const base = n >= 17 && n <= 59 ? 108_000 + (n - 17) * 100 : n >= 70 && n <= 126 ? 112_300 + (n - 70) * 100 : NaN;
    return base + (m[2] === "Y" ? 50 : 0);
  };
  it("every DME channel is the one paired with its VHF frequency", () => {
    const stations = [
      ...navaids.vhf.filter((n) => n.channel !== null).map((n) => ({ key: n.key, channel: n.channel!, khz: v(n.frequencyKhz) })),
      ...airports.flatMap((a) => a.localizers).filter((l) => l.dme).map((l) => ({ key: l.key, channel: l.dme!.channel, khz: v(l.frequencyKhz) })),
    ];
    expect(stations.length).toBeGreaterThan(8);
    for (const s of stations) expect({ key: s.key, khz: paired(s.channel) }).toEqual({ key: s.key, khz: s.khz });
  });
  it("localizers use odd tenths of 108-112 MHz, VORs the rest of 108-118 MHz, and COM channels fit 25 kHz spacing", () => {
    const localizerChannel = (khz: number): boolean => khz >= 108_100 && khz < 112_000 && Math.floor(khz / 100) % 2 === 1;
    for (const l of airports.flatMap((a) => a.localizers)) expect(localizerChannel(v(l.frequencyKhz))).toBe(true);
    for (const n of navaids.vhf.filter((x) => x.provides.azimuth)) {
      expect(localizerChannel(v(n.frequencyKhz))).toBe(false);
      expect(v(n.frequencyKhz) >= 108_000 && v(n.frequencyKhz) < 118_000 && v(n.frequencyKhz) % 50 === 0).toBe(true);
    }
    for (const f of airports.flatMap((a) => a.frequencies)) expect(v(f.frequencyKhz) % 25).toBe(0);
  });
  it("glideslope frequencies follow the localizer pairing", () => {
    // Frequency pairs allocated for ILS (FAA AIM 1-1-9): the ones in use here.
    const pairs: Record<number, number> = { 108_900: 329_300, 109_100: 331_400, 110_300: 335_000 };
    for (const l of airports.flatMap((a) => a.localizers)) expect(v(l.glideslope!.frequencyKhz)).toBe(pairs[v(l.frequencyKhz)]);
  });
});

describe("approach legs", () => {
  const withRadial = legs.filter(({ leg }) => leg.fix && leg.navaidFix && leg.navaidFix.bearingMag !== null && nmi(position(leg.navaidFix.navaid), position(leg.fix)) > 0.1);
  const withDme = legs.filter(({ leg }) => leg.fix && leg.navaidFix?.distanceNmi);
  it("fixes lie on their radial, using the station declination (0.1 deg if coded, 0.5 deg if transcribed)", () => {
    expect(withRadial.length).toBeGreaterThan(20);
    for (const { at, coded, leg } of withRadial) {
      const { navaid, bearingMag } = leg.navaidFix!;
      const error = Math.abs(normalize180(bearing(position(navaid), position(leg.fix!)) - reference(navaid) - bearingMag!));
      expect(error, at).toBeLessThanOrEqual(coded ? 0.1 : 0.5);
    }
  });
  it("today's variation would put the same fixes on the wrong radial, by about the difference of 6 deg", () => {
    const apiyo = position("waypoint:K3/APIYO");
    const today = v(get<{ magneticVariation: Sourced<number> }>("waypoint:K3/APIYO").magneticVariation);
    expect(Math.abs(normalize180(bearing(position("vhf:K3/GFK"), apiyo) - today - 3))).toBeGreaterThan(5);
  });
  it("fixes lie at their DME distance within 0.06 nmi (0.05 is rounding)", () => {
    expect(withDme.length).toBeGreaterThan(20);
    for (const { at, leg } of withDme) expect(Math.abs(nmi(dmePosition(leg.navaidFix!.navaid), position(leg.fix!)) - leg.navaidFix!.distanceNmi!), at).toBeLessThan(0.06);
  });
  it("leg lengths equal the distance between their fixes within 0.06 nmi", () => {
    const measured = legs.filter(({ leg, previous }) => leg.distanceNmi && leg.fix && previous?.fix && previous.fix !== leg.fix && !previous.procedureTurn && !previous.hold);
    expect(measured.length).toBeGreaterThan(15);
    for (const { at, leg, previous } of measured) expect(Math.abs(nmi(position(previous!.fix!), position(leg.fix!)) - leg.distanceNmi!), at).toBeLessThan(0.06);
  });
  it("arcs keep their radius at both ends and start and end on their radials", () => {
    const arcs = legs.filter(({ leg }) => leg.arc);
    expect(arcs.length).toBeGreaterThanOrEqual(6);
    for (const { at, coded, leg, previous } of arcs) {
      const { center, radiusNmi, startRadialMag, endRadialMag } = leg.arc!;
      for (const [fix, radial] of [[previous!.fix!, startRadialMag], [leg.fix!, endRadialMag]] as const) {
        expect(Math.abs(nmi(dmePosition(center), position(fix)) - radiusNmi), at).toBeLessThan(0.06);
        expect(Math.abs(normalize180(bearing(position(center), position(fix)) - reference(center) - radial)), at).toBeLessThanOrEqual(coded ? 0.1 : 0.5);
      }
      const sweep = (endRadialMag - startRadialMag + 360) % 360;
      expect(leg.turn, at).toBe(sweep < 180 ? "R" : "L");
    }
  });
  it("final approach courses toward a localizer runway follow the published localizer course within 0.5 deg", () => {
    for (const { name, p } of procedures.filter(({ p }) => p.localizer)) {
      const back = p.kind === "LOC-BC" ? 180 : 0;
      for (const leg of p.final.filter((l) => l.courseMag !== null)) {
        expect(Math.abs(normalize180(leg.courseMag! - v(get<Localizer>(p.localizer!).courseMag) - back)), name).toBeLessThanOrEqual(0.5 + 1e-9);
      }
    }
  });
  it("charted glideslope altitudes at the final fix match the glideslope within 3 ft, on a flat or a curved earth", () => {
    // Charts of different age use either convention. The real beam is a straight line, so it follows the curved one.
    const charted = procedures.filter(({ p }) => p.kind === "ILS").flatMap(({ name, p }) => p.final.filter((l) => l.altitude?.glideslopeFtMsl).map((leg) => ({ name, p, leg })));
    expect(charted.map((c) => c.name).sort()).toEqual(["KFAR I18", "KFAR I36", "KGFK I35L"]);
    for (const { name, p, leg } of charted) {
      const end = get<RunwayEnd>(p.runwayEnd!);
      const g = get<Localizer>(p.localizer!).glideslope!;
      const distance = geodesicInverse(position(leg.fix!), position(end.key)).distance;
      const flat = v(end.thresholdElevationFtMsl) + v(g.thresholdCrossingHeightFt) + metersToFeet(distance) * Math.tan(v(g.angleDeg) * DEG);
      const curved = flat + metersToFeet(meters(distance ** 2 / (2 * 6_371_009)));
      expect(Math.min(...[flat, curved].map((h) => Math.abs(h - leg.altitude!.glideslopeFtMsl!))), name).toBeLessThan(3);
    }
  });
  it("every approach that can be flown has an entry, a final fix or a VOR on the field, a missed approach point and a hold", () => {
    const flyable = procedures.filter(({ p }) => p.availability.status === "available");
    expect(flyable.map((f) => f.name).sort()).toEqual(["KFAR I18", "KFAR I36", "KFAR L18", "KFAR L36", "KFAR S36", "KGFK B17R", "KGFK I35L", "KGFK L35L", "KGFK S17R", "KGFK S35L"]);
    for (const { name, p } of flyable) {
      const all = p.transitions.flatMap((t) => t.legs);
      expect(all.some((l) => l.roles.includes("IAF")), name).toBe(true);
      expect(p.final.at(-1)!.roles, name).toContain("MAP");
      expect(p.missed.at(-1)!.path, name).toBe("HM");
      // KGFK VOR 35L has no final approach fix: the final segment starts where the procedure turn ends.
      if (name !== "KGFK S35L") expect(p.final.some((l) => l.roles.includes("FAF")), name).toBe(true);
    }
  });
});

describe("holding patterns", () => {
  it("agree with the independent NASR holding table, where it has the same hold", () => {
    const table = inputs.extract.nasr.get("HPF_BASE.csv")!;
    let compared = 0;
    for (const { at, leg } of [...legs, ...procedures.flatMap(({ name, p }) => p.missed.map((leg) => ({ at: `${name} missed`, leg })))]) {
      if (!leg.hold || !leg.fix) continue;
      const ident = leg.fix.split("/")[1]!;
      const same = table.filter((r) => (r.text("FIX_ID") || r.text("NAV_ID")) === ident)
        .filter((r) => Math.abs(normalize180(Number(r.text("COURSE_INBOUND_DEG")) - leg.hold!.inboundCourseMag)) <= 1);
      if (same.length === 0) continue;
      compared++;
      expect(same.map((r) => r.text("TURN_DIRECTION")), at).toContain(leg.hold.turn);
    }
    expect(compared).toBeGreaterThan(15);
  });
});

describe("transcribed fixes against the NASR fix table, which the build does not use", () => {
  it("have the same radial or DME distance to chart precision", () => {
    const table = inputs.extract.nasr.get("FIX_NAV.csv")!;
    let compared = 0;
    for (const { at, leg } of legs.filter((l) => !l.coded && l.leg.fix?.startsWith("waypoint:") && l.leg.navaidFix)) {
      const navaid = leg.navaidFix!.navaid.split("/")[1]!;
      const row = table.find((r) => r.text("FIX_ID") === leg.fix!.split("/")[1] && r.text("NAV_ID") === (leg.navaidFix!.navaid.startsWith("localizer:") ? navaid.slice(1) : navaid) && r.text("NAV_TYPE") === (leg.navaidFix!.navaid.startsWith("localizer:") ? "LOC" : "VOR/DME"));
      if (!row) continue;
      compared++;
      expect(Math.abs(Number(row.text("DISTANCE")) - leg.navaidFix!.distanceNmi!), at).toBeLessThanOrEqual(0.0501);
      if (leg.navaidFix!.bearingMag !== null) expect(Math.abs(normalize180(Number(row.text("BEARING")) - leg.navaidFix!.bearingMag)), at).toBeLessThanOrEqual(0.5);
    }
    expect(compared).toBeGreaterThan(15);
  });
});

describe("north references stay separate", () => {
  it("KGFK has three different values, each with its own source", () => {
    const kgfk = get<AirportFile>("airport:KGFK");
    const vor = get<VhfNavaid>("vhf:K3/GFK");
    const hiser = get<{ magneticVariation: Sourced<number> }>("waypoint:K3/HISER");
    const values = [v(kgfk.variationOfRecord), v(vor.stationDeclination), v(hiser.magneticVariation)];
    expect(new Set(values).size).toBe(3);
    expect(vor.stationDeclination).toMatchObject({ source: { field: expect.stringMatching(/station declination/) as string } });
    expect(hiser.magneticVariation).toMatchObject({ source: { field: expect.stringMatching(/dynamic magnetic variation/) as string } });
  });
  it("a station without azimuth has no declination", () => {
    for (const n of navaids.vhf.filter((x) => x.type === "DME")) expect(n.stationDeclination.method).toBe("unavailable");
  });
});

describe("verification targets named in SPEC.md, against the current cycle", () => {
  const localizer = (key: string): Localizer => get<Localizer>(key);
  it("KGFK ILS 35L: 109.1 MHz, glideslope 2.76 deg, field elevation 845 ft", () => {
    const l = localizer("localizer:KGFK/IGFK");
    expect(l.runwayEnd).toBe("runway:KGFK/35L");
    expect(v(l.frequencyKhz)).toBe(109_100);
    expect(v(l.glideslope!.angleDeg)).toBe(2.76);
    expect(v(get<AirportFile>("airport:KGFK").elevationFtMsl)).toBe(845);
  });
  it("KFAR ILS 18: 108.9 MHz, final course 176 deg", () => {
    const l = localizer("localizer:KFAR/IAAM");
    expect(l.runwayEnd).toBe("runway:KFAR/18");
    expect(v(l.frequencyKhz)).toBe(108_900);
    expect(Math.round(v(l.courseMag))).toBe(176);
  });
});
