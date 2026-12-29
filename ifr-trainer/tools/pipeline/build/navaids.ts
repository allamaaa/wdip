import { geodesicInverse } from "../../../src/geo/geodesy.ts";
import type { Ndb, VhfNavaid } from "../../../src/navdata/schema.ts";
import { feetMsl, megahertzTextToKilohertz, kilohertz, type Kilohertz } from "../../../src/units/quantity.ts";
import { ndbRecord, vhfNavaidRecord } from "../arinc424/records.ts";
import type { Arinc424Record } from "../arinc424/record.ts";
import type { SourcedField } from "../arinc424/record.ts";
import { DataParseError } from "../errors.ts";
import type { Extract } from "../extract.ts";
import type { NasrRow } from "../nasr/table.ts";
import { compare, type Resolver } from "./resolver.ts";

/** Same ident within this distance is the same station. Idents repeat across the country; NASR has no ICAO region. */
const SAME_STATION_M = 1852;
const NO_AZIMUTH = "not applicable: a DME-only station has no azimuth reference";

export const byKey = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const VHF_TYPES = ["VOR", "VOR/DME", "VORTAC", "TACAN", "DME"] as const;
type VhfType = (typeof VHF_TYPES)[number];
const isVhfType = (t: string): t is VhfType => (VHF_TYPES as readonly string[]).includes(t);

export const nasrMhz = (row: NasrRow, column: string): SourcedField<Kilohertz> | null =>
  row.optional([column], (raw) => megahertzTextToKilohertz(raw));

function remarksFor(extract: Extract, row: NasrRow): string[] {
  return extract.nasr.get("NAV_RMK.csv")!
    .filter((r) => (["NAV_ID", "NAV_TYPE", "CITY"] as const).every((c) => r.text(c) === row.text(c)))
    .map((r) => r.text("REMARK"));
}

/** Pairs each NASR station with its CIFP record. Every CIFP record in the region must find its partner. */
function pair<T extends { record: Arinc424Record; ident: string }>(
  records: readonly T[], rows: readonly NasrRow[], positionOf: (r: T) => { latDeg: number; lonDeg: number },
): { row: NasrRow; cifp: T | null }[] {
  const unused = new Set(records);
  const pairs = rows.map((row) => {
    const at = row.position()!.value;
    const cifp = records.find((r) => {
      if (r.ident !== row.text("NAV_ID")) return false;
      const p = positionOf(r);
      return (p.latDeg === at.latDeg && p.lonDeg === at.lonDeg) || geodesicInverse(p, at).distance < SAME_STATION_M;
    });
    if (cifp) unused.delete(cifp);
    return { row, cifp: cifp ?? null };
  });
  if (unused.size > 0) {
    throw new DataParseError(`CIFP navaids without a NASR counterpart: ${[...unused].map((r) => `${r.ident} (${r.record.recordId})`).join(", ")}`);
  }
  return pairs;
}

export function buildVhfNavaids(extract: Extract, resolver: Resolver): VhfNavaid[] {
  const records = extract.cifp.filter((r) => r.section === "D ").map(vhfNavaidRecord).filter((r) => r.airport === "");
  const rows = extract.nasr.get("NAV_BASE.csv")!.filter((r) => isVhfType(r.text("NAV_TYPE")));
  return pair(records, rows, (r) => (r.vorPosition ?? r.dmePosition)!.value).map(({ row, cifp }): VhfNavaid => {
    const type = row.text("NAV_TYPE") as VhfType;
    const ident = row.text("NAV_ID");
    const key = `vhf:${cifp?.region ?? "US"}/${ident}`;
    const azimuth = type === "VOR" || type === "VOR/DME" || type === "VORTAC";
    const distance = type !== "VOR";
    // The CIFP codes a computed magnetic variation here for DME-only stations (CIFP readme, "Navaids").
    const aligned = type !== "DME";
    return {
      key, ident, type,
      name: row.text("NAME"),
      provides: { azimuth, distance },
      frequencyKhz: resolver.value(`${key}.frequencyKhz`, {
        sources: [cifp?.frequency, nasrMhz(row, "FREQ")], compare: compare.exact, missing: "no frequency is published",
      }),
      channel: row.textOrNull("CHAN"),
      serviceVolume: { vor: azimuth ? row.textOrNull("ALT_CODE") : null, dme: distance ? row.textOrNull("DME_SSV") : null },
      position: resolver.value(`${key}.position`, {
        sources: [cifp?.vorPosition ?? cifp?.dmePosition, row.position()], compare: compare.position, missing: "no position is published",
      }),
      dmePosition: resolver.value(`${key}.dmePosition`, {
        sources: distance ? [cifp?.dmePosition, row.position("TACAN_DME_")] : [], compare: compare.position,
        missing: distance ? "no DME position is published" : "not applicable: this station has no DME",
      }),
      stationDeclination: resolver.value(`${key}.stationDeclination`, {
        sources: aligned ? [cifp?.stationDeclination, row.variation("MAG_VARN", "MAG_VARN_HEMIS")] : [], compare: compare.variation,
        missing: aligned ? "no station declination is published" : NO_AZIMUTH,
      }),
      stationDeclinationEpochYear: resolver.value(`${key}.stationDeclinationEpochYear`, {
        sources: aligned ? [row.number("MAG_VARN_YEAR", (v) => v)] : [], missing: aligned ? "no epoch year is published" : NO_AZIMUTH,
      }),
      elevationFtMsl: resolver.value(`${key}.elevationFtMsl`, {
        sources: [cifp?.elevation, row.number("ELEV", feetMsl)], compare: compare.feet, missing: "no elevation is published",
      }),
      status: row.text("NAV_STATUS"),
      remarks: remarksFor(extract, row),
    };
  }).sort(byKey);
}

export function buildNdbs(extract: Extract, resolver: Resolver): Ndb[] {
  const records = extract.cifp.filter((r) => r.section === "DB" || r.section === "PN").map(ndbRecord);
  const rows = extract.nasr.get("NAV_BASE.csv")!.filter((r) => r.text("NAV_TYPE") === "NDB");
  const others = extract.nasr.get("NAV_BASE.csv")!.map((r) => r.text("NAV_TYPE")).filter((t) => t !== "NDB" && !isVhfType(t));
  if (others.length > 0) throw new DataParseError(`NAV_BASE.csv: unsupported navaid types in the region: ${others.join(", ")}`);
  return pair(records, rows, (r) => r.position!.value).map(({ row, cifp }): Ndb => {
    const ident = row.text("NAV_ID");
    const key = `ndb:${cifp?.region ?? "US"}/${ident}`;
    return {
      key, ident,
      name: row.text("NAME"),
      classCode: row.text("NDB_CLASS_CODE"),
      frequencyKhz: resolver.value(`${key}.frequencyKhz`, {
        sources: [cifp?.frequency, row.optional(["FREQ"], (raw) => kilohertz(Number(raw)))], compare: compare.exact,
        missing: "no frequency is published",
      }),
      position: resolver.value(`${key}.position`, {
        sources: [cifp?.position, row.position()], compare: compare.position, missing: "no position is published",
      }),
      status: row.text("NAV_STATUS"),
      remarks: remarksFor(extract, row),
    };
  }).sort(byKey);
}
