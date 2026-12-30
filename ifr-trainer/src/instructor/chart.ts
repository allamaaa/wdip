/** What the instructor's map shows: the stations that the simulator's receivers can hear, and its airports. All of it comes from the navigation data. */
import type { LatLon } from "../geo/geodesy.ts";
import { requireValue, type NavData } from "../navdata/index.ts";
import { LOCALIZER_FAR, type Loc, type Marker, type Stations } from "../nav/stations.ts";
import type { VariationEastDeg } from "../units/angles.ts";
import type { Feet, FeetMsl, Kilohertz } from "../units/quantity.ts";

export interface ChartNavaid {
  readonly ident: string;
  readonly name: string;
  /** What can be received. A TACAN gives a civil aircraft only its distance, so it is a DME here. */
  readonly kind: "VOR" | "VOR/DME" | "DME";
  readonly frequency: Kilohertz;
  readonly position: LatLon;
  /** Direction of the 0-degree radial from true north, for the compass rose. Null without radials. */
  readonly declination: VariationEastDeg | null;
}

export interface ChartLocalizer extends Pick<Loc, "ident" | "frequency" | "position" | "courseTrue" | "courseMag" | "halfWidthDeg"> {
  /** "35L" */
  readonly runway: string;
  readonly glideslope: boolean;
  readonly dme: boolean;
  /** How far the beam is drawn: its range near the course. */
  readonly lengthNmi: number;
  /** The same for the back course, or null if it must not be used. */
  readonly backCourseNmi: number | null;
}

export interface ChartRunway {
  readonly widthFt: Feet;
  readonly ends: readonly [ChartRunwayEnd, ChartRunwayEnd];
}
export interface ChartRunwayEnd { readonly ident: string; readonly pavementEnd: LatLon }
export interface ChartAirport { readonly ident: string; readonly name: string; readonly elevation: FeetMsl; readonly position: LatLon; readonly runways: readonly ChartRunway[] }

export interface Chart {
  readonly navaids: readonly ChartNavaid[];
  readonly localizers: readonly ChartLocalizer[];
  readonly markers: readonly Pick<Marker, "type" | "position" | "courseTrue">[];
  readonly airports: readonly ChartAirport[];
}

export function buildChart(nav: NavData, { vors, dmes, locs, markers }: Stations): Chart {
  const same = (a: { ident: string; frequency: Kilohertz }) => (b: { ident: string; frequency: Kilohertz }): boolean => a.ident === b.ident && a.frequency === b.frequency;
  const nameOf = (ident: string, frequency: Kilohertz): string => {
    const found = nav.navaids.vhf.find((n) => n.ident === ident && n.frequencyKhz.method !== "unavailable" && n.frequencyKhz.value === frequency);
    if (!found) throw new Error(`the station ${ident} is not in the navigation data`);
    return found.name;
  };
  const alone = dmes.filter((d) => !vors.some(same(d)) && !locs.some(same(d)));
  return {
    navaids: [
      ...vors.map((v): ChartNavaid => ({
        ident: v.ident, name: nameOf(v.ident, v.frequency), kind: dmes.some(same(v)) ? "VOR/DME" : "VOR", frequency: v.frequency, position: v.position, declination: v.declination,
      })),
      ...alone.map((d): ChartNavaid => ({ ident: d.ident, name: nameOf(d.ident, d.frequency), kind: "DME", frequency: d.frequency, position: d.position, declination: null })),
    ],
    localizers: locs.map((l) => ({
      ident: l.ident, frequency: l.frequency, position: l.position, courseTrue: l.courseTrue, courseMag: l.courseMag, halfWidthDeg: l.halfWidthDeg,
      runway: runwayOf(nav, l.ident), glideslope: l.glideslope !== null, dme: dmes.some(same(l)), lengthNmi: LOCALIZER_FAR.maxNmi, backCourseNmi: l.backCourse?.maxNmi ?? null,
    })),
    markers: markers.map(({ type, position, courseTrue }) => ({ type, position, courseTrue })),
    airports: [...nav.airports.values()].map((a) => ({
      ident: a.ident, name: a.name, elevation: requireValue(a.elevationFtMsl, `${a.ident} elevation`), position: requireValue(a.referencePoint, `${a.ident} reference point`),
      runways: a.runways.map((r) => {
        const end = (i: 0 | 1): ChartRunwayEnd => ({ ident: r.ends[i].ident, pavementEnd: requireValue(r.ends[i].pavementEnd, `${a.ident} ${r.ends[i].ident} pavement end`) });
        return { widthFt: requireValue(r.widthFt, `${a.ident} ${r.id} width`), ends: [end(0), end(1)] as const };
      }),
    })),
  };
}

function runwayOf(nav: NavData, ident: string): string {
  for (const airport of nav.airports.values()) {
    const found = airport.localizers.find((l) => l.ident === ident);
    if (found) return found.runwayEnd.split("/")[1]!;
  }
  throw new Error(`the localizer ${ident} is not in the navigation data`);
}

/** Every place on the chart, to choose the first view. */
export const chartPlaces = (chart: Chart): LatLon[] => [...chart.navaids, ...chart.localizers, ...chart.markers, ...chart.airports].map((x) => x.position);
