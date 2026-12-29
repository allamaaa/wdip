import type { Waypoint } from "../../../src/navdata/schema.ts";
import { waypointRecord } from "../arinc424/records.ts";
import type { Extract } from "../extract.ts";
import { byKey } from "./navaids.ts";
import { compare, type Resolver } from "./resolver.ts";

/**
 * All CIFP waypoints of the region, plus those that only NASR has when a transcribed procedure needs them
 * (`referenced` holds the keys used by transcriptions).
 */
export function buildWaypoints(extract: Extract, resolver: Resolver, referenced: ReadonlySet<string>): Waypoint[] {
  const fixes = extract.nasr.get("FIX_BASE.csv")!;
  const coded = extract.cifp.filter((r) => r.section === "EA" || r.section === "PC").map(waypointRecord).map((w): Waypoint => {
    const key = `waypoint:${w.scope === "enroute" ? w.region : w.owner}/${w.ident}`;
    const row = fixes.find((f) => f.text("FIX_ID") === w.ident && f.text("ICAO_REGION_CODE") === w.region);
    return {
      key, ident: w.ident, scope: w.scope,
      position: resolver.value(`${key}.position`, {
        sources: [w.position, row?.position()], compare: compare.position, missing: "no position is published",
      }),
      magneticVariation: resolver.value(`${key}.magneticVariation`, {
        sources: [w.magneticVariation], missing: "the CIFP gives no variation for this fix",
      }),
    };
  });
  const have = new Set(coded.map((w) => w.key));
  const nasrOnly = fixes.flatMap((f): Waypoint[] => {
    const key = `waypoint:${f.text("ICAO_REGION_CODE")}/${f.text("FIX_ID")}`;
    if (have.has(key) || !referenced.has(key)) return [];
    return [{
      key, ident: f.text("FIX_ID"), scope: "enroute",
      position: resolver.value(`${key}.position`, { sources: [f.position()], missing: "no position is published" }),
      magneticVariation: resolver.value(`${key}.magneticVariation`, { sources: [], missing: "only the CIFP gives variation, and it does not have this fix" }),
    }];
  });
  return [...coded, ...nasrOnly].sort(byKey);
}
