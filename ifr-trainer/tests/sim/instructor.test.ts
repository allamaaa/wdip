/** The instructor's map with a real flight: many random changes, through the same messages that pass between the windows. */
import { describe, expect, it } from "vitest";
import { geodesicInverse, latLon } from "../../src/geo/geodesy.ts";
import { InstructorClient } from "../../src/instructor/client.ts";
import { InstructorHost } from "../../src/instructor/host.ts";
import { reportSchema, requestSchema, type Change } from "../../src/instructor/messages.ts";
import { startRadios } from "../../src/nav/start.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session } from "../../src/sim/session.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { angleDifference, degTrue, trueToMagnetic, variationEast } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { aircraft, CALM, ground, runtime } from "../../tools/flight/flight.ts";
import { nav } from "../navData.ts";

const world = buildWorld(nav, ground), START = latLon(47.6, -97.2), HELD: readonly ReadonlySet<Action>[] = [new Set(), new Set(["rollLeft"]), new Set(["noseUp"]), new Set(["throttleDown"])];

/** The same numbers in every run. */
function random(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1_103_515_245 + 12_345) % 2 ** 31; return s / 2 ** 31; };
}

describe("many random changes in one flight", () => {
  it.each([1, 2, 3])("seed %i: each is carried out exactly or refused, and the flight goes on", async (seed) => {
    const next = random(seed), between = (a: number, b: number): number => a + (b - a) * next();
    const session = await Session.begin(runtime, aircraft, { kind: "air", position: START, headingTrue: degTrue(0), altitude: feetMsl(4000), calibratedKt: 100 },
      { ...CALM, windFromTrue: degTrue(250), windKt: 20, turbulence: "moderate" }, world, startRadios(world.stations, START, "IGFK"), seed);
    let now = 0, refusals = 0, moves = 0;
    const host = new InstructorHost("S", { session: () => session, setPaused: () => {}, variationAt: world.variationAt, hidden: () => false });
    const map = new InstructorClient((request) => host.receive(requestSchema.parse(structuredClone(request)), now));
    host.connect((report) => map.receive(reportSchema.parse(structuredClone(report)), now));
    const fly = (seconds: number, held: ReadonlySet<Action>): void => {
      for (let i = 0; i < seconds * 60; i++) { session.step(held); session.step(held); now += 1000 / 60; host.update(now); map.update(now); }
    };
    fly(2, HELD[0]!);
    for (let i = 0; i < 40; i++) {
      const kind = Math.floor(next() * 4);
      const change: Change = kind === 0 ? { position: latLon(between(46.3, 48.6), between(-98.1, -95.9)) } : kind === 1 ? { headingMagDeg: Math.floor(between(0, 361)) }
        : kind === 2 ? { altitudeFtMsl: next() < 0.2 ? 700 : between(4500, 10_500) } : { groundSpeedKt: between(30, 170) };
      const before = session.state, { refused } = await map.change(change), after = map.aircraft!;
      if (refused !== null) {
        refusals++;
        expect(session.state).toEqual(before);
      } else if ("position" in change) {
        moves++;
        expect(after.position.latDeg).toBeCloseTo(change.position.latDeg, 6);
        expect(after.position.lonDeg).toBeCloseTo(change.position.lonDeg, 6);
        expect(after.altitudeFtMsl).toBeCloseTo(before.truth.altitude, 1);
      } else if ("headingMagDeg" in change) {
        expect(Math.abs(angleDifference(trueToMagnetic(degTrue(after.headingTrueDeg), variationEast(after.variationEastDeg)), change.headingMagDeg as never))).toBeLessThan(0.01);
      } else if ("altitudeFtMsl" in change) expect(after.altitudeFtMsl).toBeCloseTo(change.altitudeFtMsl, 1);
      else expect(after.groundSpeedKt).toBeCloseTo(change.groundSpeedKt, 1);
      // Short inputs, and no low altitudes above: nobody recovers from a stall or a descent here, and the aircraft would strike the ground, as it should.
      fly(0.3, HELD[Math.floor(next() * HELD.length)]!);
      fly(2.7, HELD[0]!);
      expect(session.status).toBe("running");
      for (const value of Object.values(session.state.sensors)) if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
    }
    // Both kinds of answer came often enough to say something.
    expect(refusals).toBeGreaterThan(2);
    expect(moves).toBeGreaterThan(2);
    // No line of the track is longer than the aircraft can fly in the time between two points.
    fly(2, HELD[0]!);
    const { trail } = map;
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1]!, b = trail[i]!;
      if (!b.start) expect(geodesicInverse(latLon(a.latDeg, a.lonDeg), latLon(b.latDeg, b.lonDeg)).distance / Math.max(0.01, b.timeSec - a.timeSec)).toBeLessThan(120);
    }
    expect(trail.filter((p) => p.start).length).toBeGreaterThan(moves);
    session.end();
  });
});
