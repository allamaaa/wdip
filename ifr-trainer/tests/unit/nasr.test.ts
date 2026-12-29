import { describe, expect, it } from "vitest";
import { formatCsv, parseCsv } from "../../tools/pipeline/nasr/csv.ts";
import { readNasrTable } from "../../tools/pipeline/nasr/table.ts";

describe("CSV parser", () => {
  it("reads quotes, escaped quotes, commas, line breaks in fields, CRLF and trailing empty fields", () => {
    expect(parseCsv('a,b\r\n"x, ""y""","1\n2"\r\n,\n', "t")).toEqual([["a", "b"], ['x, "y"', "1\n2"], ["", ""]]);
  });
  it("accepts a last line without a line break", () => {
    expect(parseCsv("a,b\n1,2", "t")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it.each(['"open', '"a"b,c\n', 'a"b\n'])("rejects malformed input %j", (text) => {
    expect(() => parseCsv(text, "t")).toThrow(/^t, row 1/);
  });
  it("writes what it reads", () => {
    const rows = [["a", 'q"q', "x,y", ""], ["1", "2\n3", " ", "4"]];
    expect(parseCsv(formatCsv(rows), "t")).toEqual(rows);
  });
});

describe("NASR table", () => {
  const header = "ARPT_ID,LAT_DEG,LAT_MIN,LAT_SEC,LAT_HEMIS,LONG_DEG,LONG_MIN,LONG_SEC,LONG_HEMIS,VAR,HEMIS,ELEV";
  const row = (values: string) => readNasrTable("APT_BASE.csv", `${header}\n${values}\n`).rows[0]!;

  it("reads degrees-minutes-seconds with the hemisphere as sign, and keeps the raw text and column names", () => {
    const p = row("TST,10,30,36,N,20,15,18,W,5,W,12.5").position()!;
    expect(p.value.latDeg).toBeCloseTo(10.51, 12);
    expect(p.value.lonDeg).toBeCloseTo(-20.255, 12);
    expect(p.raw).toBe("10 30 36 N 20 15 18 W");
    expect(p.locator).toEqual({
      dataset: "nasr", file: "APT_BASE.csv", record: "ARPT_ID=TST",
      field: "LAT_DEG LAT_MIN LAT_SEC LAT_HEMIS LONG_DEG LONG_MIN LONG_SEC LONG_HEMIS",
    });
  });
  it("reads variation east positive", () => {
    expect(row("TST,,,,,,,,,5,W,").variation("VAR", "HEMIS")!.value).toBe(-5);
    expect(row("TST,,,,,,,,,5,E,").variation("VAR", "HEMIS")!.value).toBe(5);
  });
  it("tells a blank value from a half-filled or malformed one", () => {
    expect(row("TST,,,,,,,,,,,").position()).toBeNull();
    expect(() => row("TST,10,30,36,N,,,,,,,").position()).toThrow(/LONG_DEG/);
    expect(() => row("TST,10,60,0,N,20,0,0,W,,,").position()).toThrow(/out of range/);
    expect(() => row("TST,10,3,0,E,20,0,0,W,,,").position()).toThrow(/hemisphere/);
    expect(() => row("TST,,,,,,,,,5,,").variation("VAR", "HEMIS")).toThrow(/HEMIS is blank/);
    expect(() => row("TST,,,,,,,,,,,12ft").number("ELEV", (v) => v)).toThrow(/not a number/);
  });
  it("fails when the FAA changes the layout", () => {
    expect(() => row("TST,,,,,,,,,,,").text("NEW_COLUMN")).toThrow(/format has changed/);
    expect(() => row("TST,1")).toThrow(/2 fields, header has 12/);
  });
});
