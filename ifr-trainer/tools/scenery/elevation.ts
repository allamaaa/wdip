/** USGS 3D Elevation Program (3DEP), seamless 1 arc-second heights: GeoTIFF files of one degree each. */
import { fromArrayBuffer } from "geotiff";
import type { GridShape } from "../../src/scenery/ground.ts";
import { DataParseError } from "../pipeline/errors.ts";

const PIXELS_PER_DEGREE = 3600;
/** Every file overlaps its neighbors by this many pixels on each side. */
const OVERLAP = 6;
const PIXELS = PIXELS_PER_DEGREE + 2 * OVERLAP;
const NAD_83 = 4269;

/** Names of the files that cover an area, such as n48w098: the latitude of the north edge and the longitude of the west edge. */
export function elevationTiles(south: number, west: number, north: number, east: number): string[] {
  const names: string[] = [];
  for (let lat = Math.floor(south); lat < north; lat++) {
    for (let lon = Math.floor(west); lon < east; lon++) names.push(`n${String(lat + 1).padStart(2, "0")}w${String(-lon).padStart(3, "0")}`);
  }
  return names;
}

export const corner = (name: string): { north: number; west: number } => {
  const match = /^n(\d{2})w(\d{3})$/.exec(name);
  if (!match) throw new Error(`not a tile name: ${name}`);
  return { north: Number(match[1]), west: -Number(match[2]) };
};

/** Heights in meters, row by row from the NORTH-west corner, with the overlap. Checks that the file is what this program expects. */
export async function readElevation(name: string, bytes: ArrayBuffer): Promise<Float32Array> {
  const image = await (await fromArrayBuffer(bytes)).getImage(), { north, west } = corner(name);
  const near = (a: number | undefined, b: number, what: string): void => {
    if (a === undefined || Math.abs(a - b) > 1e-6) throw new DataParseError(`${name}: ${what} is ${a}, expected ${b}`);
  };
  near(image.getWidth(), PIXELS, "width");
  near(image.getHeight(), PIXELS, "height");
  const [x, y] = image.getOrigin(), [stepX, stepY] = image.getResolution();
  near(x, west - OVERLAP / PIXELS_PER_DEGREE, "west edge");
  near(y, north + OVERLAP / PIXELS_PER_DEGREE, "north edge");
  near(stepX! * PIXELS_PER_DEGREE, 1, "pixel width");
  near(stepY! * PIXELS_PER_DEGREE, -1, "pixel height");
  const keys = image.getGeoKeys() as { GeographicTypeGeoKey?: number; GTRasterTypeGeoKey?: number } | null;
  near(keys?.GeographicTypeGeoKey, NAD_83, "coordinate system");
  near(keys?.GTRasterTypeGeoKey, 1, "raster type (pixel is area)");
  const heights = await image.readRasters({ interleave: true }) as unknown;
  if (!(heights instanceof Float32Array) || heights.length !== PIXELS ** 2) throw new DataParseError(`${name}: one band of 32-bit numbers expected`);
  return heights;
}

/** Averages the pixels around every grid point. Each pixel counts once, for the nearest point. */
export class GridAverage {
  readonly shape: GridShape;
  readonly #sums: Float64Array;
  readonly #counts: Uint32Array;

  constructor(shape: GridShape) {
    this.shape = shape;
    this.#sums = new Float64Array(shape.rows * shape.columns);
    this.#counts = new Uint32Array(shape.rows * shape.columns);
  }

  add(name: string, heights: Float32Array): void {
    const { north, west } = corner(name), { rows, columns } = this.shape;
    const nearest = (degrees: number, from: number, steps: number): number => Math.round((degrees - from) * steps);
    const columnOf = Array.from({ length: PIXELS_PER_DEGREE }, (_, i) => nearest(west + (i + 0.5) / PIXELS_PER_DEGREE, this.shape.west, this.shape.stepsPerDegreeLon));
    for (let i = 0; i < PIXELS_PER_DEGREE; i++) {
      const row = nearest(north - (i + 0.5) / PIXELS_PER_DEGREE, this.shape.south, this.shape.stepsPerDegreeLat);
      if (row < 0 || row >= rows) continue;
      for (let j = 0; j < PIXELS_PER_DEGREE; j++) {
        const column = columnOf[j]!;
        if (column < 0 || column >= columns) continue;
        const height = heights[(i + OVERLAP) * PIXELS + j + OVERLAP]!;
        // The file marks missing pixels with -999999. The lowest dry land in the US is at -86 m.
        if (!(height > -100 && height < 7000)) throw new DataParseError(`${name}: no height at line ${i}, pixel ${j}`);
        const at = row * columns + column;
        this.#sums[at]! += height;
        this.#counts[at]!++;
      }
    }
  }

  result(): Float64Array {
    // 9 x 12 pixels belong to a point, and half or a quarter of them on the edge of the grid.
    if (this.#counts.some((n) => n < 20)) throw new DataParseError("the elevation files do not cover the region");
    return this.#sums.map((sum, i) => sum / this.#counts[i]!);
  }
}
