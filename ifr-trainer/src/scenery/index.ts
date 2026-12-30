/** Loads the scenery files, and refuses anything that is damaged or of another format version. */
import { sha256Hex, type ReadFile } from "../files.ts";
import { Ground } from "./ground.ts";
import { heightsSchema, SCENERY_VERSION, scenerySchema, type SceneryFile } from "./schema.ts";

export interface Scenery { readonly file: SceneryFile; readonly ground: Ground }

export async function loadScenery(read: ReadFile): Promise<Scenery> {
  const json = JSON.parse(new TextDecoder().decode(await read("scenery.json"))) as { schemaVersion?: unknown } | null;
  if (json?.schemaVersion !== SCENERY_VERSION) {
    throw new Error(`scenery.json has format version ${String(json?.schemaVersion)}, but this program reads ${SCENERY_VERSION}`);
  }
  const file = scenerySchema.parse(json), bytes = await read(file.grid.file);
  if (await sha256Hex(bytes) !== file.grid.sha256) throw new Error(`${file.grid.file} does not match scenery.json`);
  return { file, ground: Ground.decode(file.grid, heightsSchema.parse(JSON.parse(new TextDecoder().decode(bytes)))) };
}
