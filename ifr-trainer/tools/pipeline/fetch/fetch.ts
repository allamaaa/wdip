import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { AiracCycle } from "../airac.ts";
import { paths, type Region } from "../config.ts";
import { parseMetafile } from "../dtpp/metafile.ts";
import { assertCifpCycle, assertNasrCycle } from "../extract.ts";
import { cachedPath, lockExists, readLock, sha256, writeLock, type LockedFile } from "../lock.ts";
import { chartUrl, datasetSources } from "./sources.ts";

const ATTEMPTS = 4;
const TIMEOUT_MS = 10 * 60_000;

export async function download(url: string, { attempts = ATTEMPTS, timeoutMs = TIMEOUT_MS } = {}): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 404) throw new Error(`${url} does not exist (HTTP 404). Is it published yet?`);
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      const expected = response.headers.get("content-length");
      if (expected !== null && !response.headers.get("content-encoding") && Number(expected) !== data.length) {
        throw new Error(`${url}: got ${data.length} of ${expected} bytes`);
      }
      return data;
    } catch (e) {
      if (attempt === attempts || (e as Error).message.includes("404")) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

/**
 * Downloads one cycle and records it in the lock file. Files that are cached and match the lock are not downloaded
 * again. If the FAA has reissued a file within a cycle, its hash changes and `acceptReissue` is required.
 */
export async function fetchCycle(cycle: AiracCycle, region: Region, today: string, acceptReissue: boolean): Promise<void> {
  mkdirSync(paths.cache(cycle.id), { recursive: true });
  const previous = lockExists() ? readLock() : null;
  const locked = new Map(
    previous?.cycle === cycle.id ? [...previous.datasets, ...previous.charts].map((f) => [f.url, f]) : [],
  );
  let changed = previous?.cycle !== cycle.id;

  const obtain = async (id: string, title: string, url: string): Promise<{ file: LockedFile; data: Buffer }> => {
    const where = cachedPath(cycle.id, url);
    const known = locked.get(url);
    let data: Buffer | null = existsSync(where) ? readFileSync(where) : null;
    if (data === null || (known && sha256(data) !== known.sha256)) {
      console.log(`downloading ${url}`);
      data = await download(url);
      if (known && sha256(data) !== known.sha256 && !acceptReissue) {
        throw new Error(
          `${url} no longer matches data/sources.lock.json. The FAA may have reissued it.\n` +
            "Review the change, then run `npm run data:fetch -- --accept-reissue`.",
        );
      }
      writeFileSync(`${where}.part`, data);
      renameSync(`${where}.part`, where);
    }
    const file = { id, title, url, sha256: sha256(data), bytes: data.length };
    if (known?.sha256 !== file.sha256) changed = true;
    return { file, data };
  };

  const datasets: LockedFile[] = [];
  const charts: LockedFile[] = [];
  for (const source of datasetSources(cycle)) {
    const { file, data } = await obtain(source.id, source.title, source.url);
    datasets.push(file);
    if (source.id === "cifp") assertCifpCycle(data, cycle);
    if (source.id === "nasr") assertNasrCycle(data, cycle);
    if (source.id === "dtpp") {
      const metafile = parseMetafile(data.toString("utf8"), region.airports);
      if (metafile.cycle !== cycle.id || metafile.effectiveDate !== cycle.effectiveDate) {
        throw new Error(`d-TPP metafile is for cycle ${metafile.cycle}, effective ${metafile.effectiveDate}`);
      }
      for (const chart of metafile.charts) {
        const pdf = await obtain(chart.pdfFile, `${chart.airport} ${chart.name}`, chartUrl(cycle, chart.pdfFile));
        if (pdf.data.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error(`${pdf.file.url} is not a PDF`);
        charts.push(pdf.file);
      }
    }
  }
  if (changed) {
    writeLock({
      cycle: cycle.id, effectiveDate: cycle.effectiveDate, expirationDate: cycle.expirationDate,
      retrievedOn: today, datasets, charts,
    });
  }
  console.log(`cycle ${cycle.id}: ${datasets.length} datasets and ${charts.length} charts ${changed ? "locked" : "match the lock"}`);
}
