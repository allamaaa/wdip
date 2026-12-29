import { geodesicInverse } from "../../../src/geo/geodesy.ts";
import type { AirportFile, Localizer, Runway, RunwayEnd } from "../../../src/navdata/schema.ts";
import { DEG, magneticToTrue, degMag, variationEast, type DegMag, type DegTrue } from "../../../src/units/angles.ts";
import { feet, feetMsl, megahertzTextToKilohertz, metersToFeet } from "../../../src/units/quantity.ts";
import { airportRecord, localizerRecord, runwayRecord, vhfNavaidRecord } from "../arinc424/records.ts";
import type { SourcedField } from "../arinc424/record.ts";
import { DataParseError } from "../errors.ts";
import type { Extract } from "../extract.ts";
import { decimal, type NasrFile, type NasrRow } from "../nasr/table.ts";
import { byKey, nasrMhz } from "./navaids.ts";
import { compare, type Resolver } from "./resolver.ts";

/** Half the full-scale sector width at the runway threshold for a standard localizer. */
const LOCALIZER_HALF_WIDTH_FT = 350;
export const LOCALIZER_WIDTH_RULE =
  "full angle = 2 x atan(350 ft / distance from localizer antenna to threshold), limited to 3-6 degrees";

export function deriveCourseWidthDeg(antennaToThresholdFt: number): number {
  const full = (2 * Math.atan(LOCALIZER_HALF_WIDTH_FT / antennaToThresholdFt)) / DEG;
  return Math.min(6, Math.max(3, full));
}

type AirportCore = Omit<AirportFile, "schemaVersion" | "notice" | "cycle" | "approaches" | "charts">;

function magnetic(field: SourcedField<{ reference: "magnetic"; deg: DegMag } | { reference: "true"; deg: DegTrue }> | null): SourcedField<DegMag> | null {
  if (field === null) return null;
  if (field.value.reference !== "magnetic") throw new DataParseError(`${field.locator.record}: true-referenced course is not supported`);
  return { ...field, value: field.value.deg };
}

export function buildAirport(ident: string, extract: Extract, resolver: Resolver): AirportCore {
  const cifpHere = (section: string) => extract.cifp.filter((r) => r.section === section && r.text(7, 10) === ident);
  const cifp = airportRecord(cifpHere("PA")[0]!);
  const base = extract.nasr.get("APT_BASE.csv")!.find((r) => (r.text("ICAO_ID") || r.text("ARPT_ID")) === ident)!;
  const faaId = base.text("ARPT_ID");
  const nasrHere = (file: NasrFile): NasrRow[] =>
    extract.nasr.get(file)!.filter((r) => r.text(file === "FRQ.csv" ? "SERVICED_FACILITY" : "ARPT_ID") === faaId);

  const id = `airport:${ident}`;
  const runways = buildRunways(ident, cifpHere("PG").map(runwayRecord), nasrHere("APT_RWY.csv"), nasrHere("APT_RWY_END.csv"), resolver);
  return {
    ident, faaId,
    name: base.text("ARPT_NAME"), city: base.text("CITY"), state: base.text("STATE_CODE"),
    referencePoint: resolver.value(`${id}.referencePoint`, {
      sources: [cifp.referencePoint, base.position()], compare: compare.position, missing: "no reference point is published",
    }),
    elevationFtMsl: resolver.value(`${id}.elevationFtMsl`, {
      sources: [cifp.elevation, base.number("ELEV", feetMsl)], compare: compare.feet, missing: "no elevation is published",
    }),
    variationOfRecord: resolver.value(`${id}.variationOfRecord`, {
      sources: [cifp.magneticVariation, base.variation("MAG_VARN", "MAG_HEMIS")], compare: compare.variation, missing: "no variation is published",
    }),
    variationOfRecordEpochYear: resolver.value(`${id}.variationOfRecordEpochYear`, {
      sources: [base.number("MAG_VARN_YEAR", (v) => v)], missing: "no epoch year is published",
    }),
    frequencies: buildFrequencies(ident, nasrHere("FRQ.csv"), resolver),
    runways,
    localizers: buildLocalizers(ident, extract, nasrHere, runways, resolver),
  };
}

/** Civil VHF communication band, in kHz. Military UHF channels cannot be tuned on the simulated radio. */
const COM_BAND_KHZ = [118_000, 136_975] as const;

function buildFrequencies(ident: string, rows: readonly NasrRow[], resolver: Resolver): AirportFile["frequencies"] {
  return rows
    .filter((r) => {
      const khz = megahertzTextToKilohertz(r.text("FREQ"));
      return khz >= COM_BAND_KHZ[0] && khz <= COM_BAND_KHZ[1];
    })
    .map((r) => {
      const sector = r.textOrNull("SECTORIZATION");
      const use = r.text("FREQ_USE");
      return {
        use, sectorization: sector,
        callsign: r.textOrNull("TOWER_OR_COMM_CALL"),
        hours: r.textOrNull("TOWER_HRS"),
        frequencyKhz: resolver.value(`frequency:${ident}/${use}/${r.text("FREQ")}/${sector ?? "all"}`, {
          sources: [nasrMhz(r, "FREQ")], missing: "no frequency is published",
        }),
      };
    });
}

type CifpRunway = ReturnType<typeof runwayRecord>;

function buildRunways(
  ident: string, cifp: readonly CifpRunway[], rows: readonly NasrRow[], endRows: readonly NasrRow[], resolver: Resolver,
): Runway[] {
  // NASR also lists helipads ("H1"); only paired runway ends are runways.
  const runways = rows.filter((r) => r.text("RWY_ID").includes("/"));
  const unmatched = new Set(cifp.map((r) => r.end));
  const result = runways.map((row): Runway => {
    const id = row.text("RWY_ID");
    const ends = id.split("/").map((end) => {
      const endRow = endRows.find((e) => e.text("RWY_ID") === id && e.text("RWY_END_ID") === end);
      if (!endRow) throw new DataParseError(`APT_RWY_END.csv has no row for ${ident} runway ${end}`);
      unmatched.delete(end);
      return { record: cifp.find((r) => r.end === end), end: buildRunwayEnd(ident, end, cifp.find((r) => r.end === end), endRow, resolver) };
    });
    const [a, b] = ends;
    if (!a || !b || ends.length !== 2) throw new DataParseError(`APT_RWY.csv: ${ident} runway "${id}" does not have two ends`);
    const key = `runway:${ident}/${id}`;
    return {
      id,
      lengthFt: resolver.value(`${key}.lengthFt`, {
        sources: [a.record?.length, row.number("RWY_LEN", feet)], compare: compare.feet, missing: "no length is published",
      }),
      widthFt: resolver.value(`${key}.widthFt`, {
        sources: [a.record?.width, row.number("RWY_WIDTH", feet)], compare: compare.feet, missing: "no width is published",
      }),
      surface: row.text("SURFACE_TYPE_CODE"),
      treatment: row.textOrNull("TREATMENT_CODE"),
      edgeLights: row.textOrNull("RWY_LGT_CODE"),
      ends: [a.end, b.end],
    };
  });
  if (unmatched.size > 0) throw new DataParseError(`CIFP runways of ${ident} that NASR does not have: ${[...unmatched].join(", ")}`);
  return result;
}

function buildRunwayEnd(ident: string, end: string, cifp: CifpRunway | undefined, row: NasrRow, resolver: Resolver): RunwayEnd {
  const key = `runway:${ident}/${end}`;
  const pavementEnd = row.position("RWY_END_");
  const displaced = row.position("DISPLACED_THR_");
  const nasrElevation = displaced ? row.number("DISPLACED_THR_ELEV", feetMsl) : row.number("RWY_END_ELEV", feetMsl);
  const vgsi = row.textOrNull("VGSI_CODE");
  return {
    key, ident: end,
    landingThreshold: resolver.value(`${key}.landingThreshold`, {
      sources: [cifp?.threshold, displaced ?? pavementEnd], compare: compare.position, missing: "no threshold position is published",
    }),
    pavementEnd: resolver.value(`${key}.pavementEnd`, { sources: [pavementEnd], missing: "no runway end position is published" }),
    thresholdElevationFtMsl: resolver.value(`${key}.thresholdElevationFtMsl`, {
      sources: [cifp?.thresholdElevation, nasrElevation], compare: compare.feet, missing: "no threshold elevation is published",
    }),
    displacedThresholdFt: resolver.value(`${key}.displacedThresholdFt`, {
      sources: [cifp?.displacedThreshold, row.number("DISPLACED_THR_LEN", feet)], compare: compare.feet,
      missing: "neither source says whether the threshold is displaced",
    }),
    touchdownZoneElevationFtMsl: resolver.value(`${key}.touchdownZoneElevationFtMsl`, {
      sources: [row.number("TDZ_ELEV", feetMsl)], missing: "no touchdown zone elevation is published",
    }),
    magneticBearing: resolver.value(`${key}.magneticBearing`, {
      sources: [magnetic(cifp?.magneticBearing ?? null)], missing: "no magnetic bearing is published",
    }),
    electronicTch: {
      basis: cifp?.tchBasis ?? "unspecified",
      heightFt: resolver.value(`${key}.electronicTch.heightFt`, { sources: [cifp?.tch], missing: "no threshold crossing height is coded" }),
    },
    markings: { type: row.textOrNull("RWY_MARKING_TYPE_CODE"), condition: row.textOrNull("RWY_MARKING_COND") },
    approachLights: row.textOrNull("APCH_LGT_SYSTEM_CODE"),
    reil: row.text("RWY_END_LGTS_FLAG") === "Y",
    vgsi: vgsi === null || vgsi === "N" || vgsi === "NONE" ? null : {
      code: vgsi,
      angleDeg: resolver.value(`${key}.vgsi.angleDeg`, {
        sources: [row.number("VISUAL_GLIDE_PATH_ANGLE", (v) => v)], missing: "no visual glide path angle is published",
      }),
      tchFt: resolver.value(`${key}.vgsi.tchFt`, {
        sources: [row.number("THR_CROSSING_HGT", feet)], missing: "no visual threshold crossing height is published",
      }),
    },
  };
}

function buildLocalizers(
  ident: string, extract: Extract, nasrHere: (file: NasrFile) => NasrRow[], runways: readonly Runway[], resolver: Resolver,
): Localizer[] {
  const cifpLocalizers = extract.cifp.filter((r) => r.section === "PI" && r.text(7, 10) === ident).map(localizerRecord);
  const cifpDmes = extract.cifp.filter((r) => r.section === "D " && r.text(7, 10) === ident).map(vhfNavaidRecord);
  const unused = new Set([...cifpLocalizers, ...cifpDmes].map((r) => r.ident));

  const result = nasrHere("ILS_BASE.csv").map((row): Localizer => {
    const end = row.text("RWY_END_ID");
    const same = (r: NasrRow): boolean => r.text("RWY_END_ID") === end && r.text("ILS_LOC_ID") === row.text("ILS_LOC_ID");
    // NASR omits the "I" that every localizer transmits first. Cross-checked below against the CIFP.
    const morse = `I${row.text("ILS_LOC_ID")}`;
    const cifp = cifpLocalizers.find((r) => r.runwayEnd === end);
    if (cifp && cifp.ident !== morse) throw new DataParseError(`${ident} ${end}: localizer ident is ${cifp.ident} in the CIFP and ${morse} in NASR`);
    const cifpDme = cifpDmes.find((r) => r.ident === morse);
    unused.delete(morse);

    const key = `localizer:${ident}/${morse}`;
    const runwayEnd = runways.flatMap((r) => r.ends).find((e) => e.ident === end);
    if (!runwayEnd) throw new DataParseError(`${ident}: localizer ${morse} serves unknown runway ${end}`);
    const antenna = resolver.value(`${key}.position`, {
      sources: [cifp?.position, row.position()], compare: compare.position, missing: "no localizer antenna position is published",
    });
    const nasrTrue = row.optional(["APCH_BEAR", "MAG_VAR", "MAG_VAR_HEMIS"], (bearing, variation, hemisphere) =>
      magneticToTrue(degMag(decimal(bearing!)), variationEast(decimal(variation!) * (hemisphere === "W" ? -1 : 1))));

    const gs = nasrHere("ILS_GS.csv").find(same);
    const dme = nasrHere("ILS_DME.csv").find(same);
    if (cifpDme && !dme) throw new DataParseError(`${ident}: the CIFP has a DME for ${morse}, NASR does not`);
    return {
      key, ident: morse, runwayEnd: runwayEnd.key,
      systemType: row.text("SYSTEM_TYPE_CODE"),
      category: row.textOrNull("CATEGORY"),
      frequencyKhz: resolver.value(`${key}.frequencyKhz`, {
        // The paired DME record carries the localizer frequency too, also when the localizer itself is not coded.
        sources: [cifp?.frequency, nasrMhz(row, "LOC_FREQ"), cifpDme?.frequency], compare: compare.exact, missing: "no frequency is published",
      }),
      courseMag: resolver.value(`${key}.courseMag`, {
        sources: [magnetic(cifp?.course ?? null), row.number("APCH_BEAR", degMag)], compare: compare.course, missing: "no course is published",
      }),
      // Only NASR gives the alignment to a hundredth of a degree, with the variation that it was computed with.
      courseTrue: resolver.value(`${key}.courseTrue`, { sources: [nasrTrue], missing: "NASR gives no localizer bearing" }),
      stationDeclination: resolver.value(`${key}.stationDeclination`, {
        sources: [cifp?.stationDeclination, row.variation("MAG_VAR", "MAG_VAR_HEMIS")], compare: compare.variation, missing: "no declination is published",
      }),
      courseWidthDeg: resolver.value(`${key}.courseWidthDeg`, {
        sources: [cifp?.courseWidth],
        derive: () => {
          const threshold = runwayEnd.landingThreshold;
          if (antenna.method === "unavailable" || threshold.method === "unavailable") return null;
          return {
            value: deriveCourseWidthDeg(metersToFeet(geodesicInverse(antenna.value, threshold.value).distance)),
            rule: LOCALIZER_WIDTH_RULE,
            inputs: [`${key}.position`, `${runwayEnd.key}.landingThreshold`],
          };
        },
        missing: "no width is published, and it cannot be derived without the antenna and threshold positions",
      }),
      position: antenna,
      elevationFtMsl: resolver.value(`${key}.elevationFtMsl`, { sources: [row.number("SITE_ELEVATION", feetMsl)], missing: "no elevation is published" }),
      status: row.text("COMPONENT_STATUS"),
      backCourseStatus: (row.textOrNull("BK_COURSE_STATUS_CODE") as Localizer["backCourseStatus"]),
      glideslope: gs ? {
        angleDeg: resolver.value(`${key}.glideslope.angleDeg`, {
          sources: [cifp?.glideslopeAngle, gs.number("G_S_ANGLE", (v) => v)], compare: compare.glideAngle, missing: "no glideslope angle is published",
        }),
        position: resolver.value(`${key}.glideslope.position`, {
          sources: [cifp?.glideslopePosition, gs.position()], compare: compare.position, missing: "no glideslope antenna position is published",
        }),
        elevationFtMsl: resolver.value(`${key}.glideslope.elevationFtMsl`, {
          sources: [cifp?.glideslopeElevation, gs.number("SITE_ELEVATION", feetMsl)], compare: compare.feet, missing: "no glideslope elevation is published",
        }),
        thresholdCrossingHeightFt: resolver.value(`${key}.glideslope.thresholdCrossingHeightFt`, {
          sources: [cifp?.glideslopeTch, ilsTch(extract, ident, end)], compare: compare.feet, missing: "no ILS threshold crossing height is coded",
        }),
        frequencyKhz: resolver.value(`${key}.glideslope.frequencyKhz`, { sources: [nasrMhz(gs, "G_S_FREQ")], missing: "no glideslope frequency is published" }),
        status: gs.text("COMPONENT_STATUS"),
      } : null,
      dme: dme ? {
        channel: dme.text("CHANNEL"),
        position: resolver.value(`${key}.dme.position`, {
          sources: [cifpDme?.dmePosition, dme.position()], compare: compare.position, missing: "no DME position is published",
        }),
        elevationFtMsl: resolver.value(`${key}.dme.elevationFtMsl`, {
          sources: [cifpDme?.elevation, dme.number("SITE_ELEVATION", feetMsl)], compare: compare.feet, missing: "no DME elevation is published",
        }),
        status: dme.text("COMPONENT_STATUS"),
      } : null,
      markers: nasrHere("ILS_MKR.csv").filter(same).map((m) => {
        const type = m.text("ILS_COMP_TYPE_CODE");
        if (type !== "OM" && type !== "MM" && type !== "IM") throw new DataParseError(`ILS_MKR.csv [${m.recordId}]: unknown marker type`);
        return {
          type, name: m.textOrNull("COMPASS_LOCATOR_NAME"),
          position: resolver.value(`${key}.marker.${type}.position`, { sources: [m.position()], missing: "no marker position is published" }),
          elevationFtMsl: resolver.value(`${key}.marker.${type}.elevationFtMsl`, {
            sources: [m.number("SITE_ELEVATION", feetMsl)], missing: "no marker elevation is published",
          }),
          status: m.text("COMPONENT_STATUS"),
        };
      }),
      remarks: nasrHere("ILS_RMK.csv").filter(same).map((r) => r.text("REMARK")),
    };
  });
  if (unused.size > 0) throw new DataParseError(`${ident}: CIFP localizers or DMEs that NASR does not have: ${[...unused].join(", ")}`);
  return result.sort(byKey);
}

/** The runway record's crossing height, when the CIFP says that it is the ILS glideslope's. */
function ilsTch(extract: Extract, ident: string, end: string): ReturnType<typeof runwayRecord>["tch"] {
  const runway = extract.cifp.filter((r) => r.section === "PG" && r.text(7, 10) === ident).map(runwayRecord).find((r) => r.end === end);
  return runway?.tchBasis === "ils" ? runway.tch : null;
}
