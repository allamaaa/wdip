import type { Pointers } from "../instruments/bearingIndicator.ts";
import type { CompassCard } from "../instruments/slavedCompass.ts";
import type { NavReading } from "../nav/radios.ts";
import type { DegMag } from "../units/angles.ts";
import { arc, BLACK, MAGENTA, NUMERALS, ORANGE, polygon, RED, rotated, text, tick, WHITE, YELLOW, type Context, type Dial } from "./gauge.ts";

export interface NavIndicator { readonly reading: NavReading; readonly obs: DegMag }

/** Five dots to each side, 10 units apart. */
const FULL_SCALE = 50;
const DOTS = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5];

function dot(ctx: Context, x: number, y: number): void {
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(x, y, 1.9, 0, Math.PI * 2);
  ctx.fill();
}

/** A red and white striped flag with a name, as in a real indicator. */
function flag(ctx: Context, x: number, y: number, name: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 13, y - 7, 26, 14);
  ctx.clip();
  polygon(ctx, [[x - 13, y - 7], [x + 13, y - 7], [x + 13, y + 7], [x - 13, y + 7]], RED);
  for (const side of [-1, 1]) polygon(ctx, [[x + side * 9 - 2, y + 7], [x + side * 9 + 1, y + 7], [x + side * 9 + 5, y - 7], [x + side * 9 + 2, y - 7]], WHITE);
  text(ctx, name, x, y + 0.8, 9.5, WHITE, 700);
  ctx.restore();
}

/** Course indicator with a card that turns under the index. NAV 1 also has a glideslope needle. */
export const navDial = (name: string, hasGlideslope: boolean): Dial<NavIndicator> => ({
  shows: ({ reading: r, obs }) => [r.lateral * 250, r.vertical * 250, r.toFrom, String(r.navFlag), String(r.glideslopeFlag), obs * 10],
  face(ctx) {
    for (const i of DOTS) {
      dot(ctx, i * 10, 0);
      if (hasGlideslope) dot(ctx, 0, i * 10);
    }
    arc(ctx, 0, 360, 5, 1.4, WHITE);
    polygon(ctx, [[0, -84], [-5, -96], [5, -96]], ORANGE);
    polygon(ctx, [[0, 87], [-4, 96], [4, 96]], ORANGE);
    text(ctx, name, 0, 47, 8);
  },
  hands(ctx, { reading: r, obs }) {
    rotated(ctx, -obs, () => {
      for (let deg = 0; deg < 360; deg += 5) tick(ctx, deg, 86, deg % 10 ? 81 : 77, deg % 10 ? 1.3 : 2);
      for (let deg = 0; deg < 360; deg += 30) rotated(ctx, deg, () => text(ctx, deg ? String(deg / 10) : "N", 0, -65, NUMERALS));
    });
    if (r.toFrom) {
      const up = r.toFrom === "to" ? -1 : 1;
      polygon(ctx, [[33, -24 + up * 7], [25, -24 - up * 5], [41, -24 - up * 5]], WHITE);
      text(ctx, r.toFrom.toUpperCase(), 33, -24 - up * 12, 8.5, WHITE, 700);
    }
    if (r.navFlag) flag(ctx, -32, -24, "NAV");
    if (hasGlideslope && r.glideslopeFlag) flag(ctx, -32, 24, "GS");
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    const x = r.lateral * FULL_SCALE, y = -r.vertical * FULL_SCALE;
    ctx.moveTo(x, -54); ctx.lineTo(x, 54);
    if (hasGlideslope) { ctx.moveTo(-54, y); ctx.lineTo(54, y); }
    ctx.stroke();
  },
});

// --- Dials on a slaved compass card -----------------------------------------------------------------------------------------

/** A larger card than in the other dials, so that there is room for pointers inside its numbers, up to `FREE`. */
const CARD = { edge: 95, numbers: 74.5 }, FREE = 63;
function compassCard(ctx: Context, heading: DegMag, draw: () => void = () => {}): void {
  rotated(ctx, -heading, () => {
    for (let deg = 0; deg < 360; deg += 5) tick(ctx, deg, CARD.edge, deg % 10 ? 90 : 86, deg % 10 ? 1.4 : 2.2);
    for (let deg = 0; deg < 360; deg += 30) rotated(ctx, deg, () => text(ctx, { 0: "N", 90: "E", 180: "S", 270: "W" }[deg] ?? String(deg / 10), 0, -CARD.numbers, NUMERALS));
    draw();
  });
}
const lubberLine = (ctx: Context): void => polygon(ctx, [[0, -85], [-5, -97], [5, -97]], ORANGE);
function symbolicAircraft(ctx: Context): void {
  ctx.strokeStyle = ORANGE;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(0, 17);
  ctx.moveTo(-15, 0); ctx.lineTo(15, 0);
  ctx.moveTo(-6, 14); ctx.lineTo(6, 14);
  ctx.stroke();
}

export interface HsiValue { readonly reading: NavReading; readonly course: DegMag; readonly card: CompassCard; readonly headingBug: number }
/** Five dots to each side for the course, and two up and down for the glideslope: Bendix/King KI 525A. */
const HSI = { dot: 8, glideslopeDot: 13, glideslopeX: -49 } as const;
/**
 * Horizontal situation indicator, after FAA-H-8083-15B, figure 9-13. Course arrow, dots and deviation bar turn with the card, so that the picture is the
 * course as seen from above, with the aircraft in the middle.
 */
export const hsiDial: Dial<HsiValue> = {
  shows: ({ reading: r, course, card, headingBug }) => [card.heading * 10, course * 10, headingBug * 10, r.lateral * 250, r.vertical * 250, r.toFrom, String(r.navFlag), String(r.glideslopeFlag), String(card.flag)],
  face(ctx) {
    for (const deg of [45, 90, 135, 180, 225, 270, 315]) tick(ctx, deg, 99, 95, 2.4, ORANGE);
  },
  hands(ctx, { reading: r, course, card, headingBug }) {
    compassCard(ctx, card.heading, () => {
      // The bug sits on the edge of the card and turns with it.
      rotated(ctx, headingBug, () => polygon(ctx, [[-9, -96], [9, -96], [9, -85], [4.5, -85], [0, -90], [-4.5, -85], [-9, -85]], MAGENTA));
      rotated(ctx, course, () => {
        for (const i of DOTS) dot(ctx, i * HSI.dot, 0);
        // The arrow is cut in the middle, and the piece that is missing moves: the deviation bar.
        polygon(ctx, [[-2, -27], [-2, -47], [-8, -47], [0, -FREE], [8, -47], [2, -47], [2, -27]], YELLOW);
        polygon(ctx, [[-2, 27], [2, 27], [2, FREE - 2], [-2, FREE - 2]], YELLOW);
        const x = r.lateral * 5 * HSI.dot, y = r.toFrom === "to" ? -1 : 1;
        polygon(ctx, [[x - 2, -25], [x + 2, -25], [x + 2, 25], [x - 2, 25]], YELLOW);
        if (r.toFrom) polygon(ctx, [[14, y * 45], [7, y * 33], [21, y * 33]], WHITE);
      });
    });
    lubberLine(ctx);
    symbolicAircraft(ctx);
    const { glideslopeX: x, glideslopeDot } = HSI;
    for (const i of [-2, -1, 1, 2]) dot(ctx, x, i * glideslopeDot);
    ctx.fillStyle = WHITE;
    ctx.fillRect(x - 5, -0.8, 10, 1.6);
    if (r.glideslopeFlag) flag(ctx, x, 0, "GS");
    else {
      // It points at the scale from the outside, with a dark edge where it crosses something else.
      const y = -r.vertical * 2 * glideslopeDot, shape = [[x + 3, y], [x - 10, y - 7], [x - 10, y + 7]] as const;
      polygon(ctx, shape, YELLOW);
      ctx.strokeStyle = BLACK;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    if (r.navFlag) flag(ctx, 27, -15, "NAV");
    if (card.flag) flag(ctx, 42, -72, "HDG");
  },
};

export interface BearingValue { readonly card: CompassCard; readonly pointers: Pointers }
/** Brighter than the green of the scales, because this is a thin line. */
const GREEN_POINTER = "#4fd873";
/** Radio magnetic indicator, after FAA-H-8083-15B, figure 5-26: a thin pointer for NAV 1, a wide and hollow one for NAV 2. */
export const bearingDial: Dial<BearingValue> = {
  shows: ({ card, pointers }) => [card.heading * 10, pointers.nav1 * 10, pointers.nav2 * 10, String(card.flag)],
  face(ctx) {
    for (const deg of [45, 90, 135, 180, 225, 270, 315]) tick(ctx, deg, 99, 95, 2.4, ORANGE);
  },
  hands(ctx, { card, pointers }) {
    compassCard(ctx, card.heading);
    lubberLine(ctx);
    text(ctx, "NAV 1", -30, 34, 9, GREEN_POINTER, 700);
    text(ctx, "NAV 2", 30, 34, 9, YELLOW, 700);
    symbolicAircraft(ctx);
    rotated(ctx, pointers.nav2, () => {
      ctx.strokeStyle = YELLOW;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (const [i, [x, y]] of ([[-5, FREE - 1], [-5, -42], [-11, -42], [0, -FREE + 2], [11, -42], [5, -42], [5, FREE - 1]] as const).entries()) if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      ctx.moveTo(-5, FREE - 9); ctx.lineTo(5, FREE - 9);
      ctx.stroke();
    });
    rotated(ctx, pointers.nav1, () => polygon(ctx, [[-1.5, FREE], [-1.5, -47], [-7, -47], [0, -FREE], [7, -47], [1.5, -47], [1.5, FREE]], GREEN_POINTER));
    if (card.flag) flag(ctx, 42, -72, "HDG");
  },
};
