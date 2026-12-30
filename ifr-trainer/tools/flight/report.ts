/** Prints the performance and approach tables. Numbers come from flying the simulator, nothing is stored. */
import { readFileSync } from "node:fs";
import { WITH_HSI } from "../../src/instruments/panel.ts";
import { loadNavData } from "../../src/navdata/index.ts";
import type { Turbulence, Weather } from "../../src/sim/flightModel.ts";
import { degTrue } from "../../src/units/angles.ts";
import { flyBackCourse, flyCoupledIls, flyVor } from "./coupledFlight.ts";
import { flyIls, type Tracking } from "./instrumentPilot.ts";
import { climbRateFpm, levelFlight, MAX_WEIGHT_PAYLOAD_LB, maxLevelSpeed, REFERENCE, stallSpeedKcas, takeoffRollFt } from "./performance.ts";

const heavy = MAX_WEIGHT_PAYLOAD_LB;
const [clean, flaps, cleanLight, flapsLight, climb, climbLight, top, roll, cruise] = await Promise.all([
  stallSpeedKcas(0, heavy), stallSpeedKcas(30, heavy), stallSpeedKcas(0, 0), stallSpeedKcas(30, 0), climbRateFpm(50, heavy), climbRateFpm(50, 0),
  maxLevelSpeed(50, heavy), takeoffRollFt(heavy), levelFlight(3000, 105, 0),
]);
const rows: [string, string, string, string][] = [
  ["Stall, flaps up, power off (KCAS)", clean.toFixed(1), cleanLight.toFixed(1), String(REFERENCE.stallCleanKcas)],
  ["Stall, flaps 30, power off (KCAS)", flaps.toFixed(1), flapsLight.toFixed(1), String(REFERENCE.stallFlapsKcas)],
  ["Climb near sea level, 76 KCAS (ft/min)", climb.toFixed(0), climbLight.toFixed(0), String(REFERENCE.climbSeaLevelFpm)],
  ["Top level speed near sea level within 2,700 rpm (kt)", `${top.trueAirspeedKt.toFixed(0)} at ${top.rpm.toFixed(0)} rpm, ${top.powerHp.toFixed(0)} hp`, "", String(REFERENCE.maxSpeedSeaLevelKt)],
  ["Takeoff ground roll, flaps 10 (ft)", roll.toFixed(0), "", String(REFERENCE.takeoffRollFt)],
  ["Cruise at 3,000 ft, 105 KCAS", "", cruise ? `${cruise.trueAirspeedKt.toFixed(0)} KTAS at ${cruise.rpm.toFixed(0)} rpm, ${cruise.powerHp.toFixed(0)} hp` : "not sustained", ""],
];
console.log("| Flight test | 2,400 lb (maximum) | 1,880 lb (default) | Reference at 2,400 lb |\n| --- | --- | --- | --- |");
for (const row of rows) console.log(`| ${row.join(" | ")} |`);
console.log(`\nReference: ${REFERENCE.source}`);

const nav = await loadNavData(async (name) => new Uint8Array(readFileSync(new URL(`../../public/navdata/v1/${name}`, import.meta.url))).buffer);
const wind = (from: number, turbulence: Turbulence = "none"): Partial<Weather> => ({ windFromTrue: degTrue(from), windKt: 15, turbulence });
const cell = (t: Tracking): string => `${t.max.toFixed(2)} (${t.rms.toFixed(2)})`;
const flights: readonly [string, string, Partial<Weather>][] = [
  ["KGFK/35L", "calm", {}], ["KGFK/35L", "15 kt from the left", wind(270)], ["KGFK/35L", "15 kt from the left ahead, moderate turbulence", wind(300, "moderate")],
  ["KFAR/18", "calm", {}], ["KFAR/18", "15 kt from the right", wind(270)], ["KFAR/36", "calm", {}], ["KFAR/36", "15 kt from the left", wind(270)],
];
console.log("\nILS approaches flown by the instruments alone, from 3 NM before the final approach fix to 200 ft. Deflections are fractions of full scale.\n");
console.log("| ILS | Weather | Localizer, largest (RMS) | Glideslope, largest (RMS) | Beside centerline at 200 ft | Above path at 200 ft |\n| --- | --- | --- | --- | --- | --- |");
for (const [runway, name, weather] of flights) {
  const f = await flyIls(nav, `runway:${runway}`, weather);
  console.log(`| ${runway} | ${name} | ${cell(f.localizer)} | ${cell(f.glideslope)} | ${f.rightFt.toFixed(0)} ft | ${f.abovePathFt.toFixed(0)} ft |`);
}

console.log("\nCoupled ILS approaches: autopilot from a 30 degree intercept, 90 kt. Localizer from 1,000 ft and glideslope from 700 ft, both to 200 ft.\n");
console.log("| ILS | Weather | Localizer, largest (RMS) | Glideslope, largest (RMS) | Altitude hold, largest error | Beside centerline at 200 ft | Above path at 200 ft |\n| --- | --- | --- | --- | --- | --- | --- |");
const coupled: readonly [string, "left" | "right", string, Partial<Weather>, number][] = [
  ...([["KGFK/35L", 0], ["KFAR/18", 180], ["KFAR/36", 0]] as const).flatMap(([runway, course]): [string, "left" | "right", string, Partial<Weather>, number][] => [
    [runway, "right", "calm", {}, 1], [runway, "left", "15 kt from the left", wind((course + 270) % 360), 1], [runway, "right", "15 kt from the right", wind(course + 90), 1],
  ]),
  ["KGFK/35L", "left", "15 kt from the left ahead, moderate turbulence", wind(300, "moderate"), 1], ["KFAR/18", "right", "15 kt from the right ahead, moderate turbulence", wind(240, "moderate"), 3],
  ["KFAR/36", "right", "15 kt from the right ahead, moderate turbulence", wind(60, "moderate"), 4],
];
for (const [runway, side, name, weather, seed] of coupled) {
  const f = await flyCoupledIls(nav, `runway:${runway}`, side, weather, { seed });
  console.log(`| ${runway} | ${name} | ${cell(f.localizer)} | ${cell(f.glideslope)} | ${f.largestAltitudeErrorFt.toFixed(0)} ft | ${f.rightFt.toFixed(0)} ft | ${f.abovePathFt.toFixed(0)} ft |`);
}

console.log("\nBack course approach to KGFK 17R, coupled.\n\n| Weather | Localizer to the stepdown fix, largest (RMS) | From there to the missed approach point | Altitude there (stepdown 1,300 ft) |\n| --- | --- | --- | --- |");
for (const [name, weather] of [["calm", {}], ["15 kt from the right", wind(270)], ["15 kt from the right ahead, moderate turbulence", wind(240, "moderate")]] as const) {
  const b = await flyBackCourse(nav, weather);
  console.log(`| ${name} | ${cell(b.toStepdown)} | ${cell(b.toMissed)} | ${b.altitudeFt.toFixed(0)} ft |`);
}

console.log("\nVOR courses, coupled: intercept 10 NM out, over the station, 8 NM beyond.\n\n| VOR and course | Weather | Past the course after the capture | Off course from 3 minutes after it | Largest bank within 2 NM of the station |\n| --- | --- | --- | --- | --- |");
for (const [ident, course, name, weather] of [
  ["GFK", 360, "15 kt across", wind(270)], ["GFK", 250, "15 kt across", wind(340)], ["FAR", 330, "15 kt across, light turbulence", wind(240, "light")], ["GFK", 170, "15 kt across, moderate turbulence", wind(270, "moderate")],
] as const) {
  const v = await flyVor(nav, ident, course, weather);
  console.log(`| ${ident} ${course} | ${name} | ${v.overshootNmi.toFixed(2)} NM | ${v.trackedNmi.toFixed(2)} NM | ${v.nearBankDeg.toFixed(0)} deg |`);
}

console.log("\nThe same with the HSI: heading and course for the autopilot come from it.\n\n| Flight | Weather | Result |\n| --- | --- | --- |");
for (const [runway, side, name, weather] of [
  ["KGFK/35L", "right", "calm", {}], ["KGFK/35L", "left", "15 kt from the left ahead, moderate turbulence", wind(300, "moderate")], ["KFAR/18", "right", "15 kt from the right", wind(270)],
  ["KFAR/36", "left", "15 kt from the left", wind(270)],
] as const) {
  const f = await flyCoupledIls(nav, `runway:${runway}`, side, weather, { panel: WITH_HSI });
  console.log(`| ILS ${runway} | ${name} | Localizer ${cell(f.localizer)}, glideslope ${cell(f.glideslope)}, ${f.rightFt.toFixed(0)} ft beside the centerline at 200 ft |`);
}
for (const [name, weather] of [["calm", {}], ["15 kt from the right ahead, moderate turbulence", wind(240, "moderate")]] as const) {
  const b = await flyBackCourse(nav, weather, 1, WITH_HSI);
  console.log(`| Back course KGFK 17R | ${name} | Localizer ${cell(b.toStepdown)} to the stepdown fix, ${cell(b.toMissed)} from there |`);
}
for (const [ident, course, name, weather] of [["GFK", 360, "15 kt across", wind(270)], ["FAR", 330, "15 kt across, light turbulence", wind(240, "light")]] as const) {
  const v = await flyVor(nav, ident, course, weather, 3, WITH_HSI);
  console.log(`| VOR ${ident} ${course} | ${name} | ${v.overshootNmi.toFixed(2)} NM past the course, then within ${v.trackedNmi.toFixed(2)} NM, largest bank near the station ${v.nearBankDeg.toFixed(0)} deg |`);
}
