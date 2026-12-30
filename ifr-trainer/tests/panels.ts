import { CHOICES, install, panelProblem, STANDARD, type Panel } from "../src/instruments/panel.ts";

/** Every panel that the pilot can choose. */
export const ALL_PANELS: readonly Panel[] = CHOICES.b2.flatMap((b2) => CHOICES.d1.flatMap((d1) => CHOICES.d3.map((d3): Panel => ({ ...STANDARD, b2, d1, d3 })))).filter((p) => panelProblem(p) === null);
export const nameOf = (p: Panel): string => [p.b2, p.d1 ?? "blank", p.d3 ?? "blank"].join(", ");
/** Those that differ in one slot from another one can be reached with one choice. */
export const oneChoice = (p: Panel): readonly Panel[] => (["b2", "d1", "d3"] as const).flatMap((slot) => CHOICES[slot].map((id) => install(p, slot, id))).filter((q) => panelProblem(q) === null);
