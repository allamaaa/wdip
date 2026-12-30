import { HELD_ACTIONS, PRESSED_ACTIONS, type Action } from "../sim/pilotControls.ts";

/** Keys by physical position (`KeyboardEvent.code`), so they stay in place on other keyboard layouts. */
export type KeyMap = Readonly<Record<Action, string>>;

export const DEFAULT_KEYS: KeyMap = {
  noseDown: "KeyW", noseUp: "KeyS", rollLeft: "KeyA", rollRight: "KeyD", rudderLeft: "KeyQ", rudderRight: "KeyE",
  throttleUp: "KeyR", throttleDown: "KeyF", flapsUp: "BracketLeft", flapsDown: "BracketRight",
  trimNoseDown: "KeyT", trimNoseUp: "KeyG", brakes: "Space", autopilotDisconnect: "KeyZ", controlWheelSteering: "KeyX", pause: "KeyP", map: "KeyM",
  view: "KeyV", lookLeft: "ArrowLeft", lookRight: "ArrowRight", lookUp: "ArrowUp", lookDown: "ArrowDown",
};

export const ACTION_NAMES: Readonly<Record<Action, string>> = {
  noseDown: "Nose down", noseUp: "Nose up", rollLeft: "Roll left", rollRight: "Roll right",
  rudderLeft: "Rudder left", rudderRight: "Rudder right", throttleUp: "Throttle up", throttleDown: "Throttle down",
  flapsUp: "Flaps up", flapsDown: "Flaps down", trimNoseDown: "Trim nose down", trimNoseUp: "Trim nose up",
  brakes: "Brakes", autopilotDisconnect: "Autopilot disconnect", controlWheelSteering: "Control wheel steering (hold)", pause: "Pause", map: "Instructor map",
  view: "3D cockpit: next view", lookLeft: "3D cockpit: look left", lookRight: "3D cockpit: look right", lookUp: "3D cockpit: look up", lookDown: "3D cockpit: look down",
};
export const ACTIONS = Object.keys(DEFAULT_KEYS) as Action[];

const SYMBOLS: Readonly<Record<string, string>> = {
  BracketLeft: "[", BracketRight: "]", Space: "Space", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
};
export const keyLabel = (code: string): string => SYMBOLS[code] ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ");

/** Assigns a key. If another action used it, the two swap, so that every action always has exactly one key. */
export function assignKey(map: KeyMap, action: Action, code: string): KeyMap {
  const other = ACTIONS.find((a) => map[a] === code);
  return { ...map, ...(other ? { [other]: map[action] } : {}), [action]: code };
}

/** These only move the view in the 3D cockpit. In the 2D panel their keys are free, because arrow keys move its sliders. */
export const COCKPIT_ACTIONS: ReadonlySet<Action> = new Set(["view", "lookLeft", "lookRight", "lookUp", "lookDown"]);

/** Any of these can serve an action whose default key is taken. */
const SPARE_KEYS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `Key${letter}`);

/**
 * Reads a saved map. Actions that are newer than the saved map get their default key, or a free one if the user has given that key to
 * something else. Anything damaged or ambiguous gives the defaults.
 */
export function parseKeyMap(text: string | null): KeyMap {
  try {
    const saved = JSON.parse(text ?? "") as Partial<Record<Action, unknown>>;
    const known = ACTIONS.filter((a) => a in saved), used = new Set(known.map((a) => saved[a]));
    if (known.length > 0 && used.size === known.length && [...used].every((c) => typeof c === "string" && c !== "")) {
      const map = Object.fromEntries(known.map((a) => [a, saved[a]])) as Record<Action, string>;
      for (const action of ACTIONS) {
        if (action in saved) continue;
        const free = [DEFAULT_KEYS[action], ...SPARE_KEYS].find((code) => !used.has(code));
        if (!free) return DEFAULT_KEYS;
        used.add(free);
        map[action] = free;
      }
      return map;
    }
  } catch { /* nothing saved, or not readable */ }
  return DEFAULT_KEYS;
}

/** True while the user types into a field: flight keys must then do nothing. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !["range", "button", "checkbox", "radio"].includes(target.type);
}

/** Tracks which actions are held. */
export class Keyboard {
  readonly held = new Set<Action>();
  map: KeyMap;
  readonly #onPress: (action: Action) => void;

  constructor(map: KeyMap, onPress: (action: Action) => void) {
    this.map = map;
    this.#onPress = onPress;
  }

  /** @param active whether an action can be used now. The keys of the others are left to the page. */
  attach(target: Window, active: (action: Action) => boolean): void {
    target.addEventListener("keydown", (event) => {
      if (isTextEntry(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      const action = ACTIONS.find((a) => this.map[a] === event.code);
      if (!action || !active(action)) return;
      event.preventDefault(); // Space would otherwise press the last button used.
      if ((HELD_ACTIONS as readonly string[]).includes(action)) this.held.add(action);
      if ((PRESSED_ACTIONS as readonly string[]).includes(action) && !event.repeat) this.#onPress(action);
    });
    target.addEventListener("keyup", (event) => {
      const action = ACTIONS.find((a) => this.map[a] === event.code);
      if (!action) return;
      if (this.held.delete(action) && !isTextEntry(event.target)) event.preventDefault();
    });
    // The browser reports no key release while another window has the focus.
    target.addEventListener("blur", () => this.held.clear());
  }
}
