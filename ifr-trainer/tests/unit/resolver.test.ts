import { describe, expect, it } from "vitest";
import type { Transcription } from "../../src/navdata/schema.ts";
import type { SourcedField } from "../../tools/pipeline/arinc424/record.ts";
import { overrideFileSchema, transcriptionStatus, type LoadedOverride, type OverrideChart } from "../../tools/pipeline/build/overrides.ts";
import { compare, Resolver } from "../../tools/pipeline/build/resolver.ts";
import type { MetafileChart } from "../../tools/pipeline/dtpp/metafile.ts";

const field = (dataset: "cifp" | "nasr", value: number, raw = String(value)): SourcedField<number> =>
  ({ value, raw, locator: { dataset, file: "file", record: "record", field: "field" } });
const cifp = (v: number, raw?: string) => field("cifp", v, raw);
const nasr = (v: number, raw?: string) => field("nasr", v, raw);

const chart: OverrideChart = {
  chartName: "VOR RWY 01", pdfFile: "X.PDF", amendment: "3A", amendmentDate: "2024-01-25", transcribedFromCycle: "2401", transcribedBy: "tester",
  verification: null, values: [], approaches: [],
};
const transcription: Transcription = {
  chartName: chart.chartName, amendment: chart.amendment, amendmentDate: chart.amendmentDate, transcribedFromCycle: "2401", transcribedBy: "tester",
  verified: false, unverifiedReason: "test",
};
const override = (id: string, value: number): LoadedOverride => ({ airport: "KTST", chart: { ...chart, values: [{ id, value }] }, transcription });

describe("order of sources", () => {
  const derive = () => ({ value: 4, rule: "rule", inputs: ["input"] });
  it("prefers the CIFP, then NASR, then a transcription, then a derivation, and never invents a value", () => {
    const r = new Resolver("2401", [], [override("c", 3)]);
    const how = { compare: compare.feet, derive, missing: "nothing" };
    expect(r.value("a", { ...how, sources: [cifp(1), nasr(1.2)] })).toMatchObject({ method: "published", value: 1, source: { dataset: "cifp", cycle: "2401" }, corroboration: [{ value: 1.2 }] });
    expect(r.value("b", { ...how, sources: [null, nasr(2)] })).toMatchObject({ method: "published", value: 2, source: { dataset: "nasr" }, corroboration: [] });
    expect(r.value("c", { ...how, sources: [null, null] })).toMatchObject({ method: "transcribed", value: 3, transcription: { verified: false } });
    expect(r.value("d", { ...how, sources: [null] })).toEqual({ method: "derived", value: 4, rule: "rule", inputs: ["input"] });
    expect(r.value("e", { sources: [undefined], missing: "nothing" })).toEqual({ method: "unavailable", reason: "nothing" });
    expect(() => r.finish()).not.toThrow();
    expect([r.transcribed, r.derived, r.unavailable].map((l) => l.map((x) => x.id))).toEqual([["c"], ["d"], ["e"]]);
  });
  it("refuses an override for a published value, and one that nothing asks for", () => {
    expect(() => new Resolver("2401", [], [override("a", 3)]).value("a", { sources: [cifp(1)], missing: "" })).toThrow(/must be removed/);
    expect(() => new Resolver("2401", [], [override("typo", 3)]).finish()).toThrow(/typo/);
  });
});

describe("conflicts between sources", () => {
  const resolve = (r: Resolver, a: number, b: number) => r.value("x", { sources: [cifp(a), nasr(b)], compare: compare.feet, missing: "" });
  const explanation = "a sufficiently long explanation";

  it("accepts a difference that rounding explains, including the exact half", () => {
    const r = new Resolver("2401", [], []);
    resolve(r, 845, 844.5);
    expect(() => r.finish()).not.toThrow();
    expect(r.comparisons).toMatchObject([{ id: "x", difference: 0.5, tolerance: 0.5, explanation: null }]);
  });
  it("fails the build otherwise", () => {
    const r = new Resolver("2401", [], []);
    resolve(r, 845, 844.4);
    expect(() => r.finish()).toThrow(/unexplained conflict: x: cifp "845" and nasr "844.4" differ by 0.600 ft/);
  });
  it("accepts an explanation for exactly these raw values only", () => {
    const ok = new Resolver("2401", [{ id: "x", raw: ["845", "840"], explanation }], []);
    expect(resolve(ok, 845, 840)).toMatchObject({ value: 845 });
    expect(() => ok.finish()).not.toThrow();
    const changed = new Resolver("2401", [{ id: "x", raw: ["845", "840"], explanation }], []);
    resolve(changed, 845, 839);
    expect(() => changed.finish()).toThrow(/unexplained conflict/);
  });
  it("fails on an explanation that is no longer needed", () => {
    const r = new Resolver("2401", [{ id: "x", raw: ["845", "840"], explanation }], []);
    resolve(r, 845, 845);
    expect(() => r.finish()).toThrow(/remove it/);
  });
  it("compares courses across north, and positions in meters", () => {
    expect(compare.course.difference(359.98, 0.01)).toBeCloseTo(0.03, 9);
    expect(compare.position.difference({ latDeg: 10, lonDeg: 20 }, { latDeg: 10, lonDeg: 20 })).toBe(0);
    // One hundredth of an arc-second of latitude is about 0.31 m.
    expect(compare.position.difference({ latDeg: 10, lonDeg: 20 }, { latDeg: 10 + 0.01 / 3600, lonDeg: 20 })).toBeCloseTo(0.307, 3);
  });
});

describe("verification of transcriptions", () => {
  const current: MetafileChart = { airport: "KTST", code: "IAP", name: chart.chartName, pdfFile: "X.PDF", amendment: "3A", amendmentDate: "2024-01-25" };
  const verification = { verifiedBy: "someone", date: "2024-02-01", cycle: "2401", amendment: "3A" };
  const status = (o: Partial<OverrideChart>, c: Partial<MetafileChart> = {}, cycle = "2401") => transcriptionStatus({ ...chart, ...o }, { ...current, ...c }, cycle);

  it("starts unverified, and becomes verified by a person", () => {
    expect(status({})).toMatchObject({ verified: false, unverifiedReason: expect.stringMatching(/no person/) as string });
    expect(status({ verification })).toMatchObject({ verified: true, unverifiedReason: null });
  });
  it("lapses when the cycle, the amendment or its date changes", () => {
    expect(status({ verification }, {}, "2402")).toMatchObject({ verified: false, unverifiedReason: expect.stringMatching(/cycle 2401, not 2402/) as string });
    expect(status({ verification }, { amendment: "4" })).toMatchObject({ verified: false, unverifiedReason: expect.stringMatching(/transcribe it again/) as string });
    expect(status({ verification }, { amendmentDate: "2024-02-22" }).verified).toBe(false);
  });
  it("rejects unknown fields in an override file, so that a typing error cannot be ignored", () => {
    expect(overrideFileSchema.safeParse({ airport: "KTST", charts: [chart] }).success).toBe(true);
    expect(overrideFileSchema.safeParse({ airport: "KTST", charts: [{ ...chart, amendmnet: "3A" }] }).success).toBe(false);
  });
});
