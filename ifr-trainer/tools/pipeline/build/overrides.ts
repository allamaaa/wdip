import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { legSchema, type Transcription } from "../../../src/navdata/schema.ts";
import { paths, readJson } from "../config.ts";
import type { MetafileChart } from "../dtpp/metafile.ts";

/**
 * Hand transcriptions from FAA charts (data/overrides/<airport>.json), for what no FAA dataset carries.
 * They never replace published data: the build fails if an override exists for something the FAA does publish.
 */

const s = legSchema.shape;
/** Same as a leg in the output, but anything that the chart does not give may be left out. */
const overrideLegSchema = z.strictObject({
  path: s.path,
  fix: s.fix.default(null),
  roles: s.roles.default([]),
  navaidFix: s.navaidFix.default(null),
  courseMag: s.courseMag.default(null),
  distanceNmi: s.distanceNmi.default(null),
  turn: s.turn.default(null),
  altitude: z
    .strictObject({
      kind: z.enum(["at", "atOrAbove", "atOrBelow"]),
      ftMsl: z.number(),
      glideslopeFtMsl: z.number().nullable().default(null),
    })
    .nullable()
    .default(null),
  descentAngleDeg: s.descentAngleDeg.default(null),
  arc: s.arc.default(null),
  hold: s.hold.default(null),
  procedureTurn: s.procedureTurn.default(null),
});
export type OverrideLeg = z.infer<typeof overrideLegSchema>;

const overrideChartSchema = z.strictObject({
  chartName: z.string().min(1),
  pdfFile: z.string().min(1),
  amendment: z.string().min(1),
  amendmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  transcribedFromCycle: z.string().regex(/^\d{4}$/),
  transcribedBy: z.string().min(1),
  /**
   * Filled in by the person who compared the transcription with the chart. It counts only for the cycle and amendment
   * it names, so it lapses by itself when either changes.
   */
  verification: z
    .strictObject({ verifiedBy: z.string().min(1), date: z.string(), cycle: z.string(), amendment: z.string() })
    .nullable(),
  /** Single values, by the id that the build prints for them, e.g. "localizer:KGFK/IGFK.glideslope.angleDeg". */
  values: z.array(z.strictObject({ id: z.string().min(1), value: z.number() })).default([]),
  approaches: z
    .array(
      z.strictObject({
        /** Procedures that share these legs: an "ILS OR LOC" chart shows two, e.g. ["I35L", "L35L"]. */
        procedures: z.array(z.string().regex(/^[A-Z]\d{2}[LCR]?(-[U-Z])?$/)).min(1),
        transitions: z.array(z.strictObject({ ident: z.string().min(1), legs: z.array(overrideLegSchema).min(1) })),
        final: z.array(overrideLegSchema).min(1),
        missed: z.array(overrideLegSchema).min(1),
      }),
    )
    .default([]),
});
export const overrideFileSchema = z.strictObject({ airport: z.string().min(1), charts: z.array(overrideChartSchema) });
export type OverrideChart = z.infer<typeof overrideChartSchema>;
export type OverrideApproach = OverrideChart["approaches"][number];

/** Decides whether a transcription currently counts as verified, and if not, why. */
export function transcriptionStatus(o: OverrideChart, current: MetafileChart, cycle: string): Transcription {
  const reasons: string[] = [];
  if (o.amendment !== current.amendment || o.amendmentDate !== current.amendmentDate) {
    reasons.push(
      `transcribed from amendment ${o.amendment} (${o.amendmentDate}) but the current chart is amendment ` +
        `${current.amendment} (${current.amendmentDate}): transcribe it again`,
    );
  }
  if (o.verification === null) reasons.push("no person has checked it against the chart yet");
  else {
    if (o.verification.cycle !== cycle) reasons.push(`it was checked for cycle ${o.verification.cycle}, not ${cycle}`);
    if (o.verification.amendment !== current.amendment) reasons.push(`it was checked for amendment ${o.verification.amendment}`);
  }
  return {
    chartName: o.chartName, amendment: o.amendment, amendmentDate: o.amendmentDate,
    transcribedFromCycle: o.transcribedFromCycle, transcribedBy: o.transcribedBy,
    verified: reasons.length === 0,
    unverifiedReason: reasons.length === 0 ? null : reasons.join("; "),
  };
}

export interface LoadedOverride {
  readonly airport: string;
  readonly chart: OverrideChart;
  readonly transcription: Transcription;
}

export function loadOverrides(charts: readonly MetafileChart[], cycle: string): LoadedOverride[] {
  if (!existsSync(paths.overrides)) return [];
  const files = readdirSync(paths.overrides).filter((f) => f.endsWith(".json")).sort();
  return files.flatMap((f) => {
    const file = readJson(path.join(paths.overrides, f), overrideFileSchema);
    return file.charts.map((chart) => {
      const current = charts.find((c) => c.airport === file.airport && c.name === chart.chartName);
      if (!current) throw new Error(`data/overrides/${f}: the FAA no longer publishes "${chart.chartName}" for ${file.airport}`);
      return { airport: file.airport, chart, transcription: transcriptionStatus(chart, current, cycle) };
    });
  });
}
