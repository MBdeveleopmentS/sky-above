# How accurate are the computed positions?

This file is about **computation**: where the app says an object is, compared with a better calculation. It says
nothing about how well a phone knows where it is pointing. That is a separate and much larger error, treated at the end.

| Run | What it does |
|---|---|
| `node test/orbit.test.js` | `orbit.js` against Python sgp4, Skyfield and 40-digit Kepler solutions |
| `node test/bench.test.js` | Astronomy Engine against JPL DE421 and published eclipse times |
| `node test/core-bench.test.js` | the events of `core.js` against the same references |
| `python3 test/orbit_ref.py <satellites.json>`, `python3 test/bench_ref.py` | rebuild the reference files |

Add `-v` to a test to see the worst case of each row. All three exit with 1 when a limit is exceeded. The limits were
set after seeing the results, with some margin. They guard against regressions; they are not a target met in advance.

Reference: JPL DE421 through Skyfield 1.55 with its built-in Delta T table. Dates from 1900 to 2050. Sites: Jerusalem,
Quito, Longyearbyen (78 N), Sydney and a 4000 m summit at 24.6 S. No refraction unless stated.

## Sun, Moon and planets (Astronomy Engine 2.1.19)

Median and maximum absolute error, with the measured Delta T table.

| Quantity | Median | Max |
|---|---|---|
| Geocentric place, Sun | 0.8" | 1.4" |
| Geocentric place, Moon | 0.9" | 3.4" |
| Geocentric place, Mercury to Neptune | 3.9" | 20" |
| Geocentric place, Pluto | 1.7" | 4.9" |
| Azimuth and altitude at the five sites, Sun | 0.8" | 1.6" |
| Azimuth and altitude, Moon | 0.9" | 3.6" |
| Azimuth and altitude, planets | 3.9" | 20" |
| Distance, Moon | 24 km | 51 km |
| Distance, Sun | 4 ppm | 10 ppm |
| Distance, planets and Pluto | 60 ppm | 141 ppm |
| Illuminated share, Moon | 0.0001 % | 0.001 % |
| Illuminated share, planets | under 0.0001 % | 0.03 % |
| Rise and set | 0.08 s | 1.4 s |
| Rise and set, grazing (under 5 deg/h, all at 78 N) | 0.3 s | 8.8 s |
| Upper transit | 0.09 s | 0.7 s |
| Equinox and solstice | 11 s | 37 s |
| Moon phase, `SearchMoonPhase` | 40 s | 49 s |
| Moon phase from apparent longitudes | 1.6 s | 7.0 s |
| Conjunction and opposition by geocentric longitude | 1.3 min | 19 min |
| Conjunction and opposition by `SearchRelativeLongitude` | 8.7 min | 42 min |
| Closest approach of two planets, time (8 cases) | 1.8 min | 19 min |
| Closest approach of two planets, separation | 2.1" | 11" |

By planet, median and maximum: Mercury 2.1" and 9.0", Venus 1.5" and 15", Mars 1.1" and 5.3", Jupiter 4.5" and 9.6",
Saturn 9.9" and 19", Uranus 5.2" and 17", Neptune 13" and 20". The engine uses a shortened planetary theory, and
Saturn and Neptune lose the most.

Where neither the engine nor DE421 has a rise or set (72 cases, polar day and night), the two agree in every case.

Magnitudes against Skyfield's: largest difference 0.25 for Mercury, 0.18 for Saturn, 0.13 for Neptune (constant) and
below 0.08 for the others. This compares two models. It does not compare either one with the sky.

### Eclipses

| Quantity | Reference | Median | Max |
|---|---|---|---|
| Lunar, greatest eclipse, 34 eclipses 1902-2044 | DE421 | 2.2 s | 5.9 s |
| Lunar, greatest eclipse, 14 eclipses 2011-2020 | NASA GSFC | 1.9 s | 6.6 s |
| Lunar, umbral contacts | DE421, Danjon shadow | 20 s | 68 s |
| Lunar, penumbral contacts | DE421, Danjon shadow | 20 s | 24 s |
| Lunar, totality shorter than 40 min (3 cases) | DE421, Danjon shadow | 89 s | 213 s |
| Lunar, all contacts of 2018-07-27 and 2022-11-08 | EclipseWise | 6 s | 11 s |
| Solar, local contacts, 9 places 1919-2027 | DE421 | 0.6 s | 6.0 s |
| Solar, Dallas 2024-04-08 | EclipseWise | 7 s | 11 s |

Published sources (F. Espenak): eclipse.gsfc.nasa.gov/LEdecade/LEdecade2011.html, the eclipsewise.com pages for the
two lunar eclipses, and eclipsewise.com/oh/oh-tables/ec2024-Tab05.pdf. The Dallas table gives no coordinates; a point
in the city centre was used.

Outliers and their causes:

* **Lunar contacts depend on the assumed size of the shadow**, and calculators differ. Here Danjon's enlargement of
  1 % differs from the engine by about 20 s. When the Moon barely enters the umbra this grows: totality on 2015-04-04
  lasts 5.7 min with the Danjon shadow, 7.3 min at EclipseWise and 12.8 min in the engine. The real edge of the umbra is
  blurred over about a minute anyway.
* **Solar contacts at Dallas (about +5 s) and Jerusalem 1999 (about -4.5 s)** shift together, which points to the
  engine's error of 2" to 3" in the place of the Moon. Contacts here use the mean lunar radius of 1737.4 km. Mountains and valleys at
  the lunar edge move the real second and third contact by a few seconds more.
* **Slow pairs give loose times.** Jupiter and Saturn in 2000 moved 0.1 deg per day relative to each other, so an error
  of a few arcseconds becomes 18 min. The separation itself is good.

### Three things in the engine that look like errors

1. **Delta T.** The built-in formula gives 75 s for 2026. The right value is about 69 s, and the gap reaches 21 s by 2050
   in this reference. The formula moves the Moon by up to 10" and eclipses by about 6 s today. `core.js` replaces it.
   Its table agrees with the reference to 0.3 s for 2005-2035. After 2035 it blends back to the old formula
   and is 12 s away by 2049. `Orbit.deltaT` agrees to 0.03 s over 1900-2050. Beyond 2027 every table is a forecast.
2. **Moon phases come 40 s late**, because the search leaves the aberration of the Sun (20.5") out. With apparent
   longitudes the error falls to 1.6 s.
3. **Rise and set use refraction reduced by the thinner air at altitude** (34' at sea level). Printed almanacs use 34'
   everywhere. Against that convention the engine is 0 to 1 s off at sea level, about 12 s in Jerusalem, 35 s in Quito
   and 52 s at 4000 m. The table above uses the reduced refraction on both sides, so it tests the calculation and not
   the air. The real air varies more than this: a normal change in the weather moves sunrise by tens of seconds, and
   the actual skyline matters more than either.

### Events of `core.js`

Same quality as the engine: lunar maximum 2.5 s median, 6.8 s max; lunar contacts 21 s and 72 s; solar contacts 0.6 s
and 6.0 s; planet conjunctions 1.7 min and 18 min; oppositions 12 min and 17 min, because heliocentric longitude is used
(almanacs use the geocentric one); Moon phases 40 s and 49 s.

## Stars

A J2000 catalogue direction turned with `Rotation_EQJ_HOR`, nine bright stars, three sites, twelve dates.

| What | Median | Max |
|---|---|---|
| The rotation itself (precession, nutation, sidereal time) | 0.03" | 0.07" |
| Leaving out aberration | 19" | 21" |
| Leaving out proper motion, 2000-2032, ordinary bright stars | 1.2" | 64" (Arcturus) |
| Leaving out proper motion, 2000-2032, Alpha Centauri and 61 Cygni | 103" | 149" |
| Leaving out proper motion, 1900-2050, ordinary bright stars | 3" | 227" (Arcturus) |
| Leaving out proper motion, 1900-2050, Alpha Centauri and 61 Cygni | 303" | 527" |

For naked-eye use none of this shows. It does when measuring a photograph, or at high zoom on the few fast stars.

## Satellites and small bodies (`orbit.js`)

17 satellites, from the ISS to orbits longer than a day, each at its own epoch; 214 passes at the five sites.

| Quantity | Median | Max |
|---|---|---|
| SGP4 position, satellite.js against Python sgp4, up to 14 days | 0.05 mm | 0.4 mm |
| Direction, azimuth and altitude | 0.4" | 1.1" |
| Direction in J2000 | 0.1" | 1.2" |
| Range | 7 m | 17 m |
| Range rate | 0.001 m/s | 0.04 m/s |
| Pass rise and set | 0.004 s | 0.5 s |
| Pass peak time | 0.06 s | 0.13 s |
| Pass peak altitude | 0.0002 deg | 0.003 deg |
| Entering or leaving shadow, exact test on the ellipsoid | 0.09 s | 0.26 s |
| Entering or leaving shadow, Skyfield `is_sunlit` | 3 s | 14 s |
| Small bodies, heliocentric position | 3 km | 29 km |
| Small bodies, direction from the Earth | 0.3" | 1.5" |

* Skyfield's `is_sunlit` treats the Earth as a sphere, `orbit.js` as an ellipsoid. That is the whole 14 s: against an
  ellipsoid the difference disappears.
* Skyfield's `find_events` overlooked a set and rise between two peaks for two eccentric orbits (AO-10 and
  Rhyolite 3). The altitudes show that they exist, so the reference scans every 30 s instead.
* What remains in range and ground point (about 20 m) is UT1-UTC, which the app ignores. It never exceeds 0.9 s, or 0.4 km.
* Small bodies cover an ellipse, e = 0.999999, a parabola, e = 1.000001 and hyperbolas up to e = 3.36.

**These figures say that the arithmetic is right, not that the satellite is there.** SGP4 elements carry errors of about
a kilometre at their epoch, and drag and manoeuvres add more each day. For low orbits, minutes after a week or two are
possible. This was not measured here: it needs later elements of the same satellites. The limits in
`Orbit.reliability` are rules of thumb. The magnitude of a satellite is an estimate with no reference to test against.

**Small bodies follow an unperturbed orbit.** Elements of Ceres, Pallas, Juno and Vesta from JPL Horizons, carried
forward and compared with the elements of the later date:

| Age of the elements | Median error | Max |
|---|---|---|
| 1 year | 0.4' | 6' |
| 2 years | 2.5' | 46' |
| 5 years | 9' | 1.9 deg |
| 10 years | 19' | 4.1 deg |

This was a one-off run on Stellarium's `asteroid_elements.json`; it is not part of the tests. Objects that pass near a
planet do worse. Comets are also pushed by their own jets, and their brightness is often wrong by a magnitude or more.

## Speed

On the shared two-core test machine: all passes of 200 satellites over 24 h take 0.3 to 2.5 s, and up to 8 s with a
horizon profile, depending on which satellites are in the list. Run it in a worker.

## Pointing the phone is another matter

Every number above is in arcseconds or seconds. A phone finds its direction with a magnetometer, and those are commonly
wrong by several degrees, more near metal, cars or a magnetic case. One degree is 3600 arcseconds. The error of the
compass is therefore hundreds of times larger than the error of the calculation for every object here, except a
satellite with old elements. **The accuracy in this file must not be quoted as the accuracy of the live view.** Aligning on a known star
or on a photograph removes most of the compass error. Pointing accuracy was not measured here; it needs a real device.
