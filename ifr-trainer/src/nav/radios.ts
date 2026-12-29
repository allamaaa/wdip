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
export interface RadioSettings { readonly nav1: NavSettings; readonly nav2: NavSettings; readonly com: Tuned; readonly source: NavName }
export type NavName = "nav1" | "nav2";

/** What the course indicator shows, and all that the autopilot will know. */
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

export class NavReceiver {
  #settings: NavSettings;
  readonly #stations: Stations;
  #reading: NavReading = {
    receiving: null, lateral: 0, vertical: 0, toFrom: null, navFlag: true, glideslopeFlag: true, ident: null, dmeIdent: null, dmeNmi: null,
  };

  constructor(settings: NavSettings, stations: Stations) {
    this.#settings = settings;
    this.#stations = stations;
  }

  get settings(): NavSettings { return this.#settings; }
  get reading(): NavReading { return this.#reading; }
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

    let lateral = 0, toFrom: NavReading["toFrom"] = null;
    if (loc) lateral = loc.signal;
    else if (vor) {
      const from = (vor.signal.radial - obs) * DEG;
      if (Math.abs(Math.cos(from)) > Math.sin(ABEAM_DEG * DEG)) toFrom = Math.cos(from) > 0 ? "from" : "to";
      lateral = -Math.asin(Math.sin(from)) / DEG / VOR_FULL_SCALE_DEG;
    }
    this.#reading = {
      receiving: loc ? "localizer" : vor ? "vor" : null,
      lateral: follow(this.#reading.lateral, limit(lateral), dtSec),
      vertical: follow(this.#reading.vertical, limit(glideslope?.signal ?? 0), dtSec),
      toFrom, navFlag: !loc && !vor, glideslopeFlag: !glideslope,
      ident: (loc ?? vor)?.station.ident ?? null, dmeIdent: dme?.station.ident ?? null, dmeNmi: dme?.signal ?? null,
    };
  }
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
  /** Tunes, but does nothing yet. */
  com: Tuned;
  /** The receiver that drives the DME display, and the autopilot of Milestone 4. */
  source: NavName;
  readonly #stations: Stations;
  #marker: MarkerType | null = null;
  #markerSec = 0;

  constructor(settings: RadioSettings, stations: Stations) {
    this.nav1 = new NavReceiver(settings.nav1, stations);
    this.nav2 = new NavReceiver(settings.nav2, stations);
    this.com = settings.com;
    this.source = settings.source;
    this.#stations = stations;
  }

  get settings(): RadioSettings {
    return { nav1: this.nav1.settings, nav2: this.nav2.settings, com: this.com, source: this.source };
  }

  update(antenna: Antenna, dtSec: number): void {
    this.nav1.update(antenna, dtSec);
    this.nav2.update(antenna, dtSec);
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
