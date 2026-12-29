import { describe, expect, it } from "vitest";
import { cycleAt, cycleById } from "../../tools/pipeline/airac.ts";

describe("AIRAC cycles", () => {
  it("numbers the first cycle of a year 01 and steps by 28 days", () => {
    expect(cycleById("2501")).toEqual({ id: "2501", effectiveDate: "2025-01-23", expirationDate: "2025-02-20" });
    expect(cycleById("2601")).toEqual({ id: "2601", effectiveDate: "2026-01-22", expirationDate: "2026-02-19" });
  });
  it("rolls over at 0901Z on the effective date", () => {
    expect(cycleAt(new Date("2025-01-23T09:00:59Z")).id).toBe("2413");
    expect(cycleAt(new Date("2025-01-23T09:01:00Z")).id).toBe("2501");
  });
  it("round-trips every id through ten years", () => {
    let c = cycleById("2401");
    for (let i = 0; i < 130; i++) {
      expect(cycleById(c.id)).toEqual(c);
      const next = cycleAt(new Date(`${c.expirationDate}T12:00:00Z`));
      expect(next.effectiveDate).toBe(c.expirationDate);
      c = next;
    }
  });
  it("rejects ids that do not exist", () => {
    expect(() => cycleById("2514")).toThrow(RangeError);
    expect(() => cycleById("2500")).toThrow(RangeError);
    expect(() => cycleById("25-1")).toThrow(RangeError);
  });
});
