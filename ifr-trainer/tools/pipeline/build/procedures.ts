import type {
  Approach, ApproachKind, Leg, Localizer, Ndb, RunwayEnd, Sourced, VhfNavaid, Waypoint,
} from "../../../src/navdata/schema.ts";
import { reciprocalRunway } from "../../../src/navdata/runway.ts";
import type { DegMag } from "../../../src/units/angles.ts";
import { degMag } from "../../../src/units/angles.ts";
import { feetMsl, nauticalMiles } from "../../../src/units/quantity.ts";
import { isPrimary, legRecord, type FixReference, type LegRecord } from "../arinc424/records.ts";
import type { SourcedField } from "../arinc424/record.ts";
import { DataParseError } from "../errors.ts";
import type { Extract } from "../extract.ts";
import type { LoadedOverride, OverrideLeg } from "./overrides.ts";

type SourcedLeg = Approach["final"][number];

export interface Facilities {
  readonly vhf: readonly VhfNavaid[];
  readonly ndb: readonly Ndb[];
  readonly waypoints: readonly Waypoint[];
  readonly runwayEnds: readonly RunwayEnd[];
  readonly localizers: readonly Localizer[];
}

// --- Coded procedures (CIFP) -------------------------------------------------------------------------------------

/** ARINC 424 §5.7 route types of approach procedures that this format can represent. */
const KIND_BY_ROUTE_TYPE: Readonly<Record<string, ApproachKind>> = {
  I: "ILS", L: "LOC", B: "LOC-BC", S: "VOR", V: "VOR", D: "VOR", R: "RNAV", H: "RNAV", P: "RNAV",
};

function fixKey(ref: FixReference, airport: string, facilities: Facilities, where: string): string {
  const candidates: Record<string, () => string | undefined> = {
    PG: () => facilities.runwayEnds.find((e) => e.key === `runway:${airport}/${ref.ident.replace(/^RW/, "")}`)?.key,
    PC: () => facilities.waypoints.find((w) => w.key === `waypoint:${airport}/${ref.ident}`)?.key,
    EA: () => facilities.waypoints.find((w) => w.key === `waypoint:${ref.region}/${ref.ident}`)?.key,
    PI: () => facilities.localizers.find((l) => l.key === `localizer:${airport}/${ref.ident}`)?.key,
    "D ": () => facilities.vhf.find((n) => n.key === `vhf:${ref.region}/${ref.ident}`)?.key,
    // The FAA references locators as terminal NDBs (PN) even when their record is an enroute one (DB).
    DB: () => facilities.ndb.find((n) => n.key === `ndb:${ref.region}/${ref.ident}`)?.key,
    PN: () => facilities.ndb.find((n) => n.key === `ndb:${ref.region}/${ref.ident}`)?.key,
  };
  const key = candidates[ref.section]?.();
  if (!key) throw new DataParseError(`${where}: unknown fix ${ref.ident} (section "${ref.section}", region ${ref.region})`);
  return key;
}

/** §5.29 */
function altitudeOf(l: LegRecord): Leg["altitude"] {
  const [a, b] = [l.altitude1?.value ?? null, l.altitude2?.value ?? null];
  if (a === null) return null;
  const simple = (kind: "at" | "atOrAbove" | "atOrBelow", glideslope: number | null = null): Leg["altitude"] =>
    ({ kind, ftMsl: feetMsl(a), upperFtMsl: null, glideslopeFtMsl: glideslope === null ? null : feetMsl(glideslope) });
  switch (l.altitudeDescription) {
    case "": return simple("at");
    case "+": return simple("atOrAbove");
    case "-": return simple("atOrBelow");
    case "B": if (b !== null) return { kind: "between", ftMsl: feetMsl(b), upperFtMsl: feetMsl(a), glideslopeFtMsl: null }; break;
    case "G": return simple("at", b);
    case "H": return simple("atOrAbove", b);
    // I and J give the glideslope intercept altitude second, which is not a glideslope altitude at this fix.
    case "I": return simple("at");
    case "J": return simple("atOrAbove");
    // V gives the altitude of the coded descent path second; the constraint is the first.
    case "V": return simple("atOrAbove");
  }
  throw new DataParseError(`FAACIFP18 ${l.record.recordId}: unsupported altitude description "${l.altitudeDescription}"`);
}

const ROLES_BY_CODE: Readonly<Record<string, Leg["roles"]>> = {
  "": [], A: ["IAF"], B: ["IF"], C: ["IAF"], D: ["IAF", "FACF"], E: [], F: ["FAF"], H: [], I: ["FACF"], M: ["MAP"],
};

function turnOf(l: LegRecord): "L" | "R" | null {
  if (l.turn === "" || l.turn === "L" || l.turn === "R") return l.turn || null;
  throw new DataParseError(`FAACIFP18 ${l.record.recordId}: unsupported turn direction "${l.turn}"`);
}

export function codedLeg(l: LegRecord, facilities: Facilities, cycle: string): SourcedLeg {
  const where = `FAACIFP18 ${l.record.recordId}`;
  const need = <T>(field: SourcedField<T> | null, what: string): T => {
    if (field === null) throw new DataParseError(`${where}: ${l.path} leg without ${what}`);
    return field.value;
  };
  const roles = ROLES_BY_CODE[l.description4];
  if (!roles) throw new DataParseError(`${where}: unsupported waypoint description "${l.description4}"`);
  const course = l.course?.value ?? null;
  if (course?.reference === "true") throw new DataParseError(`${where}: true-referenced leg is not supported`);
  const magneticCourse: DegMag | null = course?.deg ?? null;
  const navaid = l.navaid ? fixKey(l.navaid, l.airport, facilities, where) : null;
  const turn = turnOf(l);
  const leg: SourcedLeg = {
    path: l.path as Leg["path"],
    fix: l.fix ? fixKey(l.fix, l.airport, facilities, where) : null,
    roles: [...roles, ...("SAB".includes(l.description3 || "-") ? ["stepdown" as const] : []), ...(l.isFlyover ? ["flyover" as const] : [])],
    navaidFix: navaid && (l.theta || l.rho)
      ? { navaid, bearingMag: l.theta ? degMag(l.theta.value) : null, distanceNmi: l.rho ? nauticalMiles(l.rho.value) : null }
      : null,
    courseMag: magneticCourse,
    distanceNmi: l.distanceOrTime?.value.kind === "distance" ? nauticalMiles(l.distanceOrTime.value.nmi) : null,
    turn,
    altitude: altitudeOf(l),
    // Zero means that no angle is published, not a level path.
    descentAngleDeg: l.verticalAngle?.value ? -l.verticalAngle.value : null,
    arc: null, hold: null, procedureTurn: null,
    source: { dataset: "cifp", cycle, file: "FAACIFP18", record: l.record.recordId, field: "entire record", raw: l.record.line.trimEnd() },
  };
  switch (l.path) {
    case "IF": case "TF": case "CF": case "DF": case "CA": case "FA":
      return leg;
    case "AF": {
      if (!navaid) throw new DataParseError(`${where}: AF leg without a center navaid`);
      const arc = {
        center: navaid, radiusNmi: nauticalMiles(need(l.rho, "a radius")),
        startRadialMag: need(l.course && magneticCourse !== null ? { ...l.course, value: magneticCourse } : null, "a start radial"),
        endRadialMag: degMag(need(l.theta, "an end radial")),
      };
      if (turn === null) throw new DataParseError(`${where}: AF leg without a turn direction`);
      return { ...leg, arc, courseMag: null };
    }
    case "HF": case "HM": case "HA": {
      if (magneticCourse === null || turn === null) throw new DataParseError(`${where}: ${l.path} leg without a course or turn direction`);
      const size = need(l.distanceOrTime, "a leg time or length");
      const hold = {
        inboundCourseMag: magneticCourse, turn,
        legMinutes: size.kind === "time" ? size.minutes : null,
        legNmi: size.kind === "distance" ? nauticalMiles(size.nmi) : null,
      };
      return { ...leg, hold, courseMag: null, distanceNmi: null, turn: null };
    }
    default:
      throw new DataParseError(`${where}: path terminator ${l.path} is not supported yet`);
  }
}

interface ProcedureDraft {
  readonly ident: string;
  readonly kind: ApproachKind;
  readonly provenance: Approach["provenance"];
  readonly transitions: Approach["transitions"];
  readonly final: SourcedLeg[];
  readonly missed: SourcedLeg[];
}

/** Gathers the CIFP legs of an airport into procedures. */
export function codedProcedures(airport: string, extract: Extract, facilities: Facilities): ProcedureDraft[] {
  const legs = extract.cifp.filter((r) => r.section === "PF" && r.text(7, 10) === airport && isPrimary(r)).map(legRecord);
  return [...Map.groupBy(legs, (l) => l.procedure)].map(([ident, all]) => {
    const own = all.filter((l) => l.routeType !== "A");
    const routeTypes = new Set(own.map((l) => l.routeType));
    const kind = KIND_BY_ROUTE_TYPE[[...routeTypes][0] ?? ""];
    if (routeTypes.size !== 1 || !kind) throw new DataParseError(`${airport} ${ident}: unsupported route type ${[...routeTypes].join(",")}`);
    for (const group of Map.groupBy(all, (l) => l.routeType + l.transition).values()) {
      if (group.some((l, i) => i > 0 && l.sequence <= group[i - 1]!.sequence)) throw new DataParseError(`${airport} ${ident}: legs out of sequence`);
    }
    const convert = (l: LegRecord): SourcedLeg => codedLeg(l, facilities, extract.cycle);
    const missedFrom = own.findIndex((l) => l.description3 === "M");
    if (missedFrom === -1) throw new DataParseError(`${airport} ${ident}: no missed approach is coded`);
    return {
      ident, kind,
      provenance: { method: "published", dataset: "cifp", cycle: extract.cycle },
      transitions: [...Map.groupBy(all.filter((l) => l.routeType === "A"), (l) => l.transition)]
        .map(([transition, group]) => ({ ident: transition, legs: group.map(convert) })),
      final: own.slice(0, missedFrom).map(convert),
      missed: own.slice(missedFrom).map(convert),
    };
  });
}

// --- Transcribed procedures --------------------------------------------------------------------------------------

/** Every facility key that a transcribed leg mentions. */
export const legKeys = (l: Pick<Leg, "fix" | "navaidFix" | "arc">): string[] =>
  [l.fix, l.navaidFix?.navaid, l.arc?.center].filter((k): k is string => typeof k === "string");

function transcribedLeg(l: OverrideLeg, kind: ApproachKind): SourcedLeg {
  const altitude = l.altitude && {
    kind: l.altitude.kind, ftMsl: feetMsl(l.altitude.ftMsl), upperFtMsl: null,
    // An "ILS OR LOC" chart prints it for both, but it means nothing without a glideslope.
    glideslopeFtMsl: l.altitude.glideslopeFtMsl === null || kind !== "ILS" ? null : feetMsl(l.altitude.glideslopeFtMsl),
  };
  return { ...l, altitude, source: null };
}

function transcribedProcedures(airport: string, overrides: readonly LoadedOverride[]): (ProcedureDraft & { chartName: string })[] {
  return overrides.filter((o) => o.airport === airport).flatMap((o) => o.chart.approaches.flatMap((a) => a.procedures.map((ident) => {
    const kind = KIND_BY_ROUTE_TYPE[ident[0]!];
    if (!kind) throw new Error(`${airport} ${ident}: unsupported procedure type in the transcription`);
    const convert = (l: OverrideLeg): SourcedLeg => transcribedLeg(l, kind);
    return {
      ident, kind, chartName: o.chart.chartName,
      provenance: { method: "transcribed" as const, transcription: o.transcription },
      transitions: a.transitions.map((t) => ({ ident: t.ident, legs: t.legs.map(convert) })),
      final: a.final.map(convert),
      missed: a.missed.map(convert),
    };
  })));
}

// --- Matching charts to procedures ---------------------------------------------------------------------------------

/** Chart title to the CIFP letters it can be coded as. Each inner list holds alternatives; each entry must be found. */
const LETTERS_BY_TITLE: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "ILS OR LOC": [["I"], ["L"]],
  "ILS": [["I"]],
  "LOC": [["L"]],
  "LOC BC": [["B"]],
  "VOR": [["S", "V"]],
  "VOR/DME": [["D", "S"]],
  "RNAV (GPS)": [["R"]],
  "RNAV (RNP)": [["H"]],
};

export interface ExpectedProcedure {
  readonly idents: readonly string[];
  readonly kind: ApproachKind;
}

/** "ILS OR LOC RWY 35L" -> I35L and L35L; "RNAV (GPS) Y RWY 09" -> R09-Y. */
export function proceduresOnChart(chartName: string): ExpectedProcedure[] {
  const m = /^(.+?)(?: ([U-Z]))? RWY (\d{2}[LCR]?)$/.exec(chartName);
  const letters = m && LETTERS_BY_TITLE[m[1]!];
  if (!m || !letters) throw new DataParseError(`do not know which procedures chart "${chartName}" shows`);
  const suffix = m[2] ? `-${m[2]}` : "";
  return letters.map((alternatives) => ({
    idents: alternatives.map((letter) => `${letter}${m[3]}${suffix}`),
    kind: KIND_BY_ROUTE_TYPE[alternatives[0]!]!,
  }));
}

// --- Availability --------------------------------------------------------------------------------------------------

/** NASR status codes of facilities that an instrument approach may use. Others are "SHUTDOWN" and "OPERATIONAL VFR ONLY". */
const IFR_STATUS = new Set(["OPERATIONAL IFR", "OPERATIONAL RESTRICTED"]);

function availabilityOf(kind: ApproachKind, localizer: Localizer | null, legs: readonly SourcedLeg[], facilities: Facilities): Approach["availability"] {
  const reasons: string[] = [];
  const need = (what: string, v: Sourced<unknown> | undefined): void => {
    if (!v) reasons.push(`${what} is unavailable: the FAA lists no such component`);
    else if (v.method === "unavailable") reasons.push(`${what} is unavailable: ${v.reason}`);
  };
  const inService = (what: string, status: string | undefined): void => {
    if (status !== undefined && !IFR_STATUS.has(status)) reasons.push(`${what} is out of service for IFR (${status})`);
  };
  if (kind === "RNAV") reasons.push("needs RNAV (GPS) equipment, which the simulated aircraft does not have");
  if (kind === "ILS" || kind === "LOC" || kind === "LOC-BC") {
    if (!localizer) reasons.push("no localizer is published for this runway");
    else {
      inService("the localizer", localizer.status);
      need("the localizer frequency", localizer.frequencyKhz);
      need("the localizer position", localizer.position);
      need("the localizer course", localizer.courseMag);
      need("the localizer true course", localizer.courseTrue);
      need("the localizer width", localizer.courseWidthDeg);
      if (kind === "LOC-BC" && localizer.backCourseStatus === "U") reasons.push("the back course is published as unusable");
      if (kind === "ILS") {
        inService("the glideslope", localizer.glideslope?.status);
        need("the glideslope angle", localizer.glideslope?.angleDeg);
        need("the glideslope position", localizer.glideslope?.position);
        need("the glideslope elevation", localizer.glideslope?.elevationFtMsl);
      }
    }
  }
  const used = new Set(legs.flatMap(legKeys));
  for (const n of facilities.vhf.filter((v) => used.has(v.key))) {
    inService(n.ident, n.status);
    need(`the ${n.ident} position`, n.position);
    need(`the ${n.ident} frequency`, n.frequencyKhz);
    if (n.provides.azimuth) need(`the ${n.ident} station declination`, n.stationDeclination);
  }
  for (const n of facilities.ndb.filter((v) => used.has(v.key))) need(`the ${n.ident} position`, n.position);
  for (const w of facilities.waypoints.filter((v) => used.has(v.key))) need(`the ${w.ident} position`, w.position);
  for (const e of facilities.runwayEnds.filter((v) => used.has(v.key))) need(`the runway ${e.ident} threshold`, e.landingThreshold);
  return reasons.length > 0 ? { status: "disabled", reasons } : { status: "available" };
}

// --- Assembly ------------------------------------------------------------------------------------------------------

/** One entry for every procedure on every published chart: coded, transcribed, or disabled with the reason. */
export function buildApproaches(
  airport: string, extract: Extract, overrides: readonly LoadedOverride[], facilities: Facilities,
): Approach[] {
  const coded = codedProcedures(airport, extract, facilities);
  const transcribed = transcribedProcedures(airport, overrides);
  const known = new Set([facilities.vhf, facilities.ndb, facilities.waypoints, facilities.runwayEnds, facilities.localizers].flatMap((l) => l.map((f) => f.key)));
  for (const t of transcribed) {
    if (coded.some((c) => c.ident === t.ident)) throw new Error(`${airport} ${t.ident} is now coded in the CIFP: remove its transcription`);
    const unknown = [...t.transitions.flatMap((x) => x.legs), ...t.final, ...t.missed].flatMap(legKeys).filter((k) => !known.has(k));
    if (unknown.length > 0) throw new Error(`${airport} ${t.ident}: the transcription refers to unknown facilities: ${unknown.join(", ")}`);
  }

  const drafts = new Set<ProcedureDraft>([...coded, ...transcribed]);
  const approachCharts = extract.charts.filter((c) => c.airport === airport && c.code === "IAP");
  const approaches = approachCharts.flatMap((chart) => proceduresOnChart(chart.name).map((expected): Approach => {
    const draft = [...drafts].find((d) => expected.idents.includes(d.ident));
    if (draft) drafts.delete(draft);
    const ident = draft?.ident ?? expected.idents[0]!;
    if (draft && "chartName" in draft && draft.chartName !== chart.name) {
      throw new Error(`${airport} ${ident} was transcribed from "${String(draft.chartName)}" but belongs to "${chart.name}"`);
    }
    const kind = draft?.kind ?? expected.kind;
    const runway = /^[A-Z](\d{2}[LCR]?)/.exec(ident)![1]!;
    const runwayEnd = facilities.runwayEnds.find((e) => e.ident === runway);
    if (!runwayEnd) throw new DataParseError(`${airport}: chart "${chart.name}" is for unknown runway ${runway}`);
    const served = kind === "LOC-BC" ? reciprocalRunway(runway) : runway;
    const localizer = kind === "ILS" || kind === "LOC" || kind === "LOC-BC"
      ? facilities.localizers.find((l) => l.runwayEnd === `runway:${airport}/${served}`) ?? null
      : null;
    const common = { ident, chartName: chart.name, kind, runwayEnd: runwayEnd.key, localizer: localizer?.key ?? null };
    if (!draft) {
      const listed = extract.notInCifp.some((p) => p.airport === airport && expected.idents.includes(p.ident));
      const reason = listed
        ? "the FAA lists this procedure as not coded in the CIFP, and it has not been transcribed from its chart"
        : "the procedure is on a current chart but not in the CIFP, and it has not been transcribed";
      return {
        ...common, provenance: { method: "unavailable", reason },
        availability: { status: "disabled", reasons: [reason] }, transitions: [], final: [], missed: [],
      };
    }
    const { provenance, transitions, final, missed } = draft;
    const legs = [...transitions.flatMap((t) => t.legs), ...final, ...missed];
    return { ...common, provenance, availability: availabilityOf(kind, localizer, legs, facilities), transitions, final, missed };
  }));
  if (drafts.size > 0) throw new DataParseError(`${airport}: procedures without a current chart: ${[...drafts].map((d) => d.ident).join(", ")}`);
  return approaches;
}
