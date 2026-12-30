/** Movement of the hand for one detent. */
export const DRAG_PIXELS = 6;

/** Turns wheel events into whole detents. Trackpads send many small movements, which are collected. */
export class WheelDetents {
  #rest = 0;
  turn(event: WheelEvent): number {
    this.#rest += -Math.sign(event.deltaY) * Math.min(1, Math.abs(event.deltaY) / 40);
    const detents = Math.trunc(this.#rest);
    this.#rest -= detents;
    return detents;
  }
}

/** A panel knob: turn it with the mouse wheel, by dragging up or down, by clicking its left or right half, or with arrow keys. */
export function makeKnob(element: HTMLElement, turn: (detents: number) => void): void {
  let dragFrom: number | null = null;
  let dragged = false;
  const wheel = new WheelDetents();
  element.addEventListener("wheel", (event) => {
    event.preventDefault();
    const detents = wheel.turn(event);
    if (detents) turn(detents);
  }, { passive: false });
  element.addEventListener("pointerdown", (event) => {
    element.setPointerCapture(event.pointerId);
    dragFrom = event.clientY;
    dragged = false;
  });
  element.addEventListener("pointermove", (event) => {
    if (dragFrom === null) return;
    const detents = Math.trunc((dragFrom - event.clientY) / DRAG_PIXELS);
    if (detents === 0) return;
    dragFrom -= detents * DRAG_PIXELS;
    dragged = true;
    turn(detents);
  });
  element.addEventListener("pointerup", (event) => {
    if (dragFrom !== null && !dragged) {
      const box = element.getBoundingClientRect();
      turn(event.clientX < box.left + box.width / 2 ? -1 : 1);
    }
    dragFrom = null;
  });
  element.addEventListener("pointercancel", () => { dragFrom = null; });
  element.addEventListener("keydown", (event) => {
    const detents = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (!detents) return;
    event.preventDefault();
    turn(detents);
  });
}
