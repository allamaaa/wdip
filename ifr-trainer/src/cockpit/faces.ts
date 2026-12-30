/** What is printed and lit on the panel, drawn in panel millimeters on a canvas. */
import { MAGENTA, ORANGE, WHITE, type Context } from "../gauges/gauge.ts";
import type { NavName } from "../nav/radios.ts";
import type { AutopilotLights } from "./annunciator.ts";
import type { ButtonId, HoldId, RadioName } from "./controls.ts";
import {
  ACTIVE_READOUTS, AUTOPILOT_UNIT, BEZEL_RADIUS, DME_READOUT, DME_UNIT, edges, GAUGES, leverY, MARKER_LAMPS, MODE_DISPLAY, OUTER_KNOB_RADIUS, place, PLACES,
  RADIO_UNITS, STACK, type Rect,
} from "./layout.ts";

const FONT = "\"B612\", \"DejaVu Sans\", Verdana, sans-serif";
const UNIT = "#1d2023", KEY = "#3b4146", KEY_EDGE = "#14171a", GLASS = "#0a0b0c", DIM = "#b9bfc3", RED_KEY = "#b3261c", RED_LIGHT = "#dc3a2f", AMBER = "#ffab1f";
/** Height of letters, in millimeters. Numbers on these faces are never smaller than `small`. */
export const TYPE = { digits: 12.5, modes: 9, armed: 7, key: 5.4, label: 5, small: 4.4 } as const;

function words(ctx: Context, s: string, x: number, y: number, size: number, color: string = WHITE, { align = "center", weight = 400 }: { align?: CanvasTextAlign; weight?: number } = {}): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(s, x, y);
}
function plate(ctx: Context, r: Rect, color: string, radius = 1.5, edge?: string): void {
  const { left, top } = edges(r);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(left, top, r.w, r.h, radius);
  ctx.fill();
  if (!edge) return;
  ctx.strokeStyle = edge;
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

// --- Panel ---------------------------------------------------------------------------------------------------------------

/** Lengths of the scales beside the levers. */
export const LEVER_SCALES = {
  throttle: { title: "THROTTLE", top: "FULL", bottom: "IDLE", marks: [0, 0.25, 0.5, 0.75, 1].map((p) => [p, String(p * 100)] as const) },
  mixture: { title: "MIXTURE", top: "RICH", bottom: "LEAN", marks: [0, 0.25, 0.5, 0.75, 1].map((p) => [p, ""] as const) },
  trim: { title: "TRIM", top: "NOSE DN", bottom: "NOSE UP", marks: [0, 0.25, 0.5, 0.75, 1].map((p) => [p, p === 0.5 ? "0" : ""] as const) },
  flaps: { title: "FLAPS", top: "UP", bottom: "FULL", marks: [[1, "0"], [2 / 3, "10"], [1 / 3, "20"], [0, "30"]] as const },
} as const;
/** Center of a slot, and where its marks end, to the right of the left edge of its field. */
export const SLOT_X = 5, SLOT_W = 5;

/** Lettering, slots and soft shadows, on a transparent ground: the panel itself shows through. */
export function drawPrint(ctx: Context): void {
  const shadow = (x: number, y: number, inner: number, outer: number): void => {
    const g = ctx.createRadialGradient(x, y + 3, inner * 0.8, x, y + 3, outer);
    g.addColorStop(0, "rgb(0 0 0 / 0.55)");
    g.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y + 3, outer, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const { x, y } of Object.values(GAUGES)) shadow(x, y, BEZEL_RADIUS, BEZEL_RADIUS + 7);
  for (const p of PLACES) if (p.kind === "knob" && p.x < edges(STACK).left) shadow(p.x, p.y, p.radius, p.radius + 4);
  const print = (s: string, x: number, y: number): void => words(ctx, s, x, y, TYPE.small);
  const { left, right } = { left: place("button", "timerStart"), right: place("button", "timerReset") };
  print("START", left.x, left.y + 11);
  print("RESET", right.x, right.y + 11);
  for (const id of ["throttle", "mixture", "trim", "flaps"] as const) {
    const slot = place("lever", id), scale = LEVER_SCALES[id], { left: from, top, bottom } = edges(slot), x = slot.x + SLOT_X;
    words(ctx, scale.title, slot.x, 14, TYPE.label, WHITE, { weight: 700 });
    print(scale.top, slot.x, top - 7);
    print(scale.bottom, slot.x, bottom + 8);
    plate(ctx, { x, y: slot.y, w: SLOT_W, h: slot.h }, "#0b0c0d", 2.5);
    for (const [position, name] of scale.marks) {
      const y = leverY(slot, position);
      ctx.fillStyle = WHITE;
      ctx.fillRect(x - 8.5, y - 0.4, 5, 0.8);
      if (name) words(ctx, name, from + 5.5, y, TYPE.small);
    }
  }
}

// --- Radio stack ---------------------------------------------------------------------------------------------------------

/** All that can change on the faces of the stack. Two equal readings give equal pictures. */
export interface StackReading {
  readonly radios: Readonly<Record<RadioName, { readonly active: string; readonly standby: string }>>;
  readonly dme: string;
  readonly source: NavName;
  readonly marker: keyof typeof MARKER_LAMPS | null;
  readonly listening: readonly NavName[];
  readonly autopilot: Omit<AutopilotLights, "lit"> & { readonly lit: readonly string[] };
  readonly heading: string;
  readonly altitude: string;
  /** The button under the pilot's finger. */
  readonly pressed: ButtonId | HoldId | null;
}

export function drawStack(ctx: Context, r: StackReading): void {
  plate(ctx, STACK, "#0d0f10", 2);
  for (const unit of [DME_UNIT, ...Object.values(RADIO_UNITS), AUTOPILOT_UNIT]) plate(ctx, unit, UNIT, 2, "#34393d");
  const key = (id: ButtonId | HoldId, name: string, { lit = false, ring = false, red = false, size = TYPE.key as number } = {}): void => {
    const p = id === "steering" ? place("hold", id) : place("button", id), on = lit || r.pressed === id;
    plate(ctx, p, on ? ORANGE : red ? RED_KEY : KEY, 1.5, on ? ORANGE : red ? RED_LIGHT : KEY_EDGE);
    if (ring && !on) plate(ctx, { ...p, w: p.w - 1.6, h: p.h - 1.6 }, KEY, 1, ORANGE);
    words(ctx, name, p.x, p.y + 0.3, size, on ? "#16181a" : WHITE, { weight: 700 });
  };
  const readout = (box: Rect, s: string, color: string, size: number, frame = false): void => {
    plate(ctx, box, GLASS, 1.5, frame ? "#7d848a" : undefined);
    words(ctx, s, box.x, box.y + 0.6, size, color, { weight: color === ORANGE ? 700 : 400 });
  };
  const caption = (s: string, x: number, y: number): void => words(ctx, s, x, y, TYPE.small, DIM);

  words(ctx, "DME", edges(DME_UNIT).left + 6, 7.5, TYPE.label, WHITE, { align: "left", weight: 700 });
  readout(DME_READOUT, r.dme, ORANGE, 11.5);
  const [one, two] = [place("button", "source.nav1"), place("button", "source.nav2")];
  caption("DME AND AP SOURCE", (one.x + two.x) / 2, 7.5);
  key("source.nav1", "NAV 1", { lit: r.source === "nav1" });
  key("source.nav2", "NAV 2", { lit: r.source === "nav2" });
  caption("MARKER", MARKER_LAMPS.MM.x, 7.5);
  const lamp = { OM: ["O", "#2f7dff", WHITE], MM: ["M", AMBER, "#16181a"], IM: ["I", "#ffffff", "#16181a"] } as const;
  for (const type of ["OM", "MM", "IM"] as const) {
    const on = r.marker === type, [name, color, letter] = lamp[type], { x, y, w } = MARKER_LAMPS[type];
    ctx.fillStyle = on ? color : "#2a2f33";
    ctx.beginPath();
    ctx.arc(x, y, w / 2 - 0.5, 0, Math.PI * 2);
    ctx.fill();
    words(ctx, name, x, y + 0.4, 6.5, on ? letter : DIM, { weight: 700 });
  }

  for (const [name, title] of [["nav1", "NAV 1"], ["nav2", "NAV 2"], ["com", "COM"]] as const) {
    const { left, top } = edges(RADIO_UNITS[name]), standby = place("entry", `${name}.standby`), size = name === "com" ? 11 : TYPE.digits;
    words(ctx, title, left + 6, top + 8, TYPE.label, WHITE, { align: "left", weight: 700 });
    caption("ACTIVE", ACTIVE_READOUTS[name].x, top + 8);
    caption("STANDBY", standby.x, top + 8);
    readout(ACTIVE_READOUTS[name], r.radios[name].active, ORANGE, size);
    readout(standby, r.radios[name].standby, WHITE, size, true);
    key(`${name}.swap`, "\u21C4", { size: 9 });
    if (name !== "com") key(`${name}.ident`, "IDENT", { lit: r.listening.includes(name) });
  }

  const a = r.autopilot, { left, top } = edges(MODE_DISPLAY), upper = top + 10, lower = top + 21.5;
  plate(ctx, MODE_DISPLAY, GLASS, 1.5);
  if (a.warning) plate(ctx, { x: left + 18, y: upper, w: 33, h: 12 }, RED_LIGHT, 1);
  words(ctx, a.system, left + 18, upper + 0.4, a.warning ? 7.5 : TYPE.modes, WHITE, { weight: 700 });
  words(ctx, a.trim, left + 18, lower, 6, DIM);
  if (a.lost && a.roll) plate(ctx, { x: left + 62, y: upper, w: 48, h: 12 }, AMBER, 1);
  words(ctx, a.roll, left + 40, upper + 0.4, TYPE.modes, a.lost ? "#16181a" : ORANGE, { align: "left", weight: 700 });
  words(ctx, a.rollArmed, left + 40, lower, TYPE.armed, WHITE, { align: "left" });
  words(ctx, a.pitch, left + 97, upper + 0.4, TYPE.modes, ORANGE, { align: "left", weight: 700 });
  words(ctx, a.pitchArmed, left + 97, lower, TYPE.armed, WHITE, { align: "left" });
  for (const p of PLACES) {
    if (p.kind !== "button" || !p.id.startsWith("autopilot.")) continue;
    const name = p.id.slice("autopilot.".length);
    key(p.id, name, { lit: a.lit.includes(name), ring: a.armed === name });
  }
  key("disconnect", "DISCONNECT", { red: true });
  key("steering", "CWS", {});
  const heading = place("entry", "heading"), altitude = place("entry", "altitude");
  caption("HDG BUG", heading.x, edges(heading).top - 5);
  caption("ALT SEL", altitude.x, edges(altitude).top - 5);
  readout(heading, r.heading, MAGENTA, 9.5, true);
  readout(altitude, r.altitude, WHITE, 9.5, true);
  // Soft shadows under the knobs.
  for (const p of PLACES) {
    if (p.kind !== "knob" || p.radius !== OUTER_KNOB_RADIUS) continue;
    const g = ctx.createRadialGradient(p.x, p.y + 2, OUTER_KNOB_RADIUS * 0.8, p.x, p.y + 2, OUTER_KNOB_RADIUS + 4);
    g.addColorStop(0, "rgb(0 0 0 / 0.7)");
    g.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = g;
    ctx.fillRect(p.x - 21, p.y - 19, 42, 42);
  }
}
