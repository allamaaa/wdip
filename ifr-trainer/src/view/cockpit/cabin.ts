/**
 * The cabin around the panel, and the parts of the aircraft that the pilot sees through the windows. It is plain on purpose, and a file of its
 * own: a finished model can replace it without touching the instruments. Cockpit axes, as in `src/cockpit/head.ts`.
 */
import { CylinderGeometry, ExtrudeGeometry, Mesh, MeshLambertMaterial, Shape, type BufferGeometry } from "three";
import { beam, block, colored, merged, type Triple } from "./parts.ts";

/** The pilot sits left of the middle of the aircraft. */
export const MIDDLE_X = 250;
const HALF_WIDTH = 520, FLOOR_Y = -1060, SILL_Y = -120, WINDOW_TOP_Y = 255, ROOF_Y = 315, REAR_Z = 950;
const TRIM = "#8f9598", LINING = "#777d80", DARK = "#1b1d1f", SEAT = "#4a4038", PAINT = "#b4b9b8", STRIPE = "#c65a1e";

/** A flat outline in the plane of symmetry, given as [distance ahead of the eye, y], and as wide as the cabin. */
function across(color: string, outline: readonly (readonly [number, number])[]): BufferGeometry {
  const shape = new Shape();
  outline.forEach(([ahead, y], i) => shape[i ? "lineTo" : "moveTo"](ahead, y));
  return colored(new ExtrudeGeometry(shape, { depth: 2 * HALF_WIDTH, bevelEnabled: false }).rotateY(Math.PI / 2).translate(MIDDLE_X - HALF_WIDTH, 0, 0), color);
}

/** The upper half of a tapering, flattened tube along z. */
const cowling = (color: string, fromZ: number, toZ: number, fromRadius: number, toRadius: number, topY: number, flat: number): BufferGeometry =>
  colored(new CylinderGeometry(toRadius, fromRadius, toZ - fromZ, 40).rotateX(Math.PI / 2).scale(1, flat, 1).translate(MIDDLE_X, topY - toRadius * flat, (fromZ + toZ) / 2), color);

export function buildCabin(): Mesh {
  const side = (s: -1 | 1): readonly BufferGeometry[] => {
    const wall = MIDDLE_X + s * (HALF_WIDTH + 10), roof = MIDDLE_X + s * (HALF_WIDTH - 25), at = (x: number, y: number, z: number): Triple => [x, y, z];
    return [
      // Door and wall below the windows, the ledge on them, and the frame around the windows.
      block(LINING, [wall, (FLOOR_Y + SILL_Y) / 2, 100], [20, SILL_Y - FLOOR_Y, 1700]), block(TRIM, [wall - s * 14, SILL_Y - 8, 160], [40, 16, 1400]),
      beam(TRIM, at(wall - s * 8, -105, -770), at(roof, ROOF_Y, -400), 46, 34), beam(TRIM, at(wall, SILL_Y, 330), at(roof, ROOF_Y, 300), 40, 90),
      block(TRIM, [wall - s * 16, (WINDOW_TOP_Y + ROOF_Y) / 2, 250], [40, ROOF_Y - WINDOW_TOP_Y, 1350]), block(LINING, [wall, 70, 700], [20, 400, 560]),
      // Wing and its strut.
      block(PAINT, [MIDDLE_X + s * 3000, 420, 230], [4900, 170, 1500]), block(STRIPE, [MIDDLE_X + s * 5400, 420, 230], [120, 172, 1502]),
      beam(PAINT, [MIDDLE_X + s * 560, -780, -40], [MIDDLE_X + s * 2750, 340, 60], 36, 110),
      // Seat.
      block(SEAT, [MIDDLE_X + s * 250, -830, 60], [470, 130, 480]), beam(SEAT, [MIDDLE_X + s * 250, -780, 330], [MIDDLE_X + s * 250, -110, 450], 460, 110),
    ];
  };
  const parts = [
    ...side(-1), ...side(1),
    block(TRIM, [MIDDLE_X, ROOF_Y + 12, 270], [2 * HALF_WIDTH, 24, 1360]), block(TRIM, [MIDDLE_X, ROOF_Y - 8, -400], [2 * HALF_WIDTH - 40, 40, 40]),
    block("#33373a", [MIDDLE_X, FLOOR_Y, 0], [2 * HALF_WIDTH, 20, 1900]), block(LINING, [MIDDLE_X, (FLOOR_Y + ROOF_Y) / 2, REAR_Z], [2 * HALF_WIDTH, ROOF_Y - FLOOR_Y, 20]),
    block(DARK, [MIDDLE_X, -730, -640], [2 * HALF_WIDTH, 680, 20]),
    // Glareshield: a thin hood over the instruments, and the shelf from there to the windshield.
    across(DARK, [[470, -62], [470, -74], [600, -84], [600, -118], [800, -122], [800, -106]]),
    // Nose, with the ring of the spinner.
    cowling(PAINT, -1880, -790, 400, 490, -118, 0.8), cowling(STRIPE, -1884, -1840, 402, 404, -186, 0.8), cowling("#6d7275", -2050, -1884, 25, 130, -370, 1),
  ];
  return new Mesh(merged(parts), new MeshLambertMaterial({ vertexColors: true }));
}
