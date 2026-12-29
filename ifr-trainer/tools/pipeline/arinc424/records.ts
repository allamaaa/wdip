import type { LatLon } from "../../../src/geo/geodesy.ts";
import { latLon } from "../../../src/geo/geodesy.ts";
import type { VariationEastDeg } from "../../../src/units/angles.ts";
import { feet, feetMsl, type Feet, type FeetMsl, type Kilohertz } from "../../../src/units/quantity.ts";
import { DataParseError } from "../errors.ts";
import * as f from "./fields.ts";
import type { Arinc424Record, SourcedField } from "./record.ts";

/**
 * Typed views of the ARINC 424-18 primary records that the FAA CIFP contains. Column numbers are 1-based and
 * inclusive, as in the specification. A blank optional field is null; a malformed one is an error.
 */

type Maybe<T> = SourcedField<T> | null;
const feetField = (raw: string): Feet => feet(f.integer(raw));
const elevationField = (raw: string): FeetMsl => feetMsl(f.elevation(raw));
const angle = f.scaled(2);

function position(r: Arinc424Record, name: string, first: number): Maybe<LatLon> {
  return r.optional(name, first, first + 18, (raw) => latLon(f.latitude(raw.slice(0, 9)), f.longitude(raw.slice(9))));
}

/** Continuation number 0 = no continuation, 1 = primary record followed by continuations, 2+ = a continuation. */
export const isPrimary = (r: Arinc424Record): boolean => "01".includes(r.columns(r.section === "PF" ? 39 : 22, r.section === "PF" ? 39 : 22));

/** §4.1.7 */
export const airportRecord = (r: Arinc424Record) => ({
  record: r,
  airport: r.text(7, 10),
  referencePoint: position(r, "airport reference point", 33),
  magneticVariation: r.optional("magnetic variation", 52, 56, f.variation),
  elevation: r.optional("airport elevation", 57, 61, elevationField),
});

const TCH_BASIS = { I: "ils", R: "rnav", V: "vgsi", D: "default", "": "unspecified" } as const;

/** §4.1.10 */
export function runwayRecord(r: Arinc424Record) {
  const basis = r.text(81, 81);
  if (!(basis in TCH_BASIS)) throw new DataParseError(`FAACIFP18 ${r.recordId}: unknown TCH value indicator "${basis}"`);
  return {
    record: r,
    airport: r.text(7, 10),
    end: r.text(14, 18).replace(/^RW/, ""),
    length: r.optional("runway length", 23, 27, feetField),
    magneticBearing: r.optional("runway magnetic bearing", 28, 31, f.course),
    threshold: position(r, "landing threshold", 33),
    thresholdElevation: r.optional("landing threshold elevation", 67, 71, elevationField),
    displacedThreshold: r.optional("displaced threshold distance", 72, 75, feetField),
    tch: r.optional("threshold crossing height", 76, 77, feetField),
    tchBasis: TCH_BASIS[basis as keyof typeof TCH_BASIS],
    width: r.optional("runway width", 78, 80, feetField),
  };
}

/** §4.1.11 */
export const localizerRecord = (r: Arinc424Record) => ({
  record: r,
  airport: r.text(7, 10),
  ident: r.text(14, 17),
  category: r.text(18, 18) || null,
  runwayEnd: r.text(28, 32).replace(/^RW/, ""),
  frequency: r.optional("localizer frequency", 23, 27, f.vhfFrequency),
  position: position(r, "localizer position", 33),
  course: r.optional("localizer bearing", 52, 55, f.course),
  glideslopePosition: position(r, "glide slope position", 56),
  courseWidth: r.optional("localizer width", 84, 87, angle),
  glideslopeAngle: r.optional("glide slope angle", 88, 90, angle),
  stationDeclination: r.optional("station declination", 91, 95, f.variation),
  glideslopeTch: r.optional("glide slope height at landing threshold", 96, 97, feetField),
  glideslopeElevation: r.optional("glide slope elevation", 98, 102, elevationField),
});

/** §4.1.2.1 */
export const vhfNavaidRecord = (r: Arinc424Record) => {
  const vorPosition = position(r, "VOR position", 33);
  const dmePosition = position(r, "DME position", 56);
  return {
    record: r,
    /** Set for ILS/DMEs, which belong to an airport; empty for enroute stations. */
    airport: r.text(7, 10),
    ident: r.text(14, 17),
    region: r.text(20, 21),
    // The FAA codes an unavailable VOR frequency as 00000 (CIFP readme, "Navaids").
    frequency: r.text(23, 27) === "00000" ? null : r.optional("VOR frequency", 23, 27, (raw): Kilohertz => f.vhfFrequency(raw)),
    facilityClass: r.columns(28, 32),
    vorPosition,
    dmePosition,
    stationDeclination: r.optional("station declination", 75, 79, f.variation),
    /** ARINC calls this DME elevation. */
    elevation: r.optional("DME elevation", 80, 84, elevationField),
    name: r.text(94, 118),
  };
};

/** §4.1.3 */
export const ndbRecord = (r: Arinc424Record) => ({
  record: r,
  ident: r.text(14, 17),
  region: r.text(20, 21),
  frequency: r.optional("NDB frequency", 23, 27, f.ndbFrequency),
  position: position(r, "NDB position", 33),
  name: r.text(94, 118),
});

/** §4.1.4: enroute (EA) and terminal (PC) waypoints. */
export const waypointRecord = (r: Arinc424Record) => ({
  record: r,
  scope: r.section === "EA" ? ("enroute" as const) : ("terminal" as const),
  /** Airport for a terminal waypoint, "ENRT" otherwise. */
  owner: r.text(7, 10),
  ident: r.text(14, 18),
  region: r.text(20, 21),
  position: position(r, "waypoint position", 33),
  magneticVariation: r.optional("dynamic magnetic variation", 75, 79, (raw): VariationEastDeg => f.variation(raw)),
});

export interface FixReference {
  readonly ident: string;
  readonly region: string;
  readonly section: string;
}

const reference = (ident: string, region: string, section: string): FixReference | null =>
  ident === "" ? null : { ident, region, section };

/** §4.1.9.1: one leg of an approach procedure. */
export const legRecord = (r: Arinc424Record) => ({
  record: r,
  airport: r.text(7, 10),
  procedure: r.text(14, 19),
  routeType: r.text(20, 20),
  transition: r.text(21, 25),
  sequence: r.text(27, 29),
  fix: reference(r.text(30, 34), r.text(35, 36), r.columns(37, 38)),
  isFlyover: "BY".includes(r.columns(41, 41)),
  /** Waypoint description, third position: S = step-down fix, M = first leg of the missed approach. */
  description3: r.text(42, 42),
  /** Fourth position: A/C/D = IAF, B = IF, I = final course fix, F = FAF, M = missed approach point. */
  description4: r.text(43, 43),
  turn: r.text(44, 44),
  path: r.text(48, 49),
  navaid: reference(r.text(51, 54), r.text(55, 56), r.columns(79, 80)),
  arcRadius: r.optional("arc radius", 57, 62, f.scaled(3)),
  theta: r.optional("theta", 63, 66, f.scaled(1)),
  rho: r.optional("rho", 67, 70, f.scaled(1)),
  course: r.optional("magnetic course", 71, 74, f.course),
  distanceOrTime: r.optional("route distance or time", 75, 78, f.distanceOrTime),
  altitudeDescription: r.text(83, 83),
  altitude1: r.optional("altitude 1", 85, 89, f.altitude),
  altitude2: r.optional("altitude 2", 90, 94, f.altitude),
  verticalAngle: r.optional("vertical angle", 103, 106, (raw) => (raw === "000" ? 0 : f.verticalAngle(raw))),
  center: reference(r.text(107, 111), r.text(113, 114), r.columns(115, 116)),
});
export type LegRecord = ReturnType<typeof legRecord>;
