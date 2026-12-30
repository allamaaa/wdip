/** The instructor's map without its page: projection, what is on it, the flown track, and the talk between the windows. */
import geodesic from "geographiclib-geodesic";
import { describe, expect, it, vi } from "vitest";
import { geodesicInverse, latLon, type LatLon } from "../../src/geo/geodesy.ts";
import { buildChart, chartPlaces } from "../../src/instructor/chart.ts";
import { InstructorClient } from "../../src/instructor/client.ts";
import { InstructorHost, type HostedFlight } from "../../src/instructor/host.ts";
import { MapWindow, metersPerUnit, project, unproject } from "../../src/instructor/mercator.ts";
import { reportSchema, requestSchema } from "../../src/instructor/messages.ts";
import { Trail } from "../../src/instructor/trail.ts";
import { RepositionRefused, type Reposition } from "../../src/sim/session.ts";
import { angleDifference, DEG, degTrue, variationEast } from "../../src/units/angles.ts";
import { nav, stations } from "../navData.ts";

const PLACES = [latLon(46.5, -98), latLon(47.95, -97.18), latLon(48.4, -96.1), latLon(-33, 151), latLon(0, 0)];

describe("projection", () => {
  it.each(PLACES)("there and back: %o", (at) => {
    const back = unproject(project(at));
    expect(Math.abs(back.latDeg - at.latDeg) * 111_000_000).toBeLessThan(1); // mm
    expect(Math.abs(back.lonDeg - at.lonDeg) * 111_000_000).toBeLessThan(1);
  });

  it("angles and distances are those of an independent geodesic program", () => {
    for (const at of PLACES) for (const azimuth of [0, 33, 90, 171, 250]) {
      const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(at.latDeg, at.lonDeg, azimuth, 100), a = project(at), b = project(latLon(lat2!, lon2!));
      expect(Math.abs(angleDifference(degTrue(Math.atan2(b.x - a.x, b.y - a.y) / DEG), degTrue(azimuth)))).toBeLessThan(0.01);
      expect(Math.hypot(b.x - a.x, b.y - a.y) * metersPerUnit(at.latDeg)).toBeCloseTo(100, 1);
    }
  });

  it("pixels: north is up, east is right, and zooming keeps the place under the pointer", () => {
    const map = new MapWindow(latLon(47.5, -97), { finest: 1, coarsest: 1000 });
    map.resize(800, 600);
    map.fit([latLon(47, -97.5), latLon(48, -96.5)], 20);
    const south = map.toPixel(latLon(47, -97)), north = map.toPixel(latLon(48, -97)), east = map.toPixel(latLon(47.5, -96.5));
    expect(north.py).toBeCloseTo(20, 6);
    expect(south.py).toBeCloseTo(580, 6);
    expect(east.px).toBeGreaterThan(400);
    const pointer = { px: 130, py: 510 }, under = map.toPosition(pointer);
    map.zoom(3, pointer);
    expect(map.toPixel(under).px).toBeCloseTo(130, 6);
    expect(map.toPixel(under).py).toBeCloseTo(510, 6);
    map.pan(50, -20);
    expect(map.toPixel(under).px).toBeCloseTo(180, 6);
    expect(map.toPixel(under).py).toBeCloseTo(490, 6);
    for (let i = 0; i < 50; i++) map.zoom(3);
    expect(map.metersPerPixel(47.5)).toBeCloseTo(1, 1);
  });
});

describe("chart", () => {
  const chart = buildChart(nav, stations);

  it("has every station that the receivers can hear, once and at its place", () => {
    const heard = [...stations.vors, ...stations.locs, ...stations.dmes];
    const shown = [...chart.navaids, ...chart.localizers];
    for (const s of heard) expect(shown.filter((x) => x.ident === s.ident && x.frequency === s.frequency), s.ident).toHaveLength(1);
    for (const x of shown) expect(heard.some((s) => s.ident === x.ident && s.frequency === x.frequency)).toBe(true);
    for (const v of stations.vors) expect(chart.navaids.find((n) => n.ident === v.ident)).toMatchObject({ position: v.position, declination: v.declination });
    for (const l of stations.locs) expect(chart.localizers.find((c) => c.ident === l.ident)).toMatchObject({ position: l.position, courseTrue: l.courseTrue, halfWidthDeg: l.halfWidthDeg });
    for (const d of stations.dmes) expect(chart.navaids.find((n) => n.ident === d.ident)?.kind ?? "localizer").toMatch(/DME|localizer/);
    expect(chart.markers.map((m) => m.position)).toEqual(stations.markers.map((m) => m.position));
    expect(new Set(chart.navaids.map((n) => n.ident))).toEqual(new Set(nav.navaids.vhf.map((n) => n.ident)));
  });

  it("has both airports with all runways, and each localizer names its own", () => {
    expect(chart.airports.map((a) => a.ident)).toEqual([...nav.airports.keys()]);
    for (const airport of chart.airports) {
      const file = nav.airports.get(airport.ident)!;
      expect(airport.runways).toHaveLength(file.runways.length);
      airport.runways.forEach((r, i) => {
        const length = file.runways[i]!.lengthFt;
        if (length.method === "unavailable") throw new Error("no length");
        expect(geodesicInverse(r.ends[0].pavementEnd, r.ends[1].pavementEnd).distance / 0.3048).toBeCloseTo(length.value, -1);
      });
      for (const l of file.localizers) expect(chart.localizers.find((c) => c.ident === l.ident)?.runway).toBe(l.runwayEnd.split("/")[1]);
    }
    expect(chartPlaces(chart).length).toBeGreaterThan(chart.navaids.length);
  });
});

describe("track", () => {
  it("has a point every second, ends where the aircraft was moved, and begins again at the new place", () => {
    const trail = new Trail(), at = (n: number): LatLon => latLon(47 + n / 1000, -97);
    for (let i = 0; i <= 300; i++) trail.record(at(i), 3000, i / 120);
    expect(trail.points.map((p) => p.timeSec)).toEqual([0, 1, 2]);
    trail.break(at(301), 3000, 301 / 120);
    trail.record(latLon(48, -96), 3000, 301 / 120);
    trail.record(latLon(48, -96), 3000, 302 / 120);
    expect(trail.points.map((p) => p.start)).toEqual([true, false, false, false, true]);
    expect(trail.points[3]).toMatchObject(at(301));
    // Twice at the same moment, as while paused.
    trail.break(latLon(48, -96), 3000, 301 / 120);
    trail.break(latLon(48, -96), 3000, 301 / 120);
    trail.record(latLon(47, -96), 3000, 301 / 120);
    expect(trail.points.filter((p) => p.start)).toHaveLength(3);
    trail.clear();
    expect(trail.points).toHaveLength(0);
  });
});

/** A flight that only remembers what it was asked. */
class FakeFlight {
  position = latLon(47.9, -97.2);
  timeSec = 0;
  status: "running" | "paused" | "crashed" = "running";
  readonly asked: Reposition[] = [];
  refuse: string | null = null;
  autopilot = { annunciations: { engaged: false, lateral: "ROL" } };
  get state(): object {
    return { timeSec: this.timeSec, sensors: { headingTrue: 90 }, truth: { position: this.position, altitude: 3000, groundSpeedKt: 100, wheelsOnGround: false } };
  }
  async reposition(change: Reposition): Promise<void> {
    if (this.refuse) throw new RepositionRefused(this.refuse);
    this.asked.push(change);
    if ("position" in change) this.position = change.position;
  }
}

/** Both sides, with every message copied and checked as between two windows. */
function link(ids: readonly string[] = ["A"]) {
  let now = 0, listening = true;
  const flights = ids.map(() => new FakeFlight()), hidden = { value: false }, paused: boolean[] = [];
  const hosts = ids.map((id, i) => new InstructorHost(id, {
    session: () => flights[i] as unknown as ReturnType<HostedFlight["session"]>, setPaused: (p) => paused.push(p), variationAt: () => variationEast(3), hidden: () => hidden.value,
  }));
  const clients: InstructorClient[] = [];
  const open = (): InstructorClient => {
    const client = new InstructorClient((request) => { for (const host of hosts) if (listening) host.receive(requestSchema.parse(structuredClone(request)), now); });
    for (const host of hosts) host.connect((report) => client.receive(reportSchema.parse(structuredClone(report)), now));
    clients.push(client);
    return client;
  };
  const run = (seconds: number, fly: (i: number) => void = () => {}): void => {
    for (let i = 0; i < seconds * 60; i++) {
      now += 1000 / 60;
      flights.forEach((f) => { f.timeSec += 1 / 60; });
      fly(i);
      if (listening) for (const host of hosts) host.update(now);
      for (const client of clients) client.update(now);
    }
  };
  return { flights, hosts, hidden, paused, open, run, now: () => now, mute: (off: boolean) => { listening = !off; } };
}

describe("messages between simulator and map", () => {
  it("a map that opens late gets the whole track, and then every new point", () => {
    const l = link(), north = (): void => { l.flights[0]!.position = latLon(l.flights[0]!.position.latDeg + 1e-5, -97.2); };
    l.run(10, north);
    const map = l.open();
    l.run(1.5, north);
    expect(map.contact(l.now())).toBe("flying");
    expect(map.aircraft).toMatchObject({ headingTrueDeg: 90, variationEastDeg: 3, altitudeFtMsl: 3000 });
    expect(map.trail.length).toBeGreaterThanOrEqual(10);
    const second = l.open();
    l.run(20, north);
    expect(map.trail.length).toBeGreaterThanOrEqual(30);
    expect(second.trail).toEqual(map.trail);
    expect(map.trail.map((p) => p.timeSec)).toEqual([...map.trail].map((p) => p.timeSec).sort((a, b) => a - b));
  });

  it("a new flight begins a new track", () => {
    const l = link(), map = l.open();
    l.run(5);
    l.flights[0] = Object.assign(new FakeFlight(), { position: latLon(46.9, -96.8) });
    l.run(3);
    expect(map.trail.length).toBeLessThanOrEqual(4);
    expect(map.trail.every((p) => p.latDeg === 46.9)).toBe(true);
    map.clearTrail();
    l.run(1.5);
    expect(map.trail.length).toBeLessThanOrEqual(3);
  });

  it("turns a magnetic heading into a true one, and passes on the rest unchanged", async () => {
    const l = link(), map = l.open(), flight = l.flights[0]!;
    l.run(1);
    expect(await map.change({ headingMagDeg: 359 })).toEqual(expect.objectContaining({ refused: null, note: null }));
    await map.change({ altitudeFtMsl: 4000 });
    await map.change({ groundSpeedKt: 95 });
    expect(flight.asked).toEqual([{ headingTrue: 2 }, { altitude: 4000 }, { groundSpeedKt: 95 }]);
  });

  it("a move leaves a gap in the track, and a refusal does not", async () => {
    const l = link(), map = l.open(), flight = l.flights[0]!;
    l.run(3);
    flight.refuse = "No.";
    expect((await map.change({ position: latLon(47, -97) })).refused).toBe("No.");
    l.run(2);
    expect(map.trail.filter((p) => p.start)).toHaveLength(1);
    flight.refuse = null;
    expect((await map.change({ position: latLon(47, -97) })).refused).toBeNull();
    expect(map.aircraft?.position).toEqual(latLon(47, -97));
    l.run(2);
    const starts = map.trail.filter((p) => p.start);
    expect(starts).toHaveLength(2);
    expect(starts[1]).toMatchObject({ latDeg: 47, lonDeg: -97 });
  });

  it("says when the autopilot will turn back", async () => {
    const l = link(), map = l.open();
    l.run(1);
    l.flights[0]!.autopilot.annunciations = { engaged: true, lateral: "HDG" };
    expect((await map.change({ headingMagDeg: 90 })).note).toMatch(/heading bug/);
    l.flights[0]!.autopilot.annunciations = { engaged: true, lateral: "APR" };
    expect((await map.change({ headingMagDeg: 90 })).note).toMatch(/course/);
  });

  it("notices that the simulator is hidden, or gone, and finds another one", async () => {
    const l = link(["A", "B"]), map = l.open();
    l.run(2);
    l.hidden.value = true;
    l.run(1);
    expect(map.contact(l.now())).toBe("hidden");
    l.mute(true);
    l.run(4);
    expect(map.contact(l.now())).toBe("none");
    vi.useFakeTimers();
    const answer = map.change({ groundSpeedKt: 90 });
    vi.advanceTimersByTime(6000);
    vi.useRealTimers();
    expect((await answer).refused).toMatch(/does not answer/);
    l.mute(false);
    l.hidden.value = false;
    l.run(2);
    expect(map.contact(l.now())).toBe("flying");
  });

  it("talks to one simulator only", async () => {
    const l = link(["A", "B"]), map = l.open();
    l.run(2);
    await map.change({ groundSpeedKt: 90 });
    map.setPaused(true);
    expect(l.flights.map((f) => f.asked.length)).toEqual([1, 0]);
    expect(l.paused).toEqual([true]);
  });

  it("refuses damaged messages", () => {
    for (const bad of [null, { kind: "change", to: "A", id: 1, change: {} }, { kind: "change", to: "A", id: 1, change: { groundSpeedKt: Infinity } },
      { kind: "change", to: "A", id: 1, change: { groundSpeedKt: 90, altitudeFtMsl: 3000 } }, { kind: "change", to: "A", id: 1, change: { position: { latDeg: 95, lonDeg: 0 } } }]) {
      expect(requestSchema.safeParse(bad).success).toBe(false);
    }
  });
});
