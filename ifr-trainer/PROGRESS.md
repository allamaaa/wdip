# Progress

| Milestone | State |
| --- | --- |
| 1. Data pipeline for KGFK and KFAR | Complete and approved. The owner confirmed the 5 transcribed charts on 2026-12-29. |
| 2. Flight model, 2D six-pack, keyboard | Complete and approved |
| 3. Radios, course indicators, glideslope, DME, markers. Added by the owner: touch controls | Complete, waiting for the owner's approval |
| 4-8 | Not started |

# Milestone 3: radios, course indicators, glideslope, DME and markers

## Plan

`src/nav/signals.ts` stands for the radio waves: it takes the true position of the antennas and the FAA data, and returns what a receiver would
get, or nothing. The receivers, the needles, and later the autopilot see only that result.

| Part | Task |
| --- | --- |
| `src/nav/stations.ts` | Stations from the navigation data. Whatever lacks a value it needs is left out and listed with the reason. |
| `src/nav/serviceVolumes.ts`, `restrictions.ts` | Range by station class (AIM table 1-1-1), and the sectors that the FAA publishes as unusable |
| `src/nav/signals.ts` | VOR radial, DME slant distance, localizer, glideslope, marker beam |
| `src/nav/radios.ts` | Receivers, needles, flags, TO/FROM, source selector, marker lights |
| `src/nav/tuning.ts`, `morse.ts`, `start.ts` | Channels and knobs, identifiers, the start on the localizer |
| `src/app/radioPanel.ts`, `gauges/navDials.ts`, `identAudio.ts` | Radio panel, indicators, sound |
| `src/app/touch.ts` | Joystick, rudder, brake and trim buttons for fingers |
| `tools/flight/instrumentPilot.ts` | Test pilot that sees only the panel and moves only the joystick, rudder and throttle |

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| Radials at all fixes that the FAA defines by a VOR radial | 0.1 deg if coded, 0.5 deg if from a chart | As in Milestone 1 | pass |
| DME at all fixes that the FAA defines by a distance | 0.1 nmi | The FAA rounds to 0.1 | pass |
| Localizer needle on course at the threshold | 0.03 of full scale | About 10 ft | pass, 3 localizers |
| Localizer full scale 350 ft beside the threshold | 0.05 of full scale | AIM 1-1-9: 700 ft wide there | pass, 3 localizers |
| Reverse sensing on the back course | exact sign, 0.005 of full scale | | pass |
| Glideslope full scale 0.7 deg above and below | 0.05 of full scale | SPEC.md | pass, 3 glideslopes |
| Glideslope height at the threshold | 0.05 ft from published height plus calculated flare | See finding 1 | pass, 3 glideslopes |
| Glideslope at HISER | 20-35 ft above the charted 2,536 ft | Earth curvature, finding 7 of Milestone 1 | pass |
| VOR full scale 10 deg, TO/FROM changes abeam, flag when lost | 0.005 of full scale | SPEC.md | pass |
| Coverage limits and published restrictions | on the right side of each limit | AIM, FAA Order 8200.1D, NASR | pass |
| Marker beam at HISER on the glideslope | 2,000 ft, 5 % | FAA Order 8200.1D | pass |
| ILS on instruments only, calm and 15 kt crosswind: both needles from the start of the descent to 200 ft | 0.25 of full scale | A third of the FAA's own test standard | 9 flights, at most 0.15 |
| The same flights: true position at 200 ft | 50 ft sideways, 15 ft in height | Runways are 150 ft wide | pass, about 8 and 4 ft |
| ILS in moderate turbulence and 15 kt wind | 0.75 of full scale | FAA-S-ACS-8C, precision approach | 3 patterns, at most 0.61 |
| Tests, type check, production build | no failure | | 339 tests pass, type check and build pass |

`npm run flight:report` flies the approaches again, from 3 NM before the final approach fix to 200 ft, and prints:

| ILS | Weather | Localizer, largest (RMS) | Glideslope, largest (RMS) | Beside centerline at 200 ft | Above path at 200 ft |
| --- | --- | --- | --- | --- | --- |
| KGFK/35L | calm | 0.03 (0.02) | 0.15 (0.02) | 6 ft | 1 ft |
| KGFK/35L | 15 kt from the left | 0.03 (0.02) | 0.15 (0.02) | 6 ft | 1 ft |
| KGFK/35L | 15 kt from the left ahead, moderate turbulence | 0.24 (0.13) | 0.56 (0.14) | -77 ft | 4 ft |
| KFAR/18 | calm | 0.02 (0.01) | 0.15 (0.03) | 5 ft | 3 ft |
| KFAR/18 | 15 kt from the right | 0.08 (0.04) | 0.15 (0.03) | 2 ft | 2 ft |
| KFAR/36 | calm | 0.02 (0.01) | 0.15 (0.03) | 7 ft | 3 ft |
| KFAR/36 | 15 kt from the left | 0.03 (0.02) | 0.15 (0.02) | 8 ft | 3 ft |

## Status

**Tested automatically:** the table above, tuning by knob and by typing, rejection of invalid frequencies, swap, source selector, Morse code and its
sequence, marker light codes, joystick and rudder movement, the start on the localizer.

**Checked by driving the production build in Chromium, without a test in the repository:** wheel, drag and click on the concentric
knobs, typed frequencies, flight keys blocked while typing, flags, Reset keeping the radios, the tones sent to the sound output for
I-GFK, joystick and rudder with two fingers at once, a tap on the rudder, eleven window sizes from a 360x640 phone to 1920x1080, 60 frames per second in a
desktop window. The checks of Milestone 2 were repeated and pass.

**Not verified:** a real phone (only Chromium's emulation of one), Firefox and Safari, how the tones sound, and how the joystick feels.

## Findings

1. **A glideslope is not a straight line near the runway.** Its antenna stands beside the runway, so the beam is a cone, and on the
   centerline it flares up to 4 ft above the straight path at the threshold. The published crossing height belongs to the straight path
   (AIM 1-1-9 d). The straight path is fitted to it, and the flare is kept.
2. **On ILS 35L the heading is 357, not the charted 354.** The chart uses the variation of record (6 E), and the compass shows today's
   (2.8 E). The difference is constant, and the needles are not affected.
3. **Following every swing of the ball in turbulence costs a lot of height.** The first version of the test pilot did it, averaged 27 deg of
   sideslip, and could not hold its height at full power. The turbulence itself was measured, and takes no energy on average.
4. **NASR has a typing error** in a restriction of TVF ("13 MN" for 13 NM). The parser accepts it, and stops at anything else it cannot read.

## Engineering assumptions

- The cone of confusion of a VOR begins 60 deg above the horizon. No official value was found.
- Below 1,000 ft above a VOR, and for a DME below 12,900 ft, the range is the radio line of sight, 1.23 nmi times the root of the height in feet.
  The AIM shows the first only as a graph.
- The DME of an ILS serves the area of its localizer: 18 nmi, and up to 4,500 ft above it.
- A back course without a published status (both at KFAR) gives a flag. That of KGFK has its published limits: 25 deg and 15 nmi.
- Morse identifiers are sent at about 10 words a minute, and the needles lag by 0.4 s. No official values were found.
- Terrain does not block signals yet: the earth is a smooth sphere for the line of sight.

## Known limitations

- No false glideslopes above the real one: the needle shows a flag there. No bends or interference in any beam.
- The marker lights have no tone, and there is no back course marker. SPEC.md asks only for the lights.
- Nothing shows a map or a chart yet, so the pilot needs the approach plate at hand (plates come with Milestone 8).
- **Added without being in SPEC.md for this milestone:** the start on the localizer, 3 NM before the final approach fix. Without it, every approach
  would begin with a long flight without a map. The other start positions stay in Milestone 8.
- **Added for phones besides joystick and rudder:** throttle, trim and brakes, because a phone has no keys for them.

## Decisions for the owner

1. Scenery is Milestone 5. It can come before the autopilot if a view outside matters more.
2. Still open from Milestone 2: keep the added compass readout?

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
- No engine sound, no gamepad, no fuel selector, no engine start: the engine runs from the start. The clock is a flight timer only.
- There is no view outside. Runway starts are flown on instruments.

## Decisions of the owner

1. Settled 2026-12-29: the calibrated engine is accepted.
2. Open: keep the added compass readout?
3. Settled 2026-12-29: the simulator will not be sold. The model file says that it "is not to be sold" and is "for educational and entertainment purposes only". This matters if the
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

**Transcribed by hand, and confirmed by the owner on 2026-12-29:** the 7 procedures on 5 charts that are in no FAA data set:

| Airport | Chart | Amendment | Procedures |
| --- | --- | --- | --- |
| KGFK | ILS OR LOC RWY 35L | 12E, 12 Jun 2025 | I35L, L35L |
| KGFK | LOC BC RWY 17R | 13B, 26 Dec 2024 | B17R |
| KGFK | VOR RWY 17R | 6C, 26 Dec 2024 | S17R |
| KGFK | VOR RWY 35L | 7C, 26 Dec 2024 | S35L |
| KFAR | ILS OR LOC RWY 18 | Orig-F, 3 Sep 2026 | I18, L18 |

They were transcribed by an AI that read the rendered charts twice. Automatic checks: every number and name occurs in the text of
the PDF; fixes, distances, arcs and holds agree with the FAA's positions and with two NASR tables that the build does not use.
These checks cannot prove that a number was given its right meaning, so the owner was asked to compare them with the charts, and answered
"Plates look fine". The confirmation is recorded in `data/overrides/` and lapses with the cycle or the amendment.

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

1. Settled 2026-12-29: the 5 transcribed charts are confirmed.
2. Settled: `@0x62/jsbsim-wasm` is a beta (1.2.4-beta.4). It is pinned, and checked against the native build of JSBSim.
