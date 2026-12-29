/**
 * What an antenna receives at a point in space. These functions stand for the radio waves, so they may use the true position of the
 * aircraft. Instruments and the autopilot see only their results. `null` means: no usable signal, show the flag.
 */
import { toEnu, type LatLon } from "../geo/geodesy.ts";
import { DEG, degMag, normalize360, trueToMagnetic, degTrue, type DegMag } from "../units/angles.ts";
import { METERS_PER_FOOT, METERS_PER_NAUTICAL_MILE } from "../units/quantity.ts";
import { isRestricted } from "./restrictions.ts";
import { lineOfSightNmi } from "./serviceVolumes.ts";
import { courseFrame, LOCALIZER_FAR, LOCALIZER_NEAR, type Dme, type Loc, type Marker, type Vor } from "./stations.ts";

/** Position of the aircraft's antennas. Altitude is above mean sea level. */
export interface Antenna { readonly position: LatLon; readonly altitude: number }

const FEET_PER_NMI = METERS_PER_NAUTICAL_MILE / METERS_PER_FOOT;
/** The localizer is usable up to this height above its antenna (AIM 1-1-9 b 5). */
const LOCALIZER_TOP_FT = 4500;
/** Glideslope coverage: FAA Order 8200.1D, figure 15-12. The angles are multiples of the published path angle. */
const GLIDESLOPE_NMI = 10, GLIDESLOPE_SIDE_DEG = 8, GLIDESLOPE_LOWEST = 0.3, GLIDESLOPE_HIGHEST = 1.75;
/** Full scale of the glideslope needle, from SPEC.md. FAA Order 8200.1D measures 0.7 degrees between the half-scale points. */
export const GLIDESLOPE_FULL_SCALE_DEG = 0.7;
/**
 * Steeper than this above a VOR, its radials cannot be told apart. No official value was found: 60 degrees is an assumption. At 2,000 ft
 * above the station, the cone is then 0.4 nmi wide.
 */
const VOR_CONE_DEG = 60;
/** AIM 1-1-9 f: the beam is about 4,200 ft across the course where it is 2,400 ft along it. */
const MARKER_LENGTH_TO_WIDTH = 4200 / 2400;

function fromStation(site: { position: LatLon; elevation: number }, a: Antenna): { azimuthTrue: number; elevationDeg: number; distanceNmi: number; slantNmi: number; heightFt: number } {
  const { eastM, northM, upM } = toEnu(site.position, site.elevation * METERS_PER_FOOT, a.position, a.altitude * METERS_PER_FOOT);
  const level = Math.hypot(eastM, northM);
  return {
    azimuthTrue: normalize360(Math.atan2(eastM, northM) / DEG), elevationDeg: Math.atan2(upM, level) / DEG,
    distanceNmi: level / METERS_PER_NAUTICAL_MILE, slantNmi: Math.hypot(level, upM) / METERS_PER_NAUTICAL_MILE,
    heightFt: a.altitude - site.elevation,
  };
}

/** Radial of the aircraft from the station, by the station's own north. */
export function vorSignal(v: Vor, a: Antenna): { readonly radial: DegMag } | null {
  const s = fromStation(v, a);
  const radial = trueToMagnetic(degTrue(s.azimuthTrue), v.declination);
  if (s.elevationDeg > VOR_CONE_DEG || s.distanceNmi > v.volume(s.heightFt)) return null;
  return isRestricted(v.restrictions, radial, s.distanceNmi, a.altitude) ? null : { radial };
}

/** Slant distance in nmi: directly above the station it shows the height. */
export function dmeSignal(d: Dme, a: Antenna): number | null {
  const s = fromStation(d, a);
  if (s.distanceNmi > d.volume(s.heightFt)) return null;
  if (d.declination !== null && isRestricted(d.restrictions, degMag(s.azimuthTrue - d.declination), s.distanceNmi, a.altitude)) return null;
  return s.slantNmi;
}

/**
 * Deviation in fractions of full scale. Positive moves the needle right. The two sides of the beam are fixed to the ground, left and right of the
 * landing direction, so the needle reads backwards when flying against it: outbound, and inbound on the back course.
 */
export function localizerSignal(l: Loc, a: Antenna): number | null {
  const { back, right } = courseFrame(l, l.courseTrue, a.position, a.altitude);
  const nmi = Math.hypot(back, right) / FEET_PER_NMI, height = a.altitude - l.elevation;
  const offset = Math.atan2(Math.abs(right), Math.abs(back)) / DEG;
  const within = (limit: { maxOffsetDeg: number; maxNmi: number }): boolean => offset <= limit.maxOffsetDeg && nmi <= limit.maxNmi;
  const covered = back >= 0 ? within(LOCALIZER_NEAR) || within(LOCALIZER_FAR) : l.backCourse !== null && within(l.backCourse);
  if (!covered || height > LOCALIZER_TOP_FT || nmi > lineOfSightNmi(height)) return null;
  return (-Math.sign(right) * offset) / l.halfWidthDeg;
}

/** Deviation in fractions of full scale. Positive moves the needle up: the path is above the aircraft. */
export function glideslopeSignal(l: Loc, a: Antenna): number | null {
  const g = l.glideslope;
  if (!g) return null;
  const { back, right } = courseFrame(l, l.courseTrue, a.position, a.altitude);
  const before = back - g.beforeLocalizer;
  const s = fromStation({ position: g.position, elevation: g.origin }, a);
  if (before <= 0 || Math.atan2(Math.abs(right), before) / DEG > GLIDESLOPE_SIDE_DEG || s.distanceNmi > GLIDESLOPE_NMI) return null;
  if (s.elevationDeg < GLIDESLOPE_LOWEST * g.angleDeg || s.elevationDeg > GLIDESLOPE_HIGHEST * g.angleDeg) return null;
  return (g.angleDeg - s.elevationDeg) / GLIDESLOPE_FULL_SCALE_DEG;
}

/** True inside the marker's upward beam, which is an ellipse that grows with height. */
export function inMarkerBeam(m: Marker, a: Antenna): boolean {
  const { back, right, up } = courseFrame(m, m.courseTrue, a.position, a.altitude);
  const half = up * m.halfWidthPerFoot;
  return half > 0 && Math.hypot(back / half, right / (half * MARKER_LENGTH_TO_WIDTH)) <= 1;
}
