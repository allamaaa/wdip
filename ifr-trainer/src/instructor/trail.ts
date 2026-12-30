/** The flown track. Where an instructor has moved the aircraft there is a gap, because it did not fly there. */
import type { LatLon } from "../geo/geodesy.ts";

export interface TrailPoint extends LatLon {
  readonly altitudeFt: number;
  readonly timeSec: number;
  /** A new part of the track begins here: no line leads to this point. */
  readonly start: boolean;
}

/** One point for every second of flight. At 100 kt that is 50 m, and in a standard-rate turn 3 degrees. */
const INTERVAL_SEC = 1;

export class Trail {
  #points: TrailPoint[] = [];
  #begins = true;

  get points(): readonly TrailPoint[] { return this.#points; }

  /** Records the position if it is time for it. */
  record(at: LatLon, altitudeFt: number, timeSec: number): void {
    const last = this.#points.at(-1);
    if (this.#begins || !last || timeSec - last.timeSec >= INTERVAL_SEC) this.#add(at, altitudeFt, timeSec);
  }

  /** The aircraft leaves this place without flying: the track ends exactly here, and a new part begins with the next record. */
  break(at: LatLon, altitudeFt: number, timeSec: number): void {
    const last = this.#points.at(-1);
    if (last && !this.#begins && timeSec > last.timeSec) this.#add(at, altitudeFt, timeSec);
    this.#begins = true;
  }

  clear(): void {
    this.#points = [];
    this.#begins = true;
  }

  #add({ latDeg, lonDeg }: LatLon, altitudeFt: number, timeSec: number): void {
    this.#points.push({ latDeg, lonDeg, altitudeFt, timeSec, start: this.#begins });
    this.#begins = false;
  }
}
