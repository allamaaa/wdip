import { BALL_LIMIT_DEG, STANDARD_RATE_DEG_SEC, type SixPackReading } from "../instruments/sixPack.ts";
import type { Annunciations } from "../autopilot/autopilot.ts";
import { timerText } from "../instruments/timer.ts";
import { AIRSPEED_LIMITS_KT, MAX_RPM } from "../sim/aircraft.ts";
import { arc, BLACK, disc, GREEN, MAGENTA, needle, NUMERALS, ORANGE, point, polygon, RED, rotated, scale, SMALL_NUMERALS, text, tick, WHITE, YELLOW, type Dial } from "./gauge.ts";

const clamp = (v: number, limit: number): number => Math.min(limit, Math.max(-limit, v));

const airspeedAngle = scale([[0, 0], [40, 30], [200, 342]]);
export const airspeedDial: Dial<SixPackReading> = {
  shows: (r) => [r.airspeedKt * 20],
  face(ctx) {
    const v = AIRSPEED_LIMITS_KT;
    arc(ctx, airspeedAngle(v.stallFlaps30), airspeedAngle(v.flapsExtended), 80, 4, WHITE);
    arc(ctx, airspeedAngle(v.stallClean), airspeedAngle(v.normalOperating), 88, 7, GREEN);
    arc(ctx, airspeedAngle(v.normalOperating), airspeedAngle(v.neverExceed), 88, 7, YELLOW);
    for (let kt = 40; kt <= 200; kt += 5) tick(ctx, airspeedAngle(kt), 92, kt % 10 ? 84 : 78, kt % 10 ? 1.4 : 2.4);
    tick(ctx, airspeedAngle(v.neverExceed), 93, 74, 4, RED);
    for (let kt = 40; kt <= 200; kt += 20) text(ctx, String(kt), ...point(airspeedAngle(kt), 61), NUMERALS);
    text(ctx, "AIRSPEED", 0, -26, 8.5);
    text(ctx, "KNOTS", 0, 30, 8.5);
  },
  hands(ctx, r) {
    needle(ctx, airspeedAngle(r.airspeedKt), 80, 6);
    disc(ctx, 9, "#2c2f32");
  },
};

const PITCH_UNITS_PER_DEG = 2.3;
/** The bars stay in view when the aircraft is far from the commanded attitude. */
const BAR_LIMITS = { pitchDeg: 14, rollDeg: 40 };
export const attitudeDial: Dial<Pick<SixPackReading, "pitchDeg" | "rollDeg"> & { readonly bars: Annunciations["bars"] }> = {
  shows: (r) => [r.pitchDeg * 30, r.rollDeg * 10, r.bars && r.bars.pitchDeg * 30, r.bars && r.bars.rollDeg * 10],
  face() { /* everything moves */ },
  hands(ctx, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 90, 0, Math.PI * 2);
    ctx.clip();
    rotated(ctx, -r.rollDeg, () => {
      const y = r.pitchDeg * PITCH_UNITS_PER_DEG;
      ctx.fillStyle = "#2f7fbf";
      ctx.fillRect(-150, -300, 300, 300 + y);
      ctx.fillStyle = "#6b4a2b";
      ctx.fillRect(-150, y, 300, 300);
      ctx.fillStyle = WHITE;
      ctx.fillRect(-150, y - 0.9, 300, 1.8);
      for (let deg = -60; deg <= 60; deg += 5) {
        if (deg === 0) continue;
        const half = deg % 10 ? 9 : 19, at = y - deg * PITCH_UNITS_PER_DEG;
        if (Math.abs(at) > 58) continue;
        ctx.fillRect(-half, at - 0.7, half * 2, 1.4);
        if (deg % 10 === 0) for (const side of [-1, 1]) text(ctx, String(Math.abs(deg)), side * 29, at, 11);
      }
      // Bank scale, fixed to the horizon.
      arc(ctx, -90, 90, 76, 1.2, WHITE);
      for (const deg of [10, 20, 30, 60, 90]) for (const side of [-1, 1]) tick(ctx, side * deg, 76, deg >= 30 ? 89 : 84, deg >= 30 ? 2.6 : 1.6);
      polygon(ctx, [[0, -76], [-6, -88], [6, -88]], WHITE);
    });
    if (r.bars) {
      // The bars show the way to the commanded attitude: the pilot flies the wings up against them.
      const up = clamp(r.bars.pitchDeg - r.pitchDeg, BAR_LIMITS.pitchDeg) * PITCH_UNITS_PER_DEG, turn = clamp(r.bars.rollDeg - r.rollDeg, BAR_LIMITS.rollDeg);
      ctx.save();
      ctx.translate(0, -up);
      rotated(ctx, turn, () => {
        for (const side of [-1, 1]) polygon(ctx, [[side * 3, -5], [side * 58, 9], [side * 58, 17], [side * 50, 17]].map(([x, y]) => [x!, y! - 7] as const), MAGENTA);
      });
      ctx.restore();
    }
    ctx.restore();
    polygon(ctx, [[0, -75], [-6, -63], [6, -63]], ORANGE);
    ctx.strokeStyle = ORANGE;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(side * 52, 0);
      ctx.lineTo(side * 22, 0);
      ctx.lineTo(side * 11, 9);
      ctx.lineTo(0, 0);
    }
    ctx.stroke();
    disc(ctx, 3, ORANGE);
  },
};

export const altimeterDial: Dial<SixPackReading> = {
  shows: (r) => [r.altitudeFt * 3, r.altimeterSettingInHg * 100],
  face(ctx) {
    for (let i = 0; i < 50; i++) tick(ctx, i * 7.2, 92, i % 5 ? 84 : 78, i % 5 ? 1.3 : 2.6);
    for (let i = 0; i < 10; i++) text(ctx, String(i), ...point(i * 36, 66), 19);
    text(ctx, "100 FT", -34, -29, 7);
    text(ctx, "ALTITUDE", 0, 32, 8.5);
  },
  hands(ctx, r) {
    ctx.fillStyle = "#1d2022";
    ctx.fillRect(20, -8.5, 36, 17);
    ctx.strokeStyle = "#8b9094";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(20, -8.5, 36, 17);
    text(ctx, r.altimeterSettingInHg.toFixed(2), 38, 0.5, 11.5);
    // The 10,000 ft pointer is a thin line that ends in a triangle at the rim.
    rotated(ctx, (r.altitudeFt / 100000) * 360, () => {
      tick(ctx, 0, 0, 84, 1.6);
      polygon(ctx, [[-6, -93], [6, -93], [0, -80]], WHITE);
    });
    rotated(ctx, (r.altitudeFt / 10000) * 360, () => polygon(ctx, [[-3, 14], [3, 14], [6, -34], [0, -50], [-6, -34]], WHITE));
    rotated(ctx, (r.altitudeFt / 1000) * 360, () => {
      polygon(ctx, [[-2.6, 20], [2.6, 20], [2.6, -74], [0, -82], [-2.6, -74]], "#0d0e0f");
      polygon(ctx, [[-1.9, 19], [1.9, 19], [1.9, -73], [0, -80], [-1.9, -73]], WHITE);
    });
    disc(ctx, 6, "#2c2f32");
  },
};

/** The wing tilts 20 degrees at standard rate, where the marks are. */
const TILT_PER_DEG_SEC = 20 / STANDARD_RATE_DEG_SEC;
export const turnCoordinatorDial: Dial<SixPackReading> = {
  shows: (r) => [r.turnRateDegSec * 60, r.ballDeg * 15],
  face(ctx) {
    for (const deg of [90, 270]) tick(ctx, deg, 92, 78, 4);
    tick(ctx, 110, 92, 78, 4);
    tick(ctx, 250, 92, 78, 4);
    text(ctx, "L", ...point(236, 84), 13);
    text(ctx, "R", ...point(124, 84), 13);
    text(ctx, "TURN COORDINATOR", 0, -48, 8);
    text(ctx, "2 MIN", 0, 70, 9);
    text(ctx, "NO PITCH INFORMATION", 0, 82, 5.5);
    ctx.strokeStyle = "#dfe3d2";
    ctx.lineCap = "round";
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.arc(0, -110, 152, (72 * Math.PI) / 180, (108 * Math.PI) / 180);
    ctx.stroke();
    ctx.lineCap = "butt";
    for (const x of [-9.5, 9.5]) {
      ctx.fillStyle = BLACK;
      ctx.fillRect(x - 0.8, 33, 1.6, 17);
    }
  },
  hands(ctx, r) {
    const along = (clamp(r.ballDeg, BALL_LIMIT_DEG) / BALL_LIMIT_DEG) * 15.5;
    ctx.fillStyle = "#15171a";
    ctx.beginPath();
    ctx.arc(Math.sin((along * Math.PI) / 180) * 152, -110 + Math.cos((along * Math.PI) / 180) * 152, 7.4, 0, Math.PI * 2);
    ctx.fill();
    rotated(ctx, clamp(r.turnRateDegSec * TILT_PER_DEG_SEC, 45), () => {
      polygon(ctx, [[-76, -2], [76, -2], [76, 2], [10, 4.5], [-10, 4.5], [-76, 2]], WHITE);
      disc(ctx, 9, WHITE);
      polygon(ctx, [[-1.6, -8], [1.6, -8], [1.2, -25], [-1.2, -25]], WHITE);
      polygon(ctx, [[-17, -17], [17, -17], [17, -14], [-17, -14]], WHITE);
    });
  },
};

export const headingDial: Dial<Pick<SixPackReading, "headingIndicated"> & { readonly headingBug: number }> = {
  shows: (r) => [r.headingIndicated * 10, r.headingBug * 10],
  face() { /* the card moves */ },
  hands(ctx, r) {
    rotated(ctx, -r.headingIndicated, () => {
      for (let deg = 0; deg < 360; deg += 5) tick(ctx, deg, 88, deg % 10 ? 81 : 75, deg % 10 ? 1.4 : 2.2);
      for (let deg = 0; deg < 360; deg += 30) {
        const label = { 0: "N", 90: "E", 180: "S", 270: "W" }[deg] ?? String(deg / 10);
        rotated(ctx, deg, () => text(ctx, label, 0, -61, deg % 90 ? NUMERALS : 20));
      }
      // The bug sits on the edge of the card and turns with it.
      rotated(ctx, r.headingBug, () => polygon(ctx, [[-9, -93], [9, -93], [9, -82], [4.5, -82], [0, -87], [-4.5, -82], [-9, -82]], MAGENTA));
    });
    for (let deg = 45; deg < 360; deg += 45) tick(ctx, deg, 96, 90, 2.4, ORANGE);
    polygon(ctx, [[0, -84], [-5, -96], [5, -96]], ORANGE);
    // Aircraft outline, nose up.
    polygon(ctx, [
      [0, -34], [4, -28], [4, -10], [34, -4], [34, 3], [4, 5], [3, 22], [12, 27], [12, 32], [0, 30],
      [-12, 32], [-12, 27], [-3, 22], [-4, 5], [-34, 3], [-34, -4], [-4, -10], [-4, -28],
    ], ORANGE);
  },
};

/** Clockwise from the 9 o'clock position. The scale is wider near zero. */
const verticalSpeedAngle = scale([[-2000, -165], [-1000, -88], [-500, -45], [0, 0], [500, 45], [1000, 88], [2000, 165]]);
export const verticalSpeedDial: Dial<SixPackReading> = {
  shows: (r) => [r.verticalSpeedFpm],
  face(ctx) {
    for (let fpm = -2000; fpm <= 2000; fpm += 100) {
      const major = fpm % 500 === 0;
      if (!major && Math.abs(fpm) > 1000 && fpm % 500) continue;
      tick(ctx, verticalSpeedAngle(fpm) - 90, 92, major ? 77 : 84, major ? 2.6 : 1.4);
    }
    for (const fpm of [0, 500, 1000, 1500, 2000]) {
      for (const side of fpm ? [-1, 1] : [1]) text(ctx, String(fpm / 100), ...point(verticalSpeedAngle(side * fpm) - 90, 62), NUMERALS);
    }
    text(ctx, "VERTICAL SPEED", 12, -26, 7.5);
    text(ctx, "100 FT PER MIN", 12, 28, 7);
    text(ctx, "UP", -43, -20, 8);
    text(ctx, "DN", -43, 20, 8);
  },
  hands(ctx, r) {
    needle(ctx, verticalSpeedAngle(r.verticalSpeedFpm) - 90, 78, 5.5);
    disc(ctx, 8, "#2c2f32");
  },
};

const rpmAngle = scale([[0, -120], [3500, 120]]);
export const tachometerDial: Dial<number> = {
  shows: (rpm) => [rpm],
  face(ctx) {
    for (let rpm = 0; rpm <= 3500; rpm += 100) tick(ctx, rpmAngle(rpm), 92, rpm % 500 ? 85 : 77, rpm % 500 ? 1.4 : 2.6);
    for (let rpm = 0; rpm <= 3500; rpm += 500) text(ctx, String(rpm / 100), ...point(rpmAngle(rpm), 62), NUMERALS);
    tick(ctx, rpmAngle(MAX_RPM), 93, 74, 5, RED);
    text(ctx, "RPM x 100", 0, 38, 10);
  },
  hands(ctx, rpm) {
    needle(ctx, rpmAngle(rpm), 78, 6);
    disc(ctx, 9, "#2c2f32");
  },
};

/** Two instruments in one case, each on its own half, so that their needles never cross. Made for the small cases: with large letters. */
interface Half<T> { readonly name: string; readonly from: number; readonly to: number; readonly tick: number; readonly numbers: readonly (readonly [value: number, text: string])[]; readonly read: (value: T) => number; readonly low?: string }
function twinDial<T>(title: string, unit: string, left: Half<T>, right: Half<T>): Dial<T> {
  const halves = [[-1, left], [1, right]] as const, angle = (h: Half<T>): ((v: number) => number) => scale([[h.from, 142], [h.to, 24]]);
  return {
    shows: (value) => halves.map(([, h]) => angle(h)(h.read(value)) * 2),
    face(ctx) {
      for (const [side, h] of halves) {
        const at = angle(h), count = Math.round((h.to - h.from) / h.tick);
        for (let i = 0; i <= count; i++) {
          const v = h.from + i * h.tick, major = h.numbers.some(([n]) => n === v);
          tick(ctx, side * at(v), 94, major ? 76 : 84, major ? 4 : 2.4, i === 0 && h.low ? h.low : WHITE);
        }
        for (const [v, name] of h.numbers) text(ctx, name, ...point(side * at(v), 58), SMALL_NUMERALS);
        text(ctx, h.name, side * (h.name.length > 1 ? 16 : 13), -78, h.name.length > 1 ? 13 : 15, WHITE, 700);
      }
      text(ctx, title, 0, 62, 16, WHITE, 700);
      text(ctx, unit, 0, 80, 12);
    },
    hands(ctx, value) {
      for (const [side, h] of halves) needle(ctx, side * angle(h)(h.read(value)), 74, 8);
      disc(ctx, 14, "#2c2f32");
    },
  };
}
const numbered = (...values: readonly number[]): Half<unknown>["numbers"] => values.map((v) => [v, String(v)]);

/** Both tanks. The scale ends just above a full tank. */
export interface FuelReading { readonly leftGallons: number; readonly rightGallons: number }
const tank = (name: string, read: (r: FuelReading) => number): Half<FuelReading> => ({ name, from: 0, to: 30, tick: 5, numbers: numbered(0, 10, 20, 30), low: RED, read });
export const fuelDial = twinDial<FuelReading>("FUEL", "US GAL", tank("L", (r) => r.leftGallons), tank("R", (r) => r.rightGallons));
/** Exhaust gas temperature and fuel flow, to set the mixture. */
export interface ExhaustReading { readonly exhaustF: number; readonly fuelFlowGph: number }
export const exhaustDial = twinDial<ExhaustReading>("ENGINE", "\u00B0F x 100    GPH",
  { name: "EGT", from: 1000, to: 1600, tick: 50, numbers: [[1000, "10"], [1200, "12"], [1400, "14"], [1600, "16"]], read: (r) => r.exhaustF },
  { name: "FF", from: 0, to: 18, tick: 3, numbers: numbered(0, 6, 12, 18), read: (r) => r.fuelFlowGph });
export interface OilReading { readonly oilF: number; readonly oilPsi: number }
export const oilDial = twinDial<OilReading>("OIL", "\u00B0F          PSI",
  { name: "T", from: 50, to: 250, tick: 25, numbers: numbered(50, 150, 250), read: (r) => r.oilF },
  { name: "P", from: 0, to: 120, tick: 20, numbers: numbered(0, 40, 80, 120), read: (r) => r.oilPsi });

/** Elapsed time. Long hand: seconds. Short hand: minutes. */
export const timerDial: Dial<number> = {
  shows: (sec) => [timerText(sec)],
  face(ctx) {
    for (let i = 0; i < 60; i++) tick(ctx, i * 6, 94, i % 5 ? 87 : 77, i % 5 ? 2 : 4);
    for (let i = 15; i <= 60; i += 15) if (i !== 30) text(ctx, String(i), ...point(i * 6, 60), 20);
    text(ctx, "TIMER", 0, -34, 15, WHITE, 700);
  },
  hands(ctx, sec) {
    const whole = Math.floor(sec + 1e-6);
    needle(ctx, (whole / 3600) * 360, 44, 11);
    needle(ctx, (whole % 60) * 6, 84, 5);
    disc(ctx, 9, "#2c2f32");
    ctx.fillStyle = "#1d2022";
    ctx.fillRect(-46, 28, 92, 34);
    ctx.strokeStyle = "#8b9094";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-46, 28, 92, 34);
    text(ctx, timerText(sec), 0, 46, 27);
  },
};
