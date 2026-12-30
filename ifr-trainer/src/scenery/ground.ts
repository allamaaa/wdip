/** Height of the ground. The outside view draws exactly this surface, and the landing gear stands on it. */
import type { LatLon } from "../geo/geodesy.ts";
import { feetMsl, METERS_PER_FOOT, type FeetMsl } from "../units/quantity.ts";
import type { Grid } from "./schema.ts";

export type GridShape = Pick<Grid, "south" | "west" | "stepsPerDegreeLat" | "stepsPerDegreeLon" | "rows" | "columns">;

export const gridPosition = ({ south, west, stepsPerDegreeLat, stepsPerDegreeLon }: GridShape, row: number, column: number): LatLon =>
  ({ latDeg: south + row / stepsPerDegreeLat, lonDeg: west + column / stepsPerDegreeLon });

export class Ground {
  readonly shape: GridShape;
  readonly #heights: ArrayLike<number>;

  /** @param heights meters above mean sea level, row by row from the south-west corner. */
  constructor(shape: GridShape, heights: ArrayLike<number>) {
    if (heights.length !== shape.rows * shape.columns) throw new Error(`${shape.rows} x ${shape.columns} heights expected, got ${heights.length}`);
    this.shape = shape;
    this.#heights = heights;
  }

  static decode(grid: Grid, heights: readonly (readonly number[])[]): Ground {
    if (heights.length !== grid.rows || heights.some((row) => row.length !== grid.columns)) throw new Error(`${grid.file} does not have ${grid.rows} x ${grid.columns} heights`);
    return new Ground(grid, Float64Array.from(heights.flat(), (n) => grid.offsetM + grid.scaleM * n));
  }

  /** Meters above mean sea level at a grid point. */
  at(row: number, column: number): number {
    return this.#heights[row * this.shape.columns + column]!;
  }

  position(row: number, column: number): LatLon { return gridPosition(this.shape, row, column); }

  /**
   * Meters above mean sea level. Each grid cell is two triangles that meet on the line from its south-west to its north-east corner.
   * Outside the grid, the height of the nearest edge goes on.
   */
  heightM({ latDeg, lonDeg }: LatLon): number {
    const { south, west, stepsPerDegreeLat, stepsPerDegreeLon, rows, columns } = this.shape;
    const y = Math.min(rows - 1, Math.max(0, (latDeg - south) * stepsPerDegreeLat));
    const x = Math.min(columns - 1, Math.max(0, (lonDeg - west) * stepsPerDegreeLon));
    const row = Math.min(rows - 2, Math.floor(y)), column = Math.min(columns - 2, Math.floor(x)), north = y - row, east = x - column;
    const southWest = this.at(row, column), northEast = this.at(row + 1, column + 1);
    if (north > east) {
      const northWest = this.at(row + 1, column);
      return southWest + north * (northWest - southWest) + east * (northEast - northWest);
    }
    const southEast = this.at(row, column + 1);
    return southWest + east * (southEast - southWest) + north * (northEast - southEast);
  }

  /** Cuts a flat shape along the ground's triangles. Each part then lies exactly on the surface. The shape must be convex. */
  drape(shape: readonly LatLon[]): LatLon[][] {
    const { south, west, stepsPerDegreeLat, stepsPerDegreeLon } = this.shape;
    const y = (p: LatLon): number => (p.latDeg - south) * stepsPerDegreeLat, x = (p: LatLon): number => (p.lonDeg - west) * stepsPerDegreeLon;
    let parts = [[...shape]];
    // The edges of the triangles lie where one of these is a whole number.
    for (const measure of [y, x, (p: LatLon) => y(p) - x(p)]) parts = parts.flatMap((part) => slice(part, measure));
    return parts;
  }

  covers({ latDeg, lonDeg }: LatLon): boolean {
    const { rows, columns } = this.shape, southWest = this.position(0, 0), northEast = this.position(rows - 1, columns - 1);
    return latDeg >= southWest.latDeg && latDeg <= northEast.latDeg && lonDeg >= southWest.lonDeg && lonDeg <= northEast.lonDeg;
  }

  elevation(at: LatLon): FeetMsl {
    return feetMsl(this.heightM(at) / METERS_PER_FOOT);
  }
}

/** Cuts a convex shape wherever `measure`, which must be linear, passes a whole number. */
function slice(shape: LatLon[], measure: (p: LatLon) => number): LatLon[][] {
  const values = shape.map(measure), parts: LatLon[][] = [];
  let rest = shape;
  for (let line = Math.floor(Math.min(...values)) + 1; line < Math.max(...values); line++) {
    const below: LatLon[] = [], above: LatLon[] = [];
    rest.forEach((a, i) => {
      const b = rest[(i + 1) % rest.length]!, from = measure(a) - line, to = measure(b) - line;
      if (from <= 0) below.push(a);
      if (from >= 0) above.push(a);
      if (from * to < 0) {
        const t = from / (from - to), crossing = { latDeg: a.latDeg + t * (b.latDeg - a.latDeg), lonDeg: a.lonDeg + t * (b.lonDeg - a.lonDeg) };
        below.push(crossing);
        above.push(crossing);
      }
    });
    if (below.length > 2) parts.push(below);
    rest = above;
  }
  if (rest.length > 2) parts.push(rest);
  return parts;
}
