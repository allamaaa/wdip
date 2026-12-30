/** On-screen controls for fingers. Each control follows its own finger, so stick and rudder work together. */
import type { Action, Stick } from "../sim/pilotControls.ts";

/** Parts of the page and of its drawings report pointers alike, but their types differ. */
function on(target: Element, types: readonly string[], react: (event: PointerEvent) => void): void {
  for (const type of types) target.addEventListener(type, (event) => react(event as PointerEvent));
}
const ENDS = ["pointerup", "pointercancel", "lostpointercapture"];

const limit = (v: number): number => Math.min(1, Math.max(-1, v));

/**
 * A joystick. It springs back when released. Pulling it down raises the nose, as with a real yoke.
 * @param part of the pad's width from its middle to full deflection.
 */
export function makeStick(pad: Element, move: (stick: Stick | null) => void, part = 0.36): void {
  const cap = pad.querySelector<HTMLElement>("i");
  let finger: number | null = null;
  const follow = (event: PointerEvent): void => {
    const box = pad.getBoundingClientRect(), reach = box.width * part;
    const roll = limit((event.clientX - box.left - box.width / 2) / reach), pitch = limit((event.clientY - box.top - box.height / 2) / reach);
    if (cap) cap.style.transform = `translate(${roll * reach}px, ${pitch * reach}px)`;
    move({ pitch, roll });
  };
  const release = (event: PointerEvent): void => {
    if (event.pointerId !== finger) return;
    finger = null;
    if (cap) cap.style.transform = "";
    move(null);
  };
  on(pad, ["pointerdown"], (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    pad.setPointerCapture(finger);
    follow(event);
  });
  on(pad, ["pointermove"], (event) => { if (event.pointerId === finger) follow(event); });
  on(pad, ENDS, release);
}

/** A tap lasts only a few hundredths of a second, too short to move a control. It counts as this long. */
const SHORTEST_PRESS_MS = 250;

/** A button that works like a held key: a tap moves the control a little, holding it moves it further. */
export function makeHoldButton(button: Element, held: Set<Action>, action: Action): void {
  let finger: number | null = null, pressedAt = 0, release: ReturnType<typeof setTimeout> | undefined;
  on(button, ["pointerdown"], (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    pressedAt = event.timeStamp;
    button.setPointerCapture(finger);
    clearTimeout(release);
    button.classList.add("on");
    held.add(action);
  });
  on(button, ENDS, (event) => {
    if (event.pointerId !== finger) return;
    finger = null;
    release = setTimeout(() => {
      button.classList.remove("on");
      held.delete(action);
    }, Math.max(0, SHORTEST_PRESS_MS - (event.timeStamp - pressedAt)));
  });
}

/** Shows the touch controls on phones and tablets, and on other screens as soon as they are touched. */
export function watchForTouch(show: () => void): void {
  if (matchMedia("(pointer: coarse)").matches) show();
  else addEventListener("pointerdown", (event) => { if (event.pointerType === "touch") show(); }, { capture: true });
}
