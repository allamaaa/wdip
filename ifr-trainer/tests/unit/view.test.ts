import { describe, expect, it } from "vitest";
import { geodesicDirect, geodesicInverse } from "../../src/geo/geodesy.ts";
import { RunwayFrame } from "../../src/scenery/airport.ts";
import { degTrue } from "../../src/units/angles.ts";
import { meters, METERS_PER_FOOT } from "../../src/units/quantity.ts";
import { aim } from "../../src/view/airportMesh.ts";
import { SceneFrame, subtract, type Vec3 } from "../../src/view/frame.ts";
import { fieldOfView } from "../../src/view/worldView.ts";

const origin = { latDeg: 47.44, lonDeg: -97.02 }, scene = new SceneFrame(origin), far = { latDeg: 48.1, lonDeg: -96.2 };
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const close = (a: Vec3, b: Vec3, digits = 6): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const pose = { position: origin, heightM: 300, headingTrueDeg: 0, pitchDeg: 0, rollDeg: 0 };

describe("scene coordinates", () => {
  it("are x east, y up and z south", () => {
    close(scene.point(origin, 300), [0, 300, 0]);
    const east = scene.point(geodesicDirect(origin, degTrue(90), meters(1000)), 0), north = scene.point(geodesicDirect(origin, degTrue(0), meters(1000)), 0);
    close(east, [1000, -0.078, 0], 1);
    close(north, [0, -0.078, -1000], 1);
  });
  it("curve down with the earth", () => {
    // 50 km away the surface is d²/2R = 196 m below the plane.
    expect(scene.point(geodesicDirect(origin, degTrue(35), meters(50_000)), 0)[1]).toBeCloseTo(-(50_000 ** 2) / (2 * 6_371_000), -0.5);
  });
});

describe("attitude", () => {
  it("turns nose, wings and roof as a pilot sees them", () => {
    const level = scene.attitude(pose);
    close(level.forward, [0, 0, -1]);
    close(level.right, [1, 0, 0]);
    close(level.up, [0, 1, 0]);
    close(scene.attitude({ ...pose, headingTrueDeg: 90 }).forward, [1, 0, 0]);
    expect(scene.attitude({ ...pose, pitchDeg: 10 }).forward[1]).toBeCloseTo(Math.sin(Math.PI / 18), 6);
    // Right bank: the right wing goes down, and the roof leans to the right.
    const banked = scene.attitude({ ...pose, rollDeg: 30 });
    expect(banked.right[1]).toBeCloseTo(-0.5, 6);
    expect(banked.up[0]).toBeCloseTo(0.5, 6);
  });
  it("keeps the three axes square, wherever the aircraft is", () => {
    for (const p of [pose, { ...pose, position: far, headingTrueDeg: 217, pitchDeg: -23, rollDeg: 71 }]) {
      const { forward, right, up } = scene.attitude(p);
      for (const [a, b, value] of [[forward, forward, 1], [right, right, 1], [up, up, 1], [forward, right, 0], [forward, up, 0], [right, up, 0]] as const) expect(dot(a, b)).toBeCloseTo(value, 9);
      expect(dot(right, [forward[1] * up[2] - forward[2] * up[1], forward[2] * up[0] - forward[0] * up[2], forward[0] * up[1] - forward[1] * up[0]])).toBeCloseTo(1, 9);
    }
  });
  it("points at a place in the direction of its true bearing", () => {
    const there = geodesicDirect(far, degTrue(217), meters(3000)), line = subtract(scene.point(there, 0), scene.point(far, 0)), { forward, right } = scene.axes(far, 217);
    expect(dot(line, right)).toBeCloseTo(0, 1);
    expect(dot(line, forward)).toBeCloseTo(3000, 0);
  });
});

describe("runway frame", () => {
  const to = geodesicDirect(origin, degTrue(174), meters(2800)), frame = new RunwayFrame(origin, to);
  it("measures feet along and beside the runway", () => {
    expect(frame.lengthFt).toBeCloseTo(2800 / METERS_PER_FOOT, 3);
    for (const [right, up] of [[0, 5000], [-200, 1000], [85, 9000], [28, -2400]] as const) {
      const { distance, initialBearing } = geodesicInverse(origin, frame.place(right, up));
      expect(distance / METERS_PER_FOOT).toBeCloseTo(Math.hypot(right, up), 0);
      const off = initialBearing - 174 - Math.atan2(right, up) * 180 / Math.PI;
      expect(Math.abs(off - Math.round(off / 360) * 360)).toBeLessThan(0.02);
    }
  });
  it("aims lights at the approach, outward and up", () => {
    const { forward, right, up } = scene.axes(origin, 174), light = { right: 90, toeOutDeg: 15, aimUpDeg: 10 };
    const straight = aim(scene, origin, 174, { ...light, toeOutDeg: 0, aimUpDeg: 0 }), turned = aim(scene, origin, 174, light);
    expect(dot(straight, forward)).toBeCloseTo(-1, 9);
    expect(dot(turned, right)).toBeCloseTo(Math.sin(Math.PI / 12) * Math.cos(Math.PI / 18), 6);
    expect(dot(turned, up)).toBeCloseTo(Math.sin(Math.PI / 18), 6);
    expect(dot(aim(scene, origin, 174, { ...light, right: -90 }), right)).toBeLessThan(0);
  });
});

it("shows 75 degrees across, and never less than 30 up and down", () => {
  expect(fieldOfView(2)).toMatchObject({ wide: expect.closeTo(75, 6) as number });
  expect(fieldOfView(5).high).toBe(30);
  expect(fieldOfView(5).wide).toBeGreaterThan(100);
  expect(fieldOfView(0.6).high).toBeCloseTo(75, 6);
});
