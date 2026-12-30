/** Paint on a runway: FAA AC 150/5340-1M, chapter 2 and figures A-1 to A-3. All lengths are feet. */
import { GLYPH_HEIGHT, placeGlyphs, type Outline } from "./glyphs.ts";

/** NASR codes: precision instrument, nonprecision instrument, basic. */
export const MARKING_TYPES = ["PIR", "NPI", "BSC"] as const;
export type MarkingType = typeof MARKING_TYPES[number];

export interface MarkedEnd {
  /** For example 09L. */
  readonly ident: string;
  readonly type: MarkingType;
  /** It has a published instrument approach. */
  readonly instrument: boolean;
}

/** A painted area. `right` counts from the runway centerline and `up` from the landing threshold, toward the other end. */
export interface Paint { readonly outline: Outline; readonly holes: readonly Outline[] }

const START = 20, STRIPE = 5.75, STRIPE_LENGTH = 150, GAP_AFTER_STRIPES = 40, LETTER_TO_NUMBER = 20, NUMBER_TO_CENTERLINE = 40;
const CENTERLINE_STRIPE = 120, CENTERLINE_GAP = 80, CENTERLINE_WIDTH: Record<MarkingType, number> = { PIR: 3, NPI: 1.5, BSC: 1 };
const AIMING_START = 1020, AIMING_MIN_RUNWAY = 4200;
/** Groups of touchdown zone bars: distance of the near edge from the threshold, and bars on each side. The aiming point lies between the first two. */
const TOUCHDOWN_ZONE = [[520, 3], [1520, 2], [2020, 2], [2520, 1], [3020, 1]] as const, BAR_LENGTH = 75, NO_BARS_NEAR_MIDPOINT = 900;

export const rectangle = (left: number, right: number, from: number, to: number): Paint => ({ outline: [[left, from], [right, from], [right, to], [left, to]], holes: [] });
/** The same area on both sides of the centerline. */
const pair = (inner: number, outer: number, from: number, to: number): Paint[] => [rectangle(inner, outer, from, to), rectangle(-outer, -inner, from, to)];

/** Stripes on each side of the centerline: table 2-2, and paragraph 2.5.5 for widths that are not in it. */
export function thresholdStripes(widthFt: number): number {
  const standard: Record<number, number> = { 60: 2, 75: 3, 100: 4, 150: 6, 200: 8 };
  return standard[widthFt] ?? Math.floor((Math.min(widthFt / 2 - 4, 92)) / (2 * STRIPE));
}

/** Where the runway number and letter stand, and where the centerline begins. */
function designationLayout(end: MarkedEnd): { readonly number: string; readonly letter: string; readonly letterAt: number; readonly numberAt: number; readonly centerline: number } {
  const match = /^(\d{2})([LCR]?)$/.exec(end.ident);
  if (!match) throw new Error(`not a runway identifier: "${end.ident}"`);
  const first = end.type === "BSC" ? START : START + STRIPE_LENGTH + GAP_AFTER_STRIPES;
  const numberAt = match[2] ? first + GLYPH_HEIGHT + LETTER_TO_NUMBER : first;
  return { number: String(Number(match[1])), letter: match[2]!, letterAt: first, numberAt, centerline: numberAt + GLYPH_HEIGHT + NUMBER_TO_CENTERLINE };
}

/** Everything that belongs to one end of the runway. */
export function endMarkings(end: MarkedEnd, lengthFt: number, widthFt: number): Paint[] {
  const paint: Paint[] = [], layout = designationLayout(end), scale = Math.min(1, widthFt / 150);
  if (end.type !== "BSC") {
    for (let i = 0; i < thresholdStripes(widthFt); i++) paint.push(...pair(STRIPE * (2 * i + 1), STRIPE * (2 * i + 2), START, START + STRIPE_LENGTH));
  }
  for (const [text, at] of [[layout.letter, layout.letterAt], [layout.number, layout.numberAt]] as const) {
    if (!text) continue;
    for (const { glyph, right } of placeGlyphs(text, widthFt)) {
      const move = (o: Outline): Outline => o.map(([x, y]) => [x + right, y + at] as const);
      paint.push({ outline: move(glyph.outline), holes: glyph.holes.map(move) });
    }
  }
  const inner = widthFt < 75 ? 36 * scale : Math.max(15, 36 * scale);
  if (end.type === "PIR" || (end.type === "NPI" && end.instrument && lengthFt >= AIMING_MIN_RUNWAY)) {
    paint.push(...pair(inner, inner + 30 * scale, AIMING_START, AIMING_START + (lengthFt >= AIMING_MIN_RUNWAY ? 150 : 100)));
  }
  if (end.type === "PIR") {
    for (const [from, bars] of TOUCHDOWN_ZONE) {
      if (from + BAR_LENGTH > lengthFt / 2 - NO_BARS_NEAR_MIDPOINT) continue;
      for (let i = 0; i < bars; i++) paint.push(...pair(inner + 11 * scale * i, inner + (11 * i + 6) * scale, from, from + BAR_LENGTH));
    }
  }
  return paint;
}

/** The centerline and the edges, measured from the first end. */
export function sharedMarkings(first: MarkedEnd, second: MarkedEnd, lengthFt: number, widthFt: number): Paint[] {
  const from = designationLayout(first).centerline, to = lengthFt - designationLayout(second).centerline;
  // Full stripes and gaps from both ends. Around the middle they are shortened evenly by what does not fit.
  const stripes = Math.ceil((to - from + CENTERLINE_GAP) / (CENTERLINE_STRIPE + CENTERLINE_GAP)), pieces = 2 * stripes - 1;
  const excess = stripes * CENTERLINE_STRIPE + (stripes - 1) * CENTERLINE_GAP - (to - from), shortened = Math.min(pieces, 13), before = (pieces - shortened) / 2;
  const width = Math.max(CENTERLINE_WIDTH[first.type], CENTERLINE_WIDTH[second.type]), paint: Paint[] = [];
  let at = from;
  for (let i = 0; i < pieces; i++) {
    const length = (i % 2 ? CENTERLINE_GAP : CENTERLINE_STRIPE) - (i >= before && i < before + shortened ? excess / shortened : 0);
    if (i % 2 === 0) paint.push(rectangle(-width / 2, width / 2, at, at + length));
    at += length;
  }
  if (first.type === "PIR" || second.type === "PIR") paint.push(...pair(widthFt / 2 - (widthFt >= 100 ? 3 : 1.5), widthFt / 2, 0, lengthFt));
  return paint;
}
