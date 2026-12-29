/** Creates an element with a class, text and a name for screen readers. */
export function create<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "", label = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  if (label) e.setAttribute("aria-label", label);
  if (e instanceof HTMLButtonElement) e.type = "button";
  return e;
}

/** Changes text only when it differs, which spares the page a new layout on every frame. */
export function setText(e: Element, value: string): void {
  if (e.textContent !== value) e.textContent = value;
}
