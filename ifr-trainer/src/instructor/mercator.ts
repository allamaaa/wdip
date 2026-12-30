/**
 * Map projection: Mercator on the WGS 84 ellipsoid. True north is up everywhere and every angle is true, so a heading, a runway or a localizer
 * course can be drawn at its true direction. Only the scale changes, by about 3 % from the south to the north of the region.
 */
import { WGS84_A, WGS84_F, type LatLon } from "../geo/geodesy.ts";
import { DEG } from "../units/angles.ts";

const E = Math.sqrt(WGS84_F * (2 - WGS84_F));

/** Position on the map, in radians along the equator: x east, y north. */
export interface MapPoint { readonly x: number; readonly y: number }

export function project({ latDeg, lonDeg }: LatLon): MapPoint {
  const s = Math.sin(latDeg * DEG);
  return { x: lonDeg * DEG, y: Math.atanh(s) - E * Math.atanh(E * s) };
}

export function unproject({ x, y }: MapPoint): LatLon {
  let s = Math.tanh(y);
  // Each round is about 150 times closer.
  for (let i = 0; i < 8; i++) s = Math.tanh(y + E * Math.atanh(E * s));
  return { latDeg: Math.asin(s) / DEG, lonDeg: x / DEG };
}

/** Meters on the ground for one unit on the map, in every direction. */
export function metersPerUnit(latDeg: number): number {
  return WGS84_A * Math.cos(latDeg * DEG) / Math.sqrt(1 - (E * Math.sin(latDeg * DEG)) ** 2);
}

export interface Pixel { readonly px: number; readonly py: number }

/** The part of the map that is in sight. Pixels count from the upper left corner. */
export class MapWindow {
  /** In the middle of the picture. */
  #center: MapPoint;
  /** Pixels for one unit of the map. */
  #scale: number;
  #width = 1;
  #height = 1;
  readonly #limits: { readonly least: number; readonly most: number };

  /** @param metersPerPixel limits of the zoom, finest and coarsest. */
  constructor(center: LatLon, metersPerPixel: { readonly finest: number; readonly coarsest: number }) {
    const unit = metersPerUnit(center.latDeg);
    this.#center = project(center);
    this.#limits = { least: unit / metersPerPixel.coarsest, most: unit / metersPerPixel.finest };
    this.#scale = this.#limits.least;
  }

  get center(): LatLon { return unproject(this.#center); }
  get width(): number { return this.#width; }
  get height(): number { return this.#height; }

  resize(width: number, height: number): void {
    this.#width = Math.max(1, width);
    this.#height = Math.max(1, height);
  }

  toPixel(at: LatLon): Pixel {
    const p = project(at);
    return { px: this.#width / 2 + (p.x - this.#center.x) * this.#scale, py: this.#height / 2 - (p.y - this.#center.y) * this.#scale };
  }

  toPosition({ px, py }: Pixel): LatLon {
    return unproject({ x: this.#center.x + (px - this.#width / 2) / this.#scale, y: this.#center.y - (py - this.#height / 2) / this.#scale });
  }

  metersPerPixel(latDeg = this.center.latDeg): number { return metersPerUnit(latDeg) / this.#scale; }

  centerOn(at: LatLon): void { this.#center = project(at); }

  /** Moves the map with a finger or the mouse. */
  pan(dx: number, dy: number): void {
    this.#center = { x: this.#center.x - dx / this.#scale, y: this.#center.y + dy / this.#scale };
  }

  /** Zooms, while the place at this pixel stays where it is. */
  zoom(factor: number, at: Pixel = { px: this.#width / 2, py: this.#height / 2 }): void {
    const before = this.#scale;
    this.#scale = Math.min(this.#limits.most, Math.max(this.#limits.least, before * factor));
    const dx = at.px - this.#width / 2, dy = at.py - this.#height / 2, shift = 1 / before - 1 / this.#scale;
    this.#center = { x: this.#center.x + dx * shift, y: this.#center.y - dy * shift };
  }

  /** Shows all of these places, with a margin in pixels. */
  fit(places: readonly LatLon[], margin: number): void {
    const points = places.map(project), xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const [west, east, south, north] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.#center = { x: (west + east) / 2, y: (south + north) / 2 };
    const room = Math.min(Math.max(1, this.#width - 2 * margin) / Math.max(1e-9, east - west), Math.max(1, this.#height - 2 * margin) / Math.max(1e-9, north - south));
    this.#scale = Math.min(this.#limits.most, Math.max(this.#limits.least, room));
  }
}
