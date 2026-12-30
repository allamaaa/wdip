import { expect, it } from "vitest";
import { geodesicDirect, geodesicInverse } from "../../src/geo/geodesy.ts";
import { WITH_HSI } from "../../src/instruments/panel.ts";
import { startRadios } from "../../src/nav/start.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session } from "../../src/sim/session.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { angleDifference, degMag, degTrue } from "../../src/units/angles.ts";
import { meters, METERS_PER_NAUTICAL_MILE } from "../../src/units/quantity.ts";
import { aircraft, CALM, ground, inAir, runtime } from "../../tools/flight/flight.ts";
import { nav } from "../navData.ts";

/** Found by the owner: 10 nmi south of GFK, with TVF 44 nmi away, the pointer was parked, because the range ended at the 40 nmi that the FAA guarantees. */
it("the pointer turns to TVF while the aircraft turns, 10 nmi south of GFK at 3,000 ft", async () => {
  const world = buildWorld(nav, ground), vor = (ident: string) => world.stations.vors.find((v) => v.ident === ident)!, tvf = vor("TVF");
  const position = geodesicDirect(vor("GFK").position, degTrue(180), meters(10 * METERS_PER_NAUTICAL_MILE));
  const s = await Session.begin(runtime, aircraft, inAir(3000, 100, { position }), CALM, world, startRadios(world.stations, position, null), 1, WITH_HSI);
  s.radios.nav2.set({ active: tvf.frequency });
  s.controls.set({ throttle: 0.75 });
  for (const button of ["AP", "HDG", "ALT"] as const) s.autopilot.press(button);
  const fromTop = (pointer: number): number => Math.abs(angleDifference(degMag(pointer), degMag(0)));
  const none = new Set<Action>(), seen: number[] = [];
  for (const bug of [340, 73, 140, 250]) {
    s.autopilot.setHeadingBug(bug);
    for (let i = 0; i < 75 * 120; i++) s.step(none);
    const at = s.state.truth.position, toStation = geodesicInverse(at, tvf.position), { card, bearings } = s.instruments();
    expect(toStation.distance / METERS_PER_NAUTICAL_MILE).toBeGreaterThan(40);
    expect(s.radios.nav2.reading.navFlag).toBe(false);
    // The tail shows the radial, which counts from the north of the station: its declination of 8 deg, not the variation of today.
    expect(Math.abs(angleDifference(degTrue(bearings.nav2 + card.heading + tvf.declination), toStation.initialBearing)), `bug ${bug}`).toBeLessThan(1);
    seen.push(bearings.nav2);
  }
  expect(fromTop(seen[1]!)).toBeLessThan(10); // toward the station: up
  expect(Math.max(...seen.map((x) => fromTop(x)))).toBeGreaterThan(150); // away from it: down
  s.end();
}, 60_000);
