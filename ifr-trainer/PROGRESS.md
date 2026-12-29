# Progress

| Milestone | State |
| --- | --- |
| 1. Data pipeline for KGFK and KFAR | Complete and approved. 5 transcribed charts wait for the owner's check. |
| 2. Flight model, 2D six-pack, keyboard | Complete, waiting for the owner's approval |
| 3-8 | Not started |

# Milestone 2: flight model, six-pack and keyboard

## Plan

JSBSim runs as WebAssembly at a fixed 120 Hz, over flat ground at the elevation of the chosen runway. The instruments are computed
only from what real instruments sense (pressures, gyro angles, body rates, accelerations), never from the true position or speed. The
2D panel draws them, and keys or the mouse move the controls. The parts:

| Part | Task |
| --- | --- |
| `src/sim/flightModel.ts` | The only file that talks to JSBSim. Returns `sensors` for the instruments and `truth` for tests and later the scenery. |
| `src/sim/session.ts` | One flight: fixed steps, pause, crash |
| `src/sim/pilotControls.ts` | Turns held keys into smooth control movement |
| `src/instruments/` | Six-pack and compass |
| `src/app/` | Page, gauges, keys, knobs |
| `tools/flight/` | Test pilot for the flight tests, and the performance report |

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| Browser build of JSBSim equals the native build, 90 s of maneuvers in a 20 kt wind, 12 quantities | 1e-6 of each unit | Same equations, only rounding may differ | pass |
| Stall speed at 2,400 lb | 5 kt | Model of the class, not of one airplane | 55.2 and 49.2 KCAS, reference 51 and 46 |
| Climb at 2,400 lb near sea level | 15 % | Same | 693 ft/min, reference 700. **Calibrated, see finding 2** |
| Top speed at 2,400 lb within 2,700 rpm | 5 % | Same | 127 kt, reference 123 |
| Trimmed flight, wings held level, 2 minutes | 5 ft, 0.5 kt | Far below what a pilot can see | pass |
| Turn rate equals g tan(bank) / V | 0.1 deg/s | Reading precision of the turn coordinator | pass |
| Wind triangle, 6 combinations of heading and wind | 1 deg, 0.7 kt | Small heading changes during the minute | pass |
| Altimeter in the standard atmosphere | 2 ft | Needle width is about 5 ft | pass |
| Airspeed indicator equals calibrated airspeed | 0.05 kt | | pass |
| Vertical speed indicator settles | 6 to 9 s | FAA-H-8083-15B | pass |
| Heading indicator drift | 0.01 deg in 15 minutes | Earth rate and meridian convergence | pass, about 11 deg/h here |
| Magnetic variation at the published fixes | 0.1 deg | The FAA rounds to 0.1 deg | pass, at most 0.06 deg |
| The flight does not depend on the frame rate | exact | Fixed steps | pass |
| Tests, type check, production build | no failure | | 284 tests pass, type check and build pass |

`npm run flight:report` flies the performance tests again and prints:

| Flight test | 2,400 lb (maximum) | 1,880 lb (default) | Reference at 2,400 lb |
| --- | --- | --- | --- |
| Stall, flaps up, power off (KCAS) | 55.2 | 49.6 | 51 |
| Stall, flaps 30, power off (KCAS) | 49.2 | 44.3 | 46 |
| Climb near sea level, 76 KCAS (ft/min) | 693 | 1120 | 700 |
| Top level speed near sea level within 2,700 rpm (kt) | 127 at 2699 rpm, 166 hp | | 123 |
| Takeoff ground roll, flaps 10 (ft) | 1192 | | 890 |
| Cruise at 3,000 ft, 105 KCAS | | 110 KTAS at 2328 rpm, 97 hp | |

The reference is the published performance of the 1981 Cessna 172P, which the JSBSim model describes. **It comes from a third-party
transcription (172guide.com) seen in search results, not from the original handbook.**

## Status

**Tested automatically:** everything in the table above, the signs of all controls, flaps, fuel burn, mixture cut and restart,
turbulence strength and repeatability, altimeter setting, taxi, brakes, takeoff, landing, crash, pause, key map.

**Checked by driving the production build in Chromium, without a test in the repository:** start screen, all keys and knobs,
remapping and its storage, fields that block the flight keys, a takeoff flown with the keyboard only, crash and reset, layout from
1100x700 to 1920x1080, 60 frames per second. That machine has no display, so the frame rate on a real laptop is unverified, as are
Firefox and Safari.

**Not verified:** the feel of the controls. Their speeds are my choice (`src/sim/pilotControls.ts`) and need a pilot's opinion.

## Findings

1. **JSBSim is inconsistent about wind at the start of a flight.** Its initial conditions take the wind as the direction it blows
   from, its flight equations as the direction it blows to. Set as documented, a 20 kt headwind started the aircraft at 62 kt instead
   of 100. The aircraft is therefore trimmed in calm air and then moved into the wind (`FlightModel.#enterWind`).
2. **The engine power is calibrated.** The original engine file gives more than 200 hp from an engine rated at 160, because JSBSim 1.2 sets
   the power from `<bsfc>` and ignores the rating. The climb was 866 ft/min instead of 700. With `<bsfc>` 0.36 instead of 0.32 it is
   693. The engine still gives up to 186 hp in a climb: with an honest 160 hp, the thrust table of the model's propeller
   allows only 497 ft/min. So the climb rate is no independent proof of the model. Stall speeds were not tuned.
3. **The altimeter reads 16 ft low at 3,000 ft with a setting of 29.10.** This is correct: the simulated air has 15 C at sea level at any
   pressure, which is warmer than standard for a low pressure. A real altimeter does the same.
4. **JSBSim returns 0 for a misspelled property.** The wrapper checks every name and stops instead.

## Engineering assumptions

- Magnetic variation between the FAA's fixes is a plane fitted to their 124 published values. An independent check with
  the World Magnetic Model gave the same within 0.04 deg at both airports.
- T trims nose down and G nose up. SPEC.md gives only "T / G".
- A touchdown faster than 611 ft/min, or any contact other than the wheels, is a crash. The limit is 1.2 times the descent speed for
  which the former 14 CFR 23.473 had landing gear designed.
- Light, moderate and severe turbulence use the 15, 30 and 45 kt wind levels of MIL-F-8785C.
- The dials show the stall speeds of this model, so that the markings agree with how it flies.

## Known limitations

- Takeoff roll is about a third longer than the reference. High and heavy climbs are weak: 290 ft/min at 7,000 ft with full mixture.
- At full power with the yoke released, the aircraft rolls left after lift-off, to 50 deg of bank in about 14 s. It has to be flown.
- **Added without being in SPEC.md:** a small compass readout. Without one, the heading indicator could not be realigned after it drifts.
  It shows a value in steady flight only. Turning and acceleration errors of a real compass are not simulated.
- The attitude indicator has no errors. There is no pitot-static position error, and no lag in the altimeter.
- Wind is the same at every height, and the temperature is always standard. Both belong to the weather of Milestone 7.
- No sound, no joystick, no fuel selector, no engine start: the engine runs from the start. The clock is a flight timer only.
- There is no view outside. Runway starts are flown on instruments.

## Decisions for the owner

1. Accept the calibrated engine, or supply data of a real propeller to replace the thrust table.
2. Keep the added compass readout?
3. The model file says that it "is not to be sold" and is "for educational and entertainment purposes only". This matters if the
   simulator is ever sold. See `LICENSES.md`.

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
| Tests, type check, production build | no failure | | 218 tests at the end of Milestone 1 |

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
- Terrain and obstacles belong to Milestone 5.
- The FAA keeps only recent cycles online. Later, 2613 can be rebuilt and verified from the committed extracts, but its PDFs cannot
  be downloaded again.

## Decisions for the owner

1. Compare the 5 transcribed charts with the PDFs, and confirm or correct them.
2. Settled: `@0x62/jsbsim-wasm` is a beta (1.2.4-beta.4). It is pinned, and checked against the native build of JSBSim.
