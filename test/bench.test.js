/* node test/bench.test.js [-v]
 * Astronomy Engine, the app's ephemeris, against JPL DE421 (test/bench-ref.json, made by bench_ref.py).
 *
 * Everything runs twice: with a Delta T table based on measurements (Orbit.deltaT), to which the limits apply,
 * and with the formula built into the engine, shown for comparison. The app itself uses the similar table in
 * core.js, which core-bench.test.js checks.
 * -v names the worst case of each row. Exits with 1 when a limit is exceeded. */
'use strict';
const fs = require('fs');
const path = require('path');
const A = require('../astronomy.js');
const Orbit = require('../orbit.js');
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'bench-ref.json')));
const verbose = process.argv.includes('-v');

const DEG = Math.PI / 180;
const DAY_S = 86400;
const time = ut => A.MakeTime(ut);          // a number is UT1 days since J2000
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const day = ut => new Date(J2000_MS + ut * 86400000).toISOString().slice(0, 16).replace('T', ' ');
const wrap = d => ((d % 360) + 540) % 360 - 180;
const observer = ([lat, lon, h]) => new A.Observer(lat, lon, h);

/** Angle in arcseconds between two directions given as longitude and latitude in degrees. */
function between(l1, b1, l2, b2) {
  const h = Math.sin((b1 - b2) * DEG / 2) ** 2 + Math.cos(b1 * DEG) * Math.cos(b2 * DEG) * Math.sin((l1 - l2) * DEG / 2) ** 2;
  return 2 * Math.asin(Math.sqrt(h)) / DEG * 3600;
}
const group = name => name === 'Moon' || name === 'Sun' ? name : name === 'Pluto' ? name : 'planets';

/** All comparisons, as rows: name -> {unit, limit, list: [[error, where], ...]}. */
function run() {
  const rows = new Map();
  const problems = [];
  const add = (name, unit, limit, error, where) => {
    if (!rows.has(name)) rows.set(name, { unit, limit, list: [] });
    rows.get(name).list.push([Math.abs(error), where]);
  };

  ref.times.forEach((ut, i) => add('Delta T', 's', 0.2, (time(ut).tt - ut) * DAY_S - ref.deltaT[i], day(ut)));

  // Geocentric apparent places, true equator of date.
  for (const [body, list] of Object.entries(ref.positions)) {
    list.forEach(([ra, dec, dist], i) => {
      const t = time(ref.times[i]), where = body + ' ' + day(ref.times[i]);
      const e = A.EquatorFromVector(A.RotateVector(A.Rotation_EQJ_EQD(t), A.GeoVector(body, t, true)));
      const g = group(body);
      add('geocentric place, ' + g, 'arcsec', g === 'planets' ? 30 : 10, between(e.ra * 15, e.dec, ra, dec), where);
      if (body === 'Moon') add('distance, Moon', 'km', 100, (e.dist - dist) * 149597870.7, where);
      else add('distance, ' + g, 'ppm', g === 'Sun' ? 20 : 200, (e.dist / dist - 1) * 1e6, where);
    });
  }

  // Azimuth and altitude without refraction.
  for (const [site, bodies] of Object.entries(ref.horizontal)) {
    const obs = observer(ref.sites[site]);
    for (const [body, list] of Object.entries(bodies)) {
      list.forEach(([az, alt], i) => {
        const t = time(ref.times[i]);
        const e = A.Equator(body, t, obs, true, true);
        const h = A.Horizon(t, obs, e.ra, e.dec);
        add('azimuth and altitude, ' + group(body), 'arcsec', group(body) === 'planets' ? 30 : 10,
          between(h.azimuth, h.altitude, az, alt), site + ', ' + body + ' ' + day(ref.times[i]));
      });
    }
  }

  // Illumination and brightness.
  for (const [body, list] of Object.entries(ref.light)) {
    list.forEach(([share, mag], i) => {
      const l = A.Illumination(body, time(ref.times[i])), where = body + ' ' + day(ref.times[i]);
      add('illuminated share, ' + group(body), 'percent', 0.1, (l.phase_fraction - share) * 100, where);
      if (mag !== null) add('magnitude, ' + body, 'mag', body === 'Mercury' ? 0.6 : body === 'Uranus' || body === 'Mars' ? 0.35 : 0.25, l.mag - mag, where);
    });
  }

  // Rise, set, upper transit. Where the path is shallow, seconds of time say little, so those rows are apart.
  for (const [site, body, start, rise, riseSpeed, set, setSpeed, transit] of ref.rise) {
    const obs = observer(ref.sites[site]), where = site + ', ' + body + ' ' + day(start);
    for (const [kind, sign, expected, speed] of [['rise', 1, rise, riseSpeed], ['set', -1, set, setSpeed]]) {
      const got = A.SearchRiseSet(body, obs, sign, time(start), 1.2);
      if ((got === null) !== (expected === null)) {
        problems.push(`${kind} ${where}: DE421 ${expected === null ? 'none' : day(expected)}, engine ${got ? day(got.ut) : 'none'}`);
        continue;
      }
      if (!got) { add('no rise or set, agreed', 'cases', 0, 0, where); continue; }
      const error = (got.ut - expected) * DAY_S;
      if (Math.abs(speed) >= 5) add('rise and set', 's', 5, error, kind + ' ' + where);
      else add('rise and set, grazing', 's', 60, error, `${kind} ${where} (${speed.toFixed(2)} deg/h)`);
    }
    if (transit !== null) add('upper transit', 's', 5, (A.SearchHourAngle(body, obs, 0, time(start)).time.ut - transit) * DAY_S, where);
  }

  // Conjunction and opposition with the Sun, in the almanac sense (geocentric longitude).
  for (const [body, kind, ut] of ref.relative) {
    const where = body + ' ' + kind + ' ' + day(ut);
    const target = kind === 'opposition' ? 180 : 0;
    const f = t => wrap(A.PairLongitude(body, 'Sun', t) - target);
    const up = f(time(ut + 0.5)) > f(time(ut - 0.5));
    const got = A.Search(up ? f : t => -f(t), time(ut - 2), time(ut + 2), { dt_tolerance_seconds: 0.5 });
    if (got) add('conjunction, opposition (longitude)', 'min', 30, (got.ut - ut) * 1440, where);
    else problems.push('no root: ' + where);
    // SearchRelativeLongitude compares heliocentric longitudes. Its angle is counted from the Earth.
    const helio = A.SearchRelativeLongitude(body, kind === 'conjunction' ? 180 : 0, time(ut - 20));
    add('same, by SearchRelativeLongitude', 'min', 60, (helio.ut - ut) * 1440, where);
  }

  // Closest approaches of two planets.
  for (const [a, b, ut, sep] of ref.pairs) {
    const gap = x => { const t = time(x); return A.AngleBetween(A.GeoVector(a, t, true), A.GeoVector(b, t, true)); };
    let lo = ut - 1, hi = ut + 1;
    while (hi - lo > 1e-6) { const p = lo + (hi - lo) / 3, q = hi - (hi - lo) / 3; if (gap(p) < gap(q)) hi = q; else lo = p; }
    add('closest approach, time', 'min', 30, ((lo + hi) / 2 - ut) * 1440, a + '-' + b + ' ' + day(ut));
    add('closest approach, separation', 'arcsec', 20, (gap(ut) - sep) * 3600, a + '-' + b + ' ' + day(ut));
  }

  for (const [y, ...times] of ref.seasons) {
    const s = A.Seasons(y);
    [s.mar_equinox, s.jun_solstice, s.sep_equinox, s.dec_solstice].forEach((t, i) =>
      add('equinox and solstice', 's', 120, (t.ut - times[i]) * DAY_S, y + ' #' + i));
  }
  // The engine leaves the aberration of the Sun (20.5 arcsec) out of its phase angle, and so runs 40 s late.
  for (const [quarter, ut] of ref.quarters) {
    add('Moon phase, SearchMoonPhase', 's', 60, (A.SearchMoonPhase(quarter * 90, time(ut - 2), 4).ut - ut) * DAY_S, day(ut));
    const longitude = (body, t) => A.Ecliptic(A.GeoVector(body, t, true)).elon;
    const f = t => wrap(longitude('Moon', t) - longitude('Sun', t) - quarter * 90);
    const got = A.Search(f, time(ut - 1), time(ut + 1), { dt_tolerance_seconds: 0.1 });
    add('Moon phase, apparent longitudes', 's', 15, (got.ut - ut) * DAY_S, day(ut));
  }

  // Lunar eclipses.
  for (const [kind, peak, penumbral, partial, total] of ref.lunar) {
    const e = A.SearchLunarEclipse(time(peak - 10)), where = kind + ' ' + day(peak);
    if (e.kind !== kind || Math.abs(e.peak.ut - peak) > 1) { problems.push(`lunar eclipse ${where}: engine ${e.kind} ${day(e.peak.ut)}`); continue; }
    add('lunar eclipse, greatest', 's', 20, (e.peak.ut - peak) * DAY_S, where);
    add('lunar eclipse, umbral contacts', 's', 90, (e.sd_partial - partial) * 60, where);
    // A short totality is a grazing contact: its length reacts strongly to the assumed size of the shadow.
    if (total) add(total < 20 ? 'lunar eclipse, totality under 40 min' : 'lunar eclipse, umbral contacts', 's', total < 20 ? 300 : 90, (e.sd_total - total) * 60, where);
    add('lunar eclipse, penumbral contacts', 's', 60, (e.sd_penum - penumbral) * 60, where);
  }
  const tt = text => (Date.parse(text + 'Z') - J2000_MS) / 86400000;
  for (const [kind, text] of ref.nasaLunar) {
    const e = A.SearchLunarEclipse(time(tt(text) - 10));
    if (e.kind !== kind) problems.push(`NASA lunar eclipse ${text}: engine ${e.kind}`);
    add('NASA: lunar greatest (TT)', 's', 20, (e.peak.tt - tt(text)) * DAY_S, text);
  }
  for (const [date, p1, u1, u2, , u3, u4, p4] of ref.contactsLunar) {
    const e = A.SearchLunarEclipse(time(tt(date + 'T00:00:00') - 2));
    const at = minutes => e.peak.tt + minutes / 1440;
    [[p1, -e.sd_penum], [u1, -e.sd_partial], [u2, -e.sd_total], [u3, e.sd_total], [u4, e.sd_partial], [p4, e.sd_penum]]
      .forEach(([text, sd], i) => add('EclipseWise: lunar contacts (TT)', 's', 30, (at(sd) - tt(date + 'T' + text)) * DAY_S, date + ' ' + 'P1 U1 U2 U3 U4 P4'.split(' ')[i]));
  }

  // Solar eclipses seen from a place.
  for (const [name, lat, lon, h, kind, ...times] of ref.solar) {
    const e = A.SearchLocalSolarEclipse(time(times[2] - 5), new A.Observer(lat, lon, h));
    if (e.kind !== kind) { problems.push(`solar eclipse ${name}: engine ${e.kind}, DE421 ${kind}`); continue; }
    [e.partial_begin, e.total_begin, e.peak, e.total_end, e.partial_end].forEach((x, i) => {
      if (times[i] === null) return;
      add('solar eclipse, local contacts', 's', 15, (x.time.ut - times[i]) * DAY_S, name + ' ' + ['C1', 'C2', 'max', 'C3', 'C4'][i]);
    });
  }
  {
    const [date, ...times] = ref.dallas;
    const e = A.SearchLocalSolarEclipse(time(tt(date + 'T00:00:00')), new A.Observer(32.7767, -96.797, 140));
    [e.partial_begin, e.total_begin, e.total_end, e.partial_end].forEach((x, i) =>
      add('EclipseWise: Dallas 2024 contacts', 's', 15, (x.time.ut - tt(date + 'T' + times[i])) * DAY_S, 'C' + (i + 1)));
  }

  // Stars: the J2000 vector turned with Rotation_EQJ_HOR, against three references.
  for (const [site, name, ra, dec, list] of ref.stars) {
    const obs = observer(ref.sites[site]);
    list.forEach(([az0, alt0, az1, alt1, az2, alt2], i) => {
      const ut = ref.times[i * 3], t = time(ut), where = name + ', ' + site + ' ' + day(ut);
      const v = new A.Vector(Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG), t);
      const h = A.HorizonFromVector(A.RotateVector(A.Rotation_EQJ_HOR(t, obs), v), null);
      add('star: the rotation itself', 'arcsec', 1, between(h.lon, h.lat, az0, alt0), where);
      add('star: ignoring aberration', 'arcsec', 22, between(az1, alt1, az2, alt2), where);
      const century = Math.abs(ut) > 12000 ? '1900-2050' : '2000-2032';
      const fast = name === 'Rigil Kentaurus' || name === '61 Cygni A' ? 'fastest two' : 'other bright stars';
      add(`star: ignoring proper motion, ${century}, ${fast}`, 'arcsec', 600, between(h.lon, h.lat, az1, alt1), where);
    });
  }
  return { rows, problems };
}

const summary = list => {
  const s = list.slice().sort((a, b) => a[0] - b[0]);
  return { n: s.length, median: s[s.length >> 1][0], max: s[s.length - 1][0], where: s[s.length - 1][1] };
};

A.SetDeltaTFunction(A.DeltaT_EspenakMeeus);
const builtin = run();
A.SetDeltaTFunction(Orbit.deltaT);
const app = run();

let failed = app.problems.length;
const show = x => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(x >= 0.1 || x === 0 ? 2 : 4)).padStart(9);
console.log(`${''.padEnd(58)}|  measured Delta T | engine's formula  |\n${'quantity'.padEnd(52)}${'n'.padStart(5)} |   median      max |   median      max | limit`);
for (const [name, r] of app.rows) {
  const s = summary(r.list), b = builtin.rows.has(name) ? summary(builtin.rows.get(name).list) : { median: NaN, max: NaN };
  const ok = s.max <= r.limit;
  if (!ok) failed++;
  console.log(`${name.padEnd(52)}${String(s.n).padStart(5)} |${show(s.median)}${show(s.max)} |${show(b.median)}${show(b.max)} | ${r.limit} ${r.unit}` +
    (ok ? '' : '   FAIL') + (verbose || !ok ? '   worst: ' + s.where : ''));
}
for (const p of app.problems) console.log('FAIL ' + p);
console.log(failed ? failed + ' FAILED' : 'All within limits.');
process.exit(failed ? 1 : 0);
