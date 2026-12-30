/**
 * The cabin and the parts of the airframe that the pilot can see, built from curves and tables. The dimensions were measured on the model that the
 * owner gave (see "Cockpit model" in LICENSES.md) and rounded. The shapes are this project's own. Airframe axes as in `shapes.ts`.
 */
import { ExtrudeGeometry, Shape, type BufferGeometry } from "three";
import { FACE_Z, PANEL_TOP_Y } from "../../src/cockpit/head.ts";
import { INERT, LOWER_PANEL_Y, MIDDLE_X, pedestalHeight, YOKE_SWITCHES, type Inert } from "../../src/cockpit/layout.ts";
import type { Grain, GroupName, MaterialName } from "../../src/view/cockpit/modelFile.ts";
import { add, bar, box, cross, curve, inside, lerp, loft, mirrored, molding, oval, plate, rounded, sheet, sub, table, times, tube, turned, unit, type P2, type P3, type Sheet } from "./shapes.ts";

/** What a surface is made of. Each kind has its own look in `src/view/cockpit/materials.ts`. */
export type Material = MaterialName;
/** Parts that move are separate. */
export type Group = GroupName;
export interface Part {
  readonly geometry: BufferGeometry;
  readonly material: Material;
  readonly color: string | ((at: P3) => string);
  readonly group: Group;
  /** The two directions of the airframe that the texture follows. */
  readonly grain: Grain;
  /** Longest edge of a triangle. Shorter edges give finer shades. */
  readonly finest: number;
}

const TRIM = "#b5a28e", TRIM_DARK = "#98866f", PIPING = "#8f7e69", GROOVE = "#5c5145", CLOTH = "#aa977f", CARPET = "#6d6053", BLACK = "#1d1e20", SEAL = "#111213", GRAY = "#868c93", STEEL = "#b9bec2",
  WHITE = "#e9ebe8", STRIPE = "#c65a1e", RED = "#c8201a", SEAT = "#8d8072", SEAT_SIDE = "#5b544d";

const parts: Part[] = [];
type Options = Partial<Pick<Part, "group" | "grain" | "finest">>;
function put(material: Material, color: Part["color"], geometry: BufferGeometry, { group = "cabin", grain = "zy", finest = 70 }: Options = {}): void {
  parts.push({ geometry, material, color, group, grain, finest });
}
/** The same on both sides. */
function pair(material: Material, color: Part["color"], geometry: BufferGeometry, options?: Options): void {
  put(material, color, geometry, options);
  put(material, color, mirrored(geometry), options);
}

/** A flat body with a rounded edge. The outline has two of the axes, and the body reaches from `from` to `to` along the third. */
function prism(outline: readonly P2[], axis: "x" | "z", from: number, to: number, bevel = 2): BufferGeometry {
  const shape = new Shape(), side = axis === "x" ? -1 : 1;
  outline.forEach(([a, b], i) => shape[i ? "lineTo" : "moveTo"](side * a, b));
  const g = new ExtrudeGeometry(shape, { depth: to - from - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 1 }).translate(0, 0, from + bevel);
  // For the axis x the outline is given as [z, y].
  return axis === "z" ? g : g.rotateY(Math.PI / 2);
}

// --- Shell -------------------------------------------------------------------------------------------------------------

const wallAlong = table([[60, 500], [200, 515], [360, 532], [700, 538], [1100, 540], [1500, 530], [1600, 525], [2000, 472], [2360, 415]]);
const wallUp = table([[-560, -55], [-520, -42], [-460, -26], [-380, -10], [-250, -2], [0, 0], [480, 0], [560, -3], [620, -9], [680, -27], [760, -70]]);
/** Half of the width of the cabin. */
const wall = (z: number, y: number): number => wallAlong(z) + wallUp(y);
/** The left wall. */
const onWall: Sheet["at"] = (z, y) => [-wall(z, y), y, z];
/** Direction out of a surface, on its visible side. */
const facing = (at: Sheet["at"], towards: P3) => (a: number, b: number): P3 => {
  const n = unit(cross(sub(at(a + 1, b), at(a - 1, b)), sub(at(a, b + 1), at(a, b - 1))));
  return n[0] * towards[0] + n[1] * towards[1] + n[2] * towards[2] < 0 ? times(n, -1) : n;
};
const wallFacing = facing(onWall, [1, 0, 0]);
/** Something thicker on the wall. */
const raised = (height: (z: number, y: number) => number): Sheet["at"] => (z, y) => add(onWall(z, y), times(wallFacing(z, y), height(z, y)));

const roofMiddle = table([[680, 680], [800, 692], [900, 712], [1000, 728], [1100, 726], [1300, 716], [1400, 700], [1500, 676], [1600, 622], [1900, 606], [2200, 540], [2360, 505]]);
const roofSide = table([[680, 684], [1000, 690], [1400, 676], [1500, 652], [1600, 606], [1900, 592], [2200, 528], [2360, 495]]);
const roof = (x: number, z: number): number => lerp(roofMiddle(z), roofSide(z), Math.min(1.15, (Math.abs(x) / 500) ** 4));
const onRoof: Sheet["at"] = (x, z) => [x, roof(x, z), z];
const floor = table([[60, -551], [900, -551], [1200, -543], [1500, -526], [1800, -504], [2360, -480]]);

/** The rear edge of the windshield, [z, y]. At its top the bulge around the air vent reaches forward. */
const PILLAR: readonly P2[] = [[552, 199], [562, 206], [575, 230], [590, 270], [610, 330], [635, 390], [655, 450], [667, 505], [664, 545], [640, 572], [596, 592], [560, 616], [543, 648], [548, 684], [586, 712]];
const SIDE_OUTLINE: readonly P2[] = [[60, -570], [60, 200], ...curve(PILLAR, 5), [700, 760], [2370, 760], [2370, -570]];
const DOOR_WINDOW = rounded([[786, 164, 46], [1522, 150, 46], [1534, 484, 60], [806, 490, 60]]), REAR_WINDOW = rounded([[1668, 158, 60], [2285, 186, 90], [2235, 418, 80], [1690, 462, 60]]);

function shell(): void {
  const outline = inside(SIDE_OUTLINE), door = inside(DOOR_WINDOW), rear = inside(REAR_WINDOW);
  pair("trim", TRIM, sheet({ from: [60, -570], to: [2370, 760], step: 38, region: (z, y) => Math.min(outline(z, y), -door(z, y), -rear(z, y), wall(z, y) > 0 ? 1 : -1), at: onWall, flip: true }));
  for (const [opening, wide] of [[DOOR_WINDOW, 1], [REAR_WINDOW, 0.7]] as const) {
    pair("plastic", SEAL, molding(opening, onWall, wallFacing, [[4, 2], [2, 6], [-4, 6], [-6, 1], [-6, -12]]), { finest: 150 });
    pair("trim", TRIM, molding(opening, onWall, wallFacing, [[56, -1], [54, 5], [46, 11], [38, 12], [30, 11], [23, 14], [13, 15], [6, 12], [3, 2]].map(([d, h]): P2 => [d! * wide, h!])), { finest: 120 });
  }
  // The windshield's edge, seen from inside, and the wall's upper edge ahead of the pillar.
  pair("plastic", SEAL, molding(curve(PILLAR, 4), onWall, wallFacing, [[-7, 3], [0, 6], [6, 3], [7, -24]], false));
  put("trim", TRIM, bar(Array.from({ length: 21 }, (_, i): { at: P3; wide: number; high: number } => { const x = lerp(-505, 505, i / 20); return { at: [x, 690 - 6 * (Math.abs(x) / 505) ** 4, 690], wide: 34, high: 24 }; }), [0, 1, 0]), { grain: "xz" });
  put("plastic", SEAL, tube([[-500, 676, 678], [0, 681, 676], [500, 676, 678]], 5), { finest: 200 });

  put("trim", TRIM, sheet({ from: [-540, 686], to: [540, 2370], step: 40, region: (x, z) => wall(z, roof(x, z)) + 14 - Math.abs(x), at: onRoof }), { grain: "xz" });
  const roofFacing = facing(onRoof, [0, -1, 0]), bead = (o: readonly P2[], color = PIPING): void => put("trim", color, molding(o, onRoof, roofFacing, [[-5, -1], [-3, 4], [3, 4], [5, -1]]), { grain: "xz" });
  for (const s of [-1, 1]) {
    bead(rounded([[s * 128, 970, 40], [s * 410, 985, 60], [s * 405, 1465, 60], [s * 128, 1480, 40]]));
    bead(rounded([[s * 90, 1640, 40], [s * 400, 1640, 60], [s * 380, 2110, 60], [s * 90, 2120, 40]]));
  }
  put("carpet", CARPET, sheet({ from: [-540, 60], to: [540, 2370], step: 45, region: (x, z) => wall(z, floor(z)) + 14 - Math.abs(x), at: (x, z) => [x, floor(z), z], flip: true }), { grain: "xz" });
  // Firewall, and the wall behind the baggage area with the rear window in it.
  put("plastic", "#141516", sheet({ from: [-540, -560], to: [540, 190], step: 90, region: () => 1, at: (x, y) => [x, y, 62] }), { grain: "xy", finest: 200 });
  const back = inside(rounded([[-330, 215, 60], [330, 215, 60], [300, 440, 70], [-300, 440, 70]])), onBack: Sheet["at"] = (x, y) => [x, y, 2350 - (y + 480) * 0.06];
  put("trim", TRIM, sheet({ from: [-440, -520], to: [440, 540], step: 55, region: (x, y) => -back(x, y), at: onBack, flip: true }), { grain: "xy" });
  put("plastic", SEAL, molding(rounded([[-330, 215, 60], [330, 215, 60], [300, 440, 70], [-300, 440, 70]]), onBack, () => [0, 0, -1], [[14, -1], [10, 8], [-3, 8], [-6, -20]]), { grain: "xy" });
}

/** Everything on the walls. */
function sides(): void {
  const groove = (o: readonly P2[], closed = true): void => pair("trim", GROOVE, molding(o, onWall, wallFacing, [[-1.6, 0.5], [1.6, 0.5]], closed));
  groove(rounded([[561, -514, 60], [1594, -514, 60], [1594, 554, 70], [735, 562, 70], [561, 196, 20]], 5));
  groove(curve([[62, 176], [300, 183], [561, 192]] as P2[], 6), false);
  // Upper part of the door: a padded field of cloth.
  const field = inside(rounded([[640, -58, 20], [1552, -72, 20], [1552, 92, 50], [1180, 128, 260], [860, 96, 200]], 10));
  pair("fabric", CLOTH, sheet({ from: [630, -80], to: [1560, 135], step: 20, region: field, at: raised((z, y) => 3 + 9 * Math.min(1, Math.max(0, field(z, y)) / 30) ** 0.5), flip: true }), { finest: 40 });
  pair("trim", PIPING, molding(rounded([[640, -58, 20], [1552, -72, 20], [1552, 92, 50], [1180, 128, 260], [860, 96, 200]], 10), onWall, wallFacing, [[-3, 1], [-1, 7], [3, 7], [5, 0]]));
  // Armrest with a grip, and the pocket below it.
  const rest = curve([[600, -66, 30, 60], [640, -62, 58, 104], [720, -66, 62, 112], [900, -76, 60, 104], [1100, -86, 60, 100], [1400, -98, 58, 96], [1540, -102, 48, 86], [1580, -102, 18, 60]] as (readonly [number, number, number, number])[], 5);
  pair("trim", TRIM, bar(rest.map(([z, y, wide, high]) => ({ at: [-wall(z, y) + wide * 0.42, y, z] as P3, wide, high })), [0, 1, 0], { segments: 20, power: 3.4 }), { finest: 45 });
  const grip = curve([[628, 2], [650, 14], [690, 6], [780, -8], [860, -18]] as P2[], 5);
  pair("plastic", BLACK, bar(grip.map(([z, y]) => ({ at: [-wall(z, y) + 44, y, z] as P3, wide: 30, high: 26 })), [0, 1, 0], { power: 3 }));
  const sill = inside(rounded([[628, -470, 40], [1530, -470, 40], [1530, -236, 40], [628, -190, 40]]));
  pair("trim", TRIM_DARK, sheet({ from: [620, -480], to: [1540, -180], step: 34, region: sill, at: raised((z, y) => 2 + 16 * Math.min(1, Math.max(0, sill(z, y)) / 50) ** 0.6), flip: true }));
  // Side of the footwell: a soft pocket and a padded wedge.
  const pocket = inside(rounded([[392, -440, 24], [540, -440, 24], [532, -210, 16], [400, -196, 16]]));
  pair("fabric", TRIM_DARK, sheet({ from: [385, -446], to: [546, -190], step: 14, region: pocket, at: raised((z, y) => { const d = Math.max(0, pocket(z, y)); return 2 + 20 * Math.min(1, d / 40) ** 0.6 + 2.5 * Math.sin(z * 0.16 + y * 0.03) * Math.min(1, d / 20); }), flip: true }), { finest: 24 });
  pair("trim", PIPING, bar([[388, -198], [460, -202], [544, -212]].map(([z, y]) => ({ at: [-wall(z!, y!) + 22, y!, z!] as P3, wide: 12, high: 14 })), [0, 1, 0]));
  const wedge = curve([[392, 34, 6, 20], [430, 14, 26, 70], [480, -16, 38, 112], [536, -44, 40, 124], [556, -50, 14, 90]] as (readonly [number, number, number, number])[], 5);
  pair("trim", TRIM, bar(wedge.map(([z, y, wide, high]) => ({ at: [-wall(z, y) + wide * 0.4, y, z] as P3, wide, high })), [0, 1, 0], { segments: 20, power: 2.6 }), { finest: 40 });
  // The seam between wall and floor.
  pair("plastic", BLACK, bar(curve([[80, 0], [560, 0], [1100, 0], [1800, 0], [2300, 0]] as P2[], 4).map(([z]) => ({ at: [-wall(z, floor(z)) + 16, floor(z) + 14, z] as P3, wide: 46, high: 40 })), [0, 1, 0], { power: 3, segments: 10 }), { finest: 160 });
  // Latch below the window, screws, and a hand strap.
  pair("metal", STEEL, box([-wall(1180, 138) + 9, 138, 1180], [14, 22, 46], 4)); pair("plastic", BLACK, box([-wall(1180, 150) + 20, 150, 1160], [14, 13, 92], 5));
  const screw = (z: number, y: number, height = 0.5, size = 6): void => { const at = raised(() => height)(z, y); pair("metal", "#8d8375", turned(at, wallFacing(z, y), [[size, 0], [size * 0.86, 1.8], [size * 0.3, 2.2], [0, 1.2]], 12)); };
  for (const [z, y] of [[604, 236], [640, 330], [668, 405], [690, 470], [704, 540], [730, 610], [760, 92], [600, 120], [900, 620], [1120, 628], [1340, 616], [1600, 520], [1600, 120], [430, 150], [290, 145]] as const) screw(z, y);
  for (const [z, y] of [[700, 30], [980, 84], [1380, 74], [1530, 30]] as const) screw(z, y, 11);
}

/** Round nozzles that blow fresh air. */
function vents(): void {
  const vent = (at: P3, out: P3, radius: number, boss: number): void => {
    pair("trim", TRIM, turned(at, out, [[radius * 1.72, -boss - 26], [radius * 1.66, -boss - 4], [radius * 1.5, -10], [radius * 1.24, -2], [radius * 1.02, 0]], 32), { finest: 30 });
    pair("metal", "#33363a", turned(at, out, [[radius * 1.04, -4], [radius * 1.04, 4], [radius * 0.94, 9], [radius * 0.82, 8], [radius * 0.66, -6], [radius * 0.62, -20]], 32), { finest: 30 });
    pair("metal", STEEL, turned(at, out, [[radius * 0.6, -12], [radius * 0.52, -2], [radius * 0.36, 3], [radius * 0.32, -2], [0, -4]], 24), { finest: 30 });
  };
  vent([-494, 268, 672], unit([0.9, 0.02, 0.44]), 33, 26);
  vent([-478, 658, 640], unit([0.62, -0.36, 0.7]), 30, 30);
  vent([-470, 582, 1555], unit([0.8, -0.3, -0.5]), 27, 24);
}

/** The strip along the middle of the roof, with speaker, lamps and the sun visors. */
function overhead(): void {
  const low = table([[700, 682], [800, 684], [1000, 676], [1205, 655], [1486, 622], [1758, 566], [1820, 560]]), rows = curve([[706, 0], [800, 0], [1000, 0], [1205, 0], [1486, 0], [1758, 0], [1815, 0]] as P2[], 5);
  put("trim", TRIM, loft(rows.map(([z]) => { const y = low(z), top = roof(0, z) + 6; return [[-104, top], [-92, y + 12], [-80, y + 2], [-60, y], [0, y - 1], [60, y], [80, y + 2], [92, y + 12], [104, top]].map(([x, v]): P3 => [x!, v!, z]); }), { around: false, caps: false }), { grain: "xz" });
  put("trim", TRIM, box([0, 692, 703], [204, 26, 18], 6), { grain: "xz" });
  const on: Sheet["at"] = (x, z) => [x, low(z) - 1, z], down = (): P3 => [0, -1, 0], line = (o: readonly P2[]): void => put("trim", GROOVE, molding(o, on, down, [[-1.5, 0.5], [1.5, 0.5]]), { grain: "xz" });
  line(rounded([[-72, 880, 10], [72, 880, 10], [72, 1190, 10], [-72, 1190, 10]]));
  line(rounded([[-72, 1215, 10], [72, 1215, 10], [72, 1480, 10], [-72, 1480, 10]]));
  const speaker = oval(40).map(([a, b]): P2 => [a * 52, 785 + b * 34]);
  put("plastic", BLACK, sheet({ from: [-54, 749], to: [54, 821], step: 9, region: inside(speaker), at: (x, z) => [x, low(z) - 3, z] }), { grain: "xz" });
  put("trim", PIPING, molding(speaker, on, down, [[-3, 1], [-1, 6], [3, 5], [6, -2]]), { grain: "xz" });
  const lamp = (x: number, z: number, r: number, lit: boolean): void => {
    put("metal", "#4a4d50", turned([x, low(z) + 2, z], [0, -1, 0], [[r * 1.3, 0], [r * 1.24, 4], [r * 1.04, 7], [r * 0.9, 5], [r * 0.84, -2]], 28), { grain: "xz" });
    put(lit ? "lamp" : "plastic", lit ? "#dfe6e4" : BLACK, turned([x, low(z) + 2, z], [0, -1, 0], [[r * 0.86, 0], [r * 0.5, 3.5], [0, 4.5]], 24), { grain: "xz" });
  };
  lamp(0, 960, 30, true); lamp(0, 1130, 22, true); lamp(-26, 1052, 9, false); lamp(26, 1052, 9, false); lamp(0, 1360, 30, true);
  for (const s of [-1, 1]) {
    const o = rounded([[s * 82, 736, 14], [s * 372, 736, 40], [s * 440, 800, 30], [s * 428, 920, 24], [s * 92, 926, 14]], 6), at = (x: number, z: number, h: number): P3 => [x, 652 + (z - 736) * 0.1 + h, z];
    put("plastic", "#222325", plate(o, at, 11, s > 0), { grain: "xz", finest: 60 });
    put("plastic", "#2c2d30", molding(o, (x, z) => at(x, z, 0), () => [0, -1, 0], [[1, -10], [3, -5], [1, 1], [-4, 1], [-5, -1]]), { grain: "xz", finest: 60 });
    put("metal", STEEL, tube([[s * 96, 668, 728], [s * 400, 668, 728]], 5)); put("plastic", BLACK, box([s * 414, 676, 728], [40, 30, 30], 6));
  }
}

// --- Panel -------------------------------------------------------------------------------------------------------------

/** From panel millimeters, as in `src/cockpit/layout.ts`, to the airframe. */
const panel = (x: number, y: number, height = 0): P3 => [x - MIDDLE_X, PANEL_TOP_Y - y, FACE_Z + height];
/** The edge of the panel under the hood, from the middle to the right: [x, y]. */
const HOOD: readonly P2[] = [[0, 364], [130, 363.5], [248, 362], [336, 357], [400, 346], [440, 330], [478, 306], [502, 280], [517, 250], [525, 222], [529, 196]];
const LOWER_Y = PANEL_TOP_Y - LOWER_PANEL_Y, BOTTOM_Y = -88;

function instrumentPanel(): void {
  const right = curve(HOOD, 6), whole: P2[] = [...right.slice(1).reverse().map(([x, y]): P2 => [-x, y]), ...right];
  const face = inside([...whole.map(([x, y]): P2 => [x * 1.006, y + 5]), [533, 20], [-533, 20]]);
  put("panel", GRAY, sheet({ from: [-540, 20], to: [540, 376], step: 18, region: face, at: (x, y) => [x, y, FACE_Z] }), { grain: "xy", finest: 60 });
  // The black panel below stands out a little.
  const lower: readonly P2[] = [[-533, BOTTOM_Y], [-140, BOTTOM_Y], [-104, -116], [104, -116], [140, BOTTOM_Y], [533, BOTTOM_Y], [533, LOWER_Y], [178, LOWER_Y], [178, 22], [0, 22], [0, LOWER_Y], [-533, LOWER_Y]];
  put("plastic", BLACK, sheet({ from: [-540, -120], to: [540, LOWER_Y + 6], step: 14, region: inside(lower), at: (x, y) => [x, y, FACE_Z + 3] }), { grain: "xy", finest: 40 });
  for (const [a, b] of [[-533, 0], [178, 533]] as const) put("plastic", "#26282a", box([(a + b) / 2, LOWER_Y, FACE_Z + 1.5], [b - a, 4, 5], 1.8, 1), { grain: "xz", finest: 180 });
  for (const s of [-1, 1]) {
    put("plastic", BLACK, prism([[FACE_Z - 14, BOTTOM_Y + 6], [FACE_Z + 5, BOTTOM_Y + 4], [FACE_Z + 13, BOTTOM_Y - 8], [FACE_Z + 11, BOTTOM_Y - 40], [FACE_Z - 4, BOTTOM_Y - 46], [FACE_Z - 14, BOTTOM_Y - 40]], "x", s < 0 ? -533 : 146, s < 0 ? -146 : 533, 2), { grain: "xz", finest: 50 });
    put("plastic", BLACK, bar([[s * 533, 200, FACE_Z + 2], [s * 534, 60, FACE_Z + 4], [s * 533, BOTTOM_Y - 40, FACE_Z + 6]].map((at) => ({ at: at as unknown as P3, wide: 14, high: 18 })), [0, 0, 1], { power: 3 }), { finest: 50 });
  }
  hood(whole);
  for (const [x, y] of SCREWS) put("metal", "#6f757b", turned(panel(x, y), [0, 0, 1], [[4.2, 0], [4, 1.6], [2.6, 2.2], [1.4, 1.2], [0, 1.1]], 12), { grain: "xy" });
  // Collars of the two columns, and the placards on the right side.
  pair("plastic", BLACK, turned([-246, 112, FACE_Z], [0, 0, 1], [[33, 0], [31, 5], [25, 8], [24, 30], [21, 34], [17, 34], [16, 12], [0, 12]], 32), { grain: "xy" });
  for (const p of INERT) if (p.shape !== "other") inert(p);
}
/** Between the instruments, and along the edges of the panel. */
export const SCREWS: readonly P2[] = [
  ...[29, 122, 212].flatMap((y) => [-137, 229].map((x): P2 => [x, y])), [229, 303], ...[27, 132].map((y): P2 => [131, y]), [-48, 27], [40, 27], [-272, 118], [-272, 205], [-272, 312], [-137, 254], [-50, 300], [112, 312],
  ...[34, 130, 226, 318].map((y): P2 => [432, y]), [600, 30], [728, 66], [762, 150], [765, 240], [765, 316], [600, 318],
  [-270, 345], [-40, 340], [120, 340], [-270, 440], [-60, 440], [400, 345], [620, 345], [755, 345], [755, 440], [560, 440],
];

/** The padded hood over the instruments, and the shelf from there to the windshield. */
function hood(edge: readonly P2[]): void {
  const section: readonly P2[] = [[331, 9], [366, 15], [403, 21], [438, 26], [459, 27.5], [470, 24], [474, 18], [470, 11], [458, 7], [437, 6], [400, 3], [353, -1]];
  const reach = table([[190, 0.2], [222, 0.36], [250, 0.55], [292, 0.76], [330, 0.92], [356, 1], [370, 1]]);
  const out = (i: number): P2 => { const [x0, y0] = edge[Math.max(0, i - 1)]!, [x1, y1] = edge[Math.min(edge.length - 1, i + 1)]!, l = Math.hypot(x1 - x0, y1 - y0); return [-(y1 - y0) / l, (x1 - x0) / l]; };
  put("plastic", "#191a1c", loft(edge.map(([x, y], i) => { const [nx, ny] = out(i), k = reach(y); return section.map(([z, d]): P3 => [x + nx * d, y + ny * d, 331 + (z - 331) * k]); }), { flip: true }), { grain: "xz", finest: 45 });
  const drop = table([[62, 30], [70, 29], [207, 11], [331, 0]]), rows = [62, 110, 160, 207, 250, 295, 335];
  put("plastic", "#17181a", loft(rows.map((z) => edge.map(([x, y], i): P3 => { const [nx, ny] = out(i), k = Math.min(1, wall(z, 200) / 533); return [(x + nx * 9) * k, Math.max(196, y + ny * 9 - drop(z)), z]; })), { around: false, caps: false, flip: true }), { grain: "xz" });
}

/** Switches and breakers that only look like their model. */
function inert({ shape, x, y, w, h, height, on, red }: Inert): void {
  const at = (dx: number, dy: number, up: number): P3 => panel(x + dx, y + dy, y > LOWER_PANEL_Y ? up + 3 : up), out: P3 = [0, 0, 1], fine = { grain: "xy", finest: 40 } as const;
  if (shape === "breaker") {
    put("metal", "#54585c", turned(at(0, 0, 0), out, [[w * 0.5, 0], [w * 0.5, 2], [w * 0.42, 3.4], [w * 0.36, 3.4]], 20), fine);
    put("metal", STEEL, turned(at(0, 0, 0), out, [[w * 0.34, 0], [w * 0.34, height - 4.5], [w * 0.28, height - 3.2], [0, height - 3]], 18), fine);
  } else if (shape === "toggle") {
    put("metal", "#777c80", turned(at(0, 0, 0), out, [[w * 0.42, 0], [w * 0.42, 2.4], [w * 0.28, 3], [w * 0.28, 5], [0, 5.5]], 12), fine);
    const s = on ? -1 : 1;
    put("metal", STEEL, bar([[0, 0, 3], [0, s * 5, 12], [0, s * 9, height - 4], [0, s * 10, height - 1]].map(([a, b, c], i) => ({ at: at(a!, b!, c!), wide: [4, 5, 7.4, 4][i]!, high: [4, 5, 6, 3][i]! })), [1, 0, 0], { segments: 12, power: 2 }), fine);
  } else if (shape === "rocker") {
    put("plastic", "#101112", box(at(0, 0, 2.5), [w, h, 5], 1.5), fine);
    for (const s of [-1, 1]) {
      const key: readonly P2[] = [[-h / 2 + 3, 2], [h / 2 - 3, 2], [h / 2 - 3, 11], [0, 5.5], [-h / 2 + 3, 7]];
      put("plastic", red ? RED : "#7c8185", prism(key.map(([b, up]): P2 => [at(0, 0, up)[2], at(0, -b, 0)[1]]), "x", at(s * w * 0.225, 0, 0)[0] - w * 0.2, at(s * w * 0.225, 0, 0)[0] + w * 0.2, 0.8), fine);
    }
  } else if (shape === "key") {
    put("plastic", "#0f1011", turned(at(0, 0, 0), out, [[w * 0.52, 0], [w * 0.5, 4], [w * 0.4, 5]], 32), fine);
    put("metal", STEEL, turned(at(0, 0, 0), out, [[w * 0.36, 4], [w * 0.34, 12], [w * 0.28, 13], [0, 13]], 28), fine);
    put("metal", STEEL, prism(rounded([[-5, 15], [5, 15], [16, 30], [12, 42], [-12, 42], [-16, 30]].map(([a, b]) => { const r = -0.62, [px, py] = [a! * Math.cos(r) - (b! - 15) * Math.sin(r) * 0.35, a! * Math.sin(r)]; return [at(px, 0, 0)[0], at(0, -py - (b! - 15) * 0.45, 0)[1], 4] as const; })), "z", at(0, 0, 13)[2], at(0, 0, 18)[2], 1), fine);
  } else if (shape === "dimmer") {
    put("plastic", "#141517", turned(at(0, 0, 0), out, [[w * 0.5, 0], [w * 0.48, 9], [w * 0.4, 10], [w * 0.36, 10]], 28), fine);
    put("metal", STEEL, turned(at(0, 0, 0), out, [[w * 0.33, 9], [w * 0.32, height - 1], [w * 0.28, height], [0, height]], 24), fine);
  } else if (shape === "pull") {
    put("metal", "#5c6064", turned(at(0, 0, 0), out, [[w * 0.34, 0], [w * 0.34, 4], [w * 0.2, 5], [w * 0.2, height - 12]], 18), fine);
    put("plastic", red ? RED : "#232527", turned(at(0, 0, 0), out, [[w * 0.3, height - 14], [w * 0.5, height - 10], [w * 0.5, height - 3], [w * 0.4, height], [w * 0.2, height - 0.5], [0, height - 1]], 24), fine);
  } else {
    const [mx, my, mz] = at(0, 0, 0), top = my - 1, z = mz - 3 + height;
    put("plastic", "#2a2c2f", turned([mx, top, z], [0, 1, 0], [[34, 0], [33, 4], [26, 5], [0, 5]], 32), { grain: "xz", finest: 40 });
    const arm = (path: readonly (readonly [number, number, number, number])[]): BufferGeometry => bar(path.map(([a, b, wide, high]) => ({ at: [mx + a, top + 14, z + b] as P3, wide, high })), [0, 1, 0], { segments: 14, power: 2.6 });
    put("plastic", WHITE, arm([[-54, 10, 8, 8], [-48, 9, 15, 12], [-20, 3, 20, 15], [0, 0, 26, 17], [20, 3, 20, 15], [48, 9, 15, 12], [54, 10, 8, 8]]), { grain: "xz", finest: 40 });
    put("plastic", WHITE, arm([[0, 6, 24, 17], [0, -20, 18, 15], [0, -42, 9, 12], [0, -48, 3, 6]]), { grain: "xz", finest: 40 });
    put("metal", "#33363a", turned([mx, top + 20, z], [0, 1, 0], [[10, 0], [9, 4], [0, 4]], 18), { grain: "xz", finest: 40 });
  }
}

/** The pedestal between the pilots, with the gate for the trim wheel, and the pedals. */
function pedestal(): void {
  const front = (y: number): number => FACE_Z + pedestalHeight(PANEL_TOP_Y - y), slot: readonly P2[] = [[-66, -128], [-48, -128], [-48, -300], [-66, -300]];
  const face = inside(rounded([[-99, -92, 2], [99, -92, 2], [99, -412, 3], [-99, -412, 3]])), gate = inside(rounded(slot.map(([x, y]) => [x, y, 7] as const)));
  put("plastic", BLACK, sheet({ from: [-100, -414], to: [100, -90], step: 9, region: (x, y) => Math.min(face(x, y), -gate(x, y)), at: (x, y) => [x, y, front(y)] }), { grain: "xy", finest: 40 });
  put("plastic", "#08090a", sheet({ from: [-70, -304], to: [-44, -124], step: 26, region: () => 1, at: (x, y) => [x, y, front(y) - 40] }), { grain: "xy" });
  put("plastic", "#26282a", molding(rounded(slot.map(([x, y]) => [x, y, 7] as const)), (x, y) => [x, y, front(y)], () => [0, 0, 1], [[4, 0], [3, 2.4], [0, 2.4], [-1, -30]]), { grain: "xy", finest: 40 });
  for (const s of [-1, 1]) put("plastic", BLACK, sheet({ from: [62, -560], to: [516, -88], step: 30, region: (z, y) => Math.min((y > -412 ? front(y) : 512) - z, y + 551), at: (z, y) => [s * 99, y, z], flip: s > 0 }), { finest: 50 });
  // The step with the fuel selector.
  put("plastic", BLACK, sheet({ from: [-99, 380], to: [99, 506], step: 14, region: () => 1, at: (x, z) => [x, -411 - (z > 496 ? (z - 496) * 0.35 : 0), z], flip: true }), { grain: "xz", finest: 40 });
  put("plastic", BLACK, sheet({ from: [-99, -552], to: [99, -414], step: 20, region: () => 1, at: (x, y) => [x, y, 512 - Math.max(0, y + 422) * 0.75] }), { grain: "xy", finest: 40 });
  // Fuel shutoff, microphone and its cord.
  put("metal", STEEL, turned([60, -372, front(-372)], [0, 0.09, 1], [[8, 0], [8, 3], [4, 4], [4, 14]], 16), { grain: "xy" }); put("plastic", RED, turned([60, -371, front(-372)], [0, 0.09, 1], [[4, 12], [11, 14], [11, 22], [8, 24], [0, 24]], 20), { grain: "xy" });
  put("plastic", "#2b2d30", bar([[46, -138, 384, 26, 10], [46, -146, 388, 38, 22], [46, -176, 392, 39, 27], [46, -216, 392, 33, 24], [46, -258, 390, 28, 18], [46, -266, 388, 16, 8]].map(([x, y, z, wide, high]) => ({ at: [x!, y!, z!] as P3, wide: wide!, high: high! })), [0, 0, 1], { segments: 20, power: 3.2 }), { grain: "xy", finest: 40 });
  put("plastic", "#0d0e0f", tube(curve([[46, -266, 388], [56, -300, 402], [96, -326, 404], [124, -280, 392], [132, -180, 376], [128, -108, 362]] as unknown as P3[], 6), 3.2, 8));

  pair("plastic", "#161719", sheet({ from: [96, -552], to: [540, 60], step: 60, region: () => 1, at: (x, y) => [x, y, 150 + Math.max(0, -y - 420) * 0.9] }), { grain: "xy" });
  for (const x of [172, 318]) {
    const tilt = (dy: number, out: number): P3 => [x, -392 + dy * 0.87 - out * 0.45, 318 - dy * 0.46 - out * -0.87];
    for (const s of [-1, 1]) {
      const at = (dx: number, dy: number, up: number): P3 => { const [px, py, pz] = tilt(dy, up); return [s * (px + dx), py, pz]; };
      put("plastic", "#1f2022", loft([[0, 0.92], [3, 1], [12, 1], [16, 0.92]].map(([up, k]) => rounded([[-50, -72, 8], [50, -72, 8], [45, 76, 12], [-45, 76, 12]], 3).map(([a, b]) => at(a * k! * s, b * k!, up!))), {}), { grain: "xy" });
      for (let i = -3; i <= 4; i++) put("plastic", "#2a2b2e", bar([[-41, i * 16 - 5], [41, i * 16 - 5]].map(([a, b]) => ({ at: at(a! * s, b!, 17), wide: 6, high: 5 })), [0, 0, 1], { segments: 8 }), { grain: "xy" });
      put("metal", "#4a4d50", tube([at(0, -62, 6), at(0, -96, -10), [s * x, -560, 300]], 8, 8));
    }
  }
}

// --- Seats -------------------------------------------------------------------------------------------------------------

function seats(): void {
  const cushion = (x: number, z0: number, z1: number, y: number, wide: number, thick: number, color = SEAT): void => {
    const rows = [[0, 0.72, 0.5], [0.06, 0.94, 0.84], [0.2, 1, 1], [0.6, 0.99, 0.94], [0.9, 0.96, 0.9], [1, 0.8, 0.6]];
    put("fabric", color, bar(curve(rows as unknown as unknown as P3[], 4).map(([t, w, h]) => ({ at: [x, y + 8 * Math.sin(Math.PI * t), lerp(z0, z1, t)] as P3, wide: wide * w, high: thick * h })), [0, 1, 0], { segments: 26, power: 3.6 }), { grain: "xz", finest: 90 });
  };
  const back = (x: number, z: number, y0: number, y1: number, wide: number, thick: number, lean: number): void => {
    const rows = [[0, 0.8, 0.6], [0.05, 0.94, 0.9], [0.3, 1, 1.1], [0.7, 0.97, 0.9], [0.92, 0.84, 0.72], [1, 0.62, 0.4]];
    put("fabric", SEAT, bar(curve(rows as unknown as unknown as P3[], 4).map(([t, w, h]) => ({ at: [x, lerp(y0, y1, t), z + lean * t] as P3, wide: wide * w, high: thick * h })), [0, 0, 1], { segments: 26, power: 3.4 }), { grain: "xy", finest: 90 });
  };
  for (const x of [-250, 250]) {
    cushion(x, 1010, 1440, -270, 440, 130); back(x, 1420, -240, 330, 430, 110, 110);
    cushion(x, 1000, 1400, -372, 380, 90, SEAT_SIDE);
    // Headrest on its two rods.
    put("fabric", SEAT, bar([[x - 118, 26, 60], [x - 104, 70, 100], [x, 84, 116], [x + 104, 70, 100], [x + 118, 26, 60]].map(([a, thick, high]) => ({ at: [a!, 432, 1548] as P3, wide: high!, high: thick! })), [0, 0, 1], { segments: 20, power: 3 }), { grain: "xy" });
    for (const s of [-1, 1]) put("metal", STEEL, tube([[x + s * 56, 300, 1534], [x + s * 56, 420, 1546]], 6, 10));
    for (const s of [-1, 1]) { put("metal", "#55595c", box([x + s * 160, -470, 1200], [22, 130, 330], 4, 1), { finest: 200 }); put("metal", "#2a2c2e", box([x + s * 160, -543, 1120], [30, 16, 900], 3, 1), { finest: 400 }); }
    // Lap belt, lying on the cushion.
    put("fabric", "#26282b", bar(curve([[x - 214, -260, 1380], [x - 150, -196, 1340], [x, -190, 1300], [x + 150, -196, 1340], [x + 214, -260, 1380]] as unknown as P3[], 6).map((at) => ({ at, wide: 4, high: 46 })), [0, 0, 1], { segments: 8, power: 4 })); put("metal", STEEL, box([x, -186, 1300], [60, 10, 52], 4));
  }
  cushion(0, 1800, 2180, -190, 860, 130); back(0, 2170, -170, 330, 860, 100, 90);
}

// --- Yoke --------------------------------------------------------------------------------------------------------------

/** The left yoke, around its own axis: x and y from the axis, z from the face of the panel. The right one is the same. */
function yoke(): void {
  const own: Options = { group: "yoke", grain: "xy", finest: 45 };
  const hub = rounded([[-25, 44, 9], [25, 44, 9], [44, -34, 10], [42, -58, 14], [-42, -58, 14], [-44, -34, 10]], 5);
  put("plastic", BLACK, loft([[104, 0.86], [108, 0.97], [118, 1], [142, 1], [151, 0.95], [155, 0.84]].map(([z, k]) => hub.map(([x, y]): P3 => [x * k!, (y + 6) * k! - 6, z!])), {}), own);
  // The emblem of the aircraft: a bird's wing.
  put("plastic", "#5a5e62", prism([[-15, -14], [-4, 9], [15, 16], [6, 6], [11, 5], [2, -3], [6, -4], [-5, -11]], "z", 154.5, 156.5, 0.4), own);
  put("metal", STEEL, tube([[0, 0, -230], [0, 0, 106]], 12.5, 18), { ...own, finest: 400 });
  put("plastic", BLACK, turned([0, 0, 84], [0, 0, 1], [[13, 0], [22, 4], [24, 22]], 28), own);
  for (const s of [-1, 1]) {
    const horn = curve([[30, -56, 130, 40, 38], [62, -62, 130, 34, 34], [94, -63, 131, 31, 32], [119, -55, 132, 31, 32], [130, -36, 133, 32, 33], [128, -10, 134, 33, 35], [118, 18, 136, 34, 38], [106, 44, 138, 34, 38], [99, 62, 139, 32, 34], [96, 70, 139, 20, 22]] as (readonly number[])[], 4);
    put("plastic", BLACK, bar(horn.map(([x, y, z, wide, high]) => ({ at: [s * x!, y!, z!] as P3, wide: wide!, high: high! })), [0, 0, 1], { segments: 16, power: 2.5 }), own);
    // The seam around the grip.
    put("plastic", "#0c0d0e", bar(horn.slice(23, 25).map(([x, y, z, wide, high]) => ({ at: [s * x!, y!, z!] as P3, wide: wide! + 1, high: high! + 1 })), [0, 0, 1], { segments: 16, power: 2.5 }), own);
  }
  // On the left grip: the trim switch and the red button that disconnects the autopilot.
  const { disconnect, trim } = YOKE_SWITCHES;
  put("plastic", "#33363a", box([trim.x, trim.y, 157], [trim.w, trim.h, 5], 2), own); put("plastic", "#85898d", box([trim.x, trim.y, 160], [8, 16, 5], 2), own);
  put("plastic", RED, turned([disconnect.x, disconnect.y, 154], [0, 0, 1], [[7, 0], [7, 4], [5.5, 5.5], [0, 6]], 18), own);
}

// --- Outside -----------------------------------------------------------------------------------------------------------

function airframe(): void {
  const wide = table([[-1085, 210], [-1000, 340], [-900, 414], [-600, 460], [-300, 490], [0, 518], [150, 530]]), top = table([[-1085, 140], [-1040, 172], [-977, 210], [-834, 243], [-720, 263], [-421, 296], [-21, 323], [70, 347], [150, 352]]);
  const ring = (z: number, k = 1): P3[] => Array.from({ length: 37 }, (_, i) => { const t = Math.PI * i / 36, bend = (v: number): number => Math.sign(v) * Math.abs(v) ** (2 / 2.7); return [wide(z) * k * bend(Math.cos(t)), -60 + (top(z) + 60) * (0.1 + 0.9 * k) * bend(Math.sin(t)), z]; });
  const paint = ([x, y, z]: P3): string => { const edge = y - (120 + (z + 1085) * 0.06); return Math.abs(x) > 200 && edge > 0 && edge < 46 ? STRIPE : WHITE; };
  put("paint", paint, loft([ring(-1092, 0.86), ...[-1085, -1060, -1030, -977, -900, -834, -720, -600, -421, -300, -150, -21, 70, 105].map((z) => ring(z))], { around: false, caps: false, flip: true }), { grain: "xz", finest: 130 });
  put("plastic", "#4b4f52", tube(Array.from({ length: 13 }, (_, i): P3 => { const [x, y] = ring(-330)[i * 3]!; return [x, y + 0.5, -330]; }), 1.6, 6), { finest: 200 });
  put("paint", WHITE, turned([0, 30, -1120], [0, 0, -1], [[150, -26], [148, 0], [120, 70], [74, 140], [30, 180], [0, 190]], 32), { group: "propeller", grain: "xy", finest: 90 });
  for (const s of [-1, 1]) {
    const blade = [[0, 90, 40, 0.9], [160, 110, 30, 0.7], [400, 132, 20, 0.5], [700, 122, 13, 0.34], [900, 92, 9, 0.26], [965, 48, 6, 0.24]] as const;
    put("paint", ([, y]) => (Math.abs(y - 30) > 880 ? "#d8b21c" : "#2b2d2f"), loft(curve(blade as unknown as (readonly number[])[], 4).map(([r, chord, thick, twist]) => oval(14).map(([a, b]): P3 => { const c = Math.cos(twist!), w = Math.sin(twist!), u = a * chord! / 2, v = b * thick! / 2; return [s * (u * c - v * w), 30 + s * r!, -1150 + u * w + v * c]; }))), { group: "propeller", grain: "xy", finest: 200 });
  }
  // Wing: a flat underside, a round nose and a thin rear edge.
  const profile: readonly P2[] = [[0, 0.42], [0.02, 0.62], [0.08, 0.82], [0.2, 0.97], [0.34, 1], [0.55, 0.84], [0.78, 0.46], [1, 0.06], [0.99, 0.02], [0.7, 0.06], [0.4, 0.02], [0.15, 0.02], [0.05, 0.12], [0.01, 0.28]];
  const spans = [[562, 0.91, 1], [640, 0.94, 1], [860, 1, 1], [2600, 1, 1], [3600, 0.9, 0.86], [4600, 0.78, 0.7], [5300, 0.7, 0.6], [5440, 0.6, 0.42], [5500, 0.4, 0.14]] as const;
  const dihedral = (x: number): number => 548 + (x - 700) * 0.0388;
  pair("paint", ([x]) => (x > 5290 || x < -5290 ? STRIPE : WHITE), loft(spans.map(([x, chord, thick]) => curve(profile, 2, true).map(([a, b]): P3 => [x, dihedral(x) + 100 * (1 - thick) + b * 204 * thick, 555 + (1 - chord) * (x < 900 ? 1615 : 560) + a * 1615 * chord])), { flip: true }), { grain: "xz", finest: 700 });
  for (const [from, to, z] of [[900, 2560, 1800], [2640, 5200, 1840]] as const) pair("plastic", "#6b6f72", tube([[from, dihedral(from) + 1, z], [to, dihedral(to) + 1, z - (to > 3000 ? 180 : 0)]], 4, 6), { finest: 500 });
  pair("paint", WHITE, bar([[540, -400, 585], [1100, -90, 660], [1900, 340, 765], [2560, 690, 850]].map((at) => ({ at: at as unknown as P3, wide: 128, high: 40 })), [0.45, -0.9, 0], { segments: 18, power: 2 }), { finest: 260 });
  pair("paint", WHITE, bar([[2470, 640, 845], [2560, 668, 855], [2620, 690, 860]].map((at) => ({ at: at as unknown as P3, wide: 210, high: 60 })), [0.45, -0.9, 0], { segments: 14, power: 2 }), { finest: 260 });
}

export function buildParts(): readonly Part[] {
  parts.length = 0;
  shell(); sides(); vents(); overhead(); instrumentPanel(); pedestal(); seats(); yoke(); airframe();
  return [...parts];
}
/** The axes of both columns, at the face of the panel. */
export const YOKES_AT: readonly P3[] = [[-246, 112, FACE_Z], [246, 112, FACE_Z]];
