import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { INERT, layoutOf, leverPlace, REST, SLOTS, YOKE_SWITCHES, yokePartAt } from "../../src/cockpit/layout.ts";
import { EYE_AT, Head, onPanel, viewsFor, type Point, type Viewport } from "../../src/cockpit/head.ts";
import { DEG } from "../../src/units/angles.ts";
import { decodeModel, encodeModel, fileSchema, loadModel, MODEL_FILE, MODEL_FOLDER, type Model } from "../../src/view/cockpit/modelFile.ts";
import { sourceHash } from "../../tools/cockpit/model.ts";
import { ALL_PANELS } from "../panels.ts";

const file = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`../../public/${MODEL_FOLDER}${name}`, import.meta.url)));
const { data: text, ...header } = fileSchema.parse(JSON.parse(new TextDecoder().decode(file(MODEL_FILE))));
let model: Model;
/** Corners of the triangles of the cabin, in cockpit axes: nine numbers for each. */
let corners: Float64Array;

beforeAll(async () => {
  model = await loadModel(async (name) => file(name).buffer);
  const all: number[] = [];
  for (const m of model.meshes) if (m.group === "cabin") for (const i of m.index) for (let k = 0; k < 3; k++) all.push(m.from[k]! + m.position[i * 3 + k]! / 65535 * m.size[k]! - EYE_AT[k]!);
  corners = new Float64Array(all);
});

/** The first triangle on a straight line, and whether its outside is seen. The distance is measured in lengths of `d`. */
function firstHit([ox, oy, oz]: Point, [dx, dy, dz]: Point): { readonly distance: number; readonly outside: boolean } | null {
  let distance = Infinity, outside = true;
  const c = corners;
  for (let t = 0; t < c.length; t += 9) {
    const ax = c[t]!, ay = c[t + 1]!, az = c[t + 2]!, ux = c[t + 3]! - ax, uy = c[t + 4]! - ay, uz = c[t + 5]! - az, vx = c[t + 6]! - ax, vy = c[t + 7]! - ay, vz = c[t + 8]! - az;
    const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx, det = ux * px + uy * py + uz * pz;
    if (Math.abs(det) < 1e-9) continue;
    const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const at = (vx * qx + vy * qy + vz * qz) / det;
    if (at > 1e-6 && at < distance) { distance = at; outside = det > 0; }
  }
  return distance === Infinity ? null : { distance, outside };
}
const direction = (yawDeg: number, pitchDeg: number): Point => [Math.sin(yawDeg * DEG) * Math.cos(pitchDeg * DEG), Math.sin(pitchDeg * DEG), -Math.cos(yawDeg * DEG) * Math.cos(pitchDeg * DEG)];
const EYE: Point = [0, 0, 0], FULL_HD: Viewport = { width: 1892, height: 876 }, PHONE: Viewport = { width: 378, height: 565 };

describe("cabin file", () => {
  it("is up to date with the program that makes it (if this fails: npm run cockpit:build)", () => {
    expect(header.madeFrom).toBe(sourceHash());
  });
  it("is small enough for a phone", () => {
    const sum = (key: "vertices" | "triangles"): number => header.meshes.reduce((n, m) => n + m[key] * (m.group === "yoke" ? 2 : 1), 0);
    expect(header.bytes).toBeLessThan(2.5e6);
    expect(sum("triangles")).toBeLessThan(130_000);
    expect(header.meshes.length).toBeLessThanOrEqual(20);
  });
  it("comes back unchanged, and a damaged file is refused", () => {
    const again = encodeModel(model, header.madeFrom), data = new Uint8Array(Buffer.from(text, "base64"));
    expect(again.header).toEqual(header);
    expect(Buffer.compare(again.data, data)).toBe(0);
    expect(() => decodeModel(header, data.buffer.slice(0, -4))).toThrow(/bytes/);
    expect(() => decodeModel({ ...header, version: 2 }, data.buffer)).toThrow();
    const wrong = data.slice(), first = header.meshes[0]!;
    new DataView(wrong.buffer).setUint16(first.offset + first.vertices * 6, 65535, true);
    expect(() => decodeModel(header, wrong.buffer)).toThrow(/corner/);
  });
  it("shows the pilot no surface from its inside, which would look like a hole", () => {
    const wrong: string[] = [];
    let hits = 0;
    for (let yaw = -130; yaw <= 130; yaw += 6.5) for (let pitch = -78; pitch <= 58; pitch += 6.8) {
      const hit = firstHit(EYE, direction(yaw, pitch));
      if (!hit) continue;
      hits++;
      if (!hit.outside) wrong.push(`${yaw} ${pitch.toFixed(1)}`);
    }
    expect(hits).toBeGreaterThan(400);
    expect(wrong).toEqual([]);
  });
  it("is closed toward the ground, and open where the windows are", () => {
    for (let yaw = -130; yaw <= 130; yaw += 13) for (const pitch of [-50, -65, -78]) expect(firstHit(EYE, direction(yaw, pitch)), `${yaw} ${pitch}`).not.toBeNull();
    // Ahead, over the hood, and through both doors.
    for (const [yaw, pitch] of [[0, 0], [0, -5], [-20, -3], [20, -3], [8, 6], [-90, -5], [95, -2]] as const) expect(firstHit(EYE, direction(yaw, pitch)), `${yaw} ${pitch}`).toBeNull();
  });
  it("hides no instrument and no control in any view", () => {
    for (const viewport of [FULL_HD, PHONE]) for (const view of viewsFor(viewport)) {
      const head = new Head();
      head.camera(0, viewport);
      head.select(view);
      const { at } = head.camera(10, viewport), free = (x: number, y: number, height: number, name: string): void => {
        const to = onPanel(x, y, height), hit = firstHit(at, [to[0] - at[0], to[1] - at[1], to[2] - at[2]]);
        expect(hit === null || hit.distance > 0.995, `${view}: ${name}`).toBe(true);
      };
      if (view !== "levers") for (const [name, g] of Object.entries(SLOTS)) for (let a = 0; a < 360; a += 60) free(g.x + g.dial * Math.sin(a * DEG), g.y - g.dial * Math.cos(a * DEG), 2, name);
      for (const each of new Map(ALL_PANELS.flatMap((p) => layoutOf(p).places).map((p) => [`${p.id} ${p.x} ${p.y}`, p])).values()) {
        if ((each.kind === "lever") !== (view === "levers") || each.id === "trim") continue;
        const p = each.kind === "lever" ? leverPlace(each, REST) : each;
        free(p.x, p.y, p.height + 0.5, p.id);
      }
    }
  });
  it("has the switches of the yoke where they are looked for", () => {
    const yoke = model.meshes.filter((m) => m.group === "yoke").flatMap((m) => Array.from({ length: m.position.length / 3 }, (_, i) => [0, 1, 2].map((k) => m.from[k]! + m.position[i * 3 + k]! / 65535 * m.size[k]!) as [number, number, number]));
    const parts = new Map<string, number>();
    for (const [x, y, z] of yoke) parts.set(yokePartAt(x, y, z), Math.max(parts.get(yokePartAt(x, y, z)) ?? 0, z));
    expect([...parts.keys()].sort()).toEqual(["disconnect", "trimNoseDown", "trimNoseUp", "yoke"]);
    for (const part of ["disconnect", "trimNoseDown", "trimNoseUp"]) expect(parts.get(part), part).toBeGreaterThan(157);
    // Nothing else of the grip is so high near them that it would be taken for a switch.
    const near = yoke.filter(([x, y]) => x < 0 && Math.hypot(x - YOKE_SWITCHES.trim.x, y - YOKE_SWITCHES.trim.y) < 45 && yokePartAt(x, y, 160) === "yoke");
    expect(near.length).toBeGreaterThan(20);
    for (const [, , z] of near) expect(z).toBeLessThan(157);
  });
  it("has a part where one without a function is announced", () => {
    for (const p of INERT) {
      // A switch points up or down from its middle.
      const heights = [-0.3, 0.02, 0.3].map((part) => { const to = onPanel(p.x, p.y + part * p.h, 0); return (1 - firstHit([to[0], to[1], to[2] + 300], [0, 0, -300])!.distance) * 300; });
      expect(Math.max(...heights), p.label).toBeGreaterThan(p.height * 0.6);
      // The fuel selector lies on the step of the pedestal: its height is that of its middle.
      if (p.shape !== "selector" && p.shape !== "other") expect(Math.max(...heights), p.label).toBeLessThan(p.height * 1.4 + 4);
    }
  });
});
