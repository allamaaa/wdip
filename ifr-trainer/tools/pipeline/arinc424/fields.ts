import { degMag, degTrue, variationEast, type DegMag, type DegTrue, type VariationEastDeg } from "../../../src/units/angles.ts";
import { kilohertz, type Kilohertz } from "../../../src/units/quantity.ts";
import { DataParseError } from "../errors.ts";

/** ARINC 424 field decoders. Each takes the raw column text and either returns a value or throws. */

function digits(raw: string, what: string): number {
  if (!/^\d+$/.test(raw)) throw new DataParseError(`${what}: expected digits, got "${raw}"`);
  return Number(raw);
}

function dms(raw: string, what: string, positive: string, negative: string, degDigits: number, max: number): number {
  const m = new RegExp(`^([${positive}${negative}])(\\d{${degDigits}})(\\d{2})(\\d{4})$`).exec(raw);
  if (!m) throw new DataParseError(`${what}: malformed "${raw}"`);
  const [deg, min, sec] = [Number(m[2]), Number(m[3]), Number(m[4]) / 100];
  if (min >= 60 || sec >= 60) throw new DataParseError(`${what}: minutes or seconds out of range in "${raw}"`);
  const value = deg + min / 60 + sec / 3600;
  if (value > max) throw new DataParseError(`${what}: out of range "${raw}"`);
  return m[1] === negative ? -value : value;
}

/** §5.36: N47565610 = 47°56'56.10" N. */
export const latitude = (raw: string): number => dms(raw, "latitude", "N", "S", 2, 90);
/** §5.37: W097103400 = 97°10'34.00" W, returned negative. */
export const longitude = (raw: string): number => dms(raw, "longitude", "E", "W", 3, 180);

/** §5.39 magnetic variation / §5.66 station declination: E0050 = 5.0° east. T = aligned to true north. */
export function variation(raw: string): VariationEastDeg {
  const m = /^([EWT])(\d{4})$/.exec(raw);
  if (!m) throw new DataParseError(`variation: malformed "${raw}"`);
  const value = Number(m[2]) / 10;
  if (m[1] === "T" && value !== 0) throw new DataParseError(`variation: "T" must be zero, got "${raw}"`);
  return variationEast(m[1] === "W" ? -value : value);
}

export type Course =
  | { readonly reference: "magnetic"; readonly deg: DegMag }
  | { readonly reference: "true"; readonly deg: DegTrue };

/** §5.26, §5.47, §5.58: "3524" = 352.4° magnetic; "347T" = 347° true. */
export function course(raw: string): Course {
  if (/^\d{4}$/.test(raw)) {
    const v = Number(raw) / 10;
    if (v <= 360) return { reference: "magnetic", deg: degMag(v) };
  } else if (/^\d{3}T$/.test(raw)) {
    const v = Number(raw.slice(0, 3));
    if (v <= 360) return { reference: "true", deg: degTrue(v) };
  }
  throw new DataParseError(`course: malformed "${raw}"`);
}

/** §5.45, §5.34 for VHF: "10910" = 109.10 MHz. */
export const vhfFrequency = (raw: string): Kilohertz => kilohertz(digits(raw, "VHF frequency") * 10);
/** §5.34 for NDB: "03450" = 345.0 kHz. */
export function ndbFrequency(raw: string): Kilohertz {
  const tenths = digits(raw, "NDB frequency");
  if (tenths % 10 !== 0) throw new DataParseError(`NDB frequency is not a whole kHz: "${raw}"`);
  return kilohertz(tenths / 10);
}

/** Unsigned integer in whole units. */
export const integer = (raw: string): number => digits(raw, "integer");
/** Unsigned integer with an implied decimal point. */
export const scaled = (decimals: number) => (raw: string): number => digits(raw, "number") / 10 ** decimals;

/** §5.55, §5.68, §5.74: signed elevation in feet MSL; a leading minus replaces the first digit. */
export function elevation(raw: string): number {
  if (!/^[-\d]\d+$/.test(raw)) throw new DataParseError(`elevation: malformed "${raw}"`);
  return Number(raw);
}

/** §5.30: "05000" = 5000 ft MSL, "FL180" = flight level 180 returned as 18000. */
export function altitude(raw: string): number {
  const fl = /^FL(\d{3})$/.exec(raw);
  return fl ? Number(fl[1]) * 100 : elevation(raw);
}

/** §5.70: "-300" = -3.00°. */
export function verticalAngle(raw: string): number {
  if (!/^-\d{3}$/.test(raw)) throw new DataParseError(`vertical angle: malformed "${raw}"`);
  return Number(raw) / 100;
}

export type DistanceOrTime =
  | { readonly kind: "distance"; readonly nmi: number }
  | { readonly kind: "time"; readonly minutes: number };

/** §5.27: "0123" = 12.3 nmi; "T010" = 1.0 minute. */
export function distanceOrTime(raw: string): DistanceOrTime {
  const t = /^T(\d{3})$/.exec(raw);
  if (t) return { kind: "time", minutes: Number(t[1]) / 10 };
  return { kind: "distance", nmi: digits(raw, "distance") / 10 };
}
