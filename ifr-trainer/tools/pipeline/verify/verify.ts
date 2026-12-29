import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { build, loadBuildInputs, type BuildInputs, type BuildResult } from "../build/build.ts";
import { paths, readJson } from "../config.ts";
import { isPrinted } from "../dtpp/plateText.ts";
import { agreesWithinRounding, CHART_FORMATS, formatAsPrinted } from "./format.ts";
import { indexOutput, lookup } from "./lookup.ts";
import { transcriptionErrors } from "./transcription.ts";

/**
 * Values read by eye from the rendered charts. This is the independent side of the comparison: nothing in this file was
 * produced by the parsers, and each value must also be found in the text layer of the PDF.
 */
export const plateChecksSchema = z.array(z.strictObject({
  airport: z.string(),
  chart: z.string(),
  /** Date code at the top of the chart (year and day of year of its last change), e.g. "26190". */
  revision: z.string().regex(/^\d{5}$/),
  checks: z.array(z.strictObject({
    item: z.string().min(1),
    printed: z.string().min(1),
    value: z.string().min(1),
    as: z.enum(CHART_FORMATS),
  })).min(1),
}));
export type PlateChecks = z.infer<typeof plateChecksSchema>;

export interface PlateRow {
  readonly airport: string; readonly chart: string; readonly item: string; readonly printed: string;
  readonly parsed: string; readonly exact: string; readonly method: string;
  readonly verdict: "match" | "rounding" | "MISMATCH" | "NOT ON CHART" | "STALE";
}

export function comparePlates(checks: PlateChecks, result: BuildResult, plates: ReadonlyMap<string, string>): PlateRow[] {
  const index = indexOutput(result.airports, result.navaids, result.waypoints);
  return checks.flatMap(({ airport, chart, revision, checks: list }) => {
    const current = result.airports.find((a) => a.ident === airport)?.charts.find((c) => c.name === chart);
    if (!current) throw new Error(`config/plate-checks.json: ${airport} has no chart "${chart}"`);
    const text = plates.get(current.pdfFile);
    if (text === undefined) throw new Error(`data/extracts/plates has no text for ${current.pdfFile}: run data:extract`);
    const stale = !isPrinted(text, revision);
    return list.map((c): PlateRow => {
      const found = lookup(index, c.value);
      const match = found.find((f) => formatAsPrinted(f.value, c.as) === c.printed) ?? found[0];
      if (match?.method === "transcribed") throw new Error(`config/plate-checks.json: ${c.value} was itself transcribed from the chart, so comparing it proves nothing`);
      const parsed = match ? formatAsPrinted(match.value, c.as) : "nothing";
      return {
        airport, chart, item: c.item, printed: c.printed, parsed, exact: match ? String(match.value) : "", method: match?.method ?? "-",
        verdict: stale ? "STALE" : !isPrinted(text, c.printed) ? "NOT ON CHART" : parsed === c.printed ? "match"
          : match && agreesWithinRounding(match.value, c.printed, c.as) ? "rounding" : "MISMATCH",
      };
    });
  });
}

function render(rows: readonly PlateRow[], { lock }: BuildInputs, problems: readonly string[]): string {
  const count = (verdict: PlateRow["verdict"]): number => rows.filter((r) => r.verdict === verdict).length;
  const line = (cells: readonly string[]): string => `| ${cells.join(" | ")} |`;
  return [
    `# Comparison with the published charts: cycle ${lock.cycle}`,
    "",
    "\"Printed\" was read by eye from the rendered FAA chart and confirmed in the text layer of the PDF. \"Parsed\" is the build",
    "output rounded to the precision of the chart. The two sides are independent. Approach legs transcribed by hand are not in",
    "this table, because that comparison would be circular: see the build report for their verification status.",
    "",
    `**${rows.length} values compared: ${count("match")} match, ${count("rounding")} agree within the rounding of the source, ${rows.length - count("match") - count("rounding")} do not agree.**`,
    "",
    "\"Rounding\" means that the source is itself rounded to a tenth, and sits so close to a half that rounding it again gives",
    "the neighboring whole number: 356.47 is printed as 356, but coded as 356.5.", "",
    ...problems.map((p) => `- ${p}`), ...(problems.length > 0 ? [""] : []),
    ...[...Map.groupBy(rows, (r) => `${r.airport} ${r.chart}`)].flatMap(([chart, list]) => [
      `## ${chart}`, "",
      line(["Item", "Printed", "Parsed", "Exact value", "Method", "Result"]), line(Array<string>(6).fill("---")),
      ...list.map((r) => line([r.item, r.printed, r.parsed, r.exact, r.method, r.verdict])), "",
    ]),
  ].join("\n");
}

export function verify(inputs: BuildInputs, checks: PlateChecks): { rows: PlateRow[]; problems: string[]; report: string } {
  const result = build(inputs);
  const { plates } = inputs.extract;
  const rows = comparePlates(checks, result, plates);
  const uncovered = result.airports.flatMap((a) => a.charts.filter((c) => !checks.some((k) => k.airport === a.ident && k.chart === c.name)).map((c) => `${a.ident} ${c.name}: no value of this chart is compared`));
  const stale = [...new Set(rows.filter((r) => r.verdict === "STALE").map((r) => `${r.airport} ${r.chart}: the FAA changed the chart after its values were read for config/plate-checks.json. Read it again`))];
  const problems = [
    ...rows.filter((r) => r.verdict === "MISMATCH").map((r) => `${r.airport} ${r.chart}: ${r.item} is ${r.printed} on the chart, but ${r.parsed} in the data`),
    ...rows.filter((r) => r.verdict === "NOT ON CHART").map((r) => `${r.airport} ${r.chart}: "${r.printed}" (${r.item}) is not in the chart's text`),
    ...stale, ...uncovered,
    ...inputs.overrides.flatMap((o) => transcriptionErrors(o, plates.get(o.chart.pdfFile) ?? "")),
  ];
  return { rows, problems, report: render(rows, inputs, problems) };
}

export function runVerify(): void {
  const { rows, problems, report } = verify(loadBuildInputs(), readJson(paths.plateChecks, plateChecksSchema));
  mkdirSync(paths.reports, { recursive: true });
  writeFileSync(path.join(paths.reports, "plate-comparison.md"), report);
  console.log(report);
  if (problems.length > 0) throw new Error(`${problems.length} problems in the comparison with the charts:\n  - ${problems.join("\n  - ")}`);
  console.log(`all ${rows.length} values agree with the published charts`);
}
