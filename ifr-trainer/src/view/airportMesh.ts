/** Pavement and paint of one airport as a single mesh, and its lights as points. */
import { BufferAttribute, BufferGeometry, Color as ThreeColor, Mesh, MeshBasicMaterial, Points, ShaderMaterial, ShapeUtils, Vector2, Vector3 } from "three";
import type { LatLon } from "../geo/geodesy.ts";
import type { RunwayScenery } from "../scenery/airport.ts";
import type { Ground } from "../scenery/ground.ts";
import { PAPI_RED_SHARE, type Beam, type Color, type Light } from "../scenery/lights.ts";
import type { Paint } from "../scenery/markings.ts";
import { DEG } from "../units/angles.ts";
import { subtract, type SceneFrame, type Vec3 } from "./frame.ts";

const PAVEMENT = { asphalt: new ThreeColor(0x57585b), concrete: new ThreeColor(0xa9a59b) }, WHITE_PAINT = new ThreeColor(0xf0f0ea);

/**
 * The triangles are drawn in their order without writing depth: pavement, then its paint, then the next runway. They lie exactly on the
 * ground, and the polygon offset lets them win against it.
 */
export function pavementMesh(runways: readonly RunwayScenery[], ground: Ground, frame: SceneFrame, origin: Vec3): Mesh {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const add = (paint: Paint, place: (right: number, up: number) => LatLon, color: ThreeColor): void => {
    const rings = [paint.outline, ...paint.holes].map((ring) => ring.map(([x, y]) => new Vector2(x, y))), corners = rings.flat();
    for (const triangle of ShapeUtils.triangulateShape(rings[0]!, rings.slice(1))) {
      for (const part of ground.drape(triangle.map((i) => place(corners[i]!.x, corners[i]!.y)))) {
        const first = positions.length / 3;
        for (const at of part) {
          positions.push(...subtract(frame.point(at, ground.heightM(at)), origin));
          colors.push(color.r, color.g, color.b);
        }
        for (let i = 2; i < part.length; i++) indices.push(first, first + i - 1, first + i);
      }
    }
  };
  for (const { frames, pavement, paint, surface } of runways) {
    add(pavement, (x, y) => frames[0].place(x, y), PAVEMENT[surface]);
    for (const p of paint) add(p, (x, y) => frames[p.end].place(x, y), WHITE_PAINT);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  mesh.position.set(...origin);
  mesh.renderOrder = 1;
  return mesh;
}

const LIGHT_COLORS: Record<Color, ThreeColor> = {
  white: new ThreeColor(0xfffbe8), yellow: new ThreeColor(0xffc02e), green: new ThreeColor(0x1ee07a), red: new ThreeColor(0xff2a1c),
};
/** Lamps stand this high above the ground. */
const LAMP_HEIGHT_M = 0.4;
/** A xenon flash lasts a few milliseconds. It is shown for a little longer than a frame, so that none is missed. */
const FLASH_SEC = 0.05;
const NEVER = -1, ALL_ROUND = 1e4;

/**
 * Brightness follows Allard's law: the illuminance at the eye is intensity x exp(-extinction x distance) / distance squared. A lamp is
 * visible above a threshold that depends on how bright the surroundings are, and looks larger the further it is above that.
 */
const vertexShader = /* glsl */ `
attribute vec3 axisFront; attribute vec3 axisBack; attribute vec3 colorFront; attribute vec3 colorBack;
attribute vec4 strength; // candela of the front and back beam, beam width in degrees, PAPI angle in degrees
attribute vec2 flash;    // period and time of the flash in seconds
uniform vec3 up; uniform float time; uniform float extinction; uniform float threshold; uniform float pixelsPerRadian; uniform float pixelRatio;
varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  float range = length(view.xyz);
  vec3 toEye = normalize((inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz - position);
  bool front = dot(toEye, axisFront) >= 0.0 || strength.y == 0.0;
  float candela = front ? strength.x : strength.y;
  float off = degrees(acos(clamp(dot(toEye, front ? axisFront : axisBack), -1.0, 1.0))) / strength.z;
  candela *= pow(10.0, -off * off);
  vColor = front ? colorFront : colorBack;
  if (strength.w >= 0.0) {
    float redness = 1.0 - smoothstep(-0.025, 0.025, degrees(asin(dot(toEye, up))) - strength.w);
    vColor = mix(vColor, colorBack, redness);
    candela *= mix(1.0, ${PAPI_RED_SHARE.toFixed(3)}, redness);
  }
  if (flash.x > 0.0 && mod(time - flash.y, flash.x) > ${FLASH_SEC.toFixed(3)}) candela = 0.0;
  float ratio = candela * exp(-extinction * range) / (range * range) / threshold;
  if (ratio <= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
  vAlpha = clamp((ratio - 1.0) * 2.0, 0.0, 1.0);
  float lamp = 0.3 * pixelsPerRadian / range;
  gl_PointSize = pixelRatio * clamp(max(1.6 + 1.3 * log(ratio) / log(10.0), lamp), 1.6, 12.0);
  gl_Position = projectionMatrix * view;
  // The lamp keeps its place on the screen, but wins against the ground just in front of it.
  vec4 closer = projectionMatrix * vec4(view.xyz * 0.97, 1.0);
  gl_Position.z = closer.z / closer.w * gl_Position.w;
}`;
const fragmentShader = /* glsl */ `
varying vec3 vColor; varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(vColor, vAlpha * (1.0 - smoothstep(0.55, 1.0, r)));
  #include <colorspace_fragment>
}`;

export interface LightUniforms {
  readonly time: { value: number }; readonly extinction: { value: number }; readonly threshold: { value: number };
  readonly pixelsPerRadian: { value: number }; readonly pixelRatio: { value: number };
}

export function lightPoints(runways: readonly RunwayScenery[], ground: Ground, frame: SceneFrame, origin: Vec3, at: LatLon, shared: LightUniforms): Points {
  const lamps = runways.flatMap((runway) => runway.lights.map((light) => ({ light, runway: runway.frames[light.end] })));
  const data = { position: [], axisFront: [], axisBack: [], colorFront: [], colorBack: [], strength: [], flash: [] } as Record<string, number[]>;
  const color = (beam: Beam | null, otherwise: Color): number[] => { const c = LIGHT_COLORS[beam?.color ?? otherwise]; return [c.r, c.g, c.b]; };
  for (const { light, runway } of lamps) {
    const { right, up, front, back, beamDeg, flash, papiDeg } = light, place = runway.place(right, up);
    data["position"]!.push(...subtract(frame.point(place, ground.heightM(place) + LAMP_HEIGHT_M), origin));
    data["axisFront"]!.push(...aim(frame, place, runway.bearing, light));
    data["axisBack"]!.push(...frame.axes(place, runway.bearing).forward);
    data["colorFront"]!.push(...color(front, "white"));
    data["colorBack"]!.push(...color(papiDeg === null ? back : null, papiDeg === null ? "white" : "red"));
    data["strength"]!.push(front?.candela ?? 0, back?.candela ?? 0, beamDeg ?? ALL_ROUND, papiDeg ?? NEVER);
    data["flash"]!.push(flash?.periodSec ?? NEVER, flash?.atSec ?? 0);
  }
  const geometry = new BufferGeometry();
  for (const [name, size] of [["position", 3], ["axisFront", 3], ["axisBack", 3], ["colorFront", 3], ["colorBack", 3], ["strength", 4], ["flash", 2]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(data[name]!), size));
  }
  const material = new ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, uniforms: { ...shared, up: { value: new Vector3(...frame.axes(at, 0).up) } } });
  const points = new Points(geometry, material);
  points.position.set(...origin);
  points.renderOrder = 2;
  return points;
}

/** Direction of the front beam: toward the approach, turned away from the centerline and up. */
export function aim(frame: SceneFrame, place: LatLon, bearing: number, { right, toeOutDeg, aimUpDeg }: Pick<Light, "right" | "toeOutDeg" | "aimUpDeg">): Vec3 {
  const { forward, up } = frame.axes(place, bearing + 180 - Math.sign(right) * toeOutDeg), [sin, cos] = [Math.sin(aimUpDeg * DEG), Math.cos(aimUpDeg * DEG)];
  return [0, 1, 2].map((i) => forward[i]! * cos + up[i]! * sin) as unknown as Vec3;
}
