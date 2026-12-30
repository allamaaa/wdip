import { beforeEach, describe, expect, it } from "vitest";
import { Annunciator } from "../../src/cockpit/annunciator.ts";
import { panelControls, type EntryId, type KnobId, type LeverId, type PanelControls } from "../../src/cockpit/controls.ts";
import { layoutOf } from "../../src/cockpit/layout.ts";
import { gaugeValues, stackReading } from "../../src/cockpit/reading.ts";
import type { NavName } from "../../src/nav/radios.ts";
import type { Action } from "../../src/sim/pilotControls.ts";
import { Session } from "../../src/sim/session.ts";
import { startRadios } from "../../src/nav/start.ts";
import { timerText } from "../../src/instruments/timer.ts";
import { variationEast } from "../../src/units/angles.ts";
import { feetMsl } from "../../src/units/quantity.ts";
import { aircraft, CALM, inAir, runtime } from "../../tools/flight/flight.ts";
import { stations } from "../navData.ts";
import { STANDARD, WITH_HSI, type Panel } from "../../src/instruments/panel.ts";
import { ALL_PANELS } from "../panels.ts";

const START = inAir(3000, 100);
const beginSession = (panel?: Panel): Promise<Session> => Session.begin(runtime, aircraft, START, CALM,
  { variationAt: () => variationEast(2.8), stations, groundAt: () => feetMsl(0), covers: () => true }, startRadios(stations, START.position, "IGFK"), 1, panel);

/** Every control of the panel, operated through the functions that the 2D panel and the 3D cockpit share. */
describe("panel controls", () => {
  let s: Session, c: PanelControls;
  const held = new Set<Action>(), listening = new Set<NavName>();
  const fly = (sec: number): void => { for (let i = 0; i < Math.round(sec * 120); i++) s.step(held); };
  const stack = () => stackReading(s, new Annunciator(() => {}).update(s.autopilot, 0), listening, null);

  beforeEach(async () => {
    held.clear();
    listening.clear();
    s = await beginSession();
    c = panelControls(() => s, held, listening);
  });

  it("exist for each place of the 3D panel, and each has its place", () => {
    const all = { knob: c.knobs, button: c.buttons, hold: c.holds, lever: c.levers, entry: c.entries };
    for (const [kind, controls] of Object.entries(all)) expect([...new Set(ALL_PANELS.flatMap((p) => layoutOf(p).places).filter((p) => p.kind === kind).map((p) => p.id))].sort(), kind).toEqual(Object.keys(controls).sort());
    const labels = Object.values(all).flatMap((controls) => Object.values(controls).map((x) => x.label));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("knobs", () => {
    const turned = (id: KnobId, n: number): unknown => { c.knobs[id].turn(n); return stack(); };
    const setting = s.sixPack.read().altimeterSettingInHg;
    c.knobs.altimeterSetting.turn(7);
    expect(s.sixPack.read().altimeterSettingInHg).toBeCloseTo(setting + 0.07, 9);
    const heading = s.sixPack.read().headingIndicated;
    c.knobs.headingCard.turn(-4);
    expect(((s.sixPack.read().headingIndicated - heading + 540) % 360) - 180).toBeCloseTo(-4, 6);
    s.autopilot.setHeadingBug(350);
    c.knobs.headingBug.turn(15);
    expect(s.autopilot.headingBug).toBe(5);
    expect(gaugeValues(s).heading.headingBug).toBe(5);
    for (const [value, id, n, seen] of [["2900", "altitudeInner", 2, "3,100"], ["3100", "altitudeOuter", -1, "2,100"]] as const) {
      expect(c.entries.altitude.enter(value)).toBe(true);
      turned(id, n);
      expect(c.entries.altitude.shown(), id).toBe(seen);
    }
    for (const name of ["nav1", "nav2"] as const) {
      const { obs } = s.radios[name].settings;
      c.knobs[`${name}.obs`].turn(12);
      expect(((s.radios[name].settings.obs - obs) + 360) % 360).toBeCloseTo(12, 9);
      expect(c.entries[`${name}.standby`].enter("108.95")).toBe(true);
      expect(turned(`${name}.inner`, 1)).toMatchObject({ radios: { [name]: { standby: "108.00" } } });
      expect(turned(`${name}.outer`, -1)).toMatchObject({ radios: { [name]: { standby: "117.00" } } });
    }
    expect(c.entries["com.standby"].enter("118.975")).toBe(true);
    expect(turned("com.inner", 1)).toMatchObject({ radios: { com: { standby: "118.000" } } });
    expect(turned("com.outer", 2)).toMatchObject({ radios: { com: { standby: "120.000" } } });
  });

  it("the HSI has its own course, and shares the heading bug", () => {
    const { obs } = s.radios.nav1.settings, { course } = s.radios.hsi;
    expect(course).toBe(obs);
    c.knobs["hsi.course"].turn(-20);
    expect(gaugeValues(s).hsi.course).toBe((course + 340) % 360);
    expect(s.radios.nav1.settings.obs).toBe(obs);
    c.knobs["nav1.obs"].turn(5);
    expect(gaugeValues(s).hsi.course).toBe((course + 340) % 360);
    c.knobs.headingBug.turn(3);
    expect(gaugeValues(s).hsi.headingBug).toBe(s.autopilot.headingBug);
    expect(s.radios.settings.hsiCourse).toBe((course + 340) % 360);
  });

  it("the autopilot follows the instruments that are fitted", async () => {
    // Both gyros are put off by 30 degrees each in its own way: only the drifting one has a knob for it.
    for (const [panel, heading] of [[STANDARD, 30], [WITH_HSI, 0]] as const) {
      s = await beginSession(panel);
      expect(s.panel).toBe(panel);
      c.knobs.headingCard.turn(30);
      c.buttons["autopilot.AP"].press();
      c.buttons["autopilot.HDG"].press();
      s.autopilot.setHeadingBug(heading);
      fly(20);
      // It holds the heading that its own indicator shows at the bug. The nose has not moved.
      expect(Math.abs(s.instruments().rollDeg), `${heading}`).toBeLessThan(2);
      expect(Math.abs((((s.instruments().card.heading + 180) % 360) - 180))).toBeLessThan(4);
    }
  });

  it("radio buttons", () => {
    for (const name of ["nav1", "nav2", "com"] as const) {
      const { active } = stack().radios[name], other = name === "com" ? "121.500" : "110.30";
      expect(c.entries[`${name}.standby`].enter(other)).toBe(true);
      expect(stack().radios[name]).toEqual({ active, standby: other });
      c.buttons[`${name}.swap`].press();
      expect(stack().radios[name]).toEqual({ active: other, standby: active });
    }
    c.buttons["source.nav2"].press();
    expect(stack().source).toBe("nav2");
    c.buttons["source.nav1"].press();
    expect(stack().source).toBe("nav1");
    c.buttons["nav2.ident"].press();
    c.buttons["nav1.ident"].press();
    expect(stack().listening).toEqual(["nav1", "nav2"]);
    c.buttons["nav2.ident"].press();
    expect(stack().listening).toEqual(["nav1"]);
  });

  it("refuse entries that are not valid, and change nothing", () => {
    for (const [id, texts] of [
      ["nav1.standby", ["", "107.95", "109.12", "118.00", "abc", "1091000"]], ["nav2.standby", ["108.975"]], ["com.standby", ["117.95", "137.000", "118.01"]],
      ["altitude", ["2950", "30000", "high"]],
    ] as [EntryId, string[]][]) {
      const before = c.entries[id].shown();
      for (const text of texts) { expect(c.entries[id].enter(text), `${id} ${text}`).toBe(false); expect(c.entries[id].shown()).toBe(before); }
    }
  });

  it("autopilot buttons, as the display and the lamps show them", () => {
    const lit = (): readonly string[] => stack().autopilot.lit;
    c.buttons["autopilot.FD"].press();
    expect(lit()).toEqual(["FD"]);
    c.buttons["autopilot.AP"].press();
    c.buttons["autopilot.HDG"].press();
    c.buttons["autopilot.ALT"].press();
    expect(lit()).toEqual(["ALT", "AP", "FD", "HDG"].sort());
    c.buttons["autopilot.VS"].press();
    const { pitch } = stack().autopilot;
    c.buttons["autopilot.UP"].press();
    c.buttons["autopilot.UP"].press();
    c.buttons["autopilot.DN"].press();
    expect(stack().autopilot.pitch).not.toBe(pitch);
    for (const name of ["NAV", "APR", "BC"] as const) {
      c.buttons[`autopilot.${name}`].press();
      expect(stack().autopilot.armed ?? stack().autopilot.roll).toBe(name);
      c.buttons["autopilot.HDG"].press();
      if (!lit().includes("HDG")) c.buttons["autopilot.HDG"].press();
    }
    c.buttons.disconnect.press();
    expect(lit()).not.toContain("AP");
  });

  it("levers go from the lower to the upper end of their slots", () => {
    const at = (id: LeverId, p: number): number => { c.levers[id].moveTo(p); return c.levers[id].position(); };
    for (const id of ["throttle", "mixture", "trim"] as const) for (const p of [0, 0.37, 1]) expect(at(id, p), id).toBeCloseTo(p, 9);
    at("throttle", 1);
    at("trim", 0);
    expect(s.controls.current).toMatchObject({ throttle: 1, pitchTrim: 1 }); // The wheel is rolled back, which is nose up.
    expect(at("throttle", 1.7)).toBe(1);
    for (const [p, deg] of [[1, 0], [0.7, 10], [0.35, 20], [0, 30], [0.9, 0]] as const) { c.levers.flaps.moveTo(p); expect(s.controls.current.flapsDeg).toBe(deg); }
    c.levers.flaps.step(-1);
    expect(s.controls.current.flapsDeg).toBe(10);
    c.levers.flaps.step(5);
    expect(s.controls.current.flapsDeg).toBe(0);
    c.levers.throttle.moveTo(0.5);
    c.levers.throttle.step(3);
    expect(s.controls.current.throttle).toBeCloseTo(0.56, 9);
  });

  it("levers say where they are, because they have no numbers", () => {
    c.levers.throttle.moveTo(0.554);
    c.levers.mixture.moveTo(1);
    c.levers.flaps.moveTo(0.35);
    const said = (): readonly string[] => (["throttle", "mixture", "flaps", "trim"] as const).map((id) => c.levers[id].shown());
    c.levers.trim.moveTo(0.4);
    expect(said()).toEqual(["55%", "100%", "20\u00B0", "20 nose up"]);
    c.levers.trim.moveTo(0.5);
    expect(said()[3]).toBe("0");
  });

  it("the engine gauges show what the flight model calculates, inside their scales, and react to the mixture", () => {
    c.levers.throttle.moveTo(0.7);
    c.levers.mixture.moveTo(1);
    fly(60);
    const rich = { ...gaugeValues(s).exhaust };
    expect(rich.exhaustF).toBeGreaterThan(1000); expect(rich.exhaustF).toBeLessThan(1600);
    expect(rich.fuelFlowGph).toBeGreaterThan(5); expect(rich.fuelFlowGph).toBeLessThan(18);
    const { oilF, oilPsi } = gaugeValues(s).oil;
    expect(oilF).toBeGreaterThan(50); expect(oilF).toBeLessThan(250);
    expect(oilPsi).toBeGreaterThan(20); expect(oilPsi).toBeLessThan(120);
    c.levers.mixture.moveTo(0.75);
    fly(30);
    expect(gaugeValues(s).exhaust.exhaustF).toBeGreaterThan(rich.exhaustF + 10);
    expect(gaugeValues(s).exhaust.fuelFlowGph).toBeLessThan(rich.fuelFlowGph - 0.5);
  });

  it("the trim wheel disconnects the autopilot, except during control wheel steering", () => {
    c.buttons["autopilot.AP"].press();
    held.add(c.holds.steering.action);
    c.levers.trim.step(1);
    expect(s.autopilot.engaged).toBe(true);
    held.clear();
    c.levers.trim.step(1);
    expect(s.autopilot.engaged).toBe(false);
  });

  it("the timer measures the time of the flight, and stands still in a pause", () => {
    fly(1);
    expect(s.timer.elapsedSec).toBe(0);
    c.buttons.timerStart.press();
    fly(5);
    expect(gaugeValues(s).timer).toBeCloseTo(5, 6);
    s.setPaused(true);
    s.advance(3, held);
    expect(s.timer.elapsedSec).toBeCloseTo(5, 6);
    s.setPaused(false);
    c.buttons.timerReset.press();
    fly(2);
    expect(s.timer.elapsedSec).toBeCloseTo(2, 6);
    c.buttons.timerStart.press();
    fly(1);
    expect(s.timer.elapsedSec).toBeCloseTo(2, 6);
    expect([0, 59.999, 60, 3599, 6000].map(timerText)).toEqual(["00:00", "00:59", "01:00", "59:59", "00:00"]);
  });

  it("do nothing without a flight", () => {
    const none = panelControls(() => null, held, listening);
    for (const k of Object.values(none.knobs)) k.turn(1);
    for (const [id, b] of Object.entries(none.buttons)) if (id !== "nav1.ident") b.press();
    for (const l of Object.values(none.levers)) { l.moveTo(1); l.step(1); expect(l.position()).toBe(0); expect(l.shown()).toBe(""); }
    for (const e of Object.values(none.entries)) expect(e.shown()).toBeNull();
    expect(listening.size).toBe(0);
  });

  it("the autopilot alert sounds once for each disconnection", () => {
    let alerts = 0;
    const lights = new Annunciator(() => { alerts++; }), seen = (now: number) => lights.update(s.autopilot, now);
    seen(0);
    c.buttons["autopilot.AP"].press();
    expect(seen(10)).toMatchObject({ system: "AP", warning: false });
    c.buttons.disconnect.press();
    expect(seen(20)).toMatchObject({ system: "AP OFF", warning: true });
    expect(seen(4000)).toMatchObject({ system: "AP OFF" });
    expect(seen(5021)).toMatchObject({ system: "", warning: false });
    expect(alerts).toBe(1);
  });
});
