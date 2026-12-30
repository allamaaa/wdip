/**
 * What the surfaces of the cockpit are made of. Fine patterns are painted here, so that no picture has to be loaded. The light in the cabin is worked
 * out beforehand and stored with the model: a vertex knows how much daylight reaches it through the windows.
 */
import { CanvasTexture, MeshStandardMaterial, RepeatWrapping, Vector3, type MeshStandardMaterialParameters } from "three";
import type { MaterialName } from "./modelFile.ts";

const SIZE = 256;
/** Repeatable pseudo-random numbers, so that the pattern is always the same. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
/** Smooth noise that repeats at the edges. `cells` hills fit side by side. */
function noise(cells: number, seed: number): (x: number, y: number) => number {
  const next = random(seed), grid = Array.from({ length: cells * cells }, next), at = (i: number, j: number): number => grid[(j % cells) * cells + (i % cells)]!, soft = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const u = x / SIZE * cells, v = y / SIZE * cells, i = Math.floor(u), j = Math.floor(v), a = soft(u - i), b = soft(v - j);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

type Pattern = (x: number, y: number) => number;
const leather: Pattern = (() => { const a = noise(64, 1), b = noise(32, 2), c = noise(5, 3); return (x, y) => 0.5 + 0.5 * (Math.abs(a(x, y) - 0.5) * 1.5 + Math.abs(b(x, y) - 0.5) - 0.62) + 0.16 * (c(x, y) - 0.5); })();
const weave: Pattern = (() => { const n = noise(64, 4), c = noise(6, 5), k = 2 * Math.PI * 16 / SIZE; return (x, y) => 0.5 + 0.2 * Math.sin(x * k) * Math.sin(y * k) + 0.1 * Math.sin((x + y) * k * 2) + 0.2 * (n(x, y) - 0.5) + 0.12 * (c(x, y) - 0.5); })();
const pile: Pattern = (() => { const a = noise(128, 6), b = noise(48, 7), c = noise(7, 8); return (x, y) => 0.5 + 0.85 * (a(x, y) - 0.5) + 0.45 * (b(x, y) - 0.5) + 0.25 * (c(x, y) - 0.5); })();
const grain: Pattern = (() => { const a = noise(128, 9), b = noise(64, 10); return (x, y) => 0.5 + 0.34 * (a(x, y) - 0.5) + 0.2 * (b(x, y) - 0.5); })();

/** Slopes are small: they are stored this many times larger. */
const SLOPE_GAIN = 4;
/** Slope of a pattern to the right and down in red and green, for each step of a pixel, and its height in blue. One look into the picture is then enough. */
function picture(pattern: Pattern): CanvasTexture {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  canvas.width = canvas.height = SIZE;
  if (ctx) {
    const image = ctx.createImageData(SIZE, SIZE), heights = new Float32Array(SIZE * SIZE), at = (x: number, y: number): number => heights[((y + SIZE) % SIZE) * SIZE + (x + SIZE) % SIZE]!;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) heights[y * SIZE + x] = pattern(x, y);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const slope = [at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1)].map((d) => 0.5 + d / 2 * SLOPE_GAIN);
      image.data.set([...slope, at(x, y), 1].map((v) => Math.round(255 * v)), (y * SIZE + x) * 4); // Too much or too little is cut off here.
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  // The rows of the picture count in the same direction as the millimeters.
  texture.flipY = false;
  return texture;
}

interface Look extends MeshStandardMaterialParameters { readonly pattern?: Pattern; /** Millimeters across the picture. */ readonly wide?: number; /** Strength of the pattern in the color. */ readonly depth?: number; /** Height of the pattern in millimeters. */ readonly high?: number }
const LOOKS: Readonly<Record<MaterialName, Look>> = {
  trim: { roughness: 0.62, metalness: 0, high: 0.8, pattern: leather, wide: 120, depth: 0.13 },
  fabric: { roughness: 0.95, metalness: 0, high: 2.4, pattern: weave, wide: 78, depth: 0.4 },
  carpet: { roughness: 1, metalness: 0, high: 5, pattern: pile, wide: 130, depth: 1.15 },
  plastic: { roughness: 0.52, metalness: 0, high: 0.7, pattern: grain, wide: 46, depth: 0.22 },
  /** The gray enamel of the instrument panel. */
  panel: { roughness: 0.55, metalness: 0, high: 0.22, pattern: grain, wide: 38, depth: 0.1 },
  metal: { roughness: 0.3, metalness: 0.85 },
  paint: { roughness: 0.28, metalness: 0 },
  lamp: { roughness: 0.15, metalness: 0, emissive: "#8d9694", emissiveIntensity: 0.5 },
};

/** Makes the light of the vertices reach every light that does not come straight from the sun. */
const LIGHT_VERTEX = "attribute vec3 light;\nvarying vec3 vDaylight;\n", LIGHT_FRAGMENT = "varying vec3 vDaylight;\n";
/** The two axes of the airframe that a pattern follows, for the grains zy, xz and xy. */
const alongGrain = (zy: string, xz: string, xy: string): string => `(grain < 0.5 ? ${zy} : grain < 1.5 ? ${xz} : ${xy})`;
/** @returns the material of a mesh of the model file. */
export function modelMaterial(name: MaterialName): MeshStandardMaterial {
  const { pattern, wide = 1, depth = 0, high = 0, ...look } = LOOKS[name], map = pattern && picture(pattern), material = new MeshStandardMaterial({ ...look, vertexColors: true });
  material.customProgramCacheKey = () => `cabin ${name}`;
  material.onBeforeCompile = (shader) => {
    const axes = map ? "varying vec2 vPattern;\nvarying vec3 vAcross;\nvarying vec3 vAlong;\n" : "";
    if (map) shader.uniforms["pattern"] = { value: map };
    shader.vertexShader = `${LIGHT_VERTEX}attribute float grain;\n${axes}${shader.vertexShader}`
      // Colors are stored as on a screen, and light as its square root.
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = pow(color.rgb, vec3(2.2));\nvDaylight = light * light;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${map ? `vPattern = ${alongGrain("position.zy", "position.xz", "position.xy")} / ${wide.toFixed(1)};
        vAcross = normalMatrix * ${alongGrain("vec3(0.0, 0.0, 1.0)", "vec3(1.0, 0.0, 0.0)", "vec3(1.0, 0.0, 0.0)")};
        vAlong = normalMatrix * ${alongGrain("vec3(0.0, 1.0, 0.0)", "vec3(0.0, 0.0, 1.0)", "vec3(0.0, 1.0, 0.0)")};` : ""}`);
    shader.fragmentShader = `${LIGHT_FRAGMENT}${axes}${map ? "uniform sampler2D pattern;\n" : ""}${shader.fragmentShader}`
      .replace("#include <color_fragment>", `#include <color_fragment>\n${map ? `vec3 grained = texture2D(pattern, vPattern).rgb - 0.5;\ndiffuseColor.rgb *= 1.0 + ${(2 * depth).toFixed(3)} * grained.b;` : ""}`)
      .replace("#include <normal_fragment_maps>", map ? `normal = normalize(normal - ${(high * SIZE / wide / SLOPE_GAIN).toFixed(3)} * (grained.r * vAcross + grained.g * vAlong));` : "")
      .replace("#include <lights_fragment_end>", "irradiance *= vDaylight; iblIrradiance *= vDaylight; radiance *= min(vec3(1.0), vDaylight * 2.5);\n#include <lights_fragment_end>");
  };
  return material;
}

/** For parts that are not in the model file: the same light everywhere. */
export function evenlyLit(material: MeshStandardMaterial, light: readonly [number, number, number]): MeshStandardMaterial {
  material.customProgramCacheKey = () => "evenly lit";
  material.onBeforeCompile = (shader) => {
    shader.uniforms["daylight"] = { value: new Vector3(...light) };
    shader.fragmentShader = `uniform vec3 daylight;\n${shader.fragmentShader}`
      .replace("#include <lights_fragment_end>", "irradiance *= daylight; iblIrradiance *= daylight; radiance *= min(vec3(1.0), daylight * 2.5);\n#include <lights_fragment_end>");
  };
  return material;
}
