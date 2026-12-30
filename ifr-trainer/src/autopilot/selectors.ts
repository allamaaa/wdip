/** Heading and altitude as the autopilot panel shows them, and what a typed altitude means. */
import { MAX_SELECTED_FT } from "./autopilot.ts";

/** Null unless the text is an altitude in whole hundreds of feet that can be selected. Rounding it silently would select another altitude. */
export function parseAltitude(text: string): number | null {
  const s = text.trim().replace(/^(\d{1,2}),(\d{3})$/, "$1$2");
  if (!/^\d{1,5}$/.test(s)) return null;
  const ft = Number(s);
  return ft % 100 === 0 && ft <= MAX_SELECTED_FT ? ft : null;
}

export const headingText = (heading: number): string => String(Math.round(heading) % 360 || 360).padStart(3, "0");
export const altitudeText = (ft: number): string => ft.toLocaleString("en-US");
