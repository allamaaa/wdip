/** The map's side of the link to the simulator: finds a simulator, keeps its last report and its track, and sends requests. */
import type { AircraftReport, Change, Report, Request } from "./messages.ts";
import type { TrailPoint } from "./trail.ts";

const HELLO_INTERVAL_MS = 1000;
/** A simulator that has said nothing for this long is gone. Another one may then take its place. */
const LOST_MS = 3000;
const ANSWER_MS = 5000;

export type Answer = Pick<Extract<Report, { kind: "answer" }>, "refused" | "note">;
export type Contact = "none" | "hidden" | "waiting" | "flying";

export class InstructorClient {
  readonly #send: (request: Request) => void;
  #simulator: string | null = null;
  #heardAt = -Infinity;
  #helloAt = -Infinity;
  #hidden = false;
  #aircraft: AircraftReport | null = null;
  #trail: TrailPoint[] = [];
  #trailVersion = -1;
  #lastId = 0;
  readonly #waiting = new Map<number, (answer: Answer) => void>();

  constructor(send: (request: Request) => void) { this.#send = send; }

  get aircraft(): AircraftReport | null { return this.#aircraft; }
  get trail(): readonly TrailPoint[] { return this.#trail; }

  contact(nowMs: number): Contact {
    if (this.#simulator === null || nowMs - this.#heardAt > LOST_MS) return "none";
    return this.#aircraft === null ? "waiting" : this.#hidden ? "hidden" : "flying";
  }

  /** Call it at least every second while the map is open. */
  update(nowMs: number): void {
    if (nowMs - this.#helloAt < HELLO_INTERVAL_MS) return;
    this.#helloAt = nowMs;
    this.#send({ kind: "hello", to: this.contact(nowMs) === "none" ? null : this.#simulator, trail: { version: this.#trailVersion, count: this.#trail.length } });
  }

  receive(report: Report, nowMs: number): void {
    if (report.from !== this.#simulator) {
      if (this.contact(nowMs) !== "none" || report.kind !== "aircraft") return;
      this.#simulator = report.from;
      this.#trail = [];
      this.#trailVersion = -1;
    }
    this.#heardAt = nowMs;
    switch (report.kind) {
      case "aircraft":
        this.#aircraft = report.aircraft;
        this.#hidden = report.hidden;
        break;
      case "trail":
        if (report.at === 0) this.#trail = [...report.points];
        // Points that another map asked for can overlap with the own ones, or leave a gap. The next request then closes it.
        else if (report.version === this.#trailVersion && report.at <= this.#trail.length) this.#trail.splice(report.at, Infinity, ...report.points);
        else return;
        this.#trailVersion = report.version;
        break;
      case "answer":
        this.#waiting.get(report.id)?.(report);
        this.#waiting.delete(report.id);
    }
  }

  /** Never rejects: a refusal and a missing answer are answers too. */
  change(change: Change): Promise<Answer> {
    const to = this.#simulator;
    if (to === null) return Promise.resolve({ refused: "There is no simulator to talk to.", note: null });
    // Several maps can be open, so the numbers must not be the same in two of them.
    const id = (this.#lastId = this.#lastId === 0 ? Math.floor(Math.random() * 2 ** 48) : this.#lastId + 1);
    return new Promise((resolve) => {
      const late = setTimeout(() => { this.#waiting.delete(id); resolve({ refused: "The simulator does not answer.", note: null }); }, ANSWER_MS);
      this.#waiting.set(id, (answer) => { clearTimeout(late); resolve(answer); });
      this.#send({ kind: "change", to, id, change });
    });
  }

  setPaused(paused: boolean): void { if (this.#simulator !== null) this.#send({ kind: "pause", to: this.#simulator, paused }); }

  clearTrail(): void {
    if (this.#simulator === null) return;
    this.#send({ kind: "clearTrail", to: this.#simulator });
    this.#trail = [];
    this.#helloAt = -Infinity;
  }
}
