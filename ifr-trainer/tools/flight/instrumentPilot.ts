/**
 * Flies an ILS as a person does: it sees only the panel, and moves only the joystick, the rudder buttons and the throttle. The true position
 * is used only to measure, at the end, how well the instruments led the aircraft to the runway.
 */
import { approachStart, startRadios } from "../../src/nav/start.ts";
import { buildStations, courseFrame, type MarkerType } from "../../src/nav/stations.ts";
import { requireValue, type NavData } from "../../src/navdata/index.ts";
import { variationModel } from "../../src/navdata/variation.ts";
import { STEP_SEC, type Weather } from "../../src/sim/flightModel.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session, type Status } from "../../src/sim/session.ts";
import { angleDifference, DEG, degMag } from "../../src/units/angles.ts";
import { aircraft, CALM, runtime } from "./flight.ts";

const APPROACH_KT = 90;
/** Decision height of a Category I approach. */
const DECISION_HEIGHT_FT = 200;

/** Deflections in fractions of full scale. */
export interface Tracking { readonly max: number; readonly rms: number }
export interface IlsFlight {
  readonly status: Status;
  readonly seconds: number;
  /** From the start of the descent to the decision height. */
  readonly localizer: Tracking;
  readonly glideslope: Tracking;
  readonly airspeedErrorKt: number;
  readonly marker: { readonly type: MarkerType; readonly seconds: number; readonly dmeNmi: number | null; readonly altitudeFt: number } | null;
  /** True position at the decision height: beside the centerline, before the threshold, and above the straight glide path. */
  readonly rightFt: number;
  readonly beforeFt: number;
  readonly abovePathFt: number;
}

const limit = (v: number, most = 1): number => Math.min(most, Math.max(-most, v));
const pedals = { left: new Set<Action>(["rudderLeft"]), right: new Set<Action>(["rudderRight"]), none: new Set<Action>() };

export class Tracker {
  #max = 0;
  #squares = 0;
  #count = 0;
  add(v: number): void { this.#max = Math.max(this.#max, Math.abs(v)); this.#squares += v * v; this.#count++; }
  get result(): Tracking { return { max: this.#max, rms: Math.sqrt(this.#squares / Math.max(1, this.#count)) }; }
}

export async function flyIls(nav: NavData, runwayEnd: string, weather: Partial<Weather> = {}, seed = 1): Promise<IlsFlight> {
  const stations = buildStations(nav), start = approachStart(nav, runwayEnd);
  const airport = [...nav.airports.values()].find((a) => a.localizers.some((l) => l.runwayEnd === runwayEnd));
  const facility = airport?.localizers.find((l) => l.runwayEnd === runwayEnd), end = airport?.runways.flatMap((r) => r.ends).find((e) => e.key === runwayEnd);
  if (!start || !facility || !end) throw new Error(`${runwayEnd} has no ILS approach`);
  const fieldFt = requireValue(end.thresholdElevationFtMsl, "threshold elevation"), course = requireValue(facility.courseMag, "course");
  const s = await Session.begin(runtime, aircraft, {
    kind: "air", position: start.position, headingTrue: start.courseTrue, groundElevation: fieldFt, altitude: start.altitude, calibratedKt: APPROACH_KT + 10,
  }, { ...CALM, ...weather }, { variationAt: variationModel(nav.waypoints), stations }, startRadios(stations, start.position, facility.ident), seed);

  const localizer = new Tracker(), glideslope = new Tracker(), beam: { dme: number | null; altitude: number }[] = [];
  let r = s.instruments(), n = s.radios.nav1.reading, markerType: MarkerType | null = null;
  const levelFt = r.altitudeFt;
  let descending = false, windCorrection = 0, needleRate = 0, pitchRate = 0, rollRate = 0, seconds = 0, airspeedError = 0;
  /** The average position of the ball. Following every swing in turbulence would put the aircraft into a slip. */
  let ball = 0;
  let steadyPitch = r.pitchDeg, steadyThrottle = s.controls.current.throttle;

  while (s.status === "running" && r.altitudeFt > fieldFt + DECISION_HEIGHT_FT && seconds < 900) {
    // The needles show angles. With a rough distance, from the height on a 3-degree path, they give feet.
    const farNmi = limit((r.altitudeFt - fieldFt) / 318 + 1, 9);
    // Turn toward the needle, slow down the turn as the needle moves, and learn how much wind correction holds it still.
    windCorrection = limit(windCorrection + n.lateral * farNmi * 0.13 * STEP_SEC, 25);
    const heading = degMag(course + windCorrection + limit((n.lateral * 4 + needleRate * 14) * farNmi, 25));
    const bank = limit(angleDifference(heading, r.headingIndicated) * 1.2, 15);
    // Hold the altitude until the glideslope needle comes down to the center, then follow it.
    descending ||= !n.glideslopeFlag && n.vertical < 0.15;
    const wantedFpm = descending ? -5 * APPROACH_KT + limit(n.vertical * farNmi * 700, 600) : limit((levelFt - r.altitudeFt) * 6, 400);
    const fpmError = limit(wantedFpm - r.verticalSpeedFpm, 500);
    steadyPitch = limit(steadyPitch + fpmError * 0.0012 * STEP_SEC, 12);
    const pitch = limit(steadyPitch + fpmError * 0.008, 12);
    const slow = APPROACH_KT - r.airspeedKt;
    steadyThrottle = limit(Math.max(0, steadyThrottle + slow * 0.004 * STEP_SEC));
    s.controls.set({ throttle: limit(Math.max(0, steadyThrottle + slow * 0.02)) });
    s.controls.stick = {
      pitch: limit(0.09 * (pitch - r.pitchDeg) - 0.06 * pitchRate), roll: limit(0.09 * (bank - r.rollDeg) - 0.03 * rollRate),
    };

    const before = r, needleBefore = n.lateral;
    ball += (r.ballDeg - ball) * (STEP_SEC / 2);
    s.step(ball > 3 ? pedals.right : ball < -3 ? pedals.left : pedals.none);
    seconds += STEP_SEC;
    r = s.instruments();
    n = s.radios.nav1.reading;
    pitchRate = (r.pitchDeg - before.pitchDeg) / STEP_SEC;
    rollRate = (r.rollDeg - before.rollDeg) / STEP_SEC;
    needleRate += (n.lateral - needleBefore) - needleRate * STEP_SEC; // smoothed over one second
    if (s.radios.marker) {
      markerType = s.radios.marker;
      beam.push({ dme: s.radios.dmeNmi, altitude: r.altitudeFt });
    }
    if (descending) {
      localizer.add(n.navFlag ? 1 : n.lateral);
      glideslope.add(n.glideslopeFlag ? 1 : n.vertical);
      airspeedError = Math.max(airspeedError, Math.abs(r.airspeedKt - APPROACH_KT));
    }
  }

  const { truth } = s.state, loc = stations.locs.find((l) => l.ident === facility.ident)!, g = loc.glideslope!, middle = beam[Math.floor(beam.length / 2)];
  const at = courseFrame(loc, loc.courseTrue, truth.position, truth.altitude), threshold = courseFrame(loc, loc.courseTrue, requireValue(end.landingThreshold, "threshold"), fieldFt);
  s.end();
  return {
    status: s.status, seconds, localizer: localizer.result, glideslope: glideslope.result, airspeedErrorKt: airspeedError,
    marker: markerType && middle ? { type: markerType, seconds: beam.length * STEP_SEC, dmeNmi: middle.dme, altitudeFt: middle.altitude } : null,
    rightFt: at.right - threshold.right, beforeFt: at.back - threshold.back,
    abovePathFt: truth.altitude - g.origin - Math.tan(g.angleDeg * DEG) * (at.back - g.beforeLocalizer),
  };
}
