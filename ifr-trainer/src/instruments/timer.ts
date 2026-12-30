/** The pilot's stopwatch. It runs on the time of the flight, so it stands still while the simulator is paused. */
export class Timer {
  #running = false;
  #elapsedSec = 0;

  get running(): boolean { return this.#running; }
  get elapsedSec(): number { return this.#elapsedSec; }
  startStop(): void { this.#running = !this.#running; }
  /** Back to zero. A running timer goes on from there, so that one press starts the next leg. */
  reset(): void { this.#elapsedSec = 0; }
  update(dtSec: number): void { if (this.#running) this.#elapsedSec += dtSec; }
}

/** Minutes and seconds, "03:25". It starts again after 100 minutes, as its two digits do. */
export function timerText(sec: number): string {
  const whole = Math.floor(sec + 1e-6), digits = (n: number): string => String(n).padStart(2, "0");
  return `${digits(Math.floor(whole / 60) % 100)}:${digits(whole % 60)}`;
}
