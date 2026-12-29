import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { DataParseError } from "../errors.ts";

export const metafileChartSchema = z.strictObject({
  airport: z.string(),
  code: z.enum(["IAP", "APD"]),
  name: z.string().min(1),
  pdfFile: z.string().regex(/^[A-Z0-9]+\.PDF$/),
  amendment: z.string().nullable(),
  amendmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export type MetafileChart = z.infer<typeof metafileChartSchema>;

export interface Metafile {
  readonly cycle: string;
  readonly effectiveDate: string;
  readonly charts: MetafileChart[];
}

const ALWAYS_ARRAYS = new Set(["state_code", "city_name", "airport_name", "record"]);

/** "06/12/2025" -> "2025-06-12". */
function isoFromUs(raw: string, what: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}|\d{2})$/.exec(raw);
  if (!m) throw new DataParseError(`d-TPP metafile: bad ${what} "${raw}"`);
  return `${m[3]!.padStart(4, "20")}-${m[1]}-${m[2]}`;
}

/** Reads the instrument approach charts and airport diagrams of the given airports. */
export function parseMetafile(xml: string, airports: readonly string[]): Metafile {
  const parser = new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: "@", parseTagValue: false, parseAttributeValue: false,
    isArray: (name) => ALWAYS_ARRAYS.has(name),
  });
  // The parsed tree is untyped. Every field used below is checked explicitly or by the schema.
  const root = (parser.parse(xml) as { digital_tpp?: any }).digital_tpp;
  if (!root) throw new DataParseError("d-TPP metafile: no digital_tpp element");
  const from = /^\d{4}Z\s+(\S+)$/.exec(root["@from_edate"] ?? "")?.[1];
  if (!from) throw new DataParseError("d-TPP metafile: no effective date");

  const charts: MetafileChart[] = [];
  const found = new Set<string>();
  for (const state of root.state_code) for (const city of state.city_name) for (const airport of city.airport_name) {
    const icao = airport["@icao_ident"] || airport["@apt_ident"];
    if (!airports.includes(icao)) continue;
    for (const r of airport.record ?? []) {
      if (r.chart_code !== "IAP" && r.chart_code !== "APD") continue;
      found.add(icao);
      charts.push(metafileChartSchema.parse({
        airport: icao, code: r.chart_code, name: r.chart_name, pdfFile: r.pdf_name,
        amendment: r.amdtnum || null, amendmentDate: r.amdtdate ? isoFromUs(r.amdtdate, "amendment date") : null,
      }));
    }
  }
  const missing = airports.filter((a) => !found.has(a));
  if (missing.length > 0) throw new DataParseError(`d-TPP metafile: no charts for ${missing.join(", ")}`);
  return { cycle: root["@cycle"], effectiveDate: isoFromUs(from, "effective date"), charts };
}
