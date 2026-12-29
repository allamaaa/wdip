/** FAA/ICAO 28-day AIRAC cycle arithmetic. All dates are UTC calendar dates; FAA products take effect at 0901Z. */
export const CYCLE_DAYS = 28;
const DAY_MS = 86_400_000;
/** Cycle 2401 took effect on 2024-01-25. Checked against the header of every CIFP file that is loaded. */
const ANCHOR_MS = Date.UTC(2024, 0, 25);
const EFFECTIVE_TIME_MS = (9 * 60 + 1) * 60_000;

export interface AiracCycle {
  /** YYNN, e.g. "2613": the 13th cycle to begin in 2026. */
  readonly id: string;
  /** ISO date, inclusive. */
  readonly effectiveDate: string;
  /** ISO date on which the next cycle takes effect. */
  readonly expirationDate: string;
}

const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function cycleByIndex(index: number): AiracCycle {
  const start = ANCHOR_MS + index * CYCLE_DAYS * DAY_MS;
  const year = new Date(start).getUTCFullYear();
  // The cycle number is how many cycles have begun in this calendar year, this one included.
  const number = Math.floor((start - Date.UTC(year, 0, 1)) / (CYCLE_DAYS * DAY_MS)) + 1;
  return {
    id: `${String(year % 100).padStart(2, "0")}${String(number).padStart(2, "0")}`,
    effectiveDate: iso(start),
    expirationDate: iso(start + CYCLE_DAYS * DAY_MS),
  };
}

export function cycleAt(instant: Date): AiracCycle {
  return cycleByIndex(Math.floor((instant.getTime() - ANCHOR_MS - EFFECTIVE_TIME_MS) / (CYCLE_DAYS * DAY_MS)));
}

export function cycleById(id: string): AiracCycle {
  const m = /^(\d{2})(\d{2})$/.exec(id);
  if (!m) throw new RangeError(`not an AIRAC cycle id: "${id}"`);
  const mid = cycleAt(new Date(Date.UTC(2000 + Number(m[1]), 0, 1) + (Number(m[2]) - 0.5) * CYCLE_DAYS * DAY_MS));
  for (const offset of [-1, 0, 1]) {
    const c = cycleAt(new Date(Date.parse(mid.effectiveDate) + EFFECTIVE_TIME_MS + offset * CYCLE_DAYS * DAY_MS));
    if (c.id === id) return c;
  }
  throw new RangeError(`no such AIRAC cycle: "${id}"`);
}
