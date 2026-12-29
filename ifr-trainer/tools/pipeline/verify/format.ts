/** Rounds values to the precision that FAA charts print, so that they can be compared as text. */
const trimmed = (v: number, digits: number): string => String(Number(v.toFixed(digits)));

/** Charts print north as 360, never 000. */
export const chartCourse = (deg: number): string => `${String(Math.round(deg) % 360 || 360).padStart(3, "0")}°`;

export const chartFormats = {
  mhz: (khz: number) => trimmed(khz / 1000, 3),
  khz: (khz: number) => String(khz),
  feet: (ft: number) => String(Math.round(ft)),
  course: chartCourse,
  /** As in "R-270". */
  radial: (deg: number) => chartCourse(deg).slice(0, -1),
  /** Glidepath angles: "3.00°". */
  angle: (deg: number) => `${deg.toFixed(2)}°`,
  /** As in "VGSI Angle 3.00/TCH 53". */
  angleBare: (deg: number) => deg.toFixed(2),
  /** Magnetic variation in whole degrees: "6°". */
  variation: (deg: number) => `${Math.round(Math.abs(deg))}°`,
  nmi: (nmi: number) => trimmed(nmi, 1),
  minutes: (min: number) => `${min} min`,
  number: (v: number) => String(v),
} as const;
export const CHART_FORMATS = [...(Object.keys(chartFormats) as (keyof typeof chartFormats)[]), "channel"] as const;
export type ChartFormat = (typeof CHART_FORMATS)[number];

export function formatAsPrinted(value: string | number, as: ChartFormat): string {
  // Civil charts leave out the X of DME channels: "090X" is "Chan 90".
  if (as === "channel") return String(value).replace(/^0+/, "").replace(/X$/, "");
  if (typeof value !== "number") throw new Error(`"${value}" cannot be printed as ${as}`);
  return chartFormats[as](value);
}

/** The charts round to whole degrees and feet. The sources give both to a tenth, so they are off by up to 0.05 already. */
const SOURCE_ROUNDING = 0.05;

/**
 * Rounding twice can miss the chart by one: a localizer aligned at 356.47 deg is 356 on the chart, but the CIFP codes
 * 356.5. True if some value that the source would round to `value` is printed as `printed`.
 */
export function agreesWithinRounding(value: string | number, printed: string, as: ChartFormat): boolean {
  if (typeof value !== "number" || !["course", "radial", "feet"].includes(as)) return false;
  return [-SOURCE_ROUNDING, SOURCE_ROUNDING].some((e) => formatAsPrinted(value + e * (1 - 1e-9), as) === printed);
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** d-TPP amendment "12E" of 2025-06-12 is printed "Amdt 12E 12JUN25"; amendment 0 is the original: "Orig-F 03SEP26". */
export function amendmentAsPrinted(amendment: string, isoDate: string): string {
  const [year, month, day] = isoDate.split("-") as [string, string, string];
  const original = /^0([A-Z]?)$/.exec(amendment);
  const name = original ? `Orig${original[1] ? `-${original[1]}` : ""}` : `Amdt ${amendment}`;
  return `${name} ${day}${MONTHS[Number(month) - 1]}${year.slice(2)}`;
}
