/** The instructor's map with its controls. It is the same in the simulator's page and in a window of its own: it only talks to an `InstructorClient`. */
import { headingText } from "../autopilot/selectors.ts";
import type { ReadFile } from "../files.ts";
import type { Chart } from "../instructor/chart.ts";
import type { InstructorClient } from "../instructor/client.ts";
import type { AircraftReport, Change } from "../instructor/messages.ts";
import type { SceneryFile } from "../scenery/schema.ts";
import { HIGHEST_FT } from "../sim/session.ts";
import { DEG, degTrue, trueToMagnetic, variationEast } from "../units/angles.ts";
import { create, setText } from "./elements.ts";
import { EntryField } from "./entryField.ts";
import { BUTTON_ZOOM, InstructorCanvas, type Layers } from "./instructorCanvas.ts";

/** The slider of the ground speed. The field beside it takes any speed that the aircraft can fly. */
const SPEED_SLIDER_KT = { least: 50, most: 140 };
const NOTE_MS = 9000;
const CONTACT = {
  none: "No simulator found. Open the simulator in a second window of this browser, beside this one, and start a flight.",
  waiting: "Start a flight in the simulator.",
  hidden: "The simulator cannot be seen, so its flight stands still. Keep it in sight beside this window.",
} as const;

/** A number as people type it: "3000", "3,000" or "-97.18". Null for anything else. */
export function parseNumber(text: string): number | null {
  const s = text.trim().replace("\u2212", "-");
  return /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s) ? Number(s.replaceAll(",", "")) : null;
}

interface Slider { readonly element: HTMLInputElement; readonly shown: (a: AircraftReport) => number }

export class InstructorMap {
  readonly element = create("section", "instructor", "", "Instructor map");
  readonly #canvas: InstructorCanvas;
  readonly #client: InstructorClient;
  readonly #fields: EntryField[] = [];
  readonly #sliders: Slider[] = [];
  readonly #controls = create("div", "controls");
  readonly #message = create("p", "contact");
  readonly #note = create("p", "note");
  readonly #pause = create("button", "", "Pause");
  readonly #dial = create("div", "dial");
  #dialPreview: number | null = null;
  #noteUntil = 0;
  /** Changes that the simulator has not answered. Meanwhile the controls stay where the instructor put them. */
  #pending = 0;
  /** A slider is held. */
  #sliding = false;

  constructor(chart: Chart, scenery: SceneryFile, readScenery: ReadFile, client: InstructorClient, footer: readonly Node[]) {
    this.#client = client;
    this.#canvas = new InstructorCanvas(chart, scenery, readScenery, (position) => this.#change({ position }));
    const view = create("div", "chart-view"), zoom = create("div", "zoom");
    const button = (text: string, label: string, act: () => void): HTMLButtonElement => {
      const b = create("button", "", text, label);
      b.addEventListener("click", act);
      return b;
    };
    zoom.append(
      button("+", "Zoom in", () => this.#canvas.zoom(BUTTON_ZOOM)), button("\u2212", "Zoom out", () => this.#canvas.zoom(1 / BUTTON_ZOOM)),
      button("Aircraft", "Center the map on the aircraft", () => this.#canvas.centerOnAircraft()), button("All", "Show every station", () => this.#canvas.showEverything()),
    );
    // On the map, because on a phone the controls can be scrolled away.
    const messages = create("div", "messages");
    messages.append(this.#message, this.#note);
    view.append(this.#canvas.element, zoom, messages);

    this.#message.setAttribute("role", "status");
    this.#note.setAttribute("role", "status");
    this.#note.hidden = true;
    this.#pause.addEventListener("click", () => client.setPaused(client.aircraft?.status === "running"));

    const side = create("div", "side");
    this.#controls.append(this.#pause, this.#headingRow(), ...this.#sliderRow("Altitude", "ft MSL", { least: 0, most: HIGHEST_FT, step: 100 }, (a) => a.altitudeFtMsl, (altitudeFtMsl) => ({ altitudeFtMsl })),
      ...this.#sliderRow("Ground speed", "kt", { ...SPEED_SLIDER_KT, step: 1 }, (a) => a.groundSpeedKt, (groundSpeedKt) => ({ groundSpeedKt })), this.#positionRow());
    side.append(this.#controls, this.#layers(), ...footer);
    this.element.append(view, side);
  }

  /** Once for every picture of the page, while the map is open. */
  draw(nowMs: number): void {
    this.#client.update(nowMs);
    const { aircraft, trail } = this.#client, contact = this.#client.contact(nowMs), lost = contact === "none" || contact === "waiting";
    const crashed = aircraft?.status === "crashed";
    setText(this.#message, contact !== "flying" ? CONTACT[contact] : crashed ? "The flight has ended. Reset it or start a new one in the simulator." : "");
    this.#message.hidden = contact === "flying" && !crashed;
    this.#controls.hidden = lost;
    if (nowMs > this.#noteUntil) this.#note.hidden = true;
    this.#canvas.draw(lost ? null : aircraft, lost ? [] : trail);
    if (!aircraft || lost) return;
    setText(this.#pause, aircraft.status === "paused" ? "Resume" : "Pause");
    this.#pause.disabled = crashed;
    this.#drawDial(this.#dialPreview ?? magneticHeading(aircraft));
    if (this.#pending > 0 || this.#sliding) return;
    for (const field of this.#fields) field.draw();
    for (const { element, shown } of this.#sliders) {
      element.disabled = crashed || (aircraft.onGround && element.dataset["air"] === "true");
      element.valueAsNumber = shown(aircraft);
    }
  }

  async #change(change: Change): Promise<void> {
    this.#pending++;
    const { refused, note } = await this.#client.change(change);
    this.#pending--;
    const text = refused ?? note;
    setText(this.#note, text ?? "");
    this.#note.classList.toggle("refused", refused !== null);
    this.#note.hidden = text === null;
    this.#noteUntil = performance.now() + NOTE_MS;
  }

  // --- Controls ------------------------------------------------------------------------------------------------------

  #field(label: string, maxLength: number, shown: (a: AircraftReport) => string, enter: (value: number) => Change | null): HTMLInputElement {
    const field = new EntryField("", label, maxLength, () => { const { aircraft } = this.#client; return aircraft && shown(aircraft); }, (text) => {
      const value = parseNumber(text), change = value === null ? null : enter(value);
      if (change) void this.#change(change);
      return change !== null;
    });
    this.#fields.push(field);
    return field.element;
  }

  #headingRow(): HTMLElement {
    const row = create("div", "setting heading"), dial = this.#dial;
    dial.tabIndex = 0;
    dial.setAttribute("role", "slider");
    dial.setAttribute("aria-label", "Heading, magnetic");
    dial.setAttribute("aria-valuemin", "1");
    dial.setAttribute("aria-valuemax", "360");
    dial.append(create("i", ""));
    let finger: number | null = null;
    const follow = (event: PointerEvent): void => {
      const { left, top, width, height } = dial.getBoundingClientRect();
      this.#dialPreview = degTrue(Math.round(Math.atan2(event.clientX - left - width / 2, top + height / 2 - event.clientY) / DEG));
    };
    dial.addEventListener("pointerdown", (event) => { finger = event.pointerId; dial.setPointerCapture(finger); follow(event); });
    dial.addEventListener("pointermove", (event) => { if (event.pointerId === finger) follow(event); });
    dial.addEventListener("pointerup", (event) => { if (event.pointerId === finger) { finger = null; this.#turn(this.#dialPreview); } });
    dial.addEventListener("pointercancel", () => { finger = null; this.#dialPreview = null; });
    dial.addEventListener("keydown", (event) => {
      const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key], { aircraft } = this.#client;
      if (!by || !aircraft) return;
      event.preventDefault();
      event.stopPropagation();
      this.#turn(degTrue(Math.round(this.#dialPreview ?? magneticHeading(aircraft)) + by));
    });
    row.append(caption("Heading", "\u00B0 mag", this.#field("Heading, magnetic", 3, (a) => headingText(magneticHeading(a)), (deg) => Number.isInteger(deg) && deg >= 0 && deg <= 360 ? { headingMagDeg: deg } : null)), dial);
    return row;
  }

  #turn(headingMagDeg: number | null): void {
    if (headingMagDeg === null) return;
    this.#dialPreview = headingMagDeg;
    void this.#change({ headingMagDeg }).finally(() => { if (this.#dialPreview === headingMagDeg) this.#dialPreview = null; });
  }

  #drawDial(headingMag: number): void {
    const shown = headingText(headingMag);
    if (this.#dial.dataset["heading"] === shown) return;
    this.#dial.dataset["heading"] = shown;
    this.#dial.setAttribute("aria-valuenow", String(Number(shown)));
    this.#dial.style.setProperty("--heading", `${Number(shown)}deg`);
  }

  #sliderRow(label: string, unit: string, range: { least: number; most: number; step: number }, value: (a: AircraftReport) => number, change: (value: number) => Change): HTMLElement[] {
    const row = create("div", "setting"), slider = create("input", "", "", label), text = (v: number): string => Math.round(v).toLocaleString("en-US");
    slider.type = "range";
    slider.min = String(range.least);
    slider.max = String(range.most);
    slider.step = String(range.step);
    if (unit === "kt") slider.dataset["air"] = "true"; // On the ground the speed cannot be set.
    const field = this.#field(`${label}, ${unit}`, 6, (a) => text(value(a)), (v) => v >= 0 && v <= 60_000 ? change(v) : null);
    slider.addEventListener("input", () => { field.value = text(slider.valueAsNumber); });
    slider.addEventListener("change", () => void this.#change(change(slider.valueAsNumber)));
    slider.addEventListener("pointerdown", () => { this.#sliding = true; });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) slider.addEventListener(end, () => { this.#sliding = false; });
    this.#sliders.push({ element: slider, shown: value });
    row.append(caption(label, unit, field), slider);
    return [row];
  }

  #positionRow(): HTMLElement {
    const row = create("div", "setting position"), here = (): AircraftReport["position"] => this.#client.aircraft!.position;
    // The number pad of an iPhone has no minus sign.
    const signed = (input: HTMLInputElement): HTMLInputElement => { input.inputMode = "text"; return input; };
    row.append(
      caption("Latitude", "\u00B0", this.#field("Latitude, degrees north", 10, (a) => a.position.latDeg.toFixed(5), (latDeg) => Math.abs(latDeg) <= 90 ? { position: { latDeg, lonDeg: here().lonDeg } } : null)),
      caption("Longitude", "\u00B0", signed(this.#field("Longitude, degrees east, negative in the west", 10, (a) => a.position.lonDeg.toFixed(5), (lonDeg) => Math.abs(lonDeg) <= 180 ? { position: { latDeg: here().latDeg, lonDeg } } : null))),
    );
    return row;
  }

  #layers(): HTMLElement {
    const box = create("div", "layers"), { layers } = this.#canvas;
    for (const [name, text] of [["trail", "Flown track"], ["photographs", "Photographs"], ["roses", "Compass roses"]] as const satisfies readonly (readonly [keyof Layers, string])[]) {
      const label = create("label", ""), check = create("input", "");
      check.type = "checkbox";
      check.checked = layers[name];
      check.addEventListener("change", () => { layers[name] = check.checked; this.#canvas.redraw(); });
      label.append(check, text);
      box.append(label);
    }
    const clear = create("button", "", "Clear track");
    clear.addEventListener("click", () => { this.#client.clearTrail(); this.#canvas.redraw(); });
    box.append(clear);
    return box;
  }
}

const magneticHeading = (a: AircraftReport): number => trueToMagnetic(degTrue(a.headingTrueDeg), variationEast(a.variationEastDeg));

function caption(text: string, unit: string, field: HTMLInputElement): HTMLElement {
  const label = create("label", "");
  label.append(create("span", "", text), field, create("small", "", unit));
  return label;
}
