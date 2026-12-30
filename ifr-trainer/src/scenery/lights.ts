/**
 * Runway, approach and glide path lights: FAA AC 150/5340-30J and Order JO 6850.2C. All lengths are feet. Intensities are the required
 * averages of AC 150/5345-46E (runway lights), 150/5345-28H (PAPI) and 150/5345-51B (flashing lights).
 */
export type Color = "white" | "yellow" | "green" | "red";

export interface Beam { readonly color: Color; readonly candela: number }

/** One lamp. `right` counts from the runway centerline and `up` from the landing threshold of `end`, toward the other end. */
export interface Light {
  readonly end: 0 | 1;
  readonly right: number;
  readonly up: number;
  /** Seen from the approach to `end`, and from the opposite direction. */
  readonly front: Beam | null;
  readonly back: Beam | null;
  /** Angle from the middle of the beam at which a tenth of the intensity is left. Null: the same in every direction. */
  readonly beamDeg: number | null;
  /** Aim of the front beam: away from the runway centerline, and up. The back beam is level. */
  readonly toeOutDeg: number;
  readonly aimUpDeg: number;
  /** Seconds between flashes, and the time of the first one. */
  readonly flash: { readonly periodSec: number; readonly atSec: number } | null;
  /** For a PAPI unit: white is seen from above this angle, red from below. */
  readonly papiDeg: number | null;
}

export interface LitEnd {
  readonly instrument: boolean;
  /** NASR code, or null. */
  readonly approachLights: string | null;
  readonly reil: boolean;
  readonly papi: { readonly code: string; readonly angleDeg: number; readonly distanceFt: number } | null;
}

export const APPROACH_LIGHTS = ["MALSR"];
export const EDGE_LIGHTS = ["HIGH", "MED"];
/** Number of units, and the side of the runway: PAPI with 2 or 4 units on the left or right. */
export const PAPI_CODES = ["P2L", "P2R", "P4L", "P4R"];

/** Runway lights may stand 2 to 10 ft outside the pavement. 10 ft is recommended where jets operate. */
const OUTSIDE = 10;
const MAX_SPACING = 200, CAUTION_ZONE = 2000, THRESHOLD_SPACING = 10;
const HIGH = { white: 10_000, yellow: 5_000, green: 3_200, red: 2_500, beamDeg: 11 }; // L-862, L-862E
const MEDIUM = { white: 125, yellow: 67, green: 300, red: 10, beamDeg: 12 }; // L-861 (edge, all directions), L-861E (ends)
const REIL = { candela: 15_000, outside: 40, periodSec: 0.5, toeOutDeg: 15, aimUpDeg: 10, beamDeg: 25 }; // L-849, style A or E
/** Neither the order nor the circulars give the intensity of the steady approach lights: taken as that of the high intensity edge lights. */
const APPROACH = { candela: 10_000, flashCandela: 15_000, beamDeg: 15, periodSec: 0.5, sequenceSec: 1 / 15 };
const PAPI = { white: 30_000, red: 15_000, beamDeg: 11.3, outside: 50, spacing: 30 };
/** Aim of the units relative to the glide path in minutes of arc, from the unit nearest to the runway outward: tables 7-2 and 7-3. */
const PAPI_AIM: Record<string, readonly number[]> = { 2: [15, -15], 4: [30, 10, -10, -30] };

const steady = { toeOutDeg: 0, aimUpDeg: 0, flash: null, papiDeg: null } as const;

function endLights(end: 0 | 1, lit: LitEnd, widthFt: number, intensity: string): Light[] {
  const lights: Light[] = [], edge = widthFt / 2 + OUTSIDE, { green, red, beamDeg } = intensity === "HIGH" ? HIGH : MEDIUM;
  const approach = lit.approachLights === "MALSR";
  for (let i = 0; i < (lit.instrument ? 4 : 3); i++) {
    for (const right of [-edge + i * THRESHOLD_SPACING, edge - i * THRESHOLD_SPACING]) {
      lights.push({ ...steady, end, right, up: -OUTSIDE, beamDeg, front: approach ? null : { color: "green", candela: green }, back: { color: "red", candela: red } });
    }
  }
  if (approach) {
    const white = { color: "white", candela: APPROACH.candela } as const, beam = { beamDeg: APPROACH.beamDeg, back: null, aimUpDeg: 3 };
    // The threshold bar replaces the green threshold lights: one lamp every 10 ft across the runway.
    const lamps = Math.round(2 * edge / THRESHOLD_SPACING);
    for (let i = 0; i <= lamps; i++) lights.push({ ...steady, ...beam, end, right: -edge + 2 * edge * i / lamps, up: -OUTSIDE, front: { color: "green", candela: HIGH.green } });
    for (let station = 1; station <= 7; station++) {
      for (const middle of station === 5 ? [-28, 0, 28] : [0]) {
        for (let lamp = -2; lamp <= 2; lamp++) lights.push({ ...steady, ...beam, end, right: middle + 2.5 * lamp, up: -200 * station, front: white });
      }
    }
    for (let station = 8; station <= 12; station++) {
      lights.push({ ...steady, ...beam, end, right: 0, up: -200 * station, front: { color: "white", candela: APPROACH.flashCandela },
        flash: { periodSec: APPROACH.periodSec, atSec: (12 - station) * APPROACH.sequenceSec } });
    }
  }
  if (lit.reil) {
    for (const side of [-1, 1]) {
      lights.push({ ...steady, end, right: side * (widthFt / 2 + REIL.outside), up: -OUTSIDE, front: { color: "white", candela: REIL.candela }, back: null,
        beamDeg: REIL.beamDeg, toeOutDeg: REIL.toeOutDeg, aimUpDeg: REIL.aimUpDeg, flash: { periodSec: REIL.periodSec, atSec: 0 } });
    }
  }
  if (lit.papi) {
    const { code, angleDeg, distanceFt } = lit.papi, aims = PAPI_AIM[code[1]!];
    if (!aims) throw new Error(`unknown glide path indicator ${code}`);
    aims.forEach((minutes, i) => lights.push({ ...steady, end, right: (code.endsWith("L") ? -1 : 1) * (widthFt / 2 + PAPI.outside + i * PAPI.spacing), up: distanceFt,
      front: { color: "white", candela: PAPI.white }, back: null, beamDeg: PAPI.beamDeg, aimUpDeg: angleDeg, papiDeg: angleDeg + minutes / 60 }));
  }
  return lights;
}
/** Red is half as bright as white. */
export const PAPI_RED_SHARE = PAPI.red / PAPI.white;

/** Every light of one runway. */
export function runwayLights(ends: readonly [LitEnd, LitEnd], lengthFt: number, widthFt: number, intensity: string | null): Light[] {
  if (intensity === null) return [];
  const lights = [...endLights(0, ends[0], widthFt, intensity), ...endLights(1, ends[1], widthFt, intensity)];
  const { white, yellow, beamDeg } = intensity === "HIGH" ? HIGH : MEDIUM, caution = Math.min(CAUTION_ZONE, lengthFt / 2);
  // The lights at the runway ends are the first and the last of the row.
  const spaces = Math.ceil((lengthFt + 2 * OUTSIDE) / MAX_SPACING);
  const beam = (isCaution: boolean): Beam => isCaution ? { color: "yellow", candela: yellow } : { color: "white", candela: white };
  for (let i = 1; i < spaces; i++) {
    const up = -OUTSIDE + (lengthFt + 2 * OUTSIDE) * i / spaces;
    for (const side of [-1, 1]) {
      lights.push({ ...steady, end: 0, right: side * (widthFt / 2 + OUTSIDE), up, beamDeg: intensity === "HIGH" ? beamDeg : null,
        front: beam(ends[0].instrument && lengthFt - up < caution), back: beam(ends[1].instrument && up < caution) });
    }
  }
  return lights;
}
