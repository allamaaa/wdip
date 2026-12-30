import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { TYPE } from "../../src/cockpit/faces.ts";
import { areaScale, Head, LEVER_POINTS, onPanel, project, sight, viewsFor, type Camera, type ViewName, type Viewport } from "../../src/cockpit/head.ts";
import {
  ACTIVE_READOUTS, AREAS, AUTOPILOT_UNIT, controlAt, DME_READOUT, DME_UNIT, edges, flapHandleY, flapPosition, INERT, inertAt, LARGE, layoutOf, leverPlace, MARKER_LAMPS, MODE_DISPLAY, place, PLACARD,
  PUSH_PULL, RADIO_UNITS, REST, SLOTS, SMALL, STACK, type Place, type Rect, yokePartAt, YOKE_SWITCHES,
} from "../../src/cockpit/layout.ts";
import { NUMERALS, SMALL_NUMERALS } from "../../src/gauges/gauge.ts";
import { DEG } from "../../src/units/angles.ts";
import { SceneFrame } from "../../src/view/frame.ts";
import { depthPart, placeEye } from "../../src/view/worldView.ts";
import { SCREWS } from "../../tools/cockpit/cabin.ts";
import { ALL_PANELS, nameOf } from "../panels.ts";

const LAYOUTS = ALL_PANELS.map((p) => [nameOf(p), layoutOf(p)] as const);
/** Every place that a control has in any panel. */
const ALL_PLACES = [...new Map(LAYOUTS.flatMap(([, l]) => l.places).map((p) => [`${p.id} ${p.x} ${p.y}`, p])).values()];
const ROUNDS = Object.entries(SLOTS);

/** The page at 1080p with the browser's own bars, less the header and the margins of the page. */
const FULL_HD: Viewport = { width: 1892, height: 876 };
const SIZES: readonly Viewport[] = [FULL_HD, { width: 1892, height: 1016 }, { width: 2532, height: 1296 }, { width: 1338, height: 704 }, { width: 996, height: 700 }, { width: 506, height: 348 }, { width: 378, height: 565 }, { width: 340, height: 420 }];
const lookingAt = (view: ViewName, viewport: Viewport): { head: Head; camera: Camera } => {
  const head = new Head();
  head.camera(0, viewport);
  head.select(view);
  return { head, camera: head.camera(10, viewport) };
};
const outline = (p: Place): Rect => (p.kind === "knob" ? { x: p.x, y: p.y, w: 2 * p.radius, h: 2 * p.radius } : p);
const apart = (a: Rect, b: Rect): boolean => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
const inside = (a: Rect, b: Rect): boolean => { const [i, o] = [edges(a), edges(b)]; return i.left >= o.left && i.right <= o.right && i.top >= o.top && i.bottom <= o.bottom; };

describe("panel layout", () => {
  it.each(LAYOUTS)("fills every slot once, and has every control once: %s", (_, { gauges, covers, places }) => {
    expect(new Set(places.map((p) => p.id)).size).toBe(places.length);
    expect(new Set(gauges.map((g) => g.id)).size).toBe(gauges.length);
    expect([...gauges, ...covers].map((g) => `${g.x} ${g.y} ${g.dial}`).sort()).toEqual(ROUNDS.map(([, g]) => `${g.x} ${g.y} ${g.dial}`).sort());
  });
  it.each(LAYOUTS)("keeps instruments and controls apart: %s", (_, { places: PLACES }) => {
    for (const [i, [name, a]] of ROUNDS.entries()) {
      for (const [other, b] of ROUNDS.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${name} and ${other}`).toBeGreaterThan(a.bezel + b.bezel);
      for (const p of PLACES) expect(Math.hypot(a.x - p.x, a.y - p.y), `${name} and ${p.id}`).toBeGreaterThanOrEqual(a.bezel + (p.kind === "knob" ? p.radius : p.id.startsWith("timer") ? p.w / 2 : 0));
      expect(apart({ ...a, w: 2 * a.bezel, h: 2 * a.bezel }, STACK), name).toBe(true);
    }
    for (const [i, a] of PLACES.entries()) for (const b of PLACES.slice(i + 1)) {
      // One knob sits on top of the other.
      if (a.kind === "knob" && b.kind === "knob" && a.x === b.x && a.y === b.y) { expect(b.height).toBeGreaterThan(a.height); expect(b.radius).toBeLessThan(a.radius); continue; }
      expect(apart(outline(a), outline(b)), `${a.id} and ${b.id}`).toBe(true);
    }
  });
  it("keeps the readouts and lamps of the stack in their units, apart from the controls", () => {
    const parts: [Rect, Rect][] = [[DME_READOUT, DME_UNIT], ...Object.values(MARKER_LAMPS).map((l): [Rect, Rect] => [l, DME_UNIT]), [MODE_DISPLAY, AUTOPILOT_UNIT],
      ...(["nav1", "nav2", "com"] as const).map((n): [Rect, Rect] => [ACTIVE_READOUTS[n], RADIO_UNITS[n]])];
    for (const [part, unit] of parts) {
      expect(inside(part, unit)).toBe(true);
      expect(inside(unit, STACK)).toBe(true);
      for (const p of ALL_PLACES) expect(apart(part, outline(p)), p.id).toBe(true);
    }
  });
  it("moves the levers as their positions say", () => {
    for (const p of [0, 1 / 3, 1]) expect(flapPosition(flapHandleY(p))).toBeCloseTo(p, 12);
    expect(flapHandleY(1)).toBeLessThan(flapHandleY(0)); // Up is up.
    expect([flapPosition(0), flapPosition(900)]).toEqual([1, 0]);
    for (const id of ["throttle", "mixture"] as const) {
      const at = (p: number): number => leverPlace(place("lever", id), { ...REST, [id]: p }).height;
      expect([at(0), at(1)]).toEqual([PUSH_PULL[id].out, PUSH_PULL[id].in]);
      expect(at(1)).toBeLessThan(at(0)); // Pushed in means full throttle, and full rich.
    }
  });
  it("puts no screw, placard or part without a function where something else is", () => {
    const rounds = Object.values(SLOTS);
    for (const [i, a] of INERT.entries()) {
      for (const g of rounds) expect(Math.hypot(a.x - g.x, a.y - g.y), a.label).toBeGreaterThan(g.bezel + a.w / 2);
      for (const p of ALL_PLACES) expect(apart(a, outline(p)), `${a.label} and ${p.id}`).toBe(true);
      for (const b of INERT.slice(i + 1)) expect(apart(a, b), `${a.label} and ${b.label}`).toBe(true);
    }
    for (const [x, y] of SCREWS) {
      const screw: Rect = { x, y, w: 9, h: 9 }, name = `screw ${x} ${y}`;
      for (const g of rounds) expect(Math.hypot(x - g.x, y - g.y), name).toBeGreaterThan(g.bezel + 4);
      for (const p of [...ALL_PLACES.map(outline), ...INERT, STACK, PLACARD]) expect(apart(screw, p), `${name} at ${p.x} ${p.y}`).toBe(true);
    }
  });
  it.each(LAYOUTS)("has neither a digital compass nor a second heading selector: %s", (_, { gauges, places }) => {
    expect(gauges.map((g) => g.id)).not.toContain("compass");
    const hsi = gauges.some((g) => g.id === "hsi");
    expect(places.filter((p) => /^(heading|hsi)/.test(p.id)).map((p) => p.id).sort()).toEqual(hsi ? ["headingBug", "hsi.course"] : ["headingBug", "headingCard"]);
  });
});

describe("views", () => {
  it("project like the camera that draws the picture", () => {
    for (const viewport of SIZES) for (const view of viewsFor(viewport)) {
      const { head } = lookingAt(view, viewport);
      head.drag(37, -21, viewport);
      const c = head.camera(0, viewport), camera = new PerspectiveCamera(c.highDeg, viewport.width / viewport.height, 1, 10_000);
      camera.position.set(...c.at);
      camera.rotation.set(c.pitchDeg * DEG, -c.yawDeg * DEG, 0, "YXZ");
      camera.updateMatrixWorld();
      for (const [x, y, h] of [[0, 0, 0], [188, 235, 7], [420, 259, 26]] as const) {
        const seen = new Vector3(...onPanel(x, y, h)).project(camera), mine = project(c, viewport, onPanel(x, y, h))!;
        expect(mine.x).toBeCloseTo((seen.x + 1) / 2 * viewport.width, 6);
        expect(mine.y).toBeCloseTo((1 - seen.y) / 2 * viewport.height, 6);
      }
    }
  });
  it("agree with the view outside: the same direction is at the same pixel", () => {
    const home = { latDeg: 47.44, lonDeg: -97.02 }, frame = new SceneFrame(home), far = 1e7;
    let worst = 0;
    for (const viewport of SIZES) for (const view of viewsFor(viewport)) for (const [headingTrueDeg, pitchDeg, rollDeg] of [[0, 0, 0], [357, 4, 0], [143, -9, 38], [271, 12, -55]] as const) {
      const { head } = lookingAt(view, viewport), pose = { position: { latDeg: 47.9, lonDeg: -97.2 }, heightM: 900, headingTrueDeg, pitchDeg, rollDeg };
      if (rollDeg) head.drag(80, 40, viewport);
      const c = head.camera(0, viewport), outside = new PerspectiveCamera(c.highDeg, viewport.width / viewport.height, 1, 10 * far), { forward, right, up } = frame.attitude(pose);
      placeEye(outside, frame, pose, c);
      for (const [x, y] of [[0, 0], [0.2, 0.1], [-0.25, -0.05]] as const) {
        const mine = project(c, viewport, [x * 1e9, y * 1e9, -1e9])!, at = [0, 1, 2].map((i) => outside.position.getComponent(i) + (forward[i]! + right[i]! * x + up[i]! * y) * far);
        const seen = new Vector3(...(at as [number, number, number])).project(outside);
        worst = Math.max(worst, Math.hypot((seen.x + 1) / 2 * viewport.width - mine.x, (1 - seen.y) / 2 * viewport.height - mine.y));
      }
    }
    expect(worst).toBeLessThan(0.5);
  });
  it("show the whole panel and the horizon to a pilot who does not move, at full HD and larger", () => {
    for (const viewport of SIZES.slice(0, 4)) {
      const { camera } = lookingAt("pilot", viewport), { left, right, top, bottom } = edges(AREAS.panel);
      for (const [x, y] of [[left, top], [right, top], [left, bottom], [right, bottom]] as const) {
        const p = project(camera, viewport, onPanel(x, y))!;
        expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(viewport.width);
        expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(viewport.height);
      }
      const horizon = project(camera, viewport, [0, 0, -1e9])!;
      expect(horizon.x).toBeGreaterThan(0); expect(horizon.y).toBeGreaterThan(viewport.height * 0.08);
    }
  });
  it("show all round instruments and the horizon on every phone", () => {
    for (const viewport of SIZES.slice(4)) {
      const { camera } = lookingAt("pilot", viewport), { left, right, top, bottom } = edges(AREAS.instruments);
      for (const [x, y] of [[left, top], [right, top], [left, bottom], [right, bottom]] as const) {
        const p = project(camera, viewport, onPanel(x, y))!;
        expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(viewport.width); expect(p.y).toBeLessThan(viewport.height);
      }
      expect(project(camera, viewport, [0, 0, -1e9])!.y).toBeGreaterThan(0);
    }
  });
  it("fill the picture with the chosen part, and stay in front of the seat", () => {
    for (const viewport of SIZES) for (const view of viewsFor(viewport)) {
      if (view === "pilot" || view === "levers") continue;
      const { camera } = lookingAt(view, viewport), { left, right, top, bottom } = edges(AREAS[view]), a = project(camera, viewport, onPanel(left, top))!, b = project(camera, viewport, onPanel(right, bottom))!;
      expect(a.x).toBeGreaterThan(-1e-6); expect(a.y).toBeGreaterThan(-1e-6); expect(b.x).toBeLessThan(viewport.width + 1e-6); expect(b.y).toBeLessThan(viewport.height + 1e-6);
      expect(Math.max((b.x - a.x) / viewport.width, (b.y - a.y) / viewport.height)).toBeCloseTo(1, 9);
      expect(camera.at[2]).toBeLessThan(150);
    }
  });
  it("shows all levers and their names from above, as large as they fit", () => {
    for (const viewport of SIZES) {
      const { camera } = lookingAt("levers", viewport), far = LEVER_POINTS.map((p) => { const a = project(camera, viewport, p)!; return Math.max(Math.abs(a.x / viewport.width - 0.5), Math.abs(a.y / viewport.height - 0.5)) * 2; });
      expect(Math.max(...far)).toBeLessThan(1); expect(Math.max(...far)).toBeGreaterThan(0.95);
      expect(camera.at[2]).toBeLessThan(150);
      // Even pulled out, the knobs do not cover the names above them.
      for (const id of ["throttle", "mixture"] as const) {
        const p = place("lever", id), name = project(camera, viewport, onPanel(p.x, p.y - 26))!, knob = project(camera, viewport, onPanel(p.x, p.y - p.h / 2, p.height))!;
        expect(knob.y, id).toBeGreaterThan(name.y);
      }
    }
  });
  it("keeps the yoke indicator of a computer off the instruments and controls", () => {
    for (const viewport of [...SIZES.slice(0, 4), { width: 1572, height: 836 }, { width: 1252, height: 656 }, { width: 996, height: 618 }]) for (const view of viewsFor(viewport)) {
      const { camera } = lookingAt(view, viewport), [wide, high] = viewport.width > 1152 ? [106, 150] : [76, 112];
      for (const { x, y, reach } of [...Object.values(SLOTS).map((g) => ({ ...g, reach: g.dial })), ...ALL_PLACES.map((p) => ({ x: p.x, y: p.y, reach: 0 }))]) {
        const at = project(camera, viewport, onPanel(x, y));
        // It is in the lower left corner: see `.cockpit #yoke` in style.css.
        // The close view of the radios shows a neighboring gauge that the edge of the picture cuts off. It is not there to be read.
        if (view === "radios" && at && at.x < reach * at.scale) continue;
        if (at) expect(at.x - reach * at.scale > wide || at.y + reach * at.scale < viewport.height - high || at.y - reach * at.scale > viewport.height || at.x + reach * at.scale < 0, `${view} ${viewport.width} ${x} ${y}`).toBe(true);
      }
    }
  });
  it("offer parts of the panel only where the whole panel is too small", () => {
    expect(viewsFor(FULL_HD)).toEqual(["pilot", "panel", "levers"]);
    expect(viewsFor({ width: 378, height: 565 })).toEqual(["pilot", "instruments", "radios", "levers"]);
    const head = new Head();
    head.camera(0, FULL_HD);
    head.next(FULL_HD);
    expect(head.view).toBe("panel");
    head.camera(1, { width: 378, height: 565 });
    expect(head.view).toBe("instruments");
    head.camera(1, FULL_HD);
    expect(head.view).toBe("panel");
    head.next(FULL_HD);
    expect(head.view).toBe("levers");
    head.next(FULL_HD);
    expect(head.view).toBe("pilot");
  });
  it("are readable at 1080p", () => {
    const px = (view: ViewName, x: number, y: number, mm: number): number => project(lookingAt(view, FULL_HD).camera, FULL_HD, onPanel(x, y))!.scale * mm;
    const { b1: attitude, c2: vertical, s2: fuel } = SLOTS, digits = ACTIVE_READOUTS.nav1, high = (part: number, { dial }: typeof LARGE): number => part / 100 * dial;
    const seen = {
      gauge: px("panel", attitude.x, attitude.y, 2 * LARGE.dial), numerals: px("panel", vertical.x, vertical.y, high(NUMERALS, LARGE)), small: px("panel", fuel.x, fuel.y, high(SMALL_NUMERALS, SMALL)),
      digits: px("panel", digits.x, digits.y, TYPE.digits), label: px("panel", digits.x, digits.y, TYPE.small),
      pilotNumerals: px("pilot", vertical.x, vertical.y, high(NUMERALS, LARGE)), pilotDigits: px("pilot", digits.x, digits.y, TYPE.digits),
    };
    console.log("sizes in pixels at 1080p", Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, Number(v.toFixed(1))])));
    expect(seen.gauge).toBeGreaterThanOrEqual(200);
    expect(seen.numerals).toBeGreaterThanOrEqual(14);
    expect(seen.small).toBeGreaterThanOrEqual(14);
    expect(seen.digits).toBeGreaterThanOrEqual(26);
    expect(seen.label).toBeGreaterThanOrEqual(10);
    expect(seen.pilotNumerals).toBeGreaterThanOrEqual(11);
    expect(seen.pilotDigits).toBeGreaterThanOrEqual(18);
  });
});

describe("depth", () => {
  it("puts everything in the cockpit in front of everything outside, and changes neither the picture nor the lines of sight", () => {
    const make = (near: number, far: number): PerspectiveCamera => new PerspectiveCamera(45, 2, near, far), cockpit = make(15, 14_000), outside = make(1, 90_000);
    depthPart(cockpit, 0, 0.02);
    depthPart(outside, 0.02, 1);
    depthPart(outside, 0.02, 1); // Doing it for every picture does not add up.
    const depth = (camera: PerspectiveCamera, away: number): number => (new Vector3(0.2 * away, 0.1 * away, -away).applyMatrix4(camera.projectionMatrix).z + 1) / 2;
    const depths = [depth(cockpit, 15), depth(cockpit, 560), depth(cockpit, 560.4), depth(cockpit, 14_000), depth(outside, 1), depth(outside, 500), depth(outside, 90_000)];
    expect([depths[0], depths[3], depths[4], depths[6]].map((d) => Number(d!.toFixed(9)))).toEqual([0, 0.02, 0.02, 1]);
    expect([...depths].sort((a, b) => a - b)).toEqual(depths);
    // Print lies 0.4 mm above the panel: at least four steps of a depth with 24 bits.
    expect((depths[2]! - depths[1]!) * 2 ** 24).toBeGreaterThan(4);
    const plain = make(1, 90_000), at = (camera: PerspectiveCamera): number[] => new Vector3(30, -20, -100).applyMatrix4(camera.projectionMatrix).toArray().slice(0, 2);
    expect(at(outside)).toEqual(at(plain));
    expect(outside.projectionMatrixInverse.elements).toEqual(plain.projectionMatrixInverse.elements);
  });
});

describe("pointing at controls", () => {
  /** Points that belong to a control: its middle, or the rim of an outer knob. Seen from the side, the knob on top hides a part of the rim, never all of it. */
  const targets = (p: Place): readonly (readonly [number, number])[] => {
    if (p.kind !== "knob" || !p.inner) return [[p.x, p.y]];
    const r = (p.radius + p.inner) / 2;
    return [[p.x - r, p.y], [p.x + r, p.y], [p.x, p.y - r], [p.x, p.y + r]];
  };
  const check = (places: readonly Place[], camera: Camera, viewport: Viewport, positions = REST): readonly string[] => {
    const seen: string[] = [];
    for (const each of places) {
      const p = each.kind === "lever" ? leverPlace(each, positions) : each, at = targets(p).map(([x, y]) => project(camera, viewport, onPanel(x, y, p.height)));
      if (at.some((a) => !a || a.x < 0 || a.y < 0 || a.x > viewport.width || a.y > viewport.height)) continue;
      seen.push(p.id);
      expect(at.map((a) => controlAt(sight(camera, viewport, a!.x, a!.y), places, positions)?.id), p.id).toContain(p.id);
    }
    return seen;
  };
  it.each(LAYOUTS)("finds each control where it is seen, in every view and size, also with a turned head and zoomed: %s", (_, { places: PLACES }) => {
    for (const viewport of SIZES) {
      const seen = new Set<string>();
      for (const view of viewsFor(viewport)) {
        const { head, camera } = lookingAt(view, viewport), here = check(PLACES, camera, viewport);
        for (const id of here) seen.add(id);
        if (view === "levers") expect(here).toEqual(expect.arrayContaining(["throttle", "mixture", "flaps", "trim"]));
        if (view === "panel") expect(here.length).toBeGreaterThanOrEqual(PLACES.filter((p) => p.kind !== "lever").length);
        for (const [right, down] of [[90, 20], [-160, -30], [40, -60]] as const) { head.drag(right, down, viewport); check(PLACES, head.camera(0, viewport), viewport); }
        head.zoomBy(2.2);
        check(PLACES, head.camera(0, viewport), viewport);
        for (const p of [0, 0.4, 1]) check(PLACES, camera, viewport, { throttle: p, mixture: 1 - p, flaps: p, trim: p });
      }
      expect([...seen].sort(), `${viewport.width}`).toEqual(PLACES.map((p) => p.id).sort());
    }
  });
  it("names the parts that do nothing, and never takes them for a control", () => {
    for (const view of ["pilot", "panel", "levers"] as const) {
      const { head } = lookingAt(view, FULL_HD);
      head.drag(0, view === "pilot" ? -300 : 0, FULL_HD);
      const camera = head.camera(0, FULL_HD);
      let seen = 0;
      for (const p of INERT) {
        const at = project(camera, FULL_HD, onPanel(p.x, p.y, p.height));
        if (!at || at.x < 0 || at.y < 0 || at.x > FULL_HD.width || at.y > FULL_HD.height) continue;
        const line = sight(camera, FULL_HD, at.x, at.y), control = controlAt(line, ALL_PLACES);
        if (control) { expect(control.height, `${control.id} in front of ${p.label}`).toBeGreaterThan(p.height); continue; }
        seen++;
        expect(inertAt(line)?.label).toBe(p.label);
      }
      expect(seen, view).toBeGreaterThan(6);
    }
  });
  it("finds the switches on the grip of a yoke, and the yoke itself everywhere else", () => {
    const { disconnect, trim } = YOKE_SWITCHES;
    expect(yokePartAt(disconnect.x, disconnect.y, 159)).toBe("disconnect");
    expect([yokePartAt(trim.x, trim.y + 8, 161), yokePartAt(trim.x, trim.y - 8, 161)]).toEqual(["trimNoseDown", "trimNoseUp"]);
    // Below the switches there is only the grip, on the right grip there are none, and the middle is the hub.
    for (const [x, y, z] of [[disconnect.x, disconnect.y, 140], [trim.x, trim.y, 150], [-disconnect.x, disconnect.y, 155], [0, 0, 155], [disconnect.x, disconnect.y - 9, 156]] as const) expect(yokePartAt(x, y, z)).toBe("yoke");
  });
  it("finds nothing beside the controls, or when looking away from the panel", () => {
    const { camera, head } = lookingAt("pilot", FULL_HD), at = project(camera, FULL_HD, onPanel(SLOTS.b1.x, SLOTS.b1.y))!;
    expect(controlAt(sight(camera, FULL_HD, at.x, at.y), ALL_PLACES)).toBeNull();
    expect(controlAt(sight(camera, FULL_HD, 900, 60), ALL_PLACES)).toBeNull();
    for (let i = 0; i < 10; i++) head.drag(400, 0, FULL_HD);
    const back = head.camera(0, FULL_HD);
    for (let x = 0; x < FULL_HD.width; x += 97) for (let y = 0; y < FULL_HD.height; y += 61) expect(controlAt(sight(back, FULL_HD, x, y), ALL_PLACES)).toBeNull();
  });
});

describe("moving the head", () => {
  it("pulls the picture with the hand", () => {
    const { head, camera } = lookingAt("pilot", FULL_HD), before = project(camera, FULL_HD, [0, 0, -1e6])!;
    head.drag(20, 12, FULL_HD);
    const after = project(head.camera(0, FULL_HD), FULL_HD, [0, 0, -1e6])!;
    expect(after.x - before.x).toBeGreaterThan(14); expect(after.x - before.x).toBeLessThan(26);
    expect(after.y - before.y).toBeGreaterThan(8); expect(after.y - before.y).toBeLessThan(16);
    const { head: near, camera: c } = lookingAt("panel", FULL_HD), p = onPanel(100, 100), a = project(c, FULL_HD, p)!;
    near.drag(30, -18, FULL_HD);
    const b = project(near.camera(0, FULL_HD), FULL_HD, p)!;
    expect([b.x - a.x, b.y - a.y].map((v) => Number(v.toFixed(6)))).toEqual([30, -18]);
  });
  it("stops where a neck does, and at the edge of the panel", () => {
    const { head } = lookingAt("pilot", FULL_HD);
    for (let i = 0; i < 40; i++) head.look(1, 1, 0.1, FULL_HD);
    expect(head.camera(0, FULL_HD).yawDeg).toBeCloseTo(130, 9);
    expect(head.camera(0, FULL_HD).pitchDeg).toBeCloseTo(60, 9);
    for (let i = 0; i < 80; i++) head.look(-1, -1, 0.1, FULL_HD);
    expect(head.camera(0, FULL_HD).yawDeg).toBeCloseTo(-130, 9);
    expect(head.camera(0, FULL_HD).pitchDeg).toBeCloseTo(-80, 9);
    const near = lookingAt("panel", FULL_HD).head;
    for (let i = 0; i < 40; i++) near.look(1, 0, 0.1, FULL_HD);
    expect(near.camera(0, FULL_HD).at[0]).toBeCloseTo(edges(AREAS.panel).right, 9);
  });
  it("goes smoothly to another view, and looks straight at it", () => {
    const { head } = lookingAt("pilot", FULL_HD);
    head.drag(300, 0, FULL_HD);
    const from = head.camera(0, FULL_HD);
    head.select("panel");
    expect(head.camera(0, FULL_HD)).toEqual(from);
    expect(head.settled).toBe(false);
    let last = from;
    for (let i = 0; i < 20; i++) { const now = head.camera(1 / 60, FULL_HD); expect(Math.abs(now.at[0] - last.at[0])).toBeLessThan(40); last = now; }
    expect(head.settled).toBe(true);
    expect(last).toEqual(lookingAt("panel", FULL_HD).camera);
    head.zoomBy(100);
    const scale = project(head.camera(0, FULL_HD), FULL_HD, onPanel(AREAS.panel.x, AREAS.panel.y))!.scale;
    expect(scale).toBeCloseTo(4 * areaScale(AREAS.panel, FULL_HD), 9);
  });
});
