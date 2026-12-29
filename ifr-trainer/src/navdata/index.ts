/** Loads the navigation data files in the browser, and refuses anything that is damaged or of another format version. */
import type { z } from "zod";
import {
  airportFileSchema, manifestSchema, navaidsFileSchema, SCHEMA_VERSION, waypointsFileSchema,
  type AirportFile, type Manifest, type NavaidsFile, type WaypointsFile,
} from "./schema.ts";

export * from "./schema.ts";
export { reciprocalRunway } from "./runway.ts";

export interface NavData {
  readonly manifest: Manifest;
  readonly airports: ReadonlyMap<string, AirportFile>;
  readonly navaids: NavaidsFile;
  readonly waypoints: WaypointsFile;
}

const hex = (buffer: ArrayBuffer): string => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** @param read returns the bytes of a file by its path relative to the data directory. */
export async function loadNavData(read: (path: string) => Promise<ArrayBuffer>): Promise<NavData> {
  const decode = <T>(bytes: ArrayBuffer, path: string, schema: z.ZodType<T>): T => {
    const json = JSON.parse(new TextDecoder().decode(bytes)) as { schemaVersion?: unknown } | null;
    if (json?.schemaVersion !== SCHEMA_VERSION) {
      throw new Error(`${path} has format version ${String(json?.schemaVersion)}, but this program reads ${SCHEMA_VERSION}`);
    }
    return schema.parse(json);
  };
  const manifest = decode(await read("manifest.json"), "manifest.json", manifestSchema);
  const listed = async <T extends { cycle: string }>(path: string, schema: z.ZodType<T>): Promise<T> => {
    const entry = manifest.files.find((f) => f.path === path);
    if (!entry) throw new Error(`${path} is not listed in the manifest`);
    const bytes = await read(path);
    if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== entry.sha256) throw new Error(`${path} does not match the manifest`);
    return decode(bytes, path, schema);
  };
  const airports = await Promise.all(manifest.region.airports.map(async (a) => [a, await listed(`airports/${a}.json`, airportFileSchema)] as const));
  return {
    manifest, airports: new Map(airports),
    navaids: await listed("navaids.json", navaidsFileSchema),
    waypoints: await listed("waypoints.json", waypointsFileSchema),
  };
}

/** Reads from a web server, e.g. `fetchFrom("/navdata/v1/")`. */
export const fetchFrom = (base: string) => async (path: string): Promise<ArrayBuffer> => {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`${base}${path}: HTTP ${response.status}`);
  return response.arrayBuffer();
};
