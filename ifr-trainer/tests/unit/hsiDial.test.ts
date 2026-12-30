import { describe, expect, it } from "vitest";
import { geodesicDirect } from "../../src/geo/geodesy.ts";
import { YELLOW, type Context } from "../../src/gauges/gauge.ts";
import { hsiDial } from "../../src/gauges/navDials.ts";
import { HsiIndicator, NavReceiver } from "../../src/nav/radios.ts";
import { courseFrame } from "../../src/nav/stations.ts";
import { DEG, degMag, degTrue } from "../../src/units/angles.ts";
import { meters } from "../../src/units/quantity.ts";
import { stations } from "../navData.ts";

interface Shape { readonly color: string; readonly points: readonly (readonly [number, number])[] }
/** A canvas that only notes where filled shapes with corners are, as they are seen on the dial. */
function seenShapes(draw: (ctx: Context) => void): readonly Shape[] {
  const shapes: Shape[] = [], saved: number[] = [];
  let turn = 0, path: [number, number][] = [], fillStyle = "";
  const add = (x: number, y: number): void => { path.push([x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]); };
  const own: Record<string, unknown> = {
    save: () => saved.push(turn), restore: () => { turn = saved.pop()!; }, rotate: (a: number) => { turn += a; }, beginPath: () => { path = []; }, moveTo: add, lineTo: add,
    fill: () => { if (path.length) shapes.push({ color: fillStyle, points: path }); },
  };
  draw(new Proxy(own, { get: (o, key) => o[key as string] ?? (() => {}), set: (_, key, value) => { if (key === "fillStyle") fillStyle = value as string; return true; } }) as unknown as Context);
  expect(saved).toEqual([]);
  return shapes;
}
/** The deviation bar is the only yellow bar that is 50 long. */
function bar(value: Parameters<typeof hsiDial.hands>[1]): { readonly right: number; readonly up: number; readonly direction: readonly [number, number] } {
  const found = seenShapes((ctx) => hsiDial.hands(ctx, value)).filter((s) => s.color === YELLOW && s.points.length === 4 && Math.abs(Math.hypot(s.points[1]![0] - s.points[2]![0], s.points[1]![1] - s.points[2]![1]) - 50) < 1e-6);
  expect(found.length).toBe(1);
  const p = found[0]!.points, middle = (k: 0 | 1): number => p.reduce((n, q) => n + q[k], 0) / 4;
  return { right: middle(0), up: -middle(1), direction: [p[1]![0] - p[2]![0], -(p[1]![1] - p[2]![1])] };
}

describe("HSI", () => {
  const loc = stations.locs.find((l) => l.ident === "IGFK")!, card = (heading: number) => ({ heading: degMag(heading), flag: false });
  const front = degMag(Math.round(loc.courseMag!));
  /** What the HSI shows on NAV 1 at a place near the localizer: `behind` the antenna on the approach side, and to the right of the course as seen on the approach. */
  const at = (behindM: number, rightDeg: number, heading: number, course = front) => {
    const receiver = new NavReceiver({ active: loc.frequency, standby: loc.frequency, obs: degMag(0) }, stations), hsi = new HsiIndicator(course, receiver);
    const position = geodesicDirect(loc.position, degTrue(loc.courseTrue + 180 - rightDeg), meters(behindM)), antenna = { position, altitude: loc.elevation + 1500 };
    receiver.update(antenna, 100);
    hsi.update(100);
    expect(courseFrame(loc, loc.courseTrue, position, antenna.altitude).right * rightDeg * behindM).toBeGreaterThan(0);
    return { value: { reading: hsi.reading, course, card: card(heading), headingBug: 0 }, needle: receiver.reading.lateral };
  };

  it("shows the course on the side where it is, on the approach, outbound, and crossing it", () => {
    // Aircraft to the right of the course by one degree. The way to the course is to the left on the approach, to the right outbound.
    for (const [heading, side] of [[front, -1], [front + 180, 1], [front + 30, -1], [front + 210, 1]] as const) {
      const { value } = at(12_000, 1, degMag(heading)), seen = bar(value);
      expect(Math.sign(seen.right), `${heading}`).toBe(side);
      // The bar lies along the course.
      const angle = (front - heading) * DEG;
      expect(Math.abs(seen.direction[0] * Math.cos(angle) - seen.direction[1] * Math.sin(angle))).toBeLessThan(1e-6);
    }
  });
  it("does not reverse on the back course while the front course is set, but the needle of the NAV 1 gauge does", () => {
    // Beyond the antenna, flying the back course toward the airport: heading opposite to the front course, aircraft right of the line as seen on the approach, so left of the line as the pilot sees it.
    const receiver = new NavReceiver({ active: loc.frequency, standby: loc.frequency, obs: front }, stations), hsi = new HsiIndicator(front, receiver);
    receiver.update({ position: geodesicDirect(loc.position, degTrue(loc.courseTrue + 1), meters(12_000)), altitude: loc.elevation + 1500 }, 100);
    hsi.update(100);
    expect(receiver.reading.receiving).toBe("localizer");
    const value = { reading: hsi.reading, course: front, card: card(degMag(front + 180)), headingBug: 0 };
    expect(bar(value).right).toBeGreaterThan(5);
    expect(receiver.reading.lateral).toBeLessThan(0);
    // With the course of the back course on the arrow it is wrong here too, which is why the front course has to be set.
    expect(bar({ ...value, course: degMag(front + 180) }).right).toBeLessThan(-5);
  });
  it("has full scale at five dots, for the localizer and for the VOR", () => {
    const { value } = at(12_000, loc.halfWidthDeg / 2, front);
    // Half of the way to full scale: 2.5 dots of 8 units.
    expect(Math.abs(bar(value).right)).toBeCloseTo(20, 1);
    const vor = stations.vors.find((v) => v.ident === "GFK")!, receiver = new NavReceiver({ active: vor.frequency, standby: vor.frequency, obs: degMag(0) }, stations), hsi = new HsiIndicator(degMag(90), receiver);
    receiver.update({ position: geodesicDirect(vor.position, degTrue(94 + vor.declination), meters(20_000)), altitude: vor.elevation + 3000 }, 100);
    hsi.update(100);
    // Radial 094 with course 090: the course is 4 of 10 degrees to the left.
    const seen = bar({ reading: hsi.reading, course: degMag(90), card: card(90), headingBug: 0 });
    expect(seen.right).toBeCloseTo(-16, 1);
    expect(hsi.reading.toFrom).toBe("from");
  });
  it("moves the glideslope pointer two dots at full scale, and hides it without a signal", () => {
    const pointer = (vertical: number, glideslopeFlag = false) => seenShapes((ctx) => hsiDial.hands(ctx, { reading: { ...at(12_000, 0.01, front).value.reading, vertical, glideslopeFlag }, course: front, card: card(front), headingBug: 0 }))
      .filter((s) => s.color === YELLOW && s.points.length === 3).map((s) => Math.round(s.points[0]![1] * 1e6) / 1e6);
    // A fly-up signal puts the pointer above the middle, as the needle of the NAV 1 gauge.
    expect(pointer(1)).toEqual([-26]);
    expect(pointer(-0.5)).toEqual([13]);
    expect(pointer(0.4, true)).toEqual([]);
  });
  it("draws again only when something has visibly moved", () => {
    const { value } = at(12_000, 1, front), text = (v: typeof value) => hsiDial.shows(v).map((x) => (typeof x === "number" ? Math.round(x) : x)).join();
    expect(text({ ...value, card: card(degMag(front + 0.04)) })).toBe(text(value));
    expect(text({ ...value, card: card(degMag(front + 0.2)) })).not.toBe(text(value));
    expect(text({ ...value, card: { ...value.card, flag: true } })).not.toBe(text(value));
  });
});
