/** The simulator's side of the instructor's map: reports the flight, records its track, and carries out what a map asks for. */
import type { LatLon } from "../geo/geodesy.ts";
import { RepositionRefused, type Reposition, type Session } from "../sim/session.ts";
import { degTrue, type VariationEastDeg } from "../units/angles.ts";
import { feetMsl } from "../units/quantity.ts";
import type { Change, Report, Request } from "./messages.ts";
import { Trail } from "./trail.ts";

/** Aircraft reports for every open map. */
const REPORT_INTERVAL_MS = 50;
/** A map that has said nothing for this long is closed. */
const MAP_CLOSED_MS = 5000;

export interface HostedFlight {
  readonly session: () => Pick<Session, "state" | "status" | "reposition" | "autopilot"> | null;
  readonly setPaused: (paused: boolean) => void;
  readonly variationAt: (at: LatLon) => VariationEastDeg;
  /** Whether the browser has stopped drawing the simulator, which stops the flight. */
  readonly hidden: () => boolean;
}

export class InstructorHost {
  readonly #id: string;
  readonly #flight: HostedFlight;
  readonly #trail = new Trail();
  #trailVersion = 0;
  readonly #maps: ((report: Report) => void)[] = [];
  #seen: ReturnType<HostedFlight["session"]> = null;
  #heardAt = -Infinity;
  #reportedAt = -Infinity;
  /** One change after the other: finding a steady flight takes a moment. */
  #changes: Promise<void> = Promise.resolve();

  constructor(id: string, flight: HostedFlight) {
    this.#id = id;
    this.#flight = flight;
  }

  connect(map: (report: Report) => void): void { this.#maps.push(map); }

  /** Once for every picture of the simulator. */
  update(nowMs: number): void {
    const session = this.#flight.session();
    if (session !== this.#seen) {
      this.#seen = session;
      this.#clearTrail();
    }
    if (session) {
      const { truth, timeSec } = session.state;
      if (session.status === "running") this.#trail.record(truth.position, truth.altitude, timeSec);
    }
    if (nowMs - this.#heardAt < MAP_CLOSED_MS && nowMs - this.#reportedAt >= REPORT_INTERVAL_MS) this.#reportAircraft(nowMs);
  }

  receive(request: Request, nowMs: number): void {
    if (request.to !== null && request.to !== this.#id) return;
    this.#heardAt = nowMs;
    switch (request.kind) {
      case "hello": {
        this.#reportAircraft(nowMs);
        const { version, count } = request.trail, at = request.to === this.#id && version === this.#trailVersion ? count : 0;
        const points = this.#trail.points.slice(at);
        if (points.length > 0 || version !== this.#trailVersion) this.#send({ kind: "trail", from: this.#id, version: this.#trailVersion, at, points });
        break;
      }
      case "change":
        this.#changes = this.#changes.then(() => this.#change(request.id, request.change));
        break;
      case "pause": this.#flight.setPaused(request.paused); this.#reportAircraft(nowMs); break;
      case "clearTrail": this.#clearTrail(); break;
    }
  }

  async #change(id: number, change: Change): Promise<void> {
    const answer = (refused: string | null, note: string | null = null): void => this.#send({ kind: "answer", from: this.#id, id, refused, note });
    const session = this.#flight.session();
    if (!session) return answer("Start a flight first.");
    const { truth, timeSec } = session.state;
    try {
      await session.reposition(this.#reposition(change, truth.position));
    } catch (error) {
      if (!(error instanceof RepositionRefused)) console.error(error);
      return answer(error instanceof Error ? error.message : String(error));
    }
    if ("position" in change || "altitudeFtMsl" in change) {
      this.#trail.break(truth.position, truth.altitude, timeSec);
      const after = session.state;
      this.#trail.record(after.truth.position, after.truth.altitude, after.timeSec);
    }
    this.#reportAircraft(this.#reportedAt);
    const { engaged, lateral } = session.autopilot.annunciations;
    answer(null, "headingMagDeg" in change && engaged && lateral !== "ROL" ? `The autopilot is on, and turns back to its ${lateral === "HDG" ? "heading bug" : "course"}.` : null);
  }

  #reposition(change: Change, at: LatLon): Reposition {
    if ("position" in change) return change;
    if ("headingMagDeg" in change) return { headingTrue: degTrue(change.headingMagDeg + this.#flight.variationAt(at)) };
    return "altitudeFtMsl" in change ? { altitude: feetMsl(change.altitudeFtMsl) } : change;
  }

  #reportAircraft(nowMs: number): void {
    this.#reportedAt = nowMs;
    const session = this.#flight.session();
    let aircraft: Extract<Report, { kind: "aircraft" }>["aircraft"] = null;
    if (session) {
      const { sensors, truth } = session.state;
      aircraft = {
        status: session.status, position: truth.position, headingTrueDeg: sensors.headingTrue, variationEastDeg: this.#flight.variationAt(truth.position),
        altitudeFtMsl: truth.altitude, groundSpeedKt: truth.groundSpeedKt, onGround: truth.wheelsOnGround,
      };
    }
    this.#send({ kind: "aircraft", from: this.#id, hidden: this.#flight.hidden(), aircraft });
  }

  #clearTrail(): void {
    this.#trail.clear();
    this.#trailVersion++;
  }

  #send(report: Report): void { for (const map of this.#maps) map(report); }
}
