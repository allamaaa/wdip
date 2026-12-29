import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { Arinc424Record } from "../../tools/pipeline/arinc424/record.ts";
import { build, loadBuildInputs, serialize, type BuildInputs } from "../../tools/pipeline/build/build.ts";
import { renderReport } from "../../tools/pipeline/build/report.ts";
import { paths, readJson } from "../../tools/pipeline/config.ts";
import { formatCsv, parseCsv } from "../../tools/pipeline/nasr/csv.ts";
import { readNasrTable } from "../../tools/pipeline/nasr/table.ts";
import { sha256 } from "../../tools/pipeline/lock.ts";
import { plateChecksSchema, verify } from "../../tools/pipeline/verify/verify.ts";

/** These tests run the real pipeline on the committed FAA extracts. */
let inputs: BuildInputs;
beforeAll(() => { inputs = loadBuildInputs(); });

/** The extract with one CIFP record changed: replaces `length` columns from `column` (1-based). */
function withCifp(match: (r: Arinc424Record) => boolean, column: number, text: string): BuildInputs {
  let changed = 0;
  const cifp = inputs.extract.cifp.map((r) => {
    if (!match(r)) return r;
    changed++;
    return new Arinc424Record(r.line.slice(0, column - 1) + text + r.line.slice(column - 1 + text.length), r.lineNumber);
  });
  expect(changed).toBe(1);
  return { ...inputs, extract: { ...inputs.extract, cifp } };
}
const isLocalizer = (r: Arinc424Record): boolean => r.section === "PI" && r.text(7, 10) === "KFAR";

describe("the build", () => {
  it("reproduces the committed output and reports byte for byte", () => {
    const result = build(inputs);
    for (const [name, text] of result.files) expect(readFileSync(path.join(paths.output, name), "utf8") === text, `${name} is out of date: run npm run data:build`).toBe(true);
    expect(readFileSync(path.join(paths.reports, "build-report.md"), "utf8")).toBe(renderReport(inputs, result));
  });
  it("does not depend on the order in which records arrive", () => {
    const reversed = (l: readonly Arinc424Record[]): Arinc424Record[] => l.filter((r) => r.section !== "PF").reverse().concat(l.filter((r) => r.section === "PF"));
    const shuffled = { ...inputs, extract: { ...inputs.extract, cifp: reversed(inputs.extract.cifp) } };
    expect([...build(shuffled).files]).toEqual([...build(inputs).files]);
  });
  it("lists every file in the manifest with its hash", () => {
    const { manifest, files } = build(inputs);
    expect(manifest.files.map((f) => f.path).sort()).toEqual([...files.keys()].filter((f) => f !== "manifest.json").sort());
    for (const f of manifest.files) expect(f).toMatchObject({ sha256: sha256(files.get(f.path)!), bytes: Buffer.byteLength(files.get(f.path)!) });
  });
  it("records cycle, dates, address and hash of every dataset", () => {
    const { manifest } = build(inputs);
    expect(manifest.datasets.map((d) => d.id)).toEqual(["cifp", "nasr", "dtpp"]);
    for (const d of manifest.datasets) expect(d).toMatchObject({ cycle: inputs.lock.cycle, effectiveDate: inputs.lock.effectiveDate, url: expect.stringMatching(/^https:\/\/\w+\.faa\.gov\//) as string });
  });
  it("rounds numbers the same way everywhere", () => expect(serialize({ a: 0.1 + 0.2, b: [1] })).toBe('{\n "a": 0.3,\n "b": [\n  1\n ]\n}\n'));
});

describe("the build fails rather than guessing", () => {
  it("when two sources disagree", () => {
    expect(() => build(withCifp(isLocalizer, 23, "11050"))).toThrow(/unexplained conflict: localizer:KFAR\/IFAR.frequencyKhz/);
    expect(() => build(withCifp(isLocalizer, 88, "310"))).toThrow(/unexplained conflict: localizer:KFAR\/IFAR.glideslope.angleDeg/);
  });
  it("when a field is malformed", () => {
    expect(() => build(withCifp(isLocalizer, 33, "N4X"))).toThrow(/localizer position \(cols 33-51\).*malformed/);
  });
  it("when the extracts belong to another cycle than the source lock", () => {
    expect(() => build({ ...inputs, lock: { ...inputs.lock, cycle: "2612" } })).toThrow(/run data:extract/);
  });
  it("when the FAA starts to code a procedure that was transcribed", () => {
    const l36 = inputs.extract.cifp.filter((r) => r.section === "PF" && r.text(7, 10) === "KFAR" && r.text(14, 19) === "L36");
    const l18 = l36.map((r) => new Arinc424Record(r.line.replace("L36 ", "L18 "), r.lineNumber));
    expect(() => build({ ...inputs, extract: { ...inputs.extract, cifp: [...inputs.extract.cifp, ...l18] } })).toThrow(/L18 is now coded in the CIFP: remove its transcription/);
  });
});

describe("missing data", () => {
  it("disables only the approaches that need it, with the reason", () => {
    const { airports } = build({ ...inputs, overrides: inputs.overrides.filter((o) => o.chart.chartName !== "ILS OR LOC RWY 18") });
    const at = (ident: string) => airports.find((a) => a.ident === "KFAR")!.approaches.find((p) => p.ident === ident)!;
    for (const ident of ["I18", "L18"]) {
      expect(at(ident)).toMatchObject({ provenance: { method: "unavailable" }, availability: { status: "disabled", reasons: [expect.stringMatching(/not coded in the CIFP/)] }, final: [] });
    }
    expect(at("I36").availability).toEqual({ status: "available" });
  });
  it("disables approaches whose localizer or VOR is out of service", () => {
    const shutdown = (file: "ILS_BASE.csv" | "NAV_BASE.csv", id: [string, string], column: string): BuildInputs => {
      const text = readFileSync(path.join(paths.extracts, "nasr", file), "utf8");
      const [header, ...rows] = parseCsv(text, file);
      const [key, status] = [header!.indexOf(id[0]), header!.indexOf(column)];
      const changed = rows.map((r) => (r[key] === id[1] ? r.with(status, "SHUTDOWN") : r));
      return { ...inputs, extract: { ...inputs.extract, nasr: new Map(inputs.extract.nasr).set(file, readNasrTable(file, formatCsv([header!, ...changed])).rows) } };
    };
    const disabled = (i: BuildInputs): string[] => build(i).airports.flatMap((a) => a.approaches).filter((p) => p.kind !== "RNAV" && p.availability.status === "disabled").map((p) => p.ident).sort();
    expect(disabled(inputs)).toEqual([]);
    expect(disabled(shutdown("ILS_BASE.csv", ["ILS_LOC_ID", "GFK"], "COMPONENT_STATUS"))).toEqual(["B17R", "I35L", "L35L"]);
    expect(disabled(shutdown("NAV_BASE.csv", ["NAV_ID", "FAR"], "NAV_STATUS"))).toEqual(["I18", "I36", "L18", "L36", "S36"]);
  });
  it("keeps the localizer approach when only the glideslope angle is missing", () => {
    const nasr = new Map(inputs.extract.nasr);
    nasr.set("ILS_GS.csv", nasr.get("ILS_GS.csv")!.filter((r) => r.text("ARPT_ID") !== "GFK"));
    const { airports } = build({ ...inputs, extract: { ...inputs.extract, nasr } });
    const kgfk = airports.find((a) => a.ident === "KGFK")!;
    expect(kgfk.approaches.find((p) => p.ident === "I35L")!.availability.status).toBe("disabled");
    expect(kgfk.approaches.find((p) => p.ident === "L35L")!.availability).toEqual({ status: "available" });
  });
});

describe("comparison with the published charts", () => {
  it("finds no disagreement, covers every chart, and matches the committed report", () => {
    const { rows, problems, report } = verify(inputs, readJson(paths.plateChecks, plateChecksSchema));
    expect(problems).toEqual([]);
    expect(rows.filter((r) => r.verdict !== "match" && r.verdict !== "rounding")).toEqual([]);
    expect(new Set(rows.map((r) => `${r.airport} ${r.chart}`)).size).toBe(inputs.extract.charts.length);
    expect(readFileSync(path.join(paths.reports, "plate-comparison.md"), "utf8")).toBe(report);
  });
  it("notices a wrong value, a revised chart, and a typing error in a transcription", () => {
    const checks = readJson(paths.plateChecks, plateChecksSchema);
    const wrong = checks.map((c) => ({ ...c, checks: c.checks.map((k) => (k.item === "Glideslope angle" && k.printed === "2.76°" ? { ...k, printed: "3.00°" } : k)) }));
    expect(verify(inputs, wrong).problems).toEqual(expect.arrayContaining([expect.stringMatching(/Glideslope angle/)]));
    const revised = checks.map((c) => (c.chart === "VOR RWY 36" ? { ...c, revision: "26001" } : c));
    expect(verify(inputs, revised).problems).toEqual([expect.stringMatching(/KFAR VOR RWY 36: the FAA changed the chart/)]);
    const overrides = structuredClone(inputs.overrides) as BuildInputs["overrides"];
    const leg = overrides.find((o) => o.chart.chartName === "ILS OR LOC RWY 18")!.chart.approaches[0]!.final[0]!;
    leg.altitude!.ftMsl = 2550;
    expect(verify({ ...inputs, overrides }, checks).problems).toEqual([expect.stringMatching(/"2550" was transcribed/)]);
  });
});
