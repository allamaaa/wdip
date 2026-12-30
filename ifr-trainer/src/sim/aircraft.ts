/** Files and fixed facts of the simulated aircraft. The flight model itself is in public/aircraft/kestrel170/. */

export const AIRCRAFT_FILES = ["kestrel170.xml", "kestrel_engine.xml", "kestrel_propeller.xml"] as const;
export type AircraftFile = (typeof AIRCRAFT_FILES)[number];
export type AircraftSource = Readonly<Record<AircraftFile, string>>;

/** Flap detents in degrees. The model moves the flaps between them at a realistic speed. */
export const FLAP_DETENTS_DEG = [0, 10, 20, 30] as const;

/**
 * Airspeed markings, in knots. The stall speeds are the rounded results of tests/sim/performance.test.ts at maximum weight.
 * The others are limits chosen for this fictional aircraft, close to those of a 172-class trainer.
 */
export const AIRSPEED_LIMITS_KT = { stallFlaps30: 49, stallClean: 55, flapsExtended: 85, normalOperating: 127, neverExceed: 158 } as const;
/**
 * Sinking faster than this at touchdown breaks the aircraft: 1.2 times the limit descent velocity of the former 14 CFR 23.473(d),
 * 4.4 x (W/S)^(1/4) = 8.5 ft/s for 2,400 lb on 174 sq ft. Under 14 CFR 23.727, landing gear had to survive up to there.
 */
export const MAX_TOUCHDOWN_SINK_FPM = 1.2 * 4.4 * (2400 / 174) ** 0.25 * 60;
/** The pilot's eye relative to the center of gravity, along the aircraft's axes: from EYEPOINT and the balance of the aircraft file. */
export const PILOT_EYE_M = { forward: 0.13, up: 0.26 } as const;
/** Rated speed in the engine file. */
export const MAX_RPM = 2700;
/** Aviation gasoline, the density that JSBSim assumes. */
export const FUEL_LB_PER_GALLON = 6;

/** Reads the aircraft files from a web server, e.g. `fetchAircraft("./aircraft/kestrel170/")`. */
export async function fetchAircraft(base: string): Promise<AircraftSource> {
  const entries = await Promise.all(AIRCRAFT_FILES.map(async (file) => {
    const response = await fetch(base + file);
    if (!response.ok) throw new Error(`${base}${file}: HTTP ${response.status}`);
    return [file, await response.text()] as const;
  }));
  return Object.fromEntries(entries) as AircraftSource;
}
