import { describe, expect, it } from "vitest";
import { reciprocalRunway } from "../../src/navdata/runway.ts";
import { legRecord, isPrimary } from "../../tools/pipeline/arinc424/records.ts";
import { Arinc424Record } from "../../tools/pipeline/arinc424/record.ts";
import { deriveCourseWidthDeg } from "../../tools/pipeline/build/airport.ts";
import { codedLeg, proceduresOnChart, type Facilities } from "../../tools/pipeline/build/procedures.ts";
import { distanceToCorridorNmi, distanceToPathNmi } from "../../tools/pipeline/geometry.ts";
import { latLon } from "../../src/geo/geodesy.ts";

/** A made-up approach leg: each argument is put at its ARINC 424 column. */
function legLine(fields: Record<number, string>): Arinc424Record {
  const line = [..." ".repeat(132)];
  const base = { 1: "SUSAP", 7: "KTST", 11: "K9", 13: "F", 14: "V01", 20: "V", 27: "010", 39: "0", ...fields };
  for (const [column, text] of Object.entries(base)) line.splice(Number(column) - 1, text.length, ...text);
  return new Arinc424Record(line.join(""), 1);
}
const unavailable = { method: "unavailable" as const, reason: "test" };
const facilities: Facilities = {
  vhf: [{
    key: "vhf:K9/TST", ident: "TST", name: "TEST", type: "VOR/DME", provides: { azimuth: true, distance: true }, frequencyKhz: unavailable, channel: null,
    serviceVolume: { vor: null, dme: null }, position: unavailable, dmePosition: unavailable, stationDeclination: unavailable, stationDeclinationEpochYear: unavailable,
    elevationFtMsl: unavailable, status: "TEST", remarks: [],
  }],
  ndb: [], runwayEnds: [], localizers: [],
  waypoints: [{ key: "waypoint:K9/AAAAA", ident: "AAAAA", scope: "enroute", position: unavailable, magneticVariation: unavailable }],
};
const FIX = { 30: "AAAAA", 35: "K9", 37: "EA" };
const NAVAID = { 51: "TST", 55: "K9", 79: "D " };
const convert = (fields: Record<number, string>) => codedLeg(legRecord(legLine(fields)), facilities, "2401");

describe("coded approach legs", () => {
  it("reads a course-to-fix leg", () => {
    expect(convert({ ...FIX, ...NAVAID, 40: "E", 43: "F", 48: "CF", 63: "1234", 67: "0056", 71: "3031", 75: "0078", 83: "+", 85: "02500", 103: "-305" })).toMatchObject({
      path: "CF", fix: "waypoint:K9/AAAAA", roles: ["FAF"], navaidFix: { navaid: "vhf:K9/TST", bearingMag: 123.4, distanceNmi: 5.6 }, courseMag: 303.1, distanceNmi: 7.8,
      altitude: { kind: "atOrAbove", ftMsl: 2500, upperFtMsl: null, glideslopeFtMsl: null }, descentAngleDeg: 3.05, source: { dataset: "cifp", record: "line 1" },
    });
  });
  it("reads an arc: radius from rho, start radial from the course field, end radial from theta", () => {
    expect(convert({ ...FIX, ...NAVAID, 44: "R", 48: "AF", 63: "0100", 67: "0120", 71: "2700" })).toMatchObject({
      arc: { center: "vhf:K9/TST", radiusNmi: 12, startRadialMag: 270, endRadialMag: 10 }, turn: "R", courseMag: null,
    });
  });
  it("reads holds by time and by distance", () => {
    expect(convert({ ...FIX, 44: "L", 48: "HM", 71: "1800", 75: "T010" })).toMatchObject({ hold: { inboundCourseMag: 180, turn: "L", legMinutes: 1, legNmi: null }, courseMag: null, distanceNmi: null });
    expect(convert({ ...FIX, 44: "R", 48: "HF", 71: "1800", 75: "0040" })).toMatchObject({ hold: { turn: "R", legMinutes: null, legNmi: 4 } });
  });
  it.each([
    ["", { kind: "at", ftMsl: 3000 }], ["+", { kind: "atOrAbove", ftMsl: 3000 }], ["-", { kind: "atOrBelow", ftMsl: 3000 }],
    ["B", { kind: "between", ftMsl: 2000, upperFtMsl: 3000 }], ["G", { kind: "at", ftMsl: 3000, glideslopeFtMsl: 2000 }],
    ["H", { kind: "atOrAbove", ftMsl: 3000, glideslopeFtMsl: 2000 }], ["J", { kind: "atOrAbove", ftMsl: 3000, glideslopeFtMsl: null }],
    ["V", { kind: "atOrAbove", ftMsl: 3000, glideslopeFtMsl: null }],
  ])("reads altitude description %j", (code, expected) => {
    expect(convert({ ...FIX, 48: "TF", 83: code, 85: "03000", 90: "02000" }).altitude).toMatchObject(expected);
  });
  it.each([
    ["an unknown fix", { ...FIX, 30: "BBBBB", 48: "TF" }, /unknown fix BBBBB/],
    ["an unsupported path terminator", { ...FIX, 48: "FM" }, /FM is not supported/],
    ["an unknown altitude description", { ...FIX, 48: "TF", 83: "Q", 85: "03000" }, /altitude description "Q"/],
    ["a true-referenced course", { ...FIX, 48: "CF", 71: "303T" }, /true-referenced/],
    ["an arc without a radius", { ...FIX, ...NAVAID, 44: "R", 48: "AF", 63: "0100", 71: "2700" }, /without a radius/],
    ["a hold without a turn direction", { ...FIX, 48: "HM", 71: "1800", 75: "T010" }, /turn direction/],
    ["an unknown waypoint role", { ...FIX, 43: "?", 48: "TF" }, /waypoint description/],
  ])("rejects %s", (_, fields, message) => {
    expect(() => convert(fields)).toThrow(message);
  });
  it("tells primary records from continuations", () => {
    expect(["0", "1", "2"].map((n) => isPrimary(legLine({ 39: n })))).toEqual([true, true, false]);
  });
});

describe("charts and their procedures", () => {
  it.each([
    ["ILS OR LOC RWY 35L", [["I35L"], ["L35L"]]], ["LOC BC RWY 17R", [["B17R"]]], ["VOR RWY 01", [["S01", "V01"]]],
    ["RNAV (GPS) Y RWY 09", [["R09-Y"]]],
  ])("maps %j", (name, idents) => {
    expect(proceduresOnChart(name).map((p) => p.idents)).toEqual(idents);
  });
  it("refuses a title it does not know, instead of dropping the chart", () => {
    expect(() => proceduresOnChart("COPTER ILS OR LOC RWY 01")).toThrow(/do not know/);
  });
  it.each([["17R", "35L"], ["09", "27"], ["36", "18"], ["01C", "19C"], ["18L", "36R"]])("pairs runway %s with %s", (a, b) => {
    expect(reciprocalRunway(a)).toBe(b);
    expect(reciprocalRunway(b)).toBe(a);
  });
  it.each(["37", "0", "9", "00", "H1"])("rejects runway %j", (r) => {
    expect(() => reciprocalRunway(r)).toThrow(RangeError);
  });
});

describe("derived localizer width", () => {
  it("makes the full-scale half width 350 ft at the threshold", () => {
    const width = deriveCourseWidthDeg(9000);
    expect(Math.tan((width / 2) * (Math.PI / 180)) * 9000).toBeCloseTo(350, 9);
  });
  it("is limited to 3-6 degrees", () => {
    expect(deriveCourseWidthDeg(20000)).toBe(3);
    expect(deriveCourseWidthDeg(3000)).toBe(6);
  });
});

describe("distance to the corridor", () => {
  const [a, b] = [latLon(47, -97), latLon(48, -97)];
  it("measures across the line, and from the nearer end beyond it", () => {
    // One degree of longitude at 47.5 N is 40.66 nmi; one degree of latitude there is 60.04 nmi (WGS 84).
    expect(distanceToCorridorNmi(latLon(47.5, -96), a, b)).toBeCloseTo(40.66, 1);
    expect(distanceToCorridorNmi(latLon(49, -97), a, b)).toBeCloseTo(60.05, 1);
    expect(distanceToCorridorNmi(a, a, b)).toBeCloseTo(0, 6);
  });
  it("handles a region with one airport or several", () => {
    expect(distanceToPathNmi(latLon(48, -97), [a])).toBeCloseTo(60.03, 1);
    expect(distanceToPathNmi(latLon(48, -96), [a, b, latLon(48, -95)])).toBeLessThan(0.3);
  });
});
