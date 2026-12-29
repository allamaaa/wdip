/**
 * Standard-atmosphere relations that a real altimeter and airspeed indicator are built around (ICAO standard atmosphere,
 * troposphere). Pressures are in pounds per square foot, as they come from the flight model.
 */
const SEA_LEVEL_TEMPERATURE_K = 288.15;
const LAPSE_K_PER_M = 0.0065;
const G = 9.80665;
const GAS_CONSTANT_AIR = 287.05287;
/** Exponent of pressure in the altitude formula, 0.190263. */
const EXPONENT = (GAS_CONSTANT_AIR * LAPSE_K_PER_M) / G;
const FT_PER_M = 1 / 0.3048;
const SCALE_FT = (SEA_LEVEL_TEMPERATURE_K / LAPSE_K_PER_M) * FT_PER_M;

export const STANDARD_SEA_LEVEL_PSF = 101325 / 47.88025898;
/** One conventional inch of mercury is 3386.389 Pa. */
export const PSF_PER_INHG = 3386.389 / 47.88025898;
const SPEED_OF_SOUND_SEA_LEVEL_KT = (Math.sqrt(1.4 * GAS_CONSTANT_AIR * SEA_LEVEL_TEMPERATURE_K) * 3600) / 1852;

/** What a perfect altimeter shows at this static pressure, with this altimeter setting. */
export const altitudeFromPressureFt = (staticPsf: number, settingInHg: number): number =>
  SCALE_FT * ((settingInHg * PSF_PER_INHG / STANDARD_SEA_LEVEL_PSF) ** EXPONENT - (staticPsf / STANDARD_SEA_LEVEL_PSF) ** EXPONENT);

/** What a perfect airspeed indicator shows. It is a pressure gauge, calibrated for sea level, so this is calibrated airspeed. */
export function airspeedFromPressureKt(totalPsf: number, staticPsf: number): number {
  const impact = Math.max(0, totalPsf - staticPsf) / STANDARD_SEA_LEVEL_PSF;
  return SPEED_OF_SOUND_SEA_LEVEL_KT * Math.sqrt(5 * ((impact + 1) ** (2 / 7) - 1));
}
