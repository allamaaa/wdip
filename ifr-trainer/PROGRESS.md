# Progress

| Milestone | State |
| --- | --- |
| 1. Data pipeline for KGFK and KFAR | Complete and approved. The owner confirmed the 5 transcribed charts on 2026-12-29. |
| 2. Flight model, 2D six-pack, keyboard | Complete and approved |
| 3. Radios, course indicators, glideslope, DME, markers. Added by the owner: touch controls | Complete and approved |
| 4. Autopilot and flight director | Complete and approved |
| 5. Terrain, imagery and runways | Complete and approved |
| 5b. Instructor map, added by the owner | Complete and approved. The fields for latitude and longitude were removed on the owner's request |
| 6. 3D cockpit | Complete. The owner asked for 6b before going on |
| 6b. Cockpit after the owner's C172 model, added by the owner | Complete and approved |
| 6c. HSI, bearing indicator and a choice of instruments, added by the owner | Complete, waits for approval |
| 7-8 | Not started |

# Milestone 6c: HSI, bearing indicator and a choice of instruments

The owner asked on 2026-12-30 for a horizontal situation indicator (HSI), and for a panel whose instruments can be chosen, later also moved. Approved: the HSI takes the place of the
heading indicator, the NAV 1 gauge stays as a backup for the glideslope, and a bearing indicator goes beside the tachometer.

## Plan

| Part | Task |
| --- | --- |
| `src/instruments/panel.ts` | The panel as data: 10 large and 5 small slots, one instrument in each, two presets (HSI, Standard), and the rules for a panel that can be flown |
| `src/instruments/slavedCompass.ts`, `bearingIndicator.ts` | A directional gyro that a flux valve corrects, for the cards of HSI and bearing indicator; pointers to the VORs of NAV 1 and NAV 2 |
| `src/nav/radios.ts` | A second course for the receiver NAV 1: HSI and NAV 1 gauge each have their own course knob |
| `src/sim/session.ts` | The autopilot takes heading and course from the instruments that are fitted |
| `src/cockpit/`, `src/view/cockpit/`, `src/app/` | Instruments and their knobs go where their slot is, in 3D and in 2D. The choice is on the start screen and is remembered |

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| Heading on the HSI card against the magnetic heading, in an hour of flight and in turns | 0.1 degrees | No failure exists before Milestone 7, so the slaving removes all drift | Met, tested. The free gyro drifts by more than 10 degrees in the same hour |
| Slaving rate after a misalignment | 3 degrees per minute, within 1 % | Bendix/King KCS 55A | Met, tested from both sides, so that the drift of the gyro cancels out |
| Deflection of the HSI against the NAV 1 gauge with the same course | equal | Same receiver | Met, tested at 52 radials and 3 courses |
| Bearing pointer against the bearing computed from positions and the published declination of the VOR | 0.1 degrees | The VOR signal has no error in this simulator | Met, tested at 16 radials of GFK |
| Bearing pointer on a localizer, or without a signal | 90 degrees to the right of the top, within 0.1 | Bendix/King KNI 582 | Met, tested |
| HSI on a back course, with the front course set | the bar is on the side of the course | FAA-H-8083-15B, chapter 9 | Met, tested on the drawn picture |
| Coupled ILS and back course on the HSI | the limits of Milestone 4 | FAA AC 120-29A | Met, see below |
| Every panel that can be chosen: parts do not touch, every control works in 3D and 2D | exact | Clicks and readings must be unambiguous | Places met and tested for all 11 panels. Knobs operated in a browser with both layouts |
| Numerals of the new dials in the panel view and in the pilot view; draw calls of the cockpit; gauges redrawn while nothing moves | 14; 11 px; 80; none | As in Milestone 6b | 18.2; 11.6 px; 53; none |
| Test flights of earlier milestones, with the Standard panel | unchanged | Only the instruments are new | All 35 rows are the same as before |

## Test flights with the HSI

`npm run flight:report`, deflections in fractions of full scale, largest (RMS). The circular allows 0.33 on the localizer and 0.50 on the glideslope.

| Flight | Weather | Result |
| --- | --- | --- |
| ILS KGFK/35L | calm | Localizer 0.00 (0.00), glideslope 0.01 (0.01), -1 ft beside the centerline at 200 ft |
| ILS KGFK/35L | 15 kt from the left ahead, moderate turbulence | Localizer 0.24 (0.10), glideslope 0.36 (0.14), 2 ft beside the centerline at 200 ft |
| ILS KFAR/18 | 15 kt from the right | Localizer 0.00 (0.00), glideslope 0.01 (0.01), -1 ft beside the centerline at 200 ft |
| ILS KFAR/36 | 15 kt from the left | Localizer 0.00 (0.00), glideslope 0.01 (0.01), 1 ft beside the centerline at 200 ft |
| Back course KGFK 17R | calm | Localizer 0.05 (0.02) to the stepdown fix, 0.01 (0.00) from there |
| Back course KGFK 17R | 15 kt from the right ahead, moderate turbulence | Localizer 0.18 (0.08) to the stepdown fix, 0.32 (0.17) from there |
| VOR GFK 360 | 15 kt across | 0.01 NM past the course, then within 0.00 NM, largest bank near the station 0 deg |
| VOR FAR 330 | 15 kt across, light turbulence | 0.02 NM past the course, then within 0.05 NM, largest bank near the station 9 deg |

## Verified

- **Automated:** 665 tests, type check and production build. New: `tests/unit/panelChoice.test.ts`, `slavedCompass.test.ts`, `hsiDial.test.ts` (the drawn picture of the HSI, on the approach, outbound, crossing
  the course and on the back course) and `tests/sim/coupledHsi.test.ts`. The tests of the panel layout now run for all 11 panels.
- **In Chromium, with the production build:** 125 checks of the 3D cockpit, mostly with the HSI layout, the knobs with both; 21 of the choice of instruments (start screen, memory, reset, new flight, 2D and 3D); and
  the older checks of map, autopilot, window sizes, a browser without WebGL and a lost graphics context. A coupled ILS 35L was flown there in real time with the HSI to 200 ft, with 0.3 dots
  of glideslope deflection at the end and a centered localizer.
- **By eye:** both layouts, empty slots and swapped instruments in 3D and in 2D, on computers, an emulated phone upright and sideways, and in low windows.
- **Time for one picture** without a graphics card: 235 and 240 ms with this version against 237 and 234 ms with Milestone 6b on a computer, and 154 ms for both on a phone. This only compares the two.
- **Not verified:** a real graphics card, a real phone, Firefox, Safari.

## Findings

- **The knob of the NAV 1 gauge covered a screw** when the gauge is beside the tachometer. Found by the test of all panels. The screw was moved.
- **The bearing pointer stayed at its resting place far from a VOR.** Found by the owner, 10 nmi south of GFK with TVF tuned. The receiver ended at 40 nmi, which is only the distance that the
  FAA guarantees below 5,000 ft above the station. A VOR is now received wherever its signal is at least as strong as on the guaranteed edge 1,000 ft above the station: $d = d_{1000}\sqrt{h/1000}$, with $h$ in
  feet. For TVF, GFK, FAR and JMS that is the line of sight, and for the terminal VORs DTL and FFM about two thirds of it. Sectors that the FAA publishes as unusable stay unusable. The NAV gauges,
  the HSI, the Morse identifier and the autopilot follow the same receiver. The test flights did not change.
- **Two checks of mine could not fail,** in the script for the start screen. They were replaced by real ones, which pass.

## Assumptions and limits

- **The HSI layout is the default** (chosen by the developer). The Standard layout is one choice away.
- **Sources of the instrument details:** the behavior is from the FAA Instrument Flying Handbook (FAA-H-8083-15B, figures 5-26, 5-38 and 9-13). The slaving rate, the scales, the flags and the resting place of the pointers are
  from Bendix/King manuals (KCS 55A, KNI 582), which could only be read as extracts in a web search, because their hosts are not reachable from the development machine.
- **The compass system starts aligned,** and errors of the flux valve in turns are not simulated. Its heading flag exists, but nothing sets it before the failures of Milestone 7.
- **The heading bug is one setting** for both kinds of heading instrument, as before.
- **Only three slots can be changed.** Any instrument in any slot, and later free positions, are planned for after Milestone 7.
- **Without the NAV 1 gauge** the HSI is the only glideslope. That can be chosen; removing both cannot.
- **The range of a VOR beyond the guarantee is derived, not published.** The FAA only says that "unreliable signals may be received" there, and that the range grows with height
  ([AIM 1-1-3 and 1-1-8](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap1_section_1.html)); its data gives no transmitter power for these stations. Hills, interference from other stations and a signal that fades slowly are not simulated.
- **A DME still ends at its published distance,** 40 nmi for TVF, so the needle can work where the DME is blank.
- **The bearing indicator has no flag for a lost signal,** like the KNI 582: the pointer rests at the right, and the NAV flag of the gauge shows the loss. Decided with the owner.
- **The needle lag of the pointers (0.4 s)** is my assumption, as for the other needles.

# Milestone 6b: cockpit after the owner's C172 model

The owner asked on 2026-12-30 to perfect the 3D cockpit before weather and failures: follow the X-Plane model of the C172 that they supplied, remove the digital compass and the HDG
select knob below the autopilot, and leave out the logic of the electrical and fuel systems for now. The original files stay out of the public repository (`LICENSES.md`).

## Plan

| Part | Task |
| --- | --- |
| Measure the model | Places and sizes of instruments, controls, windows, posts, seats and pedals, and the colors, rounded. The eye is where the model has it: 56 cm from the panel |
| `src/cockpit/layout.ts` | The new panel: small engine gauges left, six-pack, NAV indicators, radio stack in the middle, switches and levers below, trim wheel on the pedestal |
| `tools/cockpit/` | Shapes of the cabin as code, and the daylight that reaches each corner, computed once at build time and stored in `public/cockpit/v1/` |
| `src/view/cockpit/` | Draws the cabin, two yokes, the propeller, sunlight with shadows on computers, and patterns of leather, cloth, carpet and enamel |
| `src/app/` | Names of the parts at the pointer, flying by dragging the yoke, push-pull knobs, larger steps for fast turns of heading and course knobs |

## Acceptance criteria and tolerances

Sizes are in CSS pixels, at 1920 x 1080 with the browser's own bars (page 1920 x 940).

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| No compass on the 3D panel, no second heading selector in either panel | exact | Owner | Met, tested |
| No original file, name, logo or part number of the example in the repository or the build | exact | Permission does not expressly cover handing the files on; no trade dress (specification) | Met |
| Every switch, knob, button and lever on panel, pedestal and yoke works, or says "not simulated" when it is pointed at | exact | No placeholder that seems to work | Met, tested. Door handles and air vents are only trim, and say nothing |
| Panel view: diameter of a gauge; numerals; radio digits; smallest label of a control | 200; 14; 26; 10 px | As in Milestone 6 | 214; 18.2 (small gauges 14.0); 30.6; 11.6 px |
| Pilot view: numerals on the dials; radio digits | 11; 18 px | As in Milestone 6 | 11.6; 19.5 px |
| No instrument, control, screw, label or part of the cabin covers another control or gauge in the views made for it. The yoke may, and can be put away | exact | Clicks and readings must be unambiguous | Met, tested |
| Same code, same bytes of the cabin file; a test fails if the file is out of date | exact | Reproducible build | Met: built twice, identical |
| Size of the cabin | 2.5 MB; 130,000 triangles | Loads in a moment; within reach of phones | 2.07 MB (2.76 MB as text); 120,158 |
| Draw calls that the cockpit adds; gauges redrawn while nothing moves | 80; none | As in Milestone 6 | 52; none |
| Test flights of Milestones 2 to 5 | unchanged | Only the cockpit is new | All 35 rows are the same as before |

**One limit of Milestone 6 is given up:** the cockpit may no longer have only 60,000 triangles. A detailed cabin needs more, and the owner reported that Milestone 6 runs smoothly. The
pilot view now draws 123,462.

## Verified

- **Automated:** 594 tests, type check and production build. New: `tests/data/cabin.test.ts` (file up to date, size, damaged files refused, closed floor, open windows, hides no gauge or
  control), the depth of the two pictures, the engine gauges, the texts of the levers and the fast turns of knobs.
- **Test flights:** `npm run flight:report` gives the same results as before.
- **In Chromium, with the production build:** 126 checks of the new cockpit (knobs, buttons, levers, the yoke and its switches, names, looking around, zoom, switching, fingers on an emulated phone), and the older
  checks of the map, the autopilot, the window sizes, a browser without WebGL and a lost graphics context. A coupled ILS 35L was flown there in real time to 200 ft, with at most 0.1 dots of deflection.
- **By eye:** pictures from the pilot's seat, to both sides, down, and in every view, compared with the example.
- **Not verified:** the number of pictures per second on a real graphics card, a real phone, Firefox, Safari.

Time for one picture without a graphics card, on the same machine. This only compares the two versions and says nothing about a real computer:

| | Milestone 6 | First version of 6b | Now |
| --- | --- | --- | --- |
| Computer, 1280 x 760 | 154 ms | 328 ms | 226 ms |
| Phone, 390 x 844 | 123 ms | 208 ms | 146 ms |

## Findings

- **The first version took twice the time of Milestone 6 for a picture.** Half of it went into the fine patterns of leather and cloth, which looked four times into a picture for every
  point. Their slopes are now computed beforehand. The cockpit is also drawn first, so that no time goes into ground behind the panel, and the rear of the cabin only when it is in sight.
- **A click on the COM knob moved the yoke,** because the yoke's column runs behind the panel there. Only what is in front of the panel counts now.
- **The red button and the trim switch on the yoke did nothing** but put the yoke away, although they look like controls. They work now: the button disconnects the autopilot, and the
  switch trims while it is held. Microphone and fuel shutoff now say that they are not simulated.
- **The progress website did not hand out the first form of the cabin file,** a binary file of an unknown type. The page then had neither the 3D cockpit nor the view outside, and wrongly
  named WebGL as the reason. The cabin is now stored as text, and if it is missing, only the 3D cockpit is.
- **The new "Yoke" button pushed the header into two lines** at a width of 1024, and the yoke indicator covered the oil gauge. Both have a smaller form in narrow windows now.
- **The fuel flow** is compared more loosely in the test of moving the aircraft to its own place: like the power, it follows the moving throttle.
- **Three older browser checks were wrong, not the simulator:** one compared pictures before all photographs of the ground were loaded, two still used the heading selector.

## Assumptions and limits

- **The heading indicator cannot be realigned in the 3D cockpit,** because nothing there shows the true compass heading. The 2D panel still has the readout.
- **Not simulated:** switches, breakers, ignition, alternate static air, heating, cabin lights, microphone, fuel selector and fuel shutoff. Fuel is used from both tanks. Engine and fuel gauges show the values of JSBSim.
- **The yoke covers a part of the tachometer** in the pilot view, as in the airplane. A click on it or "Yoke" puts it away.
- **Throttle and mixture are at the lower edge of the pilot view.** "Levers", looking down, or the keys R and F reach them.
- **The sun always stands in the south-west,** 40 degrees high, until the weather and the time of day come with Milestone 7. Phones have no moving shadows, to save time.
- **The radios stay fictional,** as the specification asks, and are not those of the example.
- **Small dials on phones:** use "Gauges" to read them.

# Milestone 6: 3D cockpit

The owner approved on 2026-12-30: working instruments and controls first, a plain cabin built from code, the 2D panel kept for phones. Added the same day: a switch
between the 3D cockpit and the 2D panel on every device, phones included.

## Plan

| Part | Task |
| --- | --- |
| `src/cockpit/layout.ts` | The panel as data, in millimeters: where every instrument and control sits. No graphics, so that tests can check it |
| `src/cockpit/controls.ts` | What every knob, button, lever and entry does. The 2D panel and the 3D cockpit use the same functions, so they cannot differ |
| `src/cockpit/head.ts` | Where the pilot looks: pilot view, zoom to the panel or to a part of it, look-around |
| `src/gauges/` | The dials, moved out of `src/app/`, because both panels draw them. New: timer, fuel, compass |
| `src/view/cockpit/` | Draws panel, controls and cabin with Three.js, in a second pass over the outside view. The cabin is a file of its own, so that a model can replace it |
| `src/app/` | Mouse, wheel and fingers on the 3D panel, typing into its readouts, and the switch between the panels |

The layout: six-pack in front of the pilot, both NAV indicators right of it, timer, tachometer, fuel and compass below, the radio stack with the autopilot in the
middle, and the levers for throttle, mixture, trim and flaps right of it. The flap and trim positions are shown beside their levers.

## Acceptance criteria and tolerances

Sizes are in CSS pixels, at 1920 x 1080 with the browser's own bars (page 1920 x 940).

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| Panel view: diameter of a gauge; numerals on the dials; radio digits; smallest label of a control | 200; 14; 26; 10 px | "Readable at 1080p". The 2D panel has 230, 17, 22 and 13 px | 220; 16.5; 32; 11.3 px |
| Pilot view: numerals on the dials; radio digits | 11; 18 px | To be read in passing, with the runway in sight | 11.6; 20.8 px |
| Pilot view shows the whole panel, and the horizon in level flight | exact | A fixed view must do for flying | Met, in windows from 1338 x 704 px of picture. Smaller pictures show all round instruments and the horizon |
| No instrument or control overlaps another | exact | Clicks must be unambiguous | Met |
| A click in the middle of each control reaches this control, in every view that shows it, also with a turned head | exact | | Met, for 8 sizes of the picture from 340 x 420 to 2532 x 1296 |
| Every control works by mouse: click, drag and wheel. A finger works too | exact | Specification | Met |
| Each action does the same in both panels | same function | | Met: `src/cockpit/controls.ts` |
| The outside view keeps the direction of the aircraft: a point at the horizon straight ahead is at the same place for both passes | 0.5 px | A needle and the runway must agree | At most 0.0007 px |
| Flight keys do nothing while a frequency is typed. Invalid entries are refused | exact | Specification | Met |
| Without WebGL, or switched off, the 2D panel works as before | exact | | Met |
| Load: triangles and draw calls that the cockpit adds; gauges redrawn while nothing moves | 60,000 and 80; none | 60 images per second on a mid-range laptop, which cannot be measured here | 30,992 triangles, 42 draw calls; none |
| Test flights of Milestones 2 to 5 | unchanged | Only the panel is new | All 35 rows of the result tables are the same as before |

## Verified

- **Automated:** 576 tests, type check and production build. New: `tests/unit/cockpit.test.ts` (places, views, clicks, readability, agreement of both pictures) and
  `tests/sim/panel.test.ts` (every knob, button, lever and entry, in a running flight).
- **Test flights:** `npm run flight:report` gives the same results as before.
- **In Chromium, with the production build, 104 checks:** every kind of control by click, drag and wheel in both views; knobs, buttons, readouts and the zoom with fingers on an
  emulated phone; typing, Escape and invalid entries; looking around with mouse and arrow keys; the switch between the panels and its memory; map, pause and reset.
- **Also in Chromium:** 7 window sizes from 360 x 640 to 1920 x 1080 in both panels, a browser without WebGL, a lost graphics context, the checks of the instructor map without its
  fields for latitude and longitude, and the checks of the autopilot, one of them a coupled ILS 35L
  flown in real time to 200 ft with at most 0.3 dots of deflection.
- **Not verified:** the number of pictures per second on a real graphics card, a real phone, Firefox, Safari.

## Findings

- **After a lost graphics context the cockpit came back too dark.** Phones drop the context of a page in the background. The light in the cabin is a picture drawn by the graphics
  card, which nobody drew again. The cockpit is now built anew.
- **In low, narrow windows the 3D picture was only 152 px high,** because a rule for the 2D panel was stronger. Found by the check of the window sizes.
- **The clock was cut off on phones,** because the new button took its room. The header has smaller text there now.
- **Under the open map the 2D gauges stood still.** They cannot be seen there, but their descriptions for screen readers were old. They are updated again, as before.
- **A check of mine measured nothing.** The first check of the lost context looked beside the picture and passed. The corrected one failed, and showed the dark cockpit.

## Assumptions and limits

- **The layout and the cabin are fictional.** Sizes are typical for a light aircraft: instruments of 86 mm, the eye 58 cm from the panel. They are my choice, not from a source.
- **The propeller is not drawn,** and there are no shadows of the sun, no seats and no moving pedals.
- **The view looks 8 degrees to the right** in wide windows, so that the levers are in sight. The view outside is turned in the same way, so the runway is left of the middle on final.
- **Phones:** in the pilot view the numerals of the gauges are only 5 to 6 px high. The views "Gauges", "Radios" and "Levers" are for reading, and two fingers zoom further.
- **The compass is an instrument on the panel,** as in the 2D panel, not a separate one on the windshield. (Removed from the 3D cockpit in Milestone 6b.)
- **Joysticks and gamepads do not work yet.** The specification asks for them, but names no milestone for them.
- **Added without being asked:** key V and the arrow keys; a timer with start and reset also in the 2D panel, because the specification lists one; and yoke, rudder and brakes with the
  mouse, because the specification wants every control of the cockpit to work with the mouse.

# Milestone 5b: instructor map

The owner asked on 2026-12-30 for a part of Milestone 7 first: a map window in which the aircraft can be dragged, with settings for heading, ground speed and
altitude, the flown track as a trail, and all navaids and airports of the simulator. Failures and weather stay in Milestone 7.

## Plan

| Part | Task |
| --- | --- |
| `src/sim/flightModel.ts`, `session.ts` | Change one quantity of the running flight. Fuel, time, wind, radios and settings stay |
| `src/instructor/` | Without a page, so that tests can check it: map projection, what is on the map, flown track, messages between the windows |
| `src/app/instructorMap.ts` | Draws the map, and turns dragging and entries into requests |
| `instructor.html` | The same map in its own browser window. It talks to the simulator with messages only, so that a second device can use the same messages later |

What a change does, chosen because the specification does not say:

| Change | What stays | Why |
| --- | --- | --- |
| Position | Everything else: altitude, heading, attitude, speeds | A dragged aircraft goes on as it was |
| Heading | Airspeed, attitude, sideslip. The ground speed changes with the wind | The wings feel only the air |
| Altitude | Calibrated airspeed and attitude | Same lift, so no jolt |
| Ground speed | Heading and altitude. The aircraft is trimmed for steady level flight at this speed, which sets throttle and trim | At the old throttle and trim the speed would be lost again at once |

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| A change to the present value changes nothing: position, attitude, speeds, fuel, time | 1e-6 of each value | Rounding only | Met: forces of the engine and the load factor are compared at 0.02, because the throttle is moving |
| Position, heading and altitude after a change | 0.1 ft, 0.0000001 deg, 0.001 deg | Exact, apart from rounding | Met |
| Ground speed after a change, in calm air and in 30 kt of wind | 0.5 kt | Smaller than a pilot can read | At most 0.01 kt |
| Load factor in the 2 s after a change of position, heading or altitude in level flight | 0.9 to 1.1 g | No jolt | 0.999 to 1.008 g |
| 20 s after a change of ground speed, throttle and trim untouched, wings held level | 50 ft, 3 kt | Really trimmed. With the yoke released, the torque of the engine rolls the aircraft at low speed, as in reality | At most 5.3 ft and 0.8 kt, at 70, 90 and 110 kt, in calm air and in 30 kt of wind |
| From the ground into the air: altitude after 20 s | 100 ft | The engine first has to spin up from idle | 54 ft |
| Impossible requests: into the ground, outside the terrain, too slow, too fast, after a crash | refused with the reason, and nothing changes | No silent correction | Met |
| The vertical speed indicator does not take a change of altitude for a climb | 50 ft/min | The aircraft did not climb | 7 ft/min |
| Autopilot after a move away from a coupled ILS | captures the localizer and the glideslope again, limits of Milestone 4 | The usual reason to move an aircraft | Localizer within 0.005, glideslope within 0.011 of full scale. Limits 1/30 and 1/20 |
| Map projection: there and back; angles | 1 mm; 0.01 deg | Runways and courses must point the right way | 0.000002 mm; 0.0005 deg, compared with GeographicLib |
| Every station that the receivers can hear, and both airports with all runways, is on the map once, at its place | exact | The owner's request | Met: 10 VOR and DME stations, 3 localizers, 2 markers, 7 runways |
| The trail has no line where the aircraft was moved | exact | It did not fly there | Met, also in 3 random flights with 40 changes each |
| Both windows show the same aircraft | same message | | Met |

## Verified

- **Automated:** 550 tests, type check and production build. New: `tests/sim/reposition.test.ts` (changes in the flight model),
  `tests/unit/instructor.test.ts` (projection, contents, track, messages) and `tests/sim/instructor.test.ts` (random changes in turbulence, through the same
  messages as between the windows). That last test was also run once with 81 other seeds, 3,240 changes: each was carried out exactly or refused.
- **Test flights:** `npm run flight:report` gives the same tables as before, so the changes to the flight model did not affect normal flying.
- **In Chromium, with the production build:** dragging with mouse and finger, zooming with wheel, buttons and two fingers, fields, dial, sliders, refusals,
  track on, off and cleared, pause, two windows, a second map, a closed and a restarted simulator, and 7 window sizes from 360 x 640 to 1920 x 1080.
- **Not verified:** a real phone, Firefox, Safari, two monitors.

## Findings

- **Leaving a field moved the aircraft.** The entry fields of the radio panel entered their text when they lost the focus and the shown value was another one. That
  is right for a frequency, but altitude and position change all the time. Now only typed text is entered, on every panel.
- **The flight model cannot search for steady flight inside the running flight:** RPM and turbulence would be disturbed, also when the request is then refused. The
  search runs in a second, temporary flight model (about 26 ms), and only its result is used.
- **A dive in the first random test was no fault.** The random pilot held the stick back, stalled and hit the ground. The test now uses short inputs.

## Assumptions and limits

- **Limits of a change:** 100 ft above the ground, 10,000 ft, and inside the area with terrain data (dashed line). On the ground only the position and the heading can be
  changed; a new altitude lifts the aircraft into flight at 100 kt.
- **Ground speed:** refused if the aircraft cannot fly level at that speed with its present flaps, mixture and wind. High up with full rich mixture, the engine lacks the power for
  fast flight.
- **Autopilot:** it stays on. In HDG, NAV, APR and BC it turns back to its bug or course after a change of heading, and the map says so. A coupled glideslope goes back to armed.
- **Headings are magnetic,** with the present variation at the aircraft, so that they agree with its compass. North on the map is true north, and each compass rose
  is turned by the declination of its station.
- **The flight stands still while the simulator's window cannot be seen,** because browsers stop drawing it. The map says so.
- **Not on the map:** the 4 NDBs of the FAA data, because the simulator has no receiver for them, and the fixes of the approaches, because they were not asked for.
- **Added without being asked:** photographs below the map, pause in the map window, and the key M, which the specification gives to the map.

# Milestone 5: terrain, imagery and runways

## Plan

`src/scenery/` turns the data files into positions on the earth, as plain numbers that tests can check. `src/view/` draws them with Three.js and decides nothing.
The same surface carries the wheels and the picture.

| Part | Task |
| --- | --- |
| `tools/scenery/` | Downloads and locks the USGS files, fits the ground to the FAA elevations, cuts tiles, writes `public/scenery/v1/` and the scenery report |
| `src/scenery/ground.ts`, `tiles.ts` | Height at any place; tiles in 3 levels, the finest at the runways |
| `src/scenery/airport.ts`, `markings.ts`, `glyphs.ts`, `lights.ts` | Pavement, paint, runway lights, MALSR, REIL and PAPI of any airport file |
| `src/view/` | Terrain and photographs, runways on the ground, light points, haze and sky, camera at the pilot's eye |
| `src/sim/` | JSBSim gets the height of the ground under the aircraft at every step |

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| Ground at all 14 landing thresholds against the FAA elevation | 0.05 ft | The altimeter, the glideslope and the ground must agree | pass |
| How far the USGS ground had to be moved for that | 8 ft | More would mean a wrong place or unit | pass, 1.9 to 7.1 ft |
| Steepest 100 m of any runway | 1.5 % | AC 150/5300-13B | pass, at most 0.27 % |
| Runway length from the two thresholds against the published length | 2 ft | Rounding of the coordinates | pass, 7 runways |
| Ground around the airports | 40 km in every direction | The visibility that is drawn | pass |
| PAPI crosses the threshold at the published height | 0.05 ft | | pass |
| PAPI against the glideslope antenna (independent check) | within 30 ft at KGFK 35L, not at KFAR 18 and 36 | FAA Order JO 6850.2C, and the note on the current charts | pass, finding 2 |
| Every tile has its photograph: hash, size, no extra file | exact | | pass, 444 |
| The photograph shows the area of the tile | 0.0000001 deg | Finding 3 | pass, one tile of each level, asked from the service |
| Drawn runways lie on the photographed ones | looked at | | pass, all 14 runway ends: the edges agree within about 5 ft. Paint: finding 6 |
| Same input, same output | every byte | | pass, `npm run scenery:verify` |
| Approaches of Milestones 3 and 4 over real ground | the old tolerances | | pass, results unchanged |
| 60 frames per second on a mid-range laptop | SPEC.md | | **unverified**, see below |

## Status

| Item | Implemented | Tested |
| --- | --- | --- |
| Terrain from USGS 3DEP, touched by the wheels | yes | unit tests, take-offs and landings in the flight tests |
| Photographs from the USGS, 1.1 m per pixel at the runways, 9 m within 12 km, 35 m elsewhere | yes | data tests; looked at from the air and from the ground |
| Pavement, markings and numbers of all 7 runways | yes | unit tests against AC 150/5340-1M; compared with the photographs |
| Edge, threshold and end lights, MALSR, REIL, PAPI | yes | unit tests of positions, colors, flashes and the PAPI's red and white; looked at |
| View from the pilot's seat, "Window" button | yes | Chromium at 7 window sizes |
| Browser checks of Milestones 2 to 4 | | pass in Chromium: autopilot, radios, sound, touch, keys, take-off, crash and reset, panel, window sizes |
| Frame rate | | 60 per second with the window hidden. With it, 14 to 17 on a computer without graphics card, where the processor draws the picture. The page's own work is 2.8 ms per picture, of the 16.7 ms that 60 per second allow. |
| Coupled ILS 35L on the page in real time | yes | Chromium, 3 flights to 200 ft: localizer centered, glideslope within 0.1 dot twice and 0.4 dots (0.08 of full scale) once, finding 8 |
| Real graphics card, real phone, Firefox, Safari | | **unverified** |

501 automated tests pass (100 new), with type check, production build, the comparison with the charts (249 values) and `npm run scenery:verify` (446 files).

## Findings

1. **The USGS ground lies 2 to 7 ft below the FAA thresholds**, on average over 250 m beside the runway. That is within the accuracy of the
   1 arc-second model plus the crown of a runway. The ground is shifted smoothly so that it meets the FAA value at each threshold. The largest shift is 7.1 ft at KGFK 17R. The table is in
   `data/reports/scenery-report.md`.
2. **The PAPI positions confirm themselves.** They are not published, so they are calculated from the published angle and crossing height. At KGFK 35L that puts
   the PAPI 1,288 ft from the threshold, and the glideslope antenna stands at 1,290 ft. At KFAR 18 and 36 the two are about 290 ft apart, and exactly those two charts say
   "VGSI and ILS glidepath not coincident". On the photograph the lamps of 35L are where they were calculated.
3. **The image service silently enlarges the requested area** to make its pixels square, which would have shifted the ground under the runways by up to 185 m.
   The request now forbids it, and the returned area is checked.
4. **NASR and the airport diagram disagree about the surface of KGFK 17R/35L.** NASR says asphalt (`ASPH`). The diagram gives a rating for rigid pavement, which is
   concrete, and the photograph looks like concrete. Only the color depends on it. SPEC.md puts NASR before the charts, so the runway is drawn as asphalt until the owner decides.
5. **The photographs are from different years and seasons.** Their seams are visible. Runway 09L/27R is being extended to the west in the one of KGFK.
   The runway is drawn with the FAA length (6,701 ft).
6. **The paint differs from the photographs in two places at KGFK.** The numbers, stripes and aiming points of KFAR lie on the photographed ones. On KGFK 17R/35L the real
   paint starts about 10 ft farther from both thresholds than AC 150/5340-1M says, so it was painted like that. NASR lists non-precision markings (with threshold stripes) for 17L/35R, and
   the photograph, which is older, shows only numbers. The simulator follows the circular and the current NASR data.
7. **Photographs need much graphics memory**, an estimated 400 to 500 MB beside an airport. Touch devices therefore get the sharpest ones at half the size, a quarter of the memory.
   If a browser takes the graphics memory away, the view loads the photographs again (tested by taking it away).
8. **Abrupt throttle changes near the ground move the glideslope needle by up to half a dot.** In one of three flights in the browser the needle was 0.4 dots off at 200 ft. Flights without a
   browser show 0.2 to 0.5 dots after similar throttle changes and 0.05 with a steady one. That is far inside the tolerance (2.5 dots).
9. **Six flight tests needed almost the 5 seconds of computing time that Vitest allows by default**, and sometimes more. The limit is now 60 seconds. No tolerance changed.
10. **Some web hosts refuse files of an unknown type.** The first height file was binary, and the preview of the progress website refused it, so the simulator did not start there.
    The heights are now JSON, with the same 443,713 numbers.

## Engineering assumptions

- **Visibility is 40 km and it is always day.** Weather and night come with Milestone 7.
- **Brightness of lights by day** is set so that a PAPI is just visible from 5 miles, as the AIM says (2-1-2). At other distances and for the other lamps it follows from their intensity.
- **The steady lamps of the MALSR** get the intensity of high intensity edge lights. The FAA order gives none.
- **Edge lights stand 10 ft outside the pavement** (allowed: 2 to 10 ft).
- **A slope of the ground lifts the wheels, but does not tilt the aircraft.** JSBSim gets a level surface at the right height. The steepest runway has 0.27 %.
- **The pilot's eye** is where the aircraft file has it, on the centerline.

## Known limitations

- No taxiways, buildings, trees or water surfaces, as SPEC.md asks. Taxiways and blast pads show only as part of the photographs, and a threshold bar in front of a blast pad is
  not drawn, because the FAA data does not mention blast pads.
- The ground ends at 46.48 and 48.40 N, 97.98 and 96.06 W, at least 40 km from every runway. Beyond that, the aircraft still flies, over haze without ground, at the
  height of the nearest edge.
- Photographs load while flying, from the simulator's own server. Nothing is fetched from the USGS or the FAA. On a slow connection the ground is blurred at first.
- Without WebGL 2 the instruments work and the window says why it is empty.
- The view looks straight ahead only. Looking around comes with the cockpit (Milestone 6).

## Decisions for the owner

1. Approval of Milestone 5.
2. The surface of KGFK 17R/35L: asphalt as in NASR, or concrete as in the airport diagram (finding 4).
3. Whether the compass readout stays (open since Milestone 2).
4. How the joystick and rudder buttons feel on a real phone (open since Milestone 3).

# Milestone 4: autopilot and flight director

## Plan

`src/autopilot/autopilot.ts` is the computer. Its input type `AutopilotInputs` holds the six-pack readings, the reading of the selected receiver and
the course on its indicator, and nothing else, so it cannot know the true position. It moves only the yoke and the pitch trim, through the same
`PilotControls` as the keys. Mode logic, guidance (bank and pitch commands, which are the flight director bars) and servos are separate stages.

| Part | Task |
| --- | --- |
| `src/autopilot/autopilot.ts`, `selectors.ts` | The computer, and what typed headings and altitudes mean |
| `src/sim/session.ts`, `pilotControls.ts` | Connects it: servos, overpowering, control wheel steering, trim switch |
| `src/app/autopilotPanel.ts`, `entryField.ts`, `audio.ts`, `gauges/dials.ts` | Panel, typed entries, disconnect alert, flight director bars and heading bug |
| `tools/flight/coupledFlight.ts` | Flights in which the test presses the panel's buttons and works the throttle |

## Acceptance criteria and tolerances

| Criterion | Tolerance | Why this much | Result |
| --- | --- | --- | --- |
| Coupled ILS: localizer from 1,000 to 200 ft | 1/3 of full scale | FAA AC 120-29A, appendix 2, 6.2.1 (50 of 150 microamperes) | pass, 9 approaches in calm air and crosswind, 6 in moderate turbulence |
| Coupled ILS: glideslope from 700 to 200 ft | 1/2 of full scale | Same place (75 of 150 microamperes) | pass, same 15 approaches |
| The same without turbulence | 1/30 and 1/20 | The autopilot has no excuse there | pass |
| No oscillation: needle swings beyond 0.1 after the capture, and deflection from 200 to 100 ft | 1 swing; 0.05 localizer, 0.1 glideslope | SPEC.md. Below 200 ft the beam gets narrow. | pass |
| Heading capture | 2.6-3.4 deg/s; less than 1 deg past the bug, 10 deg in moderate turbulence | Standard rate; FAA-S-ACS-8C, IR.III.B | pass, 4 flights at 80-120 kt |
| Altitude capture at 500-1,000 ft/min | less than 20 ft past, then within 5 ft | | pass, 4 flights |
| Altitude hold in turns, with flaps and speed changes | 30 ft; 50 ft in moderate turbulence | ACS: 100 ft for a pilot | pass |
| VOR: past the course after the capture, off course afterwards, bank within 2 NM of the station | 0.25 NM (0.5 with 35 kt of wind), 0.05 NM, 3 deg (with turbulence 0.1 NM, 15 deg) | SPEC.md: no oscillation near the station | pass, 4 courses |
| Back course KGFK 17R as charted | 1/3 of full scale; 3/4 in moderate turbulence to the stepdown fix. Within 10 ft of 1,300 ft, 50 ft in turbulence. | The beam is only 130 ft wide to each side at the end | pass |
| Mode logic, glideslope only from below, flags, station change, control wheel steering, overpowering, disconnections | exact | | pass |
| Random use of all radio and autopilot controls | nothing breaks, every mode except GS reached | | pass, 20 minutes in 4 patterns, and 20,000 radio settings |

AC 120-29A is a circular for the approval of Category I and II operations. It is used here as a yardstick, not as a claim of approval.

## Status

| Item | Implemented | Tested |
| --- | --- | --- |
| ROL, HDG, NAV, APR, BC; PIT, ALT, VS, altitude preselect and capture, GS | yes | unit tests and flights |
| Flight director bars | yes | flown by hand along the bars in a test; looked at in the browser |
| Panel, selectors, bug, knobs, typed entries, Z and X keys, touch buttons | yes | in Chromium, at 11 window sizes |
| Disconnect alert | yes | that it sounds once for each disconnection. Nobody has listened to it. |
| Complete coupled ILS 35L on the page in real time | yes | Chromium, 306 s: needle centered, glideslope within 0.1 dot, down to 200 ft |
| Radio controls of Milestone 3 | | tested again with random use: no fault found |
| Real phone, Firefox, Safari | | **unverified** |

401 automated tests pass (62 new), with type check, production build and the comparison with the charts (249 values).

### Results of `npm run flight:report`

Coupled ILS approaches: 30 degree intercept, 90 kt. Fractions of full scale, largest (RMS). Localizer from 1,000 ft, glideslope from 700 ft, both to 200 ft.

| ILS | Weather | Localizer | Glideslope | Altitude hold | Beside centerline at 200 ft | Above path at 200 ft |
| --- | --- | --- | --- | --- | --- | --- |
| KGFK/35L | calm | 0.01 (0.00) | 0.01 (0.01) | 1 ft | 1 ft | 1 ft |
| KGFK/35L | 15 kt from the left | 0.01 (0.01) | 0.01 (0.01) | 1 ft | 2 ft | 1 ft |
| KGFK/35L | 15 kt from the right | 0.00 (0.00) | 0.01 (0.01) | 1 ft | 0 ft | 1 ft |
| KFAR/18 | calm | 0.00 (0.00) | 0.01 (0.01) | 1 ft | 2 ft | 1 ft |
| KFAR/18 | 15 kt from the left | 0.01 (0.00) | 0.01 (0.01) | 1 ft | 3 ft | 1 ft |
| KFAR/18 | 15 kt from the right | 0.00 (0.00) | 0.01 (0.01) | 1 ft | 1 ft | 1 ft |
| KFAR/36 | calm | 0.00 (0.00) | 0.01 (0.01) | 1 ft | 2 ft | 1 ft |
| KFAR/36 | 15 kt from the left | 0.01 (0.00) | 0.01 (0.01) | 1 ft | 3 ft | 1 ft |
| KFAR/36 | 15 kt from the right | 0.00 (0.00) | 0.01 (0.01) | 1 ft | 2 ft | 1 ft |
| KGFK/35L | 15 kt from the left ahead, moderate turbulence | 0.23 (0.10) | 0.36 (0.14) | 26 ft | 3 ft | 2 ft |
| KFAR/18 | 15 kt from the right ahead, moderate turbulence | 0.18 (0.11) | 0.23 (0.10) | 32 ft | -20 ft | 12 ft |
| KFAR/36 | 15 kt from the right ahead, moderate turbulence | 0.15 (0.07) | 0.36 (0.17) | 42 ft | 34 ft | 14 ft |

Back course to KGFK 17R:

| Weather | To the stepdown fix | To the missed approach point | Altitude there (1,300 ft) |
| --- | --- | --- | --- |
| calm | 0.05 (0.02) | 0.02 (0.01) | 1300 ft |
| 15 kt from the right | 0.23 (0.08) | 0.04 (0.03) | 1300 ft |
| 15 kt from the right ahead, moderate turbulence | 0.18 (0.08) | 0.33 (0.16) | 1303 ft |

VOR courses, from 10 NM before the station to 8 NM behind it:

| VOR and course | Weather | Past the course after the capture | Off course from 3 minutes after it | Largest bank within 2 NM of the station |
| --- | --- | --- | --- | --- |
| GFK 360 | 15 kt across | 0.01 NM | 0.00 NM | 1 deg |
| GFK 250 | 15 kt across | 0.11 NM | 0.00 NM | 1 deg |
| FAR 330 | 15 kt across, light turbulence | 0.02 NM | 0.05 NM | 9 deg |
| GFK 170 | 15 kt across, moderate turbulence | 0.27 NM | 0.05 NM | 9 deg |

## Findings

1. **In calm air the autopilot flies 357 on a course of 354.** The localizer of KGFK 35L points to 0.0 true. The published 354 uses the variation of
   record (6 E), and the variation today is 2.8 E. The computer treats the difference like wind and learns it.
2. **A soft altitude loop fails in turbulence, a stiff one oscillates at 125 kt.** The first gains gave 118 ft of altitude error in moderate turbulence, the
   second a 4 second oscillation at high speed. The final gains stay stable with 1.7 times as much gain, from 75 to 126 kt.
3. **Course tracking could not learn a strong crosswind.** The wind was learned only while the correction was small, and at 25 kt across it never got
   small: the aircraft flew beside the runway. Now it learns whenever the aircraft holds the commanded heading. Tested up to 35 kt.
4. **Close to a VOR, a small offset looks like a large error.** The computer now limits its corrections within 2.5 NM, and holds the heading while the needle
   swings or TO/FROM is blank.
5. **VS took over a gust.** Pressing VS stored the vertical speed of that instant. It now takes what the vertical speed indicator shows.
6. **Selecting the altitude that is already held** armed a capture that then prevented leaving it. It no longer arms.
7. **In small windows (820 x 560) the gauges shrank to a few pixels.** They now have a smallest size, and the panel scrolls.

## Engineering assumptions

- **All gains and limits are choices**, as SPEC.md asks for a generic autopilot. Bank up to 25 degrees, pitch +15 to -10, vertical speed up to 1,500 ft/min, automatic
  disconnection beyond 60 degrees of bank or 30 of pitch.
- **Localizer without DME (KFAR 18):** the distance is guessed from the time since the capture, then from the height lost on the glideslope.
- **The alert** lasts 2 seconds and alternates between 950 and 700 Hz. AC 23-17C asks for an aural warning and gives no tone.
- **Additions that SPEC.md does not name:** key X for control wheel steering, the UP and DN buttons (vertical speed and pitch need some selector), and NAV 1
  starts with the published localizer course set.
- **Moving the pitch trim by hand disconnects the autopilot**, as the trim switch does in real aircraft. Pulling the yoke does not: the servo slips, and the
  automatic trim works against the pilot.
- **For a back course approach the indicator keeps the front course** (354 for KGFK 17R).

## Known limitations

- **No airspeed protection and no autothrottle.** The pilot sets the power. With too little of it, altitude hold flies the aircraft into a stall, as a real one would.
- **Beyond the criteria:** at 75 kt in moderate turbulence the localizer reached 0.36, and in severe turbulence the localizer 0.36 and the glideslope 0.53. All of
  these approaches still ended within 100 ft of the centerline at 200 ft.
- **No rudder axis.** In moderate turbulence at 80 kt the heading swings up to 16 degrees.
- With 25-35 kt across, the needle goes up to 0.6 of full scale past the center after the intercept, once.
- Turning the altimeter setting knob moves the aircraft in altitude hold, because the altimeter is its only altitude source.
- Failures come with Milestone 7. The computer already follows wrong readings (tested with a tumbling gyro, a drifting heading and lost signals).
- There is no go-around mode. SPEC.md does not ask for one.

## Decisions for the owner

1. Approval of Milestone 4.
2. Whether the compass readout stays (open since Milestone 2).
3. How the joystick and rudder buttons feel on a real phone (open since Milestone 3).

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
  Since Milestone 6c a VOR is received beyond its service volume from every height, see there.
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

1. Settled: the autopilot comes before the scenery, as in SPEC.md.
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
