import { expect, test } from "vitest";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session } from "../../src/sim/session.ts";
import type { Start } from "../../src/sim/flightModel.ts";
import { startRadios } from "../../src/nav/start.ts";
import { variationEast } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { aircraft, CALM, inAir, runtime } from "../../tools/flight/flight.ts";
import { stations } from "../navData.ts";

const begin = (start: Start = inAir(3000, 100)): Promise<Session> => Session.begin(runtime, aircraft, start, { ...CALM, turbulence: "light" },
  { variationAt: () => variationEast(2.8), stations, groundAt: () => feetMsl(0), covers: () => true }, startRadios(stations, start.position, "IGFK"), 5);
const keys = (...actions: Action[]): ReadonlySet<Action> => new Set(actions);

test("the flight does not depend on the frame rate", async () => {
  const [slow, fast, uneven] = await Promise.all([begin(), begin(), begin()]);
  const fly = (s: Session, frames: number[]): void => { for (const f of frames) s.advance(f, keys("rollRight")); };
  // One second, plus a hair so that rounding cannot hold back the last step.
  fly(slow, [...Array<number>(30).fill(1 / 30), 1e-6]);
  fly(fast, [...Array<number>(144).fill(1 / 144), 1e-6]);
  fly(uneven, [...Array<number>(20).fill(0).flatMap(() => [0.013, 0.037]), 1e-6]);
  expect(slow.state.timeSec).toBeCloseTo(fast.state.timeSec, 9);
  expect(fast.state).toEqual(slow.state);
  expect(uneven.state).toEqual(slow.state);
  expect(fast.instruments()).toEqual(slow.instruments());
});

test("a long stall of the browser slows the flight instead of jumping ahead", async () => {
  const s = await begin();
  const before = s.state.timeSec;
  s.advance(30, keys());
  expect(s.state.timeSec - before).toBeLessThanOrEqual(0.1 + 1e-9);
});

test("nothing moves while paused, and no time is caught up afterwards", async () => {
  const s = await begin();
  s.setPaused(true);
  const before = s.state;
  s.advance(0.05, keys("noseUp"));
  expect(s.state).toBe(before);
  expect(s.controls.current.yokePitch).toBe(0);
  s.setPaused(false);
  s.advance(1 / 120 + 1e-9, keys());
  expect(s.state.timeSec - before.timeSec).toBeCloseTo(1 / 120, 9);
});

test("flying into the ground ends the flight, and it cannot be resumed", async () => {
  const s = await begin(inAir(400, 110));
  for (let i = 0; i < 60 * 120 && s.status === "running"; i++) s.step(keys("throttleUp", ...(s.state.sensors.pitchDeg > -12 ? ["noseDown" as const] : [])));
  expect(s.status).toBe("crashed");
  s.setPaused(false);
  expect(s.status).toBe("crashed");
});

test("a gentle touchdown is a landing", async () => {
  const s = await begin(inAir(60, 65));
  s.controls.set({ throttle: 0.25 });
  // Holds a slow descent with the yoke, as a pilot would, then flares.
  for (let i = 0; i < 90 * 120 && s.status === "running" && !s.state.truth.wheelsOnGround; i++) {
    const { heightAboveGround, verticalSpeedFpm } = s.state.truth, wanted = heightAboveGround > 15 ? -300 : -120;
    s.step(keys(...(verticalSpeedFpm < wanted ? ["noseUp" as const] : []), ...(s.state.sensors.rollDeg > 1 ? ["rollLeft" as const] : s.state.sensors.rollDeg < -1 ? ["rollRight" as const] : [])));
  }
  expect(s.state.truth.wheelsOnGround).toBe(true);
  expect(s.status).toBe("running");
});
