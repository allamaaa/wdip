import type { LatLon } from "../geo/geodesy.ts";
import type { Sensors } from "../sim/flightModel.ts";
import { angleDifference, degMag, trueToMagnetic, type DegMag, type VariationEastDeg } from "../units/angles.ts";
import { gyroDriftDeg } from "./gyro.ts";

/** Rate at which the flux valve corrects the gyro in flight: Bendix/King KCS 55A. So slow, errors of the flux valve in a turn hardly count. */
export const SLAVING_DEG_SEC = 3 / 60;
/** The flag shows when the card is off by this much: Bendix/King KNI 582. */
const FLAG_DEG = 5;

export interface CompassCard { readonly heading: DegMag; /** The card is not to be trusted. */ readonly flag: boolean }

/**
 * Remote compass: a directional gyro that a flux valve in the wing keeps aligned with magnetic north. It turns the cards of the HSI and of the
 * bearing indicator. The errors of the flux valve in turns and accelerations are not simulated.
 */
export class SlavedCompass {
  /** From true north to the card's north. */
  #offsetDeg: number;
  #sensors: Sensors;
  #position: LatLon;
  #variation: VariationEastDeg;

  /** It starts aligned: after switching on, the system corrects itself within a minute. */
  constructor(sensors: Sensors, position: LatLon, variation: VariationEastDeg) {
    this.#sensors = sensors;
    this.#position = position;
    this.#variation = variation;
    this.#offsetDeg = -variation;
  }

  update(sensors: Sensors, position: LatLon, variation: VariationEastDeg, dtSec: number): void {
    this.#offsetDeg -= gyroDriftDeg(this.#position, position, dtSec);
    this.#sensors = sensors;
    this.#position = position;
    this.#variation = variation;
    const most = SLAVING_DEG_SEC * dtSec;
    this.#offsetDeg += Math.min(most, Math.max(-most, this.#errorDeg));
  }

  /** An instructor has moved the aircraft. The card is aligned at the new place at once. */
  jump(sensors: Sensors, position: LatLon, variation: VariationEastDeg): void {
    this.#sensors = sensors;
    this.#position = position;
    this.#variation = variation;
    this.#offsetDeg = -variation;
  }

  /** From what the card shows to what the flux valve senses. */
  get #errorDeg(): number { return angleDifference(trueToMagnetic(this.#sensors.headingTrue, this.#variation), this.#heading); }
  get #heading(): DegMag { return degMag(this.#sensors.headingTrue + this.#offsetDeg); }

  read(): CompassCard { return { heading: this.#heading, flag: Math.abs(this.#errorDeg) >= FLAG_DEG }; }
}
