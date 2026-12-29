/** On-screen controls for fingers. Each control follows its own finger, so stick and rudder work together. */
import type { Action, Stick } from "../sim/pilotControls.ts";

const limit = (v: number): number => Math.min(1, Math.max(-1, v));

/** A joystick. It springs back when released. Pulling it down raises the nose, as with a real yoke. */
export function makeStick(pad: HTMLElement, move: (stick: Stick | null) => void): void {
  const cap = pad.querySelector<HTMLElement>("i");
  let finger: number | null = null;
  const follow = (event: PointerEvent): void => {
    const box = pad.getBoundingClientRect(), reach = box.width * 0.36;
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
  pad.addEventListener("pointerdown", (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    pad.setPointerCapture(finger);
    follow(event);
  });
  pad.addEventListener("pointermove", (event) => { if (event.pointerId === finger) follow(event); });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) pad.addEventListener(end, release);
}

/** A tap lasts only a few hundredths of a second, too short to move a control. It counts as this long. */
const SHORTEST_PRESS_MS = 250;

/** A button that works like a held key: a tap moves the control a little, holding it moves it further. */
export function makeHoldButton(button: HTMLElement, held: Set<Action>, action: Action): void {
  let finger: number | null = null, pressedAt = 0, release: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener("pointerdown", (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    pressedAt = event.timeStamp;
    button.setPointerCapture(finger);
    clearTimeout(release);
    button.classList.add("on");
    held.add(action);
  });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    button.addEventListener(end, (event) => {
      if (event.pointerId !== finger) return;
      finger = null;
      release = setTimeout(() => {
        button.classList.remove("on");
        held.delete(action);
      }, Math.max(0, SHORTEST_PRESS_MS - (event.timeStamp - pressedAt)));
    });
  }
}

/** Shows the touch controls on phones and tablets, and on other screens as soon as they are touched. */
export function watchForTouch(show: () => void): void {
  if (matchMedia("(pointer: coarse)").matches) show();
  else addEventListener("pointerdown", (event) => { if (event.pointerType === "touch") show(); }, { capture: true });
}
