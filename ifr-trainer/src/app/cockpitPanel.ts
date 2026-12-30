/** The 3D cockpit on the page: mouse, wheel and fingers on its controls, typing into its readouts, and the choice of view. */
import { EntryField } from "./entryField.ts";
import { create } from "./elements.ts";
import { DRAG_PIXELS, WheelDetents } from "./knob.ts";
import type { ButtonId, EntryId, HoldId, LeverId, PanelControls } from "../cockpit/controls.ts";
import { Head, onPanel, project, sight, viewsFor, type Camera, type Point, type ViewName, type Viewport } from "../cockpit/head.ts";
import { controlAt, leverPosition, place, PLACES, sightAt, type Place } from "../cockpit/layout.ts";
import type { Action } from "../sim/pilotControls.ts";
import type { CockpitReading, CockpitView } from "../view/cockpit/cockpitView.ts";

const VIEW_NAMES: Readonly<Record<ViewName, readonly [name: string, label: string]>> = {
  pilot: ["Pilot", "Pilot's view"], panel: ["Panel", "Closer view of the panel"], instruments: ["Gauges", "Closer view of the gauges"],
  radios: ["Radios", "Closer view of the radios and the autopilot"], levers: ["Levers", "Closer view of the levers"],
};
const CURSORS: Readonly<Record<Place["kind"], string>> = { knob: "ns-resize", lever: "ns-resize", button: "pointer", hold: "pointer", entry: "text" };
/** Zoom of one notch of the mouse wheel. */
const ZOOM_STEP = 1.15;
/** A lever that is grabbed within this distance of its handle does not jump. */
const HANDLE_MM = 12;
/** A finger or mouse that moves less than this has clicked. */
const CLICK_PIXELS = 6;

/** What a pressed mouse button or a finger holds. */
type Grab =
  | { readonly kind: "knob"; readonly place: Extract<Place, { kind: "knob" }>; fromY: number; moved: boolean }
  | { readonly kind: "lever"; readonly place: Extract<Place, { kind: "lever" }>; readonly offset: number }
  | { readonly kind: "button"; readonly id: ButtonId }
  | { readonly kind: "hold"; readonly action: Action }
  | { readonly kind: "look"; x: number; y: number; moved: number };

export class CockpitPanel {
  readonly #head = new Head();
  readonly #canvas: HTMLCanvasElement;
  readonly #controls: PanelControls;
  readonly #held: Set<Action>;
  readonly #cockpit: () => CockpitView | null;
  readonly #grabs = new Map<number, Grab>();
  readonly #wheel = new WheelDetents();
  readonly #views: HTMLElement;
  readonly #fields = new Map<EntryId, EntryField>();
  #open: EntryId | null = null;
  #camera: Camera | null = null;
  #viewport: Viewport = { width: 1, height: 1 };
  /** The button that is held down now. */
  pressed: ButtonId | HoldId | null = null;

  /**
   * @param views gets the buttons that choose a view.
   * @param cockpit null while the 3D cockpit is switched off: then nothing here reacts.
   */
  constructor(canvas: HTMLCanvasElement, views: HTMLElement, controls: PanelControls, held: Set<Action>, cockpit: () => CockpitView | null) {
    this.#canvas = canvas;
    this.#controls = controls;
    this.#held = held;
    this.#cockpit = cockpit;
    this.#views = views;
    for (const p of PLACES) {
      if (p.kind !== "entry") continue;
      const field = new EntryField("typed", controls.entries[p.id], () => { field.element.hidden = true; this.#open = null; });
      field.element.hidden = true;
      this.#fields.set(p.id, field);
      canvas.parentElement!.append(field.element);
    }
    canvas.addEventListener("pointerdown", (event) => this.#down(event));
    canvas.addEventListener("pointermove", (event) => this.#move(event));
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(end, (event) => this.#up(event, end === "pointerup"));
    canvas.addEventListener("wheel", (event) => this.#turnWheel(event), { passive: false });
    canvas.addEventListener("click", (event) => this.#click(event));
  }

  nextView(): void {
    this.#head.next(this.#viewport);
  }

  /** The cockpit was switched off, or a new flight begins: nothing stays held. */
  release(): void {
    for (const id of [...this.#grabs.keys()]) this.#let(id);
    if (this.#open) this.#fields.get(this.#open)?.element.blur();
    this.#canvas.style.cursor = "";
  }

  /** Moves the head and draws the cockpit's own pictures. @returns where the eye is, for the view outside. */
  update(reading: CockpitReading, dtSec: number, viewport: Viewport & { readonly pixelRatio: number }): Camera | null {
    const cockpit = this.#cockpit(), held = (plus: Action, minus: Action): number => Number(this.#held.has(plus)) - Number(this.#held.has(minus));
    if (!cockpit || viewport.width === 0 || viewport.height === 0) return null;
    this.#viewport = viewport;
    this.#head.look(held("lookRight", "lookLeft"), held("lookUp", "lookDown"), dtSec, viewport);
    this.#camera = this.#head.camera(dtSec, viewport);
    this.#drawViews(viewsFor(viewport));
    if (this.#open) this.#position(this.#open);
    cockpit.update(reading, this.#camera, viewport, viewport.pixelRatio, this.#head.settled, this.#head.view === "pilot");
    return this.#camera;
  }

  #drawViews(names: readonly ViewName[]): void {
    if (this.#views.childElementCount !== names.length) {
      this.#views.replaceChildren(...names.map((name) => {
        const b = create("button", "", VIEW_NAMES[name][0], VIEW_NAMES[name][1]);
        b.addEventListener("click", () => this.#head.select(name));
        return b;
      }));
    }
    names.forEach((name, i) => this.#views.children[i]!.setAttribute("aria-pressed", String(name === this.#head.view)));
  }

  #at(event: MouseEvent): { readonly x: number; readonly y: number } {
    const box = this.#canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  #controlAt(event: MouseEvent): Place | null {
    const { x, y } = this.#at(event);
    return this.#camera && controlAt(sight(this.#camera, this.#viewport, x, y));
  }
  /** Where a pointer is in the slot of a lever. */
  #leverAt(event: MouseEvent, slot: Extract<Place, { kind: "lever" }>): number | null {
    const { x, y } = this.#at(event), hit = this.#camera && sightAt(sight(this.#camera, this.#viewport, x, y), slot.height);
    return hit && leverPosition(slot, hit.y);
  }

  #down(event: PointerEvent): void {
    if (!this.#cockpit() || this.#grabs.has(event.pointerId)) return;
    const found = event.button === 0 ? this.#controlAt(event) : null, { x, y } = this.#at(event);
    this.#canvas.setPointerCapture(event.pointerId);
    // A second finger beside one that pulls the picture belongs to the same gesture.
    const pulling = [...this.#grabs.values()].some((g) => g.kind === "look");
    let grab: Grab = { kind: "look", x, y, moved: 0 };
    if (!pulling && found?.kind === "knob") grab = { kind: "knob", place: found, fromY: event.clientY, moved: false };
    else if (!pulling && found?.kind === "button") { grab = { kind: "button", id: found.id }; this.pressed = found.id; }
    else if (!pulling && found?.kind === "hold") {
      const { action } = this.#controls.holds[found.id];
      grab = { kind: "hold", action };
      this.pressed = found.id;
      this.#held.add(action);
    } else if (!pulling && found?.kind === "lever") {
      const lever = this.#controls.levers[found.id], now = lever.position(), there = this.#leverAt(event, found) ?? now;
      // The trim wheel is rolled from where it is. A handle jumps to a click elsewhere in its slot.
      const near = found.id === "trim" || Math.abs(there - now) * found.h < HANDLE_MM;
      grab = { kind: "lever", place: found, offset: near ? now - there : 0 };
      if (!near) lever.moveTo(there);
    }
    this.#grabs.set(event.pointerId, grab);
  }

  #move(event: PointerEvent): void {
    const grab = this.#grabs.get(event.pointerId);
    if (!this.#cockpit()) return;
    if (!grab) {
      const found = this.#controlAt(event);
      this.#canvas.style.cursor = found ? CURSORS[found.kind] : "grab";
      return;
    }
    if (grab.kind === "knob") {
      const detents = Math.trunc((grab.fromY - event.clientY) / DRAG_PIXELS);
      if (detents === 0) return;
      grab.fromY -= detents * DRAG_PIXELS;
      grab.moved = true;
      this.#turn(grab.place, detents);
    } else if (grab.kind === "lever") {
      const there = this.#leverAt(event, grab.place);
      if (there !== null) this.#controls.levers[grab.place.id].moveTo(there + grab.offset);
    } else if (grab.kind === "look") this.#pull(grab, event);
  }

  /** One finger or the mouse pulls the picture. Two fingers also change its size. */
  #pull(grab: Extract<Grab, { kind: "look" }>, event: PointerEvent): void {
    const { x, y } = this.#at(event), looks = [...this.#grabs.values()].filter((g) => g.kind === "look"), other = looks.length === 2 ? looks.find((g) => g !== grab) : undefined;
    grab.moved += Math.hypot(x - grab.x, y - grab.y);
    if (grab.moved >= CLICK_PIXELS || other) {
      this.#canvas.style.cursor = "grabbing";
      this.#head.drag((x - grab.x) / looks.length, (y - grab.y) / looks.length, this.#viewport);
      if (other) this.#head.zoomBy(Math.max(1, Math.hypot(x - other.x, y - other.y)) / Math.max(1, Math.hypot(grab.x - other.x, grab.y - other.y)));
    }
    [grab.x, grab.y] = [x, y];
  }

  #up(event: PointerEvent, clicked: boolean): void {
    const grab = this.#grabs.get(event.pointerId);
    if (!grab) return;
    if (clicked && grab.kind === "knob" && !grab.moved) {
      const middle = this.#onPicture(onPanel(grab.place.x, grab.place.y, grab.place.height));
      this.#turn(grab.place, middle && this.#at(event).x < middle.x ? -1 : 1);
    }
    const found = this.#controlAt(event);
    if (clicked && grab.kind === "button" && found?.kind === "button" && found.id === grab.id) this.#controls.buttons[grab.id].press();
    this.#let(event.pointerId);
  }

  #let(pointer: number): void {
    const grab = this.#grabs.get(pointer);
    this.#grabs.delete(pointer);
    if (grab?.kind === "hold") this.#held.delete(grab.action);
    if (grab?.kind === "button" || grab?.kind === "hold") this.pressed = null;
  }

  #click(event: MouseEvent): void {
    const found = this.#cockpit() && this.#controlAt(event);
    if (found?.kind !== "entry") return;
    const field = this.#fields.get(found.id)!;
    this.#open = found.id;
    field.draw();
    field.element.hidden = false;
    this.#position(found.id);
    field.element.focus();
  }

  #turnWheel(event: WheelEvent): void {
    if (!this.#cockpit()) return;
    event.preventDefault();
    const detents = this.#wheel.turn(event), found = this.#controlAt(event);
    if (!detents) return;
    if (found?.kind === "knob") this.#turn(found, detents);
    else if (found?.kind === "lever") this.#controls.levers[found.id satisfies LeverId].step(detents);
    else this.#head.zoomBy(ZOOM_STEP ** detents);
  }

  #turn(knob: Extract<Place, { kind: "knob" }>, detents: number): void {
    this.#controls.knobs[knob.id].turn(detents);
    this.#cockpit()?.turnKnob(knob.id, detents);
  }

  #onPicture(point: Point): { readonly x: number; readonly y: number; readonly scale: number } | null {
    return this.#camera && project(this.#camera, this.#viewport, point);
  }

  /** Puts the text field over its readout. */
  #position(id: EntryId): void {
    const p = place("entry", id), middle = this.#onPicture(onPanel(p.x, p.y, p.height)), { style } = this.#fields.get(id)!.element;
    if (!middle) return;
    // In a small picture the field is larger than the readout, so that it can still be read. Phones zoom the page below 16 pixels.
    const scale = Math.max(middle.scale, 34 / p.h), w = p.w * scale, h = p.h * scale;
    Object.assign(style, { left: `${middle.x - w / 2}px`, top: `${middle.y - h / 2}px`, width: `${w}px`, height: `${h}px`, fontSize: `${Math.max(16, h * 0.55)}px` });
  }
}
