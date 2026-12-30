# IFR Trainer: Build Spec

## What this is
A browser-based instrument flight simulator for desktop computers (keyboard, mouse, optional joystick). It feels like a simple 3D game, but its purpose is instrument training. Users already know how to fly IFR: no tutorials, hints or scoring for now (keep room for a tutorial later). Everything that is modeled should behave as it does in a real airplane. US only. Practice use only, never for real navigation (say so on the start screen).

Priorities, in order:
1. Accurate nav data and instrument behavior
2. Realistic flight model and autopilot
3. Usable, clickable cockpit
4. Lightweight scenery (most time is spent in cloud)

Build a working basic simulator first. Do not add detail that is not listed here.

## Stack
- TypeScript, Vite, Three.js. Simulation runs in the browser.
- One small local server, only to relay live weather (and later a second-device instructor screen).
- Flight model: JSBSim compiled to WebAssembly (start with `@0x62/jsbsim-wasm`, pinned version), stepped at a fixed 120 Hz, decoupled from rendering. Do not write your own aerodynamics.
- Target 60 fps on a mid-range laptop. Unit tests with Vitest.

## Aircraft
A fictional four-seat, high-wing, fixed-gear, single piston trainer, the "Kestrel 170", inspired by the Cessna 172. Base it on the JSBSim `c172p` model, with no Cessna names, logos or trade dress. Record the license of every model file in `LICENSES.md`.

Throttle, mixture, flaps in detents, elevator trim, rudder, brakes, fuel, wind and turbulence.

## Data (FAA and USGS)
Build-time scripts download and convert data into static files. No map or nav data is fetched while flying.
- FAA CIFP (ARINC 424): runways, localizers, glideslopes, VORs, waypoints, approach procedures.
- FAA NASR 28-day subscription: airport, runway, frequency and navaid details.
- FAA d-TPP: approach plate PDFs, viewable in the sim.
- USGS National Map orthoimagery: ground textures, sharp near the airports, coarse elsewhere.
- USGS 3DEP: elevation.

Show the data cycle dates in the app. Never invent a value, or take one from memory or a third-party site.

### Missing values
Resolve each value in this order, and record its source, cycle and method (`published`, `transcribed`, `derived`):
1. FAA CIFP, then NASR. A missing approach procedure does not mean the localizer/glideslope record is missing too: check the CIFP PI records separately.
2. Transcribed by hand from the current FAA chart, in a separate override file giving chart name, amendment and date. Mark each entry unverified until I check it.
3. Derived by a documented rule. For localizer width only: full angle = 2 × atan(350 ft / distance from localizer antenna to threshold), limited to 3°–6°. Never label it as published.
4. Otherwise `unavailable`, with the reason. No silent defaults.

If a value an approach needs is unavailable, disable that approach, show why, and keep everything else working. Fail the build on parse errors or unexplained conflicts between sources. When the cycle or chart amendment changes, overrides become unverified again. The build prints a report of every transcribed, derived and unavailable value.

## Airports
KGFK (Grand Forks, base) and KFAR (Fargo), with the terrain and navaids between them. Both are set up by hand for now: **runways only**, with markings, lighting, approach lights and PAPI/VASI. No taxiways or buildings.

Each airport is a data file (runway geometry taken from the FAA data, plus lighting options), with no airport-specific code. Later, an automatic generator for the whole US will produce files in this same format. Do not build that generator now.

A flight ends by landing (or crashing), then the user resets or picks a new start.

## Cockpit
A 3D panel with a fixed pilot view, zoom-to-panel and look-around. Readable at 1080p. Steam gauges only, no glass cockpit.

- Six-pack: airspeed, attitude, altimeter (with setting knob), turn coordinator, heading indicator (drifts; realign knob), vertical speed.
- Tachometer, fuel, flap and trim position, clock/timer.
- NAV1 indicator: OBS, CDI, TO/FROM, glideslope, flags.
- NAV2 indicator: OBS, CDI, TO/FROM, flags.
- DME and marker beacon lights.

## Radio panel
A fictional but fully functional panel.
- NAV1 and NAV2, each with one active and one standby frequency and a swap button.
- A source selector choosing NAV1 or NAV2 for the autopilot and DME.
- A COM radio that can be tuned but does nothing yet.
- Tune with the mouse wheel over a knob (outer = MHz, inner = kHz, 50 kHz NAV steps), by clicking or dragging the knob, or by clicking the readout, typing and pressing Enter. Reject invalid frequencies.
- Morse ident audio for tuned stations.

While a text field has focus, flight keys do nothing.

## Navigation simulation
- Localizer: deflection based on the published course width; reverse sensing on the back course.
- Glideslope: published angle and antenna position; 0.7° above or below is full scale.
- VOR: 10° full scale, TO/FROM flip, cone of confusion. Radials use the station's published declination, which can differ from current magnetic variation.
- Range and altitude limits, with flags when the signal is unusable.

## Autopilot
A generic two-axis autopilot with flight director on its own clickable panel.
- Modes: roll hold, HDG, NAV, APR, back course, pitch hold, ALT hold, VS, altitude preselect with capture. Glideslope arms in APR and captures from below.
- Armed and active modes always visible.
- NAV and APR intercept and track smoothly, correct for wind, and do not oscillate near the station or on short final.
- Heading bug and altitude selector adjust like the radio knobs.
- Automatic pitch trim, disconnect button and key with aural alert, control wheel steering.
- It drives the same controls the pilot uses, from the same instrument signals, never from the aircraft's true position. Failed instruments affect it realistically.

## Failures and instructor screen
- Fail single instruments or systems, or several together: each gauge, each NAV radio, glideslope, autopilot, and groups such as vacuum (attitude and heading), pitot-static and electrical.
- Failures can be permanent or intermittent, triggered immediately, after a delay or at random.
- Failures behave like the real thing (a vacuum gyro slowly tumbles rather than vanishing), with flags only where a real instrument has them.
- The instructor screen is a second browser window on the same computer (can go on another monitor) that controls failures and weather and shows the aircraft on a map.

## Weather
Keep it simple.
- Custom: cloud base and top, visibility, wind, turbulence, altimeter setting, temperature, day/night.
- Live: current METAR for the airport from aviationweather.gov, relayed by the local server, cached and rate-limited. METARs give no cloud tops, so make tops a user setting. Fall back to custom weather if the fetch fails.

## Controls
| Action | Keys |
|---|---|
| Pitch | W / S (W = nose down) |
| Roll | A / D |
| Rudder | Q / E |
| Throttle | R / F |
| Flaps up / down | [ / ] |
| Elevator trim | T / G |
| Brakes | Space |
| Autopilot disconnect | Z |
| Checklist | C |
| Map and flight path | M |
| Approach plate | L |
| Pause | P |

Keyboard yoke input ramps smoothly and recenters on release. Every cockpit control also works with the mouse. Joystick/gamepad support via the Gamepad API. Keys are remappable.

## Other features
- Start positions: runway, initial approach fix, vectors to final, holding entry.
- Pause and reset.
- Checklist overlay (C): original Kestrel 170 checklists with tickable items.
- Flight path review (M, and after each flight): top-down map and vertical profile of the flown track against the intended route, localizer and glidepath. Show deviation figures (max and RMS, in dots and feet) with no grade or pass/fail. Export as JSON and GPX.

## Verification
- Tests for CDI and glideslope deflection at known positions.
- Check parsed data against the current published plates. Confirm these against the current cycle: KGFK ILS 35L is 109.1, glideslope 2.76°, field elevation 845 ft; KFAR ILS 18 is 108.9, final course 176°.
- Headless flight model test: stall speeds, climb rate and cruise speed reasonable for a 172-class airplane. Report the numbers.
- Autopilot tests: heading and altitude capture, and coupled ILS approaches to both airports in calm air, crosswind and moderate turbulence, with stated tolerances.

## Milestones
Stop after each, show me how to run it, and wait for my OK.
1. Data pipeline for KGFK and KFAR, with tests.
2. JSBSim over flat ground with a plain 2D six-pack and keyboard controls.
3. NAV radios, CDIs, glideslope, DME and markers; ILS 35L flyable on 2D instruments.
4. Autopilot and flight director.
5. Terrain, imagery and runways.
6. 3D cockpit with interactive knobs.
7. Weather, failures and instructor screen.
8. Checklists, approach plates, start positions, flight path review.

## Not in scope now
Tutorials, scoring, ATC, traffic, multiplayer, GPS/RNAV units, glass cockpit, automatic airport generation, taxiways.

---

# Amendments by the owner

The text above is the original specification. These decisions came later.

| Date | Decision |
| --- | --- |
| 2026-12-29 | Phones: an on-screen joystick for the yoke, and buttons to tap for the rudder. The specification had only desktop computers. |
| 2026-12-29 | The engine calibrated in Milestone 2 is accepted. |
| 2026-12-29 | The five charts transcribed by hand are confirmed for cycle 2613. |
| 2026-12-29 | The simulator will not be sold. |
| 2026-12-30 | The instructor's map comes first, before Milestone 6: a window where the aircraft can be dragged, and its heading, ground speed and altitude changed, with the flown track as a trail, and all navaids and airports of the simulator. |
| 2026-12-30 | The instructor's map has no fields for latitude and longitude: the aircraft is moved by dragging only. |
| 2026-12-30 | The 3D cockpit can be switched on and off on every device, phones included. The 2D panel stays. Default (chosen by the developer): 3D on computers, 2D on phones. |
| 2026-12-30 | 3D cockpit: working instruments and controls first, a plain cabin built from code. Keys added by the developer: V for the next view, arrow keys to look around. |
| 2026-12-30 | Milestone 6b, before weather and failures: the 3D cockpit follows the owner's X-Plane model of the C172, rebuilt for the browser. The owner has permission for it and will not sell the simulator. Names, logos and labels of the manufacturers stay out, as in the original specification. |
| 2026-12-30 | No digital compass on the 3D panel, and no HDG select knob below the autopilot. The heading bug is set with its knob on the heading indicator. |
| 2026-12-30 | The logic of the electrical system and of the fuel system is left out for now. |
| 2026-12-30 | Milestone 6c, before weather and failures: a horizontal situation indicator (HSI) in place of the heading indicator, with the NAV 1 gauge kept as a backup for the glideslope, and a bearing indicator beside the tachometer. The pilot chooses the instruments: two layouts and three slots now. Any instrument in any slot, and later free positions, can follow after Milestone 7. |
| 2026-12-30 | The surface color of runway 17R/35L does not matter. Joysticks and gamepads have low priority. |
| 2026-12-30 | VORs are received as far as in reality, not only as far as the FAA guarantees. The bearing indicator gets no flag for a lost signal, because the real instrument has none. |
