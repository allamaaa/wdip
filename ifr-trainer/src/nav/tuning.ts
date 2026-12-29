/** Frequencies that the radios accept, and how their knobs step through them. */
import { kilohertz, megahertzTextToKilohertz, type Kilohertz } from "../units/quantity.ts";

export interface Band { readonly lowestMhz: number; readonly highestMhz: number; readonly stepKhz: number; readonly decimals: 2 | 3 }
/** VOR and localizer channels: 108.00 to 117.95 MHz (AIM 1-1-3), in the 50 kHz steps of SPEC.md. */
export const NAV_BAND: Band = { lowestMhz: 108, highestMhz: 117, stepKhz: 50, decimals: 2 };
/** Civil voice channels, 25 kHz apart. */
export const COM_BAND: Band = { lowestMhz: 118, highestMhz: 136, stepKhz: 25, decimals: 3 };

const wrap = (value: number, count: number): number => ((value % count) + count) % count;

/** The outer knob changes the megahertz and leaves the kilohertz alone. It goes around at the ends of the band. */
export function turnMegahertz(f: Kilohertz, detents: number, band: Band): Kilohertz {
  const count = band.highestMhz - band.lowestMhz + 1, mhz = Math.floor(f / 1000);
  return kilohertz((band.lowestMhz + wrap(mhz - band.lowestMhz + detents, count)) * 1000 + (f % 1000));
}

/** The inner knob changes the kilohertz and never carries into the megahertz. */
export const turnKilohertz = (f: Kilohertz, detents: number, band: Band): Kilohertz =>
  kilohertz(Math.floor(f / 1000) * 1000 + wrap((f % 1000) / band.stepKhz + detents, 1000 / band.stepKhz) * band.stepKhz);

/** Reads a typed frequency such as "109.1" or "10910". Returns null if it is not a channel of the band. */
export function parseFrequency(typed: string, band: Band): Kilohertz | null {
  const text = typed.trim().replace(/^(\d{3})(\d{1,3})$/, "$1.$2");
  if (!/^\d{3}(\.\d{1,3})?$/.test(text)) return null;
  const f = megahertzTextToKilohertz(text), mhz = Math.floor(f / 1000);
  // Pilots write 118.02 and 118.07 for the channels 118.025 and 118.075.
  const full = band.stepKhz === 25 && /\.\d[27]$/.test(text) ? kilohertz(f + 5) : f;
  return mhz >= band.lowestMhz && mhz <= band.highestMhz && full % band.stepKhz === 0 ? full : null;
}

export const frequencyText = (f: Kilohertz, band: Band): string => (f / 1000).toFixed(band.decimals);
