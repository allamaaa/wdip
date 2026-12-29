/** The computer alone, fed with invented readings: it can know nothing else. */
import { describe, expect, test } from "vitest";
import { Autopilot, type AutopilotInputs } from "../../src/autopilot/autopilot.ts";
import { altitudeText, headingText, parseAltitude, parseHeading } from "../../src/autopilot/selectors.ts";
import type { NavReading } from "../../src/nav/radios.ts";
import { degMag } from "../../src/units/angles.ts";

const DT = 1 / 120;
const LOCALIZER: NavReading = {
  receiving: "localizer", lateral: 0, vertical: 0, toFrom: null, navFlag: false, glideslopeFlag: false, ident: "IGFK", dmeIdent: "IGFK", dmeNmi: 8,
};
const SILENCE: NavReading = { ...LOCALIZER, receiving: null, navFlag: true, glideslopeFlag: true, ident: null, dmeIdent: null, dmeNmi: null };
type Change = Partial<AutopilotInputs["instruments"]> & { nav?: Partial<NavReading>; station?: string; course?: number };

/** A computer on a bench: the readings stay as they are set, and nothing flies. */
function bench(start: Change = {}) {
  const instruments = { pitchDeg: 2, rollDeg: 0, headingIndicated: degMag(354), turnRateDegSec: 0, altitudeFt: 2600, altimeterSettingInHg: 29.92, verticalSpeedFpm: 0 };
  let now: AutopilotInputs = { instruments: instruments as AutopilotInputs["instruments"], nav: LOCALIZER, course: degMag(354), station: "nav1 109100" };
  const set = ({ nav, station, course, ...rest }: Change): void => {
    now = { instruments: { ...now.instruments, ...rest }, nav: { ...now.nav, ...nav }, course: course === undefined ? now.course : degMag(course), station: station ?? now.station };
  };
  set(start);
  const ap = new Autopilot(now), yoke = { yokePitch: 0, yokeRoll: 0, pitchTrim: 0 };
  const feed = (seconds: number, change: Change = {}, steering = false) => {
    set(change);
    let servos = null;
    for (let i = 0; i < Math.max(1, Math.round(seconds / DT)); i++) servos = ap.update(now, yoke, steering, DT);
    return servos;
  };
  return { ap, feed };
}

describe("modes", () => {
  test("AP alone holds pitch and bank, FD adds the bars, and a mode button switches the flight director on", () => {
    const { ap, feed } = bench();
    expect(ap.annunciations).toMatchObject({ engaged: false, flightDirector: false, lateral: null, vertical: null, bars: null, verticalReference: null });
    ap.press("UP");
    expect(ap.annunciations.lateral).toBeNull();
    ap.press("AP");
    expect(ap.annunciations).toMatchObject({ engaged: true, flightDirector: false, lateral: "ROL", vertical: "PIT", verticalReference: 2, bars: null });
    ap.press("FD");
    feed(0.1);
    expect(ap.annunciations.bars).toEqual({ pitchDeg: expect.closeTo(2, 3), rollDeg: expect.closeTo(0, 3) });
    ap.press("AP");
    expect(ap.annunciations).toMatchObject({ engaged: false, flightDirector: true, lateral: "ROL" });
    ap.press("FD");
    expect(ap.annunciations.lateral).toBeNull();
    ap.press("HDG");
    expect(ap.annunciations).toMatchObject({ engaged: false, flightDirector: true, lateral: "HDG", vertical: "PIT" });
    expect(feed(1)).toBeNull(); // the bars move nothing
  });

  test("pressing an active or armed mode again releases it", () => {
    const { ap } = bench({ nav: { lateral: 1 } });
    ap.press("AP");
    for (const [button, active] of [["HDG", "HDG"], ["HDG", "ROL"]] as const) { ap.press(button); expect(ap.annunciations.lateral).toBe(active); }
    for (const [button, active] of [["ALT", "ALT"], ["ALT", "PIT"], ["VS", "VS"], ["VS", "PIT"]] as const) { ap.press(button); expect(ap.annunciations.vertical).toBe(active); }
    ap.press("HDG");
    for (const [button, armed] of [["NAV", "NAV"], ["APR", "APR"], ["BC", "BC"], ["BC", null], ["NAV", "NAV"], ["HDG", null]] as const) {
      ap.press(button);
      expect(ap.annunciations.lateralArmed).toBe(armed);
    }
  });

  test("UP and DN change the reference of the active mode, within its limits", () => {
    const { ap } = bench();
    ap.press("AP");
    ap.press("UP");
    expect(ap.annunciations.verticalReference).toBe(3);
    ap.press("ALT");
    ap.press("DN");
    expect(ap.annunciations.verticalReference).toBe(2580);
    ap.press("VS");
    for (let i = 0; i < 30; i++) ap.press("DN");
    expect(ap.annunciations).toMatchObject({ vertical: "VS", verticalReference: -1500 });
  });

  test("selecting an altitude arms its capture, except the one that is being held", () => {
    const { ap } = bench();
    ap.selectAltitude(4000);
    expect(ap.annunciations.altitudeArmed).toBe(false); // everything is off
    ap.press("AP");
    ap.press("ALT");
    ap.selectAltitude(4000);
    expect(ap.annunciations).toMatchObject({ vertical: "ALT", altitudeArmed: true });
    ap.selectAltitude(2600);
    expect(ap.annunciations.altitudeArmed).toBe(false);
    ap.selectAltitude(99999);
    expect(ap.selectedAltitude).toBe(20000);
  });

  test("a new selection during the capture releases it, and the new altitude is armed", () => {
    const { ap, feed } = bench();
    ap.press("AP");
    ap.press("VS");
    ap.selectAltitude(2700);
    for (let ft = 2600; ft < 2660; ft += 0.1) feed(DT, { altitudeFt: ft, verticalSpeedFpm: 720 });
    expect(ap.annunciations).toMatchObject({ vertical: "ALTS", altitudeArmed: false });
    ap.selectAltitude(5000);
    expect(ap.annunciations).toMatchObject({ vertical: "PIT", altitudeArmed: true });
  });
});

describe("approach", () => {
  const onLocalizer = () => {
    const b = bench({ nav: { vertical: 1 } });
    for (const button of ["AP", "ALT", "APR"] as const) b.ap.press(button);
    b.feed(1);
    return b;
  };

  test("the glideslope is captured from below when the needle comes to the center", () => {
    const { ap, feed } = onLocalizer();
    expect(ap.annunciations).toMatchObject({ lateral: "APR", lateralArmed: null, vertical: "ALT", glideslopeArmed: true });
    feed(1, { nav: { vertical: 0.2 } });
    expect(ap.annunciations.vertical).toBe("ALT");
    feed(1, { nav: { vertical: 0.09 } });
    expect(ap.annunciations).toMatchObject({ vertical: "GS", glideslopeArmed: false, verticalReference: null });
  });

  test("it is not captured from above, nor without its signal, nor before the localizer", () => {
    const above = bench({ nav: { vertical: -1 } });
    for (const button of ["AP", "ALT", "APR"] as const) above.ap.press(button);
    for (const vertical of [-1, -0.5, -0.05, -0.01]) above.feed(1, { nav: { vertical } });
    expect(above.ap.annunciations).toMatchObject({ lateral: "APR", vertical: "ALT", glideslopeArmed: true });

    const flagged = onLocalizer();
    flagged.feed(1, { nav: { vertical: 0, glideslopeFlag: true } });
    expect(flagged.ap.annunciations.vertical).toBe("ALT");

    const beside = bench({ nav: { lateral: 1, vertical: 1 }, headingIndicated: degMag(320) });
    for (const button of ["AP", "HDG", "ALT", "APR"] as const) beside.ap.press(button);
    beside.feed(1);
    beside.feed(1, { nav: { vertical: 0 } });
    expect(beside.ap.annunciations).toMatchObject({ lateral: "HDG", lateralArmed: "APR", vertical: "ALT" });
  });

  test("glideslope flag: pitch hold after a second. NAV flag: the course is annunciated as lost, and comes back", () => {
    const { ap, feed } = onLocalizer();
    feed(1, { nav: { vertical: 0 } });
    feed(0.5, { nav: { glideslopeFlag: true } });
    expect(ap.annunciations.vertical).toBe("GS");
    feed(1);
    expect(ap.annunciations.vertical).toBe("PIT");
    feed(1, { nav: SILENCE });
    expect(ap.annunciations).toMatchObject({ lateral: "APR", signalLost: true });
    feed(1, { nav: LOCALIZER });
    expect(ap.annunciations.signalLost).toBe(false);
  });

  test("another frequency or receiver releases the course and glideslope modes and levels the wings", () => {
    const { ap, feed } = onLocalizer();
    feed(1, { nav: { vertical: 0 } });
    feed(0.1, { station: "nav2 114300" });
    expect(ap.annunciations).toMatchObject({ engaged: true, lateral: "ROL", vertical: "PIT", lateralArmed: null, glideslopeArmed: false });
  });

  test("leaving approach mode leaves the glideslope", () => {
    const { ap, feed } = onLocalizer();
    feed(1, { nav: { vertical: 0 } });
    ap.press("HDG");
    expect(ap.annunciations).toMatchObject({ lateral: "HDG", vertical: "PIT" });
  });

  test("a course cannot be captured without a signal, nor a back course on a VOR", () => {
    const silent = bench({ nav: SILENCE });
    for (const button of ["AP", "HDG", "NAV"] as const) silent.ap.press(button);
    silent.feed(2);
    expect(silent.ap.annunciations).toMatchObject({ lateral: "HDG", lateralArmed: "NAV", signalLost: false });
    const vor = bench({ nav: { receiving: "vor", toFrom: "to", glideslopeFlag: true } });
    for (const button of ["AP", "HDG", "BC"] as const) vor.ap.press(button);
    vor.feed(2);
    expect(vor.ap.annunciations).toMatchObject({ lateral: "HDG", lateralArmed: "BC", glideslopeArmed: false });
  });
});

describe("it believes its instruments, right or wrong", () => {
  test("a tumbling attitude gyro is flown back to level, whatever the aircraft does", () => {
    const { ap, feed } = bench();
    ap.press("AP");
    feed(1);
    expect(Math.abs(feed(1, { rollDeg: 0 })!.yokeRoll)).toBeLessThan(0.01);
    expect(feed(2, { rollDeg: 12 })!.yokeRoll).toBeLessThan(-0.3);
    expect(feed(2, { rollDeg: 0, pitchDeg: -4 })!.yokePitch).toBeGreaterThan(0.2);
    feed(1, { pitchDeg: 2, rollDeg: 61 });
    expect(ap.annunciations.engaged).toBe(false);
    expect(ap.disconnects).toBe(1);
  });

  test("a drifting heading indicator turns the aircraft, and a frozen altimeter looks like a perfect altitude", () => {
    const { ap, feed } = bench();
    for (const button of ["AP", "FD", "HDG", "ALT"] as const) ap.press(button);
    feed(5, { headingIndicated: degMag(350) });
    expect(ap.annunciations.bars!.rollDeg).toBeCloseTo(5.2, 1);
    const { pitchDeg } = ap.annunciations.bars!;
    feed(20);
    expect(ap.annunciations.bars!.pitchDeg).toBeCloseTo(pitchDeg, 1);
  });

  test("after a power failure of the receiver it holds the heading that worked", () => {
    const { ap, feed } = bench();
    for (const button of ["AP", "FD", "NAV"] as const) ap.press(button);
    feed(10);
    feed(10, { nav: SILENCE });
    expect(ap.annunciations).toMatchObject({ lateral: "NAV", signalLost: true });
    expect(Math.abs(ap.annunciations.bars!.rollDeg)).toBeLessThan(0.5);
  });
});

test("the bars point the right way: needle right, bank right; needle up, climb", () => {
  const right = bench({ nav: { lateral: 0.05, vertical: 0.05 } });
  for (const button of ["FD", "NAV"] as const) right.ap.press(button);
  right.feed(3);
  expect(right.ap.annunciations.bars!.rollDeg).toBeGreaterThan(0.5);
  const back = bench({ nav: { lateral: 0.05 }, headingIndicated: degMag(174) });
  for (const button of ["FD", "BC"] as const) back.ap.press(button);
  back.feed(3);
  expect(back.ap.annunciations.lateral).toBe("BC");
  expect(back.ap.annunciations.bars!.rollDeg).toBeLessThan(-0.5); // reversed on the back course
});

test("typed headings and altitudes: only complete and valid entries count", () => {
  expect(["0", "7", "090", " 354 ", "360"].map(parseHeading)).toEqual([0, 7, 90, 354, 360]);
  for (const bad of ["", "361", "-5", "12.5", "north", "3 5", "1e2"]) expect(parseHeading(bad)).toBeNull();
  expect(["0", "2600", "3,000", "12,500", "20000"].map(parseAltitude)).toEqual([0, 2600, 3000, 12500, 20000]);
  for (const bad of ["", "2650", "20100", "2,60", "-100", "3k", "2600.5"]) expect(parseAltitude(bad)).toBeNull();
  expect([0, 7, 359.6, 90].map(headingText)).toEqual(["360", "007", "360", "090"]);
  expect(altitudeText(2600)).toBe("2,600");
});
