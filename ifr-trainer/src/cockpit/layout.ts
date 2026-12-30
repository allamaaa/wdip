/**
 * The instrument panel as data. All lengths are millimeters on the face of the panel: x to the right of the pilot's own center line, and y
 * down from the upper edge of the panel. Nothing here knows how it is drawn.
 *
 * The places are those of the classic round-dial panel that the owner gave as the model (see "Cockpit model" in LICENSES.md), rounded to
 * whole millimeters. The radio stack holds this simulator's own units.
 */
import type { AutopilotButton } from "../autopilot/autopilot.ts";
import type { InstrumentId, Panel, SlotId } from "../instruments/panel.ts";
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

/** The middle of the aircraft. The pilot sits left of it. */
export const MIDDLE_X = 244;
/** The gray panel ends here, and the black one below it begins. */
export const LOWER_PANEL_Y = 327;

// --- Instruments -------------------------------------------------------------------------------------------------------

/** Radius of the visible dial, and of the ring around it. */
interface GaugeSize { readonly dial: number; readonly bezel: number }
export const LARGE: GaugeSize = { dial: 40.5, bezel: 43 }, SMALL: GaugeSize = { dial: 28, bezel: 30 };
export type Round = GaugeSize & { readonly x: number; readonly y: number };
const large = (x: number, y: number): Round => ({ x, y, ...LARGE }), small = (x: number, y: number): Round => ({ x, y, ...SMALL });

const COLUMNS = [-92, -4, 84, 178] as const, ROWS = [72, 165, 259] as const;
/** The holes for round instruments. Which instrument is in which slot is for the pilot to choose. Slot `b1` is straight ahead of them. */
export const SLOTS: Readonly<Record<SlotId, Round>> = {
  a1: large(COLUMNS[0], ROWS[0]), b1: large(COLUMNS[1], ROWS[0]), c1: large(COLUMNS[2], ROWS[0]), d1: large(COLUMNS[3], ROWS[0]),
  a2: large(COLUMNS[0], ROWS[1]), b2: large(COLUMNS[1], ROWS[1]), c2: large(COLUMNS[2], ROWS[1]), d2: large(COLUMNS[3], ROWS[1]),
  c3: large(COLUMNS[2], ROWS[2]), d3: large(COLUMNS[3], ROWS[2]),
  s1: small(-178, 88), s2: small(-239, 162), s3: small(-178, 162), s4: small(-239, 234), s5: small(-178, 234),
};

// --- Controls ----------------------------------------------------------------------------------------------------------

/** How far the parts stand out from the panel. */
export const HEIGHTS = { stack: 4, button: 7, outerKnob: 14, innerKnob: 26, knob: 15, flaps: 34, trim: 54 } as const;

export type Place =
  | { readonly kind: "knob"; readonly id: KnobId; readonly x: number; readonly y: number; readonly radius: number; /** Of the knob on top of this one. */ readonly inner?: number; readonly height: number }
  | ({ readonly kind: "button"; readonly id: ButtonId; readonly height: number } & Rect)
  | ({ readonly kind: "hold"; readonly id: HoldId; readonly height: number } & Rect)
  | ({ readonly kind: "entry"; readonly id: EntryId; readonly height: number } & Rect)
  | ({ readonly kind: "lever"; readonly id: LeverId; readonly height: number; /** Movement of the hand from one end to the other. */ readonly travel: number } & Rect);

/** In the free corners between the round instruments. */
const CORNER = 39;
const corner = (side: -1 | 1, id: KnobId) => ({ x, y }: Round): Place => ({ kind: "knob", id, x: x + side * CORNER, y: y + CORNER, radius: 9, height: HEIGHTS.knob });

export const STACK: Rect = box(246, 14, 172, 326);
const at = (left: number, top: number, w: number, h: number): Rect => box(edges(STACK).left + left, edges(STACK).top + top, w, h);
export const OUTER_KNOB_RADIUS = 16, INNER_KNOB_RADIUS = 10;
const dualKnob = (outer: KnobId, inner: KnobId, x: number, y: number): readonly Place[] => [
  { kind: "knob", id: outer, x, y, radius: OUTER_KNOB_RADIUS, inner: INNER_KNOB_RADIUS, height: HEIGHTS.outerKnob },
  { kind: "knob", id: inner, x, y, radius: INNER_KNOB_RADIUS, height: HEIGHTS.innerKnob },
];
const push = (id: ButtonId, r: Rect): Place => ({ kind: "button", id, height: HEIGHTS.button, ...r });
const entry = (id: EntryId, r: Rect): Place => ({ kind: "entry", id, height: HEIGHTS.stack, ...r });

/** The units of the stack from top to bottom. */
export const DME_UNIT = at(0, 0, 172, 43);
export const RADIO_UNITS: Readonly<Record<RadioName, Rect>> = { nav1: at(0, 45, 172, 50), nav2: at(0, 97, 172, 50), com: at(0, 149, 172, 50) };
export const AUTOPILOT_UNIT = at(0, 201, 172, 125);
export const DME_READOUT = at(4, 16, 61, 21);
export const MARKER_LAMPS = { OM: at(123, 18, 14.5, 14.5), MM: at(139, 18, 14.5, 14.5), IM: at(155, 18, 14.5, 14.5) } as const;
const RADIO_ROW = 18;
const active = (name: RadioName): Rect => { const { left, top } = edges(RADIO_UNITS[name]); return box(left + 23, top + RADIO_ROW, 48, 24); };
export const ACTIVE_READOUTS: Readonly<Record<RadioName, Rect>> = { nav1: active("nav1"), nav2: active("nav2"), com: active("com") };
export const MODE_DISPLAY = at(4, 205, 164, 30);

const radio = (name: RadioName): readonly Place[] => {
  const { left, top } = edges(RADIO_UNITS[name]), row = top + RADIO_ROW;
  return [
    ...(name === "com" ? [] : [push(`${name satisfies NavName}.ident`, box(left + 3, row + 2, 18, 20))]),
    push(`${name}.swap`, box(left + 73, row, 13, 24)),
    entry(`${name}.standby`, box(left + 88, row, 48, 24)),
    ...dualKnob(`${name}.outer`, `${name}.inner`, left + 154, top + 27),
  ];
};
const MODE_ROWS: readonly (readonly AutopilotButton[])[] = [["AP", "HDG", "NAV", "APR", "BC"], ["FD", "ALT", "VS", "UP", "DN"]];

/** Where a push-pull knob is above the panel, in and out. In means full throttle, and full rich. */
export const PUSH_PULL = { throttle: { in: 62, out: 152 }, mixture: { in: 60, out: 132 } } as const;
const pushPull = (id: "throttle" | "mixture", x: number, y: number, size: number): Place => ({ kind: "lever", id, x, y, w: size, h: size, height: PUSH_PULL[id].out, travel: 110 });
/** The flap handle slides in a gate, and the trim wheel is let into the pedestal: this is the part of its rim that shows. */
export const FLAP_TRAVEL = 50;
const LEVERS: readonly Place[] = [
  pushPull("throttle", 242, 384, 44), pushPull("mixture", 309, 382, 38),
  { kind: "lever", id: "flaps", x: 436, y: 379, w: 34, h: 72, height: HEIGHTS.flaps, travel: FLAP_TRAVEL },
  { kind: "lever", id: "trim", x: 187, y: 581, w: 30, h: 150, height: HEIGHTS.trim, travel: 700 },
];

/** Knobs and buttons that belong to an instrument, and go with it to its slot. */
const OWN_CONTROLS: Partial<Readonly<Record<InstrumentId, readonly ((at: Round) => Place)[]>>> = {
  altimeter: [corner(-1, "altimeterSetting")], nav1: [corner(-1, "nav1.obs")], nav2: [corner(-1, "nav2.obs")],
  heading: [corner(-1, "headingCard"), corner(1, "headingBug")], hsi: [corner(-1, "hsi.course"), corner(1, "headingBug")],
  timer: ([[-1, "timerStart"], [1, "timerReset"]] as const).map(([side, id]) => ({ x, y }: Round): Place => push(id, { x: x + side * 27, y: y + 32, w: 12, h: 12 })),
};

/** Everything on the panel that is there with any instruments. */
export const FIXED_PLACES: readonly Place[] = [
  push("source.nav1", at(69, 17, 25, 19)), push("source.nav2", at(95, 17, 25, 19)),
  ...radio("nav1"), ...radio("nav2"), ...radio("com"),
  ...MODE_ROWS.flatMap((row, j) => row.map((name, i) => push(`autopilot.${name}`, at(4 + i * 33, 239 + j * 21, 32, 19)))),
  push("disconnect", at(4, 297, 47, 22)), { kind: "hold", id: "steering", height: HEIGHTS.button, ...at(53, 297, 32, 22) },
  entry("altitude", at(88, 297, 46, 22)), ...dualKnob("altitudeOuter", "altitudeInner", edges(STACK).left + 154, edges(STACK).top + 303),
  ...LEVERS,
];
export const place = <K extends Place["kind"]>(kind: K, id: string): Extract<Place, { kind: K }> => {
  const found = FIXED_PLACES.find((p) => p.kind === kind && p.id === id);
  if (!found) throw new Error(`the panel has no ${kind} "${id}"`);
  return found as Extract<Place, { kind: K }>;
};

export interface PanelLayout {
  readonly gauges: readonly (Round & { readonly id: InstrumentId })[];
  /** Slots without an instrument, closed with a plate. */
  readonly covers: readonly Round[];
  /** All controls: the fixed ones, and those of the instruments that are fitted. */
  readonly places: readonly Place[];
}
const layouts = new WeakMap<Panel, PanelLayout>();
/** Where everything is with these instruments. The same panel gives the same object, so that a change is easy to notice. */
export function layoutOf(panel: Panel): PanelLayout {
  const known = layouts.get(panel);
  if (known) return known;
  const slots = Object.keys(SLOTS) as SlotId[];
  const gauges = slots.flatMap((slot) => { const id = panel[slot]; return id ? [{ id, ...SLOTS[slot] }] : []; });
  const layout: PanelLayout = {
    gauges, covers: slots.filter((slot) => !panel[slot]).map((slot) => SLOTS[slot]),
    places: [...gauges.flatMap((g) => (OWN_CONTROLS[g.id] ?? []).map((make) => make(g))), ...FIXED_PLACES],
  };
  layouts.set(panel, layout);
  return layout;
}

/** Positions of the levers, from 0 to 1. */
export type LeverPositions = Readonly<Record<LeverId, number>>;
export const REST: LeverPositions = { throttle: 0, mixture: 0, flaps: 1, trim: 0.5 };
/** The front of a lever now: a push-pull knob comes toward the pilot, and the flap handle moves in its gate. */
export function leverPlace(p: Extract<Place, { kind: "lever" }>, positions: LeverPositions): Extract<Place, { kind: "lever" }> {
  if (p.id !== "throttle" && p.id !== "mixture") return p;
  const { in: pushed, out } = PUSH_PULL[p.id];
  return { ...p, height: out + (pushed - out) * positions[p.id] };
}
/** The front of the pedestal leans toward the pilot: its height above the face of the panel. */
export const pedestalHeight = (y: number): number => Math.max(-1, (y - 490) * 0.0987);
/** Middle of the trim wheel, how far its axle is behind the face of the panel, and its size. */
export const TRIM_WHEEL = { x: 187, y: 581, behind: 31, radius: 86, wide: 11 } as const;
/** Middle of the flap handle for a position from 0, full down, to 1, up. */
export const flapHandleY = (position: number): number => place("lever", "flaps").y + (0.5 - position) * FLAP_TRAVEL;

/** The reverse of {@link flapHandleY}. */
export const flapPosition = (y: number): number => Math.min(1, Math.max(0, 0.5 - (y - place("lever", "flaps").y) / FLAP_TRAVEL));

// --- Parts without a function ------------------------------------------------------------------------------------------

/** What the model has, and this simulator does not simulate yet. They look right, do nothing, and say so when they are pointed at. */
export interface Inert extends Rect { readonly shape: "breaker" | "toggle" | "rocker" | "key" | "dimmer" | "pull" | "selector" | /** Drawn with the pedestal. */ "other"; readonly label: string; /** Printed at the part. */ readonly print?: string; readonly on?: boolean; readonly red?: boolean; readonly height: number }
const row = (shape: Inert["shape"], y: number, size: number, height: number, items: readonly (readonly [x: number, print: string, label: string, on?: boolean])[]): readonly Inert[] =>
  items.map(([x, print, label, on]) => ({ shape, x, y, w: size, h: size * (shape === "toggle" ? 1.6 : 1), height, print, label, on: on ?? false }));
const BREAKER = "circuit breaker";
export const INERT: readonly Inert[] = [
  ...row("breaker", 291, 17, 10, [[-249, "FAN", `Avionics fan ${BREAKER}`], [-226, "AP", `Autopilot ${BREAKER}`], [-203, "DME", `DME ${BREAKER}`], [-180, "NAV 1", `NAV 1 ${BREAKER}`],
    [-157, "NAV 2", `NAV 2 ${BREAKER}`], [-134, "COM", `COM ${BREAKER}`], [-111, "AUDIO", `Audio ${BREAKER}`], [-88, "SPARE", `Spare ${BREAKER}`]]),
  ...row("breaker", 375, 17, 10, [[-142, "FLAP", `Flap ${BREAKER}`], [-119, "INST", `Instrument ${BREAKER}`], [-95, "BUS 1", `Avionics bus 1 ${BREAKER}`], [-72, "BUS 2", `Avionics bus 2 ${BREAKER}`],
    [-48, "TURN", `Turn coordinator ${BREAKER}`], [-24, "LTS", `Instrument light ${BREAKER}`], [61, "ALT", `Alternator field ${BREAKER}`], [85, "WARN", `Warning light ${BREAKER}`]]),
  ...row("toggle", 412, 16, 22, [[-142, "PUMP", "Fuel pump switch"], [-119, "BCN", "Beacon switch", true], [-95, "LAND", "Landing light switch", true], [-72, "TAXI", "Taxi light switch"],
    [-48, "NAV", "Navigation light switch", true], [-24, "STRB", "Strobe light switch", true], [0, "PITOT", "Pitot heat switch"]]),
  { shape: "key", x: -233, y: 399, w: 34, h: 34, height: 30, label: "Ignition key", print: "IGNITION" },
  { shape: "rocker", x: -177, y: 391, w: 28, h: 44, height: 11, label: "Master switch", print: "MASTER", red: true },
  { shape: "rocker", x: 30, y: 391, w: 28, h: 44, height: 11, label: "Avionics switch", print: "AVIONICS" },
  { shape: "dimmer", x: 173, y: 388, w: 28, h: 28, height: 20, label: "Radio and panel light knob", print: "RADIO LT" },
  { shape: "dimmer", x: 173, y: 441, w: 28, h: 28, height: 20, label: "Glareshield light knob", print: "PANEL LT" },
  { shape: "pull", x: 278, y: 441, w: 20, h: 20, height: 26, label: "Alternate static air", print: "ALT STATIC", red: true },
  { shape: "pull", x: 527, y: 389, w: 26, h: 26, height: 30, label: "Cabin heat", print: "CABIN HT" }, { shape: "pull", x: 527, y: 433, w: 26, h: 26, height: 30, label: "Cabin air", print: "CABIN AIR" },
  { shape: "selector", x: MIDDLE_X, y: 777, w: 110, h: 60, height: 96, label: "Fuel selector" },
  { shape: "other", x: 304, y: 736, w: 24, h: 20, height: 48, label: "Fuel shutoff" }, { shape: "other", x: 290, y: 567, w: 40, h: 128, height: 46, label: "Microphone" },
];

// --- On the grips of the yokes -----------------------------------------------------------------------------------------

/** Millimeters from the axis of the yoke, x right and y UP, on the left grip. They turn and move with the yoke. */
export const YOKE_SWITCHES = { disconnect: { x: -113, y: 30, radius: 7 }, trim: { x: -103, y: 52, w: 15, h: 24 } } as const;
/** The switches stand out from the grip, which ends here: millimeters along the axis. */
const YOKE_GRIP_Z = 152;
export type YokePart = "yoke" | "disconnect" | "trimNoseDown" | "trimNoseUp";
/** What a point on the surface of a yoke belongs to. Pushed up, the trim switch gives nose down, as in the airplane. */
export function yokePartAt(x: number, y: number, z: number): YokePart {
  const { disconnect, trim } = YOKE_SWITCHES;
  if (z < YOKE_GRIP_Z) return "yoke";
  if (Math.hypot(x - disconnect.x, y - disconnect.y) <= disconnect.radius + 1) return "disconnect";
  if (Math.abs(x - trim.x) <= trim.w / 2 + 1 && Math.abs(y - trim.y) <= trim.h / 2 + 1) return y >= trim.y ? "trimNoseDown" : "trimNoseUp";
  return "yoke";
}

// --- Pointing ----------------------------------------------------------------------------------------------------------

/** A straight line of sight, in panel millimeters. The third number is the height above the face of the panel. */
export interface Sight { readonly from: readonly [number, number, number]; readonly to: readonly [number, number, number] }
/** Where a line of sight passes the given height above the panel, or null if it does not come toward the panel. */
export function sightAt({ from, to }: Sight, height: number): { readonly x: number; readonly y: number } | null {
  const fall = from[2] - to[2];
  if (fall <= 0 || from[2] <= height) return null;
  const t = (from[2] - height) / fall;
  return { x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t };
}
const covers = (r: Rect, hit: { readonly x: number; readonly y: number }): boolean => Math.abs(hit.x - r.x) <= r.w / 2 && Math.abs(hit.y - r.y) <= r.h / 2;
/** The control that the pilot points at. Each is hit at the height of its own top, and the highest one wins. */
export function controlAt(sight: Sight, places: readonly Place[], positions: LeverPositions = REST): Place | null {
  let best: Place | null = null;
  for (const each of places) {
    const p = each.kind === "lever" ? leverPlace(each, positions) : each, hit = sightAt(sight, p.height);
    if (!hit || (best && best.height >= p.height)) continue;
    if (p.kind === "knob" || (p.kind === "lever" && p.id in PUSH_PULL) ? Math.hypot(hit.x - p.x, hit.y - p.y) <= (p.kind === "knob" ? p.radius : p.w / 2) : covers(p as Rect, hit)) best = p;
  }
  return best;
}
export function inertAt(sight: Sight): Inert | null {
  return INERT.find((p) => { const hit = sightAt(sight, p.height); return hit !== null && covers(p, hit); }) ?? null;
}

// --- Parts of the panel to look at -------------------------------------------------------------------------------------

/** Where something is printed below the gray panel: on the black one, and on the pedestal. */
export const LOWER_PRINT: Rect = box(-288, 329, 848, 126), PEDESTAL_PRINT: Rect = box(150, 470, 188, 226);
/** A placard right of the radios. */
export const PLACARD: Rect = box(438, 52, 140, 48);

const instruments = Object.values(SLOTS).map(({ x, y, bezel }): Rect => ({ x, y, w: 2 * bezel, h: 2 * bezel }));
export const AREAS = {
  /** Seen from the front, the knobs of the radios reach a little over the edge of the stack. */
  panel: around([...instruments, STACK, box(edges(STACK).right, 100, 13, 100)], 3), instruments: around(instruments, 2), radios: around([STACK], 3),
  /** With the scale beside the flap handle, and the pedestal down to the end of the trim wheel. */
  levers: around([...LEVERS.map((p) => p as Rect), box(150, 331, 320, 60)], 4),
} as const satisfies Record<string, Rect>;
export type AreaName = keyof typeof AREAS;
