/** The milestone's main criterion: each ILS can be flown by the instruments alone, down to 200 ft. */
import { describe, expect, test } from "vitest";
import { geodesicInverse } from "../../src/geo/geodesy.ts";
import { approachStart, startRadios } from "../../src/nav/start.ts";
import { requireValue } from "../../src/navdata/index.ts";
import { degTrue } from "../../src/units/angles.ts";
import { flyIls } from "../../tools/flight/instrumentPilot.ts";
import { nav, stations } from "../navData.ts";

/** Course of the runway, and its charted glideslope altitude at the outer marker if there is one. */
const RUNWAYS = [["KGFK/35L", 0, 2536], ["KFAR/18", 180, 2432], ["KFAR/36", 0, null]] as const;

describe.each(RUNWAYS)("ILS %s", (runway, course, markerAltitude) => {
  test.each([["calm air", 0], ["15 kt from the left", 270], ["15 kt from the right", 90]] as const)("in %s", async (name, windFrom) => {
    const f = await flyIls(nav, `runway:${runway}`, name === "calm air" ? {} : { windFromTrue: degTrue((course + windFrom) % 360), windKt: 15 });
    expect(f.status).toBe("running");
    expect(f.localizer.max).toBeLessThan(0.25);
    expect(f.glideslope.max).toBeLessThan(0.25);
    expect(f.airspeedErrorKt).toBeLessThan(10);
    // True position at 200 ft, which the pilot never saw.
    expect(Math.abs(f.rightFt)).toBeLessThan(50);
    expect(Math.abs(f.abovePathFt)).toBeLessThan(15);
    if (markerAltitude === null) expect(f.marker).toBeNull();
    else {
      expect(f.marker!.type).toBe("OM");
      // The aircraft is on the glideslope there: the charted altitude plus the curvature of the earth.
      expect(f.marker!.altitudeFt - markerAltitude).toBeGreaterThan(0);
      expect(f.marker!.altitudeFt - markerAltitude).toBeLessThan(50);
      // About 2,000 ft of beam at 90 kt.
      expect(f.marker!.seconds).toBeGreaterThan(11);
      expect(f.marker!.seconds).toBeLessThan(15);
      // Charted at HISER: 6.9 DME. The ILS of KFAR 18 has no DME.
      if (runway === "KGFK/35L") expect(Math.abs(f.marker!.dmeNmi! - 6.9)).toBeLessThanOrEqual(0.1);
      else expect(f.marker!.dmeNmi).toBeNull();
    }
  });
});

test("the start on the localizer comes from the approach data, and only exists with an ILS", () => {
  const start = approachStart(nav, "runway:KGFK/35L")!;
  expect(start.altitude).toBe(2600);
  const hiser = requireValue(nav.waypoints.waypoints.find((w) => w.key.endsWith("/HISER"))!.position, "HISER");
  const { distance, initialBearing } = geodesicInverse(start.position, hiser);
  expect(distance / 1852).toBeCloseTo(3, 1);
  expect(initialBearing).toBeCloseTo(start.courseTrue, 0);
  const others = [...nav.airports.values()].flatMap((a) => a.runways.flatMap((r) => r.ends.map((e) => e.key))).filter((k) => approachStart(nav, k) !== null).sort();
  expect(others).toEqual(["runway:KFAR/18", "runway:KFAR/36", "runway:KGFK/35L"]);
  expect(startRadios(stations, start.position, "IGFK")).toMatchObject({ nav1: { active: 109100, standby: 114300, obs: 354 }, nav2: { active: 114300, obs: 0 }, source: "nav1" });
  expect(startRadios(stations, start.position, null).nav1).toMatchObject({ active: 114300, obs: 0 });
});
