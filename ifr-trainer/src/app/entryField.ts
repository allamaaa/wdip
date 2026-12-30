/** A readout that can be typed into. Enter accepts a valid entry, Escape drops it, and an invalid one is marked and never used. */
import { create } from "./elements.ts";

export class EntryField {
  readonly element: HTMLInputElement;
  readonly #shown: () => string | null;

  /** @param shown the present value, or null without a flight. @param enter uses the typed text, and returns false if it is not valid. */
  constructor(className: string, label: string, maxLength: number, shown: () => string | null, enter: (text: string) => boolean) {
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
    e.addEventListener("blur", () => { if (typed) accept(); restore(); });
  }

  draw(): void {
    const value = this.#shown();
    if (value !== null && document.activeElement !== this.element && this.element.value !== value) this.element.value = value;
  }
}
