import { HandSpeed } from "../../src/app/knob.ts";
import { describe, expect, test } from "vitest";
import { ACTIONS, assignKey, DEFAULT_KEYS, keyLabel, parseKeyMap } from "../../src/app/keys.ts";
import { scale } from "../../src/gauges/gauge.ts";
import type { Controls } from "../../src/sim/flightModel.ts";
import { PilotControls, type Action } from "../../src/sim/pilotControls.ts";

const neutral: Controls = { yokePitch: 0, yokeRoll: 0, rudder: 0, throttle: 0.5, mixture: 1, flapsDeg: 0, pitchTrim: 0, brakes: 0 };
const hold = (c: PilotControls, seconds: number, ...actions: Action[]): Controls => {
  for (let i = 0; i < Math.round(seconds * 120); i++) c.update(new Set(actions), 1 / 120);
  return c.current;
};

describe("yoke, rudder and brakes", () => {
  test("move smoothly while a key is held, stop at the limit, and return to the center", () => {
    const c = new PilotControls(neutral);
    expect(hold(c, 0.1, "noseUp", "rollLeft", "rudderRight")).toMatchObject({ yokePitch: expect.closeTo(0.05, 6), yokeRoll: expect.closeTo(-0.08, 6), rudder: expect.closeTo(0.08, 6) });
    expect(hold(c, 5, "noseUp", "rollLeft", "rudderRight", "brakes")).toMatchObject({ yokePitch: 1, yokeRoll: -1, rudder: 1, brakes: 1 });
    expect(hold(c, 0.2).yokePitch).toBeCloseTo(0.5, 6);
    expect(hold(c, 1)).toMatchObject({ yokePitch: 0, yokeRoll: 0, rudder: 0, brakes: 0 });
  });
  test("a joystick moves the yoke at once but not in a jump, is fine near the center, and lets it spring back when released", () => {
    const c = new PilotControls(neutral);
    c.stick = { pitch: 0.2, roll: -1 };
    expect(hold(c, 1 / 120).yokeRoll).toBeCloseTo(-4 / 120, 6);
    expect(hold(c, 0.5)).toMatchObject({ yokePitch: expect.closeTo(0.0752, 4), yokeRoll: -1 });
    c.stick = null;
    expect(hold(c, 0.5)).toMatchObject({ yokePitch: 0, yokeRoll: 0 });
  });
  test("joystick and rudder button work together, and a tap on the rudder moves it only a little", () => {
    const c = new PilotControls(neutral);
    c.stick = { pitch: 0, roll: 1 };
    expect(hold(c, 0.1, "rudderRight")).toMatchObject({ yokeRoll: expect.closeTo(0.4, 6), rudder: expect.closeTo(0.08, 6) });
    expect(hold(c, 0.1, "rollLeft").yokeRoll).toBeCloseTo(0.8, 6); // the finger on the joystick wins
  });
  test("opposite keys together center the control", () => {
    const c = new PilotControls(neutral);
    hold(c, 1, "rollRight");
    expect(hold(c, 1, "rollRight", "rollLeft").yokeRoll).toBe(0);
  });
  test("no step moves a control by more than its fastest speed", () => {
    const c = new PilotControls(neutral);
    let before = 0;
    for (const action of ["noseUp", "noseDown"] as const) {
      for (let i = 0; i < 300; i++) {
        const now = c.update(new Set([action]), 1 / 120).yokePitch;
        expect(Math.abs(now - before)).toBeLessThanOrEqual(2.5 / 120 + 1e-9);
        before = now;
      }
    }
  });
});

describe("levers", () => {
  test("throttle and trim stay where they are left", () => {
    const c = new PilotControls(neutral);
    expect(hold(c, 1, "throttleUp", "trimNoseUp")).toMatchObject({ throttle: expect.closeTo(0.8, 6), pitchTrim: expect.closeTo(0.04, 6) });
    expect(hold(c, 5)).toMatchObject({ throttle: expect.closeTo(0.8, 6), pitchTrim: expect.closeTo(0.04, 6) });
    expect(hold(c, 10, "throttleDown").throttle).toBe(0);
  });
  test("flaps move one detent at a time and stop at both ends", () => {
    const c = new PilotControls(neutral);
    const seen = [1, 1, 1, 1, -1, -1, -1, -1].map((d) => { c.moveFlaps(d as 1 | -1); return c.current.flapsDeg; });
    expect(seen).toEqual([10, 20, 30, 30, 20, 10, 0, 0]);
  });
});

describe("key map", () => {
  test("defaults are the keys of SPEC.md", () => {
    expect(ACTIONS.map((a) => `${a} ${keyLabel(DEFAULT_KEYS[a])}`)).toEqual([
      "noseDown W", "noseUp S", "rollLeft A", "rollRight D", "rudderLeft Q", "rudderRight E", "throttleUp R", "throttleDown F",
      "flapsUp [", "flapsDown ]", "trimNoseDown T", "trimNoseUp G", "brakes Space", "autopilotDisconnect Z",
      "controlWheelSteering X" /* not in SPEC.md */, "pause P", "map M",
      "view V", "lookLeft Left", "lookRight Right", "lookUp Up", "lookDown Down",
    ]);
  });
  test("a key in use swaps, so every action keeps exactly one key", () => {
    const map = assignKey(DEFAULT_KEYS, "noseUp", "KeyD");
    expect(map).toMatchObject({ noseUp: "KeyD", rollRight: "KeyS" });
    expect(new Set(Object.values(map)).size).toBe(ACTIONS.length);
    expect(assignKey(map, "noseUp", "KeyD")).toEqual(map);
  });
  test("saved keys come back, and damaged ones give the defaults", () => {
    const map = assignKey(DEFAULT_KEYS, "brakes", "KeyB");
    expect(parseKeyMap(JSON.stringify(map))).toEqual(map);
    for (const bad of [null, "", "{", "{}", JSON.stringify({ ...DEFAULT_KEYS, noseUp: "KeyW" }), JSON.stringify({ ...DEFAULT_KEYS, pause: 5 })]) {
      expect(parseKeyMap(bad)).toEqual(DEFAULT_KEYS);
    }
  });
  test("keys saved before the autopilot existed are kept, and the new actions get free keys", () => {
    const { autopilotDisconnect: _a, controlWheelSteering: _b, ...old } = DEFAULT_KEYS;
    expect(parseKeyMap(JSON.stringify(old))).toEqual(DEFAULT_KEYS);
    const map = parseKeyMap(JSON.stringify({ ...old, brakes: "KeyZ" }));
    expect(map).toMatchObject({ brakes: "KeyZ", controlWheelSteering: "KeyX" });
    expect(new Set(Object.values(map)).size).toBe(ACTIONS.length);
  });
});

test("a knob for degrees takes larger steps while the hand is quick, and single ones after a rest", () => {
  const hand = new HandSpeed();
  expect([[1, 1000], [1, 1200], [1, 1230], [-1, 1240], [2, 1260], [1, 1500]].map(([n, ms]) => hand.steps(n!, ms!))).toEqual([1, 1, 2, -5, 10, 1]);
});

test("a dial scale interpolates and stops at its ends", () => {
  const s = scale([[0, 0], [40, 30], [200, 342]]);
  expect([-10, 0, 20, 40, 120, 200, 300].map(s)).toEqual([0, 0, 15, 30, 186, 342, 342]);
});
