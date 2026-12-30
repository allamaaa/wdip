/** Turns the shapes of `cabin.ts` into the meshes of the model file: fine triangles, smooth normals, colors and daylight. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BufferAttribute, Color, type BufferGeometry } from "three";
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FACE_Z, PANEL_TOP_Y } from "../../src/cockpit/head.ts";
import { edges, GAUGES, MIDDLE_X, STACK } from "../../src/cockpit/layout.ts";
import { GRAINS, GROUPS, MATERIALS, type Model, type ModelMesh } from "../../src/view/cockpit/modelFile.ts";
import { daylight } from "./bake.ts";
import { buildParts, YOKES_AT, type Part } from "./cabin.ts";
import type { P3 } from "./shapes.ts";

/** Everything that decides how the model looks. */
const SOURCES = ["tools/cockpit/shapes.ts", "tools/cockpit/cabin.ts", "tools/cockpit/bake.ts", "tools/cockpit/model.ts", "src/cockpit/layout.ts", "src/view/cockpit/modelFile.ts"];
export const sourceHash = (): string => {
  const hash = createHash("sha256").update(`eye and panel: ${FACE_Z} ${PANEL_TOP_Y}`);
  for (const file of SOURCES) hash.update(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n"));
  return hash.digest("hex");
};

/** Edges sharper than this stay sharp. */
const CREASE = 0.62;

/** Halves every edge that is too long, again and again. Triangles that share an edge agree about it, so no cracks open. */
function refined(geometry: BufferGeometry, finest: number): BufferGeometry {
  const at = geometry.getAttribute("position"), points: number[] = Array.from(at.array), index = geometry.getIndex()!;
  let triangles = Array.from(index.array), split = true;
  while (split) {
    split = false;
    const middles = new Map<string, number>(), next: number[] = [];
    const middle = (a: number, b: number): number => {
      const d = Math.hypot(points[a * 3]! - points[b * 3]!, points[a * 3 + 1]! - points[b * 3 + 1]!, points[a * 3 + 2]! - points[b * 3 + 2]!);
      if (d <= finest) return -1;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let m = middles.get(key);
      if (m === undefined) { m = points.length / 3; middles.set(key, m); for (let k = 0; k < 3; k++) points.push((points[a * 3 + k]! + points[b * 3 + k]!) / 2); }
      split = true;
      return m;
    };
    for (let t = 0; t < triangles.length; t += 3) {
      const c = [triangles[t]!, triangles[t + 1]!, triangles[t + 2]!] as const, m = [middle(c[0], c[1]), middle(c[1], c[2]), middle(c[2], c[0])] as const, cut = m.filter((v) => v >= 0).length;
      if (cut === 0) next.push(...c);
      else if (cut === 3) next.push(c[0], m[0], m[2], m[0], c[1], m[1], m[2], m[1], c[2], m[0], m[1], m[2]);
      else {
        // Turned so that the first edge is cut and the last one is not, or both the first and second are cut.
        const k = cut === 1 ? m.findIndex((v) => v >= 0) : (m.findIndex((v) => v < 0) + 1) % 3, [a, b, d] = [c[k]!, c[(k + 1) % 3]!, c[(k + 2) % 3]!], p = m[k]!, q = m[(k + 1) % 3]!;
        if (cut === 1) next.push(a, p, d, p, b, d);
        else next.push(p, b, q, a, p, q, a, q, d);
      }
    }
    triangles = next;
  }
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(triangles);
  return geometry;
}

interface Solid { readonly part: Part; readonly position: Float32Array; readonly normal: Float32Array; readonly color: Float32Array; readonly index: Uint32Array; readonly first: number }
function solid(part: Part, first: number): Solid {
  const bare = part.geometry.clone();
  for (const name of Object.keys(bare.attributes)) if (name !== "position") bare.deleteAttribute(name);
  const g = mergeVertices(toCreasedNormals(refined(mergeVertices(bare, 0.01), part.finest), CREASE), 1e-3), position = new Float32Array(g.getAttribute("position").array), color = new Float32Array(position.length), c = new Color();
  for (let i = 0; i < position.length; i += 3) c.set(typeof part.color === "string" ? part.color : part.color([position[i]!, position[i + 1]!, position[i + 2]!])).toArray(color, i);
  return { part, position, normal: new Float32Array(g.getAttribute("normal").array), color, index: new Uint32Array(g.getIndex()!.array), first };
}

const joined = (arrays: readonly Float32Array[]): Float32Array => { const all = new Float32Array(arrays.reduce((n, a) => n + a.length, 0)); let at = 0; for (const a of arrays) { all.set(a, at); at += a.length; } return all; };

/**
 * The eye gets used to the shade in the cabin, so it is shown brighter than it is, and dark corners more than bright ones. Paint is outside, in the open.
 */
const BRIGHT_PLACE = 0.27, CONTRAST = 0.62;
const seenAs = (light: number, material: Part["material"]): number => (material === "paint" ? Math.min(1, light) * 0.95 : Math.min(1, (light / BRIGHT_PLACE) ** CONTRAST));

/** @param rays for each vertex. 0 leaves the light even, for a quick look at the shapes. */
export async function buildModel(rays = 192): Promise<Model> {
  const solids: Solid[] = [];
  let vertices = 0;
  for (const part of buildParts()) { const s = solid(part, vertices); solids.push(s); vertices += s.position.length / 3; }
  // For the light, both yokes are where they are at rest. The propeller turns, so it hides nothing.
  const yokes = YOKES_AT.flatMap((at) => solids.filter((s) => s.part.group === "yoke").map((s) => ({ s, at }))), rest = solids.filter((s) => s.part.group === "cabin");
  const placed = [...rest.map((s) => ({ s, at: [0, 0, 0] as P3 })), ...yokes], starts: number[] = [];
  let count = 0;
  const index: number[] = [], position = joined(placed.map(({ s, at }) => { starts.push(count); for (const i of s.index) index.push(i + count); count += s.position.length / 3; return s.position.map((v, i) => v + at[i % 3]!); }));
  const light = rays ? await daylight({ position, normal: joined(placed.map(({ s }) => s.normal)), albedo: joined(placed.map(({ s }) => s.color)), index: new Uint32Array(index) }, rays) : new Float32Array(position.length).fill(0.3);
  const lightOf = (s: Solid): Float32Array => {
    const i = placed.findIndex((p) => p.s === s);
    return i < 0 ? new Float32Array(s.position.length).fill(0.8) : light.subarray(starts[i]! * 3, starts[i]! * 3 + s.position.length).map((v) => seenAs(v, s.part.material));
  };

  const meshes: ModelMesh[] = [];
  for (const group of GROUPS) for (const material of MATERIALS) {
    const own = solids.filter((s) => s.part.group === group && s.part.material === material);
    // What is behind the pilots is a mesh of its own, which the graphics card can leave out while they look ahead.
    for (const rear of [false, true]) {
      const batches: Solid[][] = [];
      for (const s of own) {
        if (isRear(s) !== rear) continue;
        const batch = batches.at(-1);
        if (batch && batch.reduce((n, b) => n + b.position.length / 3, s.position.length / 3) <= 65535) batch.push(s); else batches.push([s]);
      }
      for (const batch of batches) meshes.push(packed(batch, lightOf));
    }
  }
  return { panelLight: panelLight(solids, lightOf), meshes };
}

/** Behind the backs of the front seats, in millimeters of the airframe. */
const REAR_Z = 990;
const isRear = (s: Solid): boolean => { for (let i = 2; i < s.position.length; i += 3) if (s.position[i]! < REAR_Z) return false; return true; };

function packed(batch: readonly Solid[], lightOf: (s: Solid) => Float32Array): ModelMesh {
  const all = joined(batch.map((s) => s.position)), from: [number, number, number] = [Infinity, Infinity, Infinity], to = [-Infinity, -Infinity, -Infinity];
  all.forEach((v, i) => { from[i % 3] = Math.min(from[i % 3]!, v); to[i % 3] = Math.max(to[i % 3]!, v); });
  const size = from.map((v, i) => Math.max(1e-3, to[i]! - v)) as [number, number, number], normals = joined(batch.map((s) => s.normal)), n = all.length / 3, normal = new Int8Array(n * 4), index: number[] = [], c = new Color();
  const color = new Uint8Array(n * 3), light = new Uint8Array(n * 3), byte = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
  let at = 0;
  for (const s of batch) {
    const seen = lightOf(s), grain = GRAINS.indexOf(s.part.grain);
    for (const i of s.index) index.push(i + at);
    for (let i = 0; i < s.position.length / 3; i++, at++) {
      for (let k = 0; k < 3; k++) { normal[at * 4 + k] = Math.round(normals[at * 3 + k]! * 127); light[at * 3 + k] = byte(Math.sqrt(seen[i * 3 + k]!)); }
      normal[at * 4 + 3] = grain;
      c.fromArray(s.color, i * 3).convertLinearToSRGB();
      [c.r, c.g, c.b].forEach((v, k) => { color[at * 3 + k] = byte(v); });
    }
  }
  const round = (v: number): number => Number(v.toFixed(3));
  return {
    group: batch[0]!.part.group, material: batch[0]!.part.material, from: from.map(round) as [number, number, number], size: size.map(round) as [number, number, number],
    position: Uint16Array.from(all, (v, i) => Math.round(Math.min(1, Math.max(0, (v - from[i % 3]!) / size[i % 3]!)) * 65535)), normal, color, light, index: new Uint16Array(index),
  };
}

/** The mean light on the face of the panel where the instruments and the radios are. */
function panelLight(solids: readonly Solid[], lightOf: (s: Solid) => Float32Array): [number, number, number] {
  const left = GAUGES.fuel.x - MIDDLE_X, right = edges(STACK).right - MIDDLE_X, sum = [0, 0, 0];
  let n = 0;
  for (const s of solids) {
    if (s.part.group !== "cabin" || s.part.material !== "panel") continue;
    const seen = lightOf(s);
    for (let i = 0; i < seen.length; i += 3) {
      if (Math.abs(s.position[i + 2]! - FACE_Z) > 0.01 || s.normal[i + 2]! < 0.99 || s.position[i]! < left || s.position[i]! > right || s.position[i + 1]! < PANEL_TOP_Y - 310 || s.position[i + 1]! > PANEL_TOP_Y - 30) continue;
      n++;
      for (let k = 0; k < 3; k++) sum[k]! += seen[i + k]!;
    }
  }
  if (!n) throw new Error("the face of the panel was not found");
  return sum.map((v) => Number((v / n).toFixed(4))) as [number, number, number];
}
