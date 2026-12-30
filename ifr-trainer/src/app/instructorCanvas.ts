/** Draws the instructor's map, and turns pointers into zooming, moving the map, and dragging the aircraft. */
import { sha256Hex, type ReadFile } from "../files.ts";
import { geodesicDirect, type LatLon } from "../geo/geodesy.ts";
import type { Chart, ChartLocalizer, ChartNavaid } from "../instructor/chart.ts";
import { chartPlaces } from "../instructor/chart.ts";
import { MapWindow, type Pixel } from "../instructor/mercator.ts";
import type { AircraftReport } from "../instructor/messages.ts";
import type { TrailPoint } from "../instructor/trail.ts";
import { headingText } from "../autopilot/selectors.ts";
import { gridPosition } from "../scenery/ground.ts";
import type { SceneryFile, Tile } from "../scenery/schema.ts";
import { tileBounds, type TileBounds } from "../scenery/tiles.ts";
import { DEG, degTrue } from "../units/angles.ts";
import { kilohertzToMegahertzText, meters, METERS_PER_FOOT, METERS_PER_NAUTICAL_MILE } from "../units/quantity.ts";
import { create } from "./elements.ts";

const ZOOM = { finest: 1.5, coarsest: 1500 };
const WHEEL_ZOOM = 1.0015;
export const BUTTON_ZOOM = 1.6;
/** How close to the aircraft a pointer must be to take it. A finger needs more room. */
const REACH = { mouse: 24, touch: 38 };
/** So far a pointer must move before it takes the aircraft along. A tap must not move it. */
const DRAG_STARTS = 5;
const ROSE_NMI = 10;
const MARKER_SIZE_NMI = 0.35;
const COLOR = {
  ground: "#14171a", shade: "rgb(16 20 24 / 0.5)", halo: "#101418", text: "#fff", navaid: "#9fd4ff", localizer: "#8de6a5", beam: "rgb(141 230 165 / 0.28)",
  marker: "#e3c6ff", trail: "#ff7ac6", aircraft: "#ff9a2e", limit: "#cfd4d7",
};
const FONT = '"B612", "DejaVu Sans", Verdana, sans-serif';

export interface Layers { trail: boolean; photographs: boolean; roses: boolean }

interface Photograph { readonly tile: Tile; readonly bounds: TileBounds; picture: ImageBitmap | null; asked: boolean }
interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
interface Label { readonly at: Pixel; readonly text: string; readonly color: string; readonly gap: number; readonly bold?: boolean; readonly leftFirst?: boolean }

export class InstructorCanvas {
  readonly element = create("canvas", "chart");
  readonly layers: Layers = { trail: true, photographs: true, roses: true };
  readonly #chart: Chart;
  readonly #beams: readonly { readonly localizer: ChartLocalizer; readonly front: readonly LatLon[]; readonly back: readonly LatLon[] | null }[];
  readonly #photographs: readonly Photograph[];
  readonly #limits: TileBounds;
  readonly #read: ReadFile;
  readonly #moved: (to: LatLon) => Promise<unknown>;
  readonly #map: MapWindow;
  readonly #pointers = new Map<number, Pixel>();
  #aircraft: AircraftReport | null = null;
  #trail: readonly TrailPoint[] = [];
  /** What is on the screen now, to notice changes. */
  #drawnPoints = -1;
  #dirty = true;
  #fitted = false;
  /** Where the aircraft is held or was dropped, until the simulator has answered. */
  #ghost: LatLon | null = null;
  #grab: { readonly dx: number; readonly dy: number; readonly from: Pixel } | null = null;

  /** @param read gives the photographs. @param moved the aircraft was dropped at another place. */
  constructor(chart: Chart, scenery: SceneryFile, read: ReadFile, moved: (to: LatLon) => Promise<unknown>) {
    this.#chart = chart;
    this.#read = read;
    this.#moved = moved;
    this.#beams = chart.localizers.map((localizer) => ({
      localizer, front: beam(localizer, 180, localizer.lengthNmi), back: localizer.backCourseNmi === null ? null : beam(localizer, 0, localizer.backCourseNmi),
    }));
    const { grid, cellsPerTile } = scenery, place = { position: (row: number, column: number): LatLon => gridPosition(grid, row, column) };
    this.#photographs = scenery.tiles.filter((t) => t.level === 0 && t.image).map((tile) => ({ tile, bounds: tileBounds(place, tile, cellsPerTile), picture: null, asked: false }));
    const southWest = place.position(0, 0), northEast = place.position(grid.rows - 1, grid.columns - 1);
    this.#limits = { south: southWest.latDeg, west: southWest.lonDeg, north: northEast.latDeg, east: northEast.lonDeg };
    this.#map = new MapWindow(chart.airports[0]?.position ?? southWest, { finest: ZOOM.finest, coarsest: ZOOM.coarsest });
    this.element.tabIndex = 0;
    this.element.setAttribute("role", "application");
    this.element.setAttribute("aria-label", "Map. Drag the aircraft to move it. Arrow keys move the map, plus and minus zoom.");
    this.#listen();
  }

  redraw(): void { this.#dirty = true; }
  zoom(factor: number): void { this.#map.zoom(factor); this.redraw(); }
  centerOnAircraft(): void { if (this.#aircraft) { this.#map.centerOn(this.#aircraft.position); this.redraw(); } }
  showEverything(): void { this.#map.fit(chartPlaces(this.#chart), 40); this.redraw(); }

  /** Draws only if something has changed. */
  draw(aircraft: AircraftReport | null, trail: readonly TrailPoint[]): void {
    const { clientWidth: width, clientHeight: height } = this.element, ratio = devicePixelRatio;
    if (width === 0 || height === 0) return;
    const { element } = this, w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (element.width !== w || element.height !== h) {
      element.width = w;
      element.height = h;
      this.#map.resize(width, height);
      this.#dirty = true;
    }
    if (!this.#dirty && aircraft === this.#aircraft && trail === this.#trail && trail.length === this.#drawnPoints) return;
    this.#aircraft = aircraft;
    this.#trail = trail;
    this.#drawnPoints = trail.length;
    if (!this.#fitted && aircraft) {
      // First view: the aircraft and all airports.
      this.#map.fit([aircraft.position, ...this.#chart.airports.map((a) => a.position)], Math.min(width, height) * 0.16);
      this.#fitted = true;
    } else if (!this.#fitted) this.#map.fit(this.#chart.airports.map((a) => a.position), Math.min(width, height) * 0.16);
    this.#dirty = false;
    const c = element.getContext("2d")!;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.#paint(c);
  }

  // --- Drawing -------------------------------------------------------------------------------------------------------

  #paint(c: CanvasRenderingContext2D): void {
    const map = this.#map, { width, height } = map, labels: Label[] = [];
    // The zoom buttons and the scale are on the map too.
    const occupied: Box[] = [{ left: 0, top: 0, right: 112, bottom: 186 }, { left: 0, top: height - 30, right: 330, bottom: height }];
    c.fillStyle = COLOR.ground;
    c.fillRect(0, 0, width, height);
    if (this.layers.photographs) this.#paintPhotographs(c);
    const { south, west, north, east } = this.#limits, corner = map.toPixel({ latDeg: north, lonDeg: west }), opposite = map.toPixel({ latDeg: south, lonDeg: east });
    c.strokeStyle = COLOR.limit;
    c.lineWidth = 1.5;
    c.setLineDash([9, 7]);
    c.strokeRect(corner.px, corner.py, opposite.px - corner.px, opposite.py - corner.py);
    c.setLineDash([]);

    for (const { front, back } of this.#beams) {
      if (back) this.#polygon(c, back, null, COLOR.localizer);
      this.#polygon(c, front, COLOR.beam, COLOR.localizer);
    }
    if (this.layers.roses) for (const n of this.#chart.navaids) this.#rose(c, n);
    for (const airport of this.#chart.airports) {
      const at = map.toPixel(airport.position), wide = map.metersPerPixel(airport.position.latDeg) > 90;
      if (wide) {
        c.fillStyle = COLOR.halo;
        c.strokeStyle = COLOR.text;
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(at.px, at.py, 7, 0, 2 * Math.PI);
        c.fill();
        c.stroke();
      }
      const spread: number[] = [];
      for (const { ends: [a, b], widthFt } of airport.runways) {
        const from = map.toPixel(a.pavementEnd), to = map.toPixel(b.pavementEnd), thick = Math.max(wide ? 1.5 : 3, widthFt * METERS_PER_FOOT / map.metersPerPixel(airport.position.latDeg));
        spread.push(Math.abs(from.py - at.py), Math.abs(to.py - at.py));
        this.#line(c, [from, to], COLOR.halo, thick + 2.5);
        this.#line(c, [from, to], COLOR.text, thick);
        const length = Math.hypot(to.px - from.px, to.py - from.py), ux = (to.px - from.px) / length, uy = (to.py - from.py) / length;
        if (length > 60) labels.push(...[[a, from, -1], [b, to, 1]].map(([end, p, away]) => {
          const pixel = p as Pixel, side = away as number;
          return { at: { px: pixel.px + ux * side * 14, py: pixel.py + uy * side * 14 }, text: (end as { ident: string }).ident, color: COLOR.text, gap: -1 };
        }));
      }
      // Below its runways, where the label is in nobody's way.
      labels.unshift({ at: { px: at.px, py: at.py + (wide ? 0 : Math.max(...spread) + 10) }, text: airport.ident, color: COLOR.text, gap: wide ? 12 : -1, bold: true });
    }
    for (const n of this.#chart.navaids) {
      const at = map.toPixel(n.position);
      this.#navaid(c, at, n.kind);
      occupied.push(box(at, 9));
      labels.push({ at, text: `${n.ident} ${kilohertzToMegahertzText(n.frequency)}`, color: COLOR.navaid, gap: 13 });
    }
    for (const { localizer: l, front } of this.#beams) {
      const middle = between(map.toPixel(front[1]!), map.toPixel(front[2]!));
      const course = l.courseMag === null ? "" : ` ${headingText(l.courseMag)}\u00B0`;
      labels.push({ at: middle, text: `${l.glideslope ? "ILS" : "LOC"} ${l.runway} ${l.ident} ${kilohertzToMegahertzText(l.frequency)}${course}`, color: COLOR.localizer, gap: 6 });
    }
    for (const m of this.#chart.markers) {
      const at = map.toPixel(m.position), size = Math.max(5, MARKER_SIZE_NMI * METERS_PER_NAUTICAL_MILE / map.metersPerPixel(m.position.latDeg));
      c.save();
      c.translate(at.px, at.py);
      c.rotate(m.courseTrue * DEG);
      c.strokeStyle = COLOR.marker;
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(0, 0, size * 1.6, size * 0.6, 0, 0, 2 * Math.PI);
      c.stroke();
      c.restore();
      if (map.metersPerPixel() < 120) labels.push({ at, text: m.type, color: COLOR.marker, gap: size * 1.6 + 4 });
    }
    if (this.layers.trail) this.#paintTrail(c);
    this.#paintAircraft(c, labels, occupied);
    for (const label of labels) this.#label(c, label, occupied);
    this.#paintScale(c);
  }

  #paintPhotographs(c: CanvasRenderingContext2D): void {
    const map = this.#map;
    for (const p of this.#photographs) {
      const { south, west, north, east } = p.bounds, a = map.toPixel({ latDeg: north, lonDeg: west }), b = map.toPixel({ latDeg: south, lonDeg: east });
      if (b.px < 0 || b.py < 0 || a.px > map.width || a.py > map.height) continue;
      if (!p.asked) void this.#load(p);
      // Whole pixels, so that no seams appear.
      const x = Math.floor(a.px), y = Math.floor(a.py);
      if (p.picture) c.drawImage(p.picture, x, y, Math.ceil(b.px) - x, Math.ceil(b.py) - y);
    }
    c.fillStyle = COLOR.shade; // So that symbols and text stand out.
    c.fillRect(0, 0, map.width, map.height);
  }

  /** A photograph that cannot be loaded leaves a dark square. The map works without it. */
  async #load(p: Photograph): Promise<void> {
    p.asked = true;
    const { file, sha256 } = p.tile.image!;
    try {
      const bytes = await this.#read(file);
      if (await sha256Hex(bytes) !== sha256) throw new Error(`${file} does not match scenery.json`);
      // Phones have little memory.
      const side = matchMedia("(pointer: coarse)").matches ? 256 : 512;
      p.picture = await createImageBitmap(new Blob([bytes]), { resizeWidth: side, resizeHeight: side, resizeQuality: "medium" });
      this.redraw();
    } catch (error) {
      console.warn(error);
    }
  }

  #paintTrail(c: CanvasRenderingContext2D): void {
    const part: Pixel[] = [], finish = (): void => {
      if (part.length > 1) { this.#line(c, part, COLOR.halo, 5); this.#line(c, part, COLOR.trail, 2.5); }
      part.length = 0;
    };
    for (const point of this.#trail) {
      if (point.start) finish();
      part.push(this.#map.toPixel(point));
    }
    if (this.#aircraft && part.length > 0) part.push(this.#map.toPixel(this.#aircraft.position));
    finish();
  }

  #paintAircraft(c: CanvasRenderingContext2D, labels: Label[], occupied: Box[]): void {
    const a = this.#aircraft;
    if (!a) return;
    const here = this.#map.toPixel(a.position), shown = this.#ghost ? this.#map.toPixel(this.#ghost) : here;
    if (this.#ghost) {
      c.setLineDash([5, 5]);
      this.#line(c, [here, shown], COLOR.aircraft, 1.5);
      c.setLineDash([]);
      c.globalAlpha = 0.45;
      this.#airplane(c, here, a.headingTrueDeg);
      c.globalAlpha = 1;
    }
    this.#airplane(c, shown, a.headingTrueDeg);
    occupied.unshift(box(shown, 18));
    labels.unshift({ at: shown, text: a.onGround ? "On the ground" : `${(Math.round(a.altitudeFtMsl / 10) * 10).toLocaleString("en-US")} ft  ${Math.round(a.groundSpeedKt)} kt`, color: COLOR.aircraft, gap: 22, bold: true, leftFirst: Math.sin(a.headingTrueDeg * DEG) < -0.5 }); // Not over its track.
  }

  #airplane(c: CanvasRenderingContext2D, at: Pixel, headingTrueDeg: number): void {
    c.save();
    c.translate(at.px, at.py);
    c.rotate(headingTrueDeg * DEG);
    c.beginPath();
    // Nose up, seen from above: fuselage, wing, tail. The right side, then mirrored.
    const side = [[0, -17], [2.6, -13], [3, -7], [19, -5], [19, 0], [3, 1], [1.8, 11], [7.5, 13], [7.5, 16], [0, 15]] as const;
    for (const [x, y] of side) c.lineTo(x, y);
    for (const [x, y] of [...side].reverse()) c.lineTo(-x, y);
    c.closePath();
    c.strokeStyle = COLOR.halo;
    c.lineWidth = 4;
    c.lineJoin = "round";
    c.stroke();
    c.fillStyle = COLOR.aircraft;
    c.fill();
    c.restore();
  }

  /** A compass rose around a VOR. Its zero is the 0-degree radial, which is neither true north nor exactly today's magnetic north. */
  #rose(c: CanvasRenderingContext2D, { position, declination }: ChartNavaid): void {
    if (declination === null) return;
    const map = this.#map, at = map.toPixel(position), r = ROSE_NMI * METERS_PER_NAUTICAL_MILE / map.metersPerPixel(position.latDeg);
    if (r < 26 || at.px < -r || at.py < -r || at.px > map.width + r || at.py > map.height + r) return;
    c.save();
    c.translate(at.px, at.py);
    c.rotate(declination * DEG);
    c.strokeStyle = c.fillStyle = COLOR.navaid;
    c.globalAlpha = 0.75;
    c.lineWidth = 1.25;
    c.beginPath();
    c.arc(0, 0, r, 0, 2 * Math.PI);
    const step = r > 90 ? 10 : 30;
    for (let radial = 0; radial < 360; radial += step) {
      const x = Math.sin(radial * DEG), y = -Math.cos(radial * DEG), long = radial % 30 === 0 ? 9 : 5;
      c.moveTo(x * r, y * r);
      c.lineTo(x * (r - long), y * (r - long));
    }
    c.moveTo(0, -12);
    c.lineTo(0, -r);
    c.stroke();
    if (r > 90) {
      c.font = `12px ${FONT}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (let radial = 0; radial < 360; radial += 30) {
        c.save();
        c.rotate(radial * DEG);
        c.fillText(String(radial / 10), 0, -r + 18);
        c.restore();
      }
    }
    c.restore();
  }

  /** The symbols of aeronautical charts: a hexagon for a VOR, a square for a DME, one in the other for both. */
  #navaid(c: CanvasRenderingContext2D, { px, py }: Pixel, kind: ChartNavaid["kind"]): void {
    c.strokeStyle = COLOR.navaid;
    c.fillStyle = COLOR.halo;
    c.lineWidth = 2;
    c.beginPath();
    if (kind !== "VOR") c.rect(px - 9, py - 8, 18, 16);
    if (kind !== "DME") for (let i = 0; i <= 6; i++) c[i === 0 ? "moveTo" : "lineTo"](px + 8 * Math.cos(i * 60 * DEG), py + 8 * Math.sin(i * 60 * DEG));
    c.fill();
    c.stroke();
    c.fillStyle = COLOR.navaid;
    c.beginPath();
    c.arc(px, py, 2, 0, 2 * Math.PI);
    c.fill();
  }

  #polygon(c: CanvasRenderingContext2D, corners: readonly LatLon[], fill: string | null, stroke: string): void {
    c.beginPath();
    for (const at of corners) { const p = this.#map.toPixel(at); c.lineTo(p.px, p.py); }
    c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    c.strokeStyle = stroke;
    c.lineWidth = 1;
    c.stroke();
  }

  #line(c: CanvasRenderingContext2D, points: readonly Pixel[], color: string, width: number): void {
    c.beginPath();
    for (const { px, py } of points) c.lineTo(px, py);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = "round";
    c.stroke();
  }

  /** Beside its place, wherever nothing else is, and inside the picture if possible. A label without room is left out until the map is zoomed in. */
  #label(c: CanvasRenderingContext2D, { at: { px, py }, text, color, gap, bold, leftFirst }: Label, occupied: Box[]): void {
    c.font = `${bold ? "bold 14px" : "13px"} ${FONT}`;
    c.textBaseline = "middle";
    c.textAlign = "left";
    const w = c.measureText(text).width, h = 16;
    const places: [number, number][] = gap < 0 ? [[px - w / 2, py]] : [[px + gap, py], [px - gap - w, py], [px - w / 2, py + gap + 6], [px - w / 2, py - gap - 6]];
    if (leftFirst) places.unshift(...places.splice(1, 1));
    const free = places.map(([x, y]) => ({ x, y, left: x - 3, right: x + w + 3, top: y - h / 2, bottom: y + h / 2 }))
      .filter((p) => !occupied.some((b) => b.left < p.right && b.right > p.left && b.top < p.bottom && b.bottom > p.top));
    const chosen = free.find((p) => p.left >= 0 && p.right <= this.#map.width && p.top >= 0 && p.bottom <= this.#map.height) ?? free[0];
    if (!chosen) return;
    occupied.push(chosen);
    c.strokeStyle = COLOR.halo;
    c.lineWidth = 4;
    c.lineJoin = "round";
    c.strokeText(text, chosen.x, chosen.y);
    c.fillStyle = color;
    c.fillText(text, chosen.x, chosen.y);
  }

  #paintScale(c: CanvasRenderingContext2D): void {
    const map = this.#map, perNmi = METERS_PER_NAUTICAL_MILE / map.metersPerPixel(), nmi = [0.5, 1, 2, 5, 10, 20, 50, 100].filter((n) => n * perNmi < 170).at(-1) ?? 0.25;
    const x = 14, y = map.height - 16, w = nmi * perNmi;
    for (const [color, width] of [[COLOR.halo, 6], [COLOR.text, 2]] as const) this.#line(c, [{ px: x, py: y - 6 }, { px: x, py: y }, { px: x + w, py: y }, { px: x + w, py: y - 6 }], color, width);
    this.#label(c, { at: { px: x + w + 2, py: y - 3 }, text: `${nmi} NM, true north up`, color: COLOR.text, gap: 8 }, []);
  }

  // --- Pointers ------------------------------------------------------------------------------------------------------

  #listen(): void {
    const e = this.element;
    const where = (event: MouseEvent): Pixel => { const box = e.getBoundingClientRect(); return { px: event.clientX - box.left, py: event.clientY - box.top }; };
    const overAircraft = (event: PointerEvent): { dx: number; dy: number; from: Pixel } | null => {
      const a = this.#aircraft;
      if (!a || a.status === "crashed" || this.#ghost) return null;
      const p = where(event), at = this.#map.toPixel(a.position), dx = at.px - p.px, dy = at.py - p.py;
      return Math.hypot(dx, dy) <= (event.pointerType === "mouse" ? REACH.mouse : REACH.touch) ? { dx, dy, from: p } : null;
    };
    e.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      e.setPointerCapture(event.pointerId);
      this.#pointers.set(event.pointerId, where(event));
      if (this.#pointers.size === 1) this.#grab = overAircraft(event);
      else if (this.#grab) this.#release(); // A second finger zooms instead.
      this.#cursor(event, overAircraft(event) !== null);
    });
    e.addEventListener("pointermove", (event) => {
      const before = this.#pointers.get(event.pointerId), now = where(event);
      if (!before) return this.#cursor(event, overAircraft(event) !== null);
      if (this.#pointers.size === 1 && this.#grab) {
        const { dx, dy, from } = this.#grab;
        if (this.#ghost || Math.hypot(now.px - from.px, now.py - from.py) >= DRAG_STARTS) this.#ghost = this.#map.toPosition({ px: now.px + dx, py: now.py + dy });
      }
      else if (this.#pointers.size === 1) this.#map.pan(now.px - before.px, now.py - before.py);
      else {
        const other = [...this.#pointers].find(([id]) => id !== event.pointerId)![1], from = between(before, other), to = between(now, other);
        const apart = (p: Pixel): number => Math.max(10, Math.hypot(p.px - other.px, p.py - other.py));
        this.#map.zoom(apart(now) / apart(before), from);
        this.#map.pan(to.px - from.px, to.py - from.py);
      }
      this.#pointers.set(event.pointerId, now);
      this.redraw();
    });
    e.addEventListener("pointerup", (event) => {
      if (!this.#pointers.delete(event.pointerId) || !this.#grab) return;
      const to = this.#ghost;
      this.#grab = null;
      this.#cursor(event, true);
      // It stays where it was dropped until the simulator has answered: with the new place, or with a refusal.
      if (to) void this.#moved(to).finally(() => this.#release());
    });
    e.addEventListener("pointercancel", (event) => { this.#pointers.delete(event.pointerId); this.#release(); });
    e.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.#map.zoom(WHEEL_ZOOM ** -(event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY), where(event));
      this.redraw();
    }, { passive: false });
    e.addEventListener("keydown", (event) => {
      const move = ({ ArrowUp: [0, 60], ArrowDown: [0, -60], ArrowLeft: [60, 0], ArrowRight: [-60, 0] } as Record<string, [number, number]>)[event.key];
      if (move) this.#map.pan(...move);
      else if (event.key === "+" || event.key === "=") this.#map.zoom(BUTTON_ZOOM);
      else if (event.key === "-") this.#map.zoom(1 / BUTTON_ZOOM);
      else return;
      event.preventDefault();
      this.redraw();
    });
  }

  #release(): void {
    this.#grab = null;
    this.#ghost = null;
    this.redraw();
  }

  #cursor(event: PointerEvent, over: boolean): void {
    if (event.pointerType === "mouse") this.element.style.cursor = this.#pointers.size > 0 ? "grabbing" : over ? "grab" : "default";
  }
}

const box = ({ px, py }: Pixel, r: number): Box => ({ left: px - r, right: px + r, top: py - r, bottom: py + r });
const between = (a: Pixel, b: Pixel): Pixel => ({ px: (a.px + b.px) / 2, py: (a.py + b.py) / 2 });

/** The part of the beam between full scale left and right, as a triangle from the antenna. */
function beam({ position, courseTrue, halfWidthDeg }: ChartLocalizer, turn: 0 | 180, nmi: number): LatLon[] {
  const edge = (side: number): LatLon => geodesicDirect(position, degTrue(courseTrue + turn + side * halfWidthDeg), meters(nmi * METERS_PER_NAUTICAL_MILE));
  return [position, edge(-1), edge(1)];
}
