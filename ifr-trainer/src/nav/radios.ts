/** The radio stack: two navigation receivers with their course indicators, DME, marker receiver, and a COM radio that only tunes. */
import { DEG, degMag, type DegMag } from "../units/angles.ts";
import type { Kilohertz } from "../units/quantity.ts";
import { dmeSignal, glideslopeSignal, inMarkerBeam, localizerSignal, vorSignal, type Antenna } from "./signals.ts";
import type { MarkerType, Stations } from "./stations.ts";

/** Needles and indicator arms follow the signal with this lag. A choice: no official value was found. */
const NEEDLE_LAG_SEC = 0.4;
/** Ten degrees off a VOR radial is full scale (SPEC.md). */
const VOR_FULL_SCALE_DEG = 10;
/** Within this angle of abeam the station, the TO/FROM indicator shows neither. */
const ABEAM_DEG = 3;

export interface Tuned { readonly active: Kilohertz; readonly standby: Kilohertz }
export interface NavSettings extends Tuned { readonly obs: DegMag }
export interface RadioSettings { readonly nav1: NavSettings; readonly nav2: NavSettings; /** Set on the HSI, which has its own course knob. */ readonly hsiCourse: DegMag; readonly com: Tuned; readonly source: NavName }
export type NavName = "nav1" | "nav2";

/** What the course indicator shows, and all that the autopilot knows of the station. */
export interface NavReading {
  readonly receiving: "vor" | "localizer" | null;
  /** Fraction of full scale, positive to the right. Centered when there is no signal. */
  readonly lateral: number;
  /** Fraction of full scale, positive up. */
  readonly vertical: number;
  readonly toFrom: "to" | "from" | null;
  readonly navFlag: boolean;
  readonly glideslopeFlag: boolean;
  /** Identifiers that can be heard now. */
  readonly ident: string | null;
  readonly dmeIdent: string | null;
  /** Slant distance, or null without a usable DME. */
  readonly dmeNmi: number | null;
}

const follow = (value: number, target: number, dtSec: number): number => target + (value - target) * Math.exp(-dtSec / NEEDLE_LAG_SEC);
const limit = (v: number): number => Math.min(1, Math.max(-1, v));

/** What a receiver gets from the station: the deflection of a localizer, or the radial of a VOR. */
type Received = { readonly localizer: number } | { readonly radial: DegMag } | null;
/** The needle for a course that is set on an indicator. A localizer has only one course, and the knob does not change its needle. */
function deviation(received: Received, course: DegMag): Pick<NavReading, "lateral" | "toFrom"> {
  if (!received) return { lateral: 0, toFrom: null };
  if ("localizer" in received) return { lateral: received.localizer, toFrom: null };
  const from = (received.radial - course) * DEG;
  return {
    lateral: -Math.asin(Math.sin(from)) / DEG / VOR_FULL_SCALE_DEG,
    toFrom: Math.abs(Math.cos(from)) > Math.sin(ABEAM_DEG * DEG) ? (Math.cos(from) > 0 ? "from" : "to") : null,
  };
}

export class NavReceiver {
  #settings: NavSettings;
  readonly #stations: Stations;
  #received: Received = null;
  #reading: NavReading = {
    receiving: null, lateral: 0, vertical: 0, toFrom: null, navFlag: true, glideslopeFlag: true, ident: null, dmeIdent: null, dmeNmi: null,
  };

  constructor(settings: NavSettings, stations: Stations) {
    this.#settings = settings;
    this.#stations = stations;
  }

  get settings(): NavSettings { return this.#settings; }
  get reading(): NavReading { return this.#reading; }
  get received(): Received { return this.#received; }
  /** The radial of a VOR on which the aircraft is, or null without one. */
  get radial(): DegMag | null { return this.#received && "radial" in this.#received ? this.#received.radial : null; }
  set(change: Partial<NavSettings>): void { this.#settings = { ...this.#settings, ...change }; }
  swap(): void { this.set({ active: this.#settings.standby, standby: this.#settings.active }); }
  turnObs(degrees: number): void { this.set({ obs: degMag(this.#settings.obs + degrees) }); }

  update(antenna: Antenna, dtSec: number): void {
    const { active, obs } = this.#settings, { vors, locs, dmes } = this.#stations;
    /** The first station on the frequency that is in range. Within the region no two on one frequency overlap. */
    const hear = <S extends { frequency: Kilohertz }, R>(list: readonly S[], signal: (s: S, a: Antenna) => R | null): { station: S; signal: R } | null => {
      for (const station of list) {
        if (station.frequency !== active) continue;
        const received = signal(station, antenna);
        if (received !== null) return { station, signal: received };
      }
      return null;
    };
    const loc = hear(locs, localizerSignal), vor = hear(vors, vorSignal), dme = hear(dmes, dmeSignal);
    // The glideslope has its own transmitter and receiver, so it can work without the localizer.
    const glideslope = hear(locs, glideslopeSignal);

    this.#received = loc ? { localizer: loc.signal } : vor ? { radial: vor.signal.radial } : null;
    const { lateral, toFrom } = deviation(this.#received, obs);
    this.#reading = {
      receiving: loc ? "localizer" : vor ? "vor" : null,
      lateral: follow(this.#reading.lateral, limit(lateral), dtSec),
      vertical: follow(this.#reading.vertical, limit(glideslope?.signal ?? 0), dtSec),
      toFrom, navFlag: !loc && !vor, glideslopeFlag: !glideslope,
      ident: (loc ?? vor)?.station.ident ?? null, dmeIdent: dme?.station.ident ?? null, dmeNmi: dme?.signal ?? null,
    };
  }
}

/** The course arrow and the deviation bar of the HSI. It is driven by the receiver NAV 1, like the NAV 1 gauge, but has its own course. */
export class HsiIndicator {
  course: DegMag;
  readonly #receiver: NavReceiver;
  #lateral = 0;

  constructor(course: DegMag, receiver: NavReceiver) {
    this.course = course;
    this.#receiver = receiver;
  }
  turnCourse(degrees: number): void { this.course = degMag(this.course + degrees); }
  /** To be called after the receiver has been updated. */
  update(dtSec: number): void { this.#lateral = follow(this.#lateral, limit(deviation(this.#receiver.received, this.course).lateral), dtSec); }
  get reading(): NavReading { return { ...this.#receiver.reading, lateral: this.#lateral, toFrom: deviation(this.#receiver.received, this.course).toFrom }; }
}

/** Keying of the marker lights: FAA Order 8200.1D, chapter 15. Pairs of seconds on and off. */
export const MARKER_KEYING: Readonly<Record<MarkerType, readonly number[]>> = {
  OM: [0.375, 0.125], // two dashes a second
  MM: [60 / 95 / 6, 60 / 95 / 6, 60 / 95 / 2, 60 / 95 / 6], // dot and dash, 95 pairs a minute
  IM: [1 / 12, 1 / 12], // six dots a second
};

export function markerLit(type: MarkerType, timeSec: number): boolean {
  const pattern = MARKER_KEYING[type];
  let t = timeSec % pattern.reduce((sum, s) => sum + s, 0);
  for (const [i, length] of pattern.entries()) {
    if (t < length) return i % 2 === 0;
    t -= length;
  }
  return false;
}

export class Radios {
  readonly nav1: NavReceiver;
  readonly nav2: NavReceiver;
  readonly hsi: HsiIndicator;
  /** Tunes, but does nothing yet. */
  com: Tuned;
  /** The receiver that drives the DME display, and the autopilot. */
  source: NavName;
  readonly #stations: Stations;
  #marker: MarkerType | null = null;
  #markerSec = 0;

  constructor(settings: RadioSettings, stations: Stations) {
    this.nav1 = new NavReceiver(settings.nav1, stations);
    this.nav2 = new NavReceiver(settings.nav2, stations);
    this.hsi = new HsiIndicator(settings.hsiCourse, this.nav1);
    this.com = settings.com;
    this.source = settings.source;
    this.#stations = stations;
  }

  get settings(): RadioSettings {
    return { nav1: this.nav1.settings, nav2: this.nav2.settings, hsiCourse: this.hsi.course, com: this.com, source: this.source };
  }

  update(antenna: Antenna, dtSec: number): void {
    this.nav1.update(antenna, dtSec);
    this.nav2.update(antenna, dtSec);
    this.hsi.update(dtSec);
    const marker = this.#stations.markers.find((m) => inMarkerBeam(m, antenna))?.type ?? null;
    this.#markerSec = marker !== null && marker === this.#marker ? this.#markerSec + dtSec : 0;
    this.#marker = marker;
  }

  /** Slant distance to the station of the selected receiver. */
  get dmeNmi(): number | null { return this[this.source].reading.dmeNmi; }
  /** The marker beacon whose beam the aircraft is in. */
  get marker(): MarkerType | null { return this.#marker; }
  /** The marker light that is lit at this moment. It flashes in the code of the marker. */
  get markerLight(): MarkerType | null { return this.#marker && markerLit(this.#marker, this.#markerSec) ? this.#marker : null; }
}
