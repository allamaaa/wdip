/** Sectors in which the FAA publishes a station as unusable, read from its NASR remarks. */
import { normalize360 } from "../units/angles.ts";

export interface Restriction {
  /** Radials, clockwise from the first to the second, both included. */
  readonly fromRadial: number;
  readonly toRadial: number;
  /** Unusable beyond this distance. 0 if at any distance. */
  readonly beyondNmi: number;
  /** Unusable below this altitude above sea level. Infinite if at any altitude. */
  readonly belowFtMsl: number;
}

/** Such as "VOR UNUSBL 140-145 BYD 60 NM BLW 4000 FT; 212-220 BYD 30 NM BLW 6000 FT." NASR also contains the typing error "13 MN". */
const SECTOR = /^(\d{3})-(\d{3})(?: BYD (\d+) ?(?:NM|MN))?(?: BLW (\d+) FT)?$/;

/** Reads all restrictions of one kind of signal. A restriction that cannot be understood is an error, never ignored. */
export function parseRestrictions(remarks: readonly string[], signal: "VOR" | "DME"): Restriction[] {
  return remarks.flatMap((remark) => {
    const list = new RegExp(`^${signal} UNUSBL (.+?)\\.?$`).exec(remark)?.[1];
    if (list === undefined) return [];
    return list.split(";").map((part) => {
      const m = SECTOR.exec(part.trim().replace(/\s+/g, " "));
      if (!m) throw new Error(`restriction cannot be read: "${part.trim()}" in "${remark}"`);
      return { fromRadial: Number(m[1]), toRadial: Number(m[2]), beyondNmi: Number(m[3] ?? 0), belowFtMsl: m[4] === undefined ? Infinity : Number(m[4]) };
    });
  });
}

export const isRestricted = (list: readonly Restriction[], radial: number, distanceNmi: number, altitudeFtMsl: number): boolean =>
  list.some((r) => normalize360(radial - r.fromRadial) <= normalize360(r.toRadial - r.fromRadial)
    && distanceNmi > r.beyondNmi && altitudeFtMsl < r.belowFtMsl);
