/**
 * Where the pilot's eye is and where it looks. Cockpit axes: millimeters from the eye of a pilot who sits and looks straight ahead,
 * x to the right, y up and z to the rear.
 */
import { DEG } from "../units/angles.ts";
import { AREAS, edges, type AreaName, type Rect, type Sight } from "./layout.ts";

export type Point = readonly [x: number, y: number, z: number];
export interface Viewport { readonly width: number; readonly height: number }
export interface Camera {
  readonly at: Point;
  /** To the right. */
  readonly yawDeg: number;
  /** Up. */
  readonly pitchDeg: number;
  /** Angle of view from the lower to the upper edge of the picture. */
  readonly highDeg: number;
}

/** The upper edge of the instruments, straight ahead of the pilot. The panel leans forward, so that it faces the eye. */
export const PANEL_AT: Point = [0, -95, -580];
export const PANEL_TILT_DEG = 8;
const TILT = PANEL_TILT_DEG * DEG;

/** A point on the panel, at this height above its face, in cockpit axes. */
export const onPanel = (x: number, y: number, height = 0): Point =>
  [PANEL_AT[0] + x, PANEL_AT[1] - y * Math.cos(TILT) + height * Math.sin(TILT), PANEL_AT[2] + y * Math.sin(TILT) + height * Math.cos(TILT)];
/** The reverse of {@link onPanel}: x, y and the height above the face. */
function toPanel([x, y, z]: Point): Point {
  const up = y - PANEL_AT[1], aft = z - PANEL_AT[2];
  return [x - PANEL_AT[0], -up * Math.cos(TILT) + aft * Math.sin(TILT), up * Math.sin(TILT) + aft * Math.cos(TILT)];
}

// --- Views -------------------------------------------------------------------------------------------------------------

export type ViewName = "pilot" | AreaName;
const PILOT = { highDeg: 45.5, tallestDeg: 80, yawDeg: 8 };
const angleTo = (x: number): number => Math.atan2(x, -onPanel(x, edges(AREAS.panel).bottom)[2]) / DEG;
/** Directions to the ends of the panel, and of the round instruments. */
const LEFT_DEG = angleTo(edges(AREAS.panel).left) - 1, RIGHT_DEG = angleTo(edges(AREAS.panel).right) + 1, INSTRUMENTS_RIGHT_DEG = angleTo(edges(AREAS.instruments).right) + 1;
/** Views of the panel are taken from straight in front, through a longer lens: little perspective, so everything is easy to read. */
const FRONT_HIGH_DEG = 30;
/** The eye goes no farther back than this, where the seat is. A high picture gets a wider lens instead. */
const FARTHEST_MM = 620;
/** Largest turns of the head, measured from straight ahead. */
const TURN_LIMITS_DEG = { side: 130, up: 60, down: -80 };
const MAX_ZOOM = 4;
const TRANSITION_SEC = 0.3;
/** Speed of the look keys: turning the head, or moving along the panel. */
const TURN_DEG_SEC = 70, MOVE_MM_SEC = 260;

const tan = (deg: number): number => Math.tan(deg * DEG), atan = (v: number): number => Math.atan(v) / DEG;
const within = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** What a seated pilot sees without moving: the whole panel if the picture is wide enough, else all the round instruments. */
function pilotView({ width, height }: Viewport): Camera {
  const aspect = width / height, half = (INSTRUMENTS_RIGHT_DEG - LEFT_DEG) / 2;
  const highDeg = within(2 * atan(tan(half) / aspect), PILOT.highDeg, PILOT.tallestDeg), halfWide = atan(tan(highDeg / 2) * aspect);
  const yawDeg = Math.min(Math.max(PILOT.yawDeg, RIGHT_DEG - halfWide), LEFT_DEG + halfWide), [x, y, z] = onPanel(edges(AREAS.panel).left, edges(AREAS.panel).bottom);
  // The lower left corner of the panel is the nearest, and so the lowest in the picture. It sits just above the lower edge. The rest is for the window.
  const ahead = x * Math.sin(yawDeg * DEG) - z * Math.cos(yawDeg * DEG);
  return { at: [0, 0, 0], yawDeg, pitchDeg: Math.atan2(y, ahead) / DEG - 0.4 + highDeg / 2, highDeg };
}

/** How many pixels a millimeter on the panel gets when this area fills the picture. */
export const areaScale = (area: Rect, { width, height }: Viewport): number => Math.min(width / area.w, height / area.h);
/** Below this scale the whole panel is too small to read, and the views show its parts instead: a gauge has 138 pixels. */
const READABLE_SCALE = 1.6;
export const viewsFor = (viewport: Viewport): readonly ViewName[] =>
  (areaScale(AREAS.panel, viewport) >= READABLE_SCALE ? ["pilot", "panel"] : ["pilot", "instruments", "radios", "levers"]);

const START = { yawDeg: 0, pitchDeg: 0, x: 0, y: 0, zoom: 1 };
export class Head {
  #view: ViewName = "pilot";
  /** What the pilot has changed since the view was chosen. */
  #moved = START;
  #from: Camera | null = null;
  #sinceSec = 0;
  #last: Camera | null = null;

  get view(): ViewName { return this.#view; }
  /** False while the eye is on its way to another view. */
  get settled(): boolean { return this.#from === null; }

  /** Moves to a view, and looks straight at it again. */
  select(view: ViewName): void {
    this.#view = view;
    this.#moved = START;
    this.#from = this.#last;
    this.#sinceSec = 0;
  }

  /** The next view that suits the picture. */
  next(viewport: Viewport): void {
    const views = viewsFor(viewport);
    this.select(views[(views.indexOf(this.#view) + 1) % views.length]!);
  }

  /** The picture follows the hand, as if it were pulled. Distances in pixels, to the right and down. */
  drag(right: number, down: number, viewport: Viewport): void {
    const { highDeg } = this.#target(viewport);
    if (this.#view === "pilot") this.#turn(-right * highDeg / viewport.height, down * highDeg / viewport.height, viewport);
    else {
      const scale = areaScale(AREAS[this.#view], viewport) * this.#moved.zoom;
      this.#move(-right / scale, -down / scale);
    }
  }

  /** For keys: the head turns, or moves along the panel. */
  look(right: number, up: number, dtSec: number, viewport: Viewport): void {
    if (!right && !up) return;
    if (this.#view === "pilot") this.#turn(right * TURN_DEG_SEC * dtSec, up * TURN_DEG_SEC * dtSec, viewport);
    else this.#move(right * MOVE_MM_SEC * dtSec, -up * MOVE_MM_SEC * dtSec);
  }

  zoomBy(factor: number): void {
    this.#moved = { ...this.#moved, zoom: within(this.#moved.zoom * factor, 1, MAX_ZOOM) };
  }

  camera(dtSec: number, viewport: Viewport): Camera {
    // The picture can change its shape, and then has other views.
    if (!viewsFor(viewport).includes(this.#view)) this.select(this.#view === "panel" ? "instruments" : "panel");
    const to = this.#target(viewport), from = this.#from;
    this.#sinceSec += dtSec;
    const t = this.#sinceSec / TRANSITION_SEC;
    if (!from || t >= 1) {
      this.#from = null;
      return (this.#last = to);
    }
    const part = t * t * (3 - 2 * t), mix = (a: number, b: number): number => a + (b - a) * part;
    return (this.#last = {
      at: [mix(from.at[0], to.at[0]), mix(from.at[1], to.at[1]), mix(from.at[2], to.at[2])],
      yawDeg: mix(from.yawDeg, to.yawDeg), pitchDeg: mix(from.pitchDeg, to.pitchDeg), highDeg: mix(from.highDeg, to.highDeg),
    });
  }

  #turn(right: number, up: number, viewport: Viewport): void {
    const { yawDeg, pitchDeg } = pilotView(viewport), { side } = TURN_LIMITS_DEG, m = this.#moved;
    this.#moved = {
      ...m, yawDeg: within(m.yawDeg + right, -side - yawDeg, side - yawDeg),
      pitchDeg: within(m.pitchDeg + up, TURN_LIMITS_DEG.down - pitchDeg, TURN_LIMITS_DEG.up - pitchDeg),
    };
  }

  /** The middle of the picture stays on the panel. */
  #move(x: number, y: number): void {
    if (this.#view === "pilot") return;
    const area = AREAS[this.#view], whole = edges(AREAS.panel), m = this.#moved;
    this.#moved = { ...m, x: within(m.x + x, whole.left - area.x, whole.right - area.x), y: within(m.y + y, whole.top - area.y, whole.bottom - area.y) };
  }

  #target(viewport: Viewport): Camera {
    const m = this.#moved;
    if (this.#view === "pilot") {
      const v = pilotView(viewport);
      return { ...v, yawDeg: v.yawDeg + m.yawDeg, pitchDeg: v.pitchDeg + m.pitchDeg, highDeg: 2 * atan(tan(v.highDeg / 2) / m.zoom) };
    }
    const area = AREAS[this.#view], half = viewport.height / (areaScale(area, viewport) * m.zoom) / 2, distance = Math.min(FARTHEST_MM, half / tan(FRONT_HIGH_DEG / 2));
    return { at: onPanel(area.x + m.x, area.y + m.y, distance), yawDeg: 0, pitchDeg: -PANEL_TILT_DEG, highDeg: 2 * atan(half / distance) };
  }
}

// --- From the picture to the panel and back ------------------------------------------------------------------------------

function axes({ yawDeg, pitchDeg }: Camera): { readonly right: Point; readonly up: Point; readonly forward: Point } {
  const [sinY, cosY] = [Math.sin(yawDeg * DEG), Math.cos(yawDeg * DEG)], [sinP, cosP] = [Math.sin(pitchDeg * DEG), Math.cos(pitchDeg * DEG)];
  return { right: [cosY, 0, sinY], up: [-sinY * sinP, cosP, cosY * sinP], forward: [sinY * cosP, sinP, -cosY * cosP] };
}

/** Pixels from the upper left corner of the picture, and the pixels per millimeter there. Null behind the eye. */
export function project(camera: Camera, { width, height }: Viewport, point: Point): { readonly x: number; readonly y: number; readonly scale: number } | null {
  const { right, up, forward } = axes(camera), line = [0, 1, 2].map((i) => point[i]! - camera.at[i]!), along = (a: Point): number => a[0] * line[0]! + a[1] * line[1]! + a[2] * line[2]!;
  const depth = along(forward);
  if (depth <= 0) return null;
  const scale = height / 2 / tan(camera.highDeg / 2) / depth;
  return { x: width / 2 + along(right) * scale, y: height / 2 - along(up) * scale, scale };
}

/** The line of sight through a pixel of the picture. */
export function sight(camera: Camera, { width, height }: Viewport, px: number, py: number): Sight {
  const { right, up, forward } = axes(camera), unit = tan(camera.highDeg / 2) / (height / 2), x = (px - width / 2) * unit, y = (height / 2 - py) * unit;
  const ahead = [0, 1, 2].map((i) => camera.at[i]! + (forward[i]! + right[i]! * x + up[i]! * y) * 1000) as unknown as Point;
  return { from: toPanel(camera.at), to: toPanel(ahead) };
}
