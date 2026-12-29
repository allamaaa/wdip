/**
 * Branded numeric types. A `Feet` cannot be passed where `Meters` is expected.
 * The brand exists only at compile time; at run time these are plain numbers.
 */
declare const unit: unique symbol;
export type Quantity<U extends string> = number & { readonly [unit]: U };

export type Meters = Quantity<"m">;
export type Feet = Quantity<"ft">;
/** Feet above mean sea level (NAVD 88 as published by the FAA). */
export type FeetMsl = Quantity<"ft-msl">;
export type NauticalMiles = Quantity<"nmi">;
/** Integer kilohertz: exact for every NAV, COM and NDB channel, unlike fractional MHz. */
export type Kilohertz = Quantity<"kHz">;

function finite(value: number, what: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${what} must be a finite number, got ${value}`);
  return value;
}

export const meters = (v: number): Meters => finite(v, "meters") as Meters;
export const feet = (v: number): Feet => finite(v, "feet") as Feet;
export const feetMsl = (v: number): FeetMsl => finite(v, "feet MSL") as FeetMsl;
export const nauticalMiles = (v: number): NauticalMiles => finite(v, "nautical miles") as NauticalMiles;

/** International foot and international nautical mile: both exact by definition. */
export const METERS_PER_FOOT = 0.3048;
export const METERS_PER_NAUTICAL_MILE = 1852;

export const feetToMeters = (v: Feet): Meters => meters(v * METERS_PER_FOOT);
export const metersToFeet = (v: Meters): Feet => feet(v / METERS_PER_FOOT);
export const nauticalMilesToMeters = (v: NauticalMiles): Meters => meters(v * METERS_PER_NAUTICAL_MILE);
export const metersToNauticalMiles = (v: Meters): NauticalMiles => nauticalMiles(v / METERS_PER_NAUTICAL_MILE);

/** Integer kHz only. Throws rather than rounding a value that is not on a whole kilohertz. */
export function kilohertz(v: number): Kilohertz {
  if (!Number.isInteger(v) || v <= 0) throw new RangeError(`frequency must be a positive whole number of kHz, got ${v}`);
  return v as Kilohertz;
}

/** Converts decimal MHz text such as "109.1" or "118.075" to exact kHz without floating-point arithmetic. */
export function megahertzTextToKilohertz(text: string): Kilohertz {
  const m = /^(\d{1,3})(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!m) throw new RangeError(`not a frequency in MHz: "${text}"`);
  return kilohertz(Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0")));
}

export const kilohertzToMegahertzText = (v: Kilohertz): string => (v / 1000).toFixed(v % 10 === 0 ? 2 : 3);
