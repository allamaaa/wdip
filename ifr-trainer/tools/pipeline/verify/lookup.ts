import { geodesicInverse } from "../../../src/geo/geodesy.ts";
import type { AirportFile, NavaidsFile, Waypoint, WaypointsFile } from "../../../src/navdata/schema.ts";
import { requireValue } from "../../../src/navdata/schema.ts";
import { metersToNauticalMiles } from "../../../src/units/quantity.ts";

export interface Found {
  readonly value: string | number;
  /** How the build obtained it: published, transcribed, derived, or computed from positions. */
  readonly method: string;
}

/** Every object of the output files by its key, e.g. "airport:KGFK", "localizer:KGFK/IGFK", "approach:KFAR/I36". */
export function indexOutput(airports: readonly AirportFile[], navaids: NavaidsFile, waypoints: WaypointsFile): Map<string, unknown> {
  const index = new Map<string, unknown>();
  for (const f of [...navaids.vhf, ...navaids.ndb, ...waypoints.waypoints]) index.set(f.key, f);
  for (const a of airports) {
    index.set(`airport:${a.ident}`, a);
    for (const r of a.runways) {
      index.set(`runway:${a.ident}/${r.id}`, r);
      for (const e of r.ends) index.set(e.key, e);
    }
    for (const l of a.localizers) index.set(l.key, l);
    for (const p of a.approaches) index.set(`approach:${a.ident}/${p.ident}`, p);
  }
  return index;
}

/** Does an array element answer to a selector such as [FAF], [ATIS], [CA] or [DITRE]? */
function answersTo(item: unknown, selector: string): boolean {
  const i = item as { use?: string; ident?: string; type?: string; path?: string; fix?: string | null; roles?: string[] };
  return Boolean(
    i.use?.split(/[ /]/).includes(selector) || i.ident === selector || i.type === selector || i.path === selector ||
    i.fix?.endsWith(`/${selector}`) || i.roles?.includes(selector),
  );
}

/**
 * Follows a path such as `approach:KFAR/I36.final[FAF].altitude.ftMsl` and returns every match: several elements can
 * answer to one selector, e.g. two tower frequencies. `distance(waypoint:A/B, waypoint:C/D)` gives the geodesic
 * distance between two waypoints in nautical miles, to check their positions against a charted leg.
 */
export function lookup(index: ReadonlyMap<string, unknown>, path: string): Found[] {
  const distance = /^distance\((waypoint:[^,]+), (waypoint:[^)]+)\)$/.exec(path);
  if (distance) {
    const [a, b] = [distance[1]!, distance[2]!].map((key) => {
      const waypoint = index.get(key) as Waypoint | undefined;
      if (!waypoint) throw new Error(`${path}: there is no ${key}`);
      return requireValue(waypoint.position, key);
    });
    return [{ value: metersToNauticalMiles(geodesicInverse(a!, b!).distance), method: "computed from positions" }];
  }
  const [key, ...steps] = path.split(/\.|(?=\[)/);
  if (!index.has(key!)) throw new Error(`${path}: there is no ${key}`);
  // What has no provenance of its own (leg details, DME channels) shares that of the procedure, or was copied from NASR.
  const root = index.get(key!) as { provenance?: { method: string } };
  let current: { value: unknown; method: string }[] = [{ value: root, method: root.provenance?.method ?? "published" }];
  for (const step of steps) {
    const selector = /^\[(.+)\]$/.exec(step)?.[1];
    current = current.flatMap(({ value, method }) => {
      if (selector) {
        if (!Array.isArray(value)) throw new Error(`${path}: ${step} does not follow a list`);
        return value.filter((v) => answersTo(v, selector)).map((v) => ({ value: v as unknown, method }));
      }
      // Null means that this element has no such thing, e.g. a leg without a hold. It is not a match.
      if (value === null) return [];
      if (typeof value !== "object" || !(step in value)) throw new Error(`${path}: there is no "${step}"`);
      return [{ value: (value as Record<string, unknown>)[step], method }];
    }).map(({ value, method }) => {
      const sourced = value as { method?: string; value?: unknown } | null;
      return sourced && typeof sourced === "object" && sourced.method && "value" in sourced ? { value: sourced.value, method: sourced.method } : { value, method };
    });
  }
  return current.filter((c) => c.value !== null).map(({ value, method }) => {
    if (typeof value !== "number" && typeof value !== "string") throw new Error(`${path}: is not a single value`);
    return { value, method };
  });
}
