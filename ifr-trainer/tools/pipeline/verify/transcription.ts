import type { LoadedOverride, OverrideLeg } from "../build/overrides.ts";
import { isPrinted } from "../dtpp/plateText.ts";
import { amendmentAsPrinted, chartCourse, chartFormats } from "./format.ts";

const { feet, nmi, angle } = chartFormats;

/** Everything that one transcribed leg claims the chart says, in the form that the chart would print it. */
function claims(l: OverrideLeg): string[] {
  const courses = [
    l.courseMag, l.navaidFix?.bearingMag, l.arc?.startRadialMag, l.arc?.endRadialMag, l.hold?.inboundCourseMag,
    l.procedureTurn?.outboundCourseMag, l.procedureTurn?.turnOutboundMag, l.procedureTurn?.turnInboundMag,
  ].filter((c) => typeof c === "number");
  const distances = [l.distanceNmi, l.navaidFix?.distanceNmi, l.arc?.radiusNmi, l.hold?.legNmi, l.procedureTurn?.remainWithinNmi].filter((d) => typeof d === "number");
  const altitudes = [l.altitude?.ftMsl, l.altitude?.glideslopeFtMsl].filter((a) => typeof a === "number");
  const fixes = [l.fix, l.navaidFix?.navaid, l.arc?.center].filter((f) => typeof f === "string");
  return [
    // Without the degree sign: radials are printed "R-270".
    ...courses.map((c) => chartCourse(c).slice(0, -1)),
    ...distances.map(nmi), ...altitudes.map(feet),
    ...(l.descentAngleDeg === null ? [] : [angle(l.descentAngleDeg)]),
    ...fixes.map((f) => {
      const ident = f.split("/")[1]!;
      return f.startsWith("localizer:") ? `${ident[0]}-${ident.slice(1)}` : ident;
    }),
  ];
}

/**
 * A safety net against typing errors: every number and name of a transcription must occur in the text layer of the
 * chart. It cannot tell whether a number was given the right meaning, so it does not replace a person's check.
 */
export function transcriptionErrors({ airport, chart }: LoadedOverride, plate: string): string[] {
  const legs = chart.approaches.flatMap((a) => [...a.transitions.flatMap((t) => t.legs), ...a.final, ...a.missed]);
  const all = new Set([amendmentAsPrinted(chart.amendment, chart.amendmentDate), ...legs.flatMap(claims), ...chart.values.map((v) => String(v.value))]);
  return [...all].filter((text) => !isPrinted(plate, text)).map((text) => `${airport} ${chart.chartName}: "${text}" was transcribed, but the chart's text does not contain it`);
}
