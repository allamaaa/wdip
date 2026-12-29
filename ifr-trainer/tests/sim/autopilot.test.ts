/** Modes, captures and the pilot's authority over the autopilot, flown in the simulator. */
import { expect, test } from "vitest";
import type { Weather } from "../../src/sim/flightModel.ts";
import { stickCurve, type Action } from "../../src/sim/pilotControls.ts";
import { angleDifference, degMag, degTrue } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { CoupledFlight, flyBackCourse, flyVor } from "../../tools/flight/coupledFlight.ts";
import { nav } from "../navData.ts";

const keys = (...actions: Action[]): ReadonlySet<Action> => new Set(actions);
const begin = (kt = 100, weather: Partial<Weather> = {}, seed = 1): Promise<CoupledFlight> => CoupledFlight.begin(nav, {
  position: { latDeg: 47.6, lonDeg: -97.1 }, headingTrue: degTrue(3), groundElevation: feetMsl(840), altitude: feetMsl(3000), calibratedKt: kt,
}, null, weather, seed);
const wind = (from: number, windKt: number, turbulence: Weather["turbulence"] = "none"): Partial<Weather> => ({ windFromTrue: degTrue(from), windKt, turbulence });

test.each([[80, 90, "none"], [100, 200, "none"], [120, 300, "none"], [100, 170, "moderate"]] as const)(
  "heading capture at %i kt to %i, turbulence %s: standard rate, no overshoot", async (kt, heading, turbulence) => {
    const f = await begin(kt, wind(270, 15, turbulence)), s = f.session, calm = turbulence === "none";
    f.press("AP", "HDG", "ALT");
    s.autopilot.setHeadingBug(heading);
    const right = angleDifference(degMag(heading), s.instruments().headingIndicated) > 0;
    let past = 0, bank = 0, turning = 0, steps = 0;
    const captured = f.run(100, () => {
      const r = s.instruments(), rest = angleDifference(degMag(heading), r.headingIndicated);
      bank = Math.max(bank, Math.abs(r.rollDeg));
      if (Math.abs(rest) > 30 && Math.abs(r.rollDeg) > 10) { turning += Math.abs(r.turnRateDegSec); steps++; }
      return Math.abs(rest) < 2;
    });
    expect(captured).toBe(true);
    expect(turning / steps).toBeGreaterThan(2.6);
    expect(turning / steps).toBeLessThan(3.4);
    expect(bank).toBeLessThan(calm ? 22 : 27);
    f.run(40, () => { past = Math.max(past, angleDifference(degMag(heading), s.instruments().headingIndicated) * (right ? -1 : 1)); return false; });
    // 10 degrees: FAA-S-ACS-8C, IR.III.B. In turbulence the nose swings with the gusts, and this autopilot has no rudder.
    expect(past).toBeLessThan(calm ? 1 : 10);
    expect(Math.abs(angleDifference(degMag(heading), s.instruments().headingIndicated))).toBeLessThan(calm ? 1 : 10);
  });

test.each([[4000, 500, 95], [4000, 700, 80], [2000, -500, 100], [2000, -1000, 110]] as const)("altitude capture at %i ft with %i ft/min", async (altitude, fpm, kt) => {
  const f = await begin(kt), s = f.session, up = Math.sign(fpm);
  f.press("AP");
  s.autopilot.selectAltitude(altitude);
  f.verticalSpeed(fpm);
  expect(s.autopilot.annunciations).toMatchObject({ vertical: "VS", altitudeArmed: true, verticalReference: fpm });
  f.run(25);
  expect(Math.abs(s.state.truth.verticalSpeedFpm - fpm)).toBeLessThan(50);
  expect(f.run(240, () => s.autopilot.annunciations.vertical === "ALTS")).toBe(true);
  let past = 0;
  f.run(60, () => { past = Math.max(past, (s.instruments().altitudeFt - altitude) * up); return false; });
  expect(past).toBeLessThan(20);
  expect(s.autopilot.annunciations).toMatchObject({ vertical: "ALT", altitudeArmed: false, verticalReference: altitude });
  expect(Math.abs(s.instruments().altitudeFt - altitude)).toBeLessThan(5);
});

test("altitude hold: through turns, flaps and speed changes within 30 ft, and within 50 ft in moderate turbulence", async () => {
  const f = await begin(110), s = f.session;
  f.press("AP", "HDG", "ALT");
  let most = 0;
  const worst = (): boolean => { most = Math.max(most, Math.abs(s.instruments().altitudeFt - 3000)); return false; };
  s.autopilot.setHeadingBug(180);
  f.run(30, worst);
  f.speedKt = 80;
  f.run(40, worst);
  for (const flapsDeg of [10, 20, 30]) { s.controls.set({ flapsDeg }); f.run(15, worst); }
  expect(most).toBeLessThan(30);
  const rough = await begin(100, wind(270, 15, "moderate"), 3);
  rough.press("AP", "ALT");
  most = 0;
  rough.run(120, () => { most = Math.max(most, Math.abs(rough.session.instruments().altitudeFt - 3000)); return false; });
  expect(most).toBeLessThan(50);
});

test("altitude hold follows the altimeter: a new setting moves the aircraft, without a jump", async () => {
  const f = await begin(), s = f.session;
  f.press("AP", "ALT");
  f.run(5);
  const before = s.state.truth.altitude;
  s.sixPack.setAltimeter(29.82); // reads about 93 ft lower
  let fastest = 0;
  f.run(60, () => { fastest = Math.max(fastest, Math.abs(s.state.truth.verticalSpeedFpm)); return false; });
  expect(s.instruments().altitudeFt).toBeCloseTo(3000, -1);
  expect(s.state.truth.altitude - before).toBeGreaterThan(80);
  expect(fastest).toBeLessThan(700);
});

test("roll hold levels a small bank and keeps a larger one, pitch hold keeps the pitch, UP and DN change it", async () => {
  const f = await begin(), s = f.session;
  f.run(4, () => s.instruments().rollDeg > 4, keys("rollRight"));
  f.press("AP");
  expect(s.autopilot.annunciations).toMatchObject({ engaged: true, flightDirector: false, lateral: "ROL", vertical: "PIT", bars: null });
  f.run(15);
  expect(Math.abs(s.instruments().rollDeg)).toBeLessThan(0.5);
  s.autopilot.disconnect();
  f.run(8, () => s.instruments().rollDeg > 14, keys("rollRight"));
  f.press("AP", "UP", "UP");
  const { verticalReference } = s.autopilot.annunciations;
  f.run(20);
  expect(s.instruments().rollDeg).toBeGreaterThan(12);
  expect(s.instruments().rollDeg).toBeLessThan(19);
  expect(Math.abs(s.instruments().pitchDeg - verticalReference!)).toBeLessThan(0.3);
});

test("the trim takes the load off the yoke, so that nothing jerks at the disconnection", async () => {
  const f = await begin(110), s = f.session;
  f.press("AP", "ALT");
  f.speedKt = 75;
  const before = s.controls.current.pitchTrim;
  f.run(70);
  expect(s.controls.current.pitchTrim - before).toBeGreaterThan(0.1);
  expect(Math.abs(s.controls.current.yokePitch)).toBeLessThan(0.05);
  s.autopilot.disconnect();
  expect(s.autopilot.disconnects).toBe(1);
  const { pitchDeg } = s.instruments();
  f.run(5);
  expect(Math.abs(s.instruments().pitchDeg - pitchDeg)).toBeLessThan(2.5);
  expect(s.controls.current.yokePitch).toBe(0);
});

test("the pilot is stronger than the servos, the trim works against the pilot, and the autopilot takes the yoke back", async () => {
  const f = await begin(), s = f.session;
  f.press("AP", "ALT");
  f.run(5);
  const trim = s.controls.current.pitchTrim;
  s.controls.stick = { pitch: 0.4, roll: 0 };
  f.run(8, () => s.instruments().pitchDeg > 12);
  expect(s.instruments().pitchDeg).toBeGreaterThan(5);
  expect(s.controls.current.yokePitch).toBeCloseTo(stickCurve(0.4), 6);
  expect(s.controls.current.pitchTrim).toBeLessThan(trim - 0.01);
  expect(s.autopilot.engaged).toBe(true);
  s.controls.stick = null;
  f.run(90);
  expect(Math.abs(s.instruments().altitudeFt - 3000)).toBeLessThan(10);
});

test("control wheel steering: the pilot flies, and the references follow", async () => {
  const f = await begin(), s = f.session, ap = s.autopilot;
  f.press("AP", "FD", "ALT");
  f.run(5);
  s.controls.stick = { pitch: 0.2, roll: 0 };
  f.run(5, undefined, keys("controlWheelSteering"));
  expect(ap.annunciations).toMatchObject({ engaged: true, steering: true, bars: null });
  f.run(3, undefined, keys("controlWheelSteering", "trimNoseUp")); // trims without a disconnection
  expect(ap.engaged).toBe(true);
  s.controls.stick = null;
  f.run(0.02);
  const { altitudeFt } = s.instruments();
  expect(altitudeFt).toBeGreaterThan(3040);
  f.run(60);
  expect(Math.abs(s.instruments().altitudeFt - altitudeFt)).toBeLessThan(10);
  expect(ap.annunciations).toMatchObject({ engaged: true, steering: false, vertical: "ALT" });
});

test("the trim switch and extreme attitudes disconnect, and each disconnection counts once", async () => {
  const f = await begin(), s = f.session, ap = s.autopilot;
  f.press("AP", "FD", "HDG");
  f.run(1, undefined, keys("trimNoseUp"));
  expect(ap.annunciations).toMatchObject({ engaged: false, flightDirector: true, lateral: "HDG" });
  expect(ap.disconnects).toBe(1);
  ap.disconnect();
  expect(ap.disconnects).toBe(1);
  f.press("AP");
  f.run(20, () => !ap.engaged, keys("rollRight"));
  expect(ap.disconnects).toBe(2);
  expect(Math.abs(s.instruments().rollDeg)).toBeGreaterThan(59);
  f.press("AP"); // refused in this attitude
  expect(ap.engaged).toBe(false);
});

test("flown by hand on the flight director bars, the aircraft captures the heading and the altitude", async () => {
  const f = await begin(), s = f.session, ap = s.autopilot;
  ap.setHeadingBug(60);
  f.press("HDG");
  ap.selectAltitude(3500);
  f.verticalSpeed(500);
  expect(ap.annunciations).toMatchObject({ engaged: false, flightDirector: true, lateral: "HDG", vertical: "VS" });
  let before = s.instruments();
  f.run(150, () => {
    const r = s.instruments(), { bars } = ap.annunciations;
    const rate = { pitch: (r.pitchDeg - before.pitchDeg) * 120, roll: (r.rollDeg - before.rollDeg) * 120 };
    before = r;
    s.controls.stick = { pitch: 0.15 * (bars!.pitchDeg - r.pitchDeg) - 0.08 * rate.pitch + 0.0001, roll: 0.1 * (bars!.rollDeg - r.rollDeg) - 0.03 * rate.roll };
    return false;
  });
  expect(Math.abs(angleDifference(degMag(60), s.instruments().headingIndicated))).toBeLessThan(3);
  expect(Math.abs(s.instruments().altitudeFt - 3500)).toBeLessThan(40);
  expect(ap.annunciations.vertical).toBe("ALT");
});

test("another frequency or receiver drops the course modes, as the course is no longer the same", async () => {
  const f = await begin(), s = f.session, ap = s.autopilot;
  f.press("AP", "HDG", "NAV");
  f.run(0.1);
  expect(ap.annunciations).toMatchObject({ lateral: "HDG", lateralArmed: "NAV" });
  s.radios.source = "nav2";
  f.run(0.1);
  expect(ap.annunciations).toMatchObject({ engaged: true, lateral: "HDG", lateralArmed: null });
});

test.each([["GFK", 360, wind(270, 20)], ["GFK", 170, wind(270, 25)], ["GFK", 250, wind(340, 35)], ["FAR", 330, wind(240, 15, "light")]] as const)(
  "VOR %s, course %i: intercepts, crosses the station and leaves on the course without oscillation", async (ident, course, weather) => {
    const v = await flyVor(nav, ident, course, weather), calm = weather.turbulence === "none";
    expect(v.captured).toBe(true);
    expect(v.overshootNmi).toBeLessThan(weather.windKt! > 30 ? 0.5 : 0.25);
    expect(v.trackedNmi).toBeLessThan(calm ? 0.05 : 0.1);
    expect(v.nearBankDeg).toBeLessThan(calm ? 3 : 15);
  });

test.each([["calm", wind(0, 0)], ["crosswind", wind(270, 15)], ["moderate turbulence", wind(240, 15, "moderate")]] as const)(
  "back course to KGFK 17R in %s", async (name, weather) => {
    const b = await flyBackCourse(nav, weather);
    expect(b.captured).toBe(true);
    // The antenna stands where the approach leads, so the beam gets very narrow: full scale is 390 ft at the stepdown fix.
    expect(b.toStepdown.max).toBeLessThan(name === "moderate turbulence" ? 0.75 : 1 / 3);
    if (name !== "moderate turbulence") expect(b.toMissed.max).toBeLessThan(1 / 3);
    expect(Math.abs(b.altitudeFt - 1300)).toBeLessThan(name === "moderate turbulence" ? 50 : 10);
    expect(b.glideslopeCaptured).toBe(false);
  });

