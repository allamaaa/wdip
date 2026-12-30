/** Small tools for building shapes from code. Lengths are millimeters. */
import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, ExtrudeGeometry, Matrix4, Path, Quaternion, Shape, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Triple = readonly [x: number, y: number, z: number];

/** Gives a shape one color. Shapes with colors of their own can share one material, and so be drawn together. */
export function colored(geometry: BufferGeometry, color: string): BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry, count = plain.getAttribute("position").count, c = new Color(color), colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  plain.setAttribute("color", new BufferAttribute(colors, 3));
  return plain;
}

export function merged(parts: readonly BufferGeometry[]): BufferGeometry {
  const all = mergeGeometries([...parts]);
  for (const part of parts) part.dispose();
  return all;
}

export const block = (color: string, [x, y, z]: Triple, [w, h, d]: Triple): BufferGeometry => colored(new BoxGeometry(w, h, d).translate(x, y, z), color);

/** A straight bar with a rectangular section. */
export function beam(color: string, from: Triple, to: Triple, wide: number, thick: number): BufferGeometry {
  const a = new Vector3(...from), b = new Vector3(...to), along = b.clone().sub(a);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), along.clone().normalize());
  return colored(new BoxGeometry(wide, thick, along.length()).applyMatrix4(new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1))), color);
}

/** A round bar along z. */
export const rod = (color: string, [x, y, z]: Triple, radius: number, length: number, endRadius = radius, segments = 28): BufferGeometry =>
  colored(new CylinderGeometry(endRadius, radius, length, segments).rotateX(Math.PI / 2).translate(x, y, z), color);

/** A grooved knob that stands on the plane z = `from`, with a line on its cap that shows how it is turned. */
export function knob(radius: number, from: number, to: number, body: string, line: string, hole = 0): BufferGeometry {
  const teeth = Math.round(radius * 1.8), outline = new Shape();
  for (let i = 0; i < teeth * 4; i++) {
    const angle = (i / (teeth * 4)) * 2 * Math.PI, r = i % 4 < 2 ? radius - 0.4 : radius - 1.1;
    outline[i ? "lineTo" : "moveTo"](Math.cos(angle) * r, Math.sin(angle) * r);
  }
  if (hole) outline.holes.push(new Path().absarc(0, 0, hole, 0, Math.PI * 2, true));
  const bevel = 0.9, grip = new ExtrudeGeometry(outline, { depth: to - from - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.4, bevelOffset: -0.4, bevelSegments: 2, curveSegments: 20 });
  const inner = hole + 0.8, outer = radius - 1.6;
  return merged([colored(grip.translate(0, 0, from), body), block(line, [0, (inner + outer) / 2, to + 0.1], [1.6, outer - inner, 0.5])]);
}
