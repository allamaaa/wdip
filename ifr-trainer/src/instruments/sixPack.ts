/**
 * The six basic flight instruments. Each reads only the physical quantities that its real counterpart senses, and keeps its own
 * state, so that a blocked line or a failed gyro will have its real consequences (failures are Milestone 7).
 */
import { DEG, degMag, normalize180, normalize360, type DegMag, type VariationEastDeg } from "../units/angles.ts";
import type { LatLon } from "../geo/geodesy.ts";
import type { Sensors } from "../sim/flightModel.ts";
import { airspeedFromPressureKt, altitudeFromPressureFt } from "./atmosphere.ts";

/** Range of the altimeter setting window. */
export const ALTIMETER_SETTING_RANGE_INHG = [28.1, 31.0] as const;
/** A turn at this rate puts the turn coordinator's wing on its mark: 360 degrees in 2 minutes. */
export const STANDARD_RATE_DEG_SEC = 3;

/**
 * The rate gyro's gimbal is canted 30 degrees, which makes it respond to roll as well as to turning.
 * FAA Instrument Flying Handbook (FAA-H-8083-15B), chapter 5, "Turn Coordinator".
 */
const TURN_GYRO_CANT_RAD = 30 * DEG;
/**
 * In a banked turn the gyro senses only the part of the turn along the aircraft's own vertical axis. The marks are placed for a
 * standard-rate turn at 105 kt, which takes 16 degrees of bank.
 */
const TURN_CALIBRATION = 1 / (Math.cos(TURN_GYRO_CANT_RAD) * Math.cos(16 * DEG));
const TURN_LAG_SEC = 0.4;
/** The ball reaches the end of its tube at this angle. */
export const BALL_LIMIT_DEG = 12;
/** The ball rolls in a curved tube filled with damping fluid. */
const BALL_LAG_SEC = 0.3;
/**
 * The vertical speed indicator needs 6 to 9 seconds to settle after a change (same handbook, "Vertical Speed Indicator").
 * A first-order lag has settled to 95 % after three time constants: 7.5 s.
 */
const VERTICAL_SPEED_LAG_SEC = 2.5;

const EARTH_RATE_DEG_SEC = 360 / 86164.0905;

export interface SixPackReading {
  readonly airspeedKt: number;
  readonly pitchDeg: number;
  readonly rollDeg: number;
  readonly altitudeFt: number;
  readonly altimeterSettingInHg: number;
  /** Needle of the turn coordinator, as an equivalent turn rate: 3 is on the right mark. */
  readonly turnRateDegSec: number;
  /** Displacement of the ball from the center, in degrees along its tube. Positive is to the right. */
  readonly ballDeg: number;
  readonly headingIndicated: DegMag;
  readonly verticalSpeedFpm: number;
}

const follow = (value: number, target: number, dtSec: number, lagSec: number): number =>
  target + (value - target) * Math.exp(-dtSec / lagSec);

export class SixPack {
  #altimeterSettingInHg = 29.92;
  /** Angle between the directional gyro's card and true north. It changes when the gyro drifts or the pilot turns the knob. */
  #gyroOffsetDeg: number;
  #sensors: Sensors;
  #turnRate = 0;
  #ball: number;
  #verticalSpeed = 0;
  #previousAltitudeFt: number;
  #previousLonDeg: number;

  /** The heading indicator starts set to the magnetic heading, as after a preflight check. */
  constructor(sensors: Sensors, position: LatLon, variation: VariationEastDeg) {
    this.#sensors = sensors;
    this.#gyroOffsetDeg = -variation;
    this.#ball = SixPack.#ballTarget(sensors);
    this.#previousAltitudeFt = altitudeFromPressureFt(sensors.staticPressurePsf, 29.92);
    this.#previousLonDeg = position.lonDeg;
  }

  /** The ball rests where the apparent vertical is: gravity plus the sideways acceleration that it feels. */
  static #ballTarget(s: Sensors): number {
    const deg = Math.atan2(-s.specificForceRightG, Math.max(0.1, -s.specificForceDownG)) / DEG;
    return Math.min(BALL_LIMIT_DEG, Math.max(-BALL_LIMIT_DEG, deg));
  }

  /** @param position used only for the two effects of the earth on a free gyro, never shown to the pilot. */
  update(sensors: Sensors, position: LatLon, dtSec: number): void {
    this.#sensors = sensors;

    const canted = sensors.yawRateDegSec * Math.cos(TURN_GYRO_CANT_RAD) + sensors.rollRateDegSec * Math.sin(TURN_GYRO_CANT_RAD);
    this.#turnRate = follow(this.#turnRate, canted * TURN_CALIBRATION, dtSec, TURN_LAG_SEC);
    this.#ball = follow(this.#ball, SixPack.#ballTarget(sensors), dtSec, BALL_LAG_SEC);

    // The gyro keeps its direction in space while the earth turns below it, and while meridians converge along the way east or
    // west. In the United States the indication falls by about 15 deg/h times the sine of the latitude: near 11 deg/h here.
    const eastwardDeg = normalize180(position.lonDeg - this.#previousLonDeg);
    this.#previousLonDeg = position.lonDeg;
    this.#gyroOffsetDeg -= (EARTH_RATE_DEG_SEC * dtSec + eastwardDeg) * Math.sin(position.latDeg * DEG);

    const pressureAltitudeFt = altitudeFromPressureFt(sensors.staticPressurePsf, 29.92);
    const climbFpm = ((pressureAltitudeFt - this.#previousAltitudeFt) / dtSec) * 60;
    this.#previousAltitudeFt = pressureAltitudeFt;
    this.#verticalSpeed = follow(this.#verticalSpeed, climbFpm, dtSec, VERTICAL_SPEED_LAG_SEC);
  }

  /** An instructor has moved the aircraft. That is no climb and no flight along the meridians, so neither the needle nor the gyro notices it. */
  jump(sensors: Sensors, position: LatLon): void {
    this.#sensors = sensors;
    this.#previousAltitudeFt = altitudeFromPressureFt(sensors.staticPressurePsf, 29.92);
    this.#previousLonDeg = position.lonDeg;
  }

  setAltimeter(inHg: number): void {
    const [low, high] = ALTIMETER_SETTING_RANGE_INHG;
    this.#altimeterSettingInHg = Math.round(Math.min(high, Math.max(low, inHg)) * 100) / 100;
  }

  /** Turns the card of the heading indicator with its knob. */
  turnHeadingCard(deg: number): void {
    this.#gyroOffsetDeg = normalize360(this.#gyroOffsetDeg + deg);
  }

  read(): SixPackReading {
    const s = this.#sensors;
    return {
      airspeedKt: airspeedFromPressureKt(s.totalPressurePsf, s.staticPressurePsf),
      pitchDeg: s.pitchDeg,
      rollDeg: s.rollDeg,
      altitudeFt: altitudeFromPressureFt(s.staticPressurePsf, this.#altimeterSettingInHg),
      altimeterSettingInHg: this.#altimeterSettingInHg,
      turnRateDegSec: this.#turnRate,
      ballDeg: this.#ball,
      headingIndicated: degMag(s.headingTrue + this.#gyroOffsetDeg),
      verticalSpeedFpm: this.#verticalSpeed,
    };
  }
}
