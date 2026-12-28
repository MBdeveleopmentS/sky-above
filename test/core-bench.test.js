/* node test/core-bench.test.js [-v]
 * The events that core.js gives the interface, against JPL DE421 (test/bench-ref.json).
 * bench.test.js checks the engine; this checks what the app makes of it. Exits with 1 when a limit is exceeded. */
'use strict';
const fs = require('fs');
const path = require('path');
const Core = require('../core.js');
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'bench-ref.json')));

const DAY = 86400000;
const toMs = ut => Date.UTC(2000, 0, 1, 12) + ut * DAY;
const stamp = ms => new Date(ms).toISOString().slice(0, 16);
const rows = new Map();
let failed = 0;

function add(name, unit, limit, error, where) {
  if (!rows.has(name)) rows.set(name, { unit, limit, list: [] });
  rows.get(name).list.push([Math.abs(error), where]);
}
function missing(text) { failed++; console.log('FAIL no event: ' + text); }

/** The event of a type nearest to a moment. `events` looks two days to each side. */
function find(type, ms, test = () => true, days = 2) {
  return Core.events(ms - days * DAY, ms + days * DAY).filter(e => e.type === type && test(e))
    .sort((a, b) => Math.abs(a.t - ms) - Math.abs(b.t - ms))[0];
}

ref.times.forEach((ut, i) => {
  const t = Core.time(toMs(ut));
  const year = 2000 + ut / 365.25;
  add(year < 2005 ? 'Delta T before 2005' : year < 2036 ? 'Delta T 2005-2035' : 'Delta T after 2035', 's',
    year < 2005 ? 3 : year < 2036 ? 1 : 15, (t.tt - t.ut) * 86400 - ref.deltaT[i], stamp(toMs(ut)));
});

Core.setObserver({ lat: 31.778, lon: 35.235, alt: 780 });
for (const [kind, peakUt, penumbral, partial, total] of ref.lunar) {
  const peak = toMs(peakUt), where = kind + ' ' + stamp(peak);
  const e = find('lunar-eclipse', peak);
  if (!e || e.kind !== kind) { missing('lunar eclipse ' + where + (e ? ', got ' + e.kind : '')); continue; }
  add('lunar eclipse, greatest', 's', 20, (e.t - peak) / 1000, where);
  for (const [key, half, name] of [['pen', penumbral, 'penumbral'], ['par', partial, 'umbral'], ['tot', total, total < 20 ? 'short totality' : 'umbral']]) {
    if (!half) continue;
    for (const [suffix, sign] of [['0', -1], ['1', 1]]) {
      const c = e.contacts[key + suffix];
      if (!c) { missing(key + suffix + ' of ' + where); continue; }
      add('lunar eclipse, ' + name + ' contacts', 's', name === 'short totality' ? 300 : 90, (c.t - peak - sign * half * 60000) / 1000, where);
    }
  }
}

for (const [name, lat, lon, alt, kind, ...times] of ref.solar) {
  Core.setObserver({ lat, lon, alt });
  const e = find('solar-eclipse', toMs(times[2]));
  if (!e || e.localKind !== kind) { missing('solar eclipse ' + name + (e ? ', got ' + e.localKind : '')); continue; }
  ['c1', 'c2', 'peak', 'c3', 'c4'].forEach((key, i) => {
    if (times[i] === null) return;
    if (!e.contacts[key]) return missing(key + ' of ' + name);
    add('solar eclipse, local contacts', 's', 15, (e.contacts[key].t - toMs(times[i])) / 1000, name + ' ' + key);
  });
}

Core.setObserver({ lat: 31.778, lon: 35.235, alt: 780 });
for (const [a, b, ut, sep] of ref.pairs) {
  const ms = toMs(ut), where = a + '-' + b + ' ' + stamp(ms);
  const e = find('conjunction', ms, e => e.ids.includes(a) && e.ids.includes(b));
  if (!e) {
    // Core drops pairs closer than 9 degrees to the Sun: they cannot be seen.
    const t = Core.time(ms);
    if (Core.A.AngleFromSun(a, t) > 9 && Core.A.AngleFromSun(b, t) > 9) missing('conjunction ' + where);
    continue;
  }
  add('planet conjunction, time', 'min', 30, (e.t - ms) / 60000, where);
  add('planet conjunction, separation', 'arcsec', 20, (e.sep - sep) * 3600, where);
}

for (const [body, kind, ut] of ref.relative) {
  if (ut > 12000) continue;
  const ms = toMs(ut), inner = body === 'Mercury' || body === 'Venus', where = body + ' ' + kind + ' ' + stamp(ms);
  if (!inner && kind !== 'opposition') continue;
  const e = find(inner ? 'solar-conj' : 'opposition', ms, e => e.ids[0] === body);
  if (!e) { missing(where); continue; }
  add(inner ? 'inner planets in line with the Sun' : 'opposition', 'min', 60, (e.t - ms) / 60000, where);
}
for (const [quarter, ut] of ref.quarters) {
  const e = find('moon-phase', toMs(ut), e => e.quarter === quarter);
  if (!e) { missing('quarter ' + stamp(toMs(ut))); continue; }
  add('Moon phase', 's', 60, (e.t - toMs(ut)) / 1000, stamp(toMs(ut)));
}

const verbose = process.argv.includes('-v');
console.log('quantity'.padEnd(42) + 'n'.padStart(5) + 'median'.padStart(10) + 'max'.padStart(10) + '  limit');
for (const [name, r] of rows) {
  const s = r.list.sort((a, b) => a[0] - b[0]), top = s[s.length - 1], ok = top[0] <= r.limit;
  if (!ok) failed++;
  console.log(name.padEnd(42) + String(s.length).padStart(5) + s[s.length >> 1][0].toFixed(2).padStart(10) + top[0].toFixed(2).padStart(10) +
    `  ${r.limit} ${r.unit}` + (ok ? '' : '   FAIL') + (verbose || !ok ? '   worst: ' + top[1] : ''));
}
console.log(failed ? failed + ' FAILED' : 'All within limits.');
process.exit(failed ? 1 : 0);
