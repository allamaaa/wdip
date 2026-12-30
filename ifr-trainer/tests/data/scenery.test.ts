/** The scenery files as they are delivered, against the FAA data and against facts that the build does not use. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { geodesicInverse } from "../../src/geo/geodesy.ts";
import { requireValue } from "../../src/navdata/index.ts";
import { buildAirport, missingScenery, type RunwayScenery } from "../../src/scenery/airport.ts";
import { loadScenery } from "../../src/scenery/index.ts";
import { drawnTiles, tileBounds } from "../../src/scenery/tiles.ts";
import { DEG } from "../../src/units/angles.ts";
import { METERS_PER_FOOT } from "../../src/units/quantity.ts";
import { loadConfig, paths, readLock } from "../../tools/scenery/config.ts";
import { steepest } from "../../tools/scenery/fit.ts";
import { imageFile, jpegSize } from "../../tools/scenery/imagery.ts";
import { sha256 } from "../../tools/pipeline/lock.ts";
import { nav } from "../navData.ts";

const read = async (name: string): Promise<ArrayBuffer> => new Uint8Array(readFileSync(path.join(paths.output, name))).buffer;
const { file, ground } = await loadScenery(read);
const airports = [...nav.airports.values()].map((airport) => ({ airport, runways: buildAirport(airport, ground) }));
const ends = airports.flatMap(({ airport, runways }) => airport.runways.flatMap((r) => r.ends.map((end, i) => ({ airport, end, i: i as 0 | 1, scenery: runways.find((s) => s.id === r.id)!, runway: r }))));

describe("ground", () => {
  it("comes from the locked USGS files", () => expect(file.sources).toEqual(readLock().elevation));
  it("refuses a damaged file", async () => {
    await expect(loadScenery(async (name) => name === "scenery.json" ? read(name) : new Uint8Array(await read(name)).with(100, 7).buffer as ArrayBuffer)).rejects.toThrow(/does not match/);
  });
  it.each(ends.map((e) => [e.end.key, e] as const))("%s: the ground meets the published elevation, close to what the USGS measured", (key, { end }) => {
    const faa = requireValue(end.thresholdElevationFtMsl, "elevation"), position = requireValue(end.landingThreshold, "threshold");
    expect(Math.abs(ground.elevation(position) - faa)).toBeLessThan(0.05);
    const fit = file.runwayFit.find((f) => f.end === key);
    expect(fit?.faaElevationFtMsl).toBe(faa);
    // Beside a runway, 250 m of ground are averaged. A larger difference would mean a wrong place or unit.
    expect(Math.abs(fit!.usgsElevationFtMsl - faa)).toBeLessThan(8);
  });
  it("has runways that are level enough to land on", () => {
    // AC 150/5300-13B allows 1.5% for airliners' runways and 2% for others.
    for (const { runways } of airports) for (const { frames: [f] } of runways) expect(steepest(ground, f.place(0, 0), f.place(0, f.lengthFt))).toBeLessThan(0.015);
  });
  it("reaches at least 40 km beyond every runway", () => {
    const b = { south: file.grid.south, west: file.grid.west, north: file.grid.south + (file.grid.rows - 1) / file.grid.stepsPerDegreeLat, east: file.grid.west + (file.grid.columns - 1) / file.grid.stepsPerDegreeLon };
    for (const { end } of ends) {
      const { latDeg, lonDeg } = requireValue(end.landingThreshold, "threshold");
      expect(Math.min(latDeg - b.south, b.north - latDeg) * 111).toBeGreaterThan(40);
      expect(Math.min(lonDeg - b.west, b.east - lonDeg) * 111 * Math.cos(latDeg * DEG)).toBeGreaterThan(40);
    }
  });
  it("is covered by tiles exactly once, with the finest ones at the runways", () => {
    const drawn = drawnTiles(file.tiles), { tileRows, tileColumns } = loadConfig();
    expect(drawn.reduce((sum, t) => sum + 16 ** -t.level, 0)).toBeCloseTo(tileRows * tileColumns, 9);
    for (const { end } of ends) {
      const { latDeg, lonDeg } = requireValue(end.landingThreshold, "threshold");
      const here = drawn.filter((t) => { const b = tileBounds(ground, t, file.cellsPerTile); return latDeg >= b.south && latDeg < b.north && lonDeg >= b.west && lonDeg < b.east; });
      expect(here.map((t) => t.level)).toEqual([2]);
    }
  });
});

describe("photographs", () => {
  it("cover every tile, undamaged and in the intended size", () => {
    const { imagePixels } = loadConfig(), { imagery } = readLock();
    expect(Object.keys(imagery!.files).length).toBe(file.tiles.length);
    for (const tile of file.tiles) {
      const bytes = readFileSync(path.join(paths.output, tile.image!.file)), pixels = imagePixels[tile.level]!;
      expect(tile.image!.file).toBe(imageFile(tile));
      expect(sha256(bytes)).toBe(tile.image!.sha256);
      expect(jpegSize(bytes)).toEqual({ width: pixels, height: pixels });
    }
  });
  it("are the only ones in the folder", () => expect(readdirSync(path.join(paths.output, "images")).map((f) => `images/${f}`).sort()).toEqual(file.tiles.map((t) => t.image!.file).sort()));
  it("name their source and date", () => expect(file.imagery).toEqual({ title: expect.stringContaining("USDA"), service: expect.stringContaining("nationalmap.gov"), retrievedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }));
});

describe("airports", () => {
  it("contain nothing that this program cannot draw", () => expect(airports.flatMap(({ airport }) => missingScenery(airport))).toEqual([]));
  it("report what is not supported instead of drawing something else", () => {
    const [{ airport }] = airports as [typeof airports[number]], strange = structuredClone(airport) as { runways: { surface: string; ends: { approachLights: string | null }[] }[] };
    strange.runways[0]!.surface = "TURF";
    strange.runways[0]!.ends[1]!.approachLights = "ALSF2";
    expect(missingScenery(strange as unknown as typeof airport)).toEqual([expect.stringContaining("surface TURF"), expect.stringContaining("approach lights ALSF2")]);
  });
  it.each(ends.filter((e) => e.i === 0).map((e) => [e.runway.id, e] as const))("%s has its published length", (_, { runway, scenery }) => {
    // The length comes from the two thresholds, and the published one from a survey: 2 ft apart at most.
    expect(Math.abs(scenery.frames[0].lengthFt - requireValue(runway.lengthFt, "length"))).toBeLessThan(2);
  });
  it("draws runways with precision markings over the others", () => {
    const order = Object.fromEntries(airports.map(({ airport, runways }) => [airport.ident, runways.map((r) => r.id)]));
    expect(order["KGFK"]!.at(-1)).toBe("17R/35L");
    expect(order["KFAR"]!.at(-1)).toBe("18/36");
  });
  it("puts no light on the pavement of another runway, except those of high intensity", () => {
    for (const { airport, runways } of airports) {
      for (const r of runways) {
        if (airport.runways.find((x) => x.id === r.id)!.edgeLights === "HIGH") continue;
        for (const other of runways) if (other.id !== r.id) for (const l of r.lights) expect(onPavement(other, r.frames[l.end].place(l.right, l.up))).toBe(false);
      }
    }
  });
});

const onPavement = ({ frames: [f], widthFt }: RunwayScenery, at: { latDeg: number; lonDeg: number }): boolean => {
  const { distance, initialBearing } = geodesicInverse(f.place(0, 0), at), feet = distance / METERS_PER_FOOT, off = (initialBearing - f.bearing) * DEG;
  return Math.abs(feet * Math.sin(off)) < widthFt / 2 && feet * Math.cos(off) > 0 && feet * Math.cos(off) < f.lengthFt;
};

describe("PAPI", () => {
  const units = (scenery: RunwayScenery, i: 0 | 1) => scenery.lights.filter((l) => l.end === i && l.papiDeg !== null);
  it("crosses every threshold at the published height", () => {
    for (const { end, i, scenery } of ends) {
      const [unit] = units(scenery, i), f = scenery.frames[i];
      if (!end.vgsi) { expect(unit).toBeUndefined(); continue; }
      const slope = Math.tan(requireValue(end.vgsi.angleDeg, "angle") * DEG), crossing = ground.elevation(f.place(0, unit!.up)) + slope * unit!.up - ground.elevation(f.place(0, 0));
      expect(crossing).toBeCloseTo(requireValue(end.vgsi.tchFt, "crossing height"), 1);
    }
  });
  /**
   * An independent check. The current charts of KFAR ILS 18 and 36 say "VGSI and ILS glidepath not coincident", and the chart of
   * KGFK ILS 35L does not. FAA Order JO 6850.2C lets the two differ by 30 ft along the runway where they should coincide.
   */
  it.each([["runway:KGFK/35L", true], ["runway:KFAR/18", false], ["runway:KFAR/36", false]] as const)("%s: beside the glideslope antenna is %s", (key, coincident) => {
    const { airport, i, scenery } = ends.find((e) => e.end.key === key)!, f = scenery.frames[i];
    const { distance, initialBearing } = geodesicInverse(f.place(0, 0), requireValue(airport.localizers.find((l) => l.runwayEnd === key)!.glideslope!.position, "antenna"));
    const antenna = distance / METERS_PER_FOOT * Math.cos((initialBearing - f.bearing) * DEG);
    expect(Math.abs(units(scenery, i)[0]!.up - antenna) < 30).toBe(coincident);
  });
});
