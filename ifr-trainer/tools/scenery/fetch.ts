import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Source } from "../../src/scenery/schema.ts";
import { download } from "../pipeline/fetch/fetch.ts";
import { sha256 } from "../pipeline/lock.ts";
import { cached, lockSchema, paths, readLock, type SceneryConfig, type SceneryLock } from "./config.ts";
import { elevationTiles } from "./elevation.ts";
import { gridShape } from "./build.ts";

const BUCKET = "https://prd-tnm.s3.amazonaws.com/";

/** The newest dated file of a tile. Dated files stay as they are, unlike those in the folder "current". */
async function newest(name: string): Promise<string> {
  const listing = (await download(`${BUCKET}?list-type=2&prefix=StagedProducts/Elevation/1/TIFF/historical/${name}/`)).toString("utf8");
  const files = [...listing.matchAll(/<Key>([^<]+_(\d{8})\.tif)<\/Key>/g)].sort((a, b) => a[2]!.localeCompare(b[2]!));
  const last = files.at(-1);
  if (!last) throw new Error(`the USGS lists no elevation file for ${name}`);
  return BUCKET + last[1]!;
}

/** Downloads what the lock file names. With `update`, or without a lock file, it first looks for newer elevation files. */
export async function fetchScenery(config: SceneryConfig, today: string, update: boolean): Promise<void> {
  mkdirSync(paths.cache, { recursive: true });
  const obtain = async (source: Omit<Source, "sha256" | "bytes"> & Partial<Source>): Promise<Source> => {
    const where = cached(source as Source);
    let data: Buffer | null = existsSync(where) ? readFileSync(where) : null;
    if (!data || (source.sha256 && sha256(data) !== source.sha256)) {
      console.log(`downloading ${source.url}`);
      data = await download(source.url);
      if (source.sha256 && sha256(data) !== source.sha256) throw new Error(`${source.url} no longer matches data/scenery.lock.json`);
      writeFileSync(where, data);
    }
    return { id: source.id, title: source.title, url: source.url, sha256: sha256(data), bytes: data.length };
  };
  const locked = existsSync(paths.lock) && !update ? readLock() : null;
  const { south, west, rows, columns, stepsPerDegreeLat, stepsPerDegreeLon } = gridShape(config);
  const names = elevationTiles(south, west, south + (rows - 1) / stepsPerDegreeLat, west + (columns - 1) / stepsPerDegreeLon);
  const wanted = await Promise.all(names.map(async (name) => locked?.elevation.find((s) => s.id === name)
    ?? { id: name, title: `USGS 3D Elevation Program, 1 arc-second, ${name}`, url: await newest(name) }));
  const elevation: Source[] = [];
  for (const source of wanted) elevation.push(await obtain(source));
  const before = existsSync(paths.lock) ? readLock() : null;
  const lock: SceneryLock = { retrievedOn: today, elevation };
  if (JSON.stringify(before?.elevation) !== JSON.stringify(elevation)) writeFileSync(paths.lock, `${JSON.stringify(lockSchema.parse(lock), null, 2)}\n`);
  console.log(`${elevation.length} elevation files are cached and locked`);
}
