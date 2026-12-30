/**
 * Tools for building the cockpit from code: smooth curves, sheets that are cut out along an outline, bodies through a row of sections, and
 * moldings along an edge. Airframe axes: millimeters, x to the right of the plane of symmetry, y up, z to the rear.
 */
import { BufferGeometry, Float32BufferAttribute, LatheGeometry, Matrix4, Quaternion, Vector2, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type P2 = readonly [number, number];
export type P3 = readonly [x: number, y: number, z: number];

export const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
export const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: P3): P3 => { const l = Math.hypot(...a); return l > 1e-12 ? times(a, 1 / l) : [0, 0, 1]; };
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smooth interpolation in a table with rising keys, without overshoot at its ends. */
export function table(points: readonly P2[]): (x: number) => number {
  return (x) => {
    const n = points.length;
    if (x <= points[0]![0]) return points[0]![1];
    if (x >= points[n - 1]![0]) return points[n - 1]![1];
    const i = points.findIndex(([k]) => k > x) - 1, [x0, y0] = points[i]!, [x1, y1] = points[i + 1]!, h = x1 - x0, t = (x - x0) / h;
    const slope = (j: number): number => {
      if (j <= 0 || j >= n - 1) return 0;
      const a = (points[j]![1] - points[j - 1]![1]) / (points[j]![0] - points[j - 1]![0]), b = (points[j + 1]![1] - points[j]![1]) / (points[j + 1]![0] - points[j]![0]);
      return a * b <= 0 ? 0 : 2 * a * b / (a + b);
    };
    const m0 = i === 0 ? (y1 - y0) / h : slope(i), m1 = i === n - 2 ? (y1 - y0) / h : slope(i + 1);
    return y0 * (1 + 2 * t) * (1 - t) ** 2 + m0 * h * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) + m1 * h * t * t * (t - 1);
  };
}

/** A smooth curve through points, with this many steps between two of them. */
export function curve<P extends readonly number[]>(points: readonly P[], steps: number, closed = false): P[] {
  const n = points.length, out: P[] = [], at = (i: number): P => (closed ? points[(i + n) % n]! : points[Math.min(n - 1, Math.max(0, i))]!);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    for (let k = 0; k < steps; k++) {
      const t = k / steps, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      out.push(b.map((_, j) => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * t + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t * t + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t ** 3)) as unknown as P);
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

/** A closed outline with straight sides and round corners. Each corner has its own radius. */
export function rounded(corners: readonly (readonly [x: number, y: number, radius: number])[], steps = 8): P2[] {
  const n = corners.length, out: P2[] = [];
  corners.forEach(([x, y, r], i) => {
    const [a, b] = [corners[(i + n - 1) % n]!, corners[(i + 1) % n]!].map(([px, py]) => { const l = Math.hypot(px - x, py - y); return [(px - x) / l, (py - y) / l, l] as const; }) as [readonly [number, number, number], readonly [number, number, number]];
    const half = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1]))) / 2, back = Math.min(r / Math.tan(half), a[2] * 0.48, b[2] * 0.48);
    if (r <= 0) { out.push([x, y]); return; }
    const from: P2 = [x + a[0] * back, y + a[1] * back], to: P2 = [x + b[0] * back, y + b[1] * back], radius = back * Math.tan(half);
    const mid = Math.hypot(a[0] + b[0], a[1] + b[1]), c: P2 = [x + (a[0] + b[0]) / mid * radius / Math.sin(half), y + (a[1] + b[1]) / mid * radius / Math.sin(half)];
    const start = Math.atan2(from[1] - c[1], from[0] - c[0]);
    let turn = Math.atan2(to[1] - c[1], to[0] - c[0]) - start;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    for (let k = 0; k <= steps; k++) out.push([c[0] + Math.cos(start + turn * k / steps) * radius, c[1] + Math.sin(start + turn * k / steps) * radius]);
  });
  return out;
}

/** Distance to a closed outline: positive inside. */
export function inside(outline: readonly P2[]): (x: number, y: number) => number {
  return (x, y) => {
    let best = Infinity, within = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [ax, ay] = outline[i]!, [bx, by] = outline[j]!, dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
      const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
      best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
      if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) within = !within;
    }
    return (within ? 1 : -1) * Math.sqrt(best);
  };
}

function geometry(points: readonly P3[], triangles: readonly (readonly [number, number, number])[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points.flat(), 3));
  g.setIndex(triangles.flat());
  return g;
}

export interface Sheet {
  readonly from: P2;
  readonly to: P2;
  /** Size of the squares that the sheet is made of. */
  readonly step: number;
  /** Positive where there is a sheet. */
  readonly region: (a: number, b: number) => number;
  readonly at: (a: number, b: number) => P3;
  /** The visible side is where a, b and it make a right-handed system. True turns it over. */
  readonly flip?: boolean;
}
/** A curved sheet that is cut out along the edge of its region. */
export function sheet({ from, to, step, region, at, flip = false }: Sheet): BufferGeometry {
  const nx = Math.max(1, Math.round((to[0] - from[0]) / step)), ny = Math.max(1, Math.round((to[1] - from[1]) / step)), points: P3[] = [], triangles: [number, number, number][] = [], known = new Map<string, number>();
  const a = (i: number): number => lerp(from[0], to[0], i / nx), b = (j: number): number => lerp(from[1], to[1], j / ny);
  const value = Array.from({ length: ny + 1 }, (_, j) => Array.from({ length: nx + 1 }, (_, i) => region(a(i), b(j))));
  const vertex = (key: string, x: number, y: number): number => {
    let k = known.get(key);
    if (k === undefined) { known.set(key, (k = points.length)); points.push(at(x, y)); }
    return k;
  };
  type Corner = readonly [i: number, j: number];
  const cut = ([i0, j0]: Corner, [i1, j1]: Corner): number => {
    // The edge of the region between a corner inside and one outside, found by halving.
    let [p, q] = value[j0]![i0]! > 0 ? [0, 1] : [1, 0];
    for (let k = 0; k < 12; k++) { const m = (p + q) / 2; if (region(lerp(a(i0), a(i1), m), lerp(b(j0), b(j1), m)) > 0) p = m; else q = m; }
    const first = j0 < j1 || (j0 === j1 && i0 < i1);
    return vertex(first ? `${i0},${j0}-${i1},${j1}` : `${i1},${j1}-${i0},${j0}`, lerp(a(i0), a(i1), p), lerp(b(j0), b(j1), p));
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const corners: readonly Corner[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], ring: number[] = [];
    corners.forEach((c, k) => {
      const next = corners[(k + 1) % 4]!, here = value[c[1]]![c[0]]! > 0, there = value[next[1]]![next[0]]! > 0;
      if (here) ring.push(vertex(`${c[0]},${c[1]}`, a(c[0]), b(c[1])));
      if (here !== there) ring.push(cut(c, next));
    });
    for (let k = 2; k < ring.length; k++) triangles.push(flip ? [ring[0]!, ring[k]!, ring[k - 1]!] : [ring[0]!, ring[k - 1]!, ring[k]!]);
  }
  return geometry(points, triangles);
}

/** A body through rings of points. Every ring has the same number, turning the same way. */
export function loft(rings: readonly (readonly P3[])[], { around = true, along = false, caps = true, flip = false }: { around?: boolean; along?: boolean; caps?: boolean; flip?: boolean } = {}): BufferGeometry {
  const n = rings[0]!.length, points = rings.flat() as P3[], triangles: [number, number, number][] = [], face = (p: number, q: number, r: number): void => { triangles.push(flip ? [p, r, q] : [p, q, r]); };
  for (let j = 0; j < (along ? rings.length : rings.length - 1); j++) for (let i = 0; i < (around ? n : n - 1); i++) {
    const next = (j + 1) % rings.length, p = j * n + i, q = j * n + (i + 1) % n, r = next * n + (i + 1) % n, s = next * n + i;
    face(p, q, r);
    face(p, r, s);
  }
  if (caps && around && !along) for (const [ring, turned] of [[0, true], [rings.length - 1, false]] as const) {
    const middle = rings[ring]!.reduce((sum, p) => add(sum, times(p, 1 / n)), [0, 0, 0] as P3), k = points.push(middle) - 1;
    for (let i = 0; i < n; i++) { const p = ring * n + i, q = ring * n + (i + 1) % n; if (turned) face(k, q, p); else face(k, p, q); }
  }
  // A closed body shows its outside, whichever way its rings turn.
  if (around && (caps || along)) {
    const volume = triangles.reduce((sum, [p, q, r]) => sum + dot(points[p]!, cross(points[q]!, points[r]!)), 0);
    if (volume < 0) for (const t of triangles) [t[1], t[2]] = [t[2], t[1]];
  }
  return geometry(points, triangles);
}

/** A flattened circle: 2 gives an ellipse, larger numbers a rounded box. */
export function oval(count: number, power = 2): P2[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI, bend = (v: number): number => Math.sign(v) * Math.abs(v) ** (2 / power);
    return [bend(Math.cos(t)), bend(Math.sin(t))];
  });
}

export interface Station { readonly at: P3; readonly wide: number; readonly high: number }
/** A bar along a path, with a section that changes its size. `up` decides how the section is turned: its height is as near to `up` as possible. */
export function bar(stations: readonly Station[], up: P3, { segments = 16, power = 2.4, caps = true, closed = false }: { segments?: number; power?: number; caps?: boolean; closed?: boolean } = {}): BufferGeometry {
  const n = stations.length, section = oval(segments, power);
  return loft(stations.map(({ at, wide, high }, i) => {
    const before = stations[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!.at, after = stations[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!.at;
    const along = unit(sub(after, before)), side = unit(cross(up, along)), top = cross(along, side);
    return section.map(([p, q]) => add(at, add(times(side, p * wide / 2), times(top, q * high / 2))));
  }), { caps: caps && !closed, along: closed });
}
export const tube = (path: readonly P3[], radius: number, segments = 10, up: P3 = [0.13, 0.97, 0.2]): BufferGeometry =>
  bar(path.map((at) => ({ at, wide: 2 * radius, high: 2 * radius })), up, { segments, power: 2 });

/**
 * A molding along an outline on a sheet. The profile is given as [distance to the outside of the outline, height above the visible side].
 * @param normal the direction in which the visible side faces.
 */
export function molding(outline: readonly P2[], at: Sheet["at"], normal: (a: number, b: number) => P3, profile: readonly P2[], closed = true): BufferGeometry {
  const n = outline.length, area = outline.reduce((s, [x, y], i) => { const [u, v] = outline[(i + 1) % n]!; return s + x * v - u * y; }, 0), rings = outline.map(([x, y], i) => {
    const [x0, y0] = outline[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!, [x1, y1] = outline[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!, l = Math.hypot(x1 - x0, y1 - y0) || 1, s = Math.sign(area) || 1;
    const out: P2 = [(y1 - y0) / l * s, -(x1 - x0) / l * s];
    return profile.map(([d, h]) => { const a = x + out[0] * d, b = y + out[1] * d; return add(at(a, b), times(normal(a, b), h)); });
  });
  const g = loft(rings, { around: false, along: closed, caps: false });
  return faceTowards(g, normal, outline[0]!, at);
}
/** Turns a shape over if its first faces look away from the visible side. */
function faceTowards(g: BufferGeometry, normal: (a: number, b: number) => P3, [a, b]: P2, at: Sheet["at"]): BufferGeometry {
  const p = g.getAttribute("position"), index = g.getIndex()!, up = normal(a, b), base = at(a, b);
  let sum = 0;
  for (let t = 0; t < index.count; t += 3) {
    const [u, v, w] = [0, 1, 2].map((k) => { const i = index.getX(t + k); return [p.getX(i), p.getY(i), p.getZ(i)] as P3; }) as [P3, P3, P3];
    if (Math.hypot(...sub(u, base)) < 120) sum += dot(cross(sub(v, u), sub(w, u)), up);
  }
  if (sum < 0) for (let t = 0; t < index.count; t += 3) { const v = index.getX(t + 1); index.setX(t + 1, index.getX(t + 2)); index.setX(t + 2, v); }
  return g;
}

/** A box with rounded edges, around a middle. */
export const box = (middle: P3, [w, h, d]: P3, radius = 2, segments = 2): BufferGeometry => new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)).translate(...middle);
/** A turned part with its axis along `axis`. The profile is given as [radius, distance along the axis]. */
export function turned(at: P3, axis: P3, profile: readonly P2[], segments = 24): BufferGeometry {
  return new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), segments).applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...unit(axis))), new Vector3(1, 1, 1)));
}
/** A plate between two parallel outlines, for example a flat handle. */
export function plate(outline: readonly P2[], at: (a: number, b: number, height: number) => P3, thick: number, flip = false): BufferGeometry {
  const inner = outline.map(([x, y]): P2 => [x, y]), ring = (h: number): P3[] => inner.map(([x, y]) => at(x, y, h));
  return loft([ring(0), ring(thick)], { flip });
}
export const mirrored = (g: BufferGeometry): BufferGeometry => {
  const m = g.clone().applyMatrix4(new Matrix4().makeScale(-1, 1, 1)), index = m.getIndex();
  if (index) for (let t = 0; t < index.count; t += 3) { const v = index.getX(t + 1); index.setX(t + 1, index.getX(t + 2)); index.setX(t + 2, v); }
  return m;
};
