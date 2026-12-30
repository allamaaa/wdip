/** The same limits as in Milestone 4, with the HSI: the autopilot takes heading and course from it, and NAV 1 has another course on its own gauge. */
import { expect, test } from "vitest";
import { STANDARD, WITH_HSI } from "../../src/instruments/panel.ts";
import { degTrue } from "../../src/units/angles.ts";
import { flyBackCourse, flyCoupledIls, flyVor } from "../../tools/flight/coupledFlight.ts";
import { nav } from "../navData.ts";

test.each([["KGFK/35L", "right", 0, 0], ["KGFK/35L", "left", 270, 15], ["KFAR/18", "right", 270, 15], ["KFAR/36", "left", 90, 15]] as const)("ILS %s from the %s, wind from %i at %i kt", async (runway, side, windFrom, windKt) => {
  const f = await flyCoupledIls(nav, `runway:${runway}`, side, { windFromTrue: degTrue(windFrom), windKt }, { panel: WITH_HSI });
  expect(f.status).toBe("running");
  expect(f.modes.at(-1)).toBe("APR GS");
  expect(f.localizer.max).toBeLessThan(1 / 30);
  expect(f.glideslope.max).toBeLessThan(1 / 20);
  expect(f.overshoot).toBeLessThan(0.35);
  expect(f.swings).toBeLessThanOrEqual(1);
  expect(Math.abs(f.rightFt)).toBeLessThan(25);
  expect(Math.abs(f.abovePathFt)).toBeLessThan(8);
});

test("back course to KGFK 17R with the front course set", async () => {
  const b = await flyBackCourse(nav, {}, 1, WITH_HSI);
  expect(b.captured).toBe(true);
  expect(b.glideslopeCaptured).toBe(false);
  expect(b.toStepdown.max).toBeLessThan(1 / 3);
  expect(b.toMissed.max).toBeLessThan(1 / 3);
});

test("VOR course on the HSI, over the station", async () => {
  const wind = { windFromTrue: degTrue(270), windKt: 15 }, [hsi, standard] = await Promise.all([flyVor(nav, "GFK", 360, wind, 3, WITH_HSI), flyVor(nav, "GFK", 360, wind, 3, STANDARD)]);
  expect(hsi.captured).toBe(true);
  // Without the drift of the free gyro it is at least about as good.
  expect(hsi.trackedNmi).toBeLessThan(standard.trackedNmi + 0.05);
  expect(hsi.nearBankDeg).toBeLessThan(10);
});
