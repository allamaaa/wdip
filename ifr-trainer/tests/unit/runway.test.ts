/** Paint and lights against the numbers printed in FAA AC 150/5340-1M, AC 150/5340-30J and Order JO 6850.2C. */
import { describe, expect, it } from "vitest";
import { placeGlyphs } from "../../src/scenery/glyphs.ts";
import { runwayLights, type Light, type LitEnd } from "../../src/scenery/lights.ts";
import { endMarkings, sharedMarkings, thresholdStripes, type MarkedEnd, type Paint } from "../../src/scenery/markings.ts";

const box = ({ outline }: Paint): { left: number; right: number; from: number; to: number } => ({
  left: Math.min(...outline.map(([x]) => x)), right: Math.max(...outline.map(([x]) => x)), from: Math.min(...outline.map(([, y]) => y)), to: Math.max(...outline.map(([, y]) => y)),
});
const precision: MarkedEnd = { ident: "35L", type: "PIR", instrument: true }, other: MarkedEnd = { ...precision, ident: "17R" };
const nonprecision: MarkedEnd = { ident: "09", type: "NPI", instrument: true }, basic: MarkedEnd = { ident: "27", type: "BSC", instrument: false };
const boxes = (end: MarkedEnd, length: number, width: number): ReturnType<typeof box>[] => endMarkings(end, length, width).map(box);

describe("markings", () => {
  it("has the published number of threshold stripes", () => {
    // Table 2-2 counts both sides together.
    expect([60, 75, 100, 150, 200].map((w) => 2 * thresholdStripes(w))).toEqual([4, 6, 8, 12, 16]);
    const stripes = boxes(precision, 7351, 150).filter((b) => b.from === 20);
    expect(stripes).toHaveLength(12);
    for (const s of stripes) expect([s.to, s.right - s.left]).toEqual([170, 5.75]);
    const lefts = stripes.map((s) => s.left).sort((a, b) => a - b), gaps = lefts.slice(1).map((x, i) => x - lefts[i]! - 5.75);
    expect([...new Set(gaps)].sort()).toEqual([11.5, 5.75]);
    expect(gaps[5]).toBe(11.5);
  });
  it("puts letter and number where they belong", () => {
    const rows = [...new Set(boxes(precision, 7351, 150).filter((b) => b.from > 170 && b.to < 400).map((b) => `${b.from}-${b.to}`))];
    expect(rows).toEqual(["210-270", "290-350"]);
    expect(boxes(nonprecision, 6302, 100).filter((b) => b.from > 170 && b.to < 400).map((b) => [b.from, b.to])).toEqual([[207, 270]]); // The tail of the 9
    expect(boxes(basic, 3801, 75).map((b) => [b.from, b.to])).toEqual([[20, 80], [20, 80]]); // Nothing but the number
  });
  it("writes single numbers without a zero, and spaces them as published", () => {
    expect(boxes({ ...basic, ident: "09" }, 3801, 75)).toHaveLength(1);
    const places = (text: string, width: number): number[][] => placeGlyphs(text, width).map(({ glyph, right }) => [right, right + glyph.width]);
    expect(places("36", 150)).toEqual([[-27.5, -7.5], [7.5, 27.5]]);
    const [first, second] = places("11", 150);
    expect(second![0]! - first![1]!).toBe(20);
    expect(places("27", 60)).toEqual([[-26.5, -6.5], [3.5, 26.5]]); // Narrower, to stay 2 ft from the edge
    expect(() => placeGlyphs("27", 50)).toThrow(/does not fit/);
  });
  it("can write every runway number", () => {
    for (let n = 1; n <= 36; n++) {
      for (const letter of ["", "L", "R", "C"]) {
        for (const width of [60, 75, 100, 150, 200]) {
          for (const b of boxes({ ident: String(n).padStart(2, "0") + letter, type: "BSC", instrument: false }, 5000, width)) expect(Math.max(-b.left, b.right)).toBeLessThanOrEqual(width / 2 - 2);
        }
      }
    }
  });
  it("paints the aiming point and the touchdown zone of a precision runway", () => {
    const aiming = boxes(precision, 7351, 150).filter((b) => b.from === 1020);
    expect(aiming).toEqual([{ left: 36, right: 66, from: 1020, to: 1170 }, { left: -66, right: -36, from: 1020, to: 1170 }]);
    const zone = (length: number): Record<string, number> => {
      const counts: Record<string, number> = {};
      for (const b of boxes(precision, length, 150).filter((b) => b.to - b.from === 75)) { counts[b.from] = (counts[b.from] ?? 0) + 1; expect(b.right - b.left).toBe(6); }
      return counts;
    };
    expect(zone(9001)).toEqual({ 520: 6, 1520: 4, 2020: 4, 2520: 2, 3020: 2 });
    expect(zone(7351)).toEqual({ 520: 6, 1520: 4, 2020: 4, 2520: 2 }); // Nothing within 900 ft of the midpoint
  });
  it("paints an aiming point on nonprecision runways from 4,200 ft on, and never on basic ones", () => {
    const has = (end: MarkedEnd, length: number): boolean => boxes(end, length, 100).some((b) => b.from === 1020);
    expect([has(nonprecision, 6302), has(nonprecision, 3901), has({ ...nonprecision, instrument: false }, 6302), has(basic, 6302)]).toEqual([true, false, false, false]);
  });
  it.each([[7351, 150], [9001, 150], [6702, 100], [3300, 60], [3801, 75], [5003, 100]])("divides the centerline of a %i ft runway evenly", (length, width) => {
    const stripes = sharedMarkings(width === 150 ? precision : basic, width === 150 ? other : { ...basic, ident: "09" }, length, width).map(box).filter((b) => b.left === -b.right);
    const start = width === 150 ? 390 : 120, lengths = stripes.map((s) => s.to - s.from), gaps = stripes.slice(1).map((s, i) => s.from - stripes[i]!.to);
    expect(stripes[0]!.from).toBe(start);
    expect(stripes.at(-1)!.to).toBeCloseTo(length - start, 6);
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(80);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(120);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(40);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(80);
    expect(lengths[0]).toBe(120);
    lengths.forEach((l, i) => expect(l).toBeCloseTo(lengths[lengths.length - 1 - i]!, 6));
  });
  it("paints edges on precision runways only", () => {
    const edges = (a: MarkedEnd, b: MarkedEnd): number => sharedMarkings(a, b, 7351, 150).map(box).filter((m) => m.to - m.from === 7351).length;
    expect([edges(precision, other), edges(nonprecision, { ...nonprecision, ident: "27" })]).toEqual([2, 0]);
  });
  it("stays on the pavement", () => {
    for (const [end, length, width] of [[precision, 7351, 150], [nonprecision, 6302, 100], [{ ...nonprecision, ident: "17L" }, 3901, 75], [basic, 3300, 60]] as const) {
      for (const b of [...endMarkings(end, length, width), ...sharedMarkings(end, end, length, width)].map(box)) {
        expect(Math.max(-b.left, b.right)).toBeLessThanOrEqual(width / 2);
        expect(b.from).toBeGreaterThanOrEqual(0);
        expect(b.to).toBeLessThanOrEqual(length);
      }
    }
  });
});

describe("lights", () => {
  const plain: LitEnd = { instrument: true, approachLights: null, reil: false, papi: null };
  const row = (lights: Light[], up: number, end: 0 | 1 = 0): Light[] => lights.filter((l) => l.up === up && l.end === end).sort((a, b) => a.right - b.right);
  const edge = (lights: Light[]): Light[] => lights.filter((l) => l.end === 0 && l.up > 0 && l.right > 0 && l.papiDeg === null);

  it("spaces the edge lights evenly and at most 200 ft apart, 10 ft outside the runway", () => {
    const lights = edge(runwayLights([plain, plain], 7351, 150, "HIGH")), ups = [-10, ...lights.map((l) => l.up), 7361], steps = ups.slice(1).map((u, i) => u - ups[i]!);
    expect(new Set(lights.map((l) => l.right))).toEqual(new Set([85]));
    expect(Math.max(...steps)).toBeLessThanOrEqual(200);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-6);
  });
  it("shows yellow on the last 2,000 ft, or half of a short runway, and only to instrument runways", () => {
    for (const [length, caution] of [[7351, 2000], [3000, 1500]] as const) {
      const lights = edge(runwayLights([plain, { ...plain, instrument: false }], length, 100, "MED"));
      for (const l of lights) expect([l.front?.color, l.back?.color]).toEqual([length - l.up < caution ? "yellow" : "white", "white"]);
      expect(lights.some((l) => l.front?.color === "yellow")).toBe(true);
    }
  });
  it("marks the threshold green from outside and red from the runway", () => {
    const lights = row(runwayLights([plain, { ...plain, instrument: false }], 5000, 100, "MED"), -10);
    expect(lights.map((l) => l.right)).toEqual([-60, -50, -40, -30, 30, 40, 50, 60]);
    for (const l of lights) expect([l.front?.color, l.back?.color]).toEqual(["green", "red"]);
    expect(row(runwayLights([plain, { ...plain, instrument: false }], 5000, 100, "MED"), -10, 1)).toHaveLength(6);
  });
  it("builds the MALSR of Order JO 6850.2C", () => {
    const lights = runwayLights([{ ...plain, approachLights: "MALSR" }, plain], 9001, 150, "HIGH"), at = (up: number): Light[] => row(lights, up);
    expect(at(-10).filter((l) => l.front?.color === "green").map((l) => l.right)).toEqual(Array.from({ length: 18 }, (_, i) => -85 + 10 * i));
    for (const station of [200, 400, 600, 800, 1200, 1400]) expect(at(-station).map((l) => l.right)).toEqual([-5, -2.5, 0, 2.5, 5]);
    expect(at(-1000)).toHaveLength(15);
    expect([at(-1000)[0]!.right, at(-1000)[14]!.right]).toEqual([-33, 33]); // The bar is 66 ft wide.
    const flashers = [2400, 2200, 2000, 1800, 1600].map((station) => at(-station));
    expect(flashers.every((f) => f.length === 1 && f[0]!.right === 0 && f[0]!.flash?.periodSec === 0.5)).toBe(true);
    // They run toward the runway.
    flashers.reduce((before, [f]) => { expect(f!.flash!.atSec).toBeGreaterThan(before); return f!.flash!.atSec; }, -1);
    expect(Math.min(...lights.map((l) => l.up))).toBe(-2400);
  });
  it("flashes both runway end identifier lights together, 40 ft from the runway", () => {
    const lights = runwayLights([{ ...plain, reil: true }, plain], 5000, 100, "MED").filter((l) => l.flash);
    expect(lights.map((l) => [l.right, l.toeOutDeg, l.aimUpDeg, l.flash])).toEqual([[-90, 15, 10, { periodSec: 0.5, atSec: 0 }], [90, 15, 10, { periodSec: 0.5, atSec: 0 }]]);
  });
  it("sets the PAPI units to the published angles, the steepest next to the runway", () => {
    const papi = (code: string): [number, number][] => runwayLights([{ ...plain, papi: { code, angleDeg: 3, distanceFt: 1000 } }, plain], 5000, 100, "MED")
      .filter((l) => l.papiDeg !== null).map((l) => [l.right, Math.round((l.papiDeg! - 3) * 60)]);
    expect(papi("P4L")).toEqual([[-100, 30], [-130, 10], [-160, -10], [-190, -30]]);
    expect(papi("P4R")).toEqual([[100, 30], [130, 10], [160, -10], [190, -30]]);
    expect(papi("P2L")).toEqual([[-100, 15], [-130, -15]]);
  });
  it("lights nothing on a runway without lights", () => expect(runwayLights([plain, plain], 5000, 100, null)).toEqual([]));
});
