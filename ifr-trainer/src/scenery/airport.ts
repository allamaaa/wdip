/**
 * Turns the data file of an airport into pavement, paint and lights with positions on the earth. It knows no airport by name: every
 * value comes from the file, and every dimension from the FAA standards.
 */
import { geodesicInverse, WGS84_A, WGS84_F, type LatLon } from "../geo/geodesy.ts";
import { requireValue, type AirportFile, type Runway, type RunwayEnd } from "../navdata/index.ts";
import { DEG, type DegTrue } from "../units/angles.ts";
import { METERS_PER_FOOT } from "../units/quantity.ts";
import type { Ground } from "./ground.ts";
import { APPROACH_LIGHTS, EDGE_LIGHTS, PAPI_CODES, runwayLights, type Light, type LitEnd } from "./lights.ts";
import { endMarkings, MARKING_TYPES, rectangle, sharedMarkings, type MarkedEnd, type MarkingType, type Paint } from "./markings.ts";

/** Position in feet relative to one end of a runway: right of its centerline, and from its landing threshold toward the other end. */
export class RunwayFrame {
  readonly lengthFt: number;
  /** Direction of landing. */
  readonly bearing: DegTrue;
  readonly #from: LatLon;
  readonly #up: LatLon;
  readonly #right: LatLon;

  constructor(from: LatLon, to: LatLon) {
    const { distance, initialBearing } = geodesicInverse(from, to), feet = distance / METERS_PER_FOOT;
    this.lengthFt = feet;
    this.bearing = initialBearing;
    this.#from = from;
    this.#up = { latDeg: (to.latDeg - from.latDeg) / feet, lonDeg: (to.lonDeg - from.lonDeg) / feet };
    // Radii of curvature of the ellipsoid: feet for one degree of latitude and of longitude.
    const e2 = WGS84_F * (2 - WGS84_F), w = Math.sqrt(1 - e2 * Math.sin(from.latDeg * DEG) ** 2);
    const perLat = WGS84_A * (1 - e2) / w ** 3 * DEG / METERS_PER_FOOT, perLon = WGS84_A / w * Math.cos(from.latDeg * DEG) * DEG / METERS_PER_FOOT;
    this.#right = { latDeg: -Math.sin(initialBearing * DEG) / perLat, lonDeg: Math.cos(initialBearing * DEG) / perLon };
  }

  place(right: number, up: number): LatLon {
    return {
      latDeg: this.#from.latDeg + up * this.#up.latDeg + right * this.#right.latDeg,
      lonDeg: this.#from.lonDeg + up * this.#up.lonDeg + right * this.#right.lonDeg,
    };
  }
}

export interface RunwayScenery {
  readonly id: string;
  /** Landing from the first and from the second end. */
  readonly frames: readonly [RunwayFrame, RunwayFrame];
  readonly widthFt: number;
  readonly surface: "asphalt" | "concrete";
  /** In the frame of the first end. */
  readonly pavement: Paint;
  readonly paint: readonly (Paint & { readonly end: 0 | 1 })[];
  readonly lights: readonly Light[];
}

const SURFACES: Readonly<Record<string, RunwayScenery["surface"]>> = { ASPH: "asphalt", CONC: "concrete" };

/** What the data file asks for and this program cannot draw. Nothing is replaced silently. */
export function missingScenery(airport: AirportFile): string[] {
  const missing: string[] = [];
  for (const { id, surface, edgeLights, ends } of airport.runways) {
    const report = (what: string): void => void missing.push(`${airport.ident} ${id}: ${what}`);
    if (!SURFACES[surface]) report(`surface ${surface}`);
    if (edgeLights !== null && !EDGE_LIGHTS.includes(edgeLights)) report(`edge lights ${edgeLights}`);
    for (const { ident, markings: { type }, approachLights, vgsi, displacedThresholdFt } of ends) {
      if (!MARKING_TYPES.includes(type as MarkingType)) report(`${ident} markings ${type}`);
      if (approachLights !== null && !APPROACH_LIGHTS.includes(approachLights)) report(`${ident} approach lights ${approachLights}`);
      if (vgsi && !PAPI_CODES.includes(vgsi.code)) report(`${ident} glide path indicator ${vgsi.code}`);
      if (requireValue(displacedThresholdFt, "displaced threshold") !== 0) report(`${ident} displaced threshold`);
    }
  }
  return missing;
}

/**
 * Distance of the PAPI from the threshold, where its glide path crosses the threshold at the published height.
 * The path starts on the ground beside the units, which can be higher or lower than the threshold.
 */
export function papiDistanceFt(frame: RunwayFrame, ground: Ground, angleDeg: number, crossingFt: number): number {
  const threshold = ground.elevation(frame.place(0, 0)), slope = Math.tan(angleDeg * DEG);
  let distance = crossingFt / slope;
  for (let i = 0; i < 20; i++) distance = (crossingFt + threshold - ground.elevation(frame.place(0, distance))) / slope;
  return distance;
}

/** Runways in the order of drawing: at a crossing, the last one shows its markings (AC 150/5340-1M, 2.2.1). */
export function buildAirport(airport: AirportFile, ground: Ground): RunwayScenery[] {
  const instrument = new Set(airport.approaches.map((a) => a.runwayEnd));
  const built = airport.runways.map((runway: Runway): RunwayScenery & { readonly rank: number } => {
    const [a, b] = runway.ends, widthFt = requireValue(runway.widthFt, `width of ${runway.id}`), surface = SURFACES[runway.surface];
    const threshold = (end: RunwayEnd): LatLon => requireValue(end.landingThreshold, `threshold of ${end.key}`);
    const frames = [new RunwayFrame(threshold(a), threshold(b)), new RunwayFrame(threshold(b), threshold(a))] as const, { lengthFt } = frames[0];
    const marked = (end: RunwayEnd): MarkedEnd | null => {
      const type = MARKING_TYPES.find((t) => t === end.markings.type);
      return type ? { ident: end.ident, type, instrument: instrument.has(end.key) } : null;
    };
    const lit = (end: RunwayEnd, frame: RunwayFrame): LitEnd => {
      const { vgsi } = end, angleDeg = vgsi && requireValue(vgsi.angleDeg, `PAPI angle of ${end.key}`);
      return {
        instrument: instrument.has(end.key), reil: end.reil, approachLights: end.approachLights,
        papi: vgsi && angleDeg !== null && PAPI_CODES.includes(vgsi.code)
          ? { code: vgsi.code, angleDeg, distanceFt: papiDistanceFt(frame, ground, angleDeg, requireValue(vgsi.tchFt, `PAPI crossing height of ${end.key}`)) } : null,
      };
    };
    const first = marked(a), second = marked(b);
    return {
      id: runway.id, frames, widthFt, surface: surface ?? "asphalt",
      pavement: rectangle(-widthFt / 2, widthFt / 2, 0, lengthFt),
      paint: [
        ...(first && second ? sharedMarkings(first, second, lengthFt, widthFt).map((p) => ({ ...p, end: 0 as const })) : []),
        ...(first ? endMarkings(first, lengthFt, widthFt).map((p) => ({ ...p, end: 0 as const })) : []),
        ...(second ? endMarkings(second, lengthFt, widthFt).map((p) => ({ ...p, end: 1 as const })) : []),
      ],
      lights: runwayLights([lit(a, frames[0]), lit(b, frames[1])], lengthFt, widthFt, runway.edgeLights),
      rank: Math.max(...[first, second].map((e) => (e ? MARKING_TYPES.length - MARKING_TYPES.indexOf(e.type) : 0))) * 1e6 + lengthFt,
    };
  }).sort((x, y) => x.rank - y.rank);
  // No light stands on the pavement of another runway. High intensity lights go on in the pavement there (AC 150/5340-30J, 2.3.1.2.2).
  return built.map(({ rank: _, ...runway }) => {
    const others = built.filter((o) => o.id !== runway.id), flush = airport.runways.find((r) => r.id === runway.id)?.edgeLights === "HIGH";
    return { ...runway, lights: flush ? runway.lights : runway.lights.filter((l) => !others.some((o) => onRunway(o, runway.frames[l.end].place(l.right, l.up)))) };
  });
}

function onRunway({ frames: [frame], widthFt }: Pick<RunwayScenery, "frames" | "widthFt">, at: LatLon): boolean {
  // Solves for the place in the frame of the runway, by taking the two axes as a basis of the plane.
  const o = frame.place(0, 0), u = frame.place(0, 1), r = frame.place(1, 0);
  const [ux, uy, rx, ry] = [u.lonDeg - o.lonDeg, u.latDeg - o.latDeg, r.lonDeg - o.lonDeg, r.latDeg - o.latDeg], [x, y] = [at.lonDeg - o.lonDeg, at.latDeg - o.latDeg];
  const area = rx * uy - ry * ux, right = (x * uy - y * ux) / area, up = (rx * y - ry * x) / area;
  return Math.abs(right) <= widthFt / 2 && up >= 0 && up <= frame.lengthFt;
}
