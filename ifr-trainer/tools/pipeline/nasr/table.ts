import type { VariationEastDeg } from "../../../src/units/angles.ts";
import { variationEast } from "../../../src/units/angles.ts";
import type { LatLon } from "../../../src/geo/geodesy.ts";
import { latLon } from "../../../src/geo/geodesy.ts";
import type { SourcedField } from "../arinc424/record.ts";
import { DataParseError } from "../errors.ts";
import { parseCsv } from "./csv.ts";

/** One row of a NASR CSV file, read by column name. Asking for a column the file does not have is an error. */
export class NasrRow {
  readonly file: string;
  readonly cells: readonly string[];
  private readonly columns: ReadonlyMap<string, number>;
  private readonly keyColumns: readonly string[];

  constructor(file: string, columns: ReadonlyMap<string, number>, cells: readonly string[], keyColumns: readonly string[]) {
    this.file = file;
    this.columns = columns;
    this.cells = cells;
    this.keyColumns = keyColumns;
  }

  text(column: string): string {
    const index = this.columns.get(column);
    if (index === undefined) throw new DataParseError(`${this.file} has no column ${column}: the NASR format has changed`);
    return this.cells[index]!.trim();
  }

  textOrNull(column: string): string | null {
    return this.text(column) || null;
  }

  get recordId(): string {
    return this.keyColumns.map((c) => `${c}=${this.text(c)}`).join(",");
  }

  /** Decodes one or more columns into one value, or returns null when all of them are blank. */
  optional<T>(columns: readonly string[], decode: (...raw: string[]) => T): SourcedField<T> | null {
    const raw = columns.map((c) => this.text(c));
    if (raw.every((r) => r === "")) return null;
    const missing = columns.filter((_, i) => raw[i] === "");
    if (missing.length > 0) throw new DataParseError(`${this.file} [${this.recordId}]: ${missing.join(", ")} is blank`);
    try {
      return {
        value: decode(...raw),
        raw: raw.join(" "),
        locator: { dataset: "nasr", file: this.file, record: this.recordId, field: columns.join(" ") },
      };
    } catch (e) {
      throw new DataParseError(`${this.file} [${this.recordId}] ${columns.join(" ")}: ${(e as Error).message}`);
    }
  }

  number<T extends number>(column: string, brand: (v: number) => T): SourcedField<T> | null {
    return this.optional([column], (raw) => brand(decimal(raw)));
  }

  /** Reads `<prefix>LAT_DEG` ... `<prefix>LONG_HEMIS`. Uses degrees-minutes-seconds: the decimal columns are truncated. */
  position(prefix = ""): SourcedField<LatLon> | null {
    const parts = ["LAT", "LONG"].flatMap((axis) => ["DEG", "MIN", "SEC", "HEMIS"].map((p) => `${prefix}${axis}_${p}`));
    return this.optional(parts, (a, b, c, d, e, f, g, h) => latLon(dms(a!, b!, c!, d!, "N", "S"), dms(e!, f!, g!, h!, "E", "W")));
  }

  variation(valueColumn: string, hemisphereColumn: string): SourcedField<VariationEastDeg> | null {
    return this.optional([valueColumn, hemisphereColumn], (value, hemisphere) => {
      if (hemisphere !== "E" && hemisphere !== "W") throw new DataParseError(`bad hemisphere "${hemisphere}"`);
      return variationEast(hemisphere === "W" ? -decimal(value) : decimal(value));
    });
  }
}

export function decimal(raw: string): number {
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(raw)) throw new DataParseError(`not a number: "${raw}"`);
  return Number(raw);
}

function dms(deg: string, min: string, sec: string, hemisphere: string, positive: string, negative: string): number {
  if (hemisphere !== positive && hemisphere !== negative) throw new DataParseError(`bad hemisphere "${hemisphere}"`);
  const [d, m, s] = [decimal(deg), decimal(min), decimal(sec)];
  if (d < 0 || m < 0 || m >= 60 || s < 0 || s >= 60) throw new DataParseError(`degrees-minutes-seconds out of range`);
  const value = d + m / 60 + s / 3600;
  return hemisphere === negative ? -value : value;
}

/** Columns that identify a record, per the NASR data layout documents. */
export const NASR_KEYS = {
  "APT_BASE.csv": ["ARPT_ID"],
  "APT_RWY.csv": ["ARPT_ID", "RWY_ID"],
  "APT_RWY_END.csv": ["ARPT_ID", "RWY_ID", "RWY_END_ID"],
  "ILS_BASE.csv": ["ARPT_ID", "RWY_END_ID", "ILS_LOC_ID"],
  "ILS_GS.csv": ["ARPT_ID", "RWY_END_ID", "ILS_LOC_ID"],
  "ILS_DME.csv": ["ARPT_ID", "RWY_END_ID", "ILS_LOC_ID"],
  "ILS_MKR.csv": ["ARPT_ID", "RWY_END_ID", "ILS_LOC_ID", "ILS_COMP_TYPE_CODE"],
  "ILS_RMK.csv": ["ARPT_ID", "RWY_END_ID", "ILS_LOC_ID", "TAB_NAME", "ILS_COMP_TYPE_CODE", "REF_COL_NAME", "REF_COL_SEQ_NO"],
  "FRQ.csv": ["SERVICED_FACILITY", "SERVICED_SITE_TYPE", "FREQ", "FREQ_USE", "SECTORIZATION"],
  "NAV_BASE.csv": ["NAV_ID", "NAV_TYPE", "CITY", "COUNTRY_CODE"],
  "NAV_RMK.csv": ["NAV_ID", "NAV_TYPE", "CITY", "COUNTRY_CODE", "TAB_NAME", "REF_COL_NAME", "REF_COL_SEQ_NO"],
  "FIX_BASE.csv": ["FIX_ID", "ICAO_REGION_CODE", "COUNTRY_CODE"],
  "FIX_NAV.csv": ["FIX_ID", "ICAO_REGION_CODE", "NAV_ID", "NAV_TYPE"],
  "HPF_BASE.csv": ["HP_NAME", "HP_NO"],
} as const satisfies Record<string, readonly string[]>;
export type NasrFile = keyof typeof NASR_KEYS;

export function readNasrTable(file: NasrFile, text: string): { header: string[]; rows: NasrRow[] } {
  const [header, ...body] = parseCsv(text, file);
  if (!header) throw new DataParseError(`${file} is empty`);
  const columns = new Map(header.map((name, i) => [name, i]));
  if (columns.size !== header.length) throw new DataParseError(`${file} has duplicate columns`);
  const rows = body.map((cells, i) => {
    if (cells.length !== header.length) {
      throw new DataParseError(`${file}, row ${i + 2}: ${cells.length} fields, header has ${header.length}`);
    }
    return new NasrRow(file, columns, cells, NASR_KEYS[file]);
  });
  return { header, rows };
}
