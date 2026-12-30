/**
 * Coordinates of the outside view: meters, x east, y up and z south, on the plane that touches the earth at the middle of the region.
 * The earth curves away below that plane, as it does in reality. Objects keep their vertices relative to their own origin, because the
 * graphics card calculates with 7 digits only.
 */
import { toEnu, type LatLon } from "../geo/geodesy.ts";
import { DEG } from "../units/angles.ts";

export type Vec3 = readonly [x: number, y: number, z: number];

export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalized = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const sum = (...parts: readonly (readonly [Vec3, number])[]): Vec3 =>
  [0, 1, 2].map((i) => parts.reduce((total, [v, factor]) => total + v[i]! * factor, 0)) as unknown as Vec3;

/** Where the aircraft is and how it is turned. */
export interface Pose {
  readonly position: LatLon;
  /** Meters above mean sea level. */
  readonly heightM: number;
  readonly headingTrueDeg: number;
  readonly pitchDeg: number;
  readonly rollDeg: number;
}

/** Directions in scene coordinates. */
export interface Axes { readonly forward: Vec3; readonly right: Vec3; readonly up: Vec3 }

export class SceneFrame {
  readonly #origin: LatLon;

  constructor(origin: LatLon) {
    this.#origin = origin;
  }

  point(at: LatLon, heightM: number): Vec3 {
    const { eastM, northM, upM } = toEnu(this.#origin, 0, at, heightM);
    return [eastM, upM, -northM];
  }

  /** Directions at a place: level toward a true bearing, level to the right of it, and straight up. */
  axes(at: LatLon, bearingTrueDeg: number): Axes {
    const here = this.point(at, 0), up = normalized(subtract(this.point(at, 1000), here));
    const east = normalized(subtract(this.point({ latDeg: at.latDeg, lonDeg: at.lonDeg + 0.001 }, 0), this.point({ latDeg: at.latDeg, lonDeg: at.lonDeg - 0.001 }, 0)));
    const north = cross(up, east), [sin, cos] = [Math.sin(bearingTrueDeg * DEG), Math.cos(bearingTrueDeg * DEG)];
    return { forward: sum([east, sin], [north, cos]), right: sum([east, cos], [north, -sin]), up };
  }

  /** Directions of the aircraft: its nose, its right wing, and its roof. */
  attitude({ position, headingTrueDeg, pitchDeg, rollDeg }: Pose): Axes {
    const level = this.axes(position, headingTrueDeg), [sinP, cosP] = [Math.sin(pitchDeg * DEG), Math.cos(pitchDeg * DEG)], [sinR, cosR] = [Math.sin(rollDeg * DEG), Math.cos(rollDeg * DEG)];
    const roof = sum([level.up, cosP], [level.forward, -sinP]);
    return { forward: sum([level.forward, cosP], [level.up, sinP]), right: sum([level.right, cosR], [roof, -sinR]), up: sum([roof, cosR], [level.right, sinR]) };
  }
}
