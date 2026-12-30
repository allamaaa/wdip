# Engineering instructions

These rules are standing instructions from the project owner. `SPEC.md` says what to build; this file says how.
Everything in this file applies to `ifr-trainer/` only. The rest of the repository is an unrelated website: do not change it.

## Objective
A technically accurate instrument flight simulator, not an arcade game or a visual prototype. Prioritize correctness,
numerical stability, maintainability and verifiable behavior over visual polish. Practice use only, never real-world navigation.

## Rules
- Use the technology stack in `SPEC.md`. Do not substitute a technology without the owner's approval.
- Never fabricate aviation data, simulation results or test results.
- Never use a hardcoded expected value in place of parsing official data.
- No placeholder that silently appears functional.
- If a dependency, data source or engineering assumption cannot be verified, document the blocker in `PROGRESS.md` and ask
  the owner before making a significant substitution.
- Do not claim that something works unless it was actually run. Separate *implemented*, *tested* and *unverified*.
- Fix failures. Do not weaken acceptance criteria or tolerances to get a green run.
- Pin exact dependency versions. Record licenses in `LICENSES.md`, and external data sources in the source lock file.
- Do not silently override official data. A source conflict is either within a stated tolerance, explained in
  `config/accepted-conflicts.json`, or a build failure.

## Milestone workflow
Work on one milestone at a time. Stop after each and wait for the owner's explicit approval.
1. Research official documentation; verify dependency compatibility.
2. Write the plan, acceptance criteria and numerical tolerances in `PROGRESS.md`.
3. Implement, with automated tests.
4. Run tests, type check and production build.
5. Investigate and fix failures.
6. Review for correctness, edge cases, performance and maintainability.
7. Update the documentation and create a Git checkpoint.

## Conventions
- **Units are in the name or the type.** Property names end in their unit (`elevationFtMsl`, `frequencyMhz`), and values
  crossing a module boundary use the branded types in `src/units/`. Never pass a bare "heading" or "altitude".
- **Coordinates**: geodetic latitude/longitude in decimal degrees, WGS 84, north and east positive. The FAA publishes
  NAD 83; the two differ by about 1–2 m in the US and are treated as identical (documented assumption).
- **Elevation** is feet above mean sea level (NAVD 88 as published) unless the name says otherwise.
- **Local frame** is East-North-Up in meters.
- **North references are never implicit.** Four different things must stay distinct:
  - *true* direction (`DegTrue`): relative to geographic north.
  - *magnetic* direction (`DegMag`): relative to magnetic north, using some stated variation.
  - *magnetic variation* (`VariationEastDeg`): the local difference today, or at a stated epoch year. East positive.
  - *station declination* (`VariationEastDeg`, field `stationDeclination`): the fixed offset at which a navaid's 0° radial
    was aligned with respect to true north. It can differ from the current variation. VOR radials use this one.
  - magnetic = true − variation (east positive). "East is least."
- Data flowing into the simulator carries provenance: dataset, cycle, record and method
  (`published`, `transcribed`, `derived`) or an explicit `unavailable` with a reason.
- **Body axes** in the flight code: x forward, y right, z down. Positive roll is right wing down, positive pitch is nose up. Positive control
  positions are yoke back, yoke right, right pedal, nose-up trim. JSBSim uses other signs: only `src/sim/flightModel.ts` knows them.
- Wind is given as the direction it blows FROM, relative to true north.
- Instruments read `FlightState.sensors` only. `FlightState.truth` is for tests, scenery and crash detection.
- Radio signals are the one exception: `src/nav/signals.ts` stands for the radio waves and gets the true position of the antennas. Receivers,
  indicators and the autopilot see only its results (`NavReading`), never a position.
- The autopilot gets `AutopilotInputs` and returns servo positions, nothing else. Do not add a true position, airspeed or wind to that type. After a change to its
  gains, run `npm run flight:report` and check speeds from 75 to 125 kt, not only the 90 kt of the tests.
- `src/scenery/` decides what stands where, as numbers that tests can check. `src/view/` only draws it. Runway markings follow AC 150/5340-1M and lights
  AC 150/5340-30J and FAA Order JO 6850.2C: change them only with the document at hand.
- Only `Session.reposition` moves a flying aircraft. A request that cannot be carried out exactly throws `RepositionRefused` and leaves everything untouched: no silent correction.
- The instructor's map talks to the simulator only through `src/instructor/messages.ts`, also in the same page. Messages from another window are checked against the schema. A change of
  their form needs a new name of the channel.
- The wheels and the picture use the same `Ground`. Its triangles are cut from south-west to north-east everywhere. Do not add a second height source.
- **Scene axes**: x east, y up, z south, in meters from the origin of `SceneFrame`. Only `src/view/` uses them.
- No airport-specific code: a runway is drawn from its data file, and whatever cannot be drawn is reported by `missingScenery`.
- **Panel coordinates** (`src/cockpit/layout.ts`): millimeters, x to the right from the pilot's center line, y **down** from the upper edge of the instruments, height above the
  face. **Cockpit axes** (`src/cockpit/head.ts`): millimeters from the pilot's eye, x right, y up, z to the rear. Only `onPanel` and `sight` convert between them.
- A new control needs three entries: its place in `layout.ts`, its action in `controls.ts` and its drawing in `src/view/cockpit/`. Both panels call the same action. The tests fail if a
  place or an action is missing, or if two controls overlap.
- Which instrument is in which slot is data: `src/instruments/panel.ts` has the slots, presets and rules, and `layoutOf(panel)` in `layout.ts` the places of dials, plates and controls. Knobs of an
  instrument belong to it (`OWN_CONTROLS`) and move with it. Test every panel of `tests/panels.ts`, not only the presets.
- The autopilot is wired to the fitted instruments (`Session.#autopilotInputs`): with an HSI, heading and the course of NAV 1 come from the HSI. Every indicator has its own course.
- The cabin is made at build time by `tools/cockpit/` and only drawn by `src/view/cockpit/cabin.ts`. After a change to `tools/cockpit/`, `src/cockpit/layout.ts` or
  `src/view/cockpit/modelFile.ts` run `npm run cockpit:build`: a test fails until then. Never commit or publish the owner's X-Plane files or a part of them (`LICENSES.md`).
- **Airframe axes** (`tools/cockpit/`): millimeters, x right of the middle of the aircraft, y up, z to the rear.
- A part of the cockpit without a function is listed in `INERT` (`layout.ts`) and says "not simulated" when it is pointed at. No part may look as if it worked and do nothing.
- The cockpit is drawn before the view outside, in its own part of the depth (`depthPart`). Something that can be seen through belongs into `CockpitView.veil`.
- A dial draws a new picture only when `shows()` of its value changes. Add every new visible quantity of a dial there, rounded to less than a visible step.
- Needle deflections are fractions of full scale. Positive is right and up. A needle points to where the aircraft must go.
- After a change to `public/aircraft/kestrel170/`, record the native reference again (README, "Check") and run `npm run flight:report`.
- Code in `src/` runs in the browser and must not import Node modules. Code in `tools/` runs in Node at build time.
- TypeScript runs directly under Node's type stripping: no enums, namespaces or parameter properties; relative
  imports carry the `.ts` extension.
