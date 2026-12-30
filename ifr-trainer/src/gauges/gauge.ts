/**
 * Round instruments, drawn on a canvas. Drawing uses a coordinate system with its origin at the center of the dial and a radius
 * of 100, and does not depend on the page: the 2D panel and the 3D cockpit show the same pictures.
 */
export type Context = CanvasRenderingContext2D;

export interface Dial<T> {
  /** The parts that never move. Drawn once per size. */
  face(ctx: Context): void;
  /** The parts that move, below the glass. */
  hands(ctx: Context, value: T): void;
  /** Numbers and words that decide how the hands look. A change of a number by less than 1 cannot be seen. */
  shows(value: T): readonly (number | string | null)[];
}

/** Height of the numbers on a scale, for a dial with a radius of 100. The small cases have larger ones. */
export const NUMERALS = 17, SMALL_NUMERALS = 19;
export const WHITE = "#f2f2ee", BLACK = "#0d0e0f", ORANGE = "#ff9a2e", GREEN = "#2fa84f", YELLOW = "#f0c52b", RED = "#dc3a2f";
/** Everything that the autopilot commands: flight director bars and heading bug. */
export const MAGENTA = "#ff5cf0";
const FONT = "\"B612\", \"DejaVu Sans\", Verdana, sans-serif";

/** Angle 0 is up, and angles grow clockwise, as on a compass card. */
export const point = (deg: number, radius: number): [number, number] =>
  [Math.sin((deg * Math.PI) / 180) * radius, -Math.cos((deg * Math.PI) / 180) * radius];

export function text(ctx: Context, s: string, x: number, y: number, size: number, color = WHITE, weight = 400): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(s, x, y);
}

export function tick(ctx: Context, deg: number, from: number, to: number, width: number, color = WHITE): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(...point(deg, from));
  ctx.lineTo(...point(deg, to));
  ctx.stroke();
}

export function arc(ctx: Context, fromDeg: number, toDeg: number, radius: number, width: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(0, 0, radius, ((fromDeg - 90) * Math.PI) / 180, ((toDeg - 90) * Math.PI) / 180);
  ctx.stroke();
}

export function polygon(ctx: Context, points: readonly (readonly [number, number])[], color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

export function disc(ctx: Context, radius: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
}

export function rotated(ctx: Context, deg: number, draw: () => void): void {
  ctx.save();
  ctx.rotate((deg * Math.PI) / 180);
  draw();
  ctx.restore();
}

/** A pointer from a short tail to its tip, with a hub. */
export function needle(ctx: Context, deg: number, length: number, width: number, color = WHITE): void {
  rotated(ctx, deg, () => polygon(ctx, [[-width / 2, 18], [width / 2, 18], [width / 2, -length + width * 1.6], [0, -length], [-width / 2, -length + width * 1.6]], color));
}

/** Piecewise linear scale through points of [value, angle]. Values outside stop at the ends. */
export function scale(points: readonly (readonly [number, number])[]): (value: number) => number {
  return (value) => {
    const first = points[0]!, last = points.at(-1)!;
    if (value <= first[0]) return first[1];
    if (value >= last[0]) return last[1];
    const i = points.findIndex(([v]) => v >= value);
    const [v1, a1] = points[i]!, [v0, a0] = points[i - 1]!;
    return a0 + ((a1 - a0) * (value - v0)) / (v1 - v0);
  };
}

/** The picture of one instrument. It is drawn again only when something in it has visibly moved. */
export class DialPicture<T> {
  readonly canvas: HTMLCanvasElement;
  readonly #dial: Dial<T>;
  #face: HTMLCanvasElement | null = null;
  #shown = "";

  constructor(dial: Dial<T>, canvas = document.createElement("canvas")) {
    this.canvas = canvas;
    this.#dial = dial;
  }

  /** @param pixels width and height. @returns whether the picture has changed. */
  draw(value: T, pixels: number): boolean {
    if (pixels === 0) return false;
    const shows = `${pixels}|${this.#dial.shows(value).map((v) => (typeof v === "number" ? Math.round(v) : v)).join("|")}`;
    if (shows === this.#shown) return false;
    this.#shown = shows;
    if (this.#face?.width !== pixels) {
      this.canvas.width = this.canvas.height = pixels;
      this.#face = document.createElement("canvas");
      this.#face.width = this.#face.height = pixels;
      const face = DialPicture.#context(this.#face);
      disc(face, 100, "#26292c");
      disc(face, 96, BLACK);
      this.#dial.face(face);
    }
    const ctx = DialPicture.#context(this.canvas);
    ctx.drawImage(this.#face, -100, -100, 200, 200);
    this.#dial.hands(ctx, value);
    return true;
  }

  static #context(canvas: HTMLCanvasElement): Context {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("this browser cannot draw on a canvas");
    const half = canvas.width / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(half / 100, 0, 0, half / 100, half, half);
    return ctx;
  }
}

/** An instrument on the page, as large as the page makes it. */
export class Gauge<T> {
  readonly #picture: DialPicture<T>;

  constructor(canvas: HTMLCanvasElement, dial: Dial<T>) {
    this.#picture = new DialPicture(dial, canvas);
  }

  draw(value: T): void {
    this.#picture.draw(value, Math.round(this.#picture.canvas.clientWidth * devicePixelRatio));
  }
}
