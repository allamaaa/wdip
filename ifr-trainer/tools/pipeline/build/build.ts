import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  airportFileSchema, manifestSchema, navaidsFileSchema, PRACTICE_NOTICE, SCHEMA_VERSION, waypointsFileSchema,
  type AirportFile, type Manifest, type NavaidsFile, type WaypointsFile,
} from "../../../src/navdata/schema.ts";
import { nauticalMiles } from "../../../src/units/quantity.ts";
import { chartUrl } from "../fetch/sources.ts";
import { loadRegion, paths, readJson, type Region } from "../config.ts";
import { readExtract, type Extract } from "../extract.ts";
import { cachedPath, readLock, readLocked, sha256, type Lock } from "../lock.ts";
import { cycleById } from "../airac.ts";
import { buildAirport } from "./airport.ts";
import { buildNdbs, buildVhfNavaids } from "./navaids.ts";
import { loadOverrides, type LoadedOverride } from "./overrides.ts";
import { buildApproaches, legKeys } from "./procedures.ts";
import { renderReport } from "./report.ts";
import { acceptedConflictsSchema, Resolver, type AcceptedConflict } from "./resolver.ts";
import { buildWaypoints } from "./waypoints.ts";

export interface BuildInputs {
  readonly region: Region;
  readonly lock: Lock;
  readonly extract: Extract;
  readonly overrides: readonly LoadedOverride[];
  readonly accepted: readonly AcceptedConflict[];
}

export interface BuildResult {
  readonly airports: AirportFile[];
  readonly navaids: NavaidsFile;
  readonly waypoints: WaypointsFile;
  readonly manifest: Manifest;
  readonly resolver: Resolver;
  /** Output path relative to the output directory, and the exact text of the file. */
  readonly files: ReadonlyMap<string, string>;
}

/** Fixed key order, indentation and precision (1e-9 deg is 0.1 mm), so the same inputs always give the same bytes. */
export function serialize(value: unknown): string {
  const rounded = (_: string, v: unknown): unknown => (typeof v === "number" ? Number(v.toFixed(9)) : v);
  return `${JSON.stringify(value, rounded, 1)}\n`;
}

function checked<T>(schema: z.ZodType<T>, value: unknown, name: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`${name} does not match the output schema:\n${z.prettifyError(result.error)}`);
  return result.data;
}

/** The whole build as a pure function of its inputs: no clock, network or file access. */
export function build({ region, lock, extract, overrides, accepted }: BuildInputs): BuildResult {
  if (extract.cycle !== lock.cycle) throw new Error(`data/extracts is cycle ${extract.cycle}, the source lock is ${lock.cycle}: run data:extract`);
  const header = { schemaVersion: SCHEMA_VERSION, notice: PRACTICE_NOTICE, cycle: lock.cycle } as const;
  const resolver = new Resolver(lock.cycle, accepted, overrides);

  const vhf = buildVhfNavaids(extract, resolver);
  const ndb = buildNdbs(extract, resolver);
  const transcribedLegs = overrides.flatMap((o) => o.chart.approaches).flatMap((a) => [...a.transitions.flatMap((t) => t.legs), ...a.final, ...a.missed]);
  const waypoints = buildWaypoints(extract, resolver, new Set(transcribedLegs.flatMap(legKeys)));
  const cores = region.airports.map((ident) => buildAirport(ident, extract, resolver));
  resolver.finish();

  const airports = cores.map((core): AirportFile => {
    const runwayEnds = core.runways.flatMap((r) => r.ends);
    const approaches = buildApproaches(core.ident, extract, overrides, { vhf, ndb, waypoints, runwayEnds, localizers: core.localizers });
    const charts = extract.charts.filter((c) => c.airport === core.ident).map((c) => {
      const url = chartUrl(cycleById(lock.cycle), c.pdfFile);
      const locked = lock.charts.find((l) => l.url === url);
      if (!locked) throw new Error(`${c.pdfFile} is not in data/sources.lock.json: run data:fetch`);
      return { name: c.name, code: c.code, amendment: c.amendment, amendmentDate: c.amendmentDate, pdfFile: c.pdfFile, url, sha256: locked.sha256 };
    });
    return checked(airportFileSchema, { ...header, ...core, approaches, charts }, core.ident);
  });
  const navaids = checked(navaidsFileSchema, { ...header, vhf, ndb }, "navaids");
  const waypointsFile = checked(waypointsFileSchema, { ...header, waypoints }, "waypoints");

  const files = new Map<string, string>([
    ...airports.map((a) => [`airports/${a.ident}.json`, serialize(a)] as const),
    ["navaids.json", serialize(navaids)],
    ["waypoints.json", serialize(waypointsFile)],
  ]);
  const manifest = checked(manifestSchema, {
    ...header,
    region: {
      id: region.id, airports: region.airports,
      navaidBufferNmi: nauticalMiles(region.navaidBufferNmi), waypointBufferNmi: nauticalMiles(region.waypointBufferNmi),
    },
    effectiveDate: lock.effectiveDate, expirationDate: lock.expirationDate,
    datasets: lock.datasets.map((d) => ({ ...d, cycle: lock.cycle, effectiveDate: lock.effectiveDate })),
    files: [...files].map(([name, text]) => ({ path: name, sha256: sha256(text), bytes: Buffer.byteLength(text) })),
  }, "manifest");
  files.set("manifest.json", serialize(manifest));
  return { airports, navaids, waypoints: waypointsFile, manifest, resolver, files };
}

export function loadBuildInputs(): BuildInputs {
  const extract = readExtract();
  return {
    region: loadRegion(), lock: readLock(), extract,
    overrides: loadOverrides(extract.charts, extract.cycle),
    accepted: readJson(paths.acceptedConflicts, acceptedConflictsSchema),
  };
}

export function runBuild(): void {
  const inputs = loadBuildInputs();
  const result = build(inputs);

  rmSync(paths.output, { recursive: true, force: true });
  for (const [name, text] of result.files) {
    const target = path.join(paths.output, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const report = renderReport(inputs, result);
  mkdirSync(paths.reports, { recursive: true });
  writeFileSync(path.join(paths.reports, "build-report.md"), report);
  console.log(report);

  // The PDFs are not committed. They are copied when this machine has downloaded them.
  const cached = inputs.lock.charts.filter((c) => existsSync(cachedPath(inputs.lock.cycle, c.url)));
  mkdirSync(path.join(paths.output, "plates"), { recursive: true });
  for (const c of cached) {
    readLocked(inputs.lock.cycle, c);
    const from = cachedPath(inputs.lock.cycle, c.url);
    copyFileSync(from, path.join(paths.output, "plates", path.basename(from)));
  }
  console.log(`wrote ${result.files.size} data files, and ${cached.length} of ${inputs.lock.charts.length} plate PDFs`);
  if (cached.length < inputs.lock.charts.length) console.log("run `npm run data:fetch` to download the missing plates");
  if (new Date().toISOString().slice(0, 10) >= inputs.lock.expirationDate) {
    console.warn(`cycle ${inputs.lock.cycle} expired on ${inputs.lock.expirationDate}: run \`npm run data:update\` for the current one`);
  }
}
