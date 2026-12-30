/** What the pilot sees through the windshield. It only draws: nothing here changes the flight. */
import { Euler, Matrix4, PerspectiveCamera, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import type { Camera } from "../cockpit/head.ts";
import type { ReadFile } from "../files.ts";
import type { LatLon } from "../geo/geodesy.ts";
import type { AirportFile } from "../navdata/index.ts";
import { buildAirport } from "../scenery/airport.ts";
import type { Scenery } from "../scenery/index.ts";
import { PILOT_EYE_M } from "../sim/aircraft.ts";
import { DEG } from "../units/angles.ts";
import { CockpitView } from "./cockpit/cockpitView.ts";
import { MIDDLE_X } from "../cockpit/layout.ts";
import type { Model } from "./cockpit/modelFile.ts";
import { lightPoints, pavementMesh, type LightUniforms } from "./airportMesh.ts";
import { EXTINCTION, haze, inHaze, sky } from "./atmosphere.ts";
import { SceneFrame, type Pose, type Vec3 } from "./frame.ts";
import { Terrain } from "./terrain.ts";

/** Angles of view. A low and wide window shows more to the sides rather than less up and down. */
const WIDE_DEG = 75, LEAST_HIGH_DEG = 30;
/** An afternoon in summer, as on the photographs of the ground. Milestone 7 brings the time of day. */
const SUN = { azimuthTrueDeg: 215, elevationDeg: 40 };
/** This part of the depth belongs to the cockpit. */
const COCKPIT_DEPTH = 0.02;
/** The haze leaves a thousandth of the contrast at the far end. */
const NEAR_M = 1, FAR_M = 90_000;
/**
 * Illuminance at the eye, in lux, at which a lamp becomes visible by day. It is chosen so that a PAPI is seen from 5 miles, as the
 * Aeronautical Information Manual says (2-1-2). ICAO Annex 3 uses 0.0001 for a normal and 0.001 for a bright day.
 */
const PAPI_CANDELA = 30_000, PAPI_RANGE_M = 5 * 1609.344;
const DAYLIGHT_THRESHOLD_LUX = PAPI_CANDELA * Math.exp(-EXTINCTION * PAPI_RANGE_M) / PAPI_RANGE_M ** 2;

/** Moves everything that this camera draws into a part of the depth, from 0 near to 1 far. The matrix for pointing at things stays as it is. */
export function depthPart(camera: PerspectiveCamera, from: number, to: number): void {
  camera.updateProjectionMatrix();
  // Depth is stored from 0 to 1, but the matrix gives -1 to 1.
  const e = camera.projectionMatrix.elements;
  for (let i = 0; i < 16; i += 4) e[i + 2] = e[i + 2]! * (to - from) + e[i + 3]! * (from + to - 1);
}

export class WorldView {
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(LEAST_HIGH_DEG, 1, NEAR_M, FAR_M);
  readonly #frame: SceneFrame;
  readonly #terrain: Terrain;
  readonly #sky = sky();
  readonly #lights: LightUniforms = {
    time: { value: 0 }, extinction: { value: EXTINCTION }, threshold: { value: DAYLIGHT_THRESHOLD_LUX }, pixelsPerRadian: { value: 1 }, pixelRatio: { value: 1 },
  };
  #size = "";
  readonly hasCockpit: boolean;

  /** @param cabin null if it could not be loaded: there is no 3D cockpit then. Throws when the browser has no WebGL. */
  constructor(canvas: HTMLCanvasElement, { file, ground }: Scenery, airports: Iterable<AirportFile>, readImage: ReadFile, cabin: Model | null, { largestPhotographPixels = Infinity, sunlit = true } = {}) {
    this.hasCockpit = cabin !== null;
    this.#newCockpit = () => {
      if (!cabin) throw new Error("the cabin is not loaded");
      return new CockpitView(this.#renderer, cabin, sunlit);
    };
    this.#renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.#renderer.outputColorSpace = SRGBColorSpace;
    this.#renderer.info.autoReset = false;
    this.#frame = new SceneFrame(ground.position((ground.shape.rows - 1) / 2, (ground.shape.columns - 1) / 2));
    this.#terrain = new Terrain(file.tiles, file.cellsPerTile, ground, this.#frame, readImage, largestPhotographPixels);
    canvas.addEventListener("webglcontextlost", () => this.#terrain.forget());
    // The light in the cabin was drawn by the graphics card itself, and is lost with the rest. A new cockpit has all of it again.
    canvas.addEventListener("webglcontextrestored", () => { this.#cockpit = null; });
    this.#scene.fog = haze();
    this.#scene.add(this.#sky.mesh, this.#terrain.group);
    for (const airport of airports) {
      const runways = buildAirport(airport, ground), at: LatLon = runways[0]!.frames[0].place(0, 0), origin = this.#frame.point(at, ground.heightM(at));
      const pavement = pavementMesh(runways, ground, this.#frame, origin);
      inHaze(pavement.material as Parameters<typeof inHaze>[0]);
      this.#scene.add(pavement, lightPoints(runways, ground, this.#frame, origin, at, this.#lights));
    }
  }

  /** The 3D cockpit. It is built when it is first needed. */
  get cockpit(): CockpitView {
    return (this.#cockpit ??= this.#newCockpit());
  }
  #cockpit: CockpitView | null = null;
  readonly #newCockpit: () => CockpitView;

  /** Size of the picture in CSS pixels, and device pixels for each of them. */
  get viewport(): { readonly width: number; readonly height: number; readonly pixelRatio: number } {
    const { clientWidth: width, clientHeight: height } = this.#renderer.domElement;
    return { width, height, pixelRatio: Math.min(2, devicePixelRatio) };
  }

  /**
   * @param timeSec time of the flight, for the flashing lights: they stand still in a pause.
   * @param head the pilot's head in the 3D cockpit, which is then drawn too. Null for a window without a cockpit.
   */
  draw(pose: Pose, timeSec: number, head: Camera | null = null): void {
    const { width, height } = this.viewport;
    if (width === 0 || height === 0) return;
    this.#resize(head?.highDeg ?? fieldOfView(width / height).high);
    const camera = this.#camera;
    placeEye(camera, this.#frame, pose, head);
    this.#sky.mesh.position.copy(camera.position);
    this.#sky.up.set(...this.#frame.axes(pose.position, 0).up);
    this.#lights.time.value = timeSec;
    this.#terrain.update(camera.position);
    const renderer = this.#renderer;
    renderer.info.reset();
    renderer.autoClear = true;
    if (!head) {
      renderer.render(this.#scene, camera);
      return;
    }
    const { forward, right, up } = this.#frame.attitude(pose), sun = this.#sunFrom(pose.position), along = (a: Vec3): number => a[0] * sun[0] + a[1] * sun[1] + a[2] * sun[2];
    this.cockpit.shineFrom([along(right), along(up), -along(forward)]);
    // The cockpit has its own scale of depth: millimeters instead of miles. It comes first and takes the nearest part of the depth, so that the graphics
    // card needs no time for the ground behind the panel. What is between the pilot and the ground, but can be seen through, comes last.
    depthPart(this.cockpit.camera, 0, COCKPIT_DEPTH);
    depthPart(camera, COCKPIT_DEPTH, 1);
    renderer.render(this.cockpit.scene, this.cockpit.camera);
    renderer.autoClear = false;
    renderer.render(this.#scene, camera);
    renderer.render(this.cockpit.veil, this.cockpit.camera);
  }

  /** Direction to the sun at this place. */
  #sunFrom(at: LatLon): Vec3 {
    const { forward, up } = this.#frame.axes(at, SUN.azimuthTrueDeg), high = Math.sin(SUN.elevationDeg * DEG), flat = Math.cos(SUN.elevationDeg * DEG);
    return [0, 1, 2].map((i) => forward[i]! * flat + up[i]! * high) as unknown as Vec3;
  }

  /** Numbers for the performance check. */
  get load(): { readonly triangles: number; readonly calls: number; readonly textures: number; readonly settled: boolean } {
    const { render, memory } = this.#renderer.info;
    return { triangles: render.triangles, calls: render.calls, textures: memory.textures, settled: this.#terrain.settled };
  }

  #resize(highDeg: number): void {
    const { width, height, pixelRatio } = this.viewport, size = `${width} ${height} ${pixelRatio}`;
    if (size !== this.#size) {
      this.#size = size;
      this.#renderer.setPixelRatio(pixelRatio);
      this.#renderer.setSize(width, height, false);
    }
    this.#camera.fov = highDeg;
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    this.#lights.pixelsPerRadian.value = height / 2 / Math.tan(highDeg / 2 * DEG);
    this.#lights.pixelRatio.value = pixelRatio;
  }
}

/** Puts the camera for the view outside where the pilot's eye is, and turns it with the aircraft and the head. */
export function placeEye(camera: PerspectiveCamera, frame: SceneFrame, pose: Pose, head: Camera | null): void {
  const { forward, right, up } = frame.attitude(pose), at = frame.point(pose.position, pose.heightM);
  // The eye in meters from the center of gravity. In the cockpit the pilot sits on the left, and can lean.
  const eye = head ? { right: (head.at[0] - MIDDLE_X) / 1000, up: PILOT_EYE_M.up + head.at[1] / 1000, forward: PILOT_EYE_M.forward - head.at[2] / 1000 } : { ...PILOT_EYE_M, right: 0 };
  camera.position.set(...[0, 1, 2].map((i) => at[i]! + forward[i]! * eye.forward + up[i]! * eye.up + right[i]! * eye.right) as [number, number, number]);
  camera.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...forward).negate()));
  if (head) camera.quaternion.multiply(new Quaternion().setFromEuler(new Euler(head.pitchDeg * DEG, -head.yawDeg * DEG, 0, "YXZ")));
  camera.updateMatrixWorld();
}

/** Angles of view in degrees, for a window of this width divided by height. */
export function fieldOfView(aspect: number): { readonly wide: number; readonly high: number } {
  const other = (deg: number, factor: number): number => 2 * Math.atan(Math.tan(deg / 2 * DEG) * factor) / DEG;
  const high = Math.max(LEAST_HIGH_DEG, Math.min(WIDE_DEG, other(WIDE_DEG, 1 / aspect)));
  return { high, wide: other(high, aspect) };
}
