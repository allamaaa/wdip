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

// --- Parts that the page already has -------------------------------------------------------------------------------------

export function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`the page has no ${type.name} "${id}"`);
  return found;
}
export const button = (id: string): HTMLButtonElement => element(id, HTMLButtonElement);
export const input = (id: string): HTMLInputElement => element(id, HTMLInputElement);
export const select = (id: string): HTMLSelectElement => element(id, HTMLSelectElement);
export function show(id: string, value: string): void {
  const target = document.getElementById(id);
  if (target) setText(target, value);
}
