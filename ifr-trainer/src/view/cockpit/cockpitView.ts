/** Draws the 3D cockpit. It shows what it is given: the positions come from `src/cockpit/layout.ts`, and the readings from the instruments. */
import {
  BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, LatheGeometry, LinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace, TorusGeometry, Vector2, type BufferGeometry, type Material, type WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { KnobId } from "../../cockpit/controls.ts";
import { drawPrint, drawStack, SLOT_X, type StackReading } from "../../cockpit/faces.ts";
import { onPanel, PANEL_AT, PANEL_TILT_DEG, project, type Camera, type Viewport } from "../../cockpit/head.ts";
import { AREAS, BEZEL_RADIUS, DIAL_RADIUS, edges, GAUGES, HEIGHTS, INNER_KNOB_RADIUS, leverY, OUTER_KNOB_RADIUS, place, PLACES, STACK, type GaugeId, type Rect } from "../../cockpit/layout.ts";
import { DIALS, type GaugeValues } from "../../cockpit/reading.ts";
import { DialPicture, type Context, type Dial } from "../../gauges/gauge.ts";
import type { Controls } from "../../sim/flightModel.ts";
import { FLAP_DETENTS_DEG } from "../../sim/aircraft.ts";
import { DEG } from "../../units/angles.ts";
import { buildCabin } from "./cabin.ts";
import { beam, block, colored, knob, merged, rod } from "./parts.ts";

export interface CockpitReading {
  readonly gauges: GaugeValues;
  readonly stack: StackReading;
  /** Where the pilot has put the levers and the yoke. */
  readonly controls: Controls;
  /** Where the flaps are. They follow their lever slowly. */
  readonly flapsDeg: number;
}

/** The nearest things are the knobs in a close view, the farthest is a wing tip. */
const NEAR_MM = 15, FAR_MM = 14_000;
const PANEL_COLOR = "#3d444a", METAL = "#aeb4b8", BLACK = "#16181a", INDEX = "#ff9a2e";
/** A knob turns by this angle for each detent, as a real one with 24 detents. */
const DETENT_DEG = 15;
/** The column comes out below the panel, where it hides no instrument. */
const YOKE = { y: -415, z: -330, slideMm: 60, turnDeg: 75 };
/** Pixels of a dial, and pixels per millimeter of the printed faces. The steps keep the pictures the same while little changes. */
const DIAL_PIXELS = { least: 64, most: 1024, step: 32 }, FACE_SCALE = { least: 1, most: 8, step: 0.5 };
const stepped = (v: number, { least, most, step }: { least: number; most: number; step: number }): number => Math.min(most, Math.max(least, Math.ceil(v / step) * step));

function pictureTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // The pictures are drawn as large as they appear, so smaller copies of them are not needed.
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}

/** A drawing in panel millimeters on a part of the panel, kept as sharp as the screen can show it. */
class Face {
  readonly material: MeshBasicMaterial;
  readonly #canvas = document.createElement("canvas");
  readonly #texture = pictureTexture(this.#canvas);
  readonly #area: Rect;
  #scale = 0;
  #drawn = "";

  constructor(area: Rect, transparent: boolean) {
    this.#area = area;
    this.material = new MeshBasicMaterial({ map: this.#texture, transparent, depthWrite: !transparent });
  }

  /** @param content decides whether to draw again. */
  draw(scale: number, content: string, paint: (ctx: Context) => void): boolean {
    if (scale === this.#scale && content === this.#drawn) return false;
    const { left, top } = edges(this.#area), ctx = this.#canvas.getContext("2d");
    if (!ctx) throw new Error("this browser cannot draw on a canvas");
    if (scale !== this.#scale) {
      this.#canvas.width = Math.round(this.#area.w * scale);
      this.#canvas.height = Math.round(this.#area.h * scale);
      this.#texture.dispose(); // A texture keeps its first size.
    }
    this.#scale = scale;
    this.#drawn = content;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    paint(ctx);
    this.#texture.needsUpdate = true;
    return true;
  }
}

/** Takes the picture of the face for every point of a part, straight from the front. */
function picturedBy(geometry: BufferGeometry, area: Rect): BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry, at = plain.getAttribute("position"), uv = plain.getAttribute("uv"), { left, top } = edges(area);
  // Slightly inside the edge, so that the sides of a key take its color.
  for (let i = 0; i < at.count; i++) uv.setXY(i, (at.getX(i) - left) / area.w, 1 - (-at.getY(i) - top) / area.h);
  return plain;
}

interface DialMesh { readonly id: GaugeId; readonly mesh: Mesh<CircleGeometry, MeshBasicMaterial>; readonly picture: DialPicture<unknown>; readonly texture: CanvasTexture; pixels: number }

export class CockpitView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(45, 1, NEAR_MM, FAR_MM);
  readonly #panel = new Group();
  readonly #dials: readonly DialMesh[];
  readonly #print = new Face(AREAS.panel, true);
  readonly #stack = new Face(STACK, false);
  readonly #knobs = new Map<string, Mesh>();
  readonly #levers: Readonly<Record<"throttle" | "mixture" | "flaps" | "trimIndex" | "flapIndex", Mesh>>;
  readonly #trimWheel: Mesh;
  readonly #yoke: Mesh;
  readonly #mostPixels: number;
  /** Pictures drawn since the start, for the performance check. */
  drawnPictures = 0;

  constructor(renderer: WebGLRenderer) {
    this.#mostPixels = Math.min(4096, renderer.capabilities.maxTextureSize);
    const room = new RoomEnvironment(), generator = new PMREMGenerator(renderer);
    this.scene.environment = generator.fromScene(room, 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    room.dispose();
    generator.dispose();
    const sun = new DirectionalLight("#fff4e2", 1.25);
    sun.position.set(-500, 1000, 900);
    this.scene.add(new HemisphereLight("#e6eef5", "#5a5048", 1.4), sun, buildCabin(), this.#panel);

    const parts = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }), add = (geometry: BufferGeometry, material: Material): Mesh => {
      const mesh = new Mesh(geometry, material);
      this.#panel.add(mesh);
      return mesh;
    };
    this.#panel.position.set(...PANEL_AT);
    this.#panel.rotation.x = -PANEL_TILT_DEG * DEG;
    // On the panel, y points up again, and z out of it.
    add(new BoxGeometry(1040, 345, 6).translate(250, -147, -3), new MeshStandardMaterial({ color: PANEL_COLOR, roughness: 0.85, metalness: 0, envMapIntensity: 0.4 }));
    const flat = (r: Rect, z: number): PlaneGeometry => new PlaneGeometry(r.w, r.h).translate(r.x, -r.y, z);
    add(flat(AREAS.panel, 0.4), this.#print.material).renderOrder = 1;

    const ring = [[DIAL_RADIUS - 0.5, 2], [DIAL_RADIUS - 0.5, 4], [DIAL_RADIUS + 1, 7], [BEZEL_RADIUS - 1, 7], [BEZEL_RADIUS, 6], [BEZEL_RADIUS, 0]].map(([x, y]) => new Vector2(x, y));
    add(merged(Object.values(GAUGES).map(({ x, y }) => colored(new LatheGeometry(ring, 64).rotateX(Math.PI / 2).translate(x, -y, 0), BLACK))), parts);
    this.#dials = (Object.keys(GAUGES) as GaugeId[]).map((id) => {
      const picture = new DialPicture(DIALS[id] as Dial<unknown>), texture = pictureTexture(picture.canvas), { x, y } = GAUGES[id];
      const mesh = new Mesh(new CircleGeometry(DIAL_RADIUS, 64).translate(x, -y, 2), new MeshBasicMaterial({ map: texture }));
      this.#panel.add(mesh);
      return { id, mesh, picture, texture, pixels: 0 };
    });
    add(merged(Object.values(GAUGES).map(({ x, y }) => new CircleGeometry(DIAL_RADIUS, 48).translate(x, -y, 6).toNonIndexed())), glass()).renderOrder = 3;

    const keys = PLACES.filter((p) => p.kind === "button" || p.kind === "hold"), inStack = (r: Rect): boolean => r.x > edges(STACK).left && r.x < edges(STACK).right;
    const raised = (r: Rect, from: number, to: number): BufferGeometry => new BoxGeometry(r.w, r.h, to - from).translate(r.x, -r.y, (from + to) / 2);
    add(raised(STACK, 0, HEIGHTS.stack - 0.05), new MeshStandardMaterial({ color: "#0d0f10", roughness: 0.6 }));
    add(merged([picturedBy(flat(STACK, HEIGHTS.stack), STACK), ...keys.filter(inStack).map((r) => picturedBy(raised(r, HEIGHTS.stack, HEIGHTS.button), STACK))]), this.#stack.material);
    add(merged(keys.filter((r) => !inStack(r)).map((r) => rod(METAL, [r.x, -r.y, HEIGHTS.button / 2], r.w / 2, HEIGHTS.button, r.w / 2 - 0.8))), parts);

    for (const p of PLACES) {
      if (p.kind !== "knob") continue;
      const shape = p.radius === OUTER_KNOB_RADIUS ? knob(p.radius, HEIGHTS.stack, p.height, "#3f464b", "#e8ebe9", INNER_KNOB_RADIUS - 1)
        : p.radius === INNER_KNOB_RADIUS ? knob(p.radius, HEIGHTS.stack, p.height, METAL, BLACK) : knob(p.radius, 0, p.height, "#50575c", "#f2f2ee");
      const mesh = add(shape, parts);
      mesh.position.set(p.x, -p.y, 0);
      this.#knobs.set(p.id, mesh);
    }

    const handle = (id: "throttle" | "mixture" | "flaps", grip: BufferGeometry): Mesh => {
      const mesh = add(merged([block("#8d9499", [0, 0, 4], [3, 5, 10]), grip]), parts);
      mesh.position.x = place("lever", id).x + SLOT_X;
      return mesh;
    };
    const index = (id: "trim" | "flaps"): Mesh => {
      const mesh = add(block(INDEX, [0, 0, 1.2], [5, 2.6, 2]), parts);
      mesh.position.x = place("lever", id).x + SLOT_X - 6;
      return mesh;
    };
    this.#levers = {
      throttle: handle("throttle", rod(BLACK, [0, 0, 13], 8.5, 10, 7.5)), mixture: handle("mixture", rod("#c3271b", [0, 0, 13], 8, 10, 8, 8)),
      flaps: handle("flaps", block("#e4e6e3", [0, 0, 13], [15, 8, 10])), trimIndex: index("trim"), flapIndex: index("flaps"),
    };
    const slot = place("lever", "trim"), radius = 62, out = 15, notches = 40;
    this.#trimWheel = add(merged([
      colored(new CylinderGeometry(radius, radius, 9, 64).rotateZ(Math.PI / 2), BLACK),
      ...Array.from({ length: notches }, (_, i) => colored(new BoxGeometry(9.6, 2.2, 2.2).translate(0, 0, radius).rotateX((i / notches) * 2 * Math.PI), "#5d646a")),
    ]), parts);
    this.#trimWheel.position.set(slot.x + SLOT_X, -slot.y, out - radius);

    this.#yoke = new Mesh(yoke(), parts);
    this.scene.add(this.#yoke);
  }

  /** Turns the picture of a knob. What the knob does is not decided here. */
  turnKnob(id: KnobId, detents: number): void {
    const mesh = this.#knobs.get(id);
    if (mesh) mesh.rotation.z -= detents * DETENT_DEG * DEG;
  }

  /**
   * @param settled false while the eye moves to another view: the pictures then keep their sizes, which are costly to change.
   * @param yokeShown the yoke is out of the way in the views from straight in front.
   */
  update(r: CockpitReading, camera: Camera, viewport: Viewport, pixelRatio: number, settled: boolean, yokeShown: boolean): void {
    this.camera.position.set(...camera.at);
    this.camera.rotation.set(camera.pitchDeg * DEG, -camera.yawDeg * DEG, 0, "YXZ");
    this.camera.fov = camera.highDeg;
    this.camera.aspect = viewport.width / viewport.height;
    this.camera.updateProjectionMatrix();

    /** Pixels per millimeter at a place on the panel. */
    const scaleAt = (x: number, y: number): number => (project(camera, viewport, onPanel(x, y))?.scale ?? 0) * pixelRatio;
    for (const dial of this.#dials) {
      const { x, y } = GAUGES[dial.id];
      if (settled || !dial.pixels) dial.pixels = stepped(scaleAt(x, y) * 2 * DIAL_RADIUS, DIAL_PIXELS);
      const before = dial.picture.canvas.width;
      if (!dial.picture.draw(r.gauges[dial.id], dial.pixels)) continue;
      this.drawnPictures++;
      if (before !== dial.pixels) dial.texture.dispose();
      dial.texture.needsUpdate = true;
    }
    const sharp = (area: Rect, before: number): number => (settled || !before ? stepped(scaleAt(area.x, area.y), { ...FACE_SCALE, most: Math.min(FACE_SCALE.most, this.#mostPixels / Math.max(area.w, area.h)) }) : before);
    this.#scales = { print: sharp(AREAS.panel, this.#scales.print), stack: sharp(STACK, this.#scales.stack) };
    this.drawnPictures += Number(this.#print.draw(this.#scales.print, "", drawPrint));
    this.drawnPictures += Number(this.#stack.draw(this.#scales.stack, JSON.stringify(r.stack), (ctx) => drawStack(ctx, r.stack)));

    const c = r.controls, last = FLAP_DETENTS_DEG.at(-1)!, { throttle, mixture, flaps, trimIndex, flapIndex } = this.#levers, to = (mesh: Mesh, id: string, position: number): void => {
      mesh.position.y = -leverY(place("lever", id), position);
    };
    to(throttle, "throttle", c.throttle);
    to(mixture, "mixture", c.mixture);
    to(flaps, "flaps", 1 - FLAP_DETENTS_DEG.findIndex((d) => d === c.flapsDeg) / (FLAP_DETENTS_DEG.length - 1));
    to(flapIndex, "flaps", 1 - r.flapsDeg / last);
    to(trimIndex, "trim", (1 - c.pitchTrim) / 2);
    this.#trimWheel.rotation.x = c.pitchTrim * 3 * Math.PI;
    this.#yoke.visible = yokeShown;
    this.#yoke.position.set(0, YOKE.y, YOKE.z + c.yokePitch * YOKE.slideMm);
    this.#yoke.rotation.z = -c.yokeRoll * YOKE.turnDeg * DEG;
  }

  #scales = { print: 0, stack: 0 };
}

/** A faint reflection of the windows on the instrument glasses. */
function glass(): MeshBasicMaterial {
  const canvas = document.createElement("canvas"), size = 128, ctx = canvas.getContext("2d");
  canvas.width = canvas.height = size;
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, size * 0.8, size);
    for (const [at, alpha] of [[0, 0.16], [0.36, 0.07], [0.37, 0.015], [1, 0]] as const) g.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new MeshBasicMaterial({ map: pictureTexture(canvas), transparent: true, depthWrite: false });
}

/** Hub, column, and a grip on each side. */
function yoke(): BufferGeometry {
  const grip = (s: -1 | 1): BufferGeometry[] => [
    beam(BLACK, [0, -8, 0], [s * 118, -22, 0], 26, 24), rod(BLACK, [s * 120, -20, 0], 14, 26),
    colored(new TorusGeometry(120, 13, 12, 20, 0.75).rotateZ(s > 0 ? -0.2 : Math.PI - 0.55), BLACK),
  ];
  return merged([block("#24282b", [0, -8, 4], [84, 58, 34]), rod("#8d9499", [0, 0, -160], 14, 300), ...grip(-1), ...grip(1)]);
}

