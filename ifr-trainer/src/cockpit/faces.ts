/** What is printed and lit on the panel, drawn in panel millimeters on a canvas. */
import { ORANGE, WHITE, type Context } from "../gauges/gauge.ts";
import type { NavName } from "../nav/radios.ts";
import { FLAP_DETENTS_DEG } from "../sim/aircraft.ts";
import type { AutopilotLights } from "./annunciator.ts";
import type { ButtonId, HoldId, RadioName } from "./controls.ts";
import {
  ACTIVE_READOUTS, AUTOPILOT_UNIT, COVERS, DME_READOUT, DME_UNIT, edges, FLAP_TRAVEL, flapHandleY, GAUGES, INERT, LOWER_PANEL_Y, MARKER_LAMPS, MODE_DISPLAY, OUTER_KNOB_RADIUS, place, PLACARD,
  PLACES, RADIO_UNITS, STACK, type Rect,
} from "./layout.ts";

const FONT = "\"B612\", \"DejaVu Sans\", Verdana, sans-serif";
const UNIT = "#1d2023", KEY = "#3b4146", KEY_EDGE = "#14171a", GLASS = "#0a0b0c", DIM = "#b9bfc3", RED_KEY = "#b3261c", RED_LIGHT = "#dc3a2f", AMBER = "#ffab1f";
/** Height of letters, in millimeters. Numbers on these faces are never smaller than `small`. */
export const TYPE = { digits: 11.6, modes: 9, armed: 7, key: 5.4, label: 5, small: 4.4 } as const;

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

const INK = "#1c1f22";
/** A soft shadow around something round, a little lower than the thing itself: the light comes from above. */
function shadow(ctx: Context, x: number, y: number, inner: number, outer: number, dark: number): void {
  const g = ctx.createRadialGradient(x, y + 2, inner * 0.85, x, y + 2, outer);
  g.addColorStop(0, `rgb(0 0 0 / ${dark})`);
  g.addColorStop(1, "rgb(0 0 0 / 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y + 2, outer, 0, Math.PI * 2);
  ctx.fill();
}

/** Lettering and soft shadows on the gray panel. The ground is transparent: the panel itself shows through. */
export function drawPrint(ctx: Context): void {
  for (const { x, y, bezel } of [...Object.values(GAUGES), ...COVERS]) shadow(ctx, x, y, bezel, bezel + 6, 0.5);
  for (const p of PLACES) if (p.kind === "knob" && p.x < edges(STACK).left) shadow(ctx, p.x, p.y, p.radius, p.radius + 4, 0.55);
  const { left, right } = { left: place("button", "timerStart"), right: place("button", "timerReset") };
  words(ctx, "START", left.x, left.y + 11, TYPE.small, INK, { weight: 700 });
  words(ctx, "RESET", right.x, right.y + 11, TYPE.small, INK, { weight: 700 });
  printInert(ctx, false, INK);
}
/** Names of the parts without a function. */
function printInert(ctx: Context, lower: boolean, color: string): void {
  for (const p of INERT) {
    if (!p.print || p.y > LOWER_PANEL_Y !== lower || p.shape === "selector") continue;
    const above = p.shape === "rocker" || p.shape === "key" || p.shape === "dimmer" || p.shape === "pull";
    words(ctx, p.print, p.x, above ? p.y - p.h / 2 - 4.5 : p.y + p.h / 2 + 4, p.shape === "breaker" || p.shape === "toggle" ? 4 : TYPE.small, color, { weight: 700 });
  }
}

/** Lettering on the black panel below: levers, switches and breakers. */
export function drawLowerPrint(ctx: Context): void {
  for (const p of INERT) if (p.y > LOWER_PANEL_Y && p.shape !== "other") shadow(ctx, p.x, p.y, p.w * 0.4, p.w * 0.62, 0.6);
  printInert(ctx, true, WHITE);
  for (const [id, title, how] of [["throttle", "THROTTLE", "PUSH OPEN"], ["mixture", "MIXTURE", "PULL LEAN"]] as const) {
    const { x, y } = place("lever", id);
    shadow(ctx, x, y, 14, 22, 0.7);
    words(ctx, title, x, y - 34, TYPE.label, WHITE, { weight: 700 });
    words(ctx, how, x, y - 28, 4);
  }
  const { x } = place("lever", "flaps"), last = FLAP_DETENTS_DEG.length - 1;
  words(ctx, "FLAPS", x - 6, 335, TYPE.label, WHITE, { weight: 700 });
  plate(ctx, { x, y: flapHandleY(0.5), w: FLAP_GATE_W, h: FLAP_TRAVEL + 16 }, "#050606", 3, "#3a3e41");
  FLAP_DETENTS_DEG.forEach((deg, i) => {
    const y = flapHandleY(1 - i / last);
    ctx.fillStyle = WHITE;
    ctx.fillRect(x - FLAP_GATE_W / 2 - 13, y - 0.5, 7, 1);
    words(ctx, String(deg), x - FLAP_GATE_W / 2 - 15, y + 0.3, TYPE.small + 0.6, WHITE, { align: "right", weight: 700 });
  });
  // An airplane with a dead instrument carries a placard about it. Here it says what is not simulated.
  const note: Rect = { x: -86, y: 443, w: 292, h: 9 };
  plate(ctx, note, "#e9e7dc", 1);
  words(ctx, "SWITCHES, BREAKERS, HEAT AND FUEL SELECTOR: INOP. NOT SIMULATED.", note.x, note.y + 0.3, 5.2, "#16181a", { weight: 700 });
}
export const FLAP_GATE_W = 13;
/** Movement of the trim index on the pedestal, from full nose down to full nose up. */
export const TRIM_SCALE = { x: 208, top: 520, bottom: 642 } as const;
export function drawPedestalPrint(ctx: Context): void {
  const { x, top, bottom } = TRIM_SCALE;
  words(ctx, "TRIM", x, 491, TYPE.label, WHITE, { weight: 700 });
  words(ctx, "NOSE", x, 502.5, TYPE.small); words(ctx, "DOWN", x, 508, TYPE.small);
  words(ctx, "NOSE", x, 655, TYPE.small); words(ctx, "UP", x, 660.5, TYPE.small);
  plate(ctx, { x, y: (top + bottom) / 2, w: 3, h: bottom - top + 6 }, "#050606", 1.5, "#3a3e41");
  for (let i = 0; i <= 4; i++) {
    const y = top + (bottom - top) * i / 4;
    ctx.fillStyle = WHITE;
    ctx.fillRect(x + 5, y - 0.45, i % 2 ? 4 : 7, 0.9);
  }
  words(ctx, "0", x + 16, (top + bottom) / 2 + 0.3, TYPE.small + 0.6, WHITE, { weight: 700 });
}
/** The name of the aircraft, and the notice of the start screen. */
export function drawPlacard(ctx: Context): void {
  const { x, y } = PLACARD;
  plate(ctx, PLACARD, "#17191b", 2, "#aeb4b8");
  words(ctx, "KESTREL 170", x, y - 15, 9.5, WHITE, { weight: 700 });
  words(ctx, "FICTIONAL AIRCRAFT FOR TRAINING", x, y - 2, 5.6);
  words(ctx, "NOT FOR REAL NAVIGATION", x, y + 10, 7, "#ffc04a", { weight: 700 });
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

  words(ctx, "DME", edges(DME_UNIT).left + 6, edges(DME_UNIT).top + 8.5, TYPE.label, WHITE, { align: "left", weight: 700 });
  readout(DME_READOUT, r.dme, ORANGE, 11.5);
  const [one, two] = [place("button", "source.nav1"), place("button", "source.nav2")];
  caption("DME, AP SOURCE", (one.x + two.x) / 2, edges(DME_UNIT).top + 8.5);
  key("source.nav1", "NAV 1", { lit: r.source === "nav1" });
  key("source.nav2", "NAV 2", { lit: r.source === "nav2" });
  caption("MARKER", MARKER_LAMPS.MM.x, edges(DME_UNIT).top + 8.5);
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
    const { left, top } = edges(RADIO_UNITS[name]), standby = place("entry", `${name}.standby`), size = name === "com" ? 10.2 : TYPE.digits;
    words(ctx, title, left + 6, top + 8, TYPE.label, WHITE, { align: "left", weight: 700 });
    caption("ACTIVE", ACTIVE_READOUTS[name].x, top + 8);
    caption("STANDBY", standby.x, top + 8);
    readout(ACTIVE_READOUTS[name], r.radios[name].active, ORANGE, size);
    readout(standby, r.radios[name].standby, WHITE, size, true);
    key(`${name}.swap`, "\u21C4", { size: 9 });
    if (name !== "com") key(`${name}.ident`, "IDENT", { lit: r.listening.includes(name), size: 4.7 });
  }

  const a = r.autopilot, { left, top } = edges(MODE_DISPLAY), upper = top + 10, lower = top + 22.5;
  plate(ctx, MODE_DISPLAY, GLASS, 1.5);
  if (a.warning) plate(ctx, { x: left + 18.5, y: upper, w: 34, h: 12 }, RED_LIGHT, 1);
  words(ctx, a.system, left + 18.5, upper + 0.4, a.warning ? 7.5 : TYPE.modes, WHITE, { weight: 700 });
  words(ctx, a.trim, left + 18.5, lower, 6, DIM);
  if (a.lost && a.roll) plate(ctx, { x: left + 63, y: upper, w: 50, h: 12 }, AMBER, 1);
  words(ctx, a.roll, left + 40, upper + 0.4, TYPE.modes, a.lost ? "#16181a" : ORANGE, { align: "left", weight: 700 });
  words(ctx, a.rollArmed, left + 40, lower, TYPE.armed, WHITE, { align: "left" });
  words(ctx, a.pitch, left + 95, upper + 0.4, TYPE.modes, ORANGE, { align: "left", weight: 700 });
  words(ctx, a.pitchArmed, left + 95, lower, TYPE.armed, WHITE, { align: "left" });
  for (const p of PLACES) {
    if (p.kind !== "button" || !p.id.startsWith("autopilot.")) continue;
    const name = p.id.slice("autopilot.".length);
    key(p.id, name, { lit: a.lit.includes(name), ring: a.armed === name });
  }
  key("disconnect", "DISCONNECT", { red: true });
  key("steering", "CWS", {});
  const altitude = place("entry", "altitude");
  caption("ALT SEL", altitude.x, edges(altitude).top - 5);
  readout(altitude, r.altitude, WHITE, 11, true);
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
