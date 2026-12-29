import type { Approach } from "../../../src/navdata/schema.ts";
import type { BuildInputs, BuildResult } from "./build.ts";

const table = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.map((c) => c.replaceAll("|", "\\|")).join(" | ")} |`).join("\n");

const section = (title: string, body: string): string => `## ${title}\n\n${body}\n`;

function counts(value: unknown, into: Map<string, number>): Map<string, number> {
  if (Array.isArray(value)) value.forEach((v) => counts(v, into));
  else if (typeof value === "object" && value !== null) {
    const method = (value as { method?: unknown }).method;
    if (typeof method === "string") into.set(method, (into.get(method) ?? 0) + 1);
    Object.values(value).forEach((v) => counts(v, into));
  }
  return into;
}

const provenanceOf = (a: Approach): string => {
  if (a.provenance.method === "published") return "CIFP";
  if (a.provenance.method === "unavailable") return "none";
  return a.provenance.transcription.verified ? "transcribed, verified" : "transcribed, UNVERIFIED";
};

/** Everything the simulator user or a reviewer has to know about values that are not simply published. */
export function renderReport({ lock, overrides }: BuildInputs, { airports, navaids, waypoints, resolver }: BuildResult): string {
  const total = counts([airports.map(({ approaches: _, ...a }) => a), navaids, waypoints], new Map());
  const explained = resolver.comparisons.filter((c) => c.explanation !== null);

  const largest = [...Map.groupBy(resolver.comparisons, (c) => `${c.unit}, tolerance ${c.tolerance}`)].map(([kind, all]) => {
    const agreeing = all.filter((c) => c.explanation === null).sort((a, b) => b.difference - a.difference);
    const top = agreeing[0];
    return [kind, String(all.length), top ? top.difference.toPrecision(3) : "-", top && top.difference > 0 ? top.id : "-"];
  });

  return [
    `# Build report: cycle ${lock.cycle}\n`,
    `Effective ${lock.effectiveDate} to ${lock.expirationDate}. For simulator practice only, never for real-world navigation.\n`,
    section("Values by method", table(["Method", "Values"], ["published", "transcribed", "derived", "unavailable"].map((m) => [m, String(total.get(m) ?? 0)]))),
    section("Approaches", table(
      ["Airport", "Procedure", "Chart", "Source", "Status"],
      airports.flatMap((a) => a.approaches.map((p) => [
        a.ident, p.ident, p.chartName, provenanceOf(p),
        p.availability.status === "available" ? "available" : `disabled: ${p.availability.reasons.join("; ")}`,
      ])),
    )),
    section("Transcribed by hand", table(
      ["Airport", "Chart", "Amendment", "Items", "Verified"],
      overrides.map(({ airport, chart, transcription }) => [
        airport, chart.chartName, `${chart.amendment} (${chart.amendmentDate})`,
        [...chart.values.map((v) => `${v.id} = ${v.value}`), ...chart.approaches.flatMap((a) => a.procedures)].join(", "),
        transcription.verified ? "yes" : `NO: ${transcription.unverifiedReason}`,
      ]),
    )),
    section("Derived", resolver.derived.length === 0 ? "None.\n" : table(
      ["Value", "Result", "Rule"], resolver.derived.map((d) => [d.id, typeof d.value === "number" ? d.value.toFixed(3) : String(d.value), d.rule]),
    )),
    section("Unavailable", table(["Value", "Reason"], resolver.unavailable.map((u) => [u.id, u.reason]))),
    section("Conflicts between sources, accepted with an explanation", explained.length === 0 ? "None.\n" : table(
      ["Value", "Used", "Other source", "Explanation"],
      explained.map((c) => [c.id, `${c.a.dataset} \`${c.a.raw}\``, `${c.b.dataset} \`${c.b.raw}\``, c.explanation!]),
    )),
    section("Agreement between sources",
      `${resolver.comparisons.length} values are published by more than one source and were compared.\n\n` +
      table(["Unit", "Compared", "Largest accepted difference", "Where"], largest)),
  ].join("\n");
}
