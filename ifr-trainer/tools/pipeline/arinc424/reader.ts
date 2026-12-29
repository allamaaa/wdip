import { DataParseError } from "../errors.ts";
import { Arinc424Record } from "./record.ts";

export interface CifpHeader {
  readonly cycle: string;
  readonly effectiveDate: string;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Reads "VOLUME 2613  EFFECTIVE 24 DEC 2026" from the header lines. */
export function parseHeader(headerLines: readonly string[]): CifpHeader {
  const m = headerLines.map((l) => /VOLUME (\d{4})\s+EFFECTIVE (\d{1,2}) ([A-Z]{3}) (\d{4})/.exec(l)).find((x) => x !== null);
  const month = m ? MONTHS.indexOf(m[3]!) + 1 : 0;
  if (!m || month === 0) throw new DataParseError("FAACIFP18: no volume and effective date in the header");
  return { cycle: m[1]!, effectiveDate: `${m[4]}-${String(month).padStart(2, "0")}-${m[2]!.padStart(2, "0")}` };
}

/** Splits the complete FAA file into header lines and records. Record numbers are line numbers in that file. */
export function readCifp(text: string): { header: string[]; records: Arinc424Record[] } {
  const header: string[] = [];
  const records: Arinc424Record[] = [];
  let lineNumber = 0;
  for (const line of text.split(/\r?\n/)) {
    lineNumber++;
    if (line === "") continue;
    if (line.startsWith("HDR")) header.push(line);
    else records.push(new Arinc424Record(line, lineNumber));
  }
  return { header, records };
}
