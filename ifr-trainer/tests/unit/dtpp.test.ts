import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseMetafile } from "../../tools/pipeline/dtpp/metafile.ts";
import { parseNotInCifp } from "../../tools/pipeline/dtpp/notInCifp.ts";
import { isPrinted } from "../../tools/pipeline/dtpp/plateText.ts";
import { cycleById } from "../../tools/pipeline/airac.ts";
import { unzipOnly } from "../../tools/pipeline/extract.ts";
import { chartUrl, datasetSources } from "../../tools/pipeline/fetch/sources.ts";

const record = (code: string, name: string, pdf: string, amendment = "", date = ""): string =>
  `<record><chart_code>${code}</chart_code><chart_name>${name}</chart_name><pdf_name>${pdf}</pdf_name><amdtnum>${amendment}</amdtnum><amdtdate>${date}</amdtdate></record>`;
const metafile = (records: string): string =>
  `<digital_tpp cycle="2401" from_edate="0901Z  01/25/24" to_edate="0901Z  02/22/24"><state_code ID="XX"><city_name ID="TOWN">` +
  `<airport_name ID="TEST" icao_ident="KTST" apt_ident="TST">${records}</airport_name></city_name></state_code></digital_tpp>`;

describe("d-TPP metafile", () => {
  it("keeps approach charts and airport diagrams, with amendment dates in ISO form", () => {
    const m = parseMetafile(metafile(record("IAP", "VOR RWY 01", "00001V1.PDF", "3A", "01/25/2024") + record("MIN", "TAKEOFF MINIMUMS", "X.PDF") + record("APD", "AIRPORT DIAGRAM", "00001AD.PDF")), ["KTST"]);
    expect(m).toEqual({
      cycle: "2401", effectiveDate: "2024-01-25",
      charts: [
        { airport: "KTST", code: "IAP", name: "VOR RWY 01", pdfFile: "00001V1.PDF", amendment: "3A", amendmentDate: "2024-01-25" },
        { airport: "KTST", code: "APD", name: "AIRPORT DIAGRAM", pdfFile: "00001AD.PDF", amendment: null, amendmentDate: null },
      ],
    });
  });
  it("fails for an airport without charts, or another document", () => {
    expect(() => parseMetafile(metafile(""), ["KTST", "KNON"])).toThrow(/KNON/);
    expect(() => parseMetafile("<html/>", ["KTST"])).toThrow(/digital_tpp/);
  });
});

describe("Not_In_CIFP.xlsx", () => {
  const xlsx = (cells: string): Uint8Array => zipSync({
    "xl/sharedStrings.xml": strToU8("<sst><si><t>ARINC_ID</t></si><si><t>TERM_ID</t></si><si><t>KTST</t></si><si><r><t>I0</t></r><r><t>1</t></r></si></sst>"),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData><row>${cells}</row><row><c t="s"><v>2</v></c><c t="s"><v>3</v></c></row></sheetData></worksheet>`),
  });
  it("reads shared strings, including formatted ones", () => {
    expect(parseNotInCifp(xlsx('<c t="s"><v>0</v></c><c t="s"><v>1</v></c>'))).toEqual([{ airport: "KTST", ident: "I01" }]);
  });
  it("fails when the columns change", () => {
    expect(() => parseNotInCifp(xlsx('<c t="s"><v>1</v></c><c t="s"><v>0</v></c>'))).toThrow(/unexpected columns/);
  });
});

describe("files inside an FAA archive", () => {
  const zip = zipSync({ "Not In LIST.txt": strToU8("a"), "one.txt": strToU8("b"), "two.txt": strToU8("c") });
  it("are found by exact name or by pattern, and never by guess", () => {
    expect(unzipOnly(zip, "one.txt")).toEqual(strToU8("b"));
    expect(unzipOnly(zip, /^not[ _]in[ _]list\.txt$/i)).toEqual(strToU8("a"));
    expect(() => unzipOnly(zip, "three.txt")).toThrow(/found 0/);
    expect(() => unzipOnly(zip, /^(one|two)\.txt$/)).toThrow(/found 2/);
  });
});

describe("chart text", () => {
  it.each([["108.5", "a|108.5|b"], ["210°", "x|210|°|y"], ["2500", "|2|50|0|"], ["1 min", "1|m|i|n"], ["58.7", "(|58|.|7|)"], ["R-101", "R|-|101"]])("finds %j in %j", (text, plate) => {
    expect(isPrinted(plate, text)).toBe(true);
  });
  it.each([["108.5", "108.55"], ["8.5", "108.5"], ["10", "10.4"], ["84", "845"], ["45", "845"], ["108.5", "108x5"]])("does not find %j in %j", (text, plate) => {
    expect(isPrinted(plate, text)).toBe(false);
  });
});

describe("FAA download locations", () => {
  it("follow from the cycle date", () => {
    const cycle = cycleById("2401");
    expect(datasetSources(cycle).map((s) => s.url)).toEqual([
      "https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_240125.zip",
      "https://nfdc.faa.gov/webContent/28DaySub/extra/25_Jan_2024_CSV.zip",
      "https://aeronav.faa.gov/d-tpp/2401/xml_data/d-tpp_Metafile.xml",
    ]);
    expect(chartUrl(cycle, "00001AD.PDF")).toBe("https://aeronav.faa.gov/d-tpp/2401/00001AD.PDF");
  });
});
