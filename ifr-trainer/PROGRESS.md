# Progress

| Milestone | State |
| --- | --- |
| 1. Data pipeline for KGFK and KFAR | Complete, waiting for the owner's approval |
| 2-8 | Not started |

# Milestone 1: FAA data pipeline

## Plan

`fetch` downloads one FAA cycle and locks it by hash. `extract` copies the raw records of the region, untouched, into files that
are committed. `build` turns them into the simulator's format. `verify` compares the result with the charts. Each stage reads
only what the previous one wrote, so everything after `fetch` is reproducible offline.

Sources, in order of precedence: CIFP, NASR, transcription from a chart, documented derivation, `unavailable`.

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| CIFP and NASR agree: frequency | exact | Integer kHz | 16 compared, 0 differ |
| CIFP and NASR agree: position | 0.5 m | The CIFP resolution is 0.01 arc-second, 0.31 m | 166 compared, at most 0.16 m |
| CIFP and NASR agree: elevation, length, height | 0.5 ft | The CIFP rounds to whole feet | 44 compared, at most 0.5 ft |
| CIFP and NASR agree: declination, variation | 0.5 deg | NASR gives whole degrees | 11 compared, 0 differ |
| CIFP and NASR agree: localizer course | 0.05 deg | The CIFP rounds to 0.1 deg | 1 compared, 0.03 deg |
| CIFP and NASR agree: glideslope angle | 0.005 deg | Both give 0.01 deg | 1 compared, 0 |
| Data and charts agree | Precision of the chart | Values are printed rounded | 249 compared: 243 equal, 6 within the source's own rounding |
| Runway length equals distance between ends | 1 ft | Whole feet, plus rounding of the positions | 7 runways, at most 0.7 ft |
| Runway bearing plus variation of record equals true bearing | 0.5 deg | Whole degrees | 14 ends, at most 0.47 deg |
| Localizer course equals line from threshold to antenna | 0.02 deg | NASR gives 0.01 deg | 3, at most 0.009 deg |
| Fixes lie on their radial | 0.1 deg coded, 0.5 deg from a chart | Tenths, whole degrees | At most 0.48 deg (DITRE: NASR 269.52, chart 270) |
| Fixes lie at their DME distance, legs have their length | 0.06 nmi | Tenths, plus rounding of the positions | At most 0.057 nmi |
| Glideslope altitude at the final fix | 3 ft | Whole feet, plus rounding of crossing height and elevation | At most 1.3 ft, see "Findings" |
| Distances and bearings against GeographicLib | see `tests/unit/geodesy.test.ts` | Independent implementation | pass |
| Same inputs give the same output | byte for byte | | pass |
| Tests, type check, production build | no failure | | 218 tests pass, type check and build pass |

## Status

**Implemented and tested on real FAA data:** all four stages for cycle 2613. Also run from start to end on the previous cycle
(2612), to prove that a new cycle works: the build succeeded, and the verification correctly listed the 8 KFAR charts that have
a different revision there. The record decoders were also run over the complete national CIFP file (more than 220,000 records of the
types used), without a failure.

**Implemented, but not confirmed by a person:** the 7 procedures on 5 charts that are in no FAA data set:

| Airport | Chart | Amendment | Procedures |
| --- | --- | --- | --- |
| KGFK | ILS OR LOC RWY 35L | 12E, 12 Jun 2025 | I35L, L35L |
| KGFK | LOC BC RWY 17R | 13B, 26 Dec 2024 | B17R |
| KGFK | VOR RWY 17R | 6C, 26 Dec 2024 | S17R |
| KGFK | VOR RWY 35L | 7C, 26 Dec 2024 | S35L |
| KFAR | ILS OR LOC RWY 18 | Orig-F, 3 Sep 2026 | I18, L18 |

They were transcribed by an AI that read the rendered charts twice. Automatic checks: every number and name occurs in the text of
the PDF; fixes, distances, arcs and holds agree with the FAA's positions and with two NASR tables that the build does not use.
These checks cannot prove that a number was given its right meaning. **The owner has to compare them with the charts** (README,
"Confirm a transcription"). Until then they are flagged as unverified in the data.

**Checked once by hand, without an automated test:** the production build loaded and validated all data files in Chromium. The
automated tests of the loader (`src/navdata/index.ts`) run in Node. It needs a secure context (HTTPS or localhost) for the hash check.

## Findings

1. **The verification targets in SPEC.md hold.** KGFK ILS 35L: 109.1 MHz, 2.76 deg, field elevation 845 ft (NASR: 845.2).
   KFAR ILS 18: 108.9 MHz, final course 176 deg (NASR: 176.47).
2. **The CIFP does not contain these approaches.** It has neither the procedures nor the localizer records of KGFK 35L and
   KFAR 18. The FAA lists them in the `Not_In_CIFP.xlsx` that comes with the CIFP. Their localizer and glideslope values come from
   NASR, their legs from the charts. Not a fault of the parser: the FAA's list and our missing procedures are the same 7.
3. **Localizer width is published for KFAR 36 only** (3.84 deg). The other two are derived and marked so: 4.79 deg for KGFK 35L and
   4.00 deg for KFAR 18. The rule gives 3.84 deg for KFAR 36, the same as the FAA.
4. **Three different variations at KGFK**, kept apart: variation of record 6 E (1985), VOR declination 9 E (1965), and about 2.8 E
   at present. The VOR legs only fit their fixes with 9 E.
5. **KFAR 36: legs are coded with a course of 356.0 deg, the localizer with 356.5 deg.** NASR and the antenna position give 356.47.
   Half a degree is about 86 ft at the threshold, so a simulator must place the beam from `localizer.courseTrue`, not from a leg.
6. **Rounding twice.** 356.47 is printed as 356, but the CIFP codes 356.5, which would round to 357. Six chart values differ by one
   for this reason. The comparison marks them "rounding" instead of "match".
7. **Charted glideslope altitudes use two conventions.** KGFK 35L (2536 ft) and KFAR 36 (2800 ft) match a flat earth within
   0.3 ft. KFAR 18 (2432 ft) matches only with the curvature of the earth, within 1.3 ft. The real beam follows the curved one,
   so in Milestone 3 the glideslope will cross HISER about 27 ft above the charted altitude.
8. **Two threshold crossing heights.** The ILS and the PAPI of a runway differ (KFAR 18: 51 and 68 ft). Both are in the data.
9. **Glideslope antenna.** Its elevation and angle alone give a crossing height 1-4 ft below the published one. Milestone 3 should fit the
   beam to the published crossing height.
10. **Errors on the FAA's side:** the CIFP readme gives 26 December 2026 as the effective date, while the data file itself and the
    FAA website give 24 December. The FAA's edition API still reported the November edition as current on 2026-12-29. The
    pipeline therefore computes the cycle from the AIRAC calendar, and checks the date inside every file.

## Engineering assumptions

- NAD 83 (FAA) and WGS 84 (simulator) are treated as identical. They differ by 1-2 m in this area.
- A localizer sends "I" before the identifier in NASR (NASR "GFK" is "IGFK"). Confirmed by 1273 of 1279 records of the national CIFP.
- Navaids within 80 nmi of the line between the airports are included, and fixes within 30 nmi (`config/region.json`). Whatever an
  approach refers to is included at any distance.
- Course width by the rule in SPEC.md, for a localizer without a published width.
- Charted climbs such as "climb to 3600 then right turn" are transcribed as a climb on the final approach course.

## Known limitations

- Not in the data: approach minimums, minimum safe altitudes, visual descent points, notes and restrictions on the charts ("procedure
  NA for arrival on ..."), SIDs, STARs, airways, UHF frequencies. They are on the chart PDFs.
- For KFAR ILS 36 the CIFP codes only the first of the two charted missed approaches, not the one for DME aircraft via GORGY.
- RNAV procedures are in the data but disabled: the aircraft has no GPS.
- There is no magnetic model for the present variation at any point, only the FAA's value at each fix. Milestone 2 needs one for the compass.
- Terrain and obstacles belong to Milestone 5.
- The FAA keeps only recent cycles online. Later, 2613 can be rebuilt and verified from the committed extracts, but its PDFs cannot
  be downloaded again.

## Decisions for the owner

1. Compare the 5 transcribed charts with the PDFs, and confirm or correct them.
2. `@0x62/jsbsim-wasm`, named in SPEC.md for Milestone 2, is a beta (1.2.4-beta.4 when checked). Nothing depends on it yet.
