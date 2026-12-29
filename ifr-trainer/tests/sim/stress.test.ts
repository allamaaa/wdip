/** A careless pilot: random but repeatable use of every radio and autopilot control, in weather. Nothing may break, whatever the order. */
import { describe, expect, test } from "vitest";
import type { AutopilotButton } from "../../src/autopilot/autopilot.ts";
import type { LatLon } from "../../src/geo/geodesy.ts";
import { modeText } from "../../src/app/autopilotPanel.ts";
import { COM_BAND, NAV_BAND, turnKilohertz, turnMegahertz } from "../../src/nav/tuning.ts";
import { Radios, type NavReading } from "../../src/nav/radios.ts";
import { startRadios } from "../../src/nav/start.ts";
import type { Weather } from "../../src/sim/flightModel.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { degMag, degTrue } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { CoupledFlight } from "../../tools/flight/coupledFlight.ts";
import { nav, stations } from "../navData.ts";

/** Mulberry32: a small generator that gives the same sequence everywhere. */
function random(seed: number) {
  let a = seed;
  const next = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return { next, between: (low: number, high: number) => low + (high - low) * next(), pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]! };
}

function expectSound(n: NavReading): void {
  for (const v of [n.lateral, n.vertical]) { expect(Number.isFinite(v)).toBe(true); expect(Math.abs(v)).toBeLessThanOrEqual(1); }
  expect(n.navFlag).toBe(n.receiving === null);
  expect(n.ident === null).toBe(n.receiving === null);
  if (n.toFrom !== null) expect(n.receiving).toBe("vor");
  if (n.dmeNmi !== null) { expect(n.dmeNmi).toBeGreaterThanOrEqual(0); expect(n.dmeNmi).toBeLessThan(135); }
  expect(n.dmeIdent === null).toBe(n.dmeNmi === null);
}

test("radios: 20,000 random places, frequencies and courses give consistent readings", () => {
  const r = random(1), frequencies = [...new Set([...stations.vors, ...stations.locs].map((s) => s.frequency))];
  const radios = new Radios(startRadios(stations, { latDeg: 47.9, lonDeg: -97.2 }, "IGFK"), stations), heard = new Set<string>();
  for (let i = 0; i < 20000; i++) {
    const near = r.next() < 0.5 ? r.pick([...stations.vors, ...stations.locs]).position : { latDeg: 47.4, lonDeg: -97 }, spread = r.pick([0.0005, 0.02, 0.5, 2]);
    const position: LatLon = { latDeg: near.latDeg + r.between(-spread, spread), lonDeg: near.lonDeg + r.between(-spread, spread) };
    for (const name of ["nav1", "nav2"] as const) {
      const receiver = radios[name];
      if (r.next() < 0.3) receiver.set({ active: r.pick(frequencies), obs: degMag(r.between(0, 360)) });
      if (r.next() < 0.1) receiver.set({ standby: turnMegahertz(turnKilohertz(receiver.settings.standby, r.pick([-3, 1, 40]), NAV_BAND), r.pick([-1, 1, 25]), NAV_BAND) });
      if (r.next() < 0.1) receiver.swap();
      if (r.next() < 0.1) receiver.turnObs(r.pick([-360, -1, 1, 725]));
      expect(receiver.settings.obs).toBeGreaterThanOrEqual(0);
      expect(receiver.settings.obs).toBeLessThanOrEqual(360);
      for (const f of [receiver.settings.active, receiver.settings.standby]) { expect(f).toBeGreaterThanOrEqual(108000); expect(f).toBeLessThan(118000); expect(f % 50).toBe(0); }
    }
    radios.com = { active: radios.com.standby, standby: turnKilohertz(radios.com.standby, r.pick([-1, 1]), COM_BAND) };
    radios.update({ position, altitude: feetMsl(r.between(800, 14000)) }, r.pick([1 / 120, 5]));
    for (const name of ["nav1", "nav2"] as const) { expectSound(radios[name].reading); if (radios[name].reading.ident) heard.add(radios[name].reading.ident!); }
  }
  // Every station in the region was received at some time.
  expect([...stations.vors, ...stations.locs].map((s) => s.ident).filter((ident) => !heard.has(ident))).toEqual([]);
});

describe("autopilot and radios in flight", () => {
  const BUTTONS: readonly AutopilotButton[] = ["AP", "FD", "HDG", "NAV", "APR", "BC", "ALT", "VS", "UP", "DN"];
  const reached = new Set<string | null>();
  test.each([[11, "none"], [12, "light"], [13, "moderate"], [14, "moderate"]] as const)("five minutes of random use, pattern %i, turbulence %s", async (seed, turbulence) => {
    const r = random(seed), weather: Partial<Weather> = { windFromTrue: degTrue(r.between(0, 360)), windKt: 15, turbulence };
    const f = await CoupledFlight.begin(nav, {
      position: { latDeg: 47.75, lonDeg: -97.18 }, headingTrue: degTrue(r.between(0, 360)), groundElevation: feetMsl(840), altitude: feetMsl(5000), calibratedKt: 100,
    }, "IGFK", weather, seed);
    const { session: s } = f, ap = s.autopilot;
    f.press("AP", "FD");
    while (f.seconds < 300 && s.status === "running") {
      const held = new Set<Action>(), what = r.next();
      if (what < 0.1) { // a level change
        const altitude = Math.round(s.instruments().altitudeFt / 100) * 100 + r.pick([-300, 300]);
        ap.selectAltitude(altitude);
        f.verticalSpeed(altitude > s.instruments().altitudeFt ? 500 : -500);
        f.run(25);
      } else if (what < 0.2) { // the course through the present position, or the back course of the localizer
        const receiver = s.radios[s.radios.source], { reading } = receiver;
        if (reading.receiving === "vor") receiver.turnObs(reading.lateral * 10);
        f.run(3);
        f.press(reading.receiving === "vor" ? "NAV" : "BC");
      } else if (what < 0.5) f.press(r.pick(BUTTONS));
      else if (what < 0.6) ap.setHeadingBug(r.between(0, 360));
      else if (what < 0.7) ap.selectAltitude(r.between(3500, 6500));
      else if (what < 0.75) s.radios.source = r.pick(["nav1", "nav2"] as const);
      else if (what < 0.8) s.radios[r.pick(["nav1", "nav2"] as const)].swap();
      else if (what < 0.85) s.radios.nav1.set({ active: r.pick(stations.locs).frequency });
      else if (what < 0.9) s.radios.nav1.turnObs(r.between(-90, 90));
      else if (what < 0.95) held.add("controlWheelSteering");
      else held.add(r.pick(["noseUp", "rollLeft", "trimNoseUp", "autopilotDisconnect"] as const));
      f.run(held.size ? 0.7 : r.between(0.01, 6), () => {
        const c = s.controls.current, a = ap.annunciations, i = s.instruments();
        for (const v of [c.yokePitch, c.yokeRoll, c.pitchTrim, i.pitchDeg, i.rollDeg, a.bars?.pitchDeg ?? 0, a.bars?.rollDeg ?? 0]) if (!Number.isFinite(v)) throw new Error("not a number");
        if (Math.max(Math.abs(c.yokePitch), Math.abs(c.yokeRoll), Math.abs(c.pitchTrim)) > 1) throw new Error("a control beyond its stop");
        if (a.bars && (Math.abs(a.bars.rollDeg) > 60 || Math.abs(a.bars.pitchDeg) > 30)) throw new Error("bars beyond their limits");
        if (a.vertical === "GS" && a.lateral !== "APR") throw new Error("glideslope outside approach mode");
        return false;
      }, held);
      const a = ap.annunciations, shown = Object.values(modeText(a, ap.headingBug, ap.selectedAltitude)).join("|");
      expect(shown).not.toMatch(/undefined|NaN|null/);
      reached.add(a.lateral).add(a.vertical);
      // The pilot of this test always switches it on again, and climbs away from the ground.
      if (!ap.engaged) f.press("AP");
      if (s.state.truth.heightAboveGround < 800) { ap.selectAltitude(4000); f.verticalSpeed(500); f.press("HDG"); f.run(20); }
    }
    expect(s.status).toBe("running");
    expect(Math.abs(s.instruments().rollDeg)).toBeLessThan(45);
    s.end();
  });
  test("that use reached every mode but the glideslope, which needs an approach", () => {
    expect(["ROL", "HDG", "NAV", "APR", "BC", "PIT", "ALT", "VS", "ALTS"].filter((mode) => !reached.has(mode))).toEqual([]);
  });
});
