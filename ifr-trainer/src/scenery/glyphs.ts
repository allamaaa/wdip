/**
 * Runway designation numerals and letters: FAA AC 150/5340-1M, figure A-6. Feet, from the lower left corner of the character as the
 * pilot on approach reads it. The corners of the slanted strokes are scaled from the drawing where it gives no dimension.
 */
export type Outline = readonly (readonly [right: number, up: number])[];
export interface Glyph { readonly width: number; readonly outline: Outline; readonly holes: readonly Outline[] }

const box = (left: number, bottom: number, right: number, top: number): Outline => [[left, bottom], [right, bottom], [right, top], [left, top]];
const glyph = (width: number, outline: Outline, ...holes: Outline[]): Glyph => ({ width, outline, holes });

/** The 6 is 63 ft high. The 9 is the same shape upside down, and its tail reaches 3 ft below the line. */
const SIX: Outline = [[0, 0], [20, 0], [20, 37], [5, 37], [5, 46.5], [15, 56], [15, 63], [0, 50]];
const HOLE_OF_SIX = box(5, 10, 15, 27);
const upsideDown = (o: Outline): Outline => o.map(([x, y]) => [20 - x, 60 - y] as const);

const GLYPHS: Readonly<Record<string, Glyph>> = {
  "0": glyph(20, box(0, 0, 20, 60), box(5, 10, 15, 50)),
  "1": glyph(7, [[2, 0], [7, 0], [7, 60], [2.5, 60], [0, 58], [0, 50], [2, 50]]),
  "2": glyph(20, [[0, 0], [20, 0], [20, 10], [5, 10], [5, 17], [20, 40], [20, 60], [0, 60], [0, 44], [5, 44], [5, 50], [15, 50], [15, 41], [0, 18]]),
  "3": glyph(20, [[0, 0], [20, 0], [20, 29], [12.5, 36], [20, 43], [20, 60], [0, 60], [0, 50], [15, 50], [15, 46.5], [3.5, 36], [15, 25.5], [15, 10], [0, 10]]),
  "4": glyph(25, [[15, 0], [20, 0], [20, 13], [25, 13], [25, 23], [20, 23], [20, 41], [15, 41], [15, 23], [6, 23], [15, 60], [10, 60], [0, 23], [0, 13], [15, 13]]),
  "5": glyph(20, [[0, 0], [20, 0], [20, 42], [5, 42], [5, 50], [20, 50], [20, 60], [0, 60], [0, 32], [15, 32], [15, 10], [0, 10]]),
  "6": glyph(20, SIX, HOLE_OF_SIX),
  "7": glyph(23, [[2, 0], [8, 0], [23, 60], [0, 60], [0, 50], [15, 50]]),
  "8": glyph(20, [[0, 0], [20, 0], [20, 30], [15.5, 34], [20, 38], [20, 60], [0, 60], [0, 38], [4.5, 34], [0, 30]], box(5, 10, 15, 29), box(5, 39, 15, 50)),
  "9": glyph(20, upsideDown(SIX), upsideDown(HOLE_OF_SIX)),
  L: glyph(20, [[0, 0], [20, 0], [20, 10], [5, 10], [5, 60], [0, 60]]),
  R: glyph(20, [[0, 0], [5, 0], [5, 25], [10, 25], [15, 0], [20, 0], [15, 25], [20, 25], [20, 60], [0, 60]], box(5, 35, 15, 50)),
  C: glyph(20, [[0, 0], [20, 0], [20, 14], [15, 14], [15, 10], [5, 10], [5, 50], [15, 50], [15, 46], [20, 46], [20, 60], [0, 60]]),
};
/** A 1 that stands alone has a foot, so that it does not look like a centerline stripe. */
const ONE_ALONE = glyph(20, [[0, 0], [20, 0], [20, 10], [12, 10], [12, 60], [7.5, 60], [5, 58], [5, 50], [7, 50], [7, 10], [0, 10]]);

export const GLYPH_HEIGHT = 60;
/** Between two numerals. Two ones stand 20 ft apart (27 ft from edge to edge of the same side). */
const SPACE = 15, SPACE_ON_NARROW_RUNWAY = 10, SPACE_OF_ELEVEN = 20;
/** Paint stays this far from the edge of the runway. */
const EDGE = 2;

/** The characters of one line and how far right of the runway centerline each begins. */
export function placeGlyphs(text: string, runwayWidthFt: number): { readonly glyph: Glyph; readonly right: number }[] {
  if (text === "1") return [{ glyph: ONE_ALONE, right: -ONE_ALONE.width / 2 }];
  const glyphs = [...text].map((c) => {
    const found = GLYPHS[c];
    if (!found) throw new Error(`no runway marking for "${c}"`);
    return found;
  });
  const total = (space: number): number => glyphs.reduce((sum, g) => sum + g.width, 0) + space * (glyphs.length - 1);
  let space = text === "11" ? SPACE_OF_ELEVEN : SPACE;
  if (total(space) > runwayWidthFt - 2 * EDGE) space = SPACE_ON_NARROW_RUNWAY;
  if (total(space) > runwayWidthFt - 2 * EDGE) throw new Error(`"${text}" does not fit on a runway ${runwayWidthFt} ft wide`);
  let right = -total(space) / 2;
  return glyphs.map((g) => {
    const placed = { glyph: g, right };
    right += g.width + space;
    return placed;
  });
}
