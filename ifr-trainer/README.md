# IFR Trainer

A browser-based instrument flight simulator for KGFK (Grand Forks) and KFAR (Fargo).
**For simulator practice only. Never use it for real-world navigation.**

State: Milestone 2. The aircraft can be flown on a 2D six-pack over flat ground. There are no radios, scenery or autopilot yet. See
`PROGRESS.md` for what is implemented, tested and unverified, `SPEC.md` for the complete specification, and `AGENTS.md` for the engineering rules.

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
| P | Pause |

Every key can be changed under "Keys". Levers move with the mouse. Knobs turn with the mouse wheel, by dragging, or by clicking their
left or right side.

## Check

```sh
npm run check          # type check, tests, production build
npm run flight:report  # flies the performance tests and prints the table of PROGRESS.md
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

## Move to a new FAA cycle (every 28 days)

```sh
npm run data:update  # fetch (current cycle) -> extract -> build -> verify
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
unverified until a person compares it with the chart. To confirm one, open the PDF in `public/navdata/v1/plates/`, compare every
leg, and replace `"verification": null` of that chart with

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
public/navdata/v1/    the data files that the simulator loads (generated)
src/units/            unit types and angle conventions
src/geo/              WGS 84 geodesics and local coordinates
public/aircraft/      the aircraft, as JSBSim model files
src/navdata/          data schema (v1), browser loader, magnetic variation
src/sim/              flight model, controls and flight session
src/instruments/      six-pack and compass
src/app/              the page: gauges, keys, knobs
site/                 progress website
tools/pipeline/       fetch, extract, build, verify
tools/flight/         test pilot and performance report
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
