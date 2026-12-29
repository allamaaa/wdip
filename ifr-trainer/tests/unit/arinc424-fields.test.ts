import { describe, expect, it } from "vitest";
import * as f from "../../tools/pipeline/arinc424/fields.ts";
import { Arinc424Record } from "../../tools/pipeline/arinc424/record.ts";
import { DataParseError } from "../../tools/pipeline/errors.ts";

describe("ARINC 424 field decoders", () => {
  it("decodes latitude and longitude to signed decimal degrees", () => {
    expect(f.latitude("N47300000")).toBe(47.5);
    expect(f.latitude("S47300000")).toBe(-47.5);
    expect(f.latitude("N00000036")).toBeCloseTo(0.0001, 12);
    expect(f.longitude("W097153600")).toBeCloseTo(-97.26, 12);
    expect(f.longitude("E180000000")).toBe(180);
  });
  it.each(["N47600000", "N47306000", "N91000000", "47300000N", "N4730000", "E47300000"])("rejects latitude %j", (r) => {
    expect(() => f.latitude(r)).toThrow(DataParseError);
  });
  it("decodes variation east positive", () => {
    expect(f.variation("E0035")).toBe(3.5);
    expect(f.variation("W0120")).toBe(-12);
    expect(f.variation("T0000")).toBe(0);
    expect(() => f.variation("T0010")).toThrow(DataParseError);
    expect(() => f.variation("0035")).toThrow(DataParseError);
  });
  it("keeps true and magnetic courses apart", () => {
    expect(f.course("0905")).toEqual({ reference: "magnetic", deg: 90.5 });
    expect(f.course("3600")).toEqual({ reference: "magnetic", deg: 0 });
    expect(f.course("090T")).toEqual({ reference: "true", deg: 90 });
    expect(() => f.course("3601")).toThrow(DataParseError);
    expect(() => f.course("90")).toThrow(DataParseError);
  });
  it("decodes frequencies to integer kHz", () => {
    expect(f.vhfFrequency("11115")).toBe(111150);
    expect(f.ndbFrequency("03450")).toBe(345);
    expect(() => f.vhfFrequency("1111 ")).toThrow(DataParseError);
  });
  it("decodes altitudes, elevations, angles, distances and times", () => {
    expect(f.altitude("05000")).toBe(5000);
    expect(f.altitude("FL180")).toBe(18000);
    expect(f.elevation("-0012")).toBe(-12);
    expect(f.verticalAngle("-300")).toBe(-3);
    expect(() => f.verticalAngle("0300")).toThrow(DataParseError);
    expect(f.distanceOrTime("0123")).toEqual({ kind: "distance", nmi: 12.3 });
    expect(f.distanceOrTime("T010")).toEqual({ kind: "time", minutes: 1 });
  });
});

describe("ARINC 424 record", () => {
  it("requires exactly 132 columns", () => {
    expect(() => new Arinc424Record("S".repeat(131), 7)).toThrow(/line 7.*131/);
  });
  it("distinguishes blank, valid and malformed fields and reports their location", () => {
    const r = new Arinc424Record("ABC12".padEnd(132), 42);
    expect(r.optional("blank", 50, 55, f.integer)).toBeNull();
    expect(r.required("number", 4, 5, f.integer)).toEqual({
      value: 12, raw: "12",
      locator: { dataset: "cifp", file: "FAACIFP18", record: "line 42", field: "number (cols 4-5)" },
    });
    expect(() => r.optional("bad", 1, 5, f.integer)).toThrow(/line 42, bad \(cols 1-5\)/);
    expect(() => r.required("missing", 50, 55, f.integer)).toThrow(/line 42: missing .* is blank/);
  });
});
