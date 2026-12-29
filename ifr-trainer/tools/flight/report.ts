/** Prints the performance and approach tables. Numbers come from flying the simulator, nothing is stored. */
import { readFileSync } from "node:fs";
import { loadNavData } from "../../src/navdata/index.ts";
import type { Turbulence, Weather } from "../../src/sim/flightModel.ts";
import { degTrue } from "../../src/units/angles.ts";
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
const flights: readonly [string, string, Partial<Weather>][] = [
  ["KGFK/35L", "calm", {}], ["KGFK/35L", "15 kt from the left", wind(270)], ["KGFK/35L", "15 kt from the left ahead, moderate turbulence", wind(300, "moderate")],
  ["KFAR/18", "calm", {}], ["KFAR/18", "15 kt from the right", wind(270)], ["KFAR/36", "calm", {}], ["KFAR/36", "15 kt from the left", wind(270)],
];
console.log("\nILS approaches flown by the instruments alone, from 3 NM before the final approach fix to 200 ft. Deflections are fractions of full scale.\n");
console.log("| ILS | Weather | Localizer, largest (RMS) | Glideslope, largest (RMS) | Beside centerline at 200 ft | Above path at 200 ft |\n| --- | --- | --- | --- | --- | --- |");
for (const [runway, name, weather] of flights) {
  const f = await flyIls(nav, `runway:${runway}`, weather);
  const cell = (t: Tracking): string => `${t.max.toFixed(2)} (${t.rms.toFixed(2)})`;
  console.log(`| ${runway} | ${name} | ${cell(f.localizer)} | ${cell(f.glideslope)} | ${f.rightFt.toFixed(0)} ft | ${f.abovePathFt.toFixed(0)} ft |`);
}
