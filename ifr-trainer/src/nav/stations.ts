/**
 * Radio stations as the simulator needs them, taken from the navigation data. A facility that lacks a value it needs is left out, so it
 * can never be received, and is listed with the reason.
 */
import { toEnu, type LatLon } from "../geo/geodesy.ts";
import type { Localizer, NavData, Sourced } from "../navdata/index.ts";
import { DEG, type DegMag, type DegTrue, type VariationEastDeg } from "../units/angles.ts";
import { METERS_PER_FOOT, type Feet, type FeetMsl, type Kilohertz } from "../units/quantity.ts";
import { parseRestrictions, type Restriction } from "./restrictions.ts";
import { SERVICE_VOLUMES, vorReception, type ServiceVolume } from "./serviceVolumes.ts";

interface Site { readonly position: LatLon; readonly elevation: FeetMsl }

export interface Vor extends Site {
  readonly ident: string;
  readonly frequency: Kilohertz;
  /** Direction of the 0-degree radial from true north, fixed when the station was aligned. Not today's magnetic variation. */
  readonly declination: VariationEastDeg;
  /** How far it is received, which is farther than its published service volume. */
  readonly volume: ServiceVolume;
  readonly restrictions: readonly Restriction[];
}

export interface Dme extends Site {
  readonly ident: string;
  /** Frequency of the VOR or localizer that it is paired with. That is what the pilot tunes. */
  readonly frequency: Kilohertz;
  readonly volume: ServiceVolume;
  readonly restrictions: readonly Restriction[];
  /** For the restricted sectors. Null for a station without an azimuth reference. */
  readonly declination: VariationEastDeg | null;
}

export interface Glideslope {
  readonly angleDeg: number;
  /** Distance from the localizer antenna back toward the approach, along the course. */
  readonly beforeLocalizer: Feet;
  readonly position: LatLon;
  /** Height at which the straight path starts, so that it crosses the threshold at the published height. */
  readonly origin: FeetMsl;
}

export interface Loc extends Site {
  readonly ident: string;
  readonly frequency: Kilohertz;
  readonly courseTrue: DegTrue;
  /** The published front course, which the pilot sets on the indicator. Only the start uses it: the beam lies on `courseTrue`. */
  readonly courseMag: DegMag | null;
  /** From the course line to full scale. */
  readonly halfWidthDeg: number;
  /** Limits of the back course, or null if it must not be used. */
  readonly backCourse: { readonly maxOffsetDeg: number; readonly maxNmi: number } | null;
  readonly glideslope: Glideslope | null;
}

export type MarkerType = "OM" | "MM" | "IM";
export interface Marker extends Site {
  readonly type: MarkerType;
  readonly courseTrue: DegTrue;
  /** Half the width of the beam along the course, per foot of height above the antenna. */
  readonly halfWidthPerFoot: number;
}

export interface Stations {
  readonly vors: readonly Vor[];
  readonly dmes: readonly Dme[];
  readonly locs: readonly Loc[];
  readonly markers: readonly Marker[];
  readonly leftOut: readonly string[];
}

/** Localizer coverage of FAA AIM 1-1-9 and FAA Order 8200.1D, figure 15-11: 18 nmi within 10 degrees, 10 nmi within 35 degrees. */
export const LOCALIZER_NEAR = { maxOffsetDeg: 35, maxNmi: 10 } as const;
export const LOCALIZER_FAR = { maxOffsetDeg: 10, maxNmi: 18 } as const;

/** Width of the marker beam along the course where the glideslope crosses it. FAA Order 8200.1D, chapter 15: 2,000 ft is the optimum of an
 * outer marker. For the others, this is the middle of the permitted range. */
const MARKER_WIDTH_FT: Readonly<Record<MarkerType, number>> = { OM: 2000, MM: 1000, IM: 500 };

class Unavailable extends Error {}
function need<T>(value: Sourced<T>, what: string): T {
  if (value.method === "unavailable") throw new Unavailable(`${what}: ${value.reason}`);
  return value.value;
}

/** Position in the frame of the course: `back` toward the approaching aircraft, `right` as seen by it, `up` above the origin. */
export function courseFrame(origin: Site, courseTrue: DegTrue, at: LatLon, altitude: number): { back: number; right: number; up: number } {
  const { eastM, northM, upM } = toEnu(origin.position, origin.elevation * METERS_PER_FOOT, at, altitude * METERS_PER_FOOT);
  const s = Math.sin(courseTrue * DEG), c = Math.cos(courseTrue * DEG);
  return { back: -(eastM * s + northM * c) / METERS_PER_FOOT, right: (eastM * c - northM * s) / METERS_PER_FOOT, up: upM / METERS_PER_FOOT };
}

function backCourse(l: Localizer): Loc["backCourse"] {
  // NASR: U unusable, R restricted, N no restrictions, Y usable. Without a published status it must not be used (AIM 1-1-9).
  if (l.backCourseStatus === null || l.backCourseStatus === "U") return null;
  if (l.backCourseStatus !== "R") return { maxOffsetDeg: LOCALIZER_FAR.maxOffsetDeg, maxNmi: LOCALIZER_FAR.maxNmi };
  const remark = l.remarks.find((r) => r.startsWith("LOC BC UNUSBL"));
  const limits = /^LOC BC UNUSBL BYD (\d+) DEG LEFT AND RIGHT OF COURSE; UNUSBL BYD (\d+) NM\.$/.exec(remark ?? "");
  if (!limits) throw new Unavailable(`restriction of the back course cannot be read: ${remark ?? "no remark"}`);
  return { maxOffsetDeg: Number(limits[1]), maxNmi: Number(limits[2]) };
}

export function buildStations(nav: NavData): Stations {
  const vors: Vor[] = [], dmes: Dme[] = [], locs: Loc[] = [], markers: Marker[] = [], leftOut: string[] = [];
  const attempt = (key: string, build: () => void): void => {
    try {
      build();
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      leftOut.push(`${key}: ${error.message}`);
    }
  };
  const volume = (code: string | null): ServiceVolume => {
    const found = code === null ? undefined : SERVICE_VOLUMES[code];
    if (!found) throw new Unavailable(`unknown service volume ${String(code)}`);
    return found;
  };

  for (const n of nav.navaids.vhf) {
    const { ident } = n;
    if (n.provides.azimuth) attempt(`${n.key} VOR`, () => vors.push({
      ident, frequency: need(n.frequencyKhz, "frequency"), position: need(n.position, "position"), elevation: need(n.elevationFtMsl, "elevation"),
      declination: need(n.stationDeclination, "declination"), volume: vorReception(volume(n.serviceVolume.vor)), restrictions: parseRestrictions(n.remarks, "VOR"),
    }));
    if (n.provides.distance) attempt(`${n.key} DME`, () => dmes.push({
      ident, frequency: need(n.frequencyKhz, "frequency"), position: need(n.dmePosition, "position"), elevation: need(n.elevationFtMsl, "elevation"),
      declination: n.stationDeclination.method === "unavailable" ? null : n.stationDeclination.value,
      volume: volume(n.serviceVolume.dme), restrictions: parseRestrictions(n.remarks, "DME"),
    }));
  }

  for (const airport of nav.airports.values()) for (const l of airport.localizers) attempt(l.key, () => {
    const site: Site = { position: need(l.position, "position"), elevation: need(l.elevationFtMsl, "elevation") };
    const frequency = need(l.frequencyKhz, "frequency"), courseTrue = need(l.courseTrue, "course");
    let glideslope: Glideslope | null = null;
    const g = l.glideslope;
    if (g) attempt(`${l.key} glideslope`, () => {
      const end = airport.runways.flatMap((r) => r.ends).find((e) => e.key === l.runwayEnd);
      if (!end) throw new Unavailable("its runway is not in the data");
      const position = need(g.position, "position"), angleDeg = need(g.angleDeg, "angle");
      const threshold = courseFrame(site, courseTrue, need(end.landingThreshold, "threshold"), site.elevation);
      const antenna = courseFrame(site, courseTrue, position, site.elevation);
      // The published crossing height belongs to the straight part of the path (AIM 1-1-9 d), extended to the threshold.
      const crossing = need(end.thresholdElevationFtMsl, "threshold elevation") + need(g.thresholdCrossingHeightFt, "crossing height");
      const origin = (crossing - Math.tan(angleDeg * DEG) * (threshold.back - antenna.back)) as FeetMsl;
      glideslope = { angleDeg, position, origin, beforeLocalizer: antenna.back as Feet };
    });
    const loc: Loc = {
      ...site, ident: l.ident, frequency, courseTrue, courseMag: l.courseMag.method === "unavailable" ? null : l.courseMag.value,
      halfWidthDeg: need(l.courseWidthDeg, "course width") / 2, backCourse: backCourse(l), glideslope,
    };
    locs.push(loc);
    const d = l.dme;
    if (d) attempt(`${l.key} DME`, () => dmes.push({
      ident: l.ident, frequency, position: need(d.position, "position"), elevation: need(d.elevationFtMsl, "elevation"),
      declination: null, volume: SERVICE_VOLUMES["ILS"]!, restrictions: [],
    }));
    for (const m of l.markers) attempt(`${l.key} ${m.type}`, () => {
      const at: Site = { position: need(m.position, "position"), elevation: need(m.elevationFtMsl, "elevation") };
      if (!loc.glideslope) throw new Unavailable("without a glideslope the width of its beam is not known");
      const { back } = courseFrame(site, courseTrue, at.position, at.elevation);
      const pathHeight = loc.glideslope.origin + Math.tan(loc.glideslope.angleDeg * DEG) * (back - loc.glideslope.beforeLocalizer) - at.elevation;
      markers.push({ ...at, type: m.type, courseTrue, halfWidthPerFoot: MARKER_WIDTH_FT[m.type] / 2 / pathHeight });
    });
  });
  return { vors, dmes, locs, markers, leftOut };
}

