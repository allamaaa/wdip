import { describe, expect, test } from "vitest";
import { geodesicDirect, latLon } from "../../src/geo/geodesy.ts";
import { morse, sentInSlot, SLOT_SEC } from "../../src/nav/morse.ts";
import { HsiIndicator, MARKER_KEYING, markerLit, NavReceiver, Radios } from "../../src/nav/radios.ts";
import { isRestricted, parseRestrictions } from "../../src/nav/restrictions.ts";
import { SERVICE_VOLUMES } from "../../src/nav/serviceVolumes.ts";
import type { Dme, Stations, Vor } from "../../src/nav/stations.ts";
import { COM_BAND, frequencyText, NAV_BAND, parseFrequency, turnKilohertz, turnMegahertz } from "../../src/nav/tuning.ts";
import { degMag, degTrue, type VariationEastDeg } from "../../src/units/angles.ts";
import { feetMsl, kilohertz, meters } from "../../src/units/quantity.ts";

const site = { ident: "TST", frequency: kilohertz(113000), position: latLon(47, -97), elevation: feetMsl(1000), restrictions: [] };
const vor: Vor = { ...site, declination: 5 as VariationEastDeg, volume: SERVICE_VOLUMES["L"]! };
const dme: Dme = { ...site, declination: 5 as VariationEastDeg, volume: SERVICE_VOLUMES["L"]! };
const stations: Stations = { vors: [vor], dmes: [dme], locs: [], markers: [], leftOut: [] };
const tuned = (obs: number) => ({ active: kilohertz(113000), standby: kilohertz(110000), obs: degMag(obs) });
/** On a radial, 20 nmi out, after the needles have settled. */
function reading(radial: number, obs: number, nmi = 20) {
  const receiver = new NavReceiver(tuned(obs), stations);
  receiver.update({ position: geodesicDirect(site.position, degTrue(radial + 5), meters(nmi * 1852)), altitude: 4000 }, 100);
  return receiver.reading;
}

describe("VOR indicator", () => {
  test("full scale is 10 deg, and the needle points to the selected course", () => {
    expect(reading(90, 90)).toMatchObject({ receiving: "vor", toFrom: "from", navFlag: false, glideslopeFlag: true, ident: "TST" });
    expect(reading(90, 90).lateral).toBeCloseTo(0, 3);
    // Flying outbound on 090 from radial 095, south of the course: the course is to the left.
    expect(reading(95, 90).lateral).toBeCloseTo(-0.5, 2);
    expect(reading(85, 90).lateral).toBeCloseTo(0.5, 2);
    expect(reading(102, 90).lateral).toBe(-1);
  });
  test("with TO the needle still points to the course", () => {
    // Flying 270 toward the station from radial 095, which is south of the course and so to the left of it: fly right.
    const r = reading(95, 270);
    expect(r.toFrom).toBe("to");
    expect(r.lateral).toBeCloseTo(0.5, 2);
  });
  test("TO changes to FROM at a right angle to the course", () => {
    const side = (radial: number) => reading(radial, 360).toFrom;
    expect([side(86), side(90), side(94), side(180), side(266), side(270), side(274)]).toEqual(["from", null, "to", "to", "to", null, "from"]);
    expect(reading(90, 360).lateral).toBe(-1);
  });
  test("shows the flag, a centered needle and neither TO nor FROM without a signal", () => {
    const lost = reading(90, 80, 45);
    expect(lost).toMatchObject({ receiving: null, navFlag: true, toFrom: null, ident: null, dmeNmi: null });
    expect(lost.lateral).toBe(0);
  });
  test("the needle moves smoothly to a new signal", () => {
    const receiver = new NavReceiver(tuned(80), stations), antenna = { position: geodesicDirect(site.position, degTrue(90), meters(37040)), altitude: 4000 };
    let last = 0;
    for (let i = 0; i < 60; i++) {
      receiver.update(antenna, 1 / 120);
      expect(Math.abs(receiver.reading.lateral - last)).toBeLessThan(0.03);
      last = receiver.reading.lateral;
    }
    expect(last).toBeCloseTo(-0.5 * (1 - Math.exp(-0.5 / 0.4)), 2);
  });
});

describe("HSI on the receiver NAV 1", () => {
  /** On a radial, 20 nmi out, with one course on the NAV 1 gauge and another on the HSI. */
  const both = (radial: number, obs: number, course: number) => {
    const receiver = new NavReceiver(tuned(obs), stations), hsi = new HsiIndicator(degMag(course), receiver);
    receiver.update({ position: geodesicDirect(site.position, degTrue(radial + 5), meters(37040)), altitude: 4000 }, 100);
    hsi.update(100);
    return { gauge: receiver.reading, hsi: hsi.reading };
  };
  test("shows the same as the gauge with the same course, at every place", () => {
    for (let radial = 0; radial < 360; radial += 7) for (const course of [0, 93, 200]) { const { gauge, hsi } = both(radial, course, course); expect(hsi).toEqual(gauge); }
  });
  test("has its own course", () => {
    for (let radial = 0; radial < 360; radial += 7) {
      const { gauge, hsi } = both(radial, 40, 130);
      expect(gauge).toEqual(reading(radial, 40));
      expect(hsi).toEqual(reading(radial, 130));
    }
  });
});

test("swapping, the source selector and the DME", () => {
  const radios = new Radios({ nav1: tuned(0), nav2: { ...tuned(0), active: kilohertz(111000) }, hsiCourse: degMag(90), com: { active: kilohertz(118000), standby: kilohertz(121500) }, source: "nav1" }, stations);
  const antenna = { position: geodesicDirect(site.position, degTrue(0), meters(18520)), altitude: 1000 + 6076.12 };
  radios.update(antenna, 0.1);
  expect(radios.dmeNmi).toBeCloseTo(Math.hypot(10, 1), 2);
  radios.source = "nav2";
  expect(radios.dmeNmi).toBeNull();
  radios.source = "nav1";
  radios.nav1.swap();
  expect(radios.nav1.settings).toMatchObject({ active: 110000, standby: 113000 });
  radios.update(antenna, 0.1);
  expect(radios.dmeNmi).toBeNull();
  radios.nav1.turnObs(-6);
  expect(radios.settings.nav1.obs).toBe(354);
});

describe("tuning", () => {
  test("the outer knob changes only the MHz, and the inner knob only the kHz", () => {
    expect(turnMegahertz(kilohertz(109100), 1, NAV_BAND)).toBe(110100);
    expect(turnMegahertz(kilohertz(117950), 1, NAV_BAND)).toBe(108950);
    expect(turnMegahertz(kilohertz(108000), -1, NAV_BAND)).toBe(117000);
    expect(turnKilohertz(kilohertz(109950), 1, NAV_BAND)).toBe(109000);
    expect(turnKilohertz(kilohertz(109000), -1, NAV_BAND)).toBe(109950);
    expect(turnKilohertz(kilohertz(118000), 3, COM_BAND)).toBe(118075);
    expect(turnMegahertz(kilohertz(136975), 1, COM_BAND)).toBe(118975);
  });
  test("every channel can be reached, and none outside the band", () => {
    const seen = new Set<number>();
    let f = kilohertz(108000);
    for (let i = 0; i < 10; i++, f = turnMegahertz(f, 1, NAV_BAND)) for (let k = 0; k < 20; k++, f = turnKilohertz(f, 1, NAV_BAND)) seen.add(f);
    expect(seen.size).toBe(200);
    expect([Math.min(...seen), Math.max(...seen)]).toEqual([108000, 117950]);
  });
  test("typed frequencies are read, and invalid ones rejected", () => {
    const typed = (s: string) => parseFrequency(s, NAV_BAND);
    expect(["109.1", " 109.10 ", "10910", "109.100", "1091", "109", "117.95"].map(typed)).toEqual([109100, 109100, 109100, 109100, 109100, 109000, 117950]);
    for (const wrong of ["", "abc", "109.12", "118.00", "107.95", "109,1", "9.1", "109.1.1", "-109.1", "1e5", "109.", "109.1000"]) expect(typed(wrong), wrong).toBeNull();
    expect(["118.025", "118.02", "118.07", "121.5", "136.975"].map((s) => parseFrequency(s, COM_BAND))).toEqual([118025, 118025, 118075, 121500, 136975]);
    for (const wrong of ["118.01", "137.00", "117.95"]) expect(parseFrequency(wrong, COM_BAND), wrong).toBeNull();
  });
  test("readouts", () => {
    expect([frequencyText(kilohertz(109100), NAV_BAND), frequencyText(kilohertz(118025), COM_BAND)]).toEqual(["109.10", "118.025"]);
  });
});

describe("published restrictions", () => {
  test("are read in all forms that NASR uses, including its typing error", () => {
    expect(parseRestrictions(["VOR UNUSBL 055-065 BYD 40 NM; 140-145 BYD 60 NM BLW 4000 FT; 301-122.", "DME UNUSBL 010-020 BYD 13 MN."], "VOR")).toEqual([
      { fromRadial: 55, toRadial: 65, beyondNmi: 40, belowFtMsl: Infinity }, { fromRadial: 140, toRadial: 145, beyondNmi: 60, belowFtMsl: 4000 },
      { fromRadial: 301, toRadial: 122, beyondNmi: 0, belowFtMsl: Infinity },
    ]);
  });
  test("one that cannot be read is an error", () => expect(() => parseRestrictions(["VOR UNUSBL NORTHEAST."], "VOR")).toThrow("cannot be read"));
  test("sectors can pass through north", () => {
    const list = [{ fromRadial: 350, toRadial: 10, beyondNmi: 20, belowFtMsl: 5000 }];
    expect([isRestricted(list, 0, 25, 4000), isRestricted(list, 355, 25, 4000), isRestricted(list, 11, 25, 4000), isRestricted(list, 0, 15, 4000), isRestricted(list, 0, 25, 6000)])
      .toEqual([true, true, false, false, false]);
  });
});

test("marker lights flash in the code and at the rate of FAA Order 8200.1D", () => {
  const flashes = (type: "OM" | "MM" | "IM", seconds: number): number => {
    let count = 0, before = false;
    for (let t = 0; t < seconds; t += 0.001) {
      const lit = markerLit(type, t);
      if (lit && !before) count++;
      before = lit;
    }
    return count;
  };
  expect(flashes("OM", 10)).toBe(20); // two dashes a second
  expect(flashes("MM", 59.99)).toBe(190); // 95 pairs a minute
  expect(flashes("IM", 9.99)).toBe(60); // six dots a second
  expect(MARKER_KEYING.MM[2]).toBeCloseTo(3 * MARKER_KEYING.MM[0]!, 9); // a dash is three dots long
});

describe("Morse identifiers", () => {
  test("dots, dashes and gaps have their standard lengths", () => {
    const units = morse("IG").map((t) => [Math.round(t.startSec / 0.12), Math.round(t.lengthSec / 0.12)]);
    expect(units).toEqual([[0, 1], [2, 1], [6, 3], [10, 3], [14, 1]]);
  });
  test("the longest identifier fits its slot, and the DME sends once for three of the VOR, about every 30 s", () => {
    const last = morse("IYYY").at(-1)!;
    expect(last.startSec + last.lengthSec).toBeLessThan(SLOT_SEC - 0.5);
    const tones = (ident: string | null, dmeIdent: string | null) => [0, 1, 2, 3, 4].map((slot) => sentInSlot(slot, ident, dmeIdent)?.toneHz ?? 0);
    expect(tones("GFK", "GFK")).toEqual([1020, 1020, 1020, 1350, 1020]);
    expect(tones("GFK", null)).toEqual([1020, 1020, 1020, 1020, 1020]);
    expect(tones(null, "HML")).toEqual([0, 0, 0, 1350, 0]); // only every 30 s: a DME without a VOR
    expect(SLOT_SEC * 4).toBe(30);
  });
  test("a letter without a code is an error", () => expect(() => morse("Ä")).toThrow("no Morse code"));
});
