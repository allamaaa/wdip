import { describe, expect, it } from "vitest";
import { geodesicDirect, geodesicInverse, type LatLon } from "../../src/geo/geodesy.ts";
import { Ground, type GridShape } from "../../src/scenery/ground.ts";
import { drawnTiles, parentOf, placeWithin, tileKey, type TileIndex } from "../../src/scenery/tiles.ts";
import { meters } from "../../src/units/quantity.ts";
import { degTrue } from "../../src/units/angles.ts";
import { elevationTiles, GridAverage, readElevation } from "../../tools/scenery/elevation.ts";
import { fitGround, steepest } from "../../tools/scenery/fit.ts";

const shape: GridShape = { south: 47, west: -97, stepsPerDegreeLat: 400, stepsPerDegreeLon: 300, rows: 41, columns: 31 };
/** Uneven ground, without a pattern that could hide a mix-up of rows and columns. */
const heights = Array.from({ length: shape.rows * shape.columns }, (_, i) => 250 + 40 * Math.sin(i * 1.7) + (i % 31));
const ground = new Ground(shape, heights);
const at = (y: number, x: number): LatLon => ({ latDeg: 47 + y / 400, lonDeg: -97 + x / 300 });

describe("ground", () => {
  it("passes through every grid point", () => {
    for (let row = 0; row < shape.rows; row++) for (let column = 0; column < shape.columns; column++) expect(ground.heightM(ground.position(row, column))).toBeCloseTo(heights[row * 31 + column]!, 6);
  });
  it("consists of the two flat triangles that the graphics card draws", () => {
    const [sw, se, nw, ne] = [ground.at(5, 7), ground.at(5, 8), ground.at(6, 7), ground.at(6, 8)];
    expect(ground.heightM(at(5.2, 7.7))).toBeCloseTo(sw + 0.7 * (se - sw) + 0.2 * (ne - se), 6);
    expect(ground.heightM(at(5.9, 7.4))).toBeCloseTo(sw + 0.9 * (nw - sw) + 0.4 * (ne - nw), 6);
    expect(ground.heightM(at(5.5, 7.5))).toBeCloseTo((sw + ne) / 2, 6);
  });
  it("has no steps between the cells", () => {
    for (let i = 0; i < 500; i++) {
      const y = 1 + (i * 0.077) % 38, x = 1 + (i * 0.1313) % 28, here = ground.heightM(at(y, x));
      for (const [dy, dx] of [[1e-6, 0], [0, 1e-6], [-1e-6, 1e-6]] as const) expect(Math.abs(ground.heightM(at(y + dy, x + dx)) - here)).toBeLessThan(1e-3);
    }
  });
  it("goes on at the height of its edge outside the grid", () => {
    expect(ground.heightM(at(-50, 4))).toBeCloseTo(ground.at(0, 4), 6);
    expect(ground.heightM(at(60, 99))).toBeCloseTo(ground.at(40, 30), 6);
  });
  it("cuts a shape along its triangles without losing any of it", () => {
    const area = (s: readonly LatLon[]): number => Math.abs(s.reduce((sum, p, i) => { const q = s[(i + 1) % s.length]!; return sum + p.lonDeg * q.latDeg - q.lonDeg * p.latDeg; }, 0)) / 2;
    const triangle = [at(3.3, 4.1), at(9.8, 6.2), at(5.1, 11.7)], parts = ground.drape(triangle);
    expect(parts.length).toBeGreaterThan(20);
    expect(parts.reduce((sum, p) => sum + area(p), 0)).toBeCloseTo(area(triangle), 9);
    for (const part of parts) {
      const mean = { latDeg: part.reduce((s, p) => s + p.latDeg, 0) / part.length, lonDeg: part.reduce((s, p) => s + p.lonDeg, 0) / part.length };
      // On a flat part, the height in the middle is the average of the heights of the corners.
      expect(ground.heightM(mean)).toBeCloseTo(part.reduce((s, p) => s + ground.heightM(p), 0) / part.length, 6);
    }
    expect(ground.drape([at(3.2, 3.1), at(3.4, 3.1), at(3.4, 3.15)])).toHaveLength(1);
  });
});

describe("tiles", () => {
  const cut = (whole: TileIndex): TileIndex[] => Array.from({ length: 16 }, (_, i) => ({ level: whole.level + 1, row: whole.row * 4 + Math.floor(i / 4), column: whole.column * 4 + i % 4 }));
  const [a, b] = [{ level: 0, row: 2, column: 1 }, { level: 0, row: 2, column: 2 }], parts = cut(a), finer = cut(parts[6]!);
  it("draws a cut tile only through its parts", () => {
    const drawn = drawnTiles([a, b, ...parts, ...finer]);
    expect(drawn).toHaveLength(1 + 15 + 16);
    expect(drawn.map(tileKey)).not.toContain(tileKey(parts[6]!));
    expect(drawn.reduce((sum, t) => sum + 16 ** -t.level, 0)).toBeCloseTo(2, 12);
  });
  it("finds a part within the photograph of the whole", () => {
    expect(parentOf(finer[0]!)).toEqual(parts[6]);
    expect(placeWithin(parts[6]!, a)).toEqual({ east: 0.5, north: 0.25, share: 0.25 });
    expect(placeWithin(finer[15]!, a)).toEqual({ east: 0.5 + 3 / 16, north: 0.25 + 3 / 16, share: 1 / 16 });
    expect(placeWithin(b, b)).toEqual({ east: 0, north: 0, share: 1 });
  });
});

describe("USGS elevation", () => {
  it("names the files that cover a region by their north-west corner", () => {
    expect(elevationTiles(46.48, -97.98, 48.4, -96.06)).toEqual(["n47w098", "n47w097", "n48w098", "n48w097", "n49w098", "n49w097"]);
    expect(elevationTiles(47, -97, 48, -96)).toEqual(["n48w097"]);
  });
  // A plane that rises to the north and to the east, in the layout of a USGS file: from the north-west corner, with the overlap.
  const plane = (p: LatLon): number => 300 + 100 * (p.latDeg - 47) + 50 * (p.lonDeg + 97);
  const PIXELS = 3612, file = new Float32Array(PIXELS ** 2);
  for (let i = 0; i < PIXELS; i++) for (let j = 0; j < PIXELS; j++) file[i * PIXELS + j] = plane({ latDeg: 48 - (i - 5.5) / 3600, lonDeg: -97 + (j - 5.5) / 3600 });
  const inside: GridShape = { ...shape, south: 47.25, west: -96.75 };
  it("averages the pixels around each grid point", () => {
    const average = new GridAverage(inside);
    average.add("n48w097", file);
    const result = average.result(), grid = new Ground(inside, result);
    for (let row = 0; row < inside.rows; row += 5) for (let column = 0; column < inside.columns; column += 5) expect(grid.at(row, column)).toBeCloseTo(plane(grid.position(row, column)), 1);
  });
  it("refuses missing pixels and missing files", () => {
    const damaged = Float32Array.from(file);
    damaged[1800 * PIXELS + 1800] = -999999;
    expect(() => new GridAverage({ ...inside, south: 47.45, west: -96.55 }).add("n48w097", damaged)).toThrow(/no height/);
    const half = new GridAverage({ ...inside, west: -97.05 });
    half.add("n48w097", file);
    expect(() => half.result()).toThrow(/do not cover/);
  });
  it("refuses a file that is not a USGS elevation tile", async () => {
    await expect(readElevation("n48w097", new TextEncoder().encode("<html>not found</html>").buffer as ArrayBuffer)).rejects.toThrow();
  });
});

describe("fit to the runways", () => {
  const flat = Float64Array.from({ length: shape.rows * shape.columns }, () => 256), start = at(20, 12);
  const end = geodesicDirect(start, degTrue(0), meters(2000)), points = [
    { end: "A", position: start, heightM: 257 }, { end: "B", position: end, heightM: 256.4 },
    { end: "C", position: geodesicDirect(start, degTrue(80), meters(400)), heightM: 257.1 },
  ];
  const fitted = fitGround(shape, flat, points), after = new Ground(shape, fitted);
  it("brings the ground to the published elevation of every threshold", () => {
    for (const p of points) expect(Math.abs(after.heightM(p.position) - p.heightM)).toBeLessThan(0.002);
  });
  it("leaves distant ground alone, and stays between the shifts nearby", () => {
    expect(after.at(0, 0)).toBe(256);
    const middle = after.heightM(geodesicDirect(start, degTrue(0), meters(1000)));
    expect(middle).toBeGreaterThan(256.3);
    expect(middle).toBeLessThan(257.2);
    expect(steepest(after, start, end)).toBeLessThan(0.002);
  });
  it("refuses sources that contradict each other", () => {
    expect(() => fitGround(shape, flat, [{ end: "A", position: start, heightM: 260 }])).toThrow(/A: FAA and USGS elevations differ by 4\.0 m/);
  });
  it("measures slopes", () => {
    const ramp = new Ground(shape, Array.from({ length: shape.rows * shape.columns }, (_, i) => 200 + 3 * Math.floor(i / 31)));
    const perStep = geodesicInverse(at(3, 3), at(4, 3)).distance;
    expect(steepest(ramp, start, end)).toBeCloseTo(3 / perStep, 4);
  });
});

it("refuses heights that do not fill the grid", () => {
  const grid = { south: 47, west: -97, stepsPerDegreeLat: 100, stepsPerDegreeLon: 100, rows: 2, columns: 3, offsetM: 10, scaleM: 0.5, file: "heights.json", sha256: "" };
  expect(Ground.decode(grid, [[0, 1, 2], [3, 4, 5]]).at(1, 2)).toBe(12.5);
  expect(() => Ground.decode(grid, [[0, 1, 2], [3, 4]])).toThrow(/2 x 3 heights/);
  expect(() => Ground.decode(grid, [[0, 1, 2]])).toThrow(/2 x 3 heights/);
});
