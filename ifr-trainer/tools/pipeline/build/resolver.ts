import { z } from "zod";
import { geodesicInverse, type LatLon } from "../../../src/geo/geodesy.ts";
import type { SourceRef, Sourced } from "../../../src/navdata/schema.ts";
import { normalize180 } from "../../../src/units/angles.ts";
import type { SourcedField } from "../arinc424/record.ts";
import type { LoadedOverride } from "./overrides.ts";

/** How far two official sources may differ before it counts as a conflict. */
export interface Comparison<T> {
  readonly unit: string;
  readonly tolerance: number;
  readonly difference: (a: T, b: T) => number;
}

const linear = (unit: string, tolerance: number): Comparison<number> => ({ unit, tolerance, difference: (a, b) => Math.abs(a - b) });

/**
 * Tolerances follow from the coarser source's resolution: half a unit in its last place, because it was rounded.
 * The CIFP codes elevations and lengths in whole feet, angles and variation in tenths of a degree, and positions in
 * hundredths of an arc-second (0.31 m).
 */
export const compare = {
  exact: linear("kHz", 0),
  feet: linear("ft", 0.5),
  /** NASR stores declination and variation in whole degrees. */
  variation: linear("deg", 0.5),
  glideAngle: linear("deg", 0.005),
  course: { unit: "deg", tolerance: 0.05, difference: (a, b) => Math.abs(normalize180(a - b)) } satisfies Comparison<number>,
  position: {
    unit: "m", tolerance: 0.5,
    difference: (a, b) => (a.latDeg === b.latDeg && a.lonDeg === b.lonDeg ? 0 : geodesicInverse(a, b).distance),
  } satisfies Comparison<LatLon>,
};
/** Absorbs binary rounding, e.g. |844.5 - 845| computed as 0.5000000001. */
const EPSILON = 1e-9;

export const acceptedConflictsSchema = z.array(
  z.strictObject({ id: z.string(), raw: z.array(z.string()).length(2), explanation: z.string().min(20) }),
);
export type AcceptedConflict = z.infer<typeof acceptedConflictsSchema>[number];

export interface ComparisonResult {
  readonly id: string;
  readonly a: SourceRef;
  readonly b: SourceRef;
  readonly difference: number;
  readonly tolerance: number;
  readonly unit: string;
  readonly explanation: string | null;
}

type Maybe<T> = SourcedField<T> | null | undefined;

interface Request<T> {
  /** Official values in order of precedence: CIFP first, then NASR. */
  readonly sources: readonly Maybe<T>[];
  readonly compare?: Comparison<T> | Comparison<number>;
  /** Documented derivation, used only when nothing is published or transcribed. */
  readonly derive?: () => { value: T; rule: string; inputs: string[] } | null;
  /** Why the value would be missing. */
  readonly missing: string;
}

/**
 * Settles every value in the order that the specification requires: published (CIFP, then NASR), transcribed, derived,
 * unavailable. Records each comparison, and refuses to finish while a disagreement is unexplained.
 */
export class Resolver {
  readonly comparisons: ComparisonResult[] = [];
  readonly transcribed: { id: string; value: number; verified: boolean }[] = [];
  readonly derived: { id: string; value: unknown; rule: string }[] = [];
  readonly unavailable: { id: string; reason: string }[] = [];
  private readonly conflicts: string[] = [];
  private readonly cycle: string;
  private readonly accepted: Map<string, AcceptedConflict>;
  private readonly overrides = new Map<string, { value: number; from: LoadedOverride }>();
  private readonly seen = new Set<string>();

  constructor(cycle: string, accepted: readonly AcceptedConflict[], overrides: readonly LoadedOverride[]) {
    this.cycle = cycle;
    this.accepted = new Map(accepted.map((a) => [a.id, a]));
    for (const from of overrides) {
      for (const v of from.chart.values) {
        if (this.overrides.has(v.id)) throw new Error(`two overrides for ${v.id}`);
        this.overrides.set(v.id, { value: v.value, from });
      }
    }
  }

  source(field: SourcedField<unknown>): SourceRef {
    const { dataset, file, record, field: name } = field.locator;
    return { dataset, cycle: this.cycle, file, record, field: name, raw: field.raw };
  }

  value<T>(id: string, request: Request<T>): Sourced<T> {
    if (this.seen.has(id)) throw new Error(`${id} was resolved twice`);
    this.seen.add(id);
    const present = request.sources.filter((s): s is SourcedField<T> => s !== null && s !== undefined);
    const [first, ...others] = present;
    const override = this.overrides.get(id);
    this.overrides.delete(id);

    if (first) {
      if (override) throw new Error(`${id} is published by the FAA (${first.raw}), so the override for it must be removed`);
      for (const other of others) this.check(id, first, other, request.compare as Comparison<T> | undefined);
      return {
        method: "published", value: first.value, source: this.source(first),
        corroboration: others.map((o) => ({ value: o.value, source: this.source(o) })),
      };
    }
    if (override) {
      const { transcription } = override.from;
      this.transcribed.push({ id, value: override.value, verified: transcription.verified });
      return { method: "transcribed", value: override.value as T, transcription };
    }
    const d = request.derive?.();
    if (d) {
      this.derived.push({ id, value: d.value, rule: d.rule });
      return { method: "derived", ...d };
    }
    this.unavailable.push({ id, reason: request.missing });
    return { method: "unavailable", reason: request.missing };
  }

  private check<T>(id: string, a: SourcedField<T>, b: SourcedField<T>, how: Comparison<T> | undefined): void {
    if (!how) throw new Error(`${id} has two sources but no comparison was defined`);
    const difference = how.difference(a.value, b.value);
    let explanation: string | null = null;
    if (difference > how.tolerance + EPSILON) {
      const accepted = this.accepted.get(id);
      // An explanation is for these exact values. If either source changes, someone has to look again.
      if (accepted?.raw[0] === a.raw && accepted.raw[1] === b.raw) {
        explanation = accepted.explanation;
        this.accepted.delete(id);
      } else {
        this.conflicts.push(
          `${id}: ${a.locator.dataset} "${a.raw}" and ${b.locator.dataset} "${b.raw}" differ by ` +
            `${difference.toFixed(3)} ${how.unit} (tolerance ${how.tolerance})`,
        );
      }
    }
    this.comparisons.push({ id, a: this.source(a), b: this.source(b), difference, tolerance: how.tolerance, unit: how.unit, explanation });
  }

  /** Call once everything is resolved. */
  finish(): void {
    const problems = [
      ...this.conflicts.map((c) => `unexplained conflict: ${c}`),
      ...[...this.accepted.keys()].map((id) => `config/accepted-conflicts.json explains ${id}, which is not (or no longer) in conflict: remove it`),
      ...[...this.overrides.keys()].map((id) => `an override sets ${id}, which the build does not use: check the id`),
    ];
    if (problems.length > 0) throw new Error(`the sources need attention:\n  - ${problems.join("\n  - ")}`);
  }
}
