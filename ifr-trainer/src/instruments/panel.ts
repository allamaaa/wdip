/**
 * Which instruments are fitted, and where. The panel has slots of two sizes, and each holds one instrument or a blank plate. Where a slot is on
 * the panel, and how it is drawn, is not decided here.
 */
export type InstrumentId =
  | "airspeed" | "attitude" | "altimeter" | "nav1" | "turn" | "heading" | "hsi" | "vertical" | "nav2" | "tachometer" | "bearing"
  | "timer" | "fuel" | "exhaust" | "oil";
/** Large slots by column and row, as the pilot sees them, and the small ones left of them. */
export type LargeSlot = "a1" | "b1" | "c1" | "d1" | "a2" | "b2" | "c2" | "d2" | "c3" | "d3";
export type SmallSlot = "s1" | "s2" | "s3" | "s4" | "s5";
export type SlotId = LargeSlot | SmallSlot;
export type Panel = Readonly<Record<SlotId, InstrumentId | null>>;

const SMALL_INSTRUMENTS: ReadonlySet<InstrumentId> = new Set(["timer", "fuel", "exhaust", "oil"]);
/** No flight without these. */
const ESSENTIAL: readonly InstrumentId[] = ["airspeed", "attitude", "altimeter", "turn", "vertical", "nav2", "tachometer", "timer", "fuel", "exhaust", "oil"];

/** Heading indicator that drifts, and a separate course indicator. */
export const STANDARD: Panel = {
  a1: "airspeed", b1: "attitude", c1: "altimeter", d1: "nav1", a2: "turn", b2: "heading", c2: "vertical", d2: "nav2", c3: "tachometer", d3: "bearing",
  s1: "timer", s2: "fuel", s3: "exhaust", s4: "oil", s5: null,
};
/** The HSI in the middle. The NAV 1 gauge stays as the only other glideslope. */
export const WITH_HSI: Panel = { ...STANDARD, b2: "hsi" };
export const PRESETS = { hsi: WITH_HSI, standard: STANDARD } as const;
export type PresetName = keyof typeof PRESETS;

/** What the pilot can choose now. All other slots are fixed. */
export const CHOICES = { b2: ["hsi", "heading"], d1: ["nav1", "bearing", null], d3: ["bearing", "nav1", null] } as const satisfies Partial<Record<SlotId, readonly (InstrumentId | null)[]>>;
export type OpenSlot = keyof typeof CHOICES;
export const OPEN_SLOTS = Object.keys(CHOICES) as readonly OpenSlot[];

export const isFitted = (panel: Panel, id: InstrumentId): boolean => Object.values(panel).includes(id);

/** Why nobody can fly with this panel, or null if it is complete. */
export function panelProblem(panel: Panel): string | null {
  const fitted = Object.values(panel).filter((id) => id !== null);
  if (new Set(fitted).size !== fitted.length) return "An instrument is fitted twice.";
  for (const [slot, id] of Object.entries(panel)) if (id && SMALL_INSTRUMENTS.has(id) !== slot.startsWith("s")) return "An instrument is in a slot of the wrong size.";
  if (ESSENTIAL.some((id) => !fitted.includes(id))) return "An instrument that every flight needs is missing.";
  // Both have the heading bug, and the autopilot follows one of them.
  if (fitted.includes("heading") === fitted.includes("hsi")) return "The panel needs either a heading indicator or an HSI.";
  if (!fitted.includes("nav1") && !fitted.includes("hsi")) return "Without an HSI the NAV 1 gauge must stay: nothing else shows the glideslope.";
  return null;
}

/** Puts an instrument into a slot. If it was in another one, the two slots change their contents. */
export function install(panel: Panel, slot: SlotId, id: InstrumentId | null): Panel {
  const from = id && (Object.keys(panel) as SlotId[]).find((s) => panel[s] === id);
  return { ...panel, ...(from && { [from]: panel[slot] }), [slot]: id };
}

export const presetOf = (panel: Panel): PresetName | null =>
  (Object.keys(PRESETS) as PresetName[]).find((name) => OPEN_SLOTS.every((slot) => PRESETS[name][slot] === panel[slot])) ?? null;

/** The choice as text, to be remembered. */
export const panelText = (panel: Panel): string => JSON.stringify(Object.fromEntries(OPEN_SLOTS.map((slot) => [slot, panel[slot]])));
/** The reverse. Anything that cannot be chosen, or cannot be flown, gives null. */
export function parsePanel(text: string | null): Panel | null {
  let saved: unknown;
  try { saved = JSON.parse(text ?? "null"); } catch { return null; }
  if (typeof saved !== "object" || saved === null) return null;
  const chosen: Record<string, unknown> = { ...saved };
  if (OPEN_SLOTS.some((slot) => !(CHOICES[slot] as readonly unknown[]).includes(chosen[slot]))) return null;
  const panel = { ...STANDARD, ...Object.fromEntries(OPEN_SLOTS.map((slot) => [slot, chosen[slot]])) } as Panel;
  return panelProblem(panel) === null ? panel : null;
}
