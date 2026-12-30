import type { NavName } from "../nav/radios.ts";
import { angleDifference, degMag, type DegMag } from "../units/angles.ts";

/** Without a bearing the pointer rests here, to the right of the top of the instrument: Bendix/King KNI 582. */
export const PARKED_DEG = 90;
const POINTER_LAG_SEC = 0.4;

/** Direction of each pointer, clockwise from the top of the instrument. Its tip shows the bearing to the station on the card, its tail the radial. */
export type Pointers = Readonly<Record<NavName, number>>;

/** One pointer. While it follows a station it moves with the card, and while it is parked it stays where it is in the case. */
class Pointer {
  #at = degMag(PARKED_DEG);
  #onCard = false;

  update(bearing: DegMag | null, card: DegMag, dtSec: number): void {
    const now = degMag(this.at(card) + (bearing === null ? 0 : card)), target = bearing ?? degMag(PARKED_DEG);
    this.#onCard = bearing !== null;
    this.#at = degMag(target + angleDifference(now, target) * Math.exp(-dtSec / POINTER_LAG_SEC));
  }
  at(card: DegMag): number { return this.#onCard ? degMag(this.#at - card) : this.#at; }
}

/** Radio magnetic indicator: a compass card with a pointer to the VOR of each navigation receiver. A localizer gives no bearing. */
export class BearingIndicator {
  readonly #pointers: Readonly<Record<NavName, Pointer>> = { nav1: new Pointer(), nav2: new Pointer() };

  /** @param radials on which the receivers are, or null without a usable VOR. */
  update(radials: Readonly<Record<NavName, DegMag | null>>, card: DegMag, dtSec: number): void {
    for (const name of ["nav1", "nav2"] as const) {
      const radial = radials[name];
      this.#pointers[name].update(radial === null ? null : degMag(radial + 180), card, dtSec);
    }
  }
  read(card: DegMag): Pointers { return { nav1: this.#pointers.nav1.at(card), nav2: this.#pointers.nav2.at(card) }; }
}
