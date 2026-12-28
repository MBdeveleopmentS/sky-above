/* orbit.js - artificial satellites (SGP4) and small bodies (two-body Kepler).
 *
 * No DOM. Browser global `Orbit`, Node `module.exports`.
 * Load after astronomy.js (global `Astronomy`) and vendor/satellite.min.js (global `satellite`).
 *
 * Units: km, km/s, degrees and Unix milliseconds for satellites; AU for small bodies.
 * Vectors are plain [x, y, z] arrays.
 *
 * Frames
 *   TEME   true equator, mean equinox of date: what SGP4 returns
 *   ECEF   Earth fixed, WGS84. TEME turned by GMST (IAU 1982)
 *   ENU    east, north, up at the observer (up = normal to the ellipsoid)
 *   J2000  mean equator and equinox J2000: the frame of the star catalogue
 *
 * Deliberately left out, with their size: UT1-UTC (at most 0.9 s, 0.4 km), polar motion (15 m),
 * light-time to a satellite (up to 60 m for a low orbit) and refraction. Every altitude in this
 * file is geometric; refraction lifts the image by about 0.5 deg at the horizon and 0.09 deg at 10 deg.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      () => root.Astronomy || require('./astronomy.js'),
      () => root.satellite || require('./vendor/satellite.min.js'));
  } else {
    root.Orbit = factory(() => root.Astronomy, () => root.satellite);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (getAstronomy, getSgp4) {
  'use strict';

  // ---------------------------------------------------------------- constants and small helpers

  const DEG = Math.PI / 180;
  const TAU = 2 * Math.PI;
  const DAY = 86400000;
  const HOUR = 3600000;
  const SECOND = 1000;
  const AU_KM = 149597870.7;
  const C_AU_PER_DAY = 173.1446326846693;
  const GM_SUN = 0.0002959122082855911;    // AU^3/day^2, k = 0.01720209895 squared
  const SUN_RADIUS = 695700;               // km
  const EARTH_A = 6378.137;                // WGS84 equatorial radius, km
  const EARTH_F = 1 / 298.257223563;
  const EARTH_E2 = EARTH_F * (2 - EARTH_F);
  const EARTH_MEAN = 6371.0088;
  const EARTH_SPIN = 7.292115e-5;          // rad/s
  const MU_EARTH = 398600.8;               // km^3/s^2, WGS72 as in SGP4

  const DARK_SUN_ALT = -6;                 // a satellite is worth looking for below this Sun altitude
  const LIT = 0.5;                         // share of the solar disc that counts as "sunlit"

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const length = a => Math.sqrt(dot(a, a));
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const unit = a => scale(a, 1 / length(a));
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const wrap360 = d => ((d % 360) + 360) % 360;
  const wrap180 = d => wrap360(d + 180) - 180;

  /** Angle between two vectors, radians. The atan2 form keeps its precision near 0 and 180 degrees. */
  function angle(a, b) {
    const cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    return Math.atan2(length(cross), dot(a, b));
  }

  /** Turn a vector about the z axis: the coordinates seen from axes turned by `theta`. */
  function turnZ(v, theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return [c * v[0] + s * v[1], c * v[1] - s * v[0], v[2]];
  }

  /** Astronomy Engine matrices are stored by column: result[i] = sum rot[j][i] * v[j]. */
  function rotate(matrix, v) {
    const m = matrix.rot;
    return [0, 1, 2].map(i => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);
  }

  /** Greenwich mean sidereal time, IAU 1982 (the one that belongs to TEME), radians. UTC stands in for UT1. */
  const gmst = ms => getSgp4().gstime(2440587.5 + ms / DAY);

  const astroTime = ms => getAstronomy().MakeTime(new Date(ms));

  // ---------------------------------------------------------------- slowly changing quantities, cached hourly

  const hourCache = new Map();

  /** Precession-nutation matrix, equation of the equinoxes and Sun position (TEME, km) at a whole hour. */
  function hourly(index) {
    let entry = hourCache.get(index);
    if (!entry) {
      const A = getAstronomy();
      const ms = index * HOUR;
      const time = astroTime(ms);
      const toDate = A.Rotation_EQJ_EQD(time);
      const equinoxes = wrap180(A.SiderealTime(time) * 15 - gmst(ms) / DEG) * DEG;   // apparent minus mean
      const sun = A.GeoVector('Sun', time, true);
      const sunOfDate = rotate(toDate, [sun.x, sun.y, sun.z]);
      entry = {
        toJ2000: A.InverseRotation(toDate),
        equinoxes,
        sun: scale(turnZ(sunOfDate, equinoxes), AU_KM)
      };
      if (hourCache.size > 2000) hourCache.clear();
      hourCache.set(index, entry);
    }
    return entry;
  }

  /** Sun in TEME, km. Linear between whole hours: the error is below 0.1 arcsecond. */
  function sunTeme(ms) {
    const index = Math.floor(ms / HOUR);
    const a = hourly(index).sun, b = hourly(index + 1).sun;
    const k = ms / HOUR - index;
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }

  function temeToJ2000(v, ms) {
    const h = hourly(Math.round(ms / HOUR));
    // True right ascension = TEME right ascension + equation of the equinoxes.
    return rotate(h.toJ2000, turnZ(v, -h.equinoxes));
  }

  // ---------------------------------------------------------------- reading element sets

  function checksum(line) {
    let sum = 0;
    for (let i = 0; i < 68; i++) {
      const c = line[i];
      if (c >= '0' && c <= '9') sum += +c;
      else if (c === '-') sum += 1;
    }
    return sum % 10;
  }

  /** Catalogue number, including Alpha-5 (A0000 = 100000; the letters I and O are skipped). */
  function catalogueNumber(text) {
    const t = text.trim();
    if (/^\d{1,5}$/.test(t)) return +t;
    if (!/^[A-HJ-NP-Z]\d{4}$/.test(t)) return NaN;
    return ('ABCDEFGHJKLMNPQRSTUVWXYZ'.indexOf(t[0]) + 10) * 10000 + +t.slice(1);
  }

  const numberField = text => /^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/.test(text) ? +text : NaN;

  /** "12345-3" with an assumed leading decimal point, as in the B* field. */
  function assumedPoint(text) {
    const t = text.trim();
    if (t === '') return 0;
    const m = /^([+-]?)\.?(\d+)([+-]\d)$/.exec(t);
    return m ? +(m[1] + '0.' + m[2] + 'e' + m[3]) : NaN;
  }

  /** "98067A  " -> "1998-067A". */
  function internationalDesignator(text) {
    const m = /^(\d\d)(\d{3})([A-Z]{1,3})\s*$/.exec(text);
    return m ? (+m[1] < 57 ? '20' : '19') + m[1] + '-' + m[2] + m[3] : text.trim();
  }

  /** What is wrong with a set of mean elements, or '' when all are in range. */
  function rangeProblem(m) {
    const within = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
    if (!Number.isInteger(m.norad) || m.norad < 0) return 'catalogue number';
    if (!Number.isFinite(m.epoch)) return 'epoch';
    if (!within(m.inclination, 0, 180)) return 'inclination';
    if (!within(m.node, 0, 360)) return 'node';
    if (!(m.eccentricity >= 0 && m.eccentricity < 1)) return 'eccentricity';
    if (!within(m.perigee, 0, 360)) return 'argument of perigee';
    if (!within(m.anomaly, 0, 360)) return 'mean anomaly';
    if (!(m.motion > 0.05 && m.motion < 18)) return 'mean motion';
    if (!Number.isFinite(m.drag)) return 'drag term';
    return '';
  }

  /** Marks the set ok when its elements are in range and SGP4 accepts them; otherwise records why not. */
  function accept(sat, elements) {
    const problem = rangeProblem(elements);
    if (problem) { sat.reason = problem; return sat; }
    sat.ok = true;
    if (!record(sat)) { sat.ok = false; sat.reason = 'SGP4 rejects these elements'; }
    return sat;
  }

  function readTlePair(name, l1, l2) {
    const sat = { name: name || '', norad: NaN, intl: '', l1, l2, epoch: NaN, ok: false };
    const fail = reason => { sat.reason = reason; return sat; };
    if (!/^1 .{66}\d$/.test(l1)) return fail('line 1 format');
    if (!/^2 .{66}\d$/.test(l2)) return fail('line 2 format');
    sat.norad = catalogueNumber(l1.slice(2, 7));
    sat.intl = internationalDesignator(l1.slice(9, 17));
    if (!sat.name && Number.isFinite(sat.norad)) sat.name = 'NORAD ' + sat.norad;

    const yy = numberField(l1.slice(18, 20)), day = numberField(l1.slice(20, 32));
    if (yy >= 0 && day >= 1 && day < 367) sat.epoch = Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (day - 1) * DAY;

    if (checksum(l1) !== +l1[68]) return fail('line 1 checksum');
    if (checksum(l2) !== +l2[68]) return fail('line 2 checksum');
    if (l1.slice(2, 7) !== l2.slice(2, 7)) return fail('lines belong to different objects');
    const eccentricity = l2.slice(26, 33).replace(/ /g, '0');
    return accept(sat, {
      norad: sat.norad, epoch: sat.epoch,
      inclination: numberField(l2.slice(8, 16)),
      node: numberField(l2.slice(17, 25)),
      eccentricity: /^\d{7}$/.test(eccentricity) ? +('0.' + eccentricity) : NaN,
      perigee: numberField(l2.slice(34, 42)),
      anomaly: numberField(l2.slice(43, 51)),
      motion: numberField(l2.slice(52, 63)),
      drag: assumedPoint(l1.slice(53, 61))
    });
  }

  /**
   * Two-line or three-line element sets, in any mix. A broken set stays in the list with ok:false and
   * `reason`, so the caller can say how many were rejected.
   */
  function parseTLE(text) {
    const lines = String(text).split(/\r\n|\r|\n/).map(s => s.replace(/\s+$/, '')).filter(Boolean);
    const isFirst = s => /^1 [ \dA-Z]{5}[A-Z ] /.test(s);
    const isSecond = s => /^2 [ \dA-Z]{5} /.test(s);
    const out = [];
    let name = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isFirst(line) && i + 1 < lines.length && isSecond(lines[i + 1])) {
        out.push(readTlePair(name, line, lines[++i]));
        name = '';
      } else if (isFirst(line) || isSecond(line)) {
        out.push({
          name, norad: NaN, intl: '', l1: isFirst(line) ? line : '', l2: isSecond(line) ? line : '',
          epoch: NaN, ok: false, reason: 'the other line is missing'
        });
        name = '';
      } else {
        name = line.replace(/^0 /, '').trim();
      }
    }
    return out;
  }

  /** "2026-06-24T03:44:04.640064" (UTC) to milliseconds, keeping the microseconds. */
  function parseEpoch(text) {
    const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(\.\d+)?Z?$/.exec(String(text).trim());
    return m ? Date.parse(m[1] + 'T' + m[2] + 'Z') + (m[3] ? +m[3] * 1000 : 0) : NaN;
  }

  /** OMM as JSON (CelesTrak FORMAT=json, Space-Track): text, one object or an array. l1 and l2 stay empty. */
  function parseOMM(json) {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    return (Array.isArray(data) ? data : [data]).map(o => {
      const num = key => (o[key] === undefined || o[key] === null || o[key] === '') ? NaN : Number(o[key]);
      const sat = {
        name: String(o.OBJECT_NAME || ''), norad: num('NORAD_CAT_ID'), intl: String(o.OBJECT_ID || ''),
        l1: '', l2: '', epoch: parseEpoch(o.EPOCH), ok: false, omm: o
      };
      return accept(sat, {
        norad: sat.norad, epoch: sat.epoch,
        inclination: num('INCLINATION'), node: num('RA_OF_ASC_NODE'), eccentricity: num('ECCENTRICITY'),
        perigee: num('ARG_OF_PERICENTER'), anomaly: num('MEAN_ANOMALY'), motion: num('MEAN_MOTION'),
        drag: num('BSTAR')
      });
    });
  }

  // ---------------------------------------------------------------- SGP4

  const records = new WeakMap();   // element set -> SGP4 record. Kept outside so sets stay plain JSON.

  function record(sat) {
    if (!sat.ok) return null;
    let rec = records.get(sat);
    if (rec === undefined) {
      const S = getSgp4();
      try {
        rec = sat.omm ? S.json2satrec(ommForSgp4(sat)) : S.twoline2satrec(sat.l1, sat.l2);
        if (rec.error) rec = null;
      } catch (e) { rec = null; }
      records.set(sat, rec);
    }
    return rec;
  }

  // The library reads EPOCH with Date, which wants at most milliseconds. This only seeds the slow
  // lunisolar terms; the time since epoch below uses the full precision.
  const ommForSgp4 = sat => Object.assign({}, sat.omm, { EPOCH: new Date(sat.epoch).toISOString() });

  /** Position (km) and velocity (km/s) in TEME, or {err}. */
  function propagate(sat, ms) {
    const rec = record(sat);
    if (!rec) return { err: sat.reason || 'invalid elements' };
    const pv = getSgp4().sgp4(rec, (ms - sat.epoch) / 60000);
    if (!pv || !pv.position) return { err: rec.error === 6 ? 'decayed' : 'SGP4 error ' + rec.error };
    const p = [pv.position.x, pv.position.y, pv.position.z];
    const r = length(p);
    if (!Number.isFinite(r)) return { err: 'SGP4 error' };
    if (r < EARTH_MEAN + 80) return { err: 'decayed' };
    return { p, v: [pv.velocity.x, pv.velocity.y, pv.velocity.z], err: null };
  }

  /** Mean orbit size from the elements: semi-major axis (km), eccentricity, mean motion (rad/s). */
  function size(rec) {
    const motion = rec.no / 60;
    return { a: Math.cbrt(MU_EARTH / (motion * motion)), e: rec.ecco, motion };
  }

  /** Geodetic latitude, longitude (degrees) and height (km) on WGS84. */
  function geodetic(ecef) {
    const [x, y, z] = ecef;
    const rho = Math.hypot(x, y);
    let lat = Math.atan2(z, rho * (1 - EARTH_E2));
    for (let i = 0; i < 6; i++) {
      const s = Math.sin(lat);
      const n = EARTH_A / Math.sqrt(1 - EARTH_E2 * s * s);
      lat = Math.atan2(z + EARTH_E2 * n * s, rho);
    }
    const s = Math.sin(lat);
    const alt = rho * Math.cos(lat) + z * s - EARTH_A * Math.sqrt(1 - EARTH_E2 * s * s);
    return { lat: lat / DEG, lon: Math.atan2(y, x) / DEG, alt };
  }

  function state(sat, ms) {
    const rec = record(sat);
    const period = rec ? TAU / rec.no : NaN;
    const s = propagate(sat, ms);
    if (s.err) return { teme: null, vel: null, lat: NaN, lon: NaN, alt: NaN, speed: NaN, period, err: s.err };
    const g = geodetic(turnZ(s.p, gmst(ms)));
    return { teme: s.p, vel: s.v, lat: g.lat, lon: g.lon, alt: g.alt, speed: length(s.v), period, err: null };
  }

  // ---------------------------------------------------------------- observer geometry

  /** Fixed part of the observer: position (km) and local axes in ECEF. obs.alt is metres above the ellipsoid. */
  function site(obs) {
    const lat = obs.lat * DEG, lon = obs.lon * DEG, h = (obs.alt || 0) / 1000;
    const sl = Math.sin(lat), cl = Math.cos(lat), so = Math.sin(lon), co = Math.cos(lon);
    const n = EARTH_A / Math.sqrt(1 - EARTH_E2 * sl * sl);
    return {
      p: [(n + h) * cl * co, (n + h) * cl * so, (n * (1 - EARTH_E2) + h) * sl],
      e: [-so, co, 0],
      n: [-sl * co, -sl * so, cl],
      u: [cl * co, cl * so, sl]
    };
  }

  /** East, north, up components (km) of a TEME position seen from the site. */
  function toEnu(place, teme, ms) {
    const d = sub(turnZ(teme, gmst(ms)), place.p);
    return [dot(d, place.e), dot(d, place.n), dot(d, place.u)];
  }

  const altitudeOf = enu => Math.asin(clamp(enu[2] / length(enu), -1, 1)) / DEG;
  const azimuthOf = enu => wrap360(Math.atan2(enu[0], enu[1]) / DEG);
  const sunAltitude = (place, ms) => altitudeOf(toEnu(place, sunTeme(ms), ms));

  // ---------------------------------------------------------------- light

  /**
   * Share of the solar disc that is not behind the Earth, 0..1 (umbra, penumbra, full sun).
   * The flattening is handled by stretching the polar axis until the Earth is a sphere. Atmospheric
   * refraction, which reddens the light and blurs the real entry into shadow by some seconds, is not modelled.
   */
  function sunlight(teme, sun) {
    const stretch = 1 / (1 - EARTH_F);
    const p = [teme[0], teme[1], teme[2] * stretch];
    const toSun = sub([sun[0], sun[1], sun[2] * stretch], p);
    const r = length(p);
    if (r <= EARTH_A) return 0;
    return 1 - discOverlap(Math.asin(SUN_RADIUS / length(toSun)), Math.asin(EARTH_A / r), angle(scale(p, -1), toSun));
  }

  /** Share of a disc of radius a hidden by a disc of radius b, centres `gap` apart. */
  function discOverlap(a, b, gap) {
    if (gap >= a + b) return 0;
    if (gap <= b - a) return 1;
    if (gap <= a - b) return (b * b) / (a * a);
    const x = (gap * gap + a * a - b * b) / (2 * gap);
    const y = Math.sqrt(Math.max(0, a * a - x * x));
    const area = a * a * Math.acos(clamp(x / a, -1, 1)) + b * b * Math.acos(clamp((gap - x) / b, -1, 1)) - gap * y;
    return clamp(area / (Math.PI * a * a), 0, 1);
  }

  /**
   * Estimated visual magnitude. `std` is the usual standard magnitude: 1000 km away, half lit (phase 90 deg).
   * The body is treated as a diffuse sphere. Real satellites are not spheres: expect errors of 1 to 2
   * magnitudes, and more in a flare. Range in km, phase in radians, sun as the lit share of the solar disc.
   */
  function magnitude(std, range, phase, sun) {
    if (!Number.isFinite(std) || !(sun > 0)) return null;
    const lit = Math.sin(phase) + (Math.PI - phase) * Math.cos(phase);
    return std + 5 * Math.log10(range / 1000) - 2.5 * Math.log10(Math.max(lit, 1e-6)) - 2.5 * Math.log10(sun);
  }

  /** Everything about the direction to a satellite. `mag` is null when it is dark or sat.stdMag is not set. */
  function look(sat, ms, obs) {
    const s = propagate(sat, ms);
    if (s.err) return { err: s.err };
    const place = site(obs);
    const enu = toEnu(place, s.p, ms);
    const range = length(enu);
    const sunAt = sunTeme(ms);
    const lit = sunlight(s.p, sunAt);

    // The observer in TEME, moving with the ground.
    const o = turnZ(place.p, -gmst(ms));
    const line = sub(s.p, o);
    const relative = sub(s.v, [-EARTH_SPIN * o[1], EARTH_SPIN * o[0], 0]);
    const phase = angle(sub(sunAt, s.p), scale(line, -1));
    return {
      az: azimuthOf(enu), alt: altitudeOf(enu), range,
      rate: dot(line, relative) / range,
      enu: scale(enu, 1 / range),
      j2000: unit(temeToJ2000(line, ms)),
      sun: lit, phase: phase / DEG,
      mag: magnitude(sat.stdMag, range, phase, lit),
      err: null
    };
  }

  // ---------------------------------------------------------------- searching in time

  /** Time in [a, b] where f changes sign, to `tol` ms: false position, with a bisection every third step. */
  function root(f, a, b, fa, fb, tol) {
    for (let i = 0; i < 60 && b - a > tol; i++) {
      const guard = (b - a) * 0.02;
      const t = i % 3 === 2 ? (a + b) / 2 : clamp(a + (b - a) * (fa / (fa - fb)), a + guard, b - guard);
      const ft = f(t);
      if ((ft > 0) === (fa > 0)) { a = t; fa = ft; } else { b = t; fb = ft; }
    }
    return (a + b) / 2;
  }

  const GOLDEN = (Math.sqrt(5) - 1) / 2;

  /** Golden section search for the maximum of f between a and b. */
  function maximum(f, a, b, tol) {
    let c = b - GOLDEN * (b - a), d = a + GOLDEN * (b - a);
    let fc = f(c), fd = f(d);
    while (b - a > tol) {
      if (fc > fd) { b = d; d = c; fd = fc; c = b - GOLDEN * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + GOLDEN * (b - a); fd = f(d); }
    }
    return (a + b) / 2;
  }

  /**
   * The parts of [t0, t1] where test(t) > 0, as [[from, to], ...]: sampling every `step`, then root finding.
   */
  function stretches(test, t0, t1, step) {
    const out = [];
    const n = Math.max(1, Math.ceil((t1 - t0) / step));
    let t = t0, v = test(t0);
    let start = v > 0 ? t0 : null;
    for (let i = 1; i <= n; i++) {
      const u = t0 + (t1 - t0) * i / n;
      const w = test(u);
      if ((v > 0) !== (w > 0)) {
        const at = root(test, t, u, v, w, 20);
        if (w > 0) start = at; else { out.push([start, at]); start = null; }
      }
      t = u; v = w;
    }
    if (start !== null && t1 > start) out.push([start, t1]);
    return out;
  }

  /** Common parts of two sorted lists of [from, to]. */
  function intersect(a, b) {
    const out = [];
    for (const [p, q] of a) {
      for (const [r, s] of b) {
        const from = Math.max(p, r), to = Math.min(q, s);
        if (to > from) out.push([from, to]);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- passes

  /**
   * Passes above minAlt (geometric altitude) between t0 and t1.
   *
   * rise and set are the crossings of minAlt. When the satellite is already up at t0, or still up at t1,
   * they are cut at the window and `clipped` says 'start', 'end' or 'both'.
   * `horizon(az)` gives the altitude of the obstacles; a pass that never clears it is left out.
   * lit: when it can be seen - sunlit, Sun below -6 deg for the observer, clear of minAlt and the horizon.
   * kind: "visible" if there is a lit stretch, "shadow" if the sky was dark but the satellite was not lit,
   *       otherwise "daylight".
   * enterShadow, exitShadow: when half the Sun is covered; null if it does not happen during the pass.
   * mag: brightest estimate during the lit stretches, from options.stdMag or sat.stdMag; null without one.
   */
  function passes(sat, obs, t0, t1, options) {
    const opt = options || {};
    const minAlt = Number.isFinite(opt.minAlt) ? opt.minAlt : 10;
    const std = Number.isFinite(opt.stdMag) ? opt.stdMag : sat.stdMag;
    const rec = record(sat);
    if (!rec || !(t1 > t0)) return [];

    const place = site(obs);
    const enuAt = t => { const s = propagate(sat, t); return s.err ? null : toEnu(place, s.p, t); };
    const above = t => { const enu = enuAt(t); return (enu ? altitudeOf(enu) : -90) - minAlt; };

    // One step is ten degrees of motion at perigee: about 2.6 minutes in a low orbit.
    const orbit = size(rec);
    const perigeeRate = orbit.motion * Math.sqrt(1 - orbit.e * orbit.e) / Math.pow(1 - orbit.e, 2);   // rad/s
    const step = clamp(10 * DEG / perigeeRate, 60, 900) * SECOND;

    // A peak between samples is worth refining only if the satellite can come over the horizon within a step.
    const horizonArc = Math.acos(clamp(EARTH_A * 0.99 / (orbit.a * (1 + orbit.e) * 1.01), 0, 1));
    const reach = Math.cos(Math.min(Math.PI, horizonArc + 12 * DEG + EARTH_SPIN * step / SECOND));

    const marks = [];
    const placeUnit = unit(place.p);
    const count = Math.max(2, Math.ceil((t1 - t0) / step));
    for (let i = 0; i <= count; i++) {
      const t = t0 + (t1 - t0) * i / count;
      const s = propagate(sat, t);
      if (s.err) { marks.push({ t, v: -90, near: false }); continue; }
      const q = turnZ(s.p, gmst(t));
      const d = sub(q, place.p);
      marks.push({
        t, v: Math.asin(clamp(dot(d, place.u) / length(d), -1, 1)) / DEG - minAlt,
        near: dot(q, placeUnit) / length(q) > reach
      });
    }

    // Add the true maxima, and minima close to the limit, so that no short pass or short dip is lost.
    for (let i = 0; i <= count; i++) {
      const s = marks[i], before = marks[i - 1], after = marks[i + 1];
      if (!s.near) continue;
      const isMax = (i === 0 || s.v >= before.v) && (i === count || s.v > after.v);
      const isMin = i > 0 && i < count && s.v <= before.v && s.v < after.v && s.v > 0 && s.v < 8;
      if (!isMax && !isMin) continue;
      const t = maximum(isMax ? above : x => -above(x), i ? before.t : s.t, i < count ? after.t : s.t, 20);
      marks.push({ t, v: above(t) });
    }
    marks.sort((a, b) => a.t - b.t);

    const out = [];
    let start = marks[0].v > 0 ? marks[0].t : null;
    for (let i = 1; i < marks.length; i++) {
      const a = marks[i - 1], b = marks[i];
      if ((a.v > 0) === (b.v > 0)) continue;
      const at = root(above, a.t, b.t, a.v, b.v, 5);
      if (b.v > 0) start = at;
      else { addPass(start, at); start = null; }
    }
    if (start !== null) addPass(start, t1);
    return out;

    function point(t) {
      const enu = enuAt(t);
      if (!enu) return { t, az: NaN, alt: NaN, range: NaN };
      return { t, az: azimuthOf(enu), alt: altitudeOf(enu), range: length(enu) };
    }

    function addPass(from, to) {
      if (to - from < 50) return;
      const top = marks.filter(m => m.t > from && m.t < to)
        .concat({ t: from, v: above(from) }, { t: to, v: above(to) })
        .reduce((best, m) => m.v > best.v ? m : best);
      const fine = clamp((to - from) / 40, 5 * SECOND, 300 * SECOND);

      let clear = [[from, to]];
      if (opt.horizon) {
        const clearance = t => {
          const enu = enuAt(t);
          return enu ? altitudeOf(enu) - opt.horizon(azimuthOf(enu)) : -1;
        };
        // A third of a degree of motion at perigee: 5 seconds in a low orbit.
        clear = stretches(clearance, from, to, Math.max(step / 30, (to - from) / 1000));
        if (!clear.length) return;
      }

      const light = t => { const s = propagate(sat, t); return s.err ? -1 : sunlight(s.p, sunTeme(t)) - LIT; };
      const sunny = stretches(light, from, to, fine);
      const night = stretches(t => DARK_SUN_ALT - sunAltitude(place, t), from, to, 600 * SECOND);
      const darkAndClear = intersect(clear, night);
      const seen = intersect(darkAndClear, sunny).filter(([a, b]) => b - a >= SECOND);

      const inside = t => t - from > 50 && to - t > 50;
      const enter = sunny.map(s => s[1]).find(inside);
      const exit = sunny.map(s => s[0]).find(inside);
      const atStart = from <= t0, atEnd = to >= t1;
      const rise = point(from), set = point(to);
      out.push({
        kind: seen.length ? 'visible' : darkAndClear.length ? 'shadow' : 'daylight',
        rise: { t: from, az: rise.az }, peak: point(top.t), set: { t: to, az: set.az },
        lit: seen.map(([a, b]) => {
          const p = point(a), q = point(b);
          return { t0: a, t1: b, az0: p.az, alt0: p.alt, az1: q.az, alt1: q.alt };
        }),
        enterShadow: enter === undefined ? null : enter,
        exitShadow: exit === undefined ? null : exit,
        mag: brightest(seen),
        sunAlt: sunAltitude(place, top.t),
        clear: clear.map(([a, b]) => ({ t0: a, t1: b })),
        clipped: atStart && atEnd ? 'both' : atStart ? 'start' : atEnd ? 'end' : null
      });
    }

    function brightest(seen) {
      if (!Number.isFinite(std)) return null;
      let best = null;
      for (const [a, b] of seen) {
        const n = clamp(Math.ceil((b - a) / (10 * SECOND)), 1, 120);
        for (let i = 0; i <= n; i++) {
          const t = a + (b - a) * i / n;
          const s = propagate(sat, t);
          if (s.err) continue;
          const sun = sunTeme(t);
          const line = sub(s.p, turnZ(place.p, -gmst(t)));
          const m = magnitude(std, length(line), angle(sub(sun, s.p), scale(line, -1)), sunlight(s.p, sun));
          if (m !== null && (best === null || m < best)) best = m;
        }
      }
      return best;
    }
  }

  // ---------------------------------------------------------------- maps and trust

  /** Ground track, one point every `step` ms. Stops where the orbit does. */
  function track(sat, t0, t1, step) {
    const out = [];
    for (let t = t0; t <= t1 && step > 0; t += step) {
      const s = state(sat, t);
      if (s.err) break;
      out.push({ t, lat: s.lat, lon: s.lon, alt: s.alt });
    }
    return out;
  }

  /** Radius of the area that has a satellite `alt` km up above its horizon, in degrees of arc on the ground. */
  function footprint(alt) {
    return alt > 0 ? Math.acos(EARTH_MEAN / (EARTH_MEAN + alt)) / DEG : 0;
  }

  /**
   * How far the elements can be trusted at a moment. The limits are rules of thumb: drag makes low orbits
   * unpredictable within days, high orbits stay good for weeks. A manoeuvre breaks any of them at once.
   */
  function reliability(sat, ms) {
    const days = (ms - sat.epoch) / DAY;
    const answer = (level, he, en) => ({ days, level, he, en });
    const rec = record(sat);
    if (!rec) return answer('invalid', 'נתוני המסלול פגומים', 'The orbital data is damaged');
    if (propagate(sat, ms).err) {
      return answer('invalid', 'אין פתרון למסלול במועד הזה. ייתכן שהלוויין כבר נשרף באטמוספרה',
        'The orbit has no solution for this date. The satellite may have re-entered');
    }
    const orbit = size(rec);
    const perigee = orbit.a * (1 - orbit.e) - EARTH_A;
    const [good, fair, limit] = perigee < 350 ? [1, 3, 10] : perigee < 700 ? [3, 10, 30]
      : perigee < 2000 ? [7, 21, 60] : [14, 45, 120];
    const age = Math.abs(days), n = Math.round(age);
    const he = 'נתוני המסלול ' + (n < 1 ? 'מהיממה הזאת' : (days < 0 ? 'מאוחרים מהמועד ב' : 'נמדדו לפני ')
      + (n === 1 ? 'יום' : n === 2 ? 'יומיים' : (days < 0 ? '-' : '') + n + (n <= 10 ? ' ימים' : ' יום')));
    const en = n < 1 ? 'Orbital data from within a day' : 'Orbital data ' + n + (n === 1 ? ' day ' : ' days ')
      + (days < 0 ? 'newer than this date' : 'old');
    if (age <= good) return answer('high', he, en);
    if (age <= fair) return answer('approx', he + '. הזמנים מקורבים', en + '. Times are approximate');
    if (age <= limit) return answer('poor', he + '. ייתכנו טעויות של דקות', en + '. Times may be minutes off');
    return answer('invalid', he + '. הם רחוקים מדי לחיזוי', en + '. Too far away for a prediction');
  }

  // ---------------------------------------------------------------- small bodies

  /**
   * Stumpff functions c2(z) = (1 - cos sqrt z)/z and c3(z) = (sqrt z - sin sqrt z)/sqrt z^3,
   * continued to z <= 0. The series takes over near zero, where the closed forms lose digits.
   */
  function stumpff(z) {
    if (Math.abs(z) < 0.5) {
      let c2 = 0, c3 = 0, a = 1 / 2, b = 1 / 6;
      for (let k = 1; k < 12; k++) {
        c2 += a; c3 += b;
        a *= -z / ((2 * k + 1) * (2 * k + 2));
        b *= -z / ((2 * k + 2) * (2 * k + 3));
      }
      return [c2, c3];
    }
    const s = Math.sqrt(Math.abs(z));
    if (z > 0) return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * z)];
    return [(1 - Math.cosh(s)) / z, (s - Math.sinh(s)) / (s * z)];
  }

  /**
   * Position in the orbital plane (x towards perihelion, AU), `days` after perihelion.
   * One formula for ellipse, parabola and hyperbola: Kepler's equation in universal variables, counted
   * from perihelion:  k dt = q s + e s^3 c3(a s^2),  r = q + e s^2 c2(a s^2),  a = (1 - e)/q.
   */
  function planePosition(q, e, days) {
    const alpha = (1 - e) / q;
    let hi = Infinity;
    if (e < 1) {
      const period = TAU / Math.sqrt(GM_SUN * alpha * alpha * alpha);
      days -= period * Math.round(days / period);
      hi = Math.PI / Math.sqrt(alpha) * (1 + 1e-12);
    }
    const target = Math.sqrt(GM_SUN) * Math.abs(days);
    let lo = 0;
    let s = Math.min(target / q, Math.cbrt(6 * target / Math.max(e, 0.1)), hi);
    for (let i = 0; i < 100; i++) {
      const [c2, c3] = stumpff(alpha * s * s);
      const f = q * s + e * s * s * s * c3 - target;
      if (f > 0) hi = s; else lo = s;
      let next = s - f / (q + e * s * s * c2);
      if (!(next >= lo && next <= hi)) next = Number.isFinite(hi) ? (lo + hi) / 2 : 2 * s;
      const done = Math.abs(next - s) <= 1e-15 * Math.max(1, s);
      s = next;
      if (done) break;
    }
    const [c2, c3] = stumpff(alpha * s * s);
    const x = q - s * s * c2;
    const y = Math.sqrt((1 + e) / q) * (q * s - (1 - e) * s * s * s * c3);
    return [x, days < 0 ? -y : y];
  }

  const OBLIQUITY = 84381.448 / 3600 * DEG;   // IAU 1976, the convention of MPC and JPL elements

  function eclipticToEquator(v) {
    const c = Math.cos(OBLIQUITY), s = Math.sin(OBLIQUITY);
    return [v[0], c * v[1] - s * v[2], s * v[1] + c * v[2]];
  }

  /** Perihelion form {e, q, tp} of the elements, from {q, e, tp} or {a, e, M, epoch}; null if unusable. */
  function perihelionForm(el) {
    const e = el.e;
    if (!(e >= 0)) return null;
    if (el.q > 0 && Number.isFinite(el.tp)) return { e, q: el.q, tp: el.tp };
    if (Number.isFinite(el.a) && Number.isFinite(el.M) && Number.isFinite(el.epoch) && e !== 1) {
      const q = el.a * (1 - e);                             // a is negative for a hyperbola
      const motion = Math.sqrt(GM_SUN / Math.pow(Math.abs(el.a), 3)) / DEG;
      return q > 0 ? { e, q, tp: el.epoch - (e < 1 ? wrap180(el.M) : el.M) / motion } : null;
    }
    return null;
  }

  /** Heliocentric position, ecliptic J2000, AU, at Julian day TT. */
  function heliocentric(el, orbit, jd) {
    const [x, y] = planePosition(orbit.q, orbit.e, jd - orbit.tp);
    const w = el.peri * DEG, o = el.node * DEG, i = el.i * DEG;
    const cw = Math.cos(w), sw = Math.sin(w), co = Math.cos(o), so = Math.sin(o), ci = Math.cos(i), si = Math.sin(i);
    return [
      (cw * co - sw * so * ci) * x + (-sw * co - cw * so * ci) * y,
      (cw * so + sw * co * ci) * x + (-sw * so + cw * co * ci) * y,
      sw * si * x + cw * si * y
    ];
  }

  /** IAU H-G magnitude of an asteroid (Bowell et al. 1989, short form). Phase in radians. */
  function asteroidMagnitude(H, G, r, delta, phase) {
    const t = Math.tan(phase / 2);
    const phi1 = Math.exp(-3.33 * Math.pow(t, 0.63)), phi2 = Math.exp(-1.87 * Math.pow(t, 1.22));
    return H + 5 * Math.log10(r * delta) - 2.5 * Math.log10((1 - G) * phi1 + G * phi2);
  }

  /**
   * Asteroid or comet on an unperturbed orbit.
   *
   * el: {name, e, i, node, peri} with {q, tp} or {a, M, epoch}, and {H, G} for an asteroid or {M1, k1} for a
   * comet: m = M1 + 5 log(delta) + k1 log(r), the JPL convention. An MPC slope of 4 is k1 = 10.
   *
   * j2000 is astrometric: corrected for light-time, not for aberration, like a star catalogue position.
   * Planets pull real bodies off this path. `age` (days from el.epoch, or from perihelion when the elements
   * carry no epoch) tells the caller how far the elements are being stretched.
   */
  function minor(el, ms) {
    const orbit = perihelionForm(el);
    if (!orbit || ![el.i, el.node, el.peri].every(Number.isFinite)) return { err: 'invalid elements' };
    const time = astroTime(ms);
    const jd = 2451545 + time.tt;
    const earth = getAstronomy().HelioVector('Earth', time);
    const home = [earth.x, earth.y, earth.z];

    let helio, equatorial, geo, delta = 0;
    for (let i = 0; i < 4; i++) {
      helio = heliocentric(el, orbit, jd - delta / C_AU_PER_DAY);
      equatorial = eclipticToEquator(helio);
      geo = sub(equatorial, home);
      delta = length(geo);
    }
    const r = length(equatorial);
    const phase = angle(equatorial, geo);
    let mag = null;
    if (Number.isFinite(el.H)) mag = asteroidMagnitude(el.H, Number.isFinite(el.G) ? el.G : 0.15, r, delta, phase);
    else if (Number.isFinite(el.M1)) mag = el.M1 + 5 * Math.log10(delta) + (Number.isFinite(el.k1) ? el.k1 : 10) * Math.log10(r);
    return {
      helio, j2000: geo, r, delta, phase: phase / DEG, mag,
      elong: angle(geo, scale(home, -1)) / DEG,
      tail: scale(equatorial, 1 / r),
      age: jd - (Number.isFinite(el.epoch) ? el.epoch : orbit.tp),
      err: null
    };
  }

  // ---------------------------------------------------------------- Delta T

  /*
   * TT - UT1 in seconds. Astronomy Engine uses the Espenak-Meeus formula of 2006, which expected the Earth to
   * slow down more than it did: 75 s for 2026 where 69 s is right. Handing this function to
   * Astronomy.SetDeltaTFunction removes that error from eclipse times and the Moon.
   * Values at the start of every second year, from Skyfield's built-in table: IERS measurements, then a long-term
   * model, so the years ahead are a forecast.
   */
  const DELTA_T_START = 1890, DELTA_T_STEP = 2;
  const DELTA_T = [
    -3.88, -4.37, -4.93, -4.87, -3.86, -1.98, 0.62, 3.51, 6.24, 8.7, 11.14, 13.75,
    16.32, 18.52, 20.25, 21.62, 22.69, 23.49, 24.02, 24.32, 24.42, 24.38, 24.24, 24.08,
    24.06, 24.43, 25.35, 26.51, 27.51, 28.24, 28.93, 29.7, 30.2, 30.76, 32.03, 33.07,
    33.62, 34.44, 35.95, 37.96, 39.93, 42.15, 44.48, 46.46, 48.53, 50.54, 52.17, 53.79,
    54.87, 55.82, 56.86, 58.31, 59.98, 61.63, 62.97, 63.83, 64.3, 64.57, 64.85, 65.46,
    66.07, 66.6, 67.28, 68.1, 68.97, 69.36, 69.29, 69.18, 69.11, 69.08, 69.08, 69.12,
    69.2, 69.33, 69.51, 69.72, 69.98, 70.28, 70.63, 71.01, 71.44, 71.92, 72.43, 72.99,
    73.59, 74.23, 74.92, 75.64, 76.41, 77.23, 78.08
  ];

  /** Argument as Astronomy Engine wants it: UT days since J2000. Outside the table its own formula is used. */
  function deltaT(ut) {
    const x = (2000 + ut / 365.25 - DELTA_T_START) / DELTA_T_STEP;
    const i = Math.floor(x);
    if (i < 1 || i > DELTA_T.length - 3) return getAstronomy().DeltaT_EspenakMeeus(ut);
    const [a, b, c, d] = DELTA_T.slice(i - 1, i + 3);
    const k = x - i;                                         // Catmull-Rom spline
    return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
  }

  return {
    parseTLE, parseOMM, state, look, passes, track, footprint, reliability, minor, deltaT,
    // For tests and for modules that need the same geometry.
    temeToJ2000, sunTeme, sunlight, magnitude, geodetic, gmst
  };
});
