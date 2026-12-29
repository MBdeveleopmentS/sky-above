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

Pictures come every 10 minutes, so times are known to about 5 minutes at best. Two evenings are little; other weather may behave differently.

A second trial, 29 December 2026, two hours over Israel in scattered showers: when the carried picture put rain over nearly the whole spot, it really was there 75% of the time after 10 minutes, about 55% after 20, 37% after 30 and under 20% after an hour. Until 4.6.1 the app gave one chance for all of them. The chance now falls with the time ahead (`chance` in `nowcast.js`: the first trial's table times exp(-(minutes - 5) / 40)), a compromise between the two days. Beyond about half an hour the app only says that rain is possible.

## Hours and days ahead
Rain, cloud and temperature are the middle value of up to six forecasts for the same place. Cloud and temperature were not measured here. Rain is given for the hour before the time stamp and shown at the hour in which it falls.

**Chance of rain.** The provider's chance was compared with what airports reported (METAR, archive of Iowa State University), October to April 2025-26 and October to December 2026. At Ben Gurion, 7,019 hours: when it said 75-85%, rain was reported in 39% of the hours; at 85-95%, 52%; at 95% and more, 63%. In showers the models rain somewhere in every hour, but not on every place.
The app therefore works the chance out itself from five models (how many have rain, how much, and the hours beside), with weights fitted to those reports: one set for the eastern Mediterranean, one for other places beyond 35 degrees of latitude; elsewhere the provider's number is kept. Mean squared error (Brier; lower is better), each station left out of its own fit:

| | Provider | App | Always the average |
|---|---|---|---|
| Ben Gurion | 0.050 | 0.039 | 0.058 |
| Haifa | 0.068 | 0.031 | 0.035 |
| Rosh Pina | 0.039 | 0.025 | 0.031 |
| Beirut | 0.090 | 0.073 | 0.100 |
| London | 0.082 | 0.068 | 0.146 |
| Berlin | 0.058 | 0.052 | 0.111 |
| New York | 0.052 | 0.043 | 0.100 |

Limits: stations report once or twice an hour and miss short showers, so true chances are a little higher, most of all in Haifa and Rosh Pina. No forecast here can say at which minute a shower reaches a street.
