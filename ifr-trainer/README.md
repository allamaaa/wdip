# IFR Trainer

A browser-based instrument flight simulator for KGFK (Grand Forks) and KFAR (Fargo).
**For simulator practice only. Never use it for real-world navigation.**

State: Milestone 6c. The aircraft can be flown from a 3D cockpit or a 2D panel, by hand or with the autopilot, with working radios and ILS approaches, over
real terrain with aerial photographs and lit runways, and an instructor can move it on a map. See `PROGRESS.md` for what is implemented, tested and unverified, `SPEC.md` for the complete specification, and `AGENTS.md` for the engineering rules.

## Install

Node.js 22.21 or newer (developed with 22.24.0) and npm. Nothing else is needed.

```sh
cd ifr-trainer
npm ci
```

## Fly

```sh
npm run dev          # then open the address it prints, usually http://localhost:5173
```

Or the production build: `npm run build`, then `npm run preview`. It needs a web server: opening `dist/index.html` as a file does not work.

| Keys | Action |
| --- | --- |
| W / S | Nose down / up |
| A / D | Roll left / right |
| Q / E | Rudder and nosewheel left / right |
| R / F | Throttle up / down |
| [ / ] | Flaps up / down one step |
| T / G | Trim nose down / up |
| Space | Brakes |
| Z | Autopilot disconnect |
| X | Control wheel steering: hold it, fly by hand, release it |
| P | Pause |
| M | Instructor map |
| V | Next view in the 3D cockpit |
| Arrow keys | Look around in the 3D cockpit |

Every key can be changed under "Keys". Levers move with the mouse. Knobs turn with the mouse wheel, by dragging, or by clicking their
left or right side.

**3D cockpit.** The "3D cockpit" button switches between the cockpit and the 2D panel at any time, also on phones, and the choice is remembered. At first computers show the
cockpit and phones the panel. Point at a part to see its name. Turn the wheel over a knob or a lever, drag it, or click the left or right side of a knob; a fast turn of a heading
or course knob takes larger steps. Press buttons, and click a standby frequency or the altitude to type a new one. Throttle and mixture are push-pull knobs: push in for more.
"Pilot", "Panel" and "Levers" choose the view, and a small picture has "Gauges" and "Radios" instead of "Panel". Drag anywhere else to look around, and turn the wheel there, or use
two fingers, to zoom. A click on the view button looks straight ahead again. Drag the yoke to fly with the mouse. Its red button disconnects the autopilot, and the switch above trims while it is held. A click elsewhere on the yoke, or the "Yoke" button, puts it away, because it
covers a part of the panel. The small square at the lower left shows yoke and rudder. Switches, breakers, heating and the fuel selector are for looks and say "not simulated".

**Instrument panel.** The start screen has two layouts, with an HSI or with the drifting heading indicator, and three slots whose instrument can be chosen: below the attitude indicator, right of
the altimeter, and right of the tachometer. The choice is remembered and holds from the next new flight on, in 3D and in 2D. "Reset flight" keeps the instruments of the flight.

**HSI.** Set the course with its left knob and the heading bug with the right one. The yellow bar in the arrow moves to the side where the course is, and the white triangle points toward the VOR or away from
it. The pointer at the left is the glideslope, with two dots as full scale. It shows NAV 1 and does not drift. For a back course leave the front course set: then the bar does not read in reverse.
Its course and that of the NAV 1 gauge are set separately.

**Bearing indicator.** The tip of the green pointer shows the magnetic bearing to the VOR of NAV 1, and that of the hollow yellow one to the VOR of NAV 2. The tail shows the radial. A pointer rests at the
right when its receiver has a localizer or no signal.

**Radios.** The upper frequency is active, the lower one is standby, and the arrows swap them. The outer ring of the knob changes the MHz of the
standby frequency and the center the kHz. Or select the standby frequency, type a new one and press Enter. "Ident" plays the Morse
identifier. NAV 1 / NAV 2 below "DME" selects the receiver for the distance. The knob on a course indicator sets its course.

**Autopilot.** AP switches it on and FD shows only the flight director bars. HDG follows the magenta bug, which the right knob of the heading indicator or HSI sets. NAV and APR follow the course on the indicator of the
selected receiver (with an HSI, NAV 1 means the HSI), BC the back course (leave the front course set). ALT holds the altitude and VS a vertical speed, which UP and DN change. To climb: select the
altitude, press VS, press UP. The display shows active modes above and armed modes below. It has no control of the power: keep the airspeed yourself.

**Heading indicator.** It drifts, as in the airplane. To realign it, turn its left knob until it agrees with the card of the bearing indicator, which does not drift. The 2D panel also has a compass readout.

**View outside.** Beside the 2D panel it looks straight ahead, and "Window" hides or shows it. The view and the 3D cockpit need WebGL 2, which every current browser has.

**Instructor map.** "Map" or M opens it over the panel while the flight goes on, and "Open in its own window" beside it. Drag the orange aircraft to move it. Heading, altitude and ground
speed can be typed, or set with the dial and the sliders. A new ground speed also sets throttle and trim for level flight. What the aircraft cannot do is refused with the reason.
The magenta line is the flown track. Wheel, two fingers or the buttons zoom. The window of the simulator must stay in sight: browsers stop pages that cannot be seen. The map can also be opened as
`instructor.html`, in the same browser.

**Phones and tablets.** The joystick moves the yoke: pull it down to raise the nose. Tap a rudder button for a small push, or hold it for more.
Throttle, trim and brakes are beside it. Scroll the panel for the radios, flaps and mixture.

**To fly ILS 35L at KGFK:** choose "Localizer, 3 NM before the FAF" and runway 35L. NAV 1 is already on 109.10. Hold 2,600 ft until the
glideslope needle comes down to the center, then descend at about 450 ft/min at 90 kt. In calm air the heading is 357.
With the autopilot: press AP, ALT and APR, and set the throttle to about 55% when it starts down. Disconnect with Z at 200 ft above the ground.

## Check

```sh
npm run check          # type check, tests, production build
npm run flight:report  # flies the performance tests and ILS approaches, and prints the tables of PROGRESS.md
```

This works offline: the FAA records that the tests and the build need are committed in `data/extracts/`.

The browser build of JSBSim is compared with recorded results of the native build. After a change to `public/aircraft/kestrel170/`,
record them again (Python 3.13):

```sh
pip install jsbsim==1.2.4 && python tools/reference/native_reference.py
```

## Progress website

`npm run site` puts the page from `site/` and the current build of the simulator into `dist-site/`, ready for any web server. The page
shows what is in `site/progress.json`.

## Rebuild the navigation data

```sh
npm run data:build   # data/extracts + data/overrides + config -> public/navdata/v1, prints the build report
npm run data:verify  # compares the result with the published charts
```

The same inputs give the same bytes. After `npm run data:build`, `git status` shows no change.

## Rebuild the scenery

```sh
npm run scenery:fetch   # elevation and photographs from the USGS into .cache/usgs, checked against data/scenery.lock.json
npm run scenery:build   # -> public/scenery/v1 and data/reports/scenery-report.md
npm run scenery:verify  # builds again and compares every byte
```

Run `scenery:build` after every new FAA cycle: the ground is fitted to the runways of the navigation data, and `scenery:verify` fails until then.
The first download is about 270 MB of elevation files and 444 photographs, and takes 10 to 20 minutes because the image service is slow. If it stops,
run it again: it goes on where it was. Photographs already in `public/scenery` are not downloaded again.
`npm run scenery:fetch -- --update` takes the newest elevation files and photographs instead of the locked ones.

`config/scenery.json` sets the area, the distance from a runway within which the ground is sharper, and the size of the photographs.

## Rebuild the cabin

```sh
npm run cockpit:build   # tools/cockpit -> public/cockpit/v1, about 40 seconds. "-- --quick" is faster and coarser, for trying out
```

The same code gives the same bytes. It is needed after a change to the panel layout too, and the tests say so.

## Move to a new FAA cycle (every 28 days)

```sh
npm run data:update    # fetch (current cycle) -> extract -> build -> verify
npm run scenery:build  # fits the ground to the runways of the new cycle
```

The steps can also be run one at a time: `data:fetch`, `data:extract`, `data:build`, `data:verify`. For a particular cycle, run
`npm run data:fetch -- --cycle 2701` and then the other three. The first step downloads about 60 MB from `aeronav.faa.gov` and
`nfdc.faa.gov` into `.cache/`, and also gets the chart PDFs, which are not committed.

What can stop it, on purpose:

| Message | What to do |
| --- | --- |
| `unexplained conflict` | The CIFP and NASR disagree beyond their rounding. Find out why, then explain it in `config/accepted-conflicts.json` (`id`, both raw values, explanation). An explanation is only valid for those exact values. |
| `is now coded in the CIFP` | Delete the transcription from `data/overrides/`: the official data replaces it. |
| `the FAA changed the chart` | Read the chart again, correct `config/plate-checks.json`, and set `revision` to the date code at the top of the chart. |
| `transcribe it again` | The amendment changed. Update the transcription and its amendment in `data/overrides/`. |
| `no longer matches data/sources.lock.json` | The FAA reissued a file within the cycle. Review it, then `npm run data:fetch -- --accept-reissue`. |

## Confirm a transcription

Some procedures are not in any FAA data set, and were read from the charts by hand (`data/overrides/`). Each is marked
unverified until a person compares it with the chart. All five are confirmed for cycle 2613. To confirm one, open the PDF in `public/navdata/v1/plates/`, compare every
leg, and set `"verification"` of that chart to

```json
"verification": { "verifiedBy": "your name", "date": "2027-01-02", "cycle": "2613", "amendment": "12E" }
```

then run `npm run data:build`. The confirmation lapses by itself when the cycle or the amendment changes.

## Layout

```
config/               region, accepted source conflicts, chart values for the comparison (read by eye)
data/sources.lock.json   address, SHA-256 and size of every FAA file of the cycle
data/extracts/        untouched FAA records of the region, and the text of the charts
data/overrides/       procedures transcribed from charts by hand
data/reports/         build report and comparison with the charts (generated)
public/navdata/v1/    the navigation files that the simulator loads (generated)
public/scenery/v1/    heights and photographs that the simulator loads (generated)
public/cockpit/v1/    the cabin that the simulator loads (generated)
data/scenery.lock.json   address, SHA-256 and size of every USGS file
src/units/            unit types and angle conventions
src/geo/              WGS 84 geodesics and local coordinates
public/aircraft/      the aircraft, as JSBSim model files
src/navdata/          data schema (v1), browser loader, magnetic variation
src/sim/              flight model, controls and flight session
src/instruments/      six-pack, slaved compass, bearing indicator, timer, and the choice of instruments
src/nav/              radio signals, receivers, tuning, Morse, approach start
src/autopilot/        autopilot and flight director
src/scenery/          ground, tiles, runway markings and lights, as data without graphics
src/instructor/       instructor map without its page: projection, contents, track, messages between the windows
src/view/             the view outside and the 3D cockpit, drawn with Three.js
src/cockpit/          the panel as data: places of the controls, what they do, the pilot's views
src/gauges/           the dials, for both panels
src/app/              the page: 2D panel, mouse and fingers in the 3D cockpit, keys, touch controls, map, sound
site/                 progress website
tools/pipeline/       fetch, extract, build, verify
tools/scenery/        USGS download, fit of the ground, scenery build
tools/cockpit/        shapes of the cabin, and the daylight on them
tools/flight/         test pilots, coupled flights, performance and approach report
tools/reference/      records the native JSBSim reference
tests/unit, tests/data, tests/sim   tests of the parts, of the complete data, and of the flight
```

## Data format

`src/navdata/schema.ts` is the definition. `manifest.json` lists the other files with their hashes, the cycle, its dates and the
FAA sources. Every safety-critical value states how it was obtained:

| `method` | Meaning |
| --- | --- |
| `published` | From an FAA data set, with dataset, cycle, file, record, field and raw text, and the matching value of a second data set if there is one |
| `transcribed` | Read by hand from a named chart and amendment, with its verification status |
| `derived` | Computed by the stated rule from the listed inputs |
| `unavailable` | Missing, with the reason. There are no default values. |
