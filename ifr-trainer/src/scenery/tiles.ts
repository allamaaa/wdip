/** Where each tile of ground lies. */
import type { Ground } from "./ground.ts";
import { TILE_SPLIT, type Tile } from "./schema.ts";

export interface TileBounds { readonly south: number; readonly west: number; readonly north: number; readonly east: number }

export type TileIndex = Pick<Tile, "level" | "row" | "column">;

/** Grid cells along one side of a tile. */
export function cellsOf(level: number, cellsPerTile: number): number {
  const cells = cellsPerTile / TILE_SPLIT ** level;
  if (!Number.isInteger(cells) || cells < 1) throw new Error(`a tile of ${cellsPerTile} cells cannot be split ${level} times`);
  return cells;
}

export function tileBounds(ground: Pick<Ground, "position">, tile: TileIndex, cellsPerTile: number): TileBounds {
  const cells = cellsOf(tile.level, cellsPerTile);
  const from = ground.position(tile.row * cells, tile.column * cells), to = ground.position((tile.row + 1) * cells, (tile.column + 1) * cells);
  return { south: from.latDeg, west: from.lonDeg, north: to.latDeg, east: to.lonDeg };
}

export const tileKey = ({ level, row, column }: TileIndex): string => `${level}/${row}/${column}`;

/** The tile that this one was cut from. */
export const parentOf = ({ level, row, column }: TileIndex): TileIndex | null =>
  level === 0 ? null : { level: level - 1, row: Math.floor(row / TILE_SPLIT), column: Math.floor(column / TILE_SPLIT) };

/** Tiles that were not cut any further. Together they cover the region once. */
export function drawnTiles<T extends TileIndex>(tiles: readonly T[]): T[] {
  const cut = new Set(tiles.map(parentOf).filter((t) => t !== null).map(tileKey));
  return tiles.filter((t) => !cut.has(tileKey(t)));
}

/** Where a tile lies in the photograph of a tile that contains it: fractions from the south-west corner, and the share of its side. */
export function placeWithin(tile: TileIndex, whole: TileIndex): { readonly east: number; readonly north: number; readonly share: number } {
  const parts = TILE_SPLIT ** (tile.level - whole.level);
  return { east: tile.column / parts - whole.column, north: tile.row / parts - whole.row, share: 1 / parts };
}
