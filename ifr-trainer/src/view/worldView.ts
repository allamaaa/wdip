/** What the pilot sees through the windshield. It only draws: nothing here changes the flight. */
import { Matrix4, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import type { ReadFile } from "../files.ts";
import type { LatLon } from "../geo/geodesy.ts";
import type { AirportFile } from "../navdata/index.ts";
import { buildAirport } from "../scenery/airport.ts";
import type { Scenery } from "../scenery/index.ts";
import { PILOT_EYE_M } from "../sim/aircraft.ts";
import { DEG } from "../units/angles.ts";
import { lightPoints, pavementMesh, type LightUniforms } from "./airportMesh.ts";
import { EXTINCTION, haze, inHaze, sky } from "./atmosphere.ts";
import { SceneFrame, type Pose } from "./frame.ts";
import { Terrain } from "./terrain.ts";

/** Angles of view. A low and wide window shows more to the sides rather than less up and down. */
const WIDE_DEG = 75, LEAST_HIGH_DEG = 30;
/** The haze leaves a thousandth of the contrast at the far end. */
const NEAR_M = 1, FAR_M = 90_000;
/**
 * Illuminance at the eye, in lux, at which a lamp becomes visible by day. It is chosen so that a PAPI is seen from 5 miles, as the
 * Aeronautical Information Manual says (2-1-2). ICAO Annex 3 uses 0.0001 for a normal and 0.001 for a bright day.
 */
const PAPI_CANDELA = 30_000, PAPI_RANGE_M = 5 * 1609.344;
const DAYLIGHT_THRESHOLD_LUX = PAPI_CANDELA * Math.exp(-EXTINCTION * PAPI_RANGE_M) / PAPI_RANGE_M ** 2;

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
  readonly #basis = new Matrix4();
  #size = "";

  /** Throws when the browser has no WebGL. */
  constructor(canvas: HTMLCanvasElement, { file, ground }: Scenery, airports: Iterable<AirportFile>, readImage: ReadFile, { largestPhotographPixels = Infinity } = {}) {
    this.#renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.#renderer.outputColorSpace = SRGBColorSpace;
    this.#frame = new SceneFrame(ground.position((ground.shape.rows - 1) / 2, (ground.shape.columns - 1) / 2));
    this.#terrain = new Terrain(file.tiles, file.cellsPerTile, ground, this.#frame, readImage, largestPhotographPixels);
    canvas.addEventListener("webglcontextlost", () => this.#terrain.forget());
    this.#scene.fog = haze();
    this.#scene.add(this.#sky.mesh, this.#terrain.group);
    for (const airport of airports) {
      const runways = buildAirport(airport, ground), at: LatLon = runways[0]!.frames[0].place(0, 0), origin = this.#frame.point(at, ground.heightM(at));
      const pavement = pavementMesh(runways, ground, this.#frame, origin);
      inHaze(pavement.material as Parameters<typeof inHaze>[0]);
      this.#scene.add(pavement, lightPoints(runways, ground, this.#frame, origin, at, this.#lights));
    }
  }

  /** @param timeSec time of the flight, for the flashing lights: they stand still in a pause. */
  draw(pose: Pose, timeSec: number): void {
    this.#resize();
    const camera = this.#camera, { forward, right, up } = this.#frame.attitude(pose), at = this.#frame.point(pose.position, pose.heightM);
    camera.position.set(...[0, 1, 2].map((i) => at[i]! + forward[i]! * PILOT_EYE_M.forward + up[i]! * PILOT_EYE_M.up) as [number, number, number]);
    camera.quaternion.setFromRotationMatrix(this.#basis.makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...forward).negate()));
    camera.updateMatrixWorld();
    this.#sky.mesh.position.copy(camera.position);
    this.#sky.up.set(...this.#frame.axes(pose.position, 0).up);
    this.#lights.time.value = timeSec;
    this.#terrain.update(camera.position);
    this.#renderer.render(this.#scene, camera);
  }

  /** Numbers for the performance check. */
  get load(): { readonly triangles: number; readonly calls: number; readonly textures: number; readonly settled: boolean } {
    const { render, memory } = this.#renderer.info;
    return { triangles: render.triangles, calls: render.calls, textures: memory.textures, settled: this.#terrain.settled };
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#renderer.domElement, ratio = Math.min(2, devicePixelRatio), size = `${width} ${height} ${ratio}`;
    if (size === this.#size || width === 0 || height === 0) return;
    this.#size = size;
    this.#renderer.setPixelRatio(ratio);
    this.#renderer.setSize(width, height, false);
    const { high } = fieldOfView(width / height);
    this.#camera.fov = high;
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    this.#lights.pixelsPerRadian.value = height / 2 / Math.tan(high / 2 * DEG);
    this.#lights.pixelRatio.value = ratio;
  }
}

/** Angles of view in degrees, for a window of this width divided by height. */
export function fieldOfView(aspect: number): { readonly wide: number; readonly high: number } {
  const other = (deg: number, factor: number): number => 2 * Math.atan(Math.tan(deg / 2 * DEG) * factor) / DEG;
  const high = Math.max(LEAST_HIGH_DEG, Math.min(WIDE_DEG, other(WIDE_DEG, 1 / aspect)));
  return { high, wide: other(high, aspect) };
}
