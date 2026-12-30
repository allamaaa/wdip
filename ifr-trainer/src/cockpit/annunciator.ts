/** What the display and the lamps of the autopilot unit show, for both panels. */
import type { Annunciations, Autopilot, AutopilotButton } from "../autopilot/autopilot.ts";
import { altitudeText, headingText } from "../autopilot/selectors.ts";

/** A disconnection stays on the display this long. */
const DISCONNECT_NOTICE_MS = 5000;

const signed = (v: number): string => (v > 0 ? `+${v}` : String(v).replace("-", "\u2212"));

export interface ModeWords { readonly system: string; readonly roll: string; readonly rollArmed: string; readonly pitch: string; readonly pitchArmed: string }
/** Active modes and armed modes in words. */
export function modeText(a: Annunciations, headingBug: number, selectedAltitude: number): ModeWords {
  const reference = a.verticalReference ?? 0;
  const pitch = { PIT: `PIT ${signed(Math.round(reference) + 0)}\u00B0`, VS: `VS ${signed(reference)}`, ALT: `ALT ${altitudeText(Math.round(reference))}`, ALTS: `CAP ${altitudeText(reference)}`, GS: "GS" };
  return {
    system: a.steering ? "CWS" : a.engaged ? "AP" : a.flightDirector ? "FD" : "",
    roll: a.lateral === null ? "" : a.lateral === "HDG" ? `HDG ${headingText(headingBug)}` : a.lateral,
    rollArmed: a.lateralArmed ?? "",
    pitch: a.vertical === null ? "" : pitch[a.vertical],
    pitchArmed: [a.altitudeArmed ? `ALT ${altitudeText(selectedAltitude)}` : "", a.glideslopeArmed ? "GS" : ""].filter(Boolean).join("  "),
  };
}

export interface AutopilotLights extends ModeWords {
  /** The autopilot has just disconnected: the system field is a warning. */
  readonly warning: boolean;
  /** The active course mode has no signal. */
  readonly lost: boolean;
  readonly trim: string;
  readonly lit: ReadonlySet<AutopilotButton>;
  readonly armed: AutopilotButton | null;
}

export class Annunciator {
  readonly #alert: () => void;
  #seen = 0;
  #noticeUntil = 0;

  /** @param alert sounds when the autopilot disconnects. */
  constructor(alert: () => void) {
    this.#alert = alert;
  }

  /** To be called for every picture, whichever panel is shown: the alert must sound in any case. */
  update(a: Autopilot, now: number): AutopilotLights {
    const shown = a.annunciations, words = modeText(shown, a.headingBug, a.selectedAltitude);
    if (a.disconnects > this.#seen) {
      this.#alert();
      this.#noticeUntil = now + DISCONNECT_NOTICE_MS;
    }
    this.#seen = a.disconnects;
    if (shown.engaged) this.#noticeUntil = 0;
    const warning = now < this.#noticeUntil, lit = new Set<AutopilotButton>();
    if (shown.engaged) lit.add("AP");
    if (shown.flightDirector) lit.add("FD");
    if (shown.lateral && shown.lateral !== "ROL") lit.add(shown.lateral);
    if (shown.vertical === "ALT" || shown.vertical === "ALTS") lit.add("ALT");
    if (shown.vertical === "VS") lit.add("VS");
    return {
      ...words, ...(warning && { system: "AP OFF" }), warning, lost: shown.signalLost, lit, armed: shown.lateralArmed,
      trim: shown.trimming === null ? "" : shown.trimming === "up" ? "TRIM \u25B2" : "TRIM \u25BC",
    };
  }

  /** A new flight starts with a new autopilot, whose disconnections count from zero. */
  reset(): void {
    this.#seen = 0;
    this.#noticeUntil = 0;
  }
}
