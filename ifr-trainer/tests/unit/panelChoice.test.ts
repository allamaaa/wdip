import { describe, expect, it } from "vitest";
import { CHOICES, install, isFitted, OPEN_SLOTS, panelProblem, panelText, parsePanel, presetOf, PRESETS, STANDARD, WITH_HSI, type Panel } from "../../src/instruments/panel.ts";
import { ALL_PANELS, nameOf, oneChoice } from "../panels.ts";

describe("choice of instruments", () => {
  it("both presets can be flown, and differ only in the slot of the heading", () => {
    for (const [name, panel] of Object.entries(PRESETS)) { expect(panelProblem(panel)).toBeNull(); expect(presetOf(panel)).toBe(name); }
    expect(Object.keys(STANDARD).filter((s) => STANDARD[s as keyof Panel] !== WITH_HSI[s as keyof Panel])).toEqual(["b2"]);
    expect(isFitted(WITH_HSI, "nav1") && isFitted(WITH_HSI, "bearing")).toBe(true);
  });
  it("offers these panels, and no others", () => {
    expect(ALL_PANELS.map(nameOf).sort()).toEqual([
      "heading, bearing, nav1", "heading, blank, nav1", "heading, nav1, bearing", "heading, nav1, blank",
      "hsi, bearing, blank", "hsi, bearing, nav1", "hsi, blank, bearing", "hsi, blank, blank", "hsi, blank, nav1", "hsi, nav1, bearing", "hsi, nav1, blank",
    ]);
  });
  it("refuses panels that nobody can fly", () => {
    for (const [change, reason] of [
      [{ b2: null }, /either a heading indicator or an HSI/], [{ d3: "hsi" }, /either a heading indicator or an HSI/], [{ d1: null }, /glideslope/], [{ d3: "nav1" }, /twice/],
      [{ a1: null }, /missing/], [{ d3: null, s5: "bearing" }, /wrong size/], [{ d3: "oil", s4: null }, /wrong size/],
    ] as [Partial<Panel>, RegExp][]) expect(panelProblem({ ...STANDARD, ...change }), JSON.stringify(change)).toMatch(reason);
  });
  it("swaps two slots when the instrument is already fitted, and loses none", () => {
    const swapped = install(WITH_HSI, "d1", "bearing");
    expect([swapped.d1, swapped.d3]).toEqual(["bearing", "nav1"]);
    expect(install(swapped, "d1", "nav1")).toEqual(WITH_HSI);
    expect(install(STANDARD, "d3", "bearing")).toEqual(STANDARD);
    expect(install(WITH_HSI, "d3", null)).toEqual({ ...WITH_HSI, d3: null });
  });
  it("reaches every panel from every other one, through panels that can be flown", () => {
    const reached = new Set([nameOf(WITH_HSI)]), next = [WITH_HSI];
    for (let p = next.pop(); p; p = next.pop()) for (const q of oneChoice(p)) if (!reached.has(nameOf(q))) { reached.add(nameOf(q)); next.push(q); }
    expect(reached.size).toBe(ALL_PANELS.length);
  });
  it("remembers the choice, and takes nothing else for one", () => {
    for (const panel of ALL_PANELS) expect(parsePanel(panelText(panel))).toEqual(panel);
    for (const text of [null, "", "{", "null", "3", "[]", "{}", '{"b2":"hsi"}', '{"b2":"hsi","d1":"airspeed","d3":null}', '{"b2":"heading","d1":null,"d3":null}', '{"b2":"hsi","d1":"nav1","d3":"nav1"}']) expect(parsePanel(text), String(text)).toBeNull();
    // Slots that cannot be chosen are not taken from the memory.
    expect(parsePanel('{"b2":"hsi","d1":"nav1","d3":"bearing","a1":null}')).toEqual(WITH_HSI);
    expect(OPEN_SLOTS.every((slot) => (CHOICES[slot] as readonly unknown[]).includes(STANDARD[slot]))).toBe(true);
  });
});
