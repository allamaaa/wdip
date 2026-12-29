/** The radio stack on the page: NAV 1, NAV 2, COM, and the unit with DME, source selector and marker lights. */
import type { NavName, Radios, Tuned } from "../nav/radios.ts";
import { COM_BAND, frequencyText, NAV_BAND, parseFrequency, turnKilohertz, turnMegahertz, type Band } from "../nav/tuning.ts";
import { makeKnob } from "./knob.ts";

const NAMES: Readonly<Record<NavName, string>> = { nav1: "NAV 1", nav2: "NAV 2" };

function create<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "", label = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  if (label) e.setAttribute("aria-label", label);
  if (e instanceof HTMLButtonElement) e.type = "button";
  return e;
}

/** One radio with an active and a standby frequency. The knobs and the keyboard change the standby frequency. */
class Tuner {
  readonly element: HTMLElement;
  readonly #active: HTMLOutputElement;
  readonly #standby: HTMLInputElement;
  readonly #band: Band;
  readonly #get: () => Tuned | null;
  readonly #set: (t: Tuned) => void;

  constructor(name: string, band: Band, get: () => Tuned | null, set: (t: Tuned) => void, extra: HTMLElement | null) {
    this.#band = band;
    this.#get = get;
    this.#set = set;
    this.element = create("section", "radio", "", `${name} radio`);
    this.#active = create("output", "active", "", `${name} active frequency`);
    this.#standby = create("input", "standby", "", `${name} standby frequency: type it and press Enter`);
    this.#standby.type = "text";
    this.#standby.inputMode = "decimal";
    this.#standby.autocomplete = "off";
    this.#standby.maxLength = 7;
    const swap = create("button", "swap", "\u21C5", `${name}: swap active and standby`);
    const outer = create("button", "outer", "", `${name} megahertz knob`), inner = create("button", "inner", "", `${name} kilohertz knob`);
    const title = create("h2", "", name), knobs = create("div", "knobs"), readouts = create("div", "readouts");
    readouts.append(this.#active, this.#standby);
    knobs.append(outer, inner);
    this.element.append(title, ...(extra ? [extra] : []), readouts, swap, knobs);
    swap.addEventListener("click", () => {
      const t = get();
      if (t) set({ active: t.standby, standby: t.active });
    });
    makeKnob(outer, (detents) => this.#tune((t) => turnMegahertz(t.standby, detents, band)));
    makeKnob(inner, (detents) => this.#tune((t) => turnKilohertz(t.standby, detents, band)));
    this.#standby.addEventListener("focus", () => this.#standby.select());
    this.#standby.addEventListener("input", () => this.#standby.removeAttribute("aria-invalid"));
    this.#standby.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { if (this.#enter()) this.#standby.blur(); else this.#standby.select(); }
      if (event.key === "Escape") { this.#restore(); this.#standby.blur(); }
    });
    // A phone's number pad has no Enter key, so leaving the field enters the frequency too. A wrong one is dropped.
    this.#standby.addEventListener("blur", () => { this.#enter(); this.#restore(); });
  }

  #tune(next: (t: Tuned) => Tuned["standby"]): void {
    const t = this.#get();
    if (t) this.#set({ active: t.active, standby: next(t) });
  }

  #enter(): boolean {
    const typed = parseFrequency(this.#standby.value, this.#band);
    if (typed === null) {
      this.#standby.setAttribute("aria-invalid", "true");
      return false;
    }
    this.#tune(() => typed);
    return true;
  }

  #restore(): void {
    const t = this.#get();
    this.#standby.removeAttribute("aria-invalid");
    if (t) this.#standby.value = frequencyText(t.standby, this.#band);
  }

  draw(): void {
    const t = this.#get();
    if (!t) return;
    const active = frequencyText(t.active, this.#band);
    if (this.#active.textContent !== active) this.#active.textContent = active;
    if (document.activeElement !== this.#standby) this.#standby.value = frequencyText(t.standby, this.#band);
  }
}

export class RadioPanel {
  readonly elements: readonly HTMLElement[];
  /** Which receivers the pilot listens to. */
  readonly listening = new Set<NavName>();
  readonly #tuners: readonly Tuner[];
  readonly #radios: () => Radios | null;
  readonly #dme = create("output", "dme-distance", "", "DME distance");
  readonly #sources: Readonly<Record<NavName, HTMLButtonElement>>;
  readonly #lights: Readonly<Record<"OM" | "MM" | "IM", HTMLElement>>;

  constructor(radios: () => Radios | null) {
    this.#radios = radios;
    const receiver = (name: NavName): Tuner => {
      const ident = create("button", "ident", "Ident", `${NAMES[name]}: listen to the Morse identifier`);
      ident.setAttribute("aria-pressed", "false");
      ident.addEventListener("click", () => {
        if (!this.listening.delete(name)) this.listening.add(name);
        ident.setAttribute("aria-pressed", String(this.listening.has(name)));
      });
      return new Tuner(NAMES[name], NAV_BAND, () => radios()?.[name].settings ?? null, (t) => radios()?.[name].set(t), ident);
    };
    this.#tuners = [
      receiver("nav1"), receiver("nav2"),
      new Tuner("COM", COM_BAND, () => radios()?.com ?? null, (t) => { const r = radios(); if (r) r.com = t; }, null),
    ];
    const source = (name: NavName): HTMLButtonElement => {
      const b = create("button", "", NAMES[name], `DME and autopilot use ${NAMES[name]}`);
      b.addEventListener("click", () => { const r = radios(); if (r) r.source = name; });
      return b;
    };
    this.#sources = { nav1: source("nav1"), nav2: source("nav2") };
    this.#lights = { OM: create("b", "outer-marker", "O"), MM: create("b", "middle-marker", "M"), IM: create("b", "inner-marker", "I") };
    const unit = create("section", "radio dme", "", "DME and marker beacons"), sources = create("div", "sources", "", "Source"), lights = create("div", "lights", "", "Marker lights: outer, middle, inner");
    sources.setAttribute("role", "group");
    lights.setAttribute("role", "group");
    sources.append(this.#sources.nav1, this.#sources.nav2);
    lights.append(this.#lights.OM, this.#lights.MM, this.#lights.IM);
    unit.append(create("h2", "", "DME"), this.#dme, sources, lights);
    this.elements = [...this.#tuners.map((t) => t.element), unit];
  }

  draw(): void {
    const r = this.#radios();
    if (!r) return;
    for (const t of this.#tuners) t.draw();
    const distance = r.dmeNmi === null ? "--.- NM" : `${r.dmeNmi.toFixed(1)} NM`;
    if (this.#dme.textContent !== distance) this.#dme.textContent = distance;
    for (const name of ["nav1", "nav2"] as const) this.#sources[name].setAttribute("aria-pressed", String(r.source === name));
    for (const type of ["OM", "MM", "IM"] as const) this.#lights[type].classList.toggle("on", r.markerLight === type);
  }
}
