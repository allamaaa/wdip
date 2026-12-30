import { describe, expect, it } from "vitest";
import { geodesicDirect, geodesicInverse, latLon } from "../../src/geo/geodesy.ts";
import { BearingIndicator } from "../../src/instruments/bearingIndicator.ts";
import { SixPack } from "../../src/instruments/sixPack.ts";
import { SlavedCompass } from "../../src/instruments/slavedCompass.ts";
import { NavReceiver } from "../../src/nav/radios.ts";
import type { Sensors } from "../../src/sim/flightModel.ts";
import { angleDifference, degMag, degTrue, trueToMagnetic, variationEast } from "../../src/units/angles.ts";
import { meters } from "../../src/units/quantity.ts";
import { stations } from "../navData.ts";

const PLACE = latLon(47.95, -97.18), VARIATION = variationEast(2.8), STEP = 1 / 20;
const facing = (headingTrueDeg: number): Sensors => ({ headingTrue: degTrue(headingTrueDeg) }) as Sensors;
const error = (c: SlavedCompass, headingTrueDeg: number, variation = VARIATION): number => angleDifference(trueToMagnetic(degTrue(headingTrueDeg), variation), c.read().heading);

describe("slaved compass", () => {
  it("shows the magnetic heading for an hour, also in turns, while the free gyro drifts", () => {
    const compass = new SlavedCompass(facing(90), PLACE, VARIATION), free = new SixPack({ ...facing(90), staticPressurePsf: 2000, totalPressurePsf: 2030 } as Sensors, PLACE, VARIATION);
    let worst = 0, heading = 90;
    for (let t = 0; t < 3600; t += STEP) {
      // Two minutes straight, then two minutes of standard-rate turn, and so on.
      heading += t % 240 < 120 ? 0 : 3 * STEP;
      compass.update(facing(heading), PLACE, VARIATION, STEP);
      free.update({ ...facing(heading), staticPressurePsf: 2000, totalPressurePsf: 2030, specificForceDownG: -1, specificForceRightG: 0, pitchDeg: 0, rollDeg: 0 } as Sensors, PLACE, STEP);
      worst = Math.max(worst, Math.abs(error(compass, heading)));
      expect(compass.read().flag).toBe(false);
    }
    expect(worst).toBeLessThan(0.1);
    expect(angleDifference(trueToMagnetic(degTrue(heading), VARIATION), free.read().headingIndicated)).toBeGreaterThan(10);
  });
  it("follows a change of the variation at 3 degrees per minute, from both sides, with a flag from 5 degrees on", () => {
    const rates: number[] = [];
    for (const change of [-8, 8]) {
      const compass = new SlavedCompass(facing(200), PLACE, VARIATION), other = variationEast(2.8 + change);
      compass.update(facing(200), PLACE, other, STEP);
      const start = error(compass, 200, other);
      expect(start).toBeCloseTo(-change, 1); // More variation to the east makes the magnetic heading smaller.
      expect(compass.read().flag).toBe(true);
      let flagged = 0, t = 0;
      for (; t < 60; t += STEP) { compass.update(facing(200), PLACE, other, STEP); if (compass.read().flag) flagged += STEP; }
      rates.push(Math.abs(error(compass, 200, other) - start));
      expect(Math.abs(flagged - 60)).toBeLessThan(5);
      for (; t < 180; t += STEP) compass.update(facing(200), PLACE, other, STEP);
      expect(compass.read().flag).toBe(false);
      expect(error(compass, 200, other)).toBeCloseTo(0, 1);
    }
    // The gyro drifts by 0.19 degrees per minute meanwhile, with the correction from one side and against it from the other.
    expect(Math.abs((rates[0]! + rates[1]!) / 2 - 3)).toBeLessThan(0.03);
    expect(Math.abs(rates[0]! - rates[1]!) / 2).toBeCloseTo(0.19, 1);
  });
  it("is aligned at once where an instructor puts the aircraft", () => {
    const compass = new SlavedCompass(facing(10), PLACE, VARIATION), there = latLon(46.9, -96.8);
    compass.jump(facing(250), there, variationEast(1.5));
    expect(error(compass, 250, variationEast(1.5))).toBeCloseTo(0, 9);
    compass.update(facing(250), there, variationEast(1.5), STEP);
    expect(error(compass, 250, variationEast(1.5))).toBeCloseTo(0, 2);
  });
});

describe("bearing pointers", () => {
  const vor = stations.vors.find((v) => v.ident === "GFK")!;
  it("point to the VOR from every side, with the station's own declination", () => {
    for (let radial = 0; radial < 360; radial += 23) {
      const position = geodesicDirect(vor.position, degTrue(radial), meters(20_000)), receiver = new NavReceiver({ active: vor.frequency, standby: vor.frequency, obs: degMag(0) }, stations);
      receiver.update({ position, altitude: vor.elevation + 3000 }, 100);
      const card = degMag(radial * 3 + 40), rmi = new BearingIndicator();
      rmi.update({ nav1: receiver.radial, nav2: null }, card, 100);
      const { nav1, nav2 } = rmi.read(card), back = geodesicInverse(vor.position, position).initialBearing;
      // From the station outward: the reverse of that radial is what the head of the pointer shows on the card.
      expect(angleDifference(degMag(card + nav1), degMag(back - vor.declination + 180)), `${radial}`).toBeCloseTo(0, 1);
      expect(nav2).toBe(90);
    }
  });
  it("rest to the right without a station, wherever the aircraft turns, and move smoothly to a new one", () => {
    const rmi = new BearingIndicator();
    for (let h = 0; h < 360; h += 10) { rmi.update({ nav1: null, nav2: null }, degMag(h), 0.1); expect(rmi.read(degMag(h))).toEqual({ nav1: 90, nav2: 90 }); }
    const card = degMag(30);
    let last = 90;
    for (let t = 0; t < 4; t += STEP) {
      rmi.update({ nav1: degMag(180), nav2: null }, card, STEP); // The station is in the north: 330 degrees clockwise from the nose.
      const { nav1 } = rmi.read(card);
      expect(Math.abs(angleDifference(degMag(last), degMag(nav1)))).toBeLessThan(17);
      last = nav1;
    }
    expect(last).toBeCloseTo(330, 1);
    // It goes with the card in a turn, without a lag of its own.
    rmi.update({ nav1: degMag(180), nav2: null }, degMag(70), STEP);
    expect(rmi.read(degMag(70)).nav1).toBeCloseTo(290, 1);
    for (let t = 0; t < 5; t += STEP) rmi.update({ nav1: null, nav2: null }, degMag(70), STEP);
    expect(rmi.read(degMag(70)).nav1).toBeCloseTo(90, 1);
  });
  it("rest on a localizer, which has no radials", () => {
    const loc = stations.locs.find((l) => l.ident === "IGFK")!, receiver = new NavReceiver({ active: loc.frequency, standby: loc.frequency, obs: degMag(0) }, stations);
    receiver.update({ position: geodesicDirect(loc.position, degTrue(loc.courseTrue + 180), meters(12_000)), altitude: loc.elevation + 2000 }, 100);
    expect(receiver.reading.receiving).toBe("localizer");
    expect(receiver.radial).toBeNull();
  });
});
