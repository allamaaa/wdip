/**
 * Two-axis autopilot with flight director. It senses only what the instruments show and what the selected receiver hears, and it moves only the
 * yoke and the pitch trim. It has no airspeed input and moves neither throttle nor rudder: speed and coordination stay with the pilot.
 *
 * The computer works in three stages: the mode logic chooses what to follow, the guidance turns that into a bank and a pitch command (the
 * flight director bars), and the servos move the yoke until the attitude matches.
 */
import type { SixPackReading } from "../instruments/sixPack.ts";
import type { NavReading } from "../nav/radios.ts";
import type { Controls } from "../sim/flightModel.ts";
import { angleDifference, DEG, degMag, type DegMag } from "../units/angles.ts";
import { feetMsl, METERS_PER_FOOT, METERS_PER_NAUTICAL_MILE, type FeetMsl } from "../units/quantity.ts";

export type LateralMode = "ROL" | "HDG" | "NAV" | "APR" | "BC";
export type VerticalMode = "PIT" | "ALT" | "VS" | "ALTS" | "GS";
type CourseMode = "NAV" | "APR" | "BC";
export type AutopilotButton = "AP" | "FD" | "HDG" | "NAV" | "APR" | "BC" | "ALT" | "VS" | "UP" | "DN";

/** The only signals that reach the computer. */
export interface AutopilotInputs {
  readonly instruments: Pick<SixPackReading, "pitchDeg" | "rollDeg" | "headingIndicated" | "turnRateDegSec" | "altitudeFt" | "altimeterSettingInHg" | "verticalSpeedFpm">;
  /** The receiver that the source selector chose, and the course set on its indicator. */
  readonly nav: NavReading;
  readonly course: DegMag;
  /** Changes when another receiver or frequency is selected. */
  readonly station: string;
}

/** Yoke positions that the servos hold, and the movement of the trim in this step. */
export interface Servos { readonly yokePitch: number; readonly yokeRoll: number; readonly trimStep: number }

export interface Annunciations {
  readonly engaged: boolean;
  readonly flightDirector: boolean;
  readonly steering: boolean;
  readonly lateral: LateralMode | null;
  readonly lateralArmed: CourseMode | null;
  readonly vertical: VerticalMode | null;
  readonly altitudeArmed: boolean;
  readonly glideslopeArmed: boolean;
  /** The active course mode has no usable signal, and holds the last heading that worked. */
  readonly signalLost: boolean;
  readonly trimming: "up" | "down" | null;
  /** What the vertical mode holds: degrees, feet per minute or feet. Null when it follows the glideslope. */
  readonly verticalReference: number | null;
  /** What the flight director bars ask for, as attitudes. Null when they are hidden. */
  readonly bars: { readonly pitchDeg: number; readonly rollDeg: number } | null;
}

// --- Limits -----------------------------------------------------------------------------------------------------------

/** Autopilots turn at standard rate (FAA-H-8083-15B). The turn coordinator sets the bank for it, between these limits. */
const STANDARD_RATE_DEG_SEC = 3;
const TURN_BANK_DEG = { start: 15, least: 10, most: 25 };
const PITCH_LIMITS_DEG = { up: 15, down: -10 };
const VERTICAL_SPEED_LIMIT_FPM = 1500;
export const MAX_SELECTED_FT = 20000;
/** Below this bank, engaging levels the wings instead of holding the bank. */
const WINGS_LEVEL_DEG = 6;
/** The autopilot disconnects by itself beyond these attitudes. */
const DISCONNECT = { rollDeg: 60, pitchDeg: 30 };
/** The commands move at most this fast. */
const COMMAND_RATE_DEG_SEC = { roll: 5, pitch: 6 };
/** The wanted vertical speed changes at most this fast, which is about 0.1 g. */
const FPM_PER_SEC = 200;

// --- Guidance ---------------------------------------------------------------------------------------------------------

const BANK_PER_HEADING_DEG = 1.3;
/** The computer has no airspeed input and assumes this true airspeed. */
const ASSUMED_M_SEC = 50;
/** Largest angle between the course and the heading toward it. */
const INTERCEPT_DEG = { vor: 45, localizer: 30 };
/** Deflection angle at full scale. Localizers differ, and the computer does not know the published width. */
const FULL_SCALE_RAD = { vor: 10 * DEG, localizer: 2.2 * DEG };
/** A needle this close to the center counts as on course, whatever the heading. */
const ON_COURSE = 0.08;
/** Time to roll into a turn, which passes before the heading changes. */
const ROLL_IN_SEC = 3;
/** Largest wind correction angle: 40 kt across at 90 kt needs 26 degrees. */
const MAX_CRAB_DEG = 30;
/** Close to a VOR the needle swings faster than this, in full scales per second. The computer then holds its heading, and waits a little. */
const OVER_STATION_PER_SEC = 0.05;
const OVER_STATION_WAIT_SEC = 6;
/** Within this distance of a VOR a small offset moves the needle a lot, so only small corrections are made. */
const NEAR_VOR = { rangeNmi: 2.5, correctionDeg: 10 };
/** Once established, the wanted heading moves at most at half of standard rate. */
const ESTABLISHED_DEG_SEC = 1.5;

/** Vertical speed for each foot of altitude error, and the most that altitude hold uses. */
const FPM_PER_FT = 10;
const ALTITUDE_HOLD_LIMIT_FPM = 500;
/** Pitch for each foot per minute that is missing, at once and for every second that it stays so. */
const PITCH_PER_FPM = { now: 0.008, perSec: 0.003 };
/** The found pitch stays this close to the real one, so that nothing piles up while a pilot does not follow the bars. */
const PITCH_WINDUP_DEG = 5;
/** Within this distance the capture is complete and altitude hold takes over. */
const CAPTURED_FT = 20;
/** The glideslope is captured when the needle, coming down from above, has this deflection left. */
const GLIDESLOPE_CAPTURE = 0.1;
/** First guess of the descent: 90 kt on 3 degrees. The integral finds the real one. */
const GLIDESLOPE_START_FPM = -450;
const FEET_PER_NMI_ON_GLIDESLOPE = 318;

const limit = (v: number, most: number, least = -most): number => Math.min(most, Math.max(least, v));
const toward = (value: number, target: number, step: number): number => value + limit(target - value, step);

/** Differentiates a signal and smooths the result. */
class Rate {
  #previous: number | null = null;
  #rate = 0;
  readonly #lagSec: number;
  constructor(lagSec: number) { this.#lagSec = lagSec; }
  update(value: number, dtSec: number): number {
    if (this.#previous !== null) this.#rate += ((value - this.#previous) / dtSec - this.#rate) * Math.min(1, dtSec / this.#lagSec);
    this.#previous = value;
    return this.#rate;
  }
  /** Takes a new value without a rate, for a jump that is no movement. */
  jump(value: number): void { this.#previous = value; }
  get value(): number { return this.#rate; }
}

export class Autopilot {
  #headingBug: DegMag;
  #selectedAltitude: FeetMsl;

  #engaged = false;
  #flightDirector = false;
  #steering = false;
  #disconnects = 0;
  #lateral: LateralMode = "ROL";
  #lateralArmed: CourseMode | null = null;
  #vertical: VerticalMode = "PIT";
  #altitudeArmed = false;

  #inputs: AutopilotInputs;
  #rollReference = 0;
  #pitchReference = 0;
  #altitudeReference = 0;
  #verticalSpeedReference = 0;

  readonly #needle = new Rate(1);
  readonly #climb = new Rate(0.2);
  readonly #pitchRate = new Rate(0.05);
  readonly #rollRate = new Rate(0.05);

  #turnBank = TURN_BANK_DEG.start;
  #crabDeg = 0;
  #courseSec = 0;
  /** The wanted heading, relative to the course, once the aircraft is established. */
  #establishedDeg: number | null = null;
  #overStationSec = 0;
  #seenBelow = false;
  #glideslopeFrom = 0;
  #glideslopeLostSec = 0;
  #pathFpm = 0;
  #wantedFpm = 0;
  /** Pitch that keeps the vertical speed, found by integration. */
  #steadyPitch = 0;
  #command = { pitch: 0, roll: 0 };
  #elevator = 0;
  #aileron = 0;
  #trimming: "up" | "down" | null = null;

  constructor(inputs: AutopilotInputs) {
    this.#inputs = inputs;
    this.#headingBug = degMag(Math.round(inputs.instruments.headingIndicated));
    this.#selectedAltitude = feetMsl(Math.round(inputs.instruments.altitudeFt / 100) * 100);
  }

  get headingBug(): DegMag { return this.#headingBug; }
  get selectedAltitude(): FeetMsl { return this.#selectedAltitude; }
  /** Counts every disconnection, so that the page can sound the alert once for each. */
  get disconnects(): number { return this.#disconnects; }
  get engaged(): boolean { return this.#engaged; }
  get #on(): boolean { return this.#engaged || this.#flightDirector; }

  setHeadingBug(heading: number): void { this.#headingBug = degMag(heading); }

  /** Selecting an altitude arms its capture, unless the aircraft already holds it: the capture would then prevent leaving it. */
  selectAltitude(altitude: number): void {
    this.#selectedAltitude = feetMsl(limit(Math.round(altitude / 100) * 100, MAX_SELECTED_FT, 0));
    if (!this.#on) return;
    this.#altitudeArmed = this.#vertical !== "ALT" || Math.abs(this.#selectedAltitude - this.#altitudeReference) >= CAPTURED_FT;
    if (this.#vertical === "ALTS") this.#holdPitch();
  }

  get annunciations(): Annunciations {
    const on = this.#on, course = this.#following;
    return {
      engaged: this.#engaged, flightDirector: this.#flightDirector, steering: this.#steering,
      lateral: on ? this.#lateral : null, lateralArmed: this.#lateralArmed, vertical: on ? this.#vertical : null,
      altitudeArmed: this.#altitudeArmed, glideslopeArmed: this.#glideslopeArmed,
      signalLost: course !== null && this.#inputs.nav.navFlag, trimming: this.#trimming,
      verticalReference: !on || this.#vertical === "GS" ? null
        : this.#vertical === "PIT" ? this.#pitchReference : this.#vertical === "VS" ? this.#verticalSpeedReference : this.#altitudeReference,
      bars: this.#flightDirector && !this.#steering ? { pitchDeg: this.#command.pitch, rollDeg: this.#command.roll } : null,
    };
  }

  get #following(): CourseMode | null {
    return this.#lateral === "NAV" || this.#lateral === "APR" || this.#lateral === "BC" ? this.#lateral : null;
  }
  /** The glideslope belongs to approach mode, and only a localizer has one. */
  get #glideslopeArmed(): boolean {
    return (this.#lateral === "APR" || this.#lateralArmed === "APR") && this.#vertical !== "GS" && this.#inputs.nav.receiving === "localizer";
  }

  // --- Buttons --------------------------------------------------------------------------------------------------------

  press(button: AutopilotButton): void {
    const { altitudeFt } = this.#inputs.instruments;
    if (button === "AP") return this.#engaged ? this.disconnect() : this.#engage();
    if (button === "FD") {
      if (!this.#on) this.#begin();
      this.#flightDirector = !this.#flightDirector;
      if (!this.#on) this.#clear();
      return;
    }
    // Any mode button also switches the flight director on.
    if (!this.#on) {
      if (button === "UP" || button === "DN") return;
      this.#begin();
      this.#flightDirector = true;
    }
    switch (button) {
      case "HDG":
        this.#lateralArmed = null;
        if (this.#lateral === "HDG") this.#levelWings(); else this.#setLateral("HDG");
        break;
      case "NAV": case "APR": case "BC":
        if (this.#lateral === button) this.#levelWings();
        else if (this.#lateralArmed === button) this.#lateralArmed = null;
        // From one course mode to another on the same course there is nothing to intercept.
        else if (this.#following && (button === "BC") === (this.#lateral === "BC")) this.#setLateral(button);
        else this.#lateralArmed = button;
        break;
      case "ALT":
        if (this.#vertical === "ALT") this.#holdPitch(); else this.#holdAltitude(altitudeFt);
        break;
      case "VS":
        if (this.#vertical === "VS") this.#holdPitch();
        else this.#holdVerticalSpeed();
        break;
      case "UP": case "DN": {
        const sign = button === "UP" ? 1 : -1;
        if (this.#vertical === "PIT") this.#pitchReference = limit(Math.round(this.#pitchReference) + sign, PITCH_LIMITS_DEG.up, PITCH_LIMITS_DEG.down);
        if (this.#vertical === "VS") this.#verticalSpeedReference = limit(this.#verticalSpeedReference + sign * 100, VERTICAL_SPEED_LIMIT_FPM);
        if (this.#vertical === "ALT") this.#altitudeReference += sign * 20;
      }
    }
    if (this.#following !== "APR" && this.#vertical === "GS") this.#holdPitch();
  }

  /** Switches the autopilot off, by the pilot or by itself. The flight director stays if it was on. */
  disconnect(): void {
    if (!this.#engaged) return;
    this.#engaged = false;
    this.#disconnects++;
    this.#trimming = null;
    if (!this.#on) this.#clear();
  }

  #engage(): void {
    const { rollDeg, pitchDeg } = this.#inputs.instruments;
    if (Math.abs(rollDeg) > DISCONNECT.rollDeg || Math.abs(pitchDeg) > DISCONNECT.pitchDeg) return;
    if (!this.#on) this.#begin();
    this.#engaged = true;
  }

  /** The basic modes: hold the present pitch and bank. */
  #begin(): void {
    this.#levelWings();
    this.#holdPitch();
    this.#command = { pitch: this.#pitchReference, roll: this.#inputs.instruments.rollDeg };
  }
  #clear(): void {
    this.#lateralArmed = null;
    this.#altitudeArmed = false;
    this.#lateral = "ROL";
    this.#vertical = "PIT";
  }
  #setLateral(mode: LateralMode): void {
    if (this.#following === null) this.#beginCourse();
    this.#lateral = mode;
    this.#lateralArmed = null;
    this.#seenBelow = false;
  }
  #beginCourse(): void {
    this.#crabDeg = 0;
    this.#courseSec = 0;
    this.#overStationSec = 0;
    this.#establishedDeg = null;
  }
  /** Roll hold keeps the present bank, or levels the wings if it is small. */
  #levelWings(): void {
    const { rollDeg } = this.#inputs.instruments;
    this.#setLateral("ROL");
    this.#rollReference = Math.abs(rollDeg) < WINGS_LEVEL_DEG ? 0 : limit(rollDeg, TURN_BANK_DEG.most);
  }
  #holdPitch(): void {
    this.#vertical = "PIT";
    this.#pitchReference = limit(this.#inputs.instruments.pitchDeg, PITCH_LIMITS_DEG.up, PITCH_LIMITS_DEG.down);
    this.#steadyPitch = this.#pitchReference;
  }
  /** What the indicator shows, which is smoother than the vertical speed itself. */
  #holdVerticalSpeed(): void {
    this.#vertical = "VS";
    this.#verticalSpeedReference = limit(Math.round(this.#inputs.instruments.verticalSpeedFpm / 100) * 100, VERTICAL_SPEED_LIMIT_FPM);
  }
  #holdAltitude(altitude: number): void {
    this.#vertical = "ALT";
    this.#altitudeReference = altitude;
  }

  // --- Each step -----------------------------------------------------------------------------------------------------

  /**
   * @param yoke where the yoke and the trim are now. The servos start from there.
   * @param steering the control wheel steering button is held: the pilot flies, and the modes take over what the pilot leaves.
   * @returns null when the servos are off.
   */
  update(inputs: AutopilotInputs, yoke: Pick<Controls, "yokePitch" | "yokeRoll" | "pitchTrim">, steering: boolean, dtSec: number): Servos | null {
    const before = this.#inputs, { instruments: s, nav } = inputs;
    this.#inputs = inputs;
    // Turning the knob of the altimeter moves its reading, but not the aircraft.
    if (s.altimeterSettingInHg !== before.instruments.altimeterSettingInHg) this.#climb.jump(s.altitudeFt);
    const climbFpm = this.#climb.update(s.altitudeFt, dtSec) * 60;
    const pitchRate = this.#pitchRate.update(s.pitchDeg, dtSec), rollRate = this.#rollRate.update(s.rollDeg, dtSec);
    if (inputs.station !== before.station) this.#stationChanged(nav.lateral);
    this.#needle.update(nav.lateral, dtSec);
    const released = this.#steering && !steering;
    this.#steering = steering && this.#on;
    if (this.#engaged && (Math.abs(s.rollDeg) > DISCONNECT.rollDeg || Math.abs(s.pitchDeg) > DISCONNECT.pitchDeg)) this.disconnect();
    if (!this.#on || this.#steering || !this.#engaged) {
      this.#elevator = yoke.yokePitch;
      this.#aileron = yoke.yokeRoll;
      this.#trimming = null;
    }
    if (!this.#on) return null;
    if (released) this.#takeOver();
    this.#captures(inputs, climbFpm);

    const roll = this.#rollCommand(inputs, dtSec), pitch = this.#pitchCommand(inputs, climbFpm, dtSec);
    this.#command = {
      roll: toward(this.#command.roll, roll, COMMAND_RATE_DEG_SEC.roll * dtSec),
      pitch: toward(this.#command.pitch, limit(pitch, PITCH_LIMITS_DEG.up, PITCH_LIMITS_DEG.down), COMMAND_RATE_DEG_SEC.pitch * dtSec),
    };
    if (this.#steering) this.#command = { roll: s.rollDeg, pitch: s.pitchDeg };
    if (!this.#engaged || this.#steering) return null;
    return this.#servos(s, pitchRate, rollRate, yoke.pitchTrim, dtSec);
  }

  /** Another station gives another course: the pilot has to choose the mode again. */
  #stationChanged(lateral: number): void {
    this.#needle.jump(lateral);
    this.#lateralArmed = null;
    if (this.#vertical === "GS") this.#holdPitch();
    if (this.#following) this.#levelWings();
  }

  /** After control wheel steering, the basic references follow what the pilot has set up. Heading and course modes continue. */
  #takeOver(): void {
    const { altitudeFt, pitchDeg } = this.#inputs.instruments;
    if (this.#lateral === "ROL") this.#levelWings();
    if (this.#vertical === "PIT") this.#holdPitch();
    if (this.#vertical === "ALT" || this.#vertical === "ALTS") this.#holdAltitude(altitudeFt);
    if (this.#vertical === "VS") this.#holdVerticalSpeed();
    this.#steadyPitch = pitchDeg;
  }

  /**
   * An instructor has changed one thing about the flight, which is no movement that the filters should see. All modes continue: heading and course
   * modes fly back if they must. Only a reference that the change itself has overtaken is taken anew, as after control wheel steering.
   */
  jump(inputs: AutopilotInputs, yoke: Pick<Controls, "yokePitch" | "yokeRoll">, changed: "position" | "heading" | "altitude" | "speed"): void {
    const { instruments: s, nav } = inputs;
    this.#inputs = inputs;
    this.#needle.jump(nav.lateral);
    this.#climb.jump(s.altitudeFt);
    this.#pitchRate.jump(s.pitchDeg);
    this.#rollRate.jump(s.rollDeg);
    if (!this.#on) return;
    if (changed === "position" || changed === "altitude") {
      // The glideslope is somewhere else now. Capture it again from below, and hold the altitude until then.
      this.#seenBelow = false;
      if (this.#vertical === "GS" || (changed === "altitude" && (this.#vertical === "ALT" || this.#vertical === "ALTS"))) this.#holdAltitude(s.altitudeFt);
    }
    if (changed === "position" && this.#following) this.#beginCourse();
    if (changed === "speed") {
      // The new flight is level, with the pitch that belongs to its speed, and the yoke is centered.
      this.#elevator = yoke.yokePitch;
      this.#aileron = yoke.yokeRoll;
      if (this.#lateral === "ROL") this.#levelWings();
      if (this.#vertical === "PIT") this.#holdPitch();
      this.#steadyPitch = s.pitchDeg;
      this.#wantedFpm = 0;
      this.#command = { pitch: s.pitchDeg, roll: s.rollDeg };
    }
  }

  /** Changes from armed to active. */
  #captures({ instruments: s, nav, course }: AutopilotInputs, climbFpm: number): void {
    const armed = this.#lateralArmed;
    if (armed && !nav.navFlag && (armed !== "BC" || nav.receiving === "localizer")) {
      const off = Math.abs(nav.lateral), closing = -Math.sign(nav.lateral) * this.#needle.value;
      const angle = Math.abs(angleDifference(degMag(course + (armed === "BC" ? 180 : 0)), s.headingIndicated)) * DEG;
      // The turn onto the course has to begin when the rest of the way equals the width of the turn: R (1 - cos a) at the speed V sin a.
      const turnSec = Math.tan(Math.min(angle, 120 * DEG) / 2) / (STANDARD_RATE_DEG_SEC * DEG) + ROLL_IN_SEC;
      if (off < ON_COURSE || (off < 1 && closing * turnSec > off)) this.#setLateral(armed);
    }
    if (this.#glideslopeArmed && this.#lateral === "APR") {
      if (nav.glideslopeFlag) this.#seenBelow = false;
      else if (nav.vertical > GLIDESLOPE_CAPTURE) this.#seenBelow = true;
      else if (this.#seenBelow) {
        this.#vertical = "GS";
        this.#glideslopeFrom = s.altitudeFt;
        this.#glideslopeLostSec = 0;
        this.#pathFpm = GLIDESLOPE_START_FPM;
      }
    }
    if (this.#altitudeArmed && (this.#vertical === "PIT" || this.#vertical === "VS")) {
      const rest = this.#selectedAltitude - s.altitudeFt;
      // Altitude hold would now ask for the vertical speed that the aircraft already has: the change is smooth.
      if (Math.abs(rest) < CAPTURED_FT || (rest * climbFpm > 0 && Math.abs(rest) * FPM_PER_FT < Math.abs(climbFpm))) {
        this.#altitudeArmed = false;
        this.#vertical = "ALTS";
        this.#altitudeReference = this.#selectedAltitude;
      }
    }
    if (this.#vertical === "ALTS" && Math.abs(this.#altitudeReference - s.altitudeFt) < CAPTURED_FT && Math.abs(climbFpm) < 150) this.#vertical = "ALT";
  }

  // --- Guidance ------------------------------------------------------------------------------------------------------

  #rollCommand(inputs: AutopilotInputs, dtSec: number): number {
    const { headingIndicated, turnRateDegSec } = inputs.instruments;
    if (this.#lateral === "ROL") return this.#rollReference;
    const heading = this.#lateral === "HDG" ? this.#headingBug : this.#courseHeading(inputs, dtSec);
    const wanted = BANK_PER_HEADING_DEG * angleDifference(heading, headingIndicated);
    if (Math.abs(wanted) > this.#turnBank && Math.abs(this.#command.roll) >= this.#turnBank - 0.5) {
      this.#turnBank = limit(this.#turnBank + (STANDARD_RATE_DEG_SEC - Math.abs(turnRateDegSec)) * dtSec, TURN_BANK_DEG.most, TURN_BANK_DEG.least);
    }
    return limit(wanted, this.#turnBank);
  }

  /** The heading that leads onto the course and along it, with the wind correction learned on the way. */
  #courseHeading({ nav, course, instruments: s }: AutopilotInputs, dtSec: number): DegMag {
    const inbound = course + (this.#lateral === "BC" ? 180 : 0);
    this.#courseSec += dtSec;
    const wanted = this.#crabDeg + this.#courseCorrection(nav, angleDifference(degMag(inbound), s.headingIndicated), s.altitudeFt, dtSec);
    if (this.#establishedDeg !== null) this.#establishedDeg = toward(this.#establishedDeg, wanted, ESTABLISHED_DEG_SEC * dtSec);
    else if (Math.abs(angleDifference(degMag(inbound + wanted), s.headingIndicated)) < 5) this.#establishedDeg = wanted;
    return degMag(inbound + (this.#establishedDeg ?? wanted));
  }

  /** The angle toward the course. @param toCourse from the present heading to the course. */
  #courseCorrection(nav: NavReading, toCourse: number, altitudeFt: number, dtSec: number): number {
    const vor = nav.receiving === "vor", kind = vor ? "vor" : "localizer", rangeNmi = this.#rangeNmi(nav, altitudeFt);
    // Over a VOR the needle says nothing useful. Hold the heading that worked until it is steady again.
    const confused = nav.navFlag || (vor && (nav.toFrom === null || (this.#establishedDeg !== null && Math.abs(this.#needle.value) > OVER_STATION_PER_SEC)));
    this.#overStationSec = confused ? OVER_STATION_WAIT_SEC : Math.max(0, this.#overStationSec - dtSec);
    if (this.#overStationSec > 0) return 0;

    // The way back to the course, in meters, is flown off with this time constant: slower far away, where a needle width is a long way.
    const settlingSec = vor ? limit(10 + 0.8 * rangeNmi, 40) : limit(8 + 0.6 * rangeNmi, 14);
    const offsetM = nav.lateral * (this.#lateral === "BC" ? -1 : 1) * FULL_SCALE_RAD[kind] * rangeNmi * METERS_PER_NAUTICAL_MILE;
    const most = vor && this.#establishedDeg !== null && rangeNmi < NEAR_VOR.rangeNmi ? NEAR_VOR.correctionDeg : INTERCEPT_DEG[kind];
    const correction = limit(offsetM / (ASSUMED_M_SEC * settlingSec) / DEG, most);
    // Learn the wind only when established, not during the turn onto the course.
    if (this.#establishedDeg !== null && Math.abs(toCourse + this.#establishedDeg) < 10) {
      this.#crabDeg = limit(this.#crabDeg + (limit(correction, 12) / (3 * settlingSec)) * dtSec, MAX_CRAB_DEG);
    }
    return correction;
  }

  /** Distance to the transmitter, which sets how far one needle width is. Without DME it is a rough guess that shrinks along the approach. */
  #rangeNmi(nav: NavReading, altitudeFt: number): number {
    if (nav.dmeNmi !== null) return limit(nav.dmeNmi, 60, 1);
    if (nav.receiving === "vor") return 12;
    return this.#vertical === "GS" ? this.#glideslopeRangeNmi(altitudeFt) + 1.6 : limit(10 - this.#courseSec / 40, 10, 2.5);
  }

  /** Distance to the glideslope antenna. Captures happen about 5 NM out, and the height lost since then shows the rest. */
  #glideslopeRangeNmi(altitudeFt: number): number {
    return limit(5 - (this.#glideslopeFrom - altitudeFt) / FEET_PER_NMI_ON_GLIDESLOPE, 5, 0.8);
  }

  #pitchCommand({ nav, instruments: s }: AutopilotInputs, climbFpm: number, dtSec: number): number {
    if (this.#vertical === "PIT" || this.#steering) {
      this.#wantedFpm = climbFpm;
      return this.#pitchReference;
    }
    let wantedFpm = this.#verticalSpeedReference;
    if (this.#vertical === "ALT" || this.#vertical === "ALTS") {
      wantedFpm = limit((this.#altitudeReference - s.altitudeFt) * FPM_PER_FT, this.#vertical === "ALT" ? ALTITUDE_HOLD_LIMIT_FPM : VERTICAL_SPEED_LIMIT_FPM);
    }
    if (this.#vertical === "GS") {
      this.#glideslopeLostSec = nav.glideslopeFlag ? this.#glideslopeLostSec + dtSec : 0;
      if (this.#glideslopeLostSec > 1) {
        this.#holdPitch();
        return this.#pitchReference;
      }
      const rangeNmi = this.#glideslopeRangeNmi(s.altitudeFt), settlingSec = 6 + 0.8 * rangeNmi;
      const offsetFt = nav.vertical * 0.7 * DEG * rangeNmi * (METERS_PER_NAUTICAL_MILE / METERS_PER_FOOT);
      const correctionFpm = (offsetFt / settlingSec) * 60;
      this.#pathFpm = limit(this.#pathFpm + (correctionFpm / (5 * settlingSec)) * dtSec, 0, -1200);
      wantedFpm = this.#pathFpm + limit(correctionFpm, 400);
    }
    this.#wantedFpm = toward(this.#wantedFpm, wantedFpm, FPM_PER_SEC * dtSec);
    const error = limit(this.#wantedFpm - climbFpm, 700);
    this.#steadyPitch = limit(this.#steadyPitch + error * PITCH_PER_FPM.perSec * dtSec,
      Math.min(PITCH_LIMITS_DEG.up, s.pitchDeg + PITCH_WINDUP_DEG), Math.max(PITCH_LIMITS_DEG.down, s.pitchDeg - PITCH_WINDUP_DEG));
    return this.#steadyPitch + error * PITCH_PER_FPM.now;
  }

  // --- Servos --------------------------------------------------------------------------------------------------------

  #servos(s: AutopilotInputs["instruments"], pitchRate: number, rollRate: number, trim: number, dtSec: number): Servos {
    const pitchError = limit(this.#command.pitch - s.pitchDeg, 6), rollError = limit(this.#command.roll - s.rollDeg, 15);
    this.#elevator = limit(this.#elevator + pitchError * 0.05 * dtSec, 0.5);
    this.#aileron = limit(this.#aileron + rollError * 0.012 * dtSec, 0.4);
    // The trim takes over whatever the elevator servo has to hold, so that the yoke is free of force at the disconnection.
    if (Math.abs(this.#elevator) > 0.03) this.#trimming = this.#elevator > 0 ? "up" : "down";
    else if (Math.abs(this.#elevator) < 0.005) this.#trimming = null;
    const wanted = this.#trimming === null ? 0 : (this.#trimming === "up" ? 1 : -1) * 0.04 * dtSec;
    const trimStep = limit(trim + wanted, 1) - trim;
    this.#elevator -= trimStep;
    return {
      yokePitch: limit(this.#elevator + pitchError * 0.07 - pitchRate * 0.035, 0.6),
      yokeRoll: limit(this.#aileron + rollError * 0.06 - rollRate * 0.02, 0.6), trimStep,
    };
  }
}
