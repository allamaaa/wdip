/** Draws the 3D cockpit. It shows what it is given: the positions come from `src/cockpit/layout.ts`, and the readings from the instruments. */
import {
  AmbientLight, BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DirectionalLight, Group, LinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, type Object3D,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, type BufferGeometry, type Material, type WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { KnobId } from "../../cockpit/controls.ts";
import { drawLowerPrint, drawPedestalPrint, drawPlacard, drawPrint, drawStack, FLAP_GATE_W, TRIM_SCALE, type StackReading } from "../../cockpit/faces.ts";
import { EYE_AT, FACE_Z, onPanel, PANEL_AT, project, type Camera, type Viewport } from "../../cockpit/head.ts";
import {
  AREAS, edges, FIXED_PLACES, flapHandleY, HEIGHTS, INNER_KNOB_RADIUS, LARGE, LOWER_PRINT, OUTER_KNOB_RADIUS, PEDESTAL_PRINT, pedestalHeight, place, PLACARD, PUSH_PULL, SLOTS, STACK,
  TRIM_WHEEL, yokePartAt, type PanelLayout, type Place, type Rect, type Round, type YokePart,
} from "../../cockpit/layout.ts";
import { DIALS, type GaugeValues } from "../../cockpit/reading.ts";
import type { InstrumentId } from "../../instruments/panel.ts";
import { DialPicture, type Context, type Dial } from "../../gauges/gauge.ts";
import type { Controls } from "../../sim/flightModel.ts";
import { FLAP_DETENTS_DEG } from "../../sim/aircraft.ts";
import { DEG } from "../../units/angles.ts";
import { CabinModel } from "./cabin.ts";
import { evenlyLit } from "./materials.ts";
import type { Model } from "./modelFile.ts";
import { block, colored, knob, lathe, merged, rod } from "./parts.ts";

export interface CockpitReading {
  readonly gauges: GaugeValues;
  /** Where the instruments and controls are. */
  readonly layout: PanelLayout;
  readonly stack: StackReading;
  /** Where the pilot has put the levers and the yoke. */
  readonly controls: Controls;
  /** Where the flaps are. They follow their lever slowly. */
  readonly flapsDeg: number;
  /** Time of the flight. It stands still in a pause, and the propeller with it. */
  readonly timeSec: number;
}

/** The nearest things are the knobs in a close view, the farthest is a wing tip. */
const NEAR_MM = 15, FAR_MM = 14_000;
const METAL = "#aeb4b8", BLACK = "#16181a", INDEX = "#ff9a2e";
/** A knob turns by this angle for each detent, as a real one with 24 detents. */
const DETENT_DEG = 15;
/** Both yokes: where they come out of the panel, their place at rest, and how far they move. */
const YOKE = { x: 246, y: 112, restMm: 14, slideMm: 62, turnDeg: 80 };
/** Strength of the daylight in the cabin, and of the sun. A computer draws the sun with its shadows. Without them, the sky alone is a little brighter. */
const DAYLIGHT = { withSun: 2.7, alone: 3.1, sun: 3.2 };
/** Half of the space whose shadows are drawn, its middle in the airframe, and the pixels across it. */
const SHADOW = { halfMm: 1150, middle: [0, 120, 1050], pixels: 2048, turnDeg: 0.15 } as const;
/** Faster than this, the eye sees a disc instead of blades. */
const BLUR_RPM = 450, PROPELLER = { at: [0, 30, -1150], radius: 974 } as const;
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
  readonly area: Rect;
  readonly #canvas = document.createElement("canvas");
  readonly #texture = pictureTexture(this.#canvas);
  #scale = 0;
  #drawn = "";

  constructor(area: Rect, transparent: boolean) {
    this.area = area;
    this.material = new MeshBasicMaterial({ map: this.#texture, transparent, depthWrite: !transparent });
  }

  /** @param wanted pixels per millimeter, or null to keep them. @param content decides whether to draw again. */
  draw(wanted: number | null, most: number, content: string, paint: (ctx: Context) => void): boolean {
    const scale = wanted === null && this.#scale ? this.#scale : stepped(wanted ?? 0, { ...FACE_SCALE, most: Math.min(FACE_SCALE.most, most / Math.max(this.area.w, this.area.h)) });
    if (scale === this.#scale && content === this.#drawn) return false;
    const { left, top } = edges(this.area), ctx = this.#canvas.getContext("2d");
    if (!ctx) throw new Error("this browser cannot draw on a canvas");
    if (scale !== this.#scale) {
      this.#canvas.width = Math.round(this.area.w * scale);
      this.#canvas.height = Math.round(this.area.h * scale);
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

interface DialMesh { readonly id: InstrumentId; readonly place: Round; readonly picture: DialPicture<unknown>; readonly texture: CanvasTexture; pixels: number }

export class CockpitView {
  readonly scene = new Scene();
  /** What can be seen through, with the view outside behind it: the turning propeller. */
  readonly veil = new Scene();
  readonly camera = new PerspectiveCamera(45, 1, NEAR_MM, FAR_MM);
  /** The panel, with y up from its upper edge and z out of its face. */
  readonly #panel = new Group();
  /** Everything in the axes of the airframe. */
  readonly #airframe = new Group();
  /** The instruments that are fitted, with their knobs and the plates over the empty slots. */
  readonly #fitted = new Group();
  readonly #fit: (layout: PanelLayout) => void;
  #layout: PanelLayout | null = null;
  #dials: readonly DialMesh[] = [];
  readonly #print = new Face(AREAS.panel, true);
  readonly #lowerPrint = new Face(LOWER_PRINT, true);
  readonly #pedestalPrint = new Face(PEDESTAL_PRINT, true);
  readonly #placard = new Face(PLACARD, false);
  readonly #stack = new Face(STACK, false);
  readonly #knobs = new Map<string, Mesh>();
  readonly #levers: Readonly<Record<"throttle" | "mixture" | "flaps" | "trimIndex" | "flapIndex", Mesh>>;
  readonly #trimWheel: Mesh;
  readonly #yokes: readonly Group[];
  /** Parts of the cabin that are wholly behind the pilot. */
  readonly #rear: readonly Mesh[];
  readonly #blades = new Group();
  readonly #blur: Mesh;
  readonly #sun: DirectionalLight | null;
  readonly #sunAt = new Vector3();
  readonly #ray = new Raycaster();
  readonly #mostPixels: number;
  #timeSec = 0;
  /** Pictures drawn since the start, for the performance check. */
  drawnPictures = 0;

  /** @param sunlit draws the sun and its shadows. Too much work for a phone. */
  constructor(renderer: WebGLRenderer, model: Model, sunlit: boolean) {
    this.#mostPixels = Math.min(4096, renderer.capabilities.maxTextureSize);
    const room = new RoomEnvironment(), generator = new PMREMGenerator(renderer);
    this.scene.environment = generator.fromScene(room, 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    room.dispose();
    generator.dispose();
    this.scene.add(new AmbientLight("#ffffff", sunlit ? DAYLIGHT.withSun : DAYLIGHT.alone), this.#airframe, this.#panel);
    this.#airframe.position.set(-EYE_AT[0], -EYE_AT[1], -EYE_AT[2]);
    this.#panel.position.set(...PANEL_AT);
    this.#sun = sunlit ? this.#makeSun(renderer) : null;

    const cabin = new CabinModel(model), interior = cabin.meshes("cabin");
    this.#rear = interior.filter(({ geometry }) => { geometry.computeBoundingBox(); return geometry.boundingBox!.min.z > EYE_AT[2]; });
    this.#airframe.add(...interior, this.#blades);
    this.#blades.position.set(...PROPELLER.at);
    this.#blades.add(...cabin.meshes("propeller"));
    for (const blade of this.#blades.children) blade.position.set(...(PROPELLER.at.map((v) => -v) as [number, number, number]));
    this.#blur = new Mesh(new CircleGeometry(PROPELLER.radius, 72), blurredPropeller());
    this.#blur.position.set(PROPELLER.at[0] - EYE_AT[0], PROPELLER.at[1] - EYE_AT[1], PROPELLER.at[2] - EYE_AT[2]);
    this.veil.add(this.#blur);
    this.#yokes = [-YOKE.x, YOKE.x].map((x) => {
      const yoke = new Group();
      yoke.add(...cabin.meshes("yoke"));
      yoke.position.set(x, YOKE.y, FACE_Z);
      this.#airframe.add(yoke);
      return yoke;
    });

    const lit = (material: MeshStandardMaterial): MeshStandardMaterial => evenlyLit(material, model.panelLight), parts = lit(new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2 }));
    const add = (geometry: BufferGeometry, material: Material): Mesh => {
      const mesh = new Mesh(geometry, material);
      this.#panel.add(mesh);
      return mesh;
    };
    const flat = (r: Rect, z: number): PlaneGeometry => new PlaneGeometry(r.w, r.h).translate(r.x, -r.y, z);
    // Print lies just above its ground. The black panel stands out by 3 mm.
    const onPedestal = flat(PEDESTAL_PRINT, 0), at = onPedestal.getAttribute("position");
    for (let i = 0; i < at.count; i++) at.setZ(i, pedestalHeight(-at.getY(i)) + 0.5);
    for (const [shape, face] of [[flat(AREAS.panel, 0.4), this.#print], [flat(LOWER_PRINT, 3.4), this.#lowerPrint], [onPedestal, this.#pedestalPrint]] as const) add(shape, face.material).renderOrder = 1;
    add(flat(PLACARD, 1.2), this.#placard.material);

    const ring = ({ dial, bezel }: typeof LARGE): [number, number][] => [[dial - 0.4, 1.5], [dial - 0.4, 4], [dial + 0.6, 6.5], [bezel - 1.2, 6.5], [bezel, 5.3], [bezel, 0]];
    add(merged(Object.values(SLOTS).map(({ x, y, ...size }) => lathe(BLACK, [x, -y, 0], ring(size), size.dial === LARGE.dial ? 56 : 40))), parts);
    const keys = FIXED_PLACES.filter((p) => p.kind === "button" || p.kind === "hold");
    const raised = (r: Rect, from: number, to: number): BufferGeometry => new BoxGeometry(r.w, r.h, to - from).translate(r.x, -r.y, (from + to) / 2);
    add(raised(STACK, 0, HEIGHTS.stack - 0.05), lit(new MeshStandardMaterial({ color: "#0d0f10", roughness: 0.6 })));
    add(merged([picturedBy(flat(STACK, HEIGHTS.stack), STACK), ...keys.map((r) => picturedBy(raised(r, HEIGHTS.stack, HEIGHTS.button), STACK))]), this.#stack.material);

    const knobMesh = (p: Extract<Place, { kind: "knob" }>): Mesh => {
      const shape = p.radius === OUTER_KNOB_RADIUS ? knob(p.radius, HEIGHTS.stack, p.height, "#3f464b", "#e8ebe9", INNER_KNOB_RADIUS - 1)
        : p.radius === INNER_KNOB_RADIUS ? knob(p.radius, HEIGHTS.stack, p.height, METAL, BLACK) : knob(p.radius, 0, p.height, "#33383c", "#f2f2ee");
      const mesh = new Mesh(shape, parts);
      mesh.position.set(p.x, -p.y, 0);
      this.#knobs.set(p.id, mesh);
      return mesh;
    };
    for (const p of FIXED_PLACES) if (p.kind === "knob") this.#panel.add(knobMesh(p));
    this.#panel.add(this.#fitted);
    const panes = glass();
    this.#fit = ({ gauges, covers, places }) => {
      for (const mesh of this.#fitted.children) if (mesh instanceof Mesh) { mesh.geometry.dispose(); if (mesh.material instanceof MeshBasicMaterial && mesh.material !== panes) mesh.material.dispose(); }
      for (const { texture } of this.#dials) texture.dispose();
      for (const [id, mesh] of this.#knobs) if (mesh.parent === this.#fitted) this.#knobs.delete(id);
      this.#fitted.clear();
      this.#dials = gauges.map(({ id, ...at }) => {
        const picture = new DialPicture(DIALS[id] as Dial<unknown>), texture = pictureTexture(picture.canvas);
        this.#fitted.add(new Mesh(new CircleGeometry(at.dial, 64).translate(at.x, -at.y, 1.5), new MeshBasicMaterial({ map: texture })));
        return { id, place: at, picture, texture, pixels: 0 };
      });
      const windows = new Mesh(merged(gauges.map(({ x, y, dial }) => new CircleGeometry(dial, 48).translate(x, -y, 5.5).toNonIndexed())), panes);
      windows.renderOrder = 3;
      const own = places.filter((p) => !FIXED_PLACES.includes(p)), solid = [
        // An empty slot has a plain plate with two screws.
        ...covers.flatMap(({ x, y, dial }) => [colored(new CircleGeometry(dial, 48).translate(x, -y, 3), "#33373b"), ...[-1, 1].map((s) => lathe(METAL, [x + s * dial * 0.72, -y, 3], [[3.4, 0], [3, 1.2], [1.2, 1.4], [0, 0.6]], 12))]),
        ...own.flatMap((r) => (r.kind === "button" ? [lathe("#25282b", [r.x, -r.y, 0], [[r.w / 2 + 1.5, 0], [r.w / 2 + 1.5, 2], [r.w / 2 - 0.4, 3], [r.w / 2 - 0.6, HEIGHTS.button - 1], [r.w / 2 - 1.8, HEIGHTS.button], [0, HEIGHTS.button - 0.7]], 20)] : [])),
      ];
      this.#fitted.add(windows, ...(solid.length ? [new Mesh(merged(solid), parts)] : []), ...own.flatMap((p) => (p.kind === "knob" ? [knobMesh(p)] : [])));
      if (this.#sun) withShadows(this.#fitted);
      this.#shadowsMoved();
    };

    this.#levers = this.#makeLevers(add, parts);
    const { x, y, behind, radius, wide } = TRIM_WHEEL, notches = 44;
    this.#trimWheel = add(merged([
      colored(new CylinderGeometry(radius, radius, wide, 72).rotateZ(Math.PI / 2), "#202326"),
      ...Array.from({ length: notches }, (_, i) => colored(new BoxGeometry(wide + 1, 3, 3).translate(0, 0, radius).rotateX((i / notches) * 2 * Math.PI), "#3b4045")),
    ]), parts);
    this.#trimWheel.position.set(x, -y, -behind);
    if (this.#sun) withShadows(this.scene);
  }

  #makeSun(renderer: WebGLRenderer): DirectionalLight {
    const sun = new DirectionalLight("#fff1dc", DAYLIGHT.sun), { shadow } = sun, half = SHADOW.halfMm;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // The shadows are drawn again only when something has moved.
    renderer.shadowMap.autoUpdate = false;
    this.#shadowsMoved = () => {
      renderer.shadowMap.needsUpdate = true;
      for (const mesh of this.#rear) mesh.visible = true; // Its shadow can fall on what the pilot sees.
    };
    sun.castShadow = true;
    shadow.mapSize.set(SHADOW.pixels, SHADOW.pixels);
    Object.assign(shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 100, far: 9000 });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -0.0006;
    shadow.normalBias = 1.5;
    this.#airframe.add(sun, sun.target);
    sun.target.position.set(...SHADOW.middle);
    return sun;
  }
  #shadowsMoved = (): void => {};

  /** @param direction to the sun, in cockpit axes. */
  shineFrom([x, y, z]: readonly [number, number, number]): void {
    if (!this.#sun) return;
    const to = new Vector3(x, y, z).normalize();
    if (to.angleTo(this.#sunAt) < SHADOW.turnDeg * DEG && this.#sunAt.lengthSq() > 0) return;
    this.#sunAt.copy(to);
    this.#sun.position.set(...SHADOW.middle).addScaledVector(to, 5000);
    this.#shadowsMoved();
  }

  #makeLevers(add: (geometry: BufferGeometry, material: Material) => Mesh, parts: Material): Readonly<Record<"throttle" | "mixture" | "flaps" | "trimIndex" | "flapIndex", Mesh>> {
    const lever = (id: "throttle" | "mixture" | "flaps", shapes: readonly BufferGeometry[]): Mesh => { const mesh = add(merged([...shapes]), parts), p = place("lever", id); mesh.position.set(p.x, -p.y, 0); return mesh; };
    const collar = (id: "throttle" | "mixture"): BufferGeometry[] => { const { x, y } = place("lever", id); return [lathe("#80868a", [x, -y, 3], [[15, 0], [15, 5], [12, 6]], 6), lathe(METAL, [x, -y, 3], [[11, 5], [11, 12], [9.5, 14], [4, 14]], 20)]; };
    add(merged([...collar("throttle"), ...collar("mixture")]), parts);
    // The front of both knobs is at 0, and the shaft reaches back into the panel.
    const shaft = (length: number): BufferGeometry => rod(METAL, [0, 0, -length / 2 - 10], 4, length, 4, 14);
    const index = (color: string): Mesh => add(block(color, [0, 0, 0], [6, 2.6, 2]), parts), trimIndex = index(INDEX), flapIndex = index(INDEX);
    trimIndex.position.x = TRIM_SCALE.x;
    flapIndex.position.set(place("lever", "flaps").x - FLAP_GATE_W / 2 - 3.4, 0, 4.4);
    return {
      throttle: lever("throttle", [shaft(190), lathe("#141517", [0, 0, 0], [[5, -30], [11, -29], [17, -24], [21.4, -14], [22, -8], [20.6, -3], [16, -0.6], [0, 0]], 40)]),
      mixture: lever("mixture", [shaft(170), knob(19, -26, -7, "#b01a13", "#b01a13", 0), lathe("#c8201a", [0, 0, 0], [[13.5, -8], [13.5, -2], [12, 0], [9, -0.5], [0, -1]], 32)]),
      flaps: lever("flaps", [block("#8d9499", [0, 0, 6], [6, 6, 16]), lathe("#eceae0", [0, 0, 12], [[4, 0], [16, 5], [17, 12], [15.5, 20], [0, 22]], 28).scale(1, 0.34, 1)]),
      trimIndex, flapIndex,
    };
  }

  /** Turns the picture of a knob. What the knob does is not decided here. */
  turnKnob(id: KnobId, detents: number): void {
    const mesh = this.#knobs.get(id);
    if (mesh) mesh.rotation.z -= detents * DETENT_DEG * DEG;
  }

  /** The part of a yoke at a point of the picture, or null where there is none. */
  yokeAt(px: number, py: number, { width, height }: Viewport): YokePart | null {
    if (!this.#yokes[0]!.visible) return null;
    this.#ray.setFromCamera(new Vector2(px / width * 2 - 1, 1 - py / height * 2), this.camera);
    // The column goes on behind the panel, where it is hidden.
    const nearest = this.#yokes.flatMap((yoke) => this.#ray.intersectObject(yoke, true).filter(({ point }) => point.z > PANEL_AT[2]).slice(0, 1).map((hit) => ({ yoke, hit })))
      .sort((a, b) => a.hit.distance - b.hit.distance)[0];
    if (!nearest) return null;
    const { x, y, z } = nearest.yoke.worldToLocal(nearest.hit.point.clone());
    return yokePartAt(x, y, z);
  }

  /**
   * @param settled false while the eye moves to another view: the pictures then keep their sizes, which are costly to change.
   * @param yokeShown the yokes are out of the way in the views from straight in front, or when the pilot has put them away.
   */
  update(r: CockpitReading, camera: Camera, viewport: Viewport, pixelRatio: number, settled: boolean, yokeShown: boolean): void {
    this.camera.position.set(...camera.at);
    this.camera.rotation.set(camera.pitchDeg * DEG, -camera.yawDeg * DEG, 0, "YXZ");
    this.camera.fov = camera.highDeg;
    this.camera.aspect = viewport.width / viewport.height;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    // Does any corner of the picture look back?
    const half = Math.tan(camera.highDeg / 2 * DEG), corner = Math.atan(half * Math.hypot(1, this.camera.aspect)), ahead = Math.acos(Math.cos(camera.yawDeg * DEG) * Math.cos(camera.pitchDeg * DEG));
    for (const mesh of this.#rear) mesh.visible = ahead + corner > Math.PI / 2;

    if (r.layout !== this.#layout) { this.#layout = r.layout; this.#fit(r.layout); }
    /** Pixels per millimeter at a place on the panel. */
    const scaleAt = (x: number, y: number): number => (project(camera, viewport, onPanel(x, y))?.scale ?? 0) * pixelRatio;
    for (const dial of this.#dials) {
      const { x, y, dial: radius } = dial.place;
      if (settled || !dial.pixels) dial.pixels = stepped(scaleAt(x, y) * 2 * radius, DIAL_PIXELS);
      const before = dial.picture.canvas.width;
      if (!dial.picture.draw(r.gauges[dial.id], dial.pixels)) continue;
      this.drawnPictures++;
      if (before !== dial.pixels) dial.texture.dispose();
      dial.texture.needsUpdate = true;
    }
    const draw = (face: Face, content: string, paint: (ctx: Context) => void): void => { this.drawnPictures += Number(face.draw(settled ? scaleAt(face.area.x, face.area.y) : null, this.#mostPixels, content, paint)); };
    draw(this.#print, r.layout.places.map((p) => `${p.id} ${p.x} ${p.y}`).join(), (ctx) => drawPrint(ctx, r.layout));
    draw(this.#lowerPrint, "", drawLowerPrint);
    draw(this.#pedestalPrint, "", drawPedestalPrint);
    draw(this.#placard, "", drawPlacard);
    draw(this.#stack, JSON.stringify(r.stack), (ctx) => drawStack(ctx, r.stack));

    const c = r.controls, last = FLAP_DETENTS_DEG.at(-1)!, { throttle, mixture, flaps, trimIndex, flapIndex } = this.#levers, before = this.#moving();
    throttle.position.z = PUSH_PULL.throttle.out + (PUSH_PULL.throttle.in - PUSH_PULL.throttle.out) * c.throttle;
    mixture.position.z = PUSH_PULL.mixture.out + (PUSH_PULL.mixture.in - PUSH_PULL.mixture.out) * c.mixture;
    flaps.position.y = -flapHandleY(1 - FLAP_DETENTS_DEG.findIndex((d) => d === c.flapsDeg) / (FLAP_DETENTS_DEG.length - 1));
    flapIndex.position.y = -flapHandleY(1 - r.flapsDeg / last);
    const trimY = TRIM_SCALE.top + (TRIM_SCALE.bottom - TRIM_SCALE.top) * (1 + c.pitchTrim) / 2;
    trimIndex.position.set(TRIM_SCALE.x, -trimY, pedestalHeight(trimY) + 1.4);
    this.#trimWheel.rotation.x = c.pitchTrim * 3 * Math.PI;
    for (const yoke of this.#yokes) {
      yoke.visible = yokeShown;
      yoke.position.z = FACE_Z + YOKE.restMm + c.yokePitch * YOKE.slideMm;
      yoke.rotation.z = -c.yokeRoll * YOKE.turnDeg * DEG;
    }
    if (this.#moving() !== before) this.#shadowsMoved();

    const rpm = r.gauges.tachometer, blurred = rpm > BLUR_RPM;
    this.#blades.visible = !blurred;
    this.#blur.visible = blurred;
    // Seen by the pilot, the propeller turns to the right.
    this.#blades.rotation.z -= rpm / 60 * 2 * Math.PI * Math.min(0.1, Math.max(0, r.timeSec - this.#timeSec));
    this.#timeSec = r.timeSec;
  }

  /** Everything that throws a shadow and can move, in half millimeters. */
  #moving(): string {
    const [yoke] = this.#yokes, { throttle, mixture, flaps } = this.#levers;
    return [yoke!.visible ? 1 : 0, yoke!.position.z, yoke!.rotation.z * 130, throttle.position.z, mixture.position.z, flaps.position.y].map((v) => Math.round(v * 2)).join();
  }
}

const withShadows = (all: Object3D): void => all.traverse((o) => { if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) o.castShadow = o.receiveShadow = true; });

/** A faint reflection of the windows on the instrument glasses. */
function glass(): MeshBasicMaterial {
  const canvas = document.createElement("canvas"), size = 128, ctx = canvas.getContext("2d");
  canvas.width = canvas.height = size;
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, size * 0.8, size);
    for (const [at, alpha] of [[0, 0.13], [0.36, 0.06], [0.37, 0.015], [1, 0]] as const) g.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new MeshBasicMaterial({ map: pictureTexture(canvas), transparent: true, depthWrite: false });
}

/** What the eye makes of the turning blades: a faint veil, with a ring where their tips are painted. */
function blurredPropeller(): MeshBasicMaterial {
  const canvas = document.createElement("canvas"), size = 512, ctx = canvas.getContext("2d");
  canvas.width = canvas.height = size;
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, color] of [[0, "40 42 44 / 0.4"], [0.25, "40 42 44 / 0.17"], [0.88, "48 50 52 / 0.06"], [0.92, "150 134 80 / 0.05"], [0.975, "150 134 80 / 0.045"], [1, "150 134 80 / 0"]] as const) g.addColorStop(at, `rgb(${color})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new MeshBasicMaterial({ map: pictureTexture(canvas), transparent: true, depthWrite: false });
}
