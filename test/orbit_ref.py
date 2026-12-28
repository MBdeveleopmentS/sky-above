#!/usr/bin/env python3
"""Reference values for orbit.js, from the Python packages sgp4 and skyfield (DE421) and from mpmath.

    python3 test/orbit_ref.py path/to/stellarium/plugins/Satellites/resources/satellites.json

Writes test/orbit-ref.json. Needs: sgp4 skyfield skyfield-data mpmath numpy.
"""
import json
import os
import sys
import warnings

import mpmath
import numpy as np
from sgp4.api import Satrec

warnings.filterwarnings('ignore')
from skyfield import searchlib
from skyfield.api import EarthSatellite, Loader, wgs84
from skyfield.data import mpc
from skyfield_data import get_skyfield_data_path

HERE = os.path.dirname(os.path.abspath(__file__))
load = Loader(get_skyfield_data_path(), expire=False)
eph = load('de421.bsp')
ts = load.timescale(builtin=True)
earth, sun = eph['earth'], eph['sun']

SITES = [('Jerusalem', 31.778, 35.235, 780), ('Quito', -0.18, -78.47, 2850),
         ('Longyearbyen', 78.22, 15.65, 10), ('Sydney', -33.87, 151.21, 50),
         ('Paranal-like, 4000 m', -24.63, -70.40, 4000)]
UNIX = 2440587.5


def utc(ms):
    # Whole days go into the date, so that leap seconds since 1970 are not counted as elapsed time.
    days, rest = np.divmod(np.asarray(ms, dtype=float), 86400000.0)
    return ts.utc(1970, 1, 1 + days, 0, 0, rest / 1000.0)


def to_ms(t):
    """UTC milliseconds of Skyfield times."""
    return [round((d.timestamp()) * 1000, 1) for d in np.atleast_1d(t.utc_datetime())]


def choose(catalogue):
    """A fixed, varied sample: low, sun-synchronous, medium, synchronous, very eccentric."""
    want, seen = [], set()

    def add(test, n):
        for key, s in catalogue.items():
            if n == 0:
                return
            if key in seen:
                continue
            rec = Satrec.twoline2rv(s['tle1'], s['tle2'])
            revs = rec.no_kozai * 1440 / (2 * np.pi)
            if test(s, revs, rec.ecco, np.degrees(rec.inclo)):
                seen.add(key)
                want.append((key, s))
                n -= 1
    add(lambda s, r, e, i: s['name'].startswith('ISS (ZARYA)'), 1)
    add(lambda s, r, e, i: s['name'] in ('HST', 'CSS (TIANHE)'), 2)
    add(lambda s, r, e, i: r > 15 and i > 90, 1)
    add(lambda s, r, e, i: 13 < r < 14.5 and i > 80, 2)
    add(lambda s, r, e, i: 12 < r < 13, 1)
    add(lambda s, r, e, i: 1.9 < r < 2.1 and e < .1, 2)
    add(lambda s, r, e, i: 1.9 < r < 2.1 and e > .6, 2)
    add(lambda s, r, e, i: .99 < r < 1.01 and i < 2, 2)
    add(lambda s, r, e, i: .99 < r < 1.01 and i > 5, 1)
    add(lambda s, r, e, i: 2.2 < r < 11 and e > .4, 2)
    add(lambda s, r, e, i: r < .9, 1)
    return want


def ellipsoid_lit(sat_gcrs, sun_gcrs, t):
    """Is the centre of the Sun visible past the WGS84 ellipsoid? Exact ray test, true equator of date."""
    spin = t.M
    p = np.einsum('ij...,j...->i...', spin, sat_gcrs)
    s = np.einsum('ij...,j...->i...', spin, sun_gcrs)
    k = np.array([1, 1, 1 / (1 - 1 / 298.257223563)]).reshape((3,) + (1,) * (p.ndim - 1))
    p, d = p * k, (s - p) * k
    d = d / np.linalg.norm(d, axis=0)
    along = -(p * d).sum(axis=0)
    miss = np.linalg.norm(p + d * along, axis=0)
    return (along < 0) | (miss > 6378.137)


def satellites(path):
    with open(path) as f:
        catalogue = json.load(f)['satellites']
    out = []
    for index, (key, s) in enumerate(choose(catalogue)):
        l1, l2 = s['tle1'], s['tle2']
        rec = Satrec.twoline2rv(l1, l2)
        sat = EarthSatellite(l1, l2, s['name'], ts)
        epoch_ms = (rec.jdsatepoch - UNIX + rec.jdsatepochF) * 86400000
        entry = {'name': s['name'], 'l1': l1, 'l2': l2, 'sgp4': [], 'look': [], 'shadow': [], 'passes': []}

        for minutes in (0, 10.25, 95.5, 360, 1440, -1440, 4320.75, 20160):
            err, r, v = rec.sgp4_tsince(minutes)
            entry['sgp4'].append([minutes, err, [round(x, 7) for x in r], [round(x, 10) for x in v]])

        name, lat, lon, height = SITES[index % len(SITES)]
        place = wgs84.latlon(lat, lon, elevation_m=height)
        entry['site'] = [lat, lon, height]
        start = int(epoch_ms) + 1000
        for hours in (0, 1.3, 5.7, 11.1, 23.9, 47.3):
            ms = start + int(hours * 3600000)
            t = utc(ms)
            g, topo = sat.at(t), (sat - place).at(t)
            alt, az, dist = topo.altaz()
            _, _, _, _, _, rate = topo.frame_latlon_and_rates(place)
            line = topo.xyz.km
            sun_km = (sun - earth).at(t).xyz.km - g.xyz.km
            phase = np.degrees(np.arccos(np.dot(sun_km, -line) / np.linalg.norm(sun_km) / np.linalg.norm(line)))
            sub = wgs84.geographic_position_of(g)
            entry['look'].append({
                't': ms, 'az': float(az.degrees), 'alt': float(alt.degrees), 'range': float(dist.km),
                'rate': float(rate.km_per_s), 'dir': [float(x) for x in line / np.linalg.norm(line)],
                'phase': float(phase), 'lat': float(sub.latitude.degrees), 'lon': float(sub.longitude.degrees),
                'height': float(sub.elevation.km)})

        # Shadow edges over 24 hours: Skyfield (spherical Earth) and the exact ellipsoid.
        def sphere(t):
            return sat.at(t).is_sunlit(eph)

        def ellipsoid(t):
            return ellipsoid_lit(sat.at(t).xyz.km, (sun - earth).at(t).xyz.km, t)
        t0, t1 = utc(start), utc(start + 86400000)
        for f, label in ((sphere, 'sphere'), (ellipsoid, 'ellipsoid')):
            f.step_days = 0.003
            t, v = searchlib.find_discrete(t0, t1, f, epsilon=0.02 / 86400)
            entry['shadow'].append([label, [[ms, int(b)] for ms, b in zip(to_ms(t), v)] if len(v) else []])

        # Rise, culmination and set at 10 degrees over 24 hours, for each site.
        for name, lat, lon, height in SITES:
            place = wgs84.latlon(lat, lon, elevation_m=height)
            line = sat - place

            # find_events alone overlooks a set and rise between two peaks of a very eccentric orbit,
            # so the crossings come from a scan every 30 seconds.
            def up(t):
                return line.at(t).altaz()[0].degrees > 10
            up.step_days = 30 / 86400
            t, v = searchlib.find_discrete(t0, t1, up, epsilon=0.02 / 86400)
            rows = event_rows(line, t, [0 if x else 2 for x in v])
            t, ev = sat.find_events(place, t0, t1, altitude_degrees=10)
            rows += event_rows(line, t[ev == 1], [1] * int((ev == 1).sum()))
            entry['passes'].append({'site': [lat, lon, height], 'events': rows})
        entry['window'] = [start, start + 86400000]
        out.append(entry)
    return out


def event_rows(line, t, kinds):
    if not len(kinds):
        return []
    a, z, _ = line.at(t).altaz()
    return [[ms, k, float(x), float(y)] for ms, k, x, y in zip(to_ms(t), kinds, a.degrees, z.degrees)]


MU = 0.0002959122082855911
MU_KM3_S2 = MU * 149597870.7 ** 3 / 86400.0 ** 2

BODIES = [
    dict(name='1 Ceres', a=2.7656, e=0.0795, i=10.588, node=80.25, peri=73.3, M=188.7, epoch=2461000.5, H=3.35, G=0.12),
    dict(name='433 Eros', a=1.4583, e=0.2228, i=10.828, node=304.27, peri=178.93, M=310.55, epoch=2461000.5, H=10.38, G=0.46),
    dict(name='1P/Halley', q=0.5871036, e=0.9672769, i=162.24217, node=58.86013, peri=111.86566, tp=2446470.95895, M1=5.5, k1=8),
    dict(name='C/2020 F3', q=0.29468, e=0.99921, i=128.9375, node=61.0104, peri=37.2767, tp=2459034.18),
    dict(name='e = 0.999999', q=0.5, e=0.999999, i=60, node=100, peri=20, tp=2459000.5),
    dict(name='parabola', q=1.2, e=1.0, i=45, node=200, peri=310, tp=2459000.5),
    dict(name='e = 1.000001', q=0.5, e=1.000001, i=60, node=100, peri=20, tp=2459000.5),
    dict(name="1I/'Oumuamua", q=0.25534, e=1.19951, i=122.677, node=24.599, peri=241.703, tp=2458005.99),
    dict(name='2I/Borisov', q=2.00662, e=3.35710, i=44.0535, node=308.1477, peri=209.1236, tp=2458826.05),
]


def exact_helio(el, jd):
    """Ecliptic position by Kepler's equation with 40 digits, one textbook formula per kind of orbit."""
    mp = mpmath.mp
    mp.dps = 40
    f = mpmath.mpf
    e, mu = f(el['e']), f(MU)
    if 'q' in el:
        q, tp = f(el['q']), f(el['tp'])
    else:
        a = f(el['a'])
        q = a * (1 - e)
        tp = f(el['epoch']) - mpmath.radians(f(el['M'])) / mpmath.sqrt(mu / a ** 3)
    dt = f(jd) - tp
    if e == 1:
        w = 3 * mpmath.sqrt(mu / (2 * q ** 3)) * dt / 2
        y = mpmath.cbrt(abs(w) + mpmath.sqrt(w * w + 1))
        s = (y - 1 / y) * mpmath.sign(w)
        x, y = q * (1 - s * s), 2 * q * s
    elif e < 1:
        a = q / (1 - e)
        n = mpmath.sqrt(mu / a ** 3)
        M = n * dt
        M -= 2 * mp.pi * mpmath.nint(M / (2 * mp.pi))
        E = solve(lambda E: E - e * mpmath.sin(E) - M, -mp.pi - 1, mp.pi + 1)
        x, y = a * (mpmath.cos(E) - e), a * mpmath.sqrt(1 - e * e) * mpmath.sin(E)
    else:
        a = q / (e - 1)
        M = mpmath.sqrt(mu / a ** 3) * dt
        F = solve(lambda F: e * mpmath.sinh(F) - F - M, f(-12), f(12))
        x, y = a * (e - mpmath.cosh(F)), a * mpmath.sqrt(e * e - 1) * mpmath.sinh(F)
    w, o, i = (mpmath.radians(f(el[k])) for k in ('peri', 'node', 'i'))
    c, s = mpmath.cos, mpmath.sin
    return [float(v) for v in (
        (c(w) * c(o) - s(w) * s(o) * c(i)) * x + (-s(w) * c(o) - c(w) * s(o) * c(i)) * y,
        (c(w) * s(o) + s(w) * c(o) * c(i)) * x + (-s(w) * s(o) + c(w) * c(o) * c(i)) * y,
        s(w) * s(i) * x + c(w) * s(i) * y)]


def solve(f, lo, hi):
    """Bisection: slow and certain, for an increasing function."""
    for _ in range(140):
        mid = (lo + hi) / 2
        if f(mid) > 0:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2


class Row:
    """The few columns of an MPC comet table that Skyfield reads."""
    def __init__(self, designation, **columns):
        self.designation = designation
        self.__dict__.update(columns)

    def __getitem__(self, key):
        return getattr(self, key)


def small_bodies():
    out = []
    for el in BODIES:
        q = el['q'] if 'q' in el else el['a'] * (1 - el['e'])
        tp = el['tp'] if 'tp' in el else el['epoch'] - np.radians(el['M']) / np.sqrt(MU / el['a'] ** 3)
        row = Row(
            designation=el['name'], eccentricity=el['e'], perihelion_distance_au=q, inclination_degrees=el['i'],
            longitude_of_ascending_node_degrees=el['node'], argument_of_perihelion_degrees=el['peri'],
            perihelion_year=2000, perihelion_month=1, perihelion_day=tp - 2451544.5 + 1)
        orbit = sun + mpc.comet_orbit(row, ts, MU_KM3_S2)
        samples = []
        for days in (-1500, -40, -0.5, 3, 90, 800, 3000):
            jd = np.floor(tp + days) + 0.25
            t = ts.tt_jd(jd)
            if not 2415100 < jd < 2470000:
                continue
            ms = to_ms(t)[0]
            jd = float(utc(ms).tt)
            t = ts.tt_jd(jd)
            seen = earth.at(t).observe(orbit)
            geo = seen.xyz.au
            samples.append({'t': ms, 'jd': jd, 'helio': exact_helio(el, jd - float(seen.light_time)), 'geo': [float(x) for x in geo]})
        out.append({'el': el, 'samples': samples})
    return out


def compact(x):
    """Twelve significant digits are plenty and keep the file small; times are kept whole."""
    if isinstance(x, float):
        return x if abs(x) > 1e6 else float('%.12g' % x)
    if isinstance(x, dict):
        return {k: compact(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [compact(v) for v in x]
    return x


if __name__ == '__main__':
    data = {'source': 'sgp4, skyfield + DE421, mpmath; TLEs from Stellarium', 'satellites': satellites(sys.argv[1]),
            'bodies': small_bodies()}
    path = os.path.join(HERE, 'orbit-ref.json')
    with open(path, 'w') as f:
        json.dump(compact(data), f, separators=(',', ':'))
    print(path, os.path.getsize(path), 'bytes', [s['name'] for s in data['satellites']])
