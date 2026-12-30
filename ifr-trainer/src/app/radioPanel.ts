/** The radio stack on the page: NAV 1, NAV 2, COM, and the unit with DME, source selector and marker lights. */
import { RADIO_NAMES, type PanelControls, type RadioName } from "../cockpit/controls.ts";
import type { StackReading } from "../cockpit/faces.ts";
import type { NavName } from "../nav/radios.ts";
import { create, setText } from "./elements.ts";
import { EntryField } from "./entryField.ts";
import { makeKnob } from "./knob.ts";

/** One radio with an active and a standby frequency. The knobs and the keyboard change the standby frequency. */
class Tuner {
  readonly element: HTMLElement;
  readonly #name: RadioName;
  readonly #active: HTMLOutputElement;
  readonly #standby: EntryField;

  constructor(name: RadioName, { knobs, buttons, entries }: PanelControls, extra: HTMLElement | null) {
    const title = RADIO_NAMES[name], outer = knobs[`${name}.outer`], inner = knobs[`${name}.inner`], swap = buttons[`${name}.swap`];
    this.#name = name;
    this.element = create("section", "radio", "", `${title} radio`);
    this.#active = create("output", "active", "", `${title} active frequency`);
    this.#standby = new EntryField("standby", entries[`${name}.standby`]);
    const swapButton = create("button", "swap", "\u21C5", swap.label), outerButton = create("button", "outer", "", outer.label), innerButton = create("button", "inner", "", inner.label);
    const box = create("div", "knobs"), readouts = create("div", "readouts");
    readouts.append(this.#active, this.#standby.element);
    box.append(outerButton, innerButton);
    this.element.append(create("h2", "", title), ...(extra ? [extra] : []), readouts, swapButton, box);
    swapButton.addEventListener("click", swap.press);
    makeKnob(outerButton, outer.turn);
    makeKnob(innerButton, inner.turn);
  }

  draw(r: StackReading): void {
    setText(this.#active, r.radios[this.#name].active);
    this.#standby.draw();
  }
}

export class RadioPanel {
  readonly elements: readonly HTMLElement[];
  readonly #tuners: readonly Tuner[];
  readonly #dme = create("output", "dme-distance", "", "DME distance");
  readonly #sources: Readonly<Record<NavName, HTMLButtonElement>>;
  readonly #idents: Readonly<Record<NavName, HTMLButtonElement>>;
  readonly #lights: Readonly<Record<"OM" | "MM" | "IM", HTMLElement>>;

  constructor(controls: PanelControls) {
    const press = (className: string, name: string, id: `source.${NavName}` | `${NavName}.ident`): HTMLButtonElement => {
      const { label, press } = controls.buttons[id], b = create("button", className, name, label);
      b.addEventListener("click", press);
      return b;
    };
    this.#idents = { nav1: press("ident", "Ident", "nav1.ident"), nav2: press("ident", "Ident", "nav2.ident") };
    this.#sources = { nav1: press("", RADIO_NAMES.nav1, "source.nav1"), nav2: press("", RADIO_NAMES.nav2, "source.nav2") };
    this.#tuners = [new Tuner("nav1", controls, this.#idents.nav1), new Tuner("nav2", controls, this.#idents.nav2), new Tuner("com", controls, null)];
    this.#lights = { OM: create("b", "outer-marker", "O"), MM: create("b", "middle-marker", "M"), IM: create("b", "inner-marker", "I") };
    const unit = create("section", "radio dme", "", "DME and marker beacons"), sources = create("div", "sources", "", "Source"), lights = create("div", "lights", "", "Marker lights: outer, middle, inner");
    sources.setAttribute("role", "group");
    lights.setAttribute("role", "group");
    sources.append(this.#sources.nav1, this.#sources.nav2);
    lights.append(this.#lights.OM, this.#lights.MM, this.#lights.IM);
    unit.append(create("h2", "", "DME"), this.#dme, sources, lights);
    this.elements = [...this.#tuners.map((t) => t.element), unit];
  }

  draw(r: StackReading): void {
    for (const t of this.#tuners) t.draw(r);
    setText(this.#dme, r.dme);
    for (const name of ["nav1", "nav2"] as const) {
      this.#sources[name].setAttribute("aria-pressed", String(r.source === name));
      this.#idents[name].setAttribute("aria-pressed", String(r.listening.includes(name)));
    }
    for (const type of ["OM", "MM", "IM"] as const) this.#lights[type].classList.toggle("on", r.marker === type);
  }
}
