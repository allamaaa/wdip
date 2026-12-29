import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Every location the pipeline reads or writes, relative to the project root. */
export const paths = {
  region: path.join(ROOT, "config/region.json"),
  acceptedConflicts: path.join(ROOT, "config/accepted-conflicts.json"),
  plateChecks: path.join(ROOT, "config/plate-checks.json"),
  overrides: path.join(ROOT, "data/overrides"),
  lock: path.join(ROOT, "data/sources.lock.json"),
  extracts: path.join(ROOT, "data/extracts"),
  reports: path.join(ROOT, "data/reports"),
  output: path.join(ROOT, "public/navdata/v1"),
  cache: (cycle: string) => path.join(ROOT, ".cache/faa", cycle),
};

const regionSchema = z.strictObject({
  id: z.string().min(1),
  airports: z.array(z.string().regex(/^[A-Z0-9]{3,4}$/)).min(1),
  /** Navaids within this distance of the line joining the airports are included. */
  navaidBufferNmi: z.number().positive(),
  waypointBufferNmi: z.number().positive(),
});
export type Region = z.infer<typeof regionSchema>;

export function readJson<T>(file: string, schema: z.ZodType<T>): T {
  const result = schema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!result.success) throw new Error(`${path.relative(ROOT, file)} is invalid:\n${z.prettifyError(result.error)}`);
  return result.data;
}

export const loadRegion = (): Region => readJson(paths.region, regionSchema);
