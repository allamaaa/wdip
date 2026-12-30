/** An instructor moves the aircraft during the flight. */
import { describe, expect, it } from "vitest";
import { geodesicDirect, geodesicInverse, latLon, type LatLon } from "../../src/geo/geodesy.ts";
import { approachStart, startRadios } from "../../src/nav/start.ts";
import { requireValue } from "../../src/navdata/index.ts";
import type { Weather } from "../../src/sim/flightModel.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { RepositionRefused, Session, type FlightStart, type Reposition } from "../../src/sim/session.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { angleDifference, degTrue } from "../../src/units/angles.ts";
import { feetMsl, meters, METERS_PER_NAUTICAL_MILE } from "../../src/units/quantity.ts";
import { aircraft, CALM, ground, runtime } from "../../tools/flight/flight.ts";
import { nav } from "../navData.ts";

const world = buildWorld(nav, ground), NOTHING: ReadonlySet<Action> = new Set(), NORTH = latLon(47.6, -97.2), ELSEWHERE = latLon(47.1, -96.9);
const WIND: Partial<Weather> = { windFromTrue: degTrue(300), windKt: 30 };
const begin = (start: Partial<FlightStart> = {}, weather: Partial<Weather> = {}): Promise<Session> =>
  Session.begin(runtime, aircraft, { kind: "air", position: NORTH, headingTrue: degTrue(40), altitude: feetMsl(3000), calibratedKt: 100, ...start } as FlightStart,
    { ...CALM, ...weather }, world, startRadios(world.stations, NORTH, "IGFK"), 3);
const run = (s: Session, seconds: number, held = NOTHING, each?: (s: Session) => void): void => {
  for (let i = 0; i < seconds * 120; i++) { s.step(held); each?.(s); }
};
const numbers = (s: Session): Record<string, number> => {
  const { position, wheelsOnGround: _w, structureContact: _c, ...truth } = s.state.truth;
  return { ...truth, ...position, ...s.state.sensors, timeSec: s.state.timeSec };
};
const refused = async (s: Session, change: Reposition): Promise<string> => {
  const before = { state: s.state, controls: s.controls.current, instruments: s.instruments() };
  const message = await s.reposition(change).then(() => "accepted", (e: unknown) => { if (e instanceof RepositionRefused) return e.message; throw e; });
  expect({ state: s.state, controls: s.controls.current, instruments: s.instruments() }).toEqual(before);
  return message;
};

describe("what a change leaves as it is", () => {
  it("changes nothing when the new value is the old one", async () => {
    const s = await begin({}, WIND);
    // In a climbing turn, so that no quantity is zero.
    run(s, 4, new Set(["rollRight", "noseUp", "throttleUp"]));
    for (const change of [{ position: s.state.truth.position }, { headingTrue: s.state.sensors.headingTrue }, { altitude: s.state.truth.altitude }] satisfies Reposition[]) {
      const before = numbers(s);
      await s.reposition(change);
      const after = numbers(s);
      // Not states but results of the moment: the rate of change of the angle of attack starts anew, and power and fuel flow follow the moving throttle. They are
      // compared more loosely.
      const loose = new Set(["loadFactorG", "specificForceDownG", "specificForceRightG", "powerHp", "fuelFlowGph"]);
      for (const [name, value] of Object.entries(before)) expect(Math.abs(after[name]! - value), name).toBeLessThan(loose.has(name) ? 0.02 : 1e-6 * Math.max(1, Math.abs(value)));
    }
    s.end();
  });

  it("position: altitude, heading and speeds stay", async () => {
    const s = await begin({}, WIND);
    run(s, 2);
    const before = numbers(s);
    await s.reposition({ position: ELSEWHERE });
    const after = numbers(s);
    expect(s.state.truth.position.latDeg).toBeCloseTo(ELSEWHERE.latDeg, 7);
    expect(s.state.truth.position.lonDeg).toBeCloseTo(ELSEWHERE.lonDeg, 7);
    for (const name of ["altitude", "groundSpeedKt", "calibratedKt", "verticalSpeedFpm", "pitchDeg", "rollDeg", "headingTrue", "engineRpm", "fuelLeftLb", "timeSec"]) expect(after[name], name).toBeCloseTo(before[name]!, 4);
    expect(after["heightAboveGround"]).toBeCloseTo(after["altitude"]! - ground.elevation(ELSEWHERE), 1);
    s.end();
  });

  it("heading: the airspeed stays, and the ground speed follows from the wind", async () => {
    const s = await begin({}, WIND);
    run(s, 2);
    const { truth } = s.state;
    await s.reposition({ headingTrue: degTrue(300) });
    const into = s.state;
    expect(angleDifference(into.sensors.headingTrue, degTrue(300))).toBeCloseTo(0, 3);
    expect(into.truth.calibratedKt).toBeCloseTo(truth.calibratedKt, 3);
    expect(into.truth.sideslipDeg).toBeCloseTo(truth.sideslipDeg, 3);
    expect(into.truth.trueAirspeedKt - into.truth.groundSpeedKt).toBeCloseTo(30, 0);
    await s.reposition({ headingTrue: degTrue(120) });
    expect(s.state.truth.groundSpeedKt - s.state.truth.trueAirspeedKt).toBeCloseTo(30, 0);
    s.end();
  });

  it("altitude: the airspeed that the wings feel stays", async () => {
    const s = await begin({}, WIND);
    run(s, 2);
    const before = s.state.truth.calibratedKt;
    for (const altitude of [9000, 1200]) {
      await s.reposition({ altitude: feetMsl(altitude) });
      expect(Math.abs(s.state.truth.altitude - altitude)).toBeLessThan(0.1);
      expect(Math.abs(s.state.truth.calibratedKt - before)).toBeLessThan(0.3);
    }
    s.end();
  });
});

describe("a flight goes on smoothly", () => {
  it.each<[string, Reposition]>([["position", { position: ELSEWHERE }], ["heading", { headingTrue: degTrue(250) }], ["altitude", { altitude: feetMsl(6000) }]])("%s: no jolt", async (_, change) => {
    const s = await begin({}, WIND);
    run(s, 2);
    await s.reposition(change);
    const loads: number[] = [];
    run(s, 2, NOTHING, () => loads.push(s.state.truth.loadFactorG));
    expect(Math.min(...loads)).toBeGreaterThan(0.9);
    expect(Math.max(...loads)).toBeLessThan(1.1);
    s.end();
  });

  // Hands off, the torque of the engine rolls the aircraft at low speed, as in reality. The roll hold of the autopilot keeps the wings level here.
  it.each([[70, {}], [90, {}], [110, {}], [70, WIND], [90, WIND], [110, WIND]] as const)("ground speed %i kt, %o: exact, and steady for 20 s", async (kt, weather) => {
    const s = await begin({}, weather);
    run(s, 2);
    const heading = s.state.sensors.headingTrue, altitude = s.state.truth.altitude;
    await s.reposition({ groundSpeedKt: kt });
    const { truth } = s.state;
    expect(Math.abs(truth.groundSpeedKt - kt)).toBeLessThan(0.5);
    expect(Math.abs(truth.verticalSpeedFpm)).toBeLessThan(5);
    expect(Math.abs(truth.altitude - altitude)).toBeLessThan(0.1);
    expect(angleDifference(s.state.sensors.headingTrue, heading)).toBeCloseTo(0, 3);
    const throttle = s.controls.current.throttle;
    run(s, 20, NOTHING, () => { const { rollDeg, rollRateDegSec } = s.state.sensors; s.controls.stick = { pitch: 0, roll: Math.max(-0.5, Math.min(0.5, -0.1 * rollDeg - 0.05 * rollRateDegSec)) }; });
    expect(Math.abs(s.state.truth.altitude - altitude)).toBeLessThan(50);
    expect(Math.abs(s.state.truth.calibratedKt - truth.calibratedKt)).toBeLessThan(3);
    expect(s.controls.current.throttle).toBe(throttle);
    s.end();
  });

  it("keeps the turbulence, the wind and the fuel through a change of speed", async () => {
    const s = await begin({}, { ...WIND, turbulence: "moderate" });
    run(s, 30);
    const fuel = s.state.sensors.fuelLeftLb;
    await s.reposition({ groundSpeedKt: 95 });
    expect(s.state.sensors.fuelLeftLb).toBeCloseTo(fuel, 6);
    const loads: number[] = [];
    run(s, 10, NOTHING, () => loads.push(s.state.truth.loadFactorG));
    expect(Math.max(...loads) - Math.min(...loads)).toBeGreaterThan(0.1);
    s.end();
  });
});

describe("instruments", () => {
  it("show the new altitude at once, and no climb", async () => {
    const s = await begin();
    run(s, 5);
    s.setPaused(true);
    await s.reposition({ altitude: feetMsl(5000) });
    expect(s.instruments().altitudeFt).toBeGreaterThan(4950);
    expect(s.drawn().altitude).toBeCloseTo(5000, 1);
    s.setPaused(false);
    let most = 0;
    run(s, 5, NOTHING, () => { most = Math.max(most, Math.abs(s.instruments().verticalSpeedFpm)); });
    expect(most).toBeLessThan(50);
    s.end();
  });

  it("the heading indicator turns with the aircraft, and keeps its error", async () => {
    const s = await begin();
    s.sixPack.turnHeadingCard(7);
    const error = angleDifference(degTrue(s.instruments().headingIndicated), s.state.sensors.headingTrue);
    await s.reposition({ headingTrue: degTrue(200) });
    expect(angleDifference(degTrue(s.instruments().headingIndicated), degTrue(200))).toBeCloseTo(error, 3);
    s.end();
  });

  it("the receivers hear the stations of the new place", async () => {
    const s = await begin(), gfk = world.stations.vors.find((v) => v.ident === "GFK")!;
    await s.reposition({ position: geodesicDirect(gfk.position, degTrue(180), meters(10 * METERS_PER_NAUTICAL_MILE)) });
    const { reading } = s.radios.nav2;
    expect(reading.ident).toBe("GFK");
    expect(reading.dmeNmi).toBeGreaterThan(9.9);
    expect(reading.dmeNmi).toBeLessThan(10.1);
    s.end();
  });
});

describe("on the ground", () => {
  it("stands at the new place, and is lifted into steady flight", async () => {
    const s = await begin({ kind: "ground" });
    await s.reposition({ position: ELSEWHERE });
    run(s, 5, new Set(["brakes"]));
    expect(s.status).toBe("running");
    expect(s.state.truth.wheelsOnGround).toBe(true);
    expect(s.state.truth.groundSpeedKt).toBeLessThan(0.1);
    expect(s.state.truth.altitude - ground.elevation(ELSEWHERE)).toBeLessThan(6);
    expect(await refused(s, { groundSpeedKt: 90 })).toMatch(/on the ground/);
    await s.reposition({ altitude: feetMsl(3000) });
    expect(s.state.truth.calibratedKt).toBeCloseTo(100, 0);
    run(s, 20);
    // The engine has to spin up from idle first, which costs some altitude.
    expect(Math.abs(s.state.truth.altitude - 3000)).toBeLessThan(100);
    s.end();
  });
});

describe("impossible requests are refused, and change nothing", () => {
  it.each<[string, Reposition, RegExp]>([
    ["into the ground", { altitude: feetMsl(850) }, /ground there is at .* ft\. The aircraft needs at least/],
    ["above the limit", { altitude: feetMsl(12000) }, /highest altitude/],
    ["outside the terrain", { position: latLon(46.2, -97) }, /no terrain data/],
    ["too slow", { groundSpeedKt: 30 }, /cannot fly level/],
    ["too fast", { groundSpeedKt: 170 }, /cannot fly level/],
    ["not a speed", { groundSpeedKt: 0 }, /cannot fly level/],
  ])("%s", async (_, change, why) => {
    const s = await begin({}, WIND);
    run(s, 1);
    expect(await refused(s, change)).toMatch(why);
    s.end();
  });

  it("after a crash", async () => {
    const s = await begin({ altitude: feetMsl(1500) });
    for (let i = 0; i < 60 * 120 && s.status === "running"; i++) s.step(new Set(s.state.sensors.pitchDeg > -15 ? ["noseDown"] : []));
    expect(s.status).toBe("crashed");
    for (const change of [{ position: ELSEWHERE }, { groundSpeedKt: 90 }]) expect(await refused(s, change)).toMatch(/flight has ended/);
    s.end();
  });

  it("when a new flight begins during the search for the steady flight", async () => {
    const s = await begin(), request = s.reposition({ groundSpeedKt: 90 });
    s.end();
    await expect(request).rejects.toThrow(/flight has ended/);
  });
});

describe("the autopilot", () => {
  const ils = approachStart(nav, "runway:KGFK/35L")!, course = ils.courseTrue;
  const coupled = async (): Promise<Session> => {
    const s = await begin({ position: ils.position, headingTrue: course, altitude: ils.altitude, calibratedKt: 90 });
    for (const button of ["AP", "ALT", "APR"] as const) s.autopilot.press(button);
    return s;
  };

  it("holds the altitude that the instructor sets, and keeps the held one through other changes", async () => {
    const s = await coupled(), held = s.autopilot.annunciations.verticalReference;
    run(s, 10);
    await s.reposition({ headingTrue: degTrue(course + 10) });
    await s.reposition({ groundSpeedKt: 100 });
    expect(s.autopilot.annunciations.verticalReference).toBe(held);
    await s.reposition({ altitude: feetMsl(4000) });
    run(s, 40);
    expect(s.autopilot.annunciations.engaged).toBe(true);
    expect(Math.abs(s.state.truth.altitude - 4000)).toBeLessThan(30);
    s.end();
  });

  it("flies a second approach after a move away from the first", async () => {
    const s = await coupled(), antenna = requireValue(nav.airports.get("KGFK")!.localizers.find((l) => l.ident === "IGFK")!.position, "antenna");
    /** Speed stays with the pilot. */
    const throttle = (): void => { s.controls.set({ throttle: Math.min(1, Math.max(0, 0.55 + 0.03 * (90 - s.instruments().airspeedKt))) }); };
    const fly = (until: () => boolean, most: number): void => { for (let i = 0; i < most * 120 && !until(); i++) { throttle(); s.step(NOTHING); } };
    const onGlideslope = (): boolean => s.autopilot.annunciations.vertical === "GS";
    fly(onGlideslope, 300);
    expect(onGlideslope()).toBe(true);
    fly(() => s.state.truth.heightAboveGround < 700, 300);
    // Back out, a mile beside the course, and up to the altitude before the final approach fix.
    const { distance } = geodesicInverse(antenna, ils.position), back: LatLon = geodesicDirect(antenna, degTrue(course + 180), meters(distance));
    await s.reposition({ position: geodesicDirect(back, degTrue(course + 90), meters(METERS_PER_NAUTICAL_MILE)) });
    expect(s.autopilot.annunciations).toMatchObject({ engaged: true, lateral: "APR", vertical: "ALT", glideslopeArmed: true });
    await s.reposition({ altitude: ils.altitude });
    fly(onGlideslope, 400);
    expect(onGlideslope()).toBe(true);
    // The limits of Milestone 4 without turbulence, in fractions of full scale.
    let lateral = 0, vertical = 0;
    fly(() => {
      const height = s.state.truth.heightAboveGround, { reading } = s.radios.nav1;
      if (height < 1000) lateral = Math.max(lateral, Math.abs(reading.lateral));
      if (height < 700) vertical = Math.max(vertical, Math.abs(reading.vertical));
      return height < 200;
    }, 400);
    expect(s.state.truth.heightAboveGround).toBeLessThan(200);
    expect(lateral).toBeLessThan(1 / 30);
    expect(vertical).toBeLessThan(1 / 20);
    s.end();
  });
});
