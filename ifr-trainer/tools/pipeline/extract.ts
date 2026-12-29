import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { z } from "zod";
import type { LatLon } from "../../src/geo/geodesy.ts";
import { latLon } from "../../src/geo/geodesy.ts";
import type { AiracCycle } from "./airac.ts";
import { latitude, longitude } from "./arinc424/fields.ts";
import { isPrimary, legRecord } from "./arinc424/records.ts";
import { parseHeader, readCifp } from "./arinc424/reader.ts";
import { Arinc424Record } from "./arinc424/record.ts";
import { paths, readJson, type Region } from "./config.ts";
import { metafileChartSchema, parseMetafile, type MetafileChart } from "./dtpp/metafile.ts";
import { extractPlateText } from "./dtpp/plateText.ts";
import { parseNotInCifp } from "./dtpp/notInCifp.ts";
import { DataParseError } from "./errors.ts";
import { distanceToPathNmi } from "./geometry.ts";
import { readLock, readLocked } from "./lock.ts";
import { formatCsv } from "./nasr/csv.ts";
import { NASR_KEYS, readNasrTable, type NasrFile, type NasrRow } from "./nasr/table.ts";

/**
 * Selects the raw FAA records for one region and writes them, unmodified, to data/extracts/. Those files are committed:
 * the FAA withdraws old cycles, and with the extracts a build stays reproducible and can be audited offline.
 */

/** Reads the one file of an archive whose name matches. */
export function unzipOnly(zip: Uint8Array, name: string | RegExp): Uint8Array {
  const files = Object.values(unzipSync(zip, { filter: (f) => (typeof name === "string" ? f.name === name : name.test(f.name)) }));
  if (files.length !== 1) throw new DataParseError(`expected one file named ${String(name)} in the archive, found ${files.length}`);
  return files[0]!;
}

/** The FAA prepares this one by hand: it was "Not In CIFP.xlsx" in cycle 2612 and "Not_In_CIFP.xlsx" in 2613. */
const NOT_IN_CIFP = /^Not[ _]In[ _]CIFP\.xlsx$/i;

export function assertCifpCycle(zip: Uint8Array, cycle: AiracCycle): void {
  const header = parseHeader(strFromU8(unzipOnly(zip, "FAACIFP18").subarray(0, 2000)).split(/\r?\n/));
  if (header.cycle !== cycle.id || header.effectiveDate !== cycle.effectiveDate) {
    throw new Error(`CIFP is volume ${header.cycle}, effective ${header.effectiveDate}; expected cycle ${cycle.id}, ${cycle.effectiveDate}`);
  }
}

const nasrDate = (cycle: AiracCycle): string => cycle.effectiveDate.replaceAll("-", "/");

function readNasr(zip: Uint8Array, file: NasrFile, cycle: AiracCycle): { header: string[]; rows: NasrRow[] } {
  const table = readNasrTable(file, strFromU8(unzipOnly(zip, file)));
  const wrong = table.rows.find((r) => r.text("EFF_DATE") !== nasrDate(cycle));
  if (wrong) throw new Error(`${file} has effective date ${wrong.text("EFF_DATE")}; expected ${nasrDate(cycle)}`);
  return table;
}

export const assertNasrCycle = (zip: Uint8Array, cycle: AiracCycle): void => void readNasr(zip, "APT_BASE.csv", cycle);

const AIRPORT_SUBSECTIONS = new Set(["PA", "PC", "PF", "PG", "PI", "PN"]);

/** Latitude and longitude at columns 33-51 or, for DME-only facilities, at 56-74. */
function recordPosition(r: Arinc424Record): LatLon {
  const at = r.text(33, 41) !== "" ? 33 : 56;
  return latLon(latitude(r.text(at, at + 8)), longitude(r.text(at + 9, at + 18)));
}

export function selectCifp(records: readonly Arinc424Record[], region: Region): Arinc424Record[] {
  const airportOf = (r: Arinc424Record): string => r.text(7, 10);
  const route = region.airports.map((a) => {
    const reference = records.find((r) => r.section === "PA" && airportOf(r) === a);
    if (!reference) throw new DataParseError(`FAACIFP18: no airport record for ${a}`);
    return recordPosition(reference);
  });
  const within = (r: Arinc424Record, nmi: number): boolean => distanceToPathNmi(recordPosition(r), route) <= nmi;
  const ofAirport = (r: Arinc424Record): boolean => region.airports.includes(airportOf(r)) && AIRPORT_SUBSECTIONS.has(r.section);

  // Whatever an approach refers to is needed, however far away it is.
  const legs = records.filter((r) => r.section === "PF" && ofAirport(r) && isPrimary(r)).map(legRecord);
  const referenced = new Set(legs.flatMap((l) => [l.fix, l.navaid]).filter((f) => f !== null).map((f) => `${f.section}/${f.region}/${f.ident}`));
  const enroute = (r: Arinc424Record): boolean => referenced.has(`${r.section}/${r.text(20, 21)}/${r.text(14, 18)}`);
  return records.filter((r) => {
    if (r.section.startsWith("P")) return ofAirport(r);
    if (enroute(r)) return true;
    if (r.section === "D ") return region.airports.includes(airportOf(r)) || (airportOf(r) === "" && within(r, region.navaidBufferNmi));
    if (r.section === "DB") return within(r, region.navaidBufferNmi);
    return r.section === "EA" && within(r, region.waypointBufferNmi);
  });
}

function selectNasr(zip: Uint8Array, cycle: AiracCycle, region: Region): Map<NasrFile, { header: string[]; rows: NasrRow[] }> {
  const table = (file: NasrFile): { header: string[]; rows: NasrRow[] } => readNasr(zip, file, cycle);
  const airports = table("APT_BASE.csv");
  const base = airports.rows.filter((r) => region.airports.includes(r.text("ICAO_ID") || r.text("ARPT_ID")));
  if (base.length !== region.airports.length) throw new DataParseError("APT_BASE.csv: not every airport of the region was found");
  const faaIds = new Set(base.map((r) => r.text("ARPT_ID")));
  const route = region.airports.map((a) => base.find((r) => (r.text("ICAO_ID") || r.text("ARPT_ID")) === a)!.position()!.value);
  const within = (r: NasrRow, nmi: number): boolean => {
    const p = r.position();
    return p !== null && distanceToPathNmi(p.value, route) <= nmi;
  };

  const result = new Map<NasrFile, { header: string[]; rows: NasrRow[] }>();
  const keep = (file: NasrFile, test: (r: NasrRow) => boolean): void => {
    const t = table(file);
    const rows = t.rows.filter(test).sort((a, b) => (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0));
    result.set(file, { header: t.header, rows });
  };
  const atAirport = (r: NasrRow): boolean => faaIds.has(r.text("ARPT_ID"));
  for (const f of ["APT_BASE.csv", "APT_RWY.csv", "APT_RWY_END.csv", "ILS_BASE.csv", "ILS_GS.csv", "ILS_DME.csv", "ILS_MKR.csv", "ILS_RMK.csv"] as const) {
    keep(f, atAirport);
  }
  keep("FRQ.csv", (r) => r.text("SERVICED_SITE_TYPE") === "AIRPORT" && faaIds.has(r.text("SERVICED_FACILITY")));
  keep("NAV_BASE.csv", (r) => within(r, region.navaidBufferNmi));
  keep("FIX_BASE.csv", (r) => within(r, region.waypointBufferNmi));
  const navKey = (r: NasrRow): string => `${r.text("NAV_ID")}/${r.text("NAV_TYPE")}/${r.text("CITY")}`;
  const navaids = new Set(result.get("NAV_BASE.csv")!.rows.map(navKey));
  keep("NAV_RMK.csv", (r) => navaids.has(navKey(r)));
  const fixKey = (r: NasrRow): string => `${r.text("FIX_ID")}/${r.text("ICAO_REGION_CODE")}`;
  const fixes = new Set(result.get("FIX_BASE.csv")!.rows.map(fixKey));
  keep("FIX_NAV.csv", (r) => fixes.has(fixKey(r)));
  const states = new Set(base.map((r) => r.text("STATE_CODE")));
  const navIds = new Set(result.get("NAV_BASE.csv")!.rows.map((r) => r.text("NAV_ID")));
  keep("HPF_BASE.csv", (r) => fixes.has(fixKey(r)) || (r.text("FIX_ID") === "" && states.has(r.text("STATE_CODE")) && navIds.has(r.text("NAV_ID"))));
  return result;
}

const extractInfoSchema = z.strictObject({
  cycle: z.string(),
  effectiveDate: z.string(),
  region: z.string(),
  charts: z.array(metafileChartSchema),
  /** From the FAA's Not_In_CIFP.xlsx, for the region's airports. */
  notInCifp: z.array(z.strictObject({ airport: z.string(), ident: z.string() })),
});

export interface Extract {
  readonly cycle: string;
  readonly cifp: Arinc424Record[];
  readonly nasr: ReadonlyMap<NasrFile, NasrRow[]>;
  readonly charts: MetafileChart[];
  readonly notInCifp: { airport: string; ident: string }[];
  /** Text layer of each chart, by PDF file name. */
  readonly plates: ReadonlyMap<string, string>;
}

const cifpExtract = path.join(paths.extracts, "cifp.txt");
const platesExtract = path.join(paths.extracts, "plates");
const plateFile = (url: string): string => path.posix.basename(new URL(url).pathname);
const infoExtract = path.join(paths.extracts, "extract.json");

export async function writeExtract(region: Region): Promise<void> {
  const lock = readLock();
  const [cifpZip, nasrZip, metafileXml] = (["cifp", "nasr", "dtpp"] as const).map((id) =>
    readLocked(lock.cycle, lock.datasets.find((d) => d.id === id)!),
  ) as [Buffer, Buffer, Buffer];
  assertCifpCycle(cifpZip, lock.airac);

  const { header, records } = readCifp(strFromU8(unzipOnly(cifpZip, "FAACIFP18")));
  const selected = selectCifp(records, region);
  const nasr = selectNasr(nasrZip, lock.airac, region);
  const metafile = parseMetafile(metafileXml.toString("utf8"), region.airports);
  const notInCifp = parseNotInCifp(unzipOnly(cifpZip, NOT_IN_CIFP)).filter((p) => region.airports.includes(p.airport));

  const plates = await Promise.all(lock.charts.map(async (c) => [plateFile(c.url), await extractPlateText(readLocked(lock.cycle, c))] as const));

  rmSync(paths.extracts, { recursive: true, force: true });
  mkdirSync(platesExtract, { recursive: true });
  for (const [file, text] of plates) writeFileSync(path.join(platesExtract, `${file}.txt`), `${text}\n`);
  mkdirSync(path.join(paths.extracts, "nasr"), { recursive: true });
  // Each record keeps its line number in the complete FAACIFP18 file; everything after "|" is the untouched record.
  writeFileSync(cifpExtract, [...header.map((h) => `HDR|${h}`), ...selected.map((r) => `${r.lineNumber}|${r.line}`)].join("\n") + "\n");
  for (const [file, { header: columns, rows }] of nasr) {
    writeFileSync(path.join(paths.extracts, "nasr", file), formatCsv([columns, ...rows.map((r) => r.cells)]));
  }
  const info = { cycle: lock.cycle, effectiveDate: lock.effectiveDate, region: region.id, charts: metafile.charts, notInCifp };
  writeFileSync(infoExtract, `${JSON.stringify(extractInfoSchema.parse(info), null, 2)}\n`);
  const nasrRows = [...nasr.values()].reduce((n, t) => n + t.rows.length, 0);
  console.log(`extracted ${selected.length} CIFP records, ${nasrRows} NASR rows, ${metafile.charts.length} chart entries`);
}

export function readExtract(): Extract {
  const info = readJson(infoExtract, extractInfoSchema);
  const lines = readFileSync(cifpExtract, "utf8").split("\n").filter((l) => l !== "");
  const split = lines.map((l) => [l.slice(0, l.indexOf("|")), l.slice(l.indexOf("|") + 1)] as const);
  const header = parseHeader(split.filter(([n]) => n === "HDR").map(([, l]) => l));
  if (header.cycle !== info.cycle) throw new Error(`data/extracts/cifp.txt is cycle ${header.cycle}, extract.json is ${info.cycle}`);
  const cifp = split.filter(([n]) => n !== "HDR").map(([n, l]) => new Arinc424Record(l, Number(n)));
  const nasr = new Map(
    (Object.keys(NASR_KEYS) as NasrFile[]).map((file) => {
      const { rows } = readNasrTable(file, readFileSync(path.join(paths.extracts, "nasr", file), "utf8"));
      const wrong = rows.find((r) => r.text("EFF_DATE") !== info.effectiveDate.replaceAll("-", "/"));
      if (wrong) throw new Error(`data/extracts/nasr/${file} [${wrong.recordId}] is from another cycle`);
      return [file, rows] as const;
    }),
  );
  const plates = new Map(info.charts.map((c) => [c.pdfFile, readFileSync(path.join(platesExtract, `${c.pdfFile}.txt`), "utf8").trim()]));
  return { cycle: info.cycle, cifp, nasr, charts: info.charts, notInCifp: info.notInCifp, plates };
}
