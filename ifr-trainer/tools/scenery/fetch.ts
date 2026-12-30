import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Ground } from "../../src/scenery/ground.ts";
import type { Source } from "../../src/scenery/schema.ts";
import { download } from "../pipeline/fetch/fetch.ts";
import { sha256 } from "../pipeline/lock.ts";
import { cached, lockSchema, paths, readLock, type SceneryConfig, type SceneryLock } from "./config.ts";
import { elevationTiles } from "./elevation.ts";
import { alongRunways, gridShape, readNavData, runwayThresholds, tileTree } from "./build.ts";
import { fetchImagery } from "./imagery.ts";

const BUCKET = "https://prd-tnm.s3.amazonaws.com/";

/** The newest dated file of a tile. Dated files stay as they are, unlike those in the folder "current". */
async function newest(name: string): Promise<string> {
  const listing = (await download(`${BUCKET}?list-type=2&prefix=StagedProducts/Elevation/1/TIFF/historical/${name}/`)).toString("utf8");
  const files = [...listing.matchAll(/<Key>([^<]+_(\d{8})\.tif)<\/Key>/g)].sort((a, b) => a[2]!.localeCompare(b[2]!));
  const last = files.at(-1);
  if (!last) throw new Error(`the USGS lists no elevation file for ${name}`);
  return BUCKET + last[1]!;
}

/** Downloads what the lock file names. With `update`, or without a lock file, it takes the newest elevation files and photographs. */
export async function fetchScenery(config: SceneryConfig, today: string, update: boolean): Promise<void> {
  mkdirSync(paths.cache, { recursive: true });
  const locked = existsSync(paths.lock) && !update ? readLock() : null, save = (lock: SceneryLock): void => {
    const text = `${JSON.stringify(lockSchema.parse(lock), null, 1)}\n`;
    if (!existsSync(paths.lock) || readFileSync(paths.lock, "utf8") !== text) writeFileSync(paths.lock, text);
  };
  const shape = gridShape(config), { south, west, rows, columns, stepsPerDegreeLat, stepsPerDegreeLon } = shape;
  const names = elevationTiles(south, west, south + (rows - 1) / stepsPerDegreeLat, west + (columns - 1) / stepsPerDegreeLon), elevation: Source[] = [];
  for (const name of names) {
    const known = locked?.elevation.find((s) => s.id === name), url = known?.url ?? await newest(name), where = cached({ url });
    let data: Buffer | null = existsSync(where) ? readFileSync(where) : null;
    if (!data || (known && sha256(data) !== known.sha256)) {
      console.log(`downloading ${url}`);
      data = await download(url);
      if (known && sha256(data) !== known.sha256) throw new Error(`${url} no longer matches data/scenery.lock.json`);
      writeFileSync(where, data);
    }
    elevation.push({ id: name, title: `USGS 3D Elevation Program, 1 arc-second, ${name}`, url, sha256: sha256(data), bytes: data.length });
  }
  console.log(`${elevation.length} elevation files are cached`);
  if (update) rmSync(path.join(paths.cache, "images"), { recursive: true, force: true });
  const retrievedOn = locked?.retrievedOn ?? today, ground = new Ground(shape, new Float32Array(rows * columns));
  // Saved before the photographs: a download that stops goes on where it was.
  if (!locked) save({ retrievedOn, elevation, imagery: null });
  const imagery = await fetchImagery(tileTree(config, ground, alongRunways(runwayThresholds(await readNavData()))), config, ground, locked?.imagery ?? null, today);
  save({ retrievedOn, elevation, imagery });
}
