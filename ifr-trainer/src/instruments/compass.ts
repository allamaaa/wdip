import { degMag, trueToMagnetic, type DegMag, type VariationEastDeg } from "../units/angles.ts";
import type { Sensors } from "../sim/flightModel.ts";

/** A magnetic compass swings and leads or lags in turns, so pilots read it only in straight, level, unaccelerated flight. */
const MAX_BANK_DEG = 3;
const MAX_TURN_DEG_SEC = 0.5;
const MAX_ACCELERATION_KT_SEC = 0.7;
const SETTLING_SEC = 3;

/**
 * Magnetic compass, needed to set the drifting heading indicator. Its errors in turns and accelerations are not simulated.
 * In those conditions it gives no reading, rather than one that a real compass would not show.
 */
export class Compass {
  #steadySec = 0;
  #heading: DegMag = degMag(0);
  #previousKt: number | null = null;
  #accelerationKtSec = 0;

  update(s: Sensors, airspeedKt: number, variation: VariationEastDeg, dtSec: number): void {
    const acceleration = this.#previousKt === null ? 0 : (airspeedKt - this.#previousKt) / dtSec;
    this.#previousKt = airspeedKt;
    this.#accelerationKtSec += (acceleration - this.#accelerationKtSec) * Math.min(1, dtSec / 1);
    const steady = Math.abs(s.rollDeg) < MAX_BANK_DEG && Math.abs(s.yawRateDegSec) < MAX_TURN_DEG_SEC
      && Math.abs(this.#accelerationKtSec) < MAX_ACCELERATION_KT_SEC;
    this.#steadySec = steady ? this.#steadySec + dtSec : 0;
    this.#heading = trueToMagnetic(s.headingTrue, variation);
  }

  /** Magnetic heading, or null while the compass is swinging. */
  read(): DegMag | null {
    return this.#steadySec >= SETTLING_SEC ? this.#heading : null;
  }
}
