import { describe, expect, it } from "vitest";
import { agreesWithinRounding, amendmentAsPrinted, chartCourse, formatAsPrinted } from "../../tools/pipeline/verify/format.ts";
import { lookup } from "../../tools/pipeline/verify/lookup.ts";

describe("values in the form that charts print", () => {
  it.each([
    [109_100, "mhz", "109.1"], [120_550, "mhz", "120.55"], [118_000, "mhz", "118"], [844.6, "feet", "845"], [354.03, "course", "354°"], [3, "course", "003°"],
    [359.8, "course", "360°"], [0, "course", "360°"], [269.8, "radial", "270"], [2.76, "angle", "2.76°"], [3, "angle", "3.00°"], [-4, "variation", "4°"],
    [7, "nmi", "7"], [5.84, "nmi", "5.8"], ["090X", "channel", "90"], ["40X", "channel", "40"], ["94Y", "channel", "94Y"], [1, "minutes", "1 min"],
  ] as const)("%j as %s is %j", (value, as, printed) => {
    expect(formatAsPrinted(value, as)).toBe(printed);
  });
  it("prints amendments like the chart margin", () => {
    expect(amendmentAsPrinted("12E", "2025-06-12")).toBe("Amdt 12E 12JUN25");
    expect(amendmentAsPrinted("0F", "2026-09-03")).toBe("Orig-F 03SEP26");
    expect(amendmentAsPrinted("0", "2024-01-05")).toBe("Orig 05JAN24");
  });
  it("never prints north as 000", () => expect(chartCourse(359.99)).toBe("360°"));
});

describe("agreement within the rounding of the source", () => {
  it("covers a value in tenths that sits next to a half", () => {
    expect(agreesWithinRounding(356.5, "356°", "course")).toBe(true);
    expect(agreesWithinRounding(899.5, "899", "feet")).toBe(true);
  });
  it("covers nothing else", () => {
    expect(agreesWithinRounding(356.6, "356°", "course")).toBe(false);
    expect(agreesWithinRounding(355.4, "356°", "course")).toBe(false);
    expect(agreesWithinRounding(899.6, "899", "feet")).toBe(false);
    expect(agreesWithinRounding(108_950, "108.9", "mhz")).toBe(false);
    expect(agreesWithinRounding(2.765, "2.76°", "angle")).toBe(false);
  });
});

describe("lookup in the output", () => {
  const legs = [{ path: "CF", fix: "waypoint:K9/AAAAA", roles: ["FAF"], hold: null, courseMag: 10 }, { path: "HM", fix: "waypoint:K9/AAAAA", roles: [], hold: { turn: "R" }, courseMag: null }];
  const index = new Map<string, unknown>([
    ["airport:KTST", { elevation: { method: "published", value: 12 }, frequencies: [{ use: "LCL/P IC", khz: { method: "published", value: 1 } }, { use: "LCL/P", khz: { method: "published", value: 2 } }] }],
    ["approach:KTST/V01", { provenance: { method: "transcribed" }, final: legs }],
  ]);
  it("unwraps sourced values and keeps how they were obtained", () => {
    expect(lookup(index, "airport:KTST.elevation")).toEqual([{ value: 12, method: "published" }]);
    expect(lookup(index, "approach:KTST/V01.final[FAF].courseMag")).toEqual([{ value: 10, method: "transcribed" }]);
  });
  it("returns every match, and skips what an element does not have", () => {
    expect(lookup(index, "airport:KTST.frequencies[LCL].khz").map((f) => f.value)).toEqual([1, 2]);
    expect(lookup(index, "approach:KTST/V01.final[AAAAA].hold.turn").map((f) => f.value)).toEqual(["R"]);
    expect(lookup(index, "airport:KTST.frequencies[ATIS].khz")).toEqual([]);
  });
  it("fails on a path that cannot exist, so that a typing error is not taken for missing data", () => {
    expect(() => lookup(index, "airport:KXXX.elevation")).toThrow(/there is no airport:KXXX/);
    expect(() => lookup(index, "airport:KTST.elevaton")).toThrow(/there is no "elevaton"/);
  });
});
