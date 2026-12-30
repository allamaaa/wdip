/** The aircraft on the real ground: standing on every runway, and rolling along a runway that is not level. */
import { describe, expect, it } from "vitest";
import { startRadios } from "../../src/nav/start.ts";
import { requireValue } from "../../src/navdata/index.ts";
import { RunwayFrame } from "../../src/scenery/airport.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session } from "../../src/sim/session.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { angleDifference } from "../../src/units/angles.ts";
import { aircraft, CALM, ground, runtime } from "../../tools/flight/flight.ts";
import { nav } from "../navData.ts";

const world = buildWorld(nav, ground), NOTHING: ReadonlySet<Action> = new Set(), BRAKES: ReadonlySet<Action> = new Set(["brakes"]);
const ends = [...nav.airports.values()].flatMap((a) => a.runways.flatMap(({ ends: [x, y] }) => [[x, y], [y, x]] as const)).map(([from, to]) =>
  [from.key, new RunwayFrame(requireValue(from.landingThreshold, "threshold"), requireValue(to.landingThreshold, "threshold"))] as const);
const place = (frame: RunwayFrame): Promise<Session> => {
  const position = frame.place(0, 100);
  return Session.begin(runtime, aircraft, { kind: "ground", position, headingTrue: frame.bearing }, CALM, world, startRadios(world.stations, position, null), 1);
};

describe("on the ground", () => {
  it.each(ends)("%s: stands still on its wheels", async (_, frame) => {
    const s = await place(frame), before = s.state.truth;
    for (let i = 0; i < 240; i++) s.step(BRAKES);
    const { truth } = s.state;
    expect(s.status).toBe("running");
    expect(truth.wheelsOnGround).toBe(true);
    expect(Math.abs(truth.altitude - before.altitude)).toBeLessThan(0.1);
    expect(truth.altitude - ground.elevation(truth.position)).toBeCloseTo(truth.heightAboveGround, 1);
    s.end();
  });

  it("follows the ground during a takeoff roll", async () => {
    // KFAR 09/27 has the steepest pavement of both airports.
    const frame = ends.find(([key]) => key === "runway:KFAR/09")![1], s = await place(frame), standing = s.state.truth.heightAboveGround;
    s.controls.set({ throttle: 1 });
    const heights: number[] = [], elevations: number[] = [];
    while (s.state.truth.calibratedKt < 45 && s.state.timeSec < 60) {
      const off = angleDifference(s.state.sensors.headingTrue, frame.bearing);
      s.step(off > 0.3 ? new Set<Action>(["rudderLeft"]) : off < -0.3 ? new Set<Action>(["rudderRight"]) : NOTHING);
      heights.push(s.state.truth.heightAboveGround - standing);
      elevations.push(ground.elevation(s.state.truth.position));
    }
    expect(s.status).toBe("running");
    expect(s.state.truth.calibratedKt).toBeGreaterThan(45);
    expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThan(0.2);
    // The landing gear springs give a little, and lift carries some of the weight.
    expect(Math.max(...heights.map(Math.abs))).toBeLessThan(0.4);
    s.end();
  });
});

it("draws the aircraft between two steps, without jumps", async () => {
  const s = await Session.begin(runtime, aircraft, { kind: "air", position: ends[0]![1].place(0, 0), headingTrue: ends[0]![1].bearing, altitude: 3000 as never, calibratedKt: 100 }, CALM, world,
    startRadios(world.stations, ends[0]![1].place(0, 0), null), 1);
  // Pictures at 144 Hz against steps at 120 Hz: whole steps would sometimes repeat a picture.
  let last = s.drawn(), smallest = Infinity, largest = 0;
  for (let i = 0; i < 288; i++) {
    s.advance(1 / 144, NOTHING);
    const now = s.drawn();
    if (i > 2) { smallest = Math.min(smallest, now.timeSec - last.timeSec); largest = Math.max(largest, now.timeSec - last.timeSec); }
    last = now;
  }
  expect(smallest).toBeCloseTo(1 / 144, 6);
  expect(largest).toBeCloseTo(1 / 144, 6);
  s.setPaused(true);
  const paused = s.drawn();
  s.setPaused(false);
  expect(s.drawn()).toEqual(paused);
});
