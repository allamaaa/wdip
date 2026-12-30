/** The cabin around the panel, both yokes and the propeller, from the model file. */
import { BufferAttribute, BufferGeometry, Mesh, type MeshStandardMaterial } from "three";
import { modelMaterial } from "./materials.ts";
import type { GroupName, MaterialName, Model, ModelMesh } from "./modelFile.ts";

/** @returns the shape in millimeters. The normals are stored in bytes, with the grain of the surface as a fourth number. */
function shape({ position, from, size, normal, color, light, index }: ModelMesh): BufferGeometry {
  const g = new BufferGeometry(), grain = new Uint8Array(position.length / 3);
  for (let i = 0; i < grain.length; i++) grain[i] = normal[i * 4 + 3]!;
  g.setAttribute("position", new BufferAttribute(Float32Array.from(position, (v, i) => from[i % 3]! + v / 65535 * size[i % 3]!), 3));
  g.setAttribute("normal", new BufferAttribute(normal, 4, true));
  g.setAttribute("color", new BufferAttribute(color, 3, true));
  g.setAttribute("light", new BufferAttribute(light, 3, true));
  g.setAttribute("grain", new BufferAttribute(grain, 1));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

/** The meshes of the model, ready to draw. Each material is made once. */
export class CabinModel {
  readonly #materials = new Map<MaterialName, MeshStandardMaterial>();
  readonly #shapes: readonly { readonly group: GroupName; readonly material: MaterialName; readonly geometry: BufferGeometry }[];

  constructor(model: Model) {
    this.#shapes = model.meshes.map((m) => ({ group: m.group, material: m.material, geometry: shape(m) }));
  }

  /** New meshes of a group. They share their shapes. */
  meshes(group: GroupName): Mesh[] {
    return this.#shapes.filter((s) => s.group === group).map(({ material: name, geometry }) => {
      const material = this.#materials.get(name) ?? modelMaterial(name);
      this.#materials.set(name, material);
      return new Mesh(geometry, material);
    });
  }
}
