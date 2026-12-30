import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LatLon } from "../../src/geo/geodesy.ts";
import { loadNavData, PRACTICE_NOTICE, requireValue, type NavData } from "../../src/navdata/index.ts";
import { Ground, type GridShape } from "../../src/scenery/ground.ts";
import { SCENERY_VERSION, scenerySchema, TILE_SPLIT, type SceneryFile, type Source, type Tile } from "../../src/scenery/schema.ts";
import { tileBounds, type TileIndex } from "../../src/scenery/tiles.ts";
import { DEG } from "../../src/units/angles.ts";
import { METERS_PER_FOOT } from "../../src/units/quantity.ts";
import { paths as navPaths } from "../pipeline/config.ts";
import { sha256 } from "../pipeline/lock.ts";
import { cached, CELLS_PER_TILE, loadConfig, paths, readLock, STEPS_PER_DEGREE, type SceneryConfig } from "./config.ts";
import { GridAverage, readElevation } from "./elevation.ts";
import { imageFile, lockedImage } from "./imagery.ts";
import { fitGround, steepest, type ControlPoint } from "./fit.ts";

const OFFSET_M = 0, SCALE_M = 0.01;

export const gridShape = (c: SceneryConfig): GridShape => ({
  south: c.south, west: c.west, stepsPerDegreeLat: STEPS_PER_DEGREE.lat, stepsPerDegreeLon: STEPS_PER_DEGREE.lon,
  rows: c.tileRows * CELLS_PER_TILE + 1, columns: c.tileColumns * CELLS_PER_TILE + 1,
});

export const readNavData = (): Promise<NavData> =>
  loadNavData(async (name) => new Uint8Array(readFileSync(path.join(navPaths.output, name))).buffer);

function readLocked(source: Source): ArrayBuffer {
  if (!existsSync(cached(source))) throw new Error(`${cached(source)} is missing. Run \`npm run scenery:fetch\`.`);
  const data = readFileSync(cached(source));
  if (sha256(data) !== source.sha256) throw new Error(`${cached(source)} does not match data/scenery.lock.json`);
  return new Uint8Array(data).buffer;
}

/** Both thresholds of every runway, with the elevations that the FAA publishes. */
export const runwayThresholds = (nav: NavData): (readonly [ControlPoint, ControlPoint])[] =>
  [...nav.airports.values()].flatMap((airport) => airport.runways.map(({ ends }) => {
    const point = (end: typeof ends[number]): ControlPoint => ({
      end: end.key, position: requireValue(end.landingThreshold, `threshold of ${end.key}`),
      heightM: requireValue(end.thresholdElevationFtMsl, `elevation of ${end.key}`) * METERS_PER_FOOT,
    });
    return [point(ends[0]), point(ends[1])] as const;
  }));

/** Points at most 100 m apart along every runway. */
export function alongRunways(runways: ReturnType<typeof runwayThresholds>): LatLon[] {
  return runways.flatMap(([{ position: a }, { position: b }]) => Array.from({ length: 51 }, (_, i) => (
    { latDeg: a.latDeg + (b.latDeg - a.latDeg) * i / 50, lonDeg: a.lonDeg + (b.lonDeg - a.lonDeg) * i / 50 })));
}

/** Covers the region with tiles, finer ones near the runways. */
export function tileTree(config: SceneryConfig, ground: Pick<Ground, "position">, points: readonly LatLon[]): TileIndex[] {
  const split = (tile: TileIndex): TileIndex[] => {
    const within = config.refineWithinKm[tile.level];
    if (within === undefined) return [tile];
    const b = tileBounds(ground, tile, CELLS_PER_TILE);
    const near = points.some(({ latDeg, lonDeg }) => {
      const north = Math.max(b.south - latDeg, 0, latDeg - b.north) * 111.2, east = Math.max(b.west - lonDeg, 0, lonDeg - b.east) * 111.32 * Math.cos(latDeg * DEG);
      return Math.hypot(north, east) < within;
    });
    if (!near) return [tile];
    return [tile, ...Array.from({ length: TILE_SPLIT ** 2 }, (_, i) => split({
      level: tile.level + 1, row: tile.row * TILE_SPLIT + Math.floor(i / TILE_SPLIT), column: tile.column * TILE_SPLIT + i % TILE_SPLIT,
    })).flat()];
  };
  return Array.from({ length: config.tileRows * config.tileColumns }, (_, i) =>
    split({ level: 0, row: Math.floor(i / config.tileColumns), column: i % config.tileColumns })).flat();
}

/** The scenery files by name, and the report. The same USGS files always give the same bytes. */
async function produce(): Promise<{ readonly files: ReadonlyMap<string, Uint8Array>; readonly report: string }> {
  const config = loadConfig(), lock = readLock(), shape = gridShape(config), nav = await readNavData();
  const average = new GridAverage(shape);
  for (const source of lock.elevation) average.add(source.id, await readElevation(source.id, readLocked(source)));
  const usgs = average.result(), usgsGround = new Ground(shape, usgs);
  const runways = runwayThresholds(nav), ends = runways.flat();
  const fitted = fitGround(shape, usgs, ends);

  const bytes = new Uint8Array(2 * fitted.length), view = new DataView(bytes.buffer);
  fitted.forEach((h, i) => {
    const stored = Math.round((h - OFFSET_M) / SCALE_M);
    if (stored < 0 || stored > 0xffff) throw new Error(`a height of ${h} m does not fit into 16 bits`);
    view.setUint16(2 * i, stored, true);
  });
  const file = "heights.bin", grid = { ...shape, offsetM: OFFSET_M, scaleM: SCALE_M, file, sha256: sha256(bytes) };
  const ground = Ground.decode(grid, bytes.buffer), toFeet = (m: number): number => Math.round(m / METERS_PER_FOOT * 10) / 10;
  const { imagery } = lock;
  if (!imagery) throw new Error("the photographs are missing. Run `npm run scenery:fetch`.");
  const images = new Map<string, Uint8Array>();
  const tiles: Tile[] = tileTree(config, ground, alongRunways(runways)).map((tile) => {
    const image = lockedImage(tile, imagery);
    images.set(imageFile(tile), image);
    return { ...tile, image: { file: imageFile(tile), sha256: sha256(image) } };
  });
  const scenery: SceneryFile = {
    schemaVersion: SCENERY_VERSION, notice: PRACTICE_NOTICE, sources: lock.elevation, grid,
    runwayFit: ends.map((p) => ({ end: p.end, faaElevationFtMsl: toFeet(p.heightM), usgsElevationFtMsl: toFeet(usgsGround.heightM(p.position)) })),
    cellsPerTile: CELLS_PER_TILE, tiles, imagery: { title: imagery.title, service: imagery.service, retrievedOn: imagery.retrievedOn },
  };

  const report = [
    "# Scenery report", "", "Written by `npm run scenery:build`. Do not edit.", "",
    "## Runway ends: elevation in feet above mean sea level", "",
    "| Runway end | FAA threshold | USGS ground, averaged | Shift | Ground in the simulator |", "| --- | --- | --- | --- | --- |",
    ...ends.map((p, i) => {
      const { faaElevationFtMsl: faa, usgsElevationFtMsl: was } = scenery.runwayFit[i]!;
      return `| ${p.end.replace("runway:", "")} | ${faa.toFixed(1)} | ${was.toFixed(1)} | ${(faa - was).toFixed(1)} | ${ground.elevation(p.position).toFixed(1)} |`;
    }), "",
    "## Steepest 100 m of each runway", "", "| Runway | Slope in the simulator |", "| --- | --- |",
    ...runways.map(([a, b]) => `| ${a.end.replace("runway:", "")} - ${b.end.split("/")[1]} | ${(100 * steepest(ground, a.position, b.position)).toFixed(2)}% |`), "",
    "## Photographs", "", imagery.title, "", "| Level | Tiles | Meters per pixel, north-south | Size, MB |", "| --- | --- | --- | --- |",
    ...config.imagePixels.map((pixels, level) => {
      const files = tiles.filter((t) => t.level === level).map((t) => images.get(imageFile(t))!), degrees = CELLS_PER_TILE / TILE_SPLIT ** level / STEPS_PER_DEGREE.lat;
      return `| ${level} | ${files.length} | ${(degrees * 111_200 / pixels).toFixed(1)} | ${(files.reduce((sum, f) => sum + f.length, 0) / 1e6).toFixed(1)} |`;
    }), "",
  ].join("\n");
  return { files: new Map([...images, [file, bytes], ["scenery.json", new TextEncoder().encode(`${JSON.stringify(scenerySchema.parse(scenery))}\n`)]]), report };
}

export async function buildScenery(): Promise<void> {
  const { files, report } = await produce();
  rmSync(paths.output, { recursive: true, force: true });
  for (const [name, bytes] of files) {
    mkdirSync(path.dirname(path.join(paths.output, name)), { recursive: true });
    writeFileSync(path.join(paths.output, name), bytes);
  }
  writeFileSync(paths.report, report);
  console.log(report);
}

/** Builds again from the locked USGS files, and compares every byte with what is in the repository. */
export async function verifyScenery(): Promise<void> {
  const { files, report } = await produce(), differing: string[] = [];
  const present = readdirSync(paths.output, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.relative(paths.output, path.join(e.parentPath, e.name)).split(path.sep).join("/"));
  for (const name of new Set([...present, ...files.keys()])) {
    const wanted = files.get(name);
    if (!wanted || !present.includes(name) || !readFileSync(path.join(paths.output, name)).equals(wanted)) differing.push(name);
  }
  if (readFileSync(paths.report, "utf8") !== report) differing.push("scenery-report.md");
  if (differing.length) throw new Error(`these files are not what the build makes: ${differing.join(", ")}`);
  console.log(`${files.size} scenery files match a new build`);
}
