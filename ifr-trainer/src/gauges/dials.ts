import { BALL_LIMIT_DEG, STANDARD_RATE_DEG_SEC, type SixPackReading } from "../instruments/sixPack.ts";
import type { Annunciations } from "../autopilot/autopilot.ts";
import { headingText } from "../autopilot/selectors.ts";
import { timerText } from "../instruments/timer.ts";
import { AIRSPEED_LIMITS_KT, MAX_RPM } from "../sim/aircraft.ts";
import {
  arc, BLACK, disc, GREEN, MAGENTA, needle, ORANGE, point, polygon, RED, rotated, scale, text, tick, WHITE, YELLOW, type Dial,
} from "./gauge.ts";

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
    for (let kt = 40; kt <= 200; kt += 20) text(ctx, String(kt), ...point(airspeedAngle(kt), 62), 15);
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
        if (deg % 10 === 0) for (const side of [-1, 1]) text(ctx, String(Math.abs(deg)), side * 28, at, 9);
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
        rotated(ctx, deg, () => text(ctx, label, 0, -61, deg % 90 ? 15 : 19));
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
      for (const side of fpm ? [-1, 1] : [1]) text(ctx, String(fpm / 100), ...point(verticalSpeedAngle(side * fpm) - 90, 63), 15);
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
    for (let rpm = 0; rpm <= 3500; rpm += 500) text(ctx, String(rpm / 100), ...point(rpmAngle(rpm), 62), 17);
    tick(ctx, rpmAngle(MAX_RPM), 93, 74, 5, RED);
    text(ctx, "RPM x 100", 0, 38, 10);
  },
  hands(ctx, rpm) {
    needle(ctx, rpmAngle(rpm), 78, 6);
    disc(ctx, 9, "#2c2f32");
  },
};

/** Both tanks. The scale is linear, and ends just above a full tank. */
export interface FuelReading { readonly leftGallons: number; readonly rightGallons: number }
const FUEL_SCALE_GALLONS = 32;
const fuelAngle = scale([[0, 140], [FUEL_SCALE_GALLONS, 20]]);
export const fuelDial: Dial<FuelReading> = {
  shows: (r) => [r.leftGallons * 20, r.rightGallons * 20],
  face(ctx) {
    for (const side of [-1, 1]) {
      for (let gallons = 0; gallons <= 30; gallons += 5) tick(ctx, side * fuelAngle(gallons), 92, gallons % 10 ? 84 : 77, gallons % 10 ? 1.6 : 2.6, gallons ? WHITE : RED);
      for (const gallons of [0, 10, 20, 30]) text(ctx, String(gallons), ...point(side * fuelAngle(gallons), 63), 15);
      text(ctx, side < 0 ? "L" : "R", side * 9, -70, 13, WHITE, 700);
    }
    text(ctx, "FUEL", 0, 62, 9);
    text(ctx, "US GALLONS", 0, 74, 8);
  },
  hands(ctx, r) {
    // Each needle stays on its own half, so they never cross.
    for (const [side, gallons] of [[-1, r.leftGallons], [1, r.rightGallons]] as const) needle(ctx, side * fuelAngle(gallons), 74, 6);
    disc(ctx, 13, "#2c2f32");
  },
};

/** Elapsed time. Long hand: seconds. Short hand: minutes. */
export const timerDial: Dial<number> = {
  shows: (sec) => [timerText(sec)],
  face(ctx) {
    for (let i = 0; i < 60; i++) tick(ctx, i * 6, 92, i % 5 ? 85 : 77, i % 5 ? 1.3 : 2.6);
    for (let i = 10; i <= 60; i += 10) text(ctx, String(i), ...point(i * 6, 64), 16);
    text(ctx, "TIMER", 0, -28, 8.5);
  },
  hands(ctx, sec) {
    ctx.fillStyle = "#1d2022";
    ctx.fillRect(-25, 21, 50, 18);
    ctx.strokeStyle = "#8b9094";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-25, 21, 50, 18);
    text(ctx, timerText(sec), 0, 30.6, 14);
    const whole = Math.floor(sec + 1e-6);
    needle(ctx, (whole / 3600) * 360, 48, 8);
    needle(ctx, (whole % 60) * 6, 82, 3.5);
    disc(ctx, 7, "#2c2f32");
  },
};

/** A magnetic compass with a card that turns behind the lubber line. The card is hidden while a real compass would swing. */
export const compassDial: Dial<number | null> = {
  shows: (heading) => [heading === null ? null : heading * 10],
  face(ctx) {
    text(ctx, "COMPASS", 0, 30, 8.5);
  },
  hands(ctx, heading) {
    if (heading === null) text(ctx, "---", 0, -2, 26);
    else {
      rotated(ctx, -heading, () => {
        for (let deg = 0; deg < 360; deg += 5) tick(ctx, deg, 90, deg % 10 ? 83 : 77, deg % 10 ? 1.4 : 2.2);
        for (let deg = 0; deg < 360; deg += 30) rotated(ctx, deg, () => text(ctx, { 0: "N", 90: "E", 180: "S", 270: "W" }[deg] ?? String(deg / 10), 0, -62, deg % 90 ? 15 : 19));
      });
      text(ctx, headingText(heading), 0, -2, 26);
    }
    polygon(ctx, [[0, -80], [-5, -96], [5, -96]], ORANGE);
  },
};
