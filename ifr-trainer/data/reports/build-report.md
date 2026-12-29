# Build report: cycle 2613

Effective 2026-12-24 to 2027-01-21. For simulator practice only, never for real-world navigation.

## Values by method

| Method | Values |
| --- | --- |
| published | 521 |
| transcribed | 0 |
| derived | 2 |
| unavailable | 4 |

## Approaches

| Airport | Procedure | Chart | Source | Status |
| --- | --- | --- | --- | --- |
| KGFK | I35L | ILS OR LOC RWY 35L | transcribed, UNVERIFIED | available |
| KGFK | L35L | ILS OR LOC RWY 35L | transcribed, UNVERIFIED | available |
| KGFK | R09L | RNAV (GPS) RWY 09L | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KGFK | R17L | RNAV (GPS) RWY 17L | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KGFK | R17R | RNAV (GPS) RWY 17R | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KGFK | R27R | RNAV (GPS) RWY 27R | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KGFK | R35L | RNAV (GPS) RWY 35L | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KGFK | R35R | RNAV (GPS) RWY 35R | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KGFK | B17R | LOC BC RWY 17R | transcribed, UNVERIFIED | available |
| KGFK | S17R | VOR RWY 17R | transcribed, UNVERIFIED | available |
| KGFK | S35L | VOR RWY 35L | transcribed, UNVERIFIED | available |
| KFAR | I18 | ILS OR LOC RWY 18 | transcribed, UNVERIFIED | available |
| KFAR | L18 | ILS OR LOC RWY 18 | transcribed, UNVERIFIED | available |
| KFAR | I36 | ILS OR LOC RWY 36 | CIFP | available |
| KFAR | L36 | ILS OR LOC RWY 36 | CIFP | available |
| KFAR | R09 | RNAV (GPS) RWY 09 | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KFAR | R18 | RNAV (GPS) RWY 18 | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KFAR | R27 | RNAV (GPS) RWY 27 | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KFAR | R36 | RNAV (GPS) RWY 36 | CIFP | disabled: needs RNAV (GPS) equipment, which the simulated aircraft does not have |
| KFAR | S36 | VOR RWY 36 | CIFP | available |

## Transcribed by hand

| Airport | Chart | Amendment | Items | Verified |
| --- | --- | --- | --- | --- |
| KFAR | ILS OR LOC RWY 18 | 0F (2026-09-03) | I18, L18 | NO: no person has checked it against the chart yet |
| KGFK | ILS OR LOC RWY 35L | 12E (2025-06-12) | I35L, L35L | NO: no person has checked it against the chart yet |
| KGFK | LOC BC RWY 17R | 13B (2024-12-26) | B17R | NO: no person has checked it against the chart yet |
| KGFK | VOR RWY 17R | 6C (2024-12-26) | S17R | NO: no person has checked it against the chart yet |
| KGFK | VOR RWY 35L | 7C (2024-12-26) | S35L | NO: no person has checked it against the chart yet |

## Derived

| Value | Result | Rule |
| --- | --- | --- |
| localizer:KGFK/IGFK.courseWidthDeg | 4.795 | full angle = 2 x atan(350 ft / distance from localizer antenna to threshold), limited to 3-6 degrees |
| localizer:KFAR/IAAM.courseWidthDeg | 4.001 | full angle = 2 x atan(350 ft / distance from localizer antenna to threshold), limited to 3-6 degrees |

## Unavailable

| Value | Reason |
| --- | --- |
| vhf:K3/DVL.stationDeclination | not applicable: a DME-only station has no azimuth reference |
| vhf:K3/DVL.stationDeclinationEpochYear | not applicable: a DME-only station has no azimuth reference |
| vhf:K3/PKD.stationDeclination | not applicable: a DME-only station has no azimuth reference |
| vhf:K3/PKD.stationDeclinationEpochYear | not applicable: a DME-only station has no azimuth reference |

## Conflicts between sources, accepted with an explanation

None.


## Agreement between sources

239 values are published by more than one source and were compared.

| Unit | Compared | Largest accepted difference | Where |
| --- | --- | --- | --- |
| kHz, tolerance 0 | 16 | 0.00 | - |
| m, tolerance 0.5 | 166 | 0.164 | runway:KGFK/27R.landingThreshold |
| deg, tolerance 0.5 | 11 | 0.00 | - |
| ft, tolerance 0.5 | 44 | 0.500 | vhf:K3/FAR.elevationFtMsl |
| deg, tolerance 0.05 | 1 | 0.0300 | localizer:KFAR/IFAR.courseMag |
| deg, tolerance 0.005 | 1 | 0.00 | - |
