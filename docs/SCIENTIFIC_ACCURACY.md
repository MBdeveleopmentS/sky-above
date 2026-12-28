# Accuracy
Full tables and methods: `../test/BENCHMARK.md`. Photo solving: `../test/VISION.md`.

| Quantity | Largest error found, 1900-2050 |
|---|---|
| Moon position | 3.6 arcsec |
| Planet position | 20 arcsec |
| Rise and set, normal cases | 1.4 s (without refraction) |

Real rise and set can differ by minutes, because air bends light differently each day and because hills and houses are in the way.

Larger than all of these:
- **Compass:** a phone is often wrong by 5-15 degrees and more near metal. Aligning on a known star fixes it for a while.
- **Buildings:** 1 m of height at 30 m is about 2 degrees, or 8 minutes of rising time. Unknown heights are assumed to be 12 m and marked.
- **Position:** the spot matters for near buildings. GPS errs by 5-20 m, more indoors.
- **Naked-eye limit:** an estimate, about half a magnitude at best.
- **Dates far from today:** Earth's rotation is uncertain; by 1700 and 2300 times may be off by tens of seconds to minutes.
- **Star distances:** beyond about 1,500 light years they can be wrong by tens of percent.

## Rain in the next hour and a half
`nowcast.js` measures how the rain moved between the last five radar pictures and carries it on. It cannot know of rain that has not formed yet, or that a shower will die out.
Tried on real radar of 28 December 2026: only the past was given, and the result was compared with the pictures that followed. One evening over Israel (13 pictures, scattered showers, 45 km/h) and part of one over Central Europe (7 pictures, wide rain, 59 km/h).

| | Israel | Central Europe |
|---|---|---|
| "Rain will start": was right | 60% | 72% |
| Rain that started and was announced | 55% | 83% |
| Error in the starting time, median / 90% | 5 / 17 min | 3 / 9 min |
| Rain at the right place 10 / 30 min ahead (critical success index) | 0.46 / 0.28 | 0.66 / 0.45 |
| The same, if the rain is assumed to stand still | 0.23 / 0.08 | 0.42 / 0.27 |

Pictures come every 10 minutes, so times are known to about 5 minutes at best. The chances shown in the app are taken from this trial. Two evenings are little; other weather may behave differently.

## Hours and days ahead
Rain, cloud and temperature are the middle value of up to six forecasts for the same place. This was not measured here. Rain amounts and chances are given by the provider for the hour before the time stamp and are shown at the hour in which they fall.
