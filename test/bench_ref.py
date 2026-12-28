#!/usr/bin/env python3
"""Reference values for bench.test.js: JPL DE421 through Skyfield, plus published eclipse times.

    python3 test/bench_ref.py        writes test/bench-ref.json

Needs: skyfield skyfield-data numpy pandas. The argument of time is UT1, as days since J2000 ("ut"), the
quantity Astronomy Engine counts in. Rows are arrays to keep the file small; "columns" names them.
"""
import json
import os
import warnings

import numpy as np

warnings.filterwarnings('ignore')
from skyfield import almanac, searchlib
from skyfield.api import Loader, Star, wgs84
from skyfield.framelib import ecliptic_frame, true_equator_and_equinox_of_date
from skyfield.magnitudelib import planetary_magnitude
from skyfield_data import get_skyfield_data_path

HERE = os.path.dirname(os.path.abspath(__file__))
load = Loader(get_skyfield_data_path(), expire=False)
eph = load('de421.bsp')
ts = load.timescale(builtin=True)
earth, sun, moon = eph['earth'], eph['sun'], eph['moon']
J2000 = 2451545.0

BODIES = {'Sun': sun, 'Moon': moon, 'Mercury': eph['mercury'], 'Venus': eph['venus'], 'Mars': eph['mars'],
          'Jupiter': eph['jupiter barycenter'], 'Saturn': eph['saturn barycenter'],
          'Uranus': eph['uranus barycenter'], 'Neptune': eph['neptune barycenter'], 'Pluto': eph['pluto barycenter']}
# Radii as in Astronomy Engine, so that the comparison is about positions and not about radii.
RADIUS = {'Sun': 695700.0, 'Moon': 1738.1}
MOON_MEAN_RADIUS = 1737.4

SITES = {'Jerusalem': (31.778, 35.235, 780), 'Quito': (-0.18, -78.47, 2850),
         'Longyearbyen': (78.22, 15.65, 10), 'Sydney': (-33.87, 151.21, 50),
         'Summit 4000 m': (-24.63, -70.40, 4000)}


def at(ut):
    return ts.ut1_jd(J2000 + np.asarray(ut, dtype=float))


def ut(t):
    return t.ut1 - J2000


def year_ut(y):
    return (y - 2000) * 365.25 + 0.137


def angular_radius(name, km):
    return np.degrees(np.arcsin(RADIUS[name] / km)) if name in RADIUS else 0.0


def positions(times):
    out = {}
    t = at(times)
    here = earth.at(t)
    for name, body in BODIES.items():
        seen = here.observe(body).apparent()
        lat, lon, _ = seen.frame_latlon(true_equator_and_equinox_of_date)
        out[name] = [list(r) for r in zip(lon.degrees, lat.degrees, seen.distance().au)]
    return out


def horizontal(times):
    out = {}
    t = at(times)
    for site, (lat, lon, h) in SITES.items():
        here = (earth + wgs84.latlon(lat, lon, elevation_m=h)).at(t)
        out[site] = {}
        for name, body in BODIES.items():
            alt, az, dist = here.observe(body).apparent().altaz()
            out[site][name] = [list(r) for r in zip(az.degrees, alt.degrees, dist.au)]
    return out


def light(times):
    """Geocentric phase angle, illuminated share, and Skyfield's planetary magnitudes."""
    out = {}
    t = at(times)
    here = earth.at(t)
    for name in ('Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'):
        seen = here.observe(BODIES[name])
        share = seen.apparent().fraction_illuminated(sun)
        mag = [None] * len(times) if name == 'Moon' else [float(x) if np.isfinite(x) else None for x in planetary_magnitude(seen)]
        out[name] = [list(r) for r in zip(share, mag)]
    return out


def air_density(h):
    """Relative to sea level, ICAO standard atmosphere, height in metres."""
    return (1 - 2.25577e-5 * h) ** 5.25588 / (1 - 0.0065 * h / 288.15)


def rise_set_transit(starts):
    """First rise, set and upper transit after each start. Upper limb for Sun and Moon. Refraction
    34' at sea level, scaled by the air density at the site as Astronomy Engine does (almanacs use 34' everywhere).
    `speed` is the vertical speed at the event, degrees per hour: small when the body grazes the horizon."""
    rows = []
    for site, (lat, lon, h) in SITES.items():
        place = earth + wgs84.latlon(lat, lon, elevation_m=h)
        lift = 34 / 60 * air_density(h)
        for name in ('Sun', 'Moon', 'Venus', 'Mars', 'Jupiter', 'Saturn'):
            def height(t, place=place, name=name, lift=lift):
                alt, _, dist = place.at(t).observe(BODIES[name]).apparent().altaz()
                return alt.degrees + angular_radius(name, dist.km) + lift

            def up(t):
                return height(t) > 0
            up.step_days = 0.01

            def west(t, place=place, name=name):
                ha, _, _ = place.at(t).observe(BODIES[name]).apparent().hadec()
                return np.sin(ha.radians) > 0
            west.step_days = 0.2

            for start in starts:
                t0, t1 = at(start), at(start + 1.2)
                found = {'rise': None, 'set': None, 'transit': None, 'rise_speed': None, 'set_speed': None}
                t, v = searchlib.find_discrete(t0, t1, up, epsilon=0.01 / 86400)
                for x, b in zip(t, v):
                    key = 'rise' if b else 'set'
                    if found[key] is None:
                        found[key] = float(ut(x))
                        a, c = height(at(ut(x) - 1 / 1440)), height(at(ut(x) + 1 / 1440))
                        found[key + '_speed'] = float((c - a) * 30)
                t, v = searchlib.find_discrete(t0, t1, west, epsilon=0.01 / 86400)
                for x, b in zip(t, v):
                    ha, _, _ = place.at(x).observe(BODIES[name]).apparent().hadec()
                    if b and abs(ha.hours) < 1 and found['transit'] is None:
                        found['transit'] = float(ut(x))
                rows.append([site, name, start, found['rise'], found['rise_speed'], found['set'], found['set_speed'],
                             found['transit']])
    return rows


def ecliptic_longitude(name, t):
    return earth.at(t).observe(BODIES[name]).apparent().frame_latlon(ecliptic_frame)[1].degrees


def relative_to_sun(y0, y1):
    """Conjunction and opposition: geocentric apparent ecliptic longitude of date equal to, or opposite, the Sun."""
    rows = []
    t0, t1 = at(year_ut(y0)), at(year_ut(y1))
    for name in ('Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'):
        def half(t, name=name):
            return (np.floor((ecliptic_longitude(name, t) - ecliptic_longitude('Sun', t)) % 360 / 180)).astype(int)
        half.step_days = 5
        t, v = searchlib.find_discrete(t0, t1, half, epsilon=0.1 / 86400)
        for x in t:
            d = (ecliptic_longitude(name, x) - ecliptic_longitude('Sun', x)) % 360
            if 90 < d < 270:
                kind = 'opposition'
            else:
                near = earth.at(x).observe(BODIES[name]).distance().au < earth.at(x).observe(sun).distance().au
                kind = 'inferior' if near else 'conjunction'
            rows.append([name, kind, float(ut(x))])
    return rows


def close_pairs():
    """Smallest geocentric separation of two planets (apparent places)."""
    rows = []
    for a, b, y0, y1 in (('Jupiter', 'Saturn', 2000.2, 2000.6), ('Jupiter', 'Saturn', 2020.9, 2021.0),
                         ('Venus', 'Jupiter', 2022.25, 2022.4), ('Venus', 'Jupiter', 2023.1, 2023.25),
                         ('Mars', 'Jupiter', 2024.55, 2024.7), ('Venus', 'Jupiter', 2025.55, 2025.7),
                         ('Venus', 'Jupiter', 2026.4, 2026.5), ('Mars', 'Jupiter', 2026.8, 2026.95)):
        def gap(t):
            here = earth.at(t)
            return here.observe(BODIES[a]).apparent().separation_from(here.observe(BODIES[b]).apparent()).degrees
        gap.step_days = 0.5
        t, v = searchlib.find_minima(at(year_ut(y0)), at(year_ut(y1)), gap, epsilon=1 / 86400)
        if len(t):
            i = int(np.argmin(v))
            rows.append([a, b, float(ut(t[i])), float(v[i])])
    return rows


def seasons_and_quarters():
    seasons, quarters = [], []
    for y in list(range(1900, 2051, 10)) + [2024, 2025, 2026, 2027]:
        t0, t1 = ts.utc(y, 1, 1), ts.utc(y, 12, 31, 23)
        t, k = almanac.find_discrete(t0, t1, almanac.seasons(eph))
        seasons.append([y] + [float(x) for x in ut(t)])
        t, k = almanac.find_discrete(t0, ts.utc(y, 2, 1), almanac.moon_phases(eph))
        quarters += [[int(q), float(x)] for q, x in zip(k, ut(t))]
    return seasons, quarters


def lunar_eclipses():
    """Peak and contacts of the eclipses near a set of dates. Shadow after Danjon, as in the NASA canon:
    umbra 1.01 pm + ps - ss, penumbra 1.01 pm + ps + ss (pm, ps parallaxes of Moon and Sun, ss solar radius)."""
    def geometry(t):
        here = earth.at(t)
        m, s = here.observe(moon).apparent(), here.observe(sun).apparent()
        gap = 180 - m.separation_from(s).degrees
        pm = np.degrees(np.arcsin(6378.137 / m.distance().km))
        ps = np.degrees(np.arcsin(6378.137 / s.distance().km))
        ss = np.degrees(np.arcsin(695700 / s.distance().km))
        sm = np.degrees(np.arcsin(MOON_MEAN_RADIUS / m.distance().km))
        return gap, 1.01 * pm + ps - ss, 1.01 * pm + ps + ss, sm

    def gap(t):
        return geometry(t)[0]
    gap.step_days = 0.02
    limits = (lambda g, u, p, m: p + m - g, lambda g, u, p, m: u + m - g, lambda g, u, p, m: u - m - g)
    rows = []
    for y in (1902, 1920, 1935, 1953, 1971, 1982, 1996, 2003, 2015, 2018, 2022, 2025, 2026, 2028, 2036, 2044):
        t, k = almanac.find_discrete(ts.utc(y, 1, 1), ts.utc(y + 1, 1, 1), almanac.moon_phases(eph))
        for x in t[k == 2]:
            a, b = at(ut(x) - 0.25), at(ut(x) + 0.25)
            tm, v = searchlib.find_minima(a, b, gap, epsilon=0.1 / 86400)
            if not len(tm):
                continue
            g, u, p, m = geometry(tm[0])
            if g > p + m:
                continue
            kind = 'total' if g < u - m else 'partial' if g < u + m else 'penumbral'
            half = []
            for f in limits:
                def inside(t):
                    return f(*geometry(t)) > 0
                inside.step_days = 0.004
                c, _ = searchlib.find_discrete(a, b, inside, epsilon=0.1 / 86400)
                half.append(float((c[1].tt - c[0].tt) * 720) if len(c) == 2 else 0)
            rows.append([kind, float(ut(tm[0]))] + half)
    return rows


# Greatest eclipse in Terrestrial Time. eclipse.gsfc.nasa.gov/LEdecade/LEdecade2011.html (F. Espenak).
NASA_LUNAR = [
    ['total', '2011-06-15T20:13:43'], ['total', '2011-12-10T14:32:56'], ['partial', '2012-06-04T11:04:20'],
    ['partial', '2013-04-25T20:08:38'], ['total', '2014-04-15T07:46:48'], ['total', '2014-10-08T10:55:44'],
    ['total', '2015-04-04T12:01:24'], ['total', '2015-09-28T02:48:17'], ['partial', '2017-08-07T18:21:38'],
    ['total', '2018-01-31T13:31:00'], ['total', '2018-07-27T20:22:54'], ['total', '2019-01-21T05:13:27'],
    ['partial', '2019-07-16T21:31:55'], ['penumbral', '2020-11-30T09:44:01']]
# P1 U1 U2 greatest U3 U4 P4 in Terrestrial Time. eclipsewise.com (F. Espenak; Herald-Sinnott shadow).
CONTACTS_LUNAR = [
    ['2018-07-27', '17:15:30.8', '18:25:11.3', '19:30:59.3', '20:22:54.3', '21:14:46.3', '22:20:36.1', '23:30:16.2'],
    ['2022-11-08', '08:03:02.3', '09:09:59.3', '10:17:22.8', '11:00:22.0', '11:43:02.3', '12:50:34.2', '13:57:42.9']]
# C1 C2 C3 C4 for Dallas, UTC. eclipsewise.com/oh/oh-tables/ec2024-Tab05.pdf. The table gives no coordinates, so a
# point in the city centre is used; that alone can move the contacts by several seconds.
DALLAS = ['2024-04-08', '17:23:18', '18:40:44', '18:44:32', '20:02:40']

SOLAR = [('Sobral 1919', '1919-05-29', -3.686, -40.349, 70), ('Jerusalem 1999', '1999-08-11', 31.778, 35.235, 780),
         ('Shanghai 2009', '2009-07-22', 31.0, 121.5, 5), ('Madras 2017', '2017-08-21', 44.633, -121.129, 680),
         ('La Serena 2019', '2019-07-02', -29.6, -71.2, 500), ('Albuquerque 2023', '2023-10-14', 35.084, -106.65, 1600),
         ('Dallas 2024', '2024-04-08', 32.7767, -96.797, 140), ('Luxor 2027', '2027-08-02', 25.687, 32.64, 80),
         ('Jerusalem 2027', '2027-08-02', 31.778, 35.235, 780)]


def solar_eclipses():
    """Local contacts from topocentric discs, Moon radius 1737.4 km (mean, no limb profile)."""
    rows = []
    for name, date, lat, lon, h in SOLAR:
        place = earth + wgs84.latlon(lat, lon, elevation_m=h)

        def discs(t):
            here = place.at(t)
            s, m = here.observe(sun).apparent(), here.observe(moon).apparent()
            return (s.separation_from(m).degrees, np.degrees(np.arcsin(695700 / s.distance().km)),
                    np.degrees(np.arcsin(MOON_MEAN_RADIUS / m.distance().km)))

        def gap(t):
            return discs(t)[0]
        gap.step_days = 0.01
        y, mo, d = map(int, date.split('-'))
        t0, t1 = ts.utc(y, mo, d - 0.3), ts.utc(y, mo, d + 1.3)
        t, v = searchlib.find_minima(t0, t1, gap, epsilon=0.05 / 86400)
        i = int(np.argmin(v))
        g, s, m = discs(t[i])

        def edges(f):
            f.step_days = 0.0003
            c, _ = searchlib.find_discrete(at(ut(t[i]) - 0.12), at(ut(t[i]) + 0.12), f, epsilon=0.05 / 86400)
            return [float(x) for x in ut(c)] if len(c) == 2 else [None, None]
        outer = edges(lambda t: discs(t)[0] < discs(t)[1] + discs(t)[2])
        inner = edges(lambda t: discs(t)[0] < np.abs(discs(t)[1] - discs(t)[2]))
        kind = 'partial' if inner[0] is None else 'total' if m > s else 'annular'
        rows.append([name, lat, lon, h, kind, outer[0], inner[0], float(ut(t[i])), inner[1], outer[1]])
    return rows


STARS = [  # name, RA, Dec (deg, J2000.0), proper motion (mas/yr, RA with cos Dec), parallax (mas), radial velocity (km/s)
    ('Sirius', 101.28715533, -16.71611586, -546.01, -1223.07, 379.21, -5.5),
    ('Canopus', 95.98795783, -52.69566138, 19.93, 23.24, 10.55, 20.3),
    ('Arcturus', 213.9153003, 19.18240916, -1093.39, -2000.06, 88.83, -5.19),
    ('Vega', 279.23473479, 38.78368896, 200.94, 286.23, 130.23, -20.6),
    ('Rigil Kentaurus', 219.90205833, -60.83399269, -3679.25, 473.67, 754.81, -21.4),
    ('Polaris', 37.95456067, 89.26410897, 44.48, -11.85, 7.54, -16.42),
    ('Betelgeuse', 88.79293899, 7.407064, 27.54, 11.3, 6.55, 21.91),
    ('61 Cygni A', 316.72474829, 38.74942261, 4168.31, 3269.2, 285.88, -65.94),
    ('Antares', 247.35191542, -26.43200261, -12.11, -23.3, 5.89, -3.5)]


def stars(times):
    """Azimuth and altitude three ways: rotation of the J2000 vector only; with proper motion, parallax and radial
    velocity; and the full apparent place (also aberration and light deflection)."""
    rows = []
    t = at(times)
    for site in ('Jerusalem', 'Sydney', 'Longyearbyen'):
        lat, lon, h = SITES[site]
        place = wgs84.latlon(lat, lon, elevation_m=h)
        turn = place.rotation_at(t)                     # GCRS to local north, east, up
        here = (earth + place).at(t)
        for name, ra, dec, pr, pd, plx, rv in STARS:
            a, d = np.radians(ra), np.radians(dec)
            v = np.array([np.cos(d) * np.cos(a), np.cos(d) * np.sin(a), np.sin(d)])
            moving = here.observe(Star(ra_hours=ra / 15, dec_degrees=dec, ra_mas_per_year=pr, dec_mas_per_year=pd,
                                       parallax_mas=plx, radial_km_per_s=rv))

            def azalt(x):
                x = x / np.linalg.norm(x, axis=0)
                return np.degrees(np.arctan2(x[1], x[0])) % 360, np.degrees(np.arcsin(x[2]))
            plain = azalt(np.einsum('ijt,j->it', turn, v))
            moved = azalt(np.einsum('ijt,jt->it', turn, moving.xyz.au))
            full = moving.apparent().altaz()
            rows.append([site, name, ra, dec, [[float(q) for q in r] for r in zip(
                *plain, *moved, full[1].degrees, full[0].degrees)]])
    return rows


def compact(x):
    if isinstance(x, (float, np.floating)):
        return float('%.12g' % x)
    if isinstance(x, dict):
        return {k: compact(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [compact(v) for v in x]
    return x


if __name__ == '__main__':
    # Spread over 1900-2050, at uneven times of day and year, denser around the present.
    times = [year_ut(1900.3 + 5.973 * k) + 0.37 * k for k in range(26)] + [year_ut(2020.1 + 1.137 * k) + 0.29 * k for k in range(10)]
    starts = [year_ut(y) for y in (1901.95, 1925.2, 1950.47, 1975.7, 1999.96, 2012.3, 2024.2, 2026.47, 2026.99, 2040.8)]
    seasons, quarters = seasons_and_quarters()
    data = {
        'source': 'JPL DE421 through Skyfield; eclipse times also from NASA GSFC and EclipseWise (F. Espenak)',
        'sites': SITES, 'times': times, 'deltaT': [float(x) for x in at(times).delta_t],
        'columns': {'positions': 'ra dec dist(AU), true equator of date, apparent', 'horizontal': 'az alt dist(AU), no refraction',
                    'light': 'illuminated share, magnitude',
                    'rise': 'site body start rise rise_speed set set_speed transit',
                    'lunar': 'kind peak half-durations(min): penumbral partial total', 'solar': 'name lat lon h kind C1 C2 peak C3 C4',
                    'stars': 'site name ra dec [az alt] x3: rotation only, with proper motion, full apparent'},
        'positions': positions(times), 'horizontal': horizontal(times), 'light': light(times),
        'rise': rise_set_transit(starts), 'relative': relative_to_sun(2015, 2036), 'pairs': close_pairs(),
        'seasons': seasons, 'quarters': quarters, 'lunar': lunar_eclipses(), 'nasaLunar': NASA_LUNAR,
        'contactsLunar': CONTACTS_LUNAR, 'solar': solar_eclipses(), 'dallas': DALLAS, 'stars': stars(times[::3])}
    path = os.path.join(HERE, 'bench-ref.json')
    with open(path, 'w') as f:
        json.dump(compact(data), f, separators=(',', ':'))
    print(path, os.path.getsize(path), 'bytes')
    print(data['pairs'], data['solar'], data['lunar'][-8:], sep='\n')
