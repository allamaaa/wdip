import path from "node:path";
import { z } from "zod";
import { sourceSchema, type Source } from "../../src/scenery/schema.ts";
import { ROOT, readJson } from "../pipeline/config.ts";

export const paths = {
  config: path.join(ROOT, "config/scenery.json"),
  lock: path.join(ROOT, "data/scenery.lock.json"),
  report: path.join(ROOT, "data/reports/scenery-report.md"),
  cache: path.join(ROOT, ".cache/usgs"),
  output: path.join(ROOT, "public/scenery/v1"),
};

/** Grid of the heights: 9 arc-seconds of latitude by 12 of longitude, about 280 by 250 m. */
export const STEPS_PER_DEGREE = { lat: 400, lon: 300 } as const;
export const CELLS_PER_TILE = 64;

const configSchema = z.strictObject({
  /** South-west corner of the region, in degrees. It must lie on a whole arc-second. */
  south: z.number(), west: z.number(),
  tileRows: z.number().int().positive(), tileColumns: z.number().int().positive(),
  /** Tiles closer than this to a runway are split into finer ones, once for each entry. */
  refineWithinKm: z.array(z.number().positive()),
  /** Width and height of the photograph of a tile, for each level. */
  imagePixels: z.array(z.number().int().positive()),
}).refine((c) => c.imagePixels.length === c.refineWithinKm.length + 1, "imagePixels needs one entry more than refineWithinKm");
export type SceneryConfig = z.infer<typeof configSchema>;

export const loadConfig = (): SceneryConfig => readJson(paths.config, configSchema);

/** Identifies the exact USGS files a build came from. */
export const lockSchema = z.strictObject({
  retrievedOn: z.iso.date(),
  elevation: z.array(sourceSchema).min(1),
  /** The files are named by tile. Null while they are being replaced. */
  imagery: z.strictObject({
    title: z.string().min(1), service: z.url(), retrievedOn: z.iso.date(),
    files: z.record(z.string(), z.strictObject({ sha256: z.string().regex(/^[0-9a-f]{64}$/), bytes: z.number().int().positive() })),
  }).nullable(),
});
export type SceneryLock = z.infer<typeof lockSchema>;

export const readLock = (): SceneryLock => readJson(paths.lock, lockSchema);
export const cached = (source: Pick<Source, "url">): string => path.join(paths.cache, path.posix.basename(new URL(source.url).pathname));
