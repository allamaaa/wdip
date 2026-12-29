/**
 * Versioned airport and navigation data format (v1).
 *
 * The build pipeline writes these files, the simulator reads them, and both sides validate against this module.
 * Nothing here is specific to an airport: a future automatic generator must emit the same format.
 *
 * Every safety-critical value is a `Sourced<T>`: it carries where it came from, or an explicit reason it is missing.
 */
import { z } from "zod";
import type { DegMag, DegTrue, VariationEastDeg } from "../units/angles.ts";
import type { Feet, FeetMsl, Kilohertz, NauticalMiles } from "../units/quantity.ts";

export const SCHEMA_VERSION = "1.0.0";
export const PRACTICE_NOTICE = "For simulator practice only. Never use for real-world navigation.";

// --- Units -----------------------------------------------------------------------------------------------------

/** Gives a validated number its branded unit type. */
const quantity = <Q extends number>(schema: z.ZodNumber): z.ZodType<Q, number> => schema as unknown as z.ZodType<Q, number>;

const degMag = quantity<DegMag>(z.number().min(0).lt(360));
const degTrue = quantity<DegTrue>(z.number().min(0).lt(360));
const variationEastDeg = quantity<VariationEastDeg>(z.number().min(-180).max(180));
const feet = quantity<Feet>(z.number().min(0));
const feetMsl = quantity<FeetMsl>(z.number().min(-1500).max(60000));
const nauticalMiles = quantity<NauticalMiles>(z.number().min(0));
const kilohertz = quantity<Kilohertz>(z.number().int().positive());
const angleDeg = z.number().positive().max(10);
const year = z.number().int().min(1900).max(2100);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cycleId = z.string().regex(/^\d{4}$/);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/** Decimal degrees, WGS 84, north and east positive. */
export const positionSchema = z.strictObject({
  latDeg: z.number().min(-90).max(90),
  lonDeg: z.number().min(-180).max(180),
});

// --- Provenance ------------------------------------------------------------------------------------------------

/** Exactly where a published value was read. `raw` is the source text before decoding. */
export const sourceRefSchema = z.strictObject({
  dataset: z.enum(["cifp", "nasr"]),
  cycle: cycleId,
  file: z.string().min(1),
  record: z.string().min(1),
  field: z.string().min(1),
  raw: z.string(),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

const published = <T extends z.ZodType>(value: T) =>
  z.strictObject({
    method: z.literal("published"),
    value,
    source: sourceRefSchema,
    /** The same quantity in another official dataset. Agreement within tolerance was checked by the build. */
    corroboration: z.array(z.strictObject({ value, source: sourceRefSchema })),
  });

const derived = <T extends z.ZodType>(value: T) =>
  z.strictObject({ method: z.literal("derived"), value, rule: z.string().min(1), inputs: z.array(z.string()).min(1) });

/** Read by hand from an FAA chart because no FAA dataset carries it. */
const transcriptionFields = {
  chartName: z.string().min(1),
  amendment: z.string().min(1),
  amendmentDate: isoDate,
  transcribedFromCycle: cycleId,
  transcribedBy: z.string().min(1),
  /** True only while a person's check matches both the current cycle and the current amendment. */
  verified: z.boolean(),
  /** Why the transcription is not verified; null when it is. */
  unverifiedReason: z.string().nullable(),
};
const transcriptionSchema = z.strictObject(transcriptionFields);
export type Transcription = z.infer<typeof transcriptionSchema>;

const transcribed = <T extends z.ZodType>(value: T) =>
  z.strictObject({ method: z.literal("transcribed"), value, transcription: transcriptionSchema });

const unavailable = z.strictObject({ method: z.literal("unavailable"), reason: z.string().min(1) });

const sourced = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion("method", [published(value), transcribed(value), derived(value), unavailable]);

export type Published<T> = {
  readonly method: "published"; readonly value: T; readonly source: SourceRef;
  readonly corroboration: { readonly value: T; readonly source: SourceRef }[];
};
export type Derived<T> = { readonly method: "derived"; readonly value: T; readonly rule: string; readonly inputs: string[] };
export type Transcribed<T> = { readonly method: "transcribed"; readonly value: T; readonly transcription: Transcription };
export type Unavailable = { readonly method: "unavailable"; readonly reason: string };
export type Sourced<T> = Published<T> | Transcribed<T> | Derived<T> | Unavailable;

/** Reads a value, or throws with the recorded reason. There is deliberately no variant with a default. */
export function requireValue<T>(s: Sourced<T>, what: string): T {
  if (s.method === "unavailable") throw new Error(`${what} is unavailable: ${s.reason}`);
  return s.value;
}

/** Keys that identify a facility across files, e.g. "vhf:K3/GFK", "waypoint:KFAR/OBTIE", "runway:KGFK/35L". */
const facilityKey = z.string().regex(/^(vhf|ndb|waypoint|runway|localizer):[A-Z0-9]+\/[A-Z0-9-]+$/);

const header = {
  schemaVersion: z.literal(SCHEMA_VERSION),
  notice: z.literal(PRACTICE_NOTICE),
  cycle: cycleId,
};

// --- Navaids and waypoints -------------------------------------------------------------------------------------

export const vhfNavaidSchema = z.strictObject({
  key: facilityKey,
  ident: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["VOR", "VOR/DME", "VORTAC", "TACAN", "DME"]),
  /** What a civil receiver can use. A TACAN gives distance but no VOR azimuth. */
  provides: z.strictObject({ azimuth: z.boolean(), distance: z.boolean() }),
  frequencyKhz: sourced(kilohertz),
  /** DME/TACAN channel, e.g. "90X"; null for a VOR without DME. */
  channel: z.string().nullable(),
  /** NASR standard service volume codes, e.g. "VH", "DL"; null when none is published. */
  serviceVolume: z.strictObject({ vor: z.string().nullable(), dme: z.string().nullable() }),
  position: sourced(positionSchema),
  dmePosition: sourced(positionSchema),
  /** Fixed alignment of the 0° radial from true north. NOT the current magnetic variation. */
  stationDeclination: sourced(variationEastDeg),
  stationDeclinationEpochYear: sourced(year),
  elevationFtMsl: sourced(feetMsl),
  status: z.string().min(1),
  remarks: z.array(z.string()),
});
export type VhfNavaid = z.infer<typeof vhfNavaidSchema>;

export const ndbSchema = z.strictObject({
  key: facilityKey,
  ident: z.string().min(1),
  name: z.string().min(1),
  /** NASR class code, e.g. "LOMW": compass locator at an outer marker, without voice. */
  classCode: z.string().min(1),
  frequencyKhz: sourced(kilohertz),
  position: sourced(positionSchema),
  status: z.string().min(1),
  remarks: z.array(z.string()),
});
export type Ndb = z.infer<typeof ndbSchema>;

export const navaidsFileSchema = z.strictObject({
  ...header,
  vhf: z.array(vhfNavaidSchema),
  ndb: z.array(ndbSchema),
});
export type NavaidsFile = z.infer<typeof navaidsFileSchema>;

export const waypointSchema = z.strictObject({
  key: facilityKey,
  ident: z.string().min(1),
  /** ICAO region for an enroute waypoint, airport for a terminal waypoint. */
  scope: z.enum(["enroute", "terminal"]),
  position: sourced(positionSchema),
  /** Current magnetic variation at the fix as coded by the FAA for this cycle. */
  magneticVariation: sourced(variationEastDeg),
});
export type Waypoint = z.infer<typeof waypointSchema>;

export const waypointsFileSchema = z.strictObject({ ...header, waypoints: z.array(waypointSchema) });
export type WaypointsFile = z.infer<typeof waypointsFileSchema>;

// --- Airports --------------------------------------------------------------------------------------------------

export const frequencySchema = z.strictObject({
  /** FAA use codes, e.g. "ATIS", "LCL/P", "APCH/P DEP/P", "GND/P", "CTAF". */
  use: z.string().min(1),
  callsign: z.string().nullable(),
  sectorization: z.string().nullable(),
  hours: z.string().nullable(),
  frequencyKhz: sourced(kilohertz),
});

export const runwayEndSchema = z.strictObject({
  key: facilityKey,
  ident: z.string().min(1),
  /** Landing threshold, which is where glidepaths and procedures refer to. */
  landingThreshold: sourced(positionSchema),
  /** Physical end of the runway. Differs from the threshold when that is displaced. */
  pavementEnd: sourced(positionSchema),
  thresholdElevationFtMsl: sourced(feetMsl),
  displacedThresholdFt: sourced(feet),
  touchdownZoneElevationFtMsl: sourced(feetMsl),
  /** Uses the airport's variation of record, not today's variation. */
  magneticBearing: sourced(degMag),
  /** Crossing height of the electronic glidepath; `basis` says which kind the FAA coded. */
  electronicTch: z.strictObject({
    basis: z.enum(["ils", "rnav", "vgsi", "default", "unspecified"]),
    heightFt: sourced(feet),
  }),
  markings: z.strictObject({ type: z.string().nullable(), condition: z.string().nullable() }),
  /** NASR approach light system code, e.g. "MALSR"; null when none is published. */
  approachLights: z.string().nullable(),
  reil: z.boolean(),
  /** Visual glide slope indicator. Its angle and crossing height can differ from the ILS. */
  vgsi: z.strictObject({ code: z.string().min(1), angleDeg: sourced(angleDeg), tchFt: sourced(feet) }).nullable(),
});
export type RunwayEnd = z.infer<typeof runwayEndSchema>;

export const runwaySchema = z.strictObject({
  id: z.string().min(1),
  lengthFt: sourced(feet),
  widthFt: sourced(feet),
  surface: z.string().min(1),
  treatment: z.string().nullable(),
  /** NASR edge light intensity code ("HIGH", "MED", "LOW", ...); null when none is published. */
  edgeLights: z.string().nullable(),
  ends: z.tuple([runwayEndSchema, runwayEndSchema]),
});
export type Runway = z.infer<typeof runwaySchema>;

export const localizerSchema = z.strictObject({
  key: facilityKey,
  /** Morse identifier as transmitted, e.g. "IGFK". */
  ident: z.string().min(1),
  runwayEnd: facilityKey,
  /** NASR system type code, e.g. "LS" = ILS, "LD" = ILS/DME. */
  systemType: z.string().min(1),
  category: z.string().nullable(),
  frequencyKhz: sourced(kilohertz),
  /** Front course, magnetic, as used for the OBS and on charts. */
  courseMag: sourced(degMag),
  /** Front course from true north. Use this, not `courseMag`, to place the beam. */
  courseTrue: sourced(degTrue),
  stationDeclination: sourced(variationEastDeg),
  /** Full course width: the angle between full-scale left and full-scale right. */
  courseWidthDeg: sourced(angleDeg),
  position: sourced(positionSchema),
  elevationFtMsl: sourced(feetMsl),
  status: z.string().min(1),
  /** NASR back course status: N no restrictions, R restricted, U unusable, Y usable; null when not published. */
  backCourseStatus: z.enum(["N", "R", "U", "Y"]).nullable(),
  glideslope: z
    .strictObject({
      angleDeg: sourced(angleDeg),
      position: sourced(positionSchema),
      elevationFtMsl: sourced(feetMsl),
      thresholdCrossingHeightFt: sourced(feet),
      frequencyKhz: sourced(kilohertz),
      status: z.string().min(1),
    })
    .nullable(),
  dme: z
    .strictObject({
      channel: z.string().min(1),
      position: sourced(positionSchema),
      elevationFtMsl: sourced(feetMsl),
      status: z.string().min(1),
    })
    .nullable(),
  markers: z.array(
    z.strictObject({
      type: z.enum(["OM", "MM", "IM"]),
      name: z.string().nullable(),
      position: sourced(positionSchema),
      elevationFtMsl: sourced(feetMsl),
      status: z.string().min(1),
    }),
  ),
  remarks: z.array(z.string()),
});
export type Localizer = z.infer<typeof localizerSchema>;

// --- Approach procedures ---------------------------------------------------------------------------------------

/** ARINC 424 path terminators that the format can represent. */
export const pathTerminatorSchema = z.enum([
  "IF", "TF", "CF", "DF", "AF", "RF", "CA", "FA", "HF", "HM", "HA", "PI",
]);

export const altitudeConstraintSchema = z.strictObject({
  kind: z.enum(["at", "atOrAbove", "atOrBelow", "between"]),
  /** The constraint, or the lower limit of "between". */
  ftMsl: feetMsl,
  /** Upper limit of "between". */
  upperFtMsl: feetMsl.nullable(),
  /** Glideslope altitude at this fix, printed on ILS charts so that the pilot can check the altimeter. */
  glideslopeFtMsl: feetMsl.nullable(),
});

export const legSchema = z.strictObject({
  path: pathTerminatorSchema,
  /** The fix the leg ends at, or for FA, holds and procedure turns the fix it starts from. */
  fix: facilityKey.nullable(),
  roles: z.array(z.enum(["IAF", "IF", "FACF", "FAF", "stepdown", "MAP", "flyover"])),
  /** Where the fix lies from a navaid: magnetic radial or course line, and DME distance. */
  navaidFix: z
    .strictObject({ navaid: facilityKey, bearingMag: degMag.nullable(), distanceNmi: nauticalMiles.nullable() })
    .nullable(),
  /** Magnetic course of the leg. Its north reference is the declination of the navaid that defines it. */
  courseMag: degMag.nullable(),
  distanceNmi: nauticalMiles.nullable(),
  turn: z.enum(["L", "R"]).nullable(),
  altitude: altitudeConstraintSchema.nullable(),
  /** Descent angle of the leg, positive down. */
  descentAngleDeg: angleDeg.nullable(),
  arc: z.strictObject({ center: facilityKey, radiusNmi: nauticalMiles, startRadialMag: degMag, endRadialMag: degMag }).nullable(),
  /** `legMinutes` and `legNmi` are null when nothing is published; standard timing then applies (AIM 5-3-8). */
  hold: z
    .strictObject({
      inboundCourseMag: degMag,
      turn: z.enum(["L", "R"]),
      legMinutes: z.number().positive().nullable(),
      legNmi: nauticalMiles.nullable(),
    })
    .nullable(),
  procedureTurn: z
    .strictObject({
      outboundCourseMag: degMag,
      turnOutboundMag: degMag,
      turnInboundMag: degMag,
      remainWithinNmi: nauticalMiles,
    })
    .nullable(),
});
export type Leg = z.infer<typeof legSchema>;

const sourcedLegSchema = z.strictObject({ ...legSchema.shape, source: sourceRefSchema.nullable() });

export const approachKindSchema = z.enum(["ILS", "LOC", "LOC-BC", "VOR", "RNAV"]);
export type ApproachKind = z.infer<typeof approachKindSchema>;

export const chartSchema = z.strictObject({
  name: z.string().min(1),
  code: z.enum(["IAP", "APD"]),
  /** d-TPP amendment, e.g. "12E" or "0F" (original, revision F); null for charts without one. */
  amendment: z.string().nullable(),
  amendmentDate: isoDate.nullable(),
  pdfFile: z.string().regex(/^[A-Z0-9]+\.PDF$/),
  url: z.url(),
  sha256,
});
export type Chart = z.infer<typeof chartSchema>;

const approachProvenance = z.discriminatedUnion("method", [
  z.strictObject({ method: z.literal("published"), dataset: z.literal("cifp"), cycle: cycleId }),
  z.strictObject({ method: z.literal("transcribed"), transcription: transcriptionSchema }),
  z.strictObject({ method: z.literal("unavailable"), reason: z.string().min(1) }),
]);

export const approachSchema = z.strictObject({
  /** CIFP procedure identifier, e.g. "I35L", "B17R". */
  ident: z.string().min(1),
  chartName: z.string().min(1),
  kind: approachKindSchema,
  runwayEnd: facilityKey.nullable(),
  localizer: facilityKey.nullable(),
  provenance: approachProvenance,
  availability: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("available") }),
    z.strictObject({ status: z.literal("disabled"), reasons: z.array(z.string().min(1)).min(1) }),
  ]),
  /** Each begins at an initial or feeder fix and joins `final`. */
  transitions: z.array(z.strictObject({ ident: z.string().min(1), legs: z.array(sourcedLegSchema).min(1) })),
  final: z.array(sourcedLegSchema),
  missed: z.array(sourcedLegSchema),
});
export type Approach = z.infer<typeof approachSchema>;

export const airportFileSchema = z.strictObject({
  ...header,
  ident: z.string().regex(/^[A-Z0-9]{3,4}$/),
  faaId: z.string().regex(/^[A-Z0-9]{3,4}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  state: z.string().length(2),
  referencePoint: sourced(positionSchema),
  elevationFtMsl: sourced(feetMsl),
  /** Variation of record: used for published magnetic bearings at this airport. It is NOT today's variation. */
  variationOfRecord: sourced(variationEastDeg),
  variationOfRecordEpochYear: sourced(year),
  frequencies: z.array(frequencySchema),
  runways: z.array(runwaySchema),
  localizers: z.array(localizerSchema),
  approaches: z.array(approachSchema),
  charts: z.array(chartSchema),
});
export type AirportFile = z.infer<typeof airportFileSchema>;

// --- Manifest --------------------------------------------------------------------------------------------------

export const manifestSchema = z.strictObject({
  ...header,
  region: z.strictObject({
    id: z.string().min(1),
    airports: z.array(z.string()).min(1),
    navaidBufferNmi: nauticalMiles,
    waypointBufferNmi: nauticalMiles,
  }),
  effectiveDate: isoDate,
  expirationDate: isoDate,
  datasets: z.array(
    z.strictObject({
      id: z.enum(["cifp", "nasr", "dtpp"]),
      title: z.string().min(1),
      cycle: cycleId,
      effectiveDate: isoDate,
      url: z.url(),
      sha256,
      bytes: z.number().int().positive(),
    }),
  ),
  files: z.array(z.strictObject({ path: z.string(), sha256, bytes: z.number().int().positive() })),
});
export type Manifest = z.infer<typeof manifestSchema>;
