/** A readout that can be typed into. Enter accepts a valid entry, Escape drops it, and an invalid one is marked and never used. */
import type { Entry } from "../cockpit/controls.ts";
import { create } from "./elements.ts";

export class EntryField {
  readonly element: HTMLInputElement;
  readonly #shown: () => string | null;

  /** @param entered called when the field is left, after the entry. */
  constructor(className: string, { label, maxLength, shown, enter }: Entry, entered?: () => void) {
    this.#shown = shown;
    const e = (this.element = create("input", className, "", `${label}: type it and press Enter`));
    e.type = "text";
    e.inputMode = "decimal";
    e.autocomplete = "off";
    e.maxLength = maxLength;
    // Only typed text counts: the shown value can change while the field has the focus, and the new one can take a moment to appear.
    let typed = false;
    const accept = (): boolean => {
      typed = false;
      const good = enter(e.value);
      if (!good) e.setAttribute("aria-invalid", "true");
      return good;
    };
    const restore = (): void => {
      typed = false;
      e.removeAttribute("aria-invalid");
      e.value = shown() ?? "";
    };
    e.addEventListener("focus", () => e.select());
    e.addEventListener("input", () => { typed = true; e.removeAttribute("aria-invalid"); });
    e.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { if (!typed || accept()) e.blur(); else e.select(); }
      if (event.key === "Escape") { restore(); e.blur(); }
    });
    // A phone's number pad has no Enter key, so leaving the field enters the value too. A wrong one is dropped.
    e.addEventListener("blur", () => { if (typed) accept(); restore(); entered?.(); });
  }

  draw(): void {
    const value = this.#shown();
    if (value !== null && document.activeElement !== this.element && this.element.value !== value) this.element.value = value;
  }
}
