/* node test/orbit.test.js [-v]
 * orbit.js against test/orbit-ref.json (Python sgp4, Skyfield + DE421, mpmath; see orbit_ref.py).
 * Exits with 1 when a tolerance is exceeded. */
'use strict';
const fs = require('fs');
const path = require('path');
const Astronomy = require('../astronomy.js');
const Orbit = require('../orbit.js');
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'orbit-ref.json')));

Astronomy.SetDeltaTFunction(Orbit.deltaT);      // as the app should; affects small bodies only

let failed = 0;
const stats = new Map();
function check(name, ok, detail) {
  if (!ok) { failed++; console.log('FAIL ' + name + (detail === undefined ? '' : '  ' + detail)); }
}
/** Collect an error for a quantity; judged at the end against `limit`. */
function measure(name, unit, limit, error, where) {
  if (!stats.has(name)) stats.set(name, { unit, limit, values: [], worst: -1, where: '' });
  const s = stats.get(name);
  const e = Math.abs(error);
  s.values.push(e);
  if (!(e <= s.worst)) { s.worst = e; s.where = where; }
}

const DEG = Math.PI / 180;
const norm = a => Math.hypot(...a);
const minus = (a, b) => a.map((x, i) => x - b[i]);
const arcsec = (a, b) => 2 * Math.asin(norm(minus(a.map(x => x / norm(a)), b.map(x => x / norm(b)))) / 2) / DEG * 3600;
const turn = d => ((d + 540) % 360) - 180;
const HOUR = 3600000;

// ---------------------------------------------------------------- parsing
const iss = ['ISS (ZARYA)', ref.satellites[0].l1, ref.satellites[0].l2];
const tle = (...lines) => Orbit.parseTLE(lines.join('\n'));
const resum = line => {
  const sum = [...line.slice(0, 68)].reduce((n, c) => n + (c === '-' ? 1 : /\d/.test(c) ? +c : 0), 0);
  return line.slice(0, 68) + sum % 10;
};
{
  const [a] = tle(...iss);
  check('three-line set', a.ok && a.name === 'ISS (ZARYA)' && a.intl === '1998-067A');
  check('CRLF, "0 NAME", blank lines, two sets',
    Orbit.parseTLE('0 ' + iss[0] + '\r\n' + iss[1] + '\r\n' + iss[2] + '\r\n\r\n' + iss[1] + '\r\n' + iss[2]).filter(s => s.ok).length === 2);
  check('damaged digit is caught', !tle(iss[0], iss[1].replace('26175', '26176'), iss[2])[0].ok);
  check('lost line is reported', tle(iss[0], iss[1], 'NEXT', iss[1], iss[2]).map(s => s.ok).join() === 'false,true');
  check('mismatched numbers', tle('x', resum(iss[1].replace('1 00000', '1 00001')), iss[2])[0].reason === 'lines belong to different objects');
  const bad = resum(iss[2].slice(0, 8) + '199.0000' + iss[2].slice(16));
  check('inclination out of range', tle('x', iss[1], bad)[0].reason === 'inclination', tle('x', iss[1], bad)[0].reason);
  const a5 = tle('x', resum(iss[1].replace('1 00000', '1 B1234')), resum(iss[2].replace('2 00000', '2 B1234')))[0];
  check('Alpha-5 number', a5.ok && a5.norad === 111234, a5.norad);
  check('empty and junk text', tle('').length === 0 && tle('<html>', 'error').length === 0);
  const invalid = tle(iss[0], iss[1].slice(0, 68) + '0', iss[2])[0];
  check('invalid set is harmless', Orbit.passes(invalid, { lat: 0, lon: 0, alt: 0 }, 0, 1e8).length === 0 &&
    Orbit.state(invalid, 0).err && Orbit.look(invalid, 0, { lat: 0, lon: 0, alt: 0 }).err && Orbit.reliability(invalid, 0).level === 'invalid');

  const l1 = iss[1], l2 = iss[2];
  const omm = {
    OBJECT_NAME: 'ISS (ZARYA)', OBJECT_ID: '1998-067A', EPOCH: '2026-06-24T03:44:04.640064',
    MEAN_MOTION: +l2.slice(52, 63), ECCENTRICITY: +('.' + l2.slice(26, 33)), INCLINATION: +l2.slice(8, 16),
    RA_OF_ASC_NODE: +l2.slice(17, 25), ARG_OF_PERICENTER: +l2.slice(34, 42), MEAN_ANOMALY: +l2.slice(43, 51),
    NORAD_CAT_ID: 25544, BSTAR: 1.3975e-4, MEAN_MOTION_DOT: +l1.slice(33, 43), MEAN_MOTION_DDOT: 0
  };
  const [o] = Orbit.parseOMM(JSON.stringify([omm]));
  const text = Orbit.parseOMM(Object.fromEntries(Object.entries(omm).map(([k, v]) => [k, String(v)])))[0];
  const gap = s => norm(minus(Orbit.state(s, a.epoch + 86400000).teme, Orbit.state(a, a.epoch + 86400000).teme));
  check('OMM equals TLE after a day', o.ok && gap(o) < 0.001, gap(o) + ' km');
  check('OMM with numbers as text', text.ok && gap(text) < 0.001);
  check('OMM out of range', !Orbit.parseOMM(Object.assign({}, omm, { ECCENTRICITY: 1.2 }))[0].ok);
  check('sets survive JSON', Orbit.state(JSON.parse(JSON.stringify(o)), a.epoch).alt > 400);
  check('reliability', ['high', 'approx', 'poor', 'invalid'].every((level, i) => {
    const r = Orbit.reliability(a, a.epoch + [1, 6, 20, 45][i] * 86400000);
    return r.level === level && r.he && r.en;
  }));
}

// ---------------------------------------------------------------- satellites
for (const s of ref.satellites) {
  const [sat] = tle(s.name, s.l1, s.l2);
  const rec = require('../vendor/satellite.min.js').twoline2satrec(s.l1, s.l2);
  for (const [minutes, err, r, v] of s.sgp4) {
    const got = require('../vendor/satellite.min.js').sgp4(rec, minutes);
    if (err) { check(s.name + ' error code', !got || !got.position); continue; }
    measure('SGP4 position', 'm', 0.01, norm(minus([got.position.x, got.position.y, got.position.z], r)) * 1000, s.name + ' ' + minutes);
    measure('SGP4 velocity', 'mm/s', 0.1, norm(minus([got.velocity.x, got.velocity.y, got.velocity.z], v)) * 1e6, s.name + ' ' + minutes);
  }

  const [lat, lon, alt] = s.site;
  for (const p of s.look) {
    const where = s.name + ' ' + new Date(p.t).toISOString();
    const l = Orbit.look(sat, p.t, { lat, lon, alt });
    const st = Orbit.state(sat, p.t);
    const cosAlt = Math.cos(p.alt * DEG);
    measure('look: direction (az, alt)', 'arcsec', 40, Math.hypot(turn(l.az - p.az) * cosAlt, l.alt - p.alt) * 3600, where);
    measure('look: J2000 direction', 'arcsec', 40, arcsec(l.j2000, p.dir), where);
    measure('look: range', 'm', 60, (l.range - p.range) * 1000, where);
    measure('look: range rate', 'm/s', 0.3, (l.rate - p.rate) * 1000, where);
    measure('look: phase angle', 'arcsec', 60, (l.phase - p.phase) * 3600, where);
    measure('state: ground point', 'm', 60, Math.hypot(turn(st.lon - p.lon) * Math.cos(p.lat * DEG), st.lat - p.lat) * 111195, where);
    measure('state: height', 'm', 5, (st.alt - p.height) * 1000, where);
    // The J2000 direction must land on the same azimuth and altitude through the star map's own rotation.
    const time = Astronomy.MakeTime(new Date(p.t));
    const hor = Astronomy.RotateVector(Astronomy.Rotation_EQJ_HOR(time, new Astronomy.Observer(lat, lon, alt)),
      new Astronomy.Vector(...l.j2000, time));
    measure('J2000 -> star map -> horizon', 'arcsec', 1, arcsec([hor.x, hor.y, hor.z], [l.enu[1], -l.enu[0], l.enu[2]]), where);
  }

  // Shadow edges: scan with orbit.js, compare times.
  const [t0, t1] = s.window;
  const lit = t => Orbit.sunlight(Orbit.state(sat, t).teme, Orbit.sunTeme(t)) - 0.5;
  const edges = [];
  for (let t = t0, step = 20000; t < t1; t += step) {
    let a = t, b = Math.min(t + step, t1);
    if ((lit(a) > 0) === (lit(b) > 0)) continue;
    const up = lit(b) > 0;
    while (b - a > 5) { const m = (a + b) / 2; if ((lit(m) > 0) === up) b = m; else a = m; }
    edges.push([(a + b) / 2, up ? 1 : 0]);
  }
  for (const [kind, list] of s.shadow) {
    check(s.name + ' shadow edges, ' + kind, kind === 'sphere' || list.length === edges.length, list.length + ' / ' + edges.length);
    if (list.length !== edges.length) continue;
    list.forEach(([t, v], i) => {
      check(s.name + ' shadow sense', v === edges[i][1]);
      measure('shadow edge, ' + kind + ' Earth', 's', kind === 'sphere' ? 60 : 1, (t - edges[i][0]) / 1000, s.name + ' ' + new Date(t).toISOString());
    });
  }

  // Passes above 10 degrees.
  for (const { site, events } of s.passes) {
    const obs = { lat: site[0], lon: site[1], alt: site[2] };
    const got = Orbit.passes(sat, obs, t0, t1, { minAlt: 10, stdMag: 2 });
    const where = s.name + ' at ' + site;
    const rises = events.filter(e => e[1] === 0), sets = events.filter(e => e[1] === 2), tops = events.filter(e => e[1] === 1);
    const gotRises = got.filter(p => !/start|both/.test(p.clipped)), gotSets = got.filter(p => !/end|both/.test(p.clipped));
    check('pass count ' + where, rises.length === gotRises.length && sets.length === gotSets.length,
      rises.length + '/' + gotRises.length + ' rises, ' + sets.length + '/' + gotSets.length + ' sets');
    if (rises.length !== gotRises.length || sets.length !== gotSets.length) continue;
    stats.passCount = (stats.passCount || 0) + got.length;
    rises.forEach((e, i) => {
      measure('pass rise time', 's', 2, (gotRises[i].rise.t - e[0]) / 1000, where);
      measure('pass rise azimuth', 'deg', 0.05, turn(gotRises[i].rise.az - e[3]), where);
    });
    sets.forEach((e, i) => measure('pass set time', 's', 2, (gotSets[i].set.t - e[0]) / 1000, where));
    for (const p of got.filter(p => !p.clipped)) {
      const inside = tops.filter(e => e[0] > p.rise.t && e[0] < p.set.t);
      if (!inside.length) continue;
      const top = inside.reduce((a, b) => b[2] > a[2] ? b : a);
      measure('pass peak altitude', 'deg', 0.05, p.peak.alt - top[2], where);
      // A circling geosynchronous satellite has a flat top: the time of its maximum means little.
      if (p.set.t - p.rise.t < HOUR) measure('pass peak time', 's', 2, (p.peak.t - top[0]) / 1000, where);
      for (const l of p.lit) {
        const look = Orbit.look(sat, (l.t0 + l.t1) / 2, obs);
        const sun = Astronomy.Equator('Sun', new Date((l.t0 + l.t1) / 2), new Astronomy.Observer(...site), true, true);
        const h = Astronomy.Horizon(new Date((l.t0 + l.t1) / 2), new Astronomy.Observer(...site), sun.ra, sun.dec);
        check('lit stretch holds ' + where, look.sun > 0.5 && look.alt > 9.99 && h.altitude < -5.99);
      }
      check('visible has a magnitude ' + where, (p.kind === 'visible') === (p.mag !== null) && (p.kind === 'visible') === (p.lit.length > 0));
    }
  }
}

// A wall of 30 degrees from north through east to south: only the western half stays clear.
{
  const [sat] = tle(...iss);
  const obs = { lat: 31.778, lon: 35.235, alt: 780 };
  const open = Orbit.passes(sat, obs, sat.epoch, sat.epoch + 5 * 86400000);
  const wall = Orbit.passes(sat, obs, sat.epoch, sat.epoch + 5 * 86400000, { horizon: az => az < 180 ? 30 : 0 });
  check('horizon never adds passes', wall.length <= open.length && wall.length > 0);
  for (const p of wall) {
    for (const c of p.clear) {
      for (let k = 0.02; k < 1; k += 0.12) {
        const l = Orbit.look(sat, c.t0 + (c.t1 - c.t0) * k, obs);
        check('clear stretch is clear', l.alt > (l.az < 180 ? 30 : 0) - 0.05, l.az + ' ' + l.alt);
      }
    }
  }
  check('footprint of 420 km', Math.abs(Orbit.footprint(420) - 20.25) < 0.1, Orbit.footprint(420));
  check('ground track', Orbit.track(sat, sat.epoch, sat.epoch + HOUR, 60000).length === 61);
  check('magnitude calibration', Orbit.magnitude(3, 1000, Math.PI / 2, 1) === 3);
  const pole = Orbit.geodetic([0, 0, 7000]);
  check('geodetic at the pole', Math.abs(pole.lat - 90) < 1e-9 && Math.abs(pole.alt - (7000 - 6356.752314245)) < 1e-6);
}

// ---------------------------------------------------------------- small bodies
for (const { el, samples } of ref.bodies) {
  for (const s of samples) {
    const m = Orbit.minor(el, s.t);
    const where = el.name + ' ' + new Date(s.t).toISOString().slice(0, 10);
    // The engine takes UTC for UT1, up to 0.9 s off, in which a body at 87 km/s moves 78 km.
    measure('small body: heliocentric', 'km', 80, norm(minus(m.helio, s.helio)) * 149597870.7, where);
    measure('small body: geocentric direction', 'arcsec', 2, arcsec(m.j2000, s.geo), where);
    measure('small body: distance', 'km', 2000, (m.delta - norm(s.geo)) * 149597870.7, where);
    const outward = Astronomy.RotateVector(Astronomy.Rotation_EQJ_ECL(), new Astronomy.Vector(...m.tail, Astronomy.MakeTime(new Date(s.t))));
    check('tail points away from the Sun ' + where, arcsec([outward.x, outward.y, outward.z], m.helio) < 1);
  }
}
{
  const flat = { e: 0, a: 2, M: 0, i: 0, node: 0, peri: 0, epoch: 2461000.5, H: 10, G: 0.15 };
  // At phase 20 deg and G = 0.15 the published law dims by 1.000 mag (phi1 = 0.3276, phi2 = 0.7985).
  let nearest = null;
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += 6 * HOUR) {
    const m = Orbit.minor(flat, t);
    if (!nearest || Math.abs(m.phase - 20) < Math.abs(nearest.phase - 20)) nearest = m;
  }
  const dimming = nearest.mag - 10 - 5 * Math.log10(nearest.r * nearest.delta);
  check('H-G law at phase 20', Math.abs(dimming - 1.000) < 0.005, nearest.phase + ' ' + dimming);
  check('bad elements', Orbit.minor({ e: 0.5 }, 0).err && Orbit.minor(Object.assign({}, flat, { a: -2 }), 0).err);
}

// ---------------------------------------------------------------- speed
{
  const sats = [];
  while (sats.length < 200) for (const s of ref.satellites) if (sats.length < 200) sats.push(tle(s.name, s.l1, s.l2)[0]);
  const from = Date.now();
  for (const s of sats) Orbit.passes(s, { lat: 31.778, lon: 35.235, alt: 780 }, s.epoch, s.epoch + 24 * HOUR);
  const seconds = (Date.now() - from) / 1000;
  console.log('200 satellites, 24 h, ' + seconds.toFixed(1) + ' s (a third of them in deep-space orbits)');
  check('speed', seconds < 20, seconds);
}

// ---------------------------------------------------------------- report
console.log(`\n${'quantity'.padEnd(36)}${'n'.padStart(6)}${'median'.padStart(12)}${'max'.padStart(12)}${'limit'.padStart(9)}  unit`);
for (const [name, s] of stats) {
  const sorted = s.values.slice().sort((a, b) => a - b);
  const ok = s.worst <= s.limit;
  if (!ok) failed++;
  console.log(name.padEnd(36) + String(sorted.length).padStart(6) + sorted[sorted.length >> 1].toPrecision(3).padStart(12) +
    s.worst.toPrecision(3).padStart(12) + String(s.limit).padStart(9) + '  ' + s.unit + (ok ? '' : '   FAIL') +
    (!ok || process.argv.includes('-v') ? '   worst: ' + s.where : ''));
}
console.log(`\n${stats.passCount} passes compared. ${failed ? failed + ' FAILED' : 'All checks passed.'}`);
process.exit(failed ? 1 : 0);
