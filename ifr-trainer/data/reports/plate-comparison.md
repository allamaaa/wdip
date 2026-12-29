# Comparison with the published charts: cycle 2613

"Printed" was read by eye from the rendered FAA chart and confirmed in the text layer of the PDF. "Parsed" is the build
output rounded to the precision of the chart. The two sides are independent. Approach legs transcribed by hand are not in
this table, because that comparison would be circular: see the build report for their verification status.

**249 values compared: 243 match, 6 agree within the rounding of the source, 0 do not agree.**

"Rounding" means that the source is itself rounded to a tenth, and sits so close to a half that rounding it again gives
the neighboring whole number: 356.47 is printed as 356, but coded as 356.5.

## KGFK ILS OR LOC RWY 35L

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Localizer frequency | 109.1 | 109.1 | 109100 | published | match |
| Localizer DME channel | 28 | 28 | 28X | published | match |
| Final approach course | 354° | 354° | 354.03 | published | match |
| Rwy Ldg | 7351 | 7351 | 7351 | published | match |
| TDZE | 845 | 845 | 844.6 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glideslope angle | 2.76° | 2.76° | 2.76 | published | match |
| Glideslope TCH | 61 | 61 | 61 | published | match |
| HISER locator frequency | 345 | 345 | 345 | published | match |
| GFK VOR frequency | 114.3 | 114.3 | 114300 | published | match |
| GFK DME channel | 90 | 90 | 90X | published | match |
| ATIS | 119.4 | 119.4 | 119400 | published | match |
| Approach control | 118.1 | 118.1 | 118100 | published | match |
| Tower (17R/35L, 9L/27R) | 118.4 | 118.4 | 118400 | published | match |
| Tower (17L/35R, 9R/27L) | 120.55 | 120.55 | 120550 | published | match |
| Ground | 124.575 | 124.575 | 124575 | published | match |
| Unicom | 122.95 | 122.95 | 122950 | published | match |

## KGFK LOC BC RWY 17R

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Localizer frequency | 109.1 | 109.1 | 109100 | published | match |
| Rwy Ldg | 7351 | 7351 | 7351 | published | match |
| TDZE | 843 | 843 | 843 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |

## KGFK VOR RWY 17R

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| GFK VOR frequency | 114.3 | 114.3 | 114300 | published | match |
| GFK DME channel | 90 | 90 | 90X | published | match |
| Rwy Ldg | 7351 | 7351 | 7351 | published | match |
| TDZE | 843 | 843 | 843 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| VGSI angle | 3.00 | 3.00 | 3 | published | match |
| VGSI TCH | 53 | 53 | 53 | published | match |

## KGFK VOR RWY 35L

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| GFK VOR frequency | 114.3 | 114.3 | 114300 | published | match |
| GFK DME channel | 90 | 90 | 90X | published | match |
| Rwy Ldg | 7351 | 7351 | 7351 | published | match |
| TDZE | 845 | 845 | 844.6 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| VGSI angle | 2.76 | 2.76 | 2.76 | published | match |
| VGSI TCH | 61 | 61 | 61 | published | match |

## KGFK RNAV (GPS) RWY 09L

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 084° | 084° | 83.9 | published | match |
| Rwy Ldg | 6701 | 6701 | 6701 | published | match |
| TDZE | 845 | 845 | 845.2 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 45 | 45 | 45 | published | match |
| Altitude at ARIDE (FAF) | 2500 | 2500 | 2500 | published | match |
| Distance DUCEV to ARIDE | 5.8 | 5.8 | 5.841177987281744 | computed from positions | match |
| Altitude at BALEE | 1400 | 1400 | 1400 | published | match |
| Missed approach altitude | 2800 | 2800 | 2800 | published | match |
| Inbound course of hold at URBAH | 264° | 264° | 264.2 | published | match |

## KGFK RNAV (GPS) RWY 17L

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 174° | 174° | 174 | published | match |
| Rwy Ldg | 3901 | 3901 | 3901 | published | match |
| TDZE | 843 | 843 | 843.3 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 40 | 40 | 40 | published | match |
| Altitude at ODIEE (FAF) | 2400 | 2400 | 2400 | published | match |
| Distance HOKKS to ODIEE | 6.8 | 6.8 | 6.79807148593359 | computed from positions | match |
| Altitude at SSNOE | 1380 | 1380 | 1380 | published | match |
| Missed approach altitude | 2600 | 2600 | 2600 | published | match |
| Inbound course of hold at BAYYG | 354° | 354° | 354 | published | match |

## KGFK RNAV (GPS) RWY 17R

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 174° | 174° | 174 | published | match |
| Rwy Ldg | 7351 | 7351 | 7351 | published | match |
| TDZE | 843 | 843 | 843 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 53 | 53 | 53 | published | match |
| Altitude at RULLO (FAF) | 2500 | 2500 | 2500 | published | match |
| Distance FODIB to RULLO | 6.5 | 6.5 | 6.533243741335475 | computed from positions | match |
| Missed approach altitude | 2600 | 2600 | 2600 | published | match |
| Inbound course of hold at ERIXE | 354° | 354° | 354 | published | match |

## KGFK RNAV (GPS) RWY 27R

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 264° | 264° | 264.1 | published | match |
| Rwy Ldg | 6701 | 6701 | 6701 | published | match |
| TDZE | 843 | 843 | 842.9 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 44 | 44 | 44 | published | match |
| Altitude at JMKNG (FAF) | 2400 | 2400 | 2400 | published | match |
| Distance URBAH to JMKNG | 6.1 | 6.1 | 6.099962812470321 | computed from positions | match |
| Altitude at ROKKS | 1380 | 1380 | 1380 | published | match |
| Missed approach altitude | 4000 | 4000 | 4000 | published | match |
| Inbound course of hold at DUCEV | 084° | 084° | 83.8 | published | match |

## KGFK RNAV (GPS) RWY 35L

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 354° | 354° | 354 | published | match |
| Rwy Ldg | 7351 | 7351 | 7351 | published | match |
| TDZE | 845 | 845 | 844.6 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Altitude at JAGBI (FAF) | 2600 | 2600 | 2600 | published | match |
| Distance ERIXE to JAGBI | 6 | 6 | 6.002421607002638 | computed from positions | match |
| Missed approach altitude | 2600 | 2600 | 2600 | published | match |
| Inbound course of hold at FODIB | 174° | 174° | 174 | published | match |

## KGFK RNAV (GPS) RWY 35R

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 354° | 354° | 354 | published | match |
| Rwy Ldg | 3901 | 3901 | 3901 | published | match |
| TDZE | 844 | 844 | 843.7 | published | match |
| Apt Elev | 845 | 845 | 845 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 40 | 40 | 40 | published | match |
| Altitude at NORTT (FAF) | 2400 | 2400 | 2400 | published | match |
| Distance BAYYG to NORTT | 6.2 | 6.2 | 6.199882909837379 | computed from positions | match |
| Altitude at YASHR | 1400 | 1400 | 1400 | published | match |
| Missed approach altitude | 2600 | 2600 | 2600 | published | match |
| Inbound course of hold at HOKKS | 174° | 174° | 174 | published | match |

## KGFK AIRPORT DIAGRAM

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Field elevation | 845 | 845 | 845 | published | match |
| Magnetic variation (east) | 6° | 6° | 6 | published | match |
| Year of variation | 1985 | 1985 | 1985 | published | match |
| Length of 17R/35L | 7351 | 7351 | 7351 | published | match |
| Width of 17R/35L | 150 | 150 | 150 | published | match |
| Length of 09L/27R | 6701 | 6701 | 6701 | published | match |
| Width of 09L/27R | 100 | 100 | 100 | published | match |
| Length of 17L/35R | 3901 | 3901 | 3901 | published | match |
| Width of 17L/35R | 75 | 75 | 75 | published | match |
| Length of 09R/27L | 3300 | 3300 | 3300 | published | match |
| Width of 09R/27L | 60 | 60 | 60 | published | match |
| Elevation at 17R threshold | 843 | 843 | 843 | published | match |
| Magnetic bearing of 17R | 174° | 174° | 174 | published | match |
| Elevation at 35L threshold | 845 | 845 | 845 | published | match |
| Magnetic bearing of 35L | 354° | 354° | 354 | published | match |
| Elevation at 09L threshold | 845 | 845 | 845 | published | match |
| Magnetic bearing of 09L | 084° | 084° | 84 | published | match |
| Elevation at 27R threshold | 843 | 843 | 843 | published | match |
| Magnetic bearing of 27R | 264° | 264° | 264 | published | match |
| Elevation at 17L threshold | 842 | 842 | 842 | published | match |
| Magnetic bearing of 17L | 174° | 174° | 174 | published | match |
| Elevation at 35R threshold | 843 | 843 | 843 | published | match |
| Magnetic bearing of 35R | 354° | 354° | 354 | published | match |
| Elevation at 09R threshold | 844 | 844 | 844 | published | match |
| Magnetic bearing of 09R | 084° | 084° | 84 | published | match |
| Elevation at 27L threshold | 844 | 844 | 844 | published | match |
| Magnetic bearing of 27L | 264° | 264° | 264 | published | match |
| Clearance delivery | 135.725 | 135.725 | 135725 | published | match |

## KFAR ILS OR LOC RWY 18

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Localizer frequency | 108.9 | 108.9 | 108900 | published | match |
| Final approach course | 176° | 176° | 176.47 | published | match |
| Rwy Ldg | 9001 | 9001 | 9001 | published | match |
| TDZE | 900 | 900 | 900 | published | match |
| Apt Elev | 901 | 901 | 901 | published | match |
| Glideslope angle | 3.00° | 3.00° | 3 | published | match |
| Glideslope TCH | 51 | 51 | 51 | published | match |
| VGSI angle | 3.00 | 3.00 | 3 | published | match |
| VGSI TCH | 68 | 68 | 68 | published | match |
| KENIE locator frequency | 365 | 365 | 365 | published | match |
| FAR VOR frequency | 116.2 | 116.2 | 116200 | published | match |
| FAR DME channel | 109 | 109 | 109X | published | match |
| GFK VOR frequency | 114.3 | 114.3 | 114300 | published | match |
| GFK DME channel | 90 | 90 | 90X | published | match |
| ATIS | 124.5 | 124.5 | 124500 | published | match |
| Approach control | 120.4 | 120.4 | 120400 | published | match |
| Tower | 133.8 | 133.8 | 133800 | published | match |
| Ground | 121.9 | 121.9 | 121900 | published | match |

## KFAR ILS OR LOC RWY 36

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Localizer frequency | 110.3 | 110.3 | 110300 | published | match |
| Localizer DME channel | 40 | 40 | 40X | published | match |
| Final approach course | 356° | 357° | 356.5 | published | rounding |
| Rwy Ldg | 9001 | 9001 | 9001 | published | match |
| TDZE | 899 | 899 | 899.4 | published | match |
| Apt Elev | 901 | 901 | 901 | published | match |
| Glideslope angle | 3.00° | 3.00° | 3 | published | match |
| Glideslope TCH | 55 | 55 | 55 | published | match |
| VGSI angle | 3.00 | 3.00 | 3 | published | match |
| VGSI TCH | 71 | 71 | 71 | published | match |
| Arc start radial (DAYAV) | 210° | 210° | 209.9 | published | match |
| Arc end radial (WOLUV) | 160 | 160 | 160.2 | published | match |
| Arc radius | 7 | 7 | 7 | published | match |
| Altitude on the arc | 2800 | 2800 | 2800 | published | match |
| WOLUV on the localizer DME | 17.9 | 17.9 | 17.9 | published | match |
| OBTIE on the localizer DME | 7.5 | 7.5 | 7.5 | published | match |
| Distance WOLUV to OBTIE | 10.4 | 10.4 | 10.4 | published | match |
| Glideslope altitude at OBTIE | 2800 | 2800 | 2800 | published | match |
| FAF to MAP | 5.8 | 5.8 | 5.8 | published | match |
| MAP on the localizer DME | 1.7 | 1.7 | 1.7 | published | match |
| Missed approach altitude | 2500 | 2500 | 2500 | published | match |
| Inbound course of hold at KENIE | 176° | 177° | 176.5 | published | rounding |
| KENIE locator frequency | 365 | 365 | 365 | published | match |
| FAR VOR frequency | 116.2 | 116.2 | 116200 | published | match |
| FAR DME channel | 109 | 109 | 109X | published | match |

## KFAR VOR RWY 36

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| FAR VOR frequency | 116.2 | 116.2 | 116200 | published | match |
| FAR DME channel | 109 | 109 | 109X | published | match |
| Final approach course | 360° | 360° | 359.8 | published | match |
| Rwy Ldg | 9001 | 9001 | 9001 | published | match |
| TDZE | 899 | 899 | 899.4 | published | match |
| Apt Elev | 901 | 901 | 901 | published | match |
| Arc start radial (HONET) | 270 | 270 | 269.8 | published | match |
| Arc start radial (WAGNI) | 101 | 101 | 101 | published | match |
| Arc end radial (KINNO) | 180 | 180 | 180 | published | match |
| Arc radius | 10 | 10 | 10 | published | match |
| Altitude on the arc | 3500 | 3500 | 3500 | published | match |
| STABS on the FAR DME | 7 | 7 | 7 | published | match |
| Altitude at STABS | 1600 | 1600 | 1600 | published | match |
| MAP on the FAR DME | 9.4 | 9.4 | 9.4 | published | match |
| Holding pattern leg time | 1 min | 1 min | 1 | published | match |
| Missed approach altitude | 3500 | 3500 | 3500 | published | match |
| Inbound course of hold at FAR | 360° | 360° | 359.8 | published | match |

## KFAR RNAV (GPS) RWY 09

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 086° | 086° | 86.4 | published | match |
| Rwy Ldg | 6302 | 6302 | 6302 | published | match |
| TDZE | 900 | 900 | 900 | published | match |
| Apt Elev | 901 | 901 | 901 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 42 | 42 | 42 | published | match |
| Altitude at EFIQU (FAF) | 2600 | 2600 | 2600 | published | match |
| Distance IDVIY to EFIQU | 7 | 7 | 7.0014697049313535 | computed from positions | match |
| Missed approach altitude | 3500 | 3500 | 3500 | published | match |
| Inbound course of hold at IJKOM | 267° | 267° | 266.7 | published | match |

## KFAR RNAV (GPS) RWY 18

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 176° | 177° | 176.5 | published | rounding |
| Rwy Ldg | 9001 | 9001 | 9001 | published | match |
| TDZE | 900 | 900 | 900 | published | match |
| Apt Elev | 901 | 901 | 901 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 51 | 51 | 51 | published | match |
| Altitude at ROTOE (FAF) | 2600 | 2600 | 2600 | published | match |
| Distance MULEE to ROTOE | 6.5 | 6.5 | 6.495272143401886 | computed from positions | match |
| Altitude at CINUX | 1360 | 1360 | 1360 | published | match |
| Missed approach altitude | 3500 | 3500 | 3500 | published | match |
| Inbound course of hold at KOBME | 356° | 357° | 356.5 | published | rounding |

## KFAR RNAV (GPS) RWY 27

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 267° | 267° | 266.6 | published | match |
| Rwy Ldg | 6302 | 6302 | 6302 | published | match |
| TDZE | 899 | 900 | 899.5 | published | rounding |
| Apt Elev | 901 | 901 | 901 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 42 | 42 | 42 | published | match |
| Altitude at EHRUX (FAF) | 2600 | 2600 | 2600 | published | match |
| Distance IJKOM to EHRUX | 7 | 7 | 6.99882920581106 | computed from positions | match |
| Missed approach altitude | 3500 | 3500 | 3500 | published | match |
| Inbound course of hold at IDVIY | 086° | 086° | 86.3 | published | match |

## KFAR RNAV (GPS) RWY 36

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Final approach course | 356° | 356° | 356 | published | match |
| Rwy Ldg | 9001 | 9001 | 9001 | published | match |
| TDZE | 899 | 899 | 899.4 | published | match |
| Apt Elev | 901 | 901 | 901 | published | match |
| Glidepath angle | 3.00° | 3.00° | 3 | published | match |
| Glidepath TCH | 55 | 55 | 55 | published | match |
| Altitude at HUBET (FAF) | 2600 | 2600 | 2600 | published | match |
| Distance KOBME to HUBET | 6.5 | 6.5 | 6.499926749243111 | computed from positions | match |
| Missed approach altitude | 3500 | 3500 | 3500 | published | match |
| Inbound course of hold at MULEE | 176° | 177° | 176.5 | published | rounding |

## KFAR AIRPORT DIAGRAM

| Item | Printed | Parsed | Exact value | Method | Result |
| --- | --- | --- | --- | --- | --- |
| Field elevation | 901 | 901 | 901 | published | match |
| Magnetic variation (east) | 4° | 4° | 4 | published | match |
| Year of variation | 2005 | 2005 | 2005 | published | match |
| Length of 18/36 | 9001 | 9001 | 9001 | published | match |
| Width of 18/36 | 150 | 150 | 150 | published | match |
| Length of 09/27 | 6302 | 6302 | 6302 | published | match |
| Width of 09/27 | 100 | 100 | 100 | published | match |
| Length of 13/31 | 3801 | 3801 | 3801 | published | match |
| Width of 13/31 | 75 | 75 | 75 | published | match |
| Elevation at 18 threshold | 900 | 900 | 900 | published | match |
| Magnetic bearing of 18 | 176° | 176° | 176 | published | match |
| Elevation at 36 threshold | 899 | 899 | 899 | published | match |
| Magnetic bearing of 36 | 356° | 356° | 356 | published | match |
| Elevation at 09 threshold | 896 | 896 | 896 | published | match |
| Magnetic bearing of 09 | 086° | 086° | 86 | published | match |
| Elevation at 27 threshold | 899 | 899 | 899 | published | match |
| Magnetic bearing of 27 | 266° | 266° | 266 | published | match |
| Elevation at 13 threshold | 901 | 901 | 901 | published | match |
| Magnetic bearing of 13 | 133° | 133° | 133 | published | match |
| Elevation at 31 threshold | 899 | 899 | 899 | published | match |
| Magnetic bearing of 31 | 313° | 313° | 313 | published | match |
| Clearance delivery | 121.9 | 121.9 | 121900 | published | match |
