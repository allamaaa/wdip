/** Format of the scenery files in public/scenery/v1. Heights are meters above mean sea level (NAVD 88), positions are WGS 84 degrees. */
import { z } from "zod";

export const SCENERY_VERSION = 1;

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const sourceSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  url: z.url(),
  sha256,
  bytes: z.number().int().positive(),
});
export type Source = z.infer<typeof sourceSchema>;

/**
 * Heights on a regular grid of latitude and longitude. `file` is a JSON file with one list of whole numbers for each row, from the
 * south-west corner: height = offsetM + scaleM x number. Between the points the ground consists of flat triangles, see `Ground`.
 * It is JSON because some web hosts refuse files of an unknown type.
 */
const gridSchema = z.strictObject({
  south: z.number(), west: z.number(),
  /** Grid steps in one degree. Whole numbers, so that positions have no rounding error. */
  stepsPerDegreeLat: z.number().int().positive(), stepsPerDegreeLon: z.number().int().positive(),
  rows: z.number().int().min(2), columns: z.number().int().min(2),
  offsetM: z.number(), scaleM: z.number().positive(),
  file: z.string().min(1), sha256,
});
export type Grid = z.infer<typeof gridSchema>;
export const heightsSchema = z.array(z.array(z.number().int()));

/**
 * A piece of ground with its own photograph. Level 0 covers the region. Around the runways a tile is cut into 4 x 4 tiles of the next
 * level: the list holds the tile and its parts, and only the parts are drawn. The photograph of the whole serves until theirs are
 * loaded. Row and column count from the south-west corner in tiles of the same level.
 */
const tileSchema = z.strictObject({
  level: z.number().int().min(0), row: z.number().int().min(0), column: z.number().int().min(0),
  image: z.strictObject({ file: z.string().min(1), sha256 }).nullable(),
});
export type Tile = z.infer<typeof tileSchema>;

export const scenerySchema = z.strictObject({
  schemaVersion: z.literal(SCENERY_VERSION),
  notice: z.string().min(1),
  sources: z.array(sourceSchema).min(1),
  grid: gridSchema,
  /** The USGS heights were shifted near each runway to meet the elevation that the FAA publishes for its threshold. */
  runwayFit: z.array(z.strictObject({ end: z.string(), faaElevationFtMsl: z.number(), usgsElevationFtMsl: z.number() })),
  /** Grid cells along one side of a level 0 tile. */
  cellsPerTile: z.number().int().positive(),
  tiles: z.array(tileSchema).min(1),
  imagery: z.strictObject({ title: z.string().min(1), service: z.url(), retrievedOn: z.iso.date() }).nullable(),
});
export type SceneryFile = z.infer<typeof scenerySchema>;

/** Tiles of one level along a side of a tile of the level above. */
export const TILE_SPLIT = 4;
