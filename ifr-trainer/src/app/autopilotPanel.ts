/** The autopilot unit on the page: mode display, buttons, heading and altitude selectors, control wheel steering and disconnect. */
import type { AutopilotButton } from "../autopilot/autopilot.ts";
import type { AutopilotLights } from "../cockpit/annunciator.ts";
import type { Entry, Knob, PanelControls } from "../cockpit/controls.ts";
import type { Action } from "../sim/pilotControls.ts";
import { create, setText } from "./elements.ts";
import { EntryField } from "./entryField.ts";
import { makeKnob } from "./knob.ts";
import { makeHoldButton } from "./touch.ts";

const BUTTONS: readonly AutopilotButton[] = ["AP", "HDG", "NAV", "APR", "BC", "FD", "ALT", "VS", "UP", "DN"];

export class AutopilotPanel {
  readonly element = create("section", "autopilot", "", "Autopilot");
  readonly #buttons = new Map<AutopilotButton, HTMLButtonElement>();
  readonly #fields: EntryField[] = [];
  readonly #system = create("b", "system");
  readonly #roll = create("b", "mode roll");
  readonly #pitch = create("b", "mode pitch");
  readonly #rollArmed = create("span", "armed");
  readonly #pitchArmed = create("span", "armed");
  readonly #trim = create("span", "armed trim");

  /** @param held the actions held now, to which the control wheel steering button adds its own. */
  constructor({ knobs, buttons, holds, entries }: PanelControls, held: Set<Action>) {
    const display = create("div", "modes", "", "Autopilot modes: active above, armed below");
    display.setAttribute("role", "status");
    this.#trim.ariaHidden = "true"; // it comes and goes too often to be read out
    display.append(this.#system, this.#roll, this.#pitch, this.#trim, this.#rollArmed, this.#pitchArmed);

    const box = create("div", "mode-buttons");
    for (const name of BUTTONS) {
      const { label, press } = buttons[`autopilot.${name}`], b = create("button", "", name, label);
      b.addEventListener("click", press);
      this.#buttons.set(name, b);
      box.append(b);
    }

    const selector = (name: string, title: string, entry: Entry, outer: Knob, inner: Knob): HTMLElement => {
      const group = create("div", "selector"), pair = create("div", "knobs"), selected = create("div", "selected"), field = new EntryField("standby", entry);
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", title);
      for (const [className, { label, turn }] of [["outer", outer], ["inner", inner]] as const) {
        const knob = create("button", className, "", label);
        makeKnob(knob, turn);
        pair.append(knob);
      }
      this.#fields.push(field);
      selected.append(create("h2", "", name), field.element);
      group.append(selected, pair);
      return group;
    };
    const wheel = create("div", "wheel-buttons"), steering = create("button", "", "CWS", holds.steering.label), disconnect = create("button", "disconnect", "DISC", buttons.disconnect.label);
    makeHoldButton(steering, held, holds.steering.action);
    disconnect.addEventListener("click", buttons.disconnect.press);
    wheel.append(disconnect, steering);
    this.element.append(
      display, box, selector("HDG bug", "Heading selector", entries.heading, knobs.headingOuter, knobs.headingInner),
      selector("ALT sel", "Altitude selector", entries.altitude, knobs.altitudeOuter, knobs.altitudeInner), wheel,
    );
  }

  draw(a: AutopilotLights): void {
    setText(this.#system, a.system);
    this.#system.classList.toggle("warning", a.warning);
    setText(this.#roll, a.roll);
    this.#roll.classList.toggle("lost", a.lost);
    setText(this.#rollArmed, a.rollArmed);
    setText(this.#pitch, a.pitch);
    setText(this.#pitchArmed, a.pitchArmed);
    setText(this.#trim, a.trim);
    for (const [name, b] of this.#buttons) {
      if (name === "UP" || name === "DN") continue;
      b.setAttribute("aria-pressed", String(a.lit.has(name)));
      b.classList.toggle("armed", a.armed === name);
    }
    for (const field of this.#fields) field.draw();
  }
}
