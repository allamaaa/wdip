/** Where a flight begins on an instrument approach, and what its radios are tuned to. All of it comes from the navigation data. */
import { geodesicDirect, geodesicInverse, type LatLon } from "../geo/geodesy.ts";
import { requireValue, type NavData } from "../navdata/index.ts";
import { degMag, degTrue, type DegTrue } from "../units/angles.ts";
import { kilohertz, METERS_PER_NAUTICAL_MILE, meters, type FeetMsl } from "../units/quantity.ts";
import type { RadioSettings } from "./radios.ts";
import type { Stations } from "./stations.ts";

/** Distance to the final approach fix at the start. About two minutes at approach speed. */
const BEFORE_FAF_NMI = 3;

export interface ApproachStart { readonly position: LatLon; readonly courseTrue: DegTrue; readonly altitude: FeetMsl }

/** On the localizer course before the final approach fix, at the lowest altitude there. Null for a runway without an ILS approach. */
export function approachStart(nav: NavData, runwayEnd: string): ApproachStart | null {
  for (const airport of nav.airports.values()) {
    const approach = airport.approaches.find((a) => a.kind === "ILS" && a.runwayEnd === runwayEnd && a.availability.status === "available");
    const faf = approach?.final.find((leg) => leg.roles.includes("FAF"));
    const localizer = airport.localizers.find((l) => l.key === approach?.localizer);
    const waypoint = nav.waypoints.waypoints.find((w) => w.key === faf?.fix);
    if (!localizer || !waypoint || !faf?.altitude) continue;
    const courseTrue = requireValue(localizer.courseTrue, "localizer course"), antenna = requireValue(localizer.position, "localizer antenna");
    const { distance } = geodesicInverse(antenna, requireValue(waypoint.position, "final approach fix"));
    const position = geodesicDirect(antenna, degTrue(courseTrue + 180), meters(distance + BEFORE_FAF_NMI * METERS_PER_NAUTICAL_MILE));
    return { position, courseTrue: degTrue(geodesicInverse(position, antenna).initialBearing), altitude: faf.altitude.ftMsl };
  }
  return null;
}

/** NAV 1 on the localizer of the runway, if it has one, with its published course set on both indicators, and NAV 2 on the nearest VOR. */
export function startRadios(stations: Stations, position: LatLon, localizer: string | null): RadioSettings {
  const nearest = [...stations.vors].sort((a, b) => geodesicInverse(position, a.position).distance - geodesicInverse(position, b.position).distance)[0];
  const vor = nearest?.frequency ?? kilohertz(108000), loc = stations.locs.find((l) => l.ident === localizer), course = degMag(Math.round(loc?.courseMag ?? 360));
  return {
    nav1: { active: loc?.frequency ?? vor, standby: vor, obs: course }, hsiCourse: course,
    nav2: { active: vor, standby: loc?.frequency ?? vor, obs: degMag(360) },
    com: { active: kilohertz(118000), standby: kilohertz(118000) }, source: "nav1",
  };
}
