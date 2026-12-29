import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { cycleById, type AiracCycle } from "./airac.ts";
import { paths, readJson } from "./config.ts";

const lockedFileSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  url: z.url(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
});
export type LockedFile = z.infer<typeof lockedFileSchema>;

/** Identifies the exact FAA files a build came from. Committed, so that a rebuild can prove it used the same ones. */
const lockSchema = z.strictObject({
  cycle: z.string().regex(/^\d{4}$/),
  effectiveDate: z.string(),
  expirationDate: z.string(),
  retrievedOn: z.string(),
  datasets: z.array(lockedFileSchema).length(3),
  charts: z.array(lockedFileSchema),
});
export type Lock = z.infer<typeof lockSchema>;

export const sha256 = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");

export const lockExists = (): boolean => existsSync(paths.lock);

export function readLock(): Lock & { readonly airac: AiracCycle } {
  if (!lockExists()) throw new Error("data/sources.lock.json is missing. Run `npm run data:fetch` first.");
  const lock = readJson(paths.lock, lockSchema);
  const airac = cycleById(lock.cycle);
  if (airac.effectiveDate !== lock.effectiveDate || airac.expirationDate !== lock.expirationDate) {
    throw new Error(`data/sources.lock.json: dates do not match cycle ${lock.cycle}`);
  }
  return { ...lock, airac };
}

export const writeLock = (lock: Lock): void => writeFileSync(paths.lock, `${JSON.stringify(lockSchema.parse(lock), null, 2)}\n`);

/** Where a locked file is cached: the last path segment of its URL. */
export const cachedPath = (cycle: string, url: string): string =>
  path.join(paths.cache(cycle), path.posix.basename(new URL(url).pathname));

/** Reads a cached download and proves that it is the locked one. */
export function readLocked(cycle: string, file: LockedFile): Buffer {
  const where = cachedPath(cycle, file.url);
  if (!existsSync(where)) throw new Error(`${where} is not cached. Run \`npm run data:fetch\`.`);
  const data = readFileSync(where);
  if (sha256(data) !== file.sha256) throw new Error(`${where} does not match its hash in data/sources.lock.json`);
  return data;
}
