/** Aerial photographs of the National Agriculture Imagery Program (NAIP), from the image service of the USGS National Map. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Ground } from "../../src/scenery/ground.ts";
import { tileBounds, tileKey, type TileIndex } from "../../src/scenery/tiles.ts";
import { download } from "../pipeline/fetch/fetch.ts";
import { sha256 } from "../pipeline/lock.ts";
import { CELLS_PER_TILE, paths, type SceneryConfig, type SceneryLock } from "./config.ts";

export const SERVICE = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer";
const JPEG_QUALITY = 75, PARALLEL = 6;

export const imageFile = (tile: TileIndex): string => `images/${tileKey(tile).replaceAll("/", "-")}.jpg`;
const cachedImage = (tile: TileIndex): string => path.join(paths.cache, imageFile(tile));

const serviceSchema = z.object({ copyrightText: z.string().min(1) });
const exportSchema = z.object({
  extent: z.object({ xmin: z.number(), ymin: z.number(), xmax: z.number(), ymax: z.number() }),
});

/** Width and height from the header of a JPEG file. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  const u16 = (i: number): number => bytes[i]! * 256 + bytes[i + 1]!;
  if (u16(0) !== 0xffd8) throw new Error("not a JPEG file");
  // The service adds a few bytes of its own after the end of the picture.
  if (Buffer.from(bytes.subarray(-4096)).lastIndexOf("ffd9", undefined, "hex") < 0) throw new Error("a JPEG file without its end");
  for (let i = 2; i + 9 < bytes.length; i += 2 + u16(i + 2)) {
    const marker = u16(i);
    if (marker >> 8 !== 0xff) break;
    if (marker >= 0xffc0 && marker <= 0xffc3) return { height: u16(i + 5), width: u16(i + 7) };
  }
  throw new Error("a JPEG file without a size");
}

/** The service is busy at times: it is better to ask again than to wait for long. */
const PATIENCE = { attempts: 12, timeoutMs: 60_000 };
const json = async (url: string): Promise<unknown> => JSON.parse((await download(url, PATIENCE)).toString("utf8"));

function exportAddress(tile: TileIndex, pixels: number, ground: Pick<Ground, "position">, format: "json" | "image"): string {
  const b = tileBounds(ground, tile, CELLS_PER_TILE);
  return `${SERVICE}/exportImage?${new URLSearchParams({
    bbox: [b.west, b.south, b.east, b.north].map((n) => n.toFixed(9)).join(","), bboxSR: "4326", imageSR: "4326", size: `${pixels},${pixels}`,
    // Without this, the server enlarges the area to make its pixels square.
    adjustAspectRatio: "false",
    format: "jpg", compressionQuality: String(JPEG_QUALITY), f: format,
  })}`;
}

/** Asks the server which area it returns. It must be the area of the tile, or the ground would be shifted. */
async function checkArea(tile: TileIndex, pixels: number, ground: Pick<Ground, "position">): Promise<void> {
  const b = tileBounds(ground, tile, CELLS_PER_TILE), { extent } = exportSchema.parse(await json(exportAddress(tile, pixels, ground, "json")));
  const off = Math.max(...[extent.xmin - b.west, extent.ymin - b.south, extent.xmax - b.east, extent.ymax - b.north].map(Math.abs));
  if (off > 1e-7) throw new Error(`the server returned another area for tile ${tileKey(tile)}: off by ${off} degrees`);
}

async function photograph(tile: TileIndex, pixels: number, ground: Pick<Ground, "position">): Promise<Buffer> {
  const bytes = await download(exportAddress(tile, pixels, ground, "image"), PATIENCE), size = jpegSize(bytes);
  if (size.width !== pixels || size.height !== pixels) throw new Error(`tile ${tileKey(tile)} has ${size.width} x ${size.height} pixels`);
  return bytes;
}

/**
 * Downloads the photographs that are missing. The service shows its newest photographs under the same address, so a file that no longer
 * matches the lock cannot be obtained again: the copy in public/scenery is the lasting one.
 */
export async function fetchImagery(tiles: readonly TileIndex[], config: SceneryConfig, ground: Pick<Ground, "position">, locked: SceneryLock["imagery"], today: string): Promise<NonNullable<SceneryLock["imagery"]>> {
  mkdirSync(path.join(paths.cache, "images"), { recursive: true });
  const { copyrightText } = locked ? { copyrightText: locked.title } : serviceSchema.parse(await json(`${SERVICE}?f=json`));
  const files: Record<string, { sha256: string; bytes: number }> = {}, queue = [...tiles];
  let done = 0;
  if (!locked) await Promise.all(config.imagePixels.map((pixels, level) => checkArea(tiles.find((t) => t.level === level)!, pixels, ground)));
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let tile = queue.shift(); tile; tile = queue.shift()) {
      const key = tileKey(tile), where = cachedImage(tile), expected = locked?.files[key];
      let bytes: Buffer | null = existsSync(where) ? readFileSync(where) : null;
      const delivered = path.join(paths.output, imageFile(tile));
      if (expected && (!bytes || sha256(bytes) !== expected.sha256) && existsSync(delivered)) bytes = readFileSync(delivered);
      if (bytes && jpegSize(bytes).width !== config.imagePixels[tile.level]) bytes = null; // The size was changed in the configuration.
      if (!bytes || (expected && sha256(bytes) !== expected.sha256)) {
        bytes = await photograph(tile, config.imagePixels[tile.level]!, ground);
        if (expected && sha256(bytes) !== expected.sha256) throw new Error(`the USGS now has another photograph for tile ${key}. Run with --update to take the new ones.`);
      }
      writeFileSync(where, bytes);
      files[key] = { sha256: sha256(bytes), bytes: bytes.length };
      if (++done % 25 === 0 || done === tiles.length) console.log(`photographs: ${done} of ${tiles.length}`);
    }
  }));
  return { title: copyrightText, service: SERVICE, retrievedOn: locked?.retrievedOn ?? today, files: Object.fromEntries(tiles.map((t) => [tileKey(t), files[tileKey(t)]!])) };
}

/** Reads a photograph that was downloaded before, and checks it against the lock. */
export function lockedImage(tile: TileIndex, imagery: NonNullable<SceneryLock["imagery"]>): Uint8Array {
  const expected = imagery.files[tileKey(tile)], where = cachedImage(tile);
  if (!expected || !existsSync(where)) throw new Error(`the photograph of tile ${tileKey(tile)} is missing. Run \`npm run scenery:fetch\`.`);
  const bytes = readFileSync(where);
  if (sha256(bytes) !== expected.sha256) throw new Error(`${where} does not match data/scenery.lock.json`);
  return bytes;
}
