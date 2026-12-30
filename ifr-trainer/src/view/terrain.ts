/** The ground: one mesh for each tile, exactly on the surface that the wheels touch, with the sharpest photograph that is loaded. */
import { BufferAttribute, BufferGeometry, Color, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace, Texture, type Vector3 } from "three";
import type { ReadFile } from "../files.ts";
import type { Ground } from "../scenery/ground.ts";
import type { Tile } from "../scenery/schema.ts";
import { cellsOf, drawnTiles, parentOf, placeWithin, tileKey } from "../scenery/tiles.ts";
import { inHaze } from "./atmosphere.ts";
import { subtract, type SceneFrame, type Vec3 } from "./frame.ts";

/** Color of ground without a photograph. */
const BARE = new Color(0x7f8a63), PHOTOGRAPHED = new Color(0xffffff);
/** Photographs of each level are loaded when the camera comes closer than this, in meters, and dropped at a greater distance. */
const LOAD_WITHIN_M = [80_000, 22_000, 7_000], DROP_FACTOR = 1.3, PARALLEL_DOWNLOADS = 4;

interface Photograph { readonly tile: Tile; readonly middle: Vec3; readonly radius: number; texture: Texture | null; state: "absent" | "loading" | "ready" | "failed" }
interface Piece { readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>; readonly candidates: readonly { readonly photograph: Photograph; readonly uv: BufferAttribute }[]; shown: Photograph | null }

/** Triangles of a square of cells. Each cell is cut from its south-west to its north-east corner, like `Ground`. */
function triangles(cells: number): BufferAttribute {
  const indices = new Uint16Array(6 * cells * cells);
  let i = 0;
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const southWest = row * (cells + 1) + column, northWest = southWest + cells + 1;
      indices.set([southWest, southWest + 1, northWest + 1, southWest, northWest + 1, northWest], i);
      i += 6;
    }
  }
  return new BufferAttribute(indices, 1);
}

function drop(p: Photograph): void {
  p.texture?.dispose();
  p.texture = null;
  p.state = "absent";
}

export class Terrain {
  readonly group = new Group();
  readonly #photographs: readonly Photograph[];
  readonly #pieces: readonly Piece[];
  readonly #read: ReadFile;
  readonly #largestPixels: number;
  #downloads = 0;

  /** @param largestPixels wider photographs are made smaller, to save graphics memory. */
  constructor(tiles: readonly Tile[], cellsPerTile: number, ground: Ground, frame: SceneFrame, readImage: ReadFile, largestPixels: number) {
    this.#read = readImage;
    this.#largestPixels = largestPixels;
    const shared = new Map<string, BufferAttribute>();
    const cached = (key: string, make: () => BufferAttribute): BufferAttribute => {
      const found = shared.get(key) ?? make();
      shared.set(key, found);
      return found;
    };
    const vertex = (tile: Tile, cells: number, row: number, column: number): Vec3 =>
      frame.point(ground.position(tile.row * cells + row, tile.column * cells + column), ground.at(tile.row * cells + row, tile.column * cells + column));
    const photographs = new Map(tiles.filter((t) => t.image).map((tile): [string, Photograph] => {
      const cells = cellsOf(tile.level, cellsPerTile), middle = vertex(tile, cells, cells / 2, cells / 2);
      return [tileKey(tile), { tile, middle, radius: Math.hypot(...subtract(vertex(tile, cells, 0, 0), middle)), texture: null, state: "absent" }];
    }));
    this.#photographs = [...photographs.values()];

    this.#pieces = drawnTiles(tiles).map((tile) => {
      const cells = cellsOf(tile.level, cellsPerTile), side = cells + 1, origin = vertex(tile, cells, cells / 2, cells / 2), positions = new Float32Array(3 * side * side);
      for (let row = 0; row < side; row++) {
        for (let column = 0; column < side; column++) positions.set(subtract(vertex(tile, cells, row, column), origin), 3 * (row * side + column));
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(positions, 3));
      geometry.setIndex(cached(`index ${cells}`, () => triangles(cells)));
      geometry.computeBoundingSphere();
      const mesh = new Mesh(geometry, inHaze(new MeshBasicMaterial({ color: BARE })));
      mesh.position.set(...origin);
      const candidates: { photograph: Photograph; uv: BufferAttribute }[] = [];
      for (let t: Pick<Tile, "level" | "row" | "column"> | null = tile; t; t = parentOf(t)) {
        const photograph = photographs.get(tileKey(t));
        if (!photograph) continue;
        const { east, north, share } = placeWithin(tile, t);
        candidates.push({ photograph, uv: cached(`uv ${cells} ${east} ${north} ${share}`, () => new BufferAttribute(new Float32Array(
          Array.from({ length: side * side }, (_, i) => [east + share * (i % side) / cells, north + share * Math.floor(i / side) / cells]).flat()), 2)) });
      }
      this.group.add(mesh);
      return { mesh, candidates, shown: null };
    });
  }

  /** Loads what comes near, drops what is far away, and gives each piece its sharpest photograph. */
  update(camera: Vector3): void {
    const wanted: { photograph: Photograph; distance: number }[] = [];
    for (const p of this.#photographs) {
      const distance = Math.max(0, Math.hypot(camera.x - p.middle[0], camera.y - p.middle[1], camera.z - p.middle[2]) - p.radius), within = LOAD_WITHIN_M[p.tile.level] ?? 0;
      if (p.state === "absent" && distance < within) wanted.push({ photograph: p, distance: distance / within });
      if (p.state === "ready" && distance > within * DROP_FACTOR) {
        drop(p);
      }
    }
    // The coarse ones first: they are small, and cover everything.
    wanted.sort((a, b) => a.photograph.tile.level - b.photograph.tile.level || a.distance - b.distance);
    for (const { photograph } of wanted.slice(0, Math.max(0, PARALLEL_DOWNLOADS - this.#downloads))) void this.#load(photograph);
    for (const piece of this.#pieces) {
      const best = piece.candidates.find((c) => c.photograph.texture !== null), shown = best?.photograph ?? null;
      if (shown === piece.shown) continue;
      const { material, geometry } = piece.mesh, hadMap = material.map !== null;
      if (best) geometry.setAttribute("uv", best.uv);
      material.map = shown?.texture ?? null;
      material.color = shown ? PHOTOGRAPHED : BARE;
      if (hadMap !== (material.map !== null)) material.needsUpdate = true;
      piece.shown = shown;
    }
  }

  /** After the graphics card has lost its memory. The photographs are loaded again. */
  forget(): void {
    for (const p of this.#photographs) if (p.state === "ready") drop(p);
  }

  /** Every photograph near the camera is there. */
  get settled(): boolean {
    return this.#downloads === 0;
  }

  async #load(p: Photograph): Promise<void> {
    p.state = "loading";
    this.#downloads++;
    try {
      let picture = await createImageBitmap(new Blob([await this.#read(p.tile.image!.file)]), { imageOrientation: "flipY", colorSpaceConversion: "none" });
      if (picture.width > this.#largestPixels) {
        const full = picture;
        picture = await createImageBitmap(full, { resizeWidth: this.#largestPixels, resizeHeight: this.#largestPixels, resizeQuality: "medium" });
        full.close();
      }
      const texture = new Texture(picture);
      texture.onUpdate = () => picture.close(); // The graphics card has its own copy now.
      texture.flipY = false; // Already done: the graphics card cannot turn an ImageBitmap over.
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.anisotropy = 8;
      texture.needsUpdate = true;
      p.texture = texture;
      p.state = "ready";
    } catch (error) {
      p.state = "failed"; // The coarser photograph stays. Trying again in every frame would not help.
      console.error(`photograph ${p.tile.image!.file}: ${String(error)}`);
    } finally {
      this.#downloads--;
    }
  }
}
