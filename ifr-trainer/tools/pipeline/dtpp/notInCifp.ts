import { XMLParser } from "fast-xml-parser";
import { strFromU8, unzipSync } from "fflate";
import { DataParseError } from "../errors.ts";

/** A procedure that the FAA itself lists as published on a chart but not coded in the CIFP. */
export interface UncodedProcedure {
  readonly airport: string;
  readonly ident: string;
}

type Text = string | { "#text"?: string };
const asText = (t: Text | undefined): string => (typeof t === "object" ? t["#text"] : t) ?? "";

/** Reads Not_In_CIFP.xlsx, which ships inside the CIFP download. Columns: airport, procedure identifier. */
export function parseNotInCifp(xlsx: Uint8Array): UncodedProcedure[] {
  const parts = unzipSync(xlsx);
  const read = (name: string): any => {
    const part = parts[name];
    if (!part) throw new DataParseError(`Not_In_CIFP.xlsx: missing ${name}`);
    return new XMLParser({
      ignoreAttributes: false, attributeNamePrefix: "@", parseTagValue: false,
      isArray: (n) => ["si", "r", "row", "c"].includes(n),
    }).parse(strFromU8(part));
  };
  const strings: string[] = read("xl/sharedStrings.xml").sst.si.map((si: { t?: Text; r?: { t: Text }[] }) =>
    si.r ? si.r.map((run) => asText(run.t)).join("") : asText(si.t),
  );
  const rows: string[][] = read("xl/worksheets/sheet1.xml").worksheet.sheetData.row.map((row: { c?: { "@t"?: string; v?: Text }[] }) =>
    (row.c ?? []).filter((c) => c.v !== undefined).map((c) => {
      const v = asText(c.v);
      return (c["@t"] === "s" ? strings[Number(v)] ?? "" : v).trim();
    }),
  );
  const [header, ...body] = rows;
  if (header?.[0] !== "ARINC_ID" || header[1] !== "TERM_ID") throw new DataParseError("Not_In_CIFP.xlsx: unexpected columns");
  return body.filter((r) => r.length > 0).map((r) => {
    if (r.length !== 2) throw new DataParseError(`Not_In_CIFP.xlsx: unexpected row ${JSON.stringify(r)}`);
    return { airport: r[0]!, ident: r[1]! };
  });
}
