/** What the instruments of the panel show now, for both panels. */
import { altitudeText } from "../autopilot/selectors.ts";
import {
  airspeedDial, altimeterDial, attitudeDial, exhaustDial, fuelDial, headingDial, oilDial, tachometerDial, timerDial, turnCoordinatorDial, verticalSpeedDial, type ExhaustReading, type FuelReading,
  type OilReading,
} from "../gauges/dials.ts";
import type { Dial } from "../gauges/gauge.ts";
import { bearingDial, hsiDial, navDial, type BearingValue, type HsiValue, type NavIndicator } from "../gauges/navDials.ts";
import type { InstrumentId } from "../instruments/panel.ts";
import type { SixPackReading } from "../instruments/sixPack.ts";
import type { Annunciations } from "../autopilot/autopilot.ts";
import type { NavName } from "../nav/radios.ts";
import { frequencyText } from "../nav/tuning.ts";
import { FUEL_LB_PER_GALLON } from "../sim/aircraft.ts";
import type { Session } from "../sim/session.ts";
import type { AutopilotLights } from "./annunciator.ts";
import { BANDS, type ButtonId, type HoldId, type RadioName } from "./controls.ts";
import type { StackReading } from "./faces.ts";

/** Also of the instruments that are not fitted now. */
export interface GaugeValues extends Readonly<Record<InstrumentId, unknown>> {
  readonly airspeed: SixPackReading;
  readonly attitude: SixPackReading & { readonly bars: Annunciations["bars"] };
  readonly altimeter: SixPackReading;
  readonly nav1: NavIndicator;
  readonly turn: SixPackReading;
  readonly heading: SixPackReading & { readonly headingBug: number };
  readonly hsi: HsiValue;
  readonly bearing: BearingValue;
  readonly vertical: SixPackReading;
  readonly nav2: NavIndicator;
  readonly timer: number;
  readonly tachometer: number;
  readonly fuel: FuelReading;
  readonly exhaust: ExhaustReading;
  readonly oil: OilReading;
}

export const DIALS: { readonly [K in keyof GaugeValues]: Dial<GaugeValues[K]> } = {
  airspeed: airspeedDial, attitude: attitudeDial, altimeter: altimeterDial, nav1: navDial("NAV 1", true),
  turn: turnCoordinatorDial, heading: headingDial, hsi: hsiDial, bearing: bearingDial, vertical: verticalSpeedDial, nav2: navDial("NAV 2", false),
  timer: timerDial, tachometer: tachometerDial, fuel: fuelDial, exhaust: exhaustDial, oil: oilDial,
};

export function gaugeValues(s: Session): GaugeValues {
  const r = s.instruments(), { sensors } = s.state;
  const nav = (name: NavName): NavIndicator => ({ reading: s.radios[name].reading, obs: s.radios[name].settings.obs });
  return {
    airspeed: r, attitude: { ...r, bars: s.autopilot.annunciations.bars }, altimeter: r, nav1: nav("nav1"),
    turn: r, heading: { ...r, headingBug: s.autopilot.headingBug }, vertical: r,
    hsi: { reading: s.radios.hsi.reading, course: s.radios.hsi.course, card: r.card, headingBug: s.autopilot.headingBug }, bearing: { card: r.card, pointers: r.bearings }, nav2: nav("nav2"),
    timer: s.timer.elapsedSec, tachometer: sensors.engineRpm, exhaust: sensors, oil: sensors,
    fuel: { leftGallons: sensors.fuelLeftLb / FUEL_LB_PER_GALLON, rightGallons: sensors.fuelRightLb / FUEL_LB_PER_GALLON },
  };
}

export const dmeText = (nmi: number | null): string => (nmi === null ? "--.- NM" : `${nmi.toFixed(1)} NM`);

export function stackReading({ radios, autopilot }: Session, lights: AutopilotLights, listening: ReadonlySet<NavName>, pressed: ButtonId | HoldId | null): StackReading {
  const tuned = (name: RadioName): { active: string; standby: string } => {
    const { active, standby } = name === "com" ? radios.com : radios[name].settings;
    return { active: frequencyText(active, BANDS[name]), standby: frequencyText(standby, BANDS[name]) };
  };
  return {
    radios: { nav1: tuned("nav1"), nav2: tuned("nav2"), com: tuned("com") }, dme: dmeText(radios.dmeNmi), source: radios.source, marker: radios.markerLight,
    listening: [...listening].sort(), autopilot: { ...lights, lit: [...lights.lit].sort() },
    altitude: altitudeText(autopilot.selectedAltitude), pressed,
  };
}
