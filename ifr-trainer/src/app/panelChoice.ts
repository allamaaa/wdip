/** The choice of instruments on the start screen. It holds for the next flight, and is remembered. */
import { CHOICES, install, OPEN_SLOTS, panelProblem, panelText, parsePanel, presetOf, PRESETS, WITH_HSI, type InstrumentId, type OpenSlot, type Panel, type PresetName } from "../instruments/panel.ts";
import { create } from "./elements.ts";

const STORAGE = "ifr-trainer.instruments.v1";
const PRESET_NAMES: Readonly<Record<PresetName, string>> = { hsi: "With HSI", standard: "Standard, heading indicator" };
const SLOT_NAMES: Readonly<Record<OpenSlot, string>> = { b2: "Below the attitude indicator", d1: "Right of the altimeter", d3: "Right of the tachometer" };
const INSTRUMENT_NAMES: Partial<Readonly<Record<InstrumentId, string>>> = { hsi: "HSI", heading: "Heading indicator", nav1: "NAV 1 gauge with glideslope", bearing: "Bearing indicator" };
const BLANK = "blank", OWN = "own";

export class PanelChoice {
  #panel: Panel;
  readonly #preset = document.createElement("select");
  readonly #slots = new Map<OpenSlot, HTMLSelectElement>(OPEN_SLOTS.map((slot) => [slot, document.createElement("select")]));
  readonly #note = create("p", "note");

  constructor(place: HTMLElement) {
    let saved: string | null = null;
    try { saved = localStorage.getItem(STORAGE); } catch { /* nothing can be saved here */ }
    this.#panel = parsePanel(saved) ?? WITH_HSI;
    const labeled = (name: string, field: HTMLSelectElement): HTMLLabelElement => { const label = document.createElement("label"); label.append(name, field); return label; };
    for (const name of Object.keys(PRESETS) as PresetName[]) this.#preset.add(new Option(PRESET_NAMES[name], name));
    this.#preset.add(new Option("My own choice", OWN));
    this.#preset.id = "panel-preset";
    this.#preset.addEventListener("change", () => { if (this.#preset.value !== OWN) this.#choose(PRESETS[this.#preset.value as PresetName]); });
    for (const [slot, field] of this.#slots) {
      field.id = `slot-${slot}`;
      for (const id of CHOICES[slot]) field.add(new Option(id ? INSTRUMENT_NAMES[id] : "Blank", id ?? BLANK));
      field.addEventListener("change", () => this.#choose(install(this.#panel, slot, field.value === BLANK ? null : field.value as InstrumentId)));
    }
    place.append(labeled("Layout", this.#preset), ...[...this.#slots].map(([slot, field]) => labeled(SLOT_NAMES[slot], field)), this.#note);
    this.#show();
  }

  get panel(): Panel { return this.#panel; }

  #choose(panel: Panel): void {
    this.#panel = panel;
    try { localStorage.setItem(STORAGE, panelText(panel)); } catch { /* the choice holds until the page is closed */ }
    this.#show();
  }

  /** An instrument that would make the panel unusable cannot be chosen, and the note says why. */
  #show(): void {
    const own = presetOf(this.#panel);
    this.#preset.value = own ?? OWN;
    this.#preset.options[this.#preset.options.length - 1]!.disabled = own !== null;
    const problems = new Set<string>();
    for (const [slot, field] of this.#slots) {
      field.value = this.#panel[slot] ?? BLANK;
      for (const option of field.options) {
        const problem = panelProblem(install(this.#panel, slot, option.value === BLANK ? null : option.value as InstrumentId));
        option.disabled = problem !== null;
        if (problem) problems.add(problem);
      }
    }
    this.#note.textContent = [...problems].join(" ");
    this.#note.hidden = problems.size === 0;
  }
}
