/**
 * Works out how much daylight reaches every point of the cockpit through its windows, and how it is passed on from surface to surface.
 * Rays are cast from each vertex. One that leaves the aircraft finds sky or ground. One that hits a surface finds the light of that surface.
 */
import { availableParallelism } from "node:os";
import { isMainThread, Worker, workerData } from "node:worker_threads";
import type { P3 } from "./shapes.ts";

export interface Surfaces {
  /** Three numbers for each vertex. */
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** Share of the light that is thrown back: red, green, blue. */
  readonly albedo: Float32Array;
  readonly index: Uint32Array;
}

/** Light from outside for a direction: 1 is the sky at the horizon. */
function outside(y: number): P3 {
  if (y < 0) return [0.3, 0.31, 0.27];
  const t = Math.sqrt(y);
  return [1 - 0.42 * t, 1 - 0.3 * t, 1 - 0.08 * t];
}

const LEAF = 4, NO_HIT = -1, INNER_SIDE = -2;

/** Finds the first surface on a ray. The surfaces are sorted into a tree of boxes. */
class Tree {
  readonly #triangles: Uint32Array;
  readonly #corners: Float64Array;
  #boxes: number[] | Float64Array = [];
  /** For each box: first triangle and number of triangles, or the second child and 0. The first child follows its parent. */
  #nodes: number[] | Int32Array = [];
  readonly #stack = new Int32Array(128);
  /** Place on the triangle that was hit. */
  u = 0;
  v = 0;

  constructor({ position, index }: Surfaces) {
    const n = index.length / 3, middles = new Float64Array(index.length);
    this.#corners = new Float64Array(index.length * 3);
    for (let i = 0; i < index.length; i++) for (let k = 0; k < 3; k++) this.#corners[i * 3 + k] = position[index[i]! * 3 + k]!;
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) middles[t * 3 + k] = (this.#corners[t * 9 + k]! + this.#corners[t * 9 + 3 + k]! + this.#corners[t * 9 + 6 + k]!) / 3;
    this.#triangles = Uint32Array.from({ length: n }, (_, t) => t);
    this.#split(0, n, middles);
    this.#boxes = Float64Array.from(this.#boxes);
    this.#nodes = Int32Array.from(this.#nodes);
  }

  #split(from: number, to: number, middles: Float64Array): void {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity], node = this.#nodes.length / 2;
    for (let i = from; i < to; i++) {
      const t = this.#triangles[i]!;
      for (let k = 0; k < 9; k++) { const v = this.#corners[t * 9 + k]!; low[k % 3] = Math.min(low[k % 3]!, v); high[k % 3] = Math.max(high[k % 3]!, v); }
      for (let k = 0; k < 3; k++) { const v = middles[t * 3 + k]!; a[k] = Math.min(a[k]!, v); b[k] = Math.max(b[k]!, v); }
    }
    (this.#boxes as number[]).push(...low, ...high);
    (this.#nodes as number[]).push(from, to - from);
    const size = [0, 1, 2].map((k) => b[k]! - a[k]!), axis = size.indexOf(Math.max(...size));
    if (to - from <= LEAF || size[axis]! < 1e-9) return;
    const part = this.#triangles.subarray(from, to).sort((p, q) => middles[p * 3 + axis]! - middles[q * 3 + axis]! || p - q);
    const half = from + (part.length >> 1);
    this.#split(from, half, middles);
    this.#nodes[node * 2] = this.#nodes.length / 2;
    this.#nodes[node * 2 + 1] = 0;
    this.#split(half, to, middles);
  }

  /** @returns the triangle, or that nothing or the back of a surface was hit. */
  first(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
    const boxes = this.#boxes, nodes = this.#nodes, corners = this.#corners, stack = this.#stack, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let depth = 0, best = Infinity, hit = NO_HIT, back = false;
    stack[depth++] = 0;
    while (depth > 0) {
      const node = stack[--depth]!, o = node * 6;
      const x0 = (boxes[o]! - ox) * ix, x1 = (boxes[o + 3]! - ox) * ix, y0 = (boxes[o + 1]! - oy) * iy, y1 = (boxes[o + 4]! - oy) * iy, z0 = (boxes[o + 2]! - oz) * iz, z1 = (boxes[o + 5]! - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
      if (!(near <= far)) continue;
      const count = nodes[node * 2 + 1]!, at = nodes[node * 2]!;
      if (count === 0) { stack[depth++] = at; stack[depth++] = node + 1; continue; }
      for (let i = at; i < at + count; i++) {
        const t = this.#triangles[i]!, c = t * 9, ax = corners[c]!, ay = corners[c + 1]!, az = corners[c + 2]!;
        const e1x = corners[c + 3]! - ax, e1y = corners[c + 4]! - ay, e1z = corners[c + 5]! - az, e2x = corners[c + 6]! - ax, e2y = corners[c + 7]! - ay, e2z = corners[c + 8]! - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const k = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) * k;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * k;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * k;
        if (d <= 1e-4 || d >= best) continue;
        best = d; hit = t; back = det < 0; this.u = u; this.v = v;
      }
    }
    return hit !== NO_HIT && back ? INNER_SIDE : hit;
  }
}

/** Evenly spread, fixed directions: the same model always gives the same light. */
function directions(count: number): readonly (readonly [x: number, y: number, up: number])[] {
  return Array.from({ length: count }, (_, i) => {
    let bits = i, turned = 0;
    for (let k = 0; k < 32; k++) { turned = turned * 2 + (bits & 1); bits >>>= 1; }
    // More rays where the light falls straight on the surface, so that each counts the same.
    const r = Math.sqrt((i + 0.5) / count), angle = (turned / 2 ** 32) * 2 * Math.PI;
    return [r * Math.cos(angle), r * Math.sin(angle), Math.sqrt(1 - r * r)];
  });
}

/** How far from the surface the rays begin, so that they do not hit it at once. */
const LIFT_MM = 1;
/** With this share of rays that hit the back of something, a vertex is inside another body. */
const BURIED = 0.35;

/** What the rays of the vertices have found. Shared between the threads. */
interface Found {
  /** Light that comes straight from outside. */
  readonly direct: Float32Array;
  /** For each ray the triangle that it hit, and the place on it. */
  readonly hits: Int32Array;
  readonly places: Float32Array;
  readonly buried: Uint8Array;
}
interface Task { readonly surfaces: Surfaces; readonly found: Found; readonly rays: number; readonly from: number; readonly to: number }

function castRays({ surfaces, found: { direct, hits, places, buried }, rays, from, to }: Task): void {
  const { position, normal } = surfaces, tree = new Tree(surfaces), spread = directions(rays);
  for (let i = from; i < to; i++) {
    const nx = normal[i * 3]!, ny = normal[i * 3 + 1]!, nz = normal[i * 3 + 2]!, ox = position[i * 3]! + nx * LIFT_MM, oy = position[i * 3 + 1]! + ny * LIFT_MM, oz = position[i * 3 + 2]! + nz * LIFT_MM;
    // Two directions along the surface. Neighbors on a flat surface cast the same rays, so their light changes smoothly.
    const s = nz < 0 ? -1 : 1, a = -1 / (s + nz), b = nx * ny * a, tx = 1 + s * nx * nx * a, ty = s * b, tz = -s * nx, bx = b, by = s + ny * ny * a, bz = -ny;
    let inner = 0;
    for (let r = 0; r < rays; r++) {
      const [x, y, up] = spread[r]!, dy = ty * x + by * y + ny * up, hit = tree.first(ox, oy, oz, tx * x + bx * y + nx * up, dy, tz * x + bz * y + nz * up), k = i * rays + r;
      hits[k] = hit;
      if (hit === NO_HIT) { const light = outside(dy); for (let j = 0; j < 3; j++) direct[i * 3 + j]! += light[j]! / rays; }
      else if (hit === INNER_SIDE) inner++;
      else { places[k * 2] = tree.u; places[k * 2 + 1] = tree.v; }
    }
    buried[i] = Number(inner / rays > BURIED);
  }
}
if (!isMainThread && (workerData as Task | null)?.found) castRays(workerData as Task);

const shared = <A extends Float32Array | Uint32Array>(a: A): A => { const copy = new (a.constructor as new (b: SharedArrayBuffer) => A)(new SharedArrayBuffer(a.byteLength)); copy.set(a); return copy; };

/** @returns three numbers for each vertex: 1 is the light under an open sky with a uniform brightness of 1. */
export async function daylight(given: Surfaces, rays = 192, bounces = 4): Promise<Float32Array> {
  const surfaces: Surfaces = { position: shared(given.position), normal: shared(given.normal), albedo: given.albedo, index: shared(given.index) }, { albedo, index } = surfaces, n = given.position.length / 3;
  const memory = (bytes: number): SharedArrayBuffer => new SharedArrayBuffer(bytes), found: Found = { direct: new Float32Array(memory(n * 12)), hits: new Int32Array(memory(n * rays * 4)), places: new Float32Array(memory(n * rays * 8)), buried: new Uint8Array(memory(n)) };
  const threads = availableParallelism(), { direct, hits, places, buried } = found;
  await Promise.all(Array.from({ length: threads }, (_, t) => new Promise<void>((done, fail) => {
    const task: Task = { surfaces, found, rays, from: Math.floor(n * t / threads), to: Math.floor(n * (t + 1) / threads) };
    new Worker(new URL(import.meta.url), { workerData: task }).on("error", fail).on("exit", (code) => (code ? fail(new Error(`a thread ended with ${code}`)) : done()));
  })));
  let light = Float32Array.from(direct);
  for (let bounce = 0; bounce < bounces; bounce++) {
    const next = Float32Array.from(direct);
    for (let i = 0; i < n; i++) {
      let red = 0, green = 0, blue = 0;
      for (let k = i * rays; k < (i + 1) * rays; k++) {
        const t = hits[k]! * 3;
        if (t < 0) continue;
        const u = places[k * 2]!, v = places[k * 2 + 1]!, w = 1 - u - v, a = index[t]! * 3, b = index[t + 1]! * 3, c = index[t + 2]! * 3;
        red += light[a]! * albedo[a]! * w + light[b]! * albedo[b]! * u + light[c]! * albedo[c]! * v;
        green += light[a + 1]! * albedo[a + 1]! * w + light[b + 1]! * albedo[b + 1]! * u + light[c + 1]! * albedo[c + 1]! * v;
        blue += light[a + 2]! * albedo[a + 2]! * w + light[b + 2]! * albedo[b + 2]! * u + light[c + 2]! * albedo[c + 2]! * v;
      }
      next[i * 3]! += red / rays; next[i * 3 + 1]! += green / rays; next[i * 3 + 2]! += blue / rays;
    }
    light = next;
  }
  fillBuried(light, buried, index);
  return light;
}

/** A vertex inside another body takes the light of its neighbors, so that no dark stain reaches out from there. */
function fillBuried(light: Float32Array, buried: Uint8Array, index: Uint32Array): void {
  for (let pass = 0; pass < 6; pass++) {
    const sum = new Float32Array(light.length), count = new Uint16Array(buried.length);
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = index[t + k]!, b = index[t + (k + 1) % 3]!;
      for (const [to, from] of [[a, b], [b, a]] as const) if (buried[to] && !buried[from]) { count[to]!++; for (let j = 0; j < 3; j++) sum[to * 3 + j]! += light[from * 3 + j]!; }
    }
    let filled = 0;
    for (let i = 0; i < buried.length; i++) if (count[i]) { for (let j = 0; j < 3; j++) light[i * 3 + j] = sum[i * 3 + j]! / count[i]!; buried[i] = 0; filled++; }
    if (!filled) return;
  }
}
