import type { NavReading } from "../nav/radios.ts";
import type { DegMag } from "../units/angles.ts";
import { arc, NUMERALS, ORANGE, polygon, RED, rotated, text, tick, WHITE, type Context, type Dial } from "./gauge.ts";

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
