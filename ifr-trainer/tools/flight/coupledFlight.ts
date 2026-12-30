/**
 * Flies with the autopilot. The test presses the buttons and sets the knobs on the panel, and works the throttle to hold a speed, as a pilot
 * does. The true position is used only to place the aircraft at the start and to measure at the end.
 */
import type { AutopilotButton } from "../../src/autopilot/autopilot.ts";
import { geodesicDirect } from "../../src/geo/geodesy.ts";
import { isFitted, STANDARD, type Panel } from "../../src/instruments/panel.ts";
import type { NavReading } from "../../src/nav/radios.ts";
import { approachStart, startRadios } from "../../src/nav/start.ts";
import { buildStations, courseFrame } from "../../src/nav/stations.ts";
import { requireValue, type NavData } from "../../src/navdata/index.ts";
import { STEP_SEC, type Weather } from "../../src/sim/flightModel.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session, type FlightStart, type Status } from "../../src/sim/session.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { DEG, degMag, degTrue, type DegMag } from "../../src/units/angles.ts";
import { feetMsl, METERS_PER_FOOT, METERS_PER_NAUTICAL_MILE, meters } from "../../src/units/quantity.ts";
import { aircraft, CALM, ground, runtime } from "./flight.ts";
import { Tracker, type Tracking } from "./instrumentPilot.ts";

const limit = (v: number, most: number, least = -most): number => Math.min(most, Math.max(least, v));
const FEET_PER_NMI = METERS_PER_NAUTICAL_MILE / METERS_PER_FOOT;
const NOTHING_HELD: ReadonlySet<Action> = new Set();

/** A flight whose throttle holds an indicated airspeed. */
export class CoupledFlight {
  readonly session: Session;
  speedKt: number;
  #throttle: number;
  seconds = 0;

  private constructor(session: Session, speedKt: number) {
    this.session = session;
    this.speedKt = speedKt;
    this.#throttle = session.controls.current.throttle;
  }

  static async begin(nav: NavData, start: Omit<Extract<FlightStart, { kind: "air" }>, "kind">, localizer: string | null, weather: Partial<Weather> = {}, seed = 1, panel: Panel = STANDARD): Promise<CoupledFlight> {
    const world = buildWorld(nav, ground), { stations } = world;
    const radios = startRadios(stations, start.position, localizer);
    return new CoupledFlight(await Session.begin(runtime, aircraft, { kind: "air", ...start }, { ...CALM, ...weather }, world, radios, seed, panel), start.calibratedKt);
  }

  /** Heading and NAV 1 as the pilot reads them, on the HSI if there is one. */
  get heading(): number { const r = this.session.instruments(); return this.#hsi ? r.card.heading : r.headingIndicated; }
  get reading(): NavReading { const { hsi, nav1 } = this.session.radios; return this.#hsi ? hsi.reading : nav1.reading; }
  setCourse(course: DegMag): void { const { hsi, nav1 } = this.session.radios; if (this.#hsi) hsi.course = course; else nav1.set({ obs: course }); }
  get #hsi(): boolean { return isFitted(this.session.panel, "hsi"); }

  press(...buttons: AutopilotButton[]): void { for (const b of buttons) this.session.autopilot.press(b); }

  /** Selects vertical speed mode and presses UP or DN until the panel shows the value. */
  verticalSpeed(fpm: number): void {
    const { autopilot } = this.session, shown = (): number => autopilot.annunciations.verticalReference ?? 0;
    if (autopilot.annunciations.vertical !== "VS") this.press("VS");
    for (let i = 0; i < 40 && shown() !== fpm; i++) this.press(shown() < fpm ? "UP" : "DN");
  }

  /** Runs until `done`, or for a time. Returns whether `done` became true. */
  run(seconds: number, done?: () => boolean, held: ReadonlySet<Action> = NOTHING_HELD): boolean {
    const s = this.session;
    for (let i = 0; i < seconds / STEP_SEC && s.status === "running"; i++) {
      const slow = this.speedKt - s.instruments().airspeedKt;
      this.#throttle = limit(this.#throttle + slow * 0.004 * STEP_SEC, 1, 0);
      s.controls.set({ throttle: limit(this.#throttle + slow * 0.02, 1, 0) });
      s.step(held);
      this.seconds += STEP_SEC;
      if (done?.()) return true;
    }
    return false;
  }
}

export interface CoupledIls {
  readonly status: Status;
  /** Deflections in fractions of full scale, in the height ranges of FAA AC 120-29A, appendix 2, 6.2.1. */
  readonly localizer: Tracking;
  readonly glideslope: Tracking;
  /** The needle passed the center this many times by more than a tenth of full scale, after the localizer was captured. */
  readonly swings: number;
  /** Largest deflection to the far side after the capture. */
  readonly overshoot: number;
  readonly largestBankDeg: number;
  readonly largestAltitudeErrorFt: number;
  /** True position at 200 ft: beside the centerline, and above the straight glide path. */
  readonly rightFt: number;
  readonly abovePathFt: number;
  /** Largest deflections from 200 to 100 ft, below the lowest height at which the autopilot would be used. */
  readonly below: { readonly localizer: number; readonly glideslope: number };
  readonly modes: readonly string[];
}

/** An ILS from a radar vector: 30 degrees off the course, level, 5.5 NM before the final approach fix. */
export async function flyCoupledIls(
  nav: NavData, runwayEnd: string, side: "left" | "right", weather: Partial<Weather> = {}, options: { seed?: number; speedKt?: number; angleDeg?: number; panel?: Panel; log?: (line: string) => void } = {},
): Promise<CoupledIls> {
  const begin = approachStart(nav, runwayEnd), airport = [...nav.airports.values()].find((a) => a.localizers.some((l) => l.runwayEnd === runwayEnd));
  const facility = airport?.localizers.find((l) => l.runwayEnd === runwayEnd), end = airport?.runways.flatMap((r) => r.ends).find((e) => e.key === runwayEnd);
  if (!begin || !facility || !end) throw new Error(`${runwayEnd} has no ILS approach`);
  const fieldFt = requireValue(end.thresholdElevationFtMsl, "threshold elevation"), away = side === "left" ? -1 : 1, angle = options.angleDeg ?? 30;
  const back = geodesicDirect(begin.position, degTrue(begin.courseTrue + 180), meters(2.5 * METERS_PER_NAUTICAL_MILE));
  const position = geodesicDirect(back, degTrue(begin.courseTrue + away * 90), meters(1.2 * METERS_PER_NAUTICAL_MILE));
  const f = await CoupledFlight.begin(nav, {
    position, headingTrue: degTrue(begin.courseTrue - away * angle), altitude: begin.altitude, calibratedKt: options.speedKt ?? 90,
  }, facility.ident, weather, options.seed, options.panel);
  const s = f.session, ap = s.autopilot, modes: string[] = [];
  ap.setHeadingBug(Math.round(f.heading));
  f.press("AP", "FD", "HDG", "ALT", "APR");

  const localizer = new Tracker(), glideslope = new Tracker();
  let largestBankDeg = 0, largestAltitudeErrorFt = 0, overshoot = 0, swings = 0, sideOfNeedle = 0, next = 0;
  const far = away; // The needle points back to the course, so on the far side it has the sign of the start side.
  const watch = (): void => {
    const { lateral, lateralArmed, vertical, glideslopeArmed } = ap.annunciations, mode = `${lateral}${lateralArmed ? `+${lateralArmed}` : ""} ${vertical}${glideslopeArmed ? "+GS" : ""}`;
    if (modes.at(-1) !== mode) modes.push(mode);
    const r = s.instruments(), n = f.reading, height = r.altitudeFt - fieldFt;
    largestBankDeg = Math.max(largestBankDeg, Math.abs(r.rollDeg));
    if (vertical === "ALT") largestAltitudeErrorFt = Math.max(largestAltitudeErrorFt, Math.abs(r.altitudeFt - begin.altitude));
    if (lateral === "APR") {
      overshoot = Math.max(overshoot, n.lateral * far);
      if (Math.abs(n.lateral) > 0.1 && Math.sign(n.lateral) !== sideOfNeedle) { if (sideOfNeedle) swings++; sideOfNeedle = Math.sign(n.lateral); }
      if (height <= 1000) localizer.add(n.navFlag ? 1 : n.lateral);
      if (height <= 700) glideslope.add(n.glideslopeFlag ? 1 : n.vertical);
    }
    if (options.log && f.seconds >= next) {
      next += 10;
      options.log(`${f.seconds.toFixed(0).padStart(4)} ${mode.padEnd(12)} hdg ${f.heading.toFixed(1)} bank ${r.rollDeg.toFixed(1)} alt ${r.altitudeFt.toFixed(0)} vs ${s.state.truth.verticalSpeedFpm.toFixed(0)} kt ${r.airspeedKt.toFixed(0)} loc ${n.lateral.toFixed(3)} gs ${n.vertical.toFixed(3)} dme ${n.dmeNmi?.toFixed(1)}`);
    }
  };
  f.run(900, () => { watch(); return s.instruments().altitudeFt <= fieldFt + 200; });
  const { truth } = s.state, loc = buildStations(nav).locs.find((l) => l.ident === facility.ident)!, g = loc.glideslope!;
  const at = courseFrame(loc, loc.courseTrue, truth.position, truth.altitude), threshold = courseFrame(loc, loc.courseTrue, requireValue(end.landingThreshold, "threshold"), fieldFt);
  const atDecision = { localizer: localizer.result, glideslope: glideslope.result, status: s.status };
  const below = { localizer: 0, glideslope: 0 };
  f.run(30, () => {
    const n = f.reading;
    below.localizer = Math.max(below.localizer, Math.abs(n.lateral));
    below.glideslope = Math.max(below.glideslope, Math.abs(n.vertical));
    return s.instruments().altitudeFt <= fieldFt + 100;
  });
  s.end();
  return {
    ...atDecision, swings, overshoot, largestBankDeg, largestAltitudeErrorFt, below, modes,
    rightFt: at.right - threshold.right, abovePathFt: truth.altitude - g.origin - Math.tan(g.angleDeg * DEG) * (at.back - g.beforeLocalizer),
  };
}

export interface VorFlight {
  readonly captured: boolean;
  /** Largest distance beyond the course after the capture. */
  readonly overshootNmi: number;
  /** Largest distance from the course, from 3 minutes after the capture until 8 NM past the station. */
  readonly trackedNmi: number;
  /** Largest bank within 2 NM of the station. */
  readonly nearBankDeg: number;
}

/** Intercepts a course to a VOR at 45 degrees, 10 NM out, and follows it over the station and 8 NM beyond. */
export async function flyVor(nav: NavData, ident: string, course: number, weather: Partial<Weather> = {}, seed = 3, panel?: Panel): Promise<VorFlight> {
  const vor = buildStations(nav).vors.find((v) => v.ident === ident);
  if (!vor) throw new Error(`no VOR ${ident}`);
  const courseTrue = degTrue(course + vor.declination);
  const back = geodesicDirect(vor.position, degTrue(courseTrue + 180), meters(10 * METERS_PER_NAUTICAL_MILE));
  const f = await CoupledFlight.begin(nav, {
    position: geodesicDirect(back, degTrue(courseTrue + 90), meters(2 * METERS_PER_NAUTICAL_MILE)), headingTrue: degTrue(courseTrue - 45),
    altitude: feetMsl(3000), calibratedKt: 100,
  }, null, weather, seed, panel);
  const s = f.session, ap = s.autopilot;
  s.radios.nav1.set({ active: vor.frequency });
  f.setCourse(degMag(course));
  f.run(1);
  ap.setHeadingBug(f.heading);
  f.press("AP", "HDG", "ALT", "NAV");
  let trackingSec = 0, overshootNmi = 0, trackedNmi = 0, nearBankDeg = 0;
  f.run(1000, () => {
    const { truth } = s.state, at = courseFrame(vor, courseTrue, truth.position, truth.altitude), rightNmi = at.right / FEET_PER_NMI, backNmi = at.back / FEET_PER_NMI;
    if (ap.annunciations.lateral === "NAV") {
      trackingSec += STEP_SEC;
      overshootNmi = Math.max(overshootNmi, -rightNmi);
      if (trackingSec > 180) trackedNmi = Math.max(trackedNmi, Math.abs(rightNmi));
      if (Math.abs(backNmi) < 2) nearBankDeg = Math.max(nearBankDeg, Math.abs(s.instruments().rollDeg));
    }
    return backNmi < -8;
  });
  const captured = trackingSec > 180 && s.status === "running";
  s.end();
  return { captured, overshootNmi, trackedNmi, nearBankDeg };
}

export interface BackCourseFlight {
  readonly captured: boolean;
  /** From half a minute after the capture to the stepdown fix, and from there to the missed approach point, where the beam is only 130 ft wide to each side. */
  readonly toStepdown: Tracking;
  readonly toMissed: Tracking;
  readonly glideslopeCaptured: boolean;
  /** At the missed approach point. */
  readonly altitudeFt: number;
}

/** The charted back course approach to KGFK 17R, with the fixes and altitudes of the procedure: the needle reads in reverse all the way. */
export async function flyBackCourse(nav: NavData, weather: Partial<Weather> = {}, seed = 1, panel?: Panel): Promise<BackCourseFlight> {
  const airport = nav.airports.get("KGFK"), approach = airport?.approaches.find((a) => a.kind === "LOC-BC"), facility = airport?.localizers.find((l) => l.key === approach?.localizer);
  const loc = buildStations(nav).locs.find((l) => l.ident === facility?.ident), [faf, stepdown, missed] = approach?.final ?? [];
  const dme = (leg: typeof faf): number => leg?.navaidFix?.distanceNmi ?? NaN;
  if (!loc || !facility || !faf?.altitude || !stepdown?.altitude || !(dme(faf) > dme(stepdown) && dme(stepdown) > dme(missed))) throw new Error("the back course approach to KGFK 17R is missing");
  const out = geodesicDirect(loc.position, loc.courseTrue, meters(9 * METERS_PER_NAUTICAL_MILE));
  const f = await CoupledFlight.begin(nav, {
    position: geodesicDirect(out, degTrue(loc.courseTrue + 90), meters(METERS_PER_NAUTICAL_MILE)), headingTrue: degTrue(loc.courseTrue + 180 + 30),
    altitude: faf.altitude.ftMsl, calibratedKt: 90,
  }, facility.ident, weather, seed, panel);
  const s = f.session, ap = s.autopilot, toStepdown = new Tracker(), toMissed = new Tracker();
  // The indicator keeps the front course that it has at the start, as a horizontal situation indicator would.
  ap.setHeadingBug(f.heading);
  f.press("AP", "HDG", "ALT", "BC");
  const captured = f.run(300, () => ap.annunciations.lateral === "BC");
  f.run(30);
  let glideslopeCaptured = false, descending = false;
  f.run(400, () => {
    const { reading } = f, distance = reading.dmeNmi ?? Infinity;
    if (!descending && distance <= dme(faf)) {
      descending = true;
      ap.selectAltitude(stepdown.altitude!.ftMsl);
      f.verticalSpeed(-600);
    }
    glideslopeCaptured ||= ap.annunciations.vertical === "GS";
    (distance > dme(stepdown) ? toStepdown : toMissed).add(reading.navFlag ? 1 : reading.lateral);
    return distance <= dme(missed);
  });
  const { altitudeFt } = s.instruments();
  s.end();
  return { captured, toStepdown: toStepdown.result, toMissed: toMissed.result, glideslopeCaptured, altitudeFt };
}
