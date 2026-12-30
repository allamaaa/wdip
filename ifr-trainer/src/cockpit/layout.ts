/**
 * The instrument panel as data. All lengths are millimeters on the face of the panel: x to the right of the pilot's own center line, and y
 * down from the upper edge of the instruments. Nothing here knows how it is drawn.
 *
 * Six-pack in front of the pilot, course indicators right of it, one row below for the rest, then the radio stack, then the levers.
 */
import type { AutopilotButton } from "../autopilot/autopilot.ts";
import type { NavName } from "../nav/radios.ts";
import type { ButtonId, EntryId, HoldId, KnobId, LeverId, RadioName } from "./controls.ts";

/** Center, width and height. */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
const box = (left: number, top: number, w: number, h: number): Rect => ({ x: left + w / 2, y: top + h / 2, w, h });
export const edges = (r: Rect): { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } =>
  ({ left: r.x - r.w / 2, right: r.x + r.w / 2, top: r.y - r.h / 2, bottom: r.y + r.h / 2 });
const around = (rects: readonly Rect[], margin: number): Rect => {
  const all = rects.map(edges), left = Math.min(...all.map((e) => e.left)) - margin, top = Math.min(...all.map((e) => e.top)) - margin;
  return box(left, top, Math.max(...all.map((e) => e.right)) + margin - left, Math.max(...all.map((e) => e.bottom)) + margin - top);
};

// --- Instruments -------------------------------------------------------------------------------------------------------

export type GaugeId = "airspeed" | "attitude" | "altimeter" | "nav1" | "turn" | "heading" | "vertical" | "nav2" | "timer" | "tachometer" | "fuel" | "compass";
/** Radius of the visible dial, and of the ring around it. */
export const DIAL_RADIUS = 43, BEZEL_RADIUS = 46;
const PITCH = 94, FIRST_ROW = 47;
const ROWS: readonly (readonly GaugeId[])[] = [
  ["airspeed", "attitude", "altimeter", "nav1"],
  ["turn", "heading", "vertical", "nav2"],
  ["timer", "tachometer", "fuel", "compass"],
];
/** Centers of the round instruments. The attitude indicator is straight ahead of the pilot. */
export const GAUGES = Object.fromEntries(ROWS.flatMap((row, j) => row.map((id, i) => [id, { x: (i - 1) * PITCH, y: FIRST_ROW + j * PITCH }]))) as
  Readonly<Record<GaugeId, { readonly x: number; readonly y: number }>>;

// --- Controls ----------------------------------------------------------------------------------------------------------

/** How far the parts stand out from the panel. */
export const HEIGHTS = { stack: 4, button: 7, outerKnob: 14, innerKnob: 26, knob: 15, lever: 18 } as const;

export type Place =
  | { readonly kind: "knob"; readonly id: KnobId; readonly x: number; readonly y: number; readonly radius: number; /** Of the knob on top of this one. */ readonly inner?: number; readonly height: number }
  | ({ readonly kind: "button"; readonly id: ButtonId; readonly height: number } & Rect)
  | ({ readonly kind: "hold"; readonly id: HoldId; readonly height: number } & Rect)
  | ({ readonly kind: "entry"; readonly id: EntryId; readonly height: number } & Rect)
  | ({ readonly kind: "lever"; readonly id: LeverId; readonly height: number } & Rect);

/** In the free corners between the round instruments. */
const CORNER = 39;
const corner = (gauge: GaugeId, side: -1 | 1, id: KnobId): Place => ({ kind: "knob", id, x: GAUGES[gauge].x + side * CORNER, y: GAUGES[gauge].y + CORNER, radius: 9, height: HEIGHTS.knob });

export const STACK: Rect = box(240, 0, 200, 282);
const at = (left: number, top: number, w: number, h: number): Rect => box(edges(STACK).left + left, top, w, h);
export const OUTER_KNOB_RADIUS = 17, INNER_KNOB_RADIUS = 10.5;
const dualKnob = (outer: KnobId, inner: KnobId, x: number, y: number): readonly Place[] => [
  { kind: "knob", id: outer, x, y, radius: OUTER_KNOB_RADIUS, inner: INNER_KNOB_RADIUS, height: HEIGHTS.outerKnob },
  { kind: "knob", id: inner, x, y, radius: INNER_KNOB_RADIUS, height: HEIGHTS.innerKnob },
];
const push = (id: ButtonId, r: Rect): Place => ({ kind: "button", id, height: HEIGHTS.button, ...r });
const entry = (id: EntryId, r: Rect): Place => ({ kind: "entry", id, height: HEIGHTS.stack, ...r });

/** The units of the stack from top to bottom. */
export const DME_UNIT = at(0, 0, 200, 40);
export const RADIO_UNITS: Readonly<Record<RadioName, Rect>> = { nav1: at(0, 42, 200, 43), nav2: at(0, 87, 200, 43), com: at(0, 132, 200, 43) };
export const AUTOPILOT_UNIT = at(0, 177, 200, 105);
export const DME_READOUT = at(5, 14, 66, 21);
export const MARKER_LAMPS = { OM: at(145, 16, 16, 16), MM: at(163, 16, 16, 16), IM: at(181, 16, 16, 16) } as const;
export const ACTIVE_READOUTS: Readonly<Record<RadioName, Rect>> = { nav1: at(35, 57, 52, 23), nav2: at(35, 102, 52, 23), com: at(35, 147, 52, 23) };
export const MODE_DISPLAY = at(4, 181, 192, 28);

const radio = (name: RadioName): readonly Place[] => {
  const { top } = edges(RADIO_UNITS[name]);
  return [
    ...(name === "com" ? [] : [push(`${name satisfies NavName}.ident`, at(5, top + 20, 26, 16))]),
    push(`${name}.swap`, at(90, top + 15, 15, 23)),
    entry(`${name}.standby`, at(108, top + 15, 52, 23)),
    ...dualKnob(`${name}.outer`, `${name}.inner`, edges(STACK).left + 180, top + 21.5),
  ];
};
const MODE_ROWS: readonly (readonly AutopilotButton[])[] = [["AP", "HDG", "NAV", "APR", "BC"], ["FD", "ALT", "VS", "UP", "DN"]];

/** The slots of the levers. A handle moves between the ends of its slot, less {@link LEVER_END} at each. */
export const LEVER_END = 10;
const lever = (id: LeverId, i: number): Place => ({ kind: "lever", id, height: HEIGHTS.lever, ...box(449 + i * 34, 34, 30, 210) });

export const PLACES: readonly Place[] = [
  corner("altimeter", -1, "altimeterSetting"), corner("nav1", -1, "nav1.obs"), corner("nav2", -1, "nav2.obs"),
  corner("heading", -1, "headingCard"), corner("heading", 1, "headingBug"),
  push("timerStart", { x: GAUGES.timer.x - 38, y: GAUGES.timer.y + 38, w: 14, h: 14 }), push("timerReset", { x: GAUGES.timer.x + 38, y: GAUGES.timer.y + 38, w: 14, h: 14 }),
  push("source.nav1", at(77, 15, 31, 19)), push("source.nav2", at(110, 15, 31, 19)),
  ...radio("nav1"), ...radio("nav2"), ...radio("com"),
  ...MODE_ROWS.flatMap((row, j) => row.map((name, i) => push(`autopilot.${name}`, at(4 + i * 23, 214 + j * 21, 21, 18)))),
  push("disconnect", at(4, 257, 55, 20)), { kind: "hold", id: "steering", height: HEIGHTS.button, ...at(62, 257, 55, 20) },
  entry("heading", at(121, 222, 36, 15)), ...dualKnob("headingOuter", "headingInner", edges(STACK).left + 139, 259),
  entry("altitude", at(161, 222, 36, 15)), ...dualKnob("altitudeOuter", "altitudeInner", edges(STACK).left + 179, 259),
  lever("throttle", 0), lever("mixture", 1), lever("trim", 2), lever("flaps", 3),
];
export const place = <K extends Place["kind"]>(kind: K, id: string): Extract<Place, { kind: K }> => {
  const found = PLACES.find((p) => p.kind === kind && p.id === id);
  if (!found) throw new Error(`the panel has no ${kind} "${id}"`);
  return found as Extract<Place, { kind: K }>;
};

/** Height of a lever's handle on the panel for a position from 0, at the bottom, to 1. */
export const leverY = (slot: Rect, position: number): number => slot.y + (0.5 - position) * (slot.h - 2 * LEVER_END);
export const leverPosition = (slot: Rect, y: number): number => Math.min(1, Math.max(0, 0.5 - (y - slot.y) / (slot.h - 2 * LEVER_END)));

/** A straight line of sight, in panel millimeters. The third number is the height above the face of the panel. */
export interface Sight { readonly from: readonly [number, number, number]; readonly to: readonly [number, number, number] }
/** Where a line of sight passes the given height above the panel, or null if it does not come toward the panel. */
export function sightAt({ from, to }: Sight, height: number): { readonly x: number; readonly y: number } | null {
  const fall = from[2] - to[2];
  if (fall <= 0 || from[2] <= height) return null;
  const t = (from[2] - height) / fall;
  return { x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t };
}
/** The control that the pilot points at. Each is hit at the height of its own top, and the highest one wins. */
export function controlAt(sight: Sight): Place | null {
  let best: Place | null = null;
  for (const p of PLACES) {
    const hit = sightAt(sight, p.height);
    if (!hit || (best && best.height >= p.height)) continue;
    if (p.kind === "knob" ? Math.hypot(hit.x - p.x, hit.y - p.y) <= p.radius : Math.abs(hit.x - p.x) <= p.w / 2 && Math.abs(hit.y - p.y) <= p.h / 2) best = p;
  }
  return best;
}

// --- Parts of the panel to look at -------------------------------------------------------------------------------------

const instruments = Object.values(GAUGES).map(({ x, y }): Rect => ({ x, y, w: 2 * BEZEL_RADIUS, h: 2 * BEZEL_RADIUS }));
const levers = PLACES.filter((p) => p.kind === "lever");
/** The captions above and below the slots belong to the levers. */
const LEVERS: Rect = around([...levers, box(levers[0]!.x, 0, 1, 282), box(levers.at(-1)!.x, 0, 24, 1)], 0);
/** With their captions, which are below them. */
const TIMER_KEYS: Rect = box(GAUGES.timer.x - 45, GAUGES.timer.y + 31, 90, 21);
export const AREAS = {
  panel: around([...instruments, TIMER_KEYS, STACK, LEVERS], 4), instruments: around([...instruments, TIMER_KEYS], 2), radios: around([STACK], 3), levers: around([LEVERS], 6),
} as const satisfies Record<string, Rect>;
export type AreaName = keyof typeof AREAS;
