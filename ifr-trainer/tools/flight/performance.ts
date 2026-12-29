/**
 * Flight tests of the Kestrel 170, flown by a simple test pilot. `npm run flight:report` prints the results.
 * The reference is the published performance of the 1981 Cessna 172P, the aircraft that JSBSim's c172p model describes.
 */
import { MAX_RPM } from "../../src/sim/aircraft.ts";
import type { Controls, FlightState } from "../../src/sim/flightModel.ts";
import { feet, feetToMeters, METERS_PER_NAUTICAL_MILE } from "../../src/units/quantity.ts";
import { Flight, inAir, onGround } from "./flight.ts";

/** Passengers and bags that bring the aircraft to its maximum weight of 2,400 lb. */
export const MAX_WEIGHT_PAYLOAD_LB = 520;
export const REFERENCE = {
  source: "Cessna 172P (1981) specifications as reproduced by 172guide.com, dated 30 May 1980. Not checked against the original handbook.",
  stallCleanKcas: 51, stallFlapsKcas: 46, maxSpeedSeaLevelKt: 123, climbSeaLevelFpm: 700, takeoffRollFt: 890,
} as const;

const limit = (v: number, max: number): number => Math.min(max, Math.max(-max, v));
const wingsLevel = (s: FlightState): number => limit(-0.03 * s.sensors.rollDeg - 0.01 * s.sensors.rollRateDegSec, 1);
export const holdPitch = (s: FlightState, pitchDeg: number): number =>
  limit(0.05 * (pitchDeg - s.sensors.pitchDeg) - 0.02 * s.sensors.pitchRateDegSec, 1);

/**
 * Stalling speed at 1 g: the yoke comes back slowly with the engine idling. The lowest airspeed divided by the square root of
 * the load factor is the speed at which the wing gives its greatest lift.
 */
export async function stallSpeedKcas(flapsDeg: 0 | 30, payloadLb: number): Promise<number> {
  const f = await Flight.start(inAir(5000, flapsDeg ? 62 : 68, { flapsDeg }), { flapsDeg }, {}, { extraPayloadLb: payloadLb });
  let lowest = Infinity, yoke = 0;
  f.run(60, (s) => {
    yoke = Math.min(1, yoke + 0.024 / 120);
    return { throttle: 0, yokePitch: yoke, yokeRoll: wingsLevel(s) };
  }, (s) => {
    if (s.timeSec > 5 && s.truth.loadFactorG > 0.3) lowest = Math.min(lowest, s.truth.calibratedKt / Math.sqrt(s.truth.loadFactorG));
  });
  return lowest;
}

/** Full throttle, 76 KCAS, sampled for 20 seconds after the climb has become steady. */
export async function climbRateFpm(startFt: number, payloadLb: number): Promise<number> {
  const f = await Flight.start(inAir(startFt, 76), {}, {}, { extraPayloadLb: payloadLb });
  let correction = 0;
  const pilot = (s: FlightState): Partial<Controls> => {
    const fast = s.truth.calibratedKt - 76;
    correction = limit(correction + (0.3 * fast) / 120, 10);
    return { throttle: 1, yokePitch: holdPitch(s, limit(6 + fast + correction, 20)), yokeRoll: wingsLevel(s) };
  };
  const from = f.run(25, pilot).truth.altitude;
  return (f.run(20, pilot).truth.altitude - from) * 3;
}

export interface LevelFlight { readonly trueAirspeedKt: number; readonly powerHp: number; readonly rpm: number }

/** Steady level flight at a chosen speed, or null if the engine cannot sustain it. */
export async function levelFlight(altitudeFt: number, calibratedKt: number, payloadLb: number): Promise<LevelFlight | null> {
  try {
    const f = await Flight.start(inAir(altitudeFt, calibratedKt), {}, {}, { extraPayloadLb: payloadLb });
    if (f.controls.throttle > 0.995) return null;
    return { trueAirspeedKt: f.state.truth.trueAirspeedKt, powerHp: f.state.truth.powerHp, rpm: f.state.sensors.engineRpm };
  } catch {
    return null;
  }
}

/** Highest level speed that keeps the engine within its 2,700 rpm limit. */
export async function maxLevelSpeed(altitudeFt: number, payloadLb: number): Promise<LevelFlight> {
  let best: LevelFlight | null = null;
  for (let kt = 100; kt <= 145; kt++) {
    const level = await levelFlight(altitudeFt, kt, payloadLb);
    if (!level || level.rpm > MAX_RPM) break;
    best = level;
  }
  if (!best) throw new Error("no level flight at 100 KCAS");
  return best;
}

/** Ground distance from standstill to lift-off, with flaps 10 and rotating at 50 KCAS. */
export async function takeoffRollFt(payloadLb: number): Promise<number> {
  const f = await Flight.start(onGround(), { throttle: 1, brakes: 1, flapsDeg: 10 }, {}, { extraPayloadLb: payloadLb });
  f.run(4);
  let distanceFt = 0, airborne = false;
  f.run(40, (s) => ({ brakes: 0, yokeRoll: wingsLevel(s), yokePitch: s.truth.calibratedKt > 50 ? holdPitch(s, 9) : 0 }), (s) => {
    airborne ||= !s.truth.wheelsOnGround && s.truth.calibratedKt > 40;
    if (!airborne) distanceFt += (s.truth.groundSpeedKt * (METERS_PER_NAUTICAL_MILE / feetToMeters(feet(1)))) / 3600 / 120;
  });
  if (!airborne) throw new Error("the aircraft did not take off");
  return distanceFt;
}
