/**
 * The file with the cabin, `cabin.json`: a list of the meshes, and their numbers one after the other as base64 text. `tools/cockpit/build.ts` writes it.
 * It is text because some web servers, the one of the progress website among them, do not hand out binary files of an unknown type.
 */
import { z } from "zod";

export const MODEL_VERSION = 1;
export const MODEL_FOLDER = "cockpit/v1/", MODEL_FILE = "cabin.json";
export const GROUPS = ["cabin", "yoke", "propeller"] as const;
export const MATERIALS = ["trim", "fabric", "carpet", "plastic", "panel", "metal", "paint", "lamp"] as const;
/** The two axes that the texture of a surface follows. */
export const GRAINS = ["zy", "xz", "xy"] as const;
export type GroupName = (typeof GROUPS)[number];
export type MaterialName = (typeof MATERIALS)[number];
export type Grain = (typeof GRAINS)[number];

const triple = z.tuple([z.number(), z.number(), z.number()]);
export const headerSchema = z.strictObject({
  version: z.literal(MODEL_VERSION),
  /** SHA-256 of the program that made the model, to notice an old file. */
  madeFrom: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.int().positive(),
  /** Mean light on the face of the panel: red, green, blue. Parts that are not in this file use it. */
  panelLight: triple,
  meshes: z.array(z.strictObject({
    group: z.enum(GROUPS), material: z.enum(MATERIALS), vertices: z.int().min(3).max(65535), triangles: z.int().positive(),
    /** Millimeters. A position is stored as a part of the size of the mesh. */
    from: triple, size: triple,
    offset: z.int().nonnegative(),
  })).min(1),
});
export type ModelHeader = z.infer<typeof headerSchema>;
export const fileSchema = headerSchema.extend({ data: z.base64() });

export interface ModelMesh {
  readonly group: GroupName;
  readonly material: MaterialName;
  readonly from: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  /** 0 to 65535 across the size of the mesh. */
  readonly position: Uint16Array;
  /** Four numbers for each vertex: the normal times 127, and the number of the grain. */
  readonly normal: Int8Array;
  /** Color as on a screen (sRGB), 0 to 255. */
  readonly color: Uint8Array;
  /** Square root of the light, so that dark places keep their fine steps. 255 is a light of 1. */
  readonly light: Uint8Array;
  readonly index: Uint16Array;
}
export interface Model { readonly panelLight: readonly [number, number, number]; readonly meshes: readonly ModelMesh[] }

/** Sizes of the arrays of a mesh, in bytes, in their order in the file. The first ones have the longest numbers, so that all are aligned. */
const sizes = (vertices: number, triangles: number): readonly number[] => [vertices * 6, triangles * 6, vertices * 4, vertices * 3, vertices * 3];
const padded = (n: number): number => Math.ceil(n / 4) * 4;

export function encodeModel(model: Model, madeFrom: string): { readonly header: ModelHeader; readonly data: Uint8Array } {
  let offset = 0;
  const meshes = model.meshes.map(({ group, material, from, size, position, index }) => {
    const vertices = position.length / 3, triangles = index.length / 3, at = offset;
    offset += padded(sizes(vertices, triangles).reduce((a, b) => a + b));
    return { group, material, vertices, triangles, from: [...from] as [number, number, number], size: [...size] as [number, number, number], offset: at };
  });
  const data = new Uint8Array(offset);
  model.meshes.forEach((m, i) => {
    let at = meshes[i]!.offset;
    for (const a of [m.position, m.index, m.normal, m.color, m.light]) { data.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at); at += a.byteLength; }
  });
  return { header: { version: MODEL_VERSION, madeFrom, bytes: offset, panelLight: [...model.panelLight] as [number, number, number], meshes }, data };
}

export function decodeModel(json: unknown, data: ArrayBuffer): Model {
  const header = headerSchema.parse(json);
  if (data.byteLength !== header.bytes) throw new Error(`the cabin has ${data.byteLength} bytes, but ${header.bytes} belong to it`);
  return {
    panelLight: header.panelLight,
    meshes: header.meshes.map(({ group, material, vertices, triangles, from, size, offset }) => {
      const [p, i, n, c] = sizes(vertices, triangles) as [number, number, number, number, number], index = new Uint16Array(data, offset + p, triangles * 3);
      if (index.some((v) => v >= vertices)) throw new Error(`a triangle of ${group}/${material} has a corner that does not exist`);
      return {
        group, material, from, size, index, position: new Uint16Array(data, offset, vertices * 3), normal: new Int8Array(data, offset + p + i, vertices * 4),
        color: new Uint8Array(data, offset + p + i + n, vertices * 3), light: new Uint8Array(data, offset + p + i + n + c, vertices * 3),
      };
    }),
  };
}

export async function loadModel(read: (name: string) => Promise<ArrayBuffer>): Promise<Model> {
  const { data, ...header } = fileSchema.parse(JSON.parse(new TextDecoder().decode(await read(MODEL_FILE))));
  return decodeModel(header, Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer);
}
