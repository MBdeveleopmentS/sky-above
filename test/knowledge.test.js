// node test/knowledge.test.js : data/k/*.json, facts.js and content-en.js.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), dir = path.join(root, 'data/k');
const A = globalThis.Astronomy = require(path.join(root, 'astronomy.js'));
const { FACTS, SOURCES } = require(path.join(root, 'facts.js')), EN = require(path.join(root, 'content-en.js'));
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'content.js'), 'utf8') + ';globalThis.C={STAR,CON,BODY,JMOON,DSO,DTYPE}', ctx);
const C = ctx.C, D = Math.PI / 180;
const HEB = /[֐-׿]/, EMOJI = /\p{Extended_Pictographic}/u;
let n = 0;
const test = (name, f) => { const r = f(); n++; console.log('ok  ' + name + (r ? ': ' + r : '')); };
const sep = (r1, d1, r2, d2) => Math.acos(Math.min(1, Math.sin(d1 * D) * Math.sin(d2 * D) + Math.cos(d1 * D) * Math.cos(d2 * D) * Math.cos((r1 - r2) * D))) / D;

// schema
const files = {}, rows = {};
let bytes = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8'), j = JSON.parse(text), k = f.replace('.json', '');
  bytes += Buffer.byteLength(text); files[k] = j;
  for (const h of ['source', 'license', 'retrieved', 'dataDate']) assert(j[h] && typeof j[h] === 'string', f + ' ' + h);
  assert(/https?:\/\//.test(j.source) || j.rows[0][j.cols.indexOf('url')], f + ' has no source address');
  assert(Array.isArray(j.cols) && new Set(j.cols).size === j.cols.length && j.rows.length);
  for (const r of j.rows) assert.strictEqual(r.length, j.cols.length, f + ' ' + r[0]);
  rows[k] = j.rows.map(r => Object.fromEntries(j.cols.map((c, i) => [c, r[i]])));
}
const all = ['borders', 'ngc', 'showers', 'minor', 'moon', 'doubles', 'variables', 'exoplanets', 'pulsars', 'blackholes', 'supernova', 'missions', 'satnames', 'planets'];
test('files, headers and row widths', () => { assert.deepStrictEqual(Object.keys(files).sort(), [...all].sort()); assert(bytes < 6e6); return `${all.length} files, ${(bytes / 1024).toFixed(0)} KB`; });
const unique = (list, key) => { const s = new Set(); for (const r of list) { const k = key(r); assert(!s.has(k), 'duplicate ' + k); s.add(k); } };
const inRange = (v, lo, hi, what) => assert(v === null || (typeof v === 'number' && v >= lo && v <= hi), what + ' = ' + v);
const sky = (list, id) => { for (const r of list) { assert(r.ra !== null, r[id]); inRange(r.ra, 0, 360, r[id] + ' ra'); inRange(r.dec, -90, 90, r[id] + ' dec'); } };
test('unique identifiers', () => {
  unique(rows.ngc, r => r.id); unique(rows.showers, r => r.code); unique(rows.minor, r => r.kind + r.id); unique(rows.moon, r => r.name); unique(rows.variables, r => r.hip);
  unique(rows.doubles, r => r.hip + r.comp); unique(rows.pulsars, r => r.id); unique(rows.blackholes, r => r.id); unique(rows.missions, r => r.id); unique(rows.satnames, r => r.norad);
  unique(rows.planets, r => r.id); unique(rows.supernova, r => r.id); unique(rows.exoplanets, r => r.name);
});
test('coordinates in range', () => { for (const k of ['ngc', 'exoplanets', 'pulsars', 'blackholes', 'supernova']) sky(rows[k], k === 'exoplanets' ? 'name' : 'id'); });

test('constellation borders separate the right constellations', () => {
  const cons = new Set(); let good = 0, bad = 0;
  for (const r of rows.borders) {
    const p = r.radec; cons.add(r.con1).add(r.con2); assert(p.length >= 4 && p.length % 2 === 0);
    for (let i = 0; i + 3 < p.length; i += 2) {
      // step to both sides of the middle of the edge, on the sphere
      const v = (a, d) => [Math.cos(d * D) * Math.cos(a * D), Math.cos(d * D) * Math.sin(a * D), Math.sin(d * D)], a = v(p[i], p[i + 1]), b = v(p[i + 2], p[i + 3]);
      if (sep(p[i], p[i + 1], p[i + 2], p[i + 3]) < .2) continue;
      const x = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], xl = Math.hypot(...x), ml = Math.hypot(...a.map((q, j) => q + b[j]));
      const got = [1, -1].map(s => { const w = a.map((q, j) => (q + b[j]) / ml + s * .025 * D * x[j] / xl); return A.Constellation((Math.atan2(w[1], w[0]) / D + 360) % 360 / 15, Math.asin(w[2] / Math.hypot(...w)) / D).symbol; }).sort().join();
      got === [r.con1.slice(0, 3), r.con2.slice(0, 3)].sort().join() ? good++ : (bad++, console.log(r.con1, r.con2, got, p.slice(i, i + 4).join()));
    }
  }
  assert(bad === 0, bad + ' wrong edges'); assert.strictEqual(cons.size, 88); return `${good} edges, 88 constellations`;
});

test('Messier objects', () => {
  const m = rows.ngc.filter(r => /^M\d+$/.test(r.id)), mine = JSON.parse(fs.readFileSync(path.join(root, 'data/dso.json'))).o;
  assert.strictEqual(m.length, 110); let worst = 0, name = '';
  for (let i = 1; i <= 110; i++) {
    const a = m.find(r => r.id === 'M' + i), b = mine.find(o => o[0] === 'M' + i); assert(a && b, 'M' + i);
    const s = sep(a.ra, a.dec, b[6], b[7]); if (s > worst) { worst = s; name = a.id; } assert(s < .35, `M${i} off by ${s}`); if (i !== 102) assert.strictEqual(a.type, b[3]); assert(a.mag !== null); // M102 is lenticular; dso.json calls it a spiral
  }
  return `110, largest difference ${worst.toFixed(2)} deg (${name})`;
});
test('NGC and IC', () => { for (const r of rows.ngc) { assert(r.type in C.DTYPE, r.type); inRange(r.mag, -2, 16, r.id); inRange(r.maj, 0, 700, r.id); inRange(r.pa, 0, 180, r.id); if (r.mag !== null) assert(/^[BV]$/.test(r.band)); if (r.he) assert(HEB.test(r.he)); } return rows.ngc.length + ' rows'; });

const SUN = d => { const s = A.SunPosition(d); const q = A.GeoVector('Sun', d, true), e = A.RotateVector(A.Rotation_EQJ_ECL(), q); return (Math.atan2(e.y, e.x) / D + 360) % 360; };
test('meteor showers', () => {
  for (const r of rows.showers) {
    assert(HEB.test(r.he) && r.en); inRange(r.start, 0, 360, r.code); inRange(r.end, 0, 360, r.code); inRange(r.v, 11, 73, r.code); inRange(r.r, 1.8, 3.5, r.code); inRange(r.zhr, 1, 200, r.code);
    if (r.code === 'ANT') { assert(r.peak === null); continue; }
    inRange(r.ra, 0, 360, r.code); inRange(r.dec, -90, 90, r.code); inRange(r.dra, -2, 2.5, r.code); inRange(r.ddec, -1, 1, r.code);
    const span = (r.end - r.start + 360) % 360, at = (r.peak - r.start + 360) % 360; assert(at <= span + .1, r.code + ' peak outside activity');
  }
  // calendar dates of the maxima from the IMO calendar for 2027
  for (const [c, m, d] of [['QUA', 1, 4], ['LYR', 4, 23], ['ETA', 5, 6], ['PER', 8, 13], ['ORI', 10, 22], ['LEO', 11, 18], ['GEM', 12, 14], ['URS', 12, 23]]) {
    const s = rows.showers.find(r => r.code === c), l = SUN(new Date(Date.UTC(2027, m - 1, d, 12))), x = Math.abs((l - s.peak + 540) % 360 - 180); assert(x < 1.2, `${c} ${l} ${s.peak}`);
  }
  return rows.showers.length + ' showers';
});

let Orbit = null; try { Orbit = require(path.join(root, 'orbit.js')); } catch { }
test('minor planets and comets', () => {
  const kinds = {};
  for (const r of rows.minor) {
    kinds[r.kind] = (kinds[r.kind] || 0) + 1; inRange(r.e, 0, 7, r.en); inRange(r.q, .004, 100, r.en); inRange(r.i, 0, 180, r.en); inRange(r.node, 0, 360, r.en); inRange(r.peri, 0, 360, r.en); assert(r.epoch > 2.43e6 && r.epoch < 2.4616e6);
    if (r.kind === 'comet') assert(r.tp && r.M1 !== null && r.k1 !== null, r.en);
    else { assert(r.H !== null && r.M !== null); assert(Math.abs(r.q - r.a * (1 - r.e)) < 1e-5 * r.a, r.en); }
    assert.strictEqual(r.stale === 0, Math.abs(r.epoch - 2461402) <= 730 && !(r.note || '').includes('historic'), r.en);
  }
  assert.strictEqual(kinds.dwarf, 9); assert(kinds.asteroid >= 150 && kinds.neo >= 10 && kinds.comet >= 40); return JSON.stringify(kinds);
});
if (Orbit && Orbit.minor) test('orbits through Orbit.minor', () => {
  const get = en => { const r = rows.minor.find(x => x.en === en); return Object.assign({}, r, { name: r.en }); };
  const radec = (r, ms) => { const v = Orbit.minor(r, ms).j2000, l = Math.hypot(...v); return [(Math.atan2(v[1], v[0]) / D + 360) % 360, Math.asin(v[2] / l) / D]; };
  // British Astronomical Association, comets for 2027: 2P/Encke is 8 degrees from M2 on 29 January
  const enc = radec(get('2P/Encke'), Date.UTC(2027, 0, 29, 12)), s = sep(...enc, 323.3625, -.8233); assert(Math.abs(s - 8) < 1.2, 'Encke to M2 ' + s);
  // Pluto against Astronomy Engine
  const ms = Date.UTC(2027, 0, 1), p = radec(get('Pluto'), ms), q = A.GeoVector('Pluto', new Date(ms), true), l = Math.hypot(q.x, q.y, q.z), pr = (Math.atan2(q.y, q.x) / D + 360) % 360, pd = Math.asin(q.z / l) / D;
  assert(sep(...p, pr, pd) < .03, 'Pluto ' + sep(...p, pr, pd));
  return `Encke ${s.toFixed(1)} deg from M2, Pluto within ${(sep(...p, pr, pd) * 3600).toFixed(0)} arcsec`;
});

test('Moon', () => {
  for (const r of rows.moon) { inRange(r.lat, -90, 90, r.name); inRange(r.lon, -180, 180, r.name); inRange(r.diam, .5, 3000, r.name); inRange(r.sunAge, 0, 14.8, r.name); if (r.tipHe) assert(HEB.test(r.tipHe) && r.tipEn && r.he, r.name); }
  const near = (name, lat, lon) => { const r = rows.moon.find(x => x.name === name); assert(Math.abs(r.lat - lat) < .3 && Math.abs(r.lon - lon) < .4, name); };
  near('Tycho', -43.3, -11.4); near('Copernicus', 9.6, -20.1); near('Plato', 51.6, -9.4); near('Tycho', -43.3, -11.3);
  const s = files.moon.sites, c = files.moon.siteCols; for (const r of s) { assert.strictEqual(r.length, c.length); assert(/^\d{4}-\d\d-\d\d$/.test(r[4])); inRange(r[5], -90, 90, r[0]); inRange(r[6], -180, 180, r[0]); }
  assert.strictEqual(s.filter(r => r[3] === 'crewed').length, 6); assert(rows.moon.filter(r => r.tipHe).length >= 45);
  return `${rows.moon.length} features, ${rows.moon.filter(r => r.he).length} Hebrew names, ${rows.moon.filter(r => r.tipHe).length} tips, ${s.length} sites`;
});

const stars = JSON.parse(fs.readFileSync(path.join(root, 'data/stars.json'))); const list = Array.isArray(stars) ? stars : stars.s || stars.stars || Object.values(stars).find(Array.isArray), hips = new Map(list.map(s => [s[0], s]));
test('doubles', () => {
  for (const r of rows.doubles) { assert(Number.isInteger(r.hip)); inRange(r.sep, 1, 300, r.name); inRange(r.pa, 0, 360, r.name); inRange(r.m1, -1.5, 6.6, r.name); inRange(r.m2, -1, 9.6, r.name); assert(r.epoch > 1950 && r.epoch < 2024, r.name + r.epoch); }
  const f = (h, c) => rows.doubles.find(r => r.hip === h && r.comp === c), known = [[95947, 'AB', 35], [65378, 'AB', 14.4], [36850, 'AB', 5.5], [104214, 'AB', 32]];
  for (const [h, c, s] of known) assert(Math.abs(f(h, c).sep - s) < 1, h + ' ' + f(h, c).sep);
  const hit = rows.doubles.filter(r => hips.has(r.hip)).length; assert(hit / rows.doubles.length > .97, hit + ' in stars.json'); return `${rows.doubles.length} pairs, ${hit} of them in stars.json`;
});
test('variables', () => {
  for (const r of rows.variables) { assert(r.max < r.min, r.name); inRange(r.max, -2, 9, r.name); inRange(r.period, .01, 40000, r.name); inRange(r.epoch, 2.39e6, 2.462e6, r.name); }
  const al = rows.variables.find(r => r.hip === 14576), ce = rows.variables.find(r => r.hip === 110991); assert(Math.abs(al.period - 2.8673) < 1e-3 && Math.abs(ce.period - 5.3663) < 1e-3); return rows.variables.length + ' stars';
});
test('exoplanets', () => {
  let planets = 0; for (const r of rows.exoplanets) { assert(r.planets.length); for (const p of r.planets) { planets++; assert.strictEqual(p.length, files.exoplanets.planetCols.length); inRange(p[1], .1, 4e8, r.name); inRange(p[2], 0, 90, r.name); inRange(p[6], 1988, 2026, r.name); } }
  const bright = rows.exoplanets.filter(r => r.hip && r.mag < 6 && hips.has(r.hip)); for (const r of bright) { const s = hips.get(r.hip); assert(sep(r.ra, r.dec, s[1], s[2]) < .1, r.name); }
  return `${rows.exoplanets.length} hosts, ${planets} planets, ${bright.length} naked-eye hosts matched by position`;
});
test('pulsars, black holes, supernovae', () => {
  for (const r of rows.pulsars) inRange(r.period, .0013, 20, r.id); const crab = rows.pulsars.find(r => r.id === 'J0534+2200'); assert(Math.abs(crab.period - .0334) < .0002 && sep(crab.ra, crab.dec, 83.633, 22.0145) < .01);
  for (const r of rows.blackholes) { assert(['confirmed', 'candidate', 'refuted'].includes(r.status)); if (r.massLo) assert(r.massLo <= r.massHi); assert(HEB.test(r.noteHe) && r.noteEn && /^https:/.test(r.url)); }
  for (const r of rows.supernova) { inRange(r.mag, -8, 12.5, r.id); assert(r.type); } const b = rows.supernova.find(r => r.id === 'SN 1989B'); assert(sep(b.ra, b.dec, 170.06, 12.99) < .1);
});

test('missions', () => {
  // Pioneer 11: JPL Horizons gives 118.54 au (used here), Heavens-Above 1.4 au more
  // Heavens-Above, spacecraft escaping the Solar System, read 2026-12-26: distance from the Sun, speed au/yr, RA, Dec
  const ref = { 'Voyager 1': [172.822, 3.568, 17 + 17 / 60, 12.05], 'Voyager 2': [144.796, 3.218, 20 + 7 / 60, -59.58], 'Pioneer 10': [142.581, 2.502, 5 + 13 / 60, 26], 'Pioneer 11': [119.935, 2.346, 18 + 55 / 60, -9.03], 'New Horizons': [66.376, 2.86, 19 + 18 / 60, -20.23] };
  for (const r of rows.missions) {
    assert(/^\d{4}-\d\d-\d\d$/.test(r.launch) && /^\d{4}-\d\d-\d\d$/.test(r.verified) && /^https:/.test(r.url)); for (const c of ['goalHe', 'statusHe']) assert(HEB.test(r[c]), r.id); for (const c of ['goalEn', 'statusEn']) assert(r[c] && !HEB.test(r[c]), r.id);
    if (!r.position) { assert(HEB.test(r.noPosHe) && r.noPosEn); continue; }
    const p = r.position, q = ref[r.id]; assert(p.approx === true); assert(Math.abs(Math.hypot(...p.r) - p.dist) < .01); assert(Math.abs(p.dist - q[0]) < (r.id === 'Pioneer 11' ? 1.5 : .1), r.id + ' ' + p.dist); assert(Math.abs(p.speed - q[1]) < .01, r.id + ' ' + p.speed); assert(sep(...p.dirNow, q[2] * 15, q[3]) < 1, r.id);
  }
  assert.strictEqual(rows.missions.filter(r => r.position).length, 5); return rows.missions.length + ' missions';
});
test('satellites and TLE checksums', () => {
  const sum = l => [...l.slice(0, 68)].reduce((s, c) => s + (/\d/.test(c) ? +c : c === '-' ? 1 : 0), 0) % 10, t = files.satnames.tle; assert.strictEqual(files.satnames.tleOld, true); assert.deepStrictEqual(t.map(r => r[0]), [25544, 48274, 20580]);
  for (const [id, , l1, l2, ep] of t) for (const l of [l1, l2]) { assert.strictEqual(l.length, 69); assert.strictEqual(sum(l), +l[68]); assert.strictEqual(+l.slice(2, 7), id); assert(ep.startsWith('2026-06')); }
  if (Orbit && Orbit.parseTLE) { const s = Orbit.parseTLE(t.map(r => `${r[1]}\n${r[2]}\n${r[3]}`).join('\n')); assert.strictEqual(s.length, 3); assert(s.every(x => x.ok)); assert.strictEqual(new Date(s[0].epoch).toISOString().slice(0, 16), t[0][4].slice(0, 16)); }
  for (const r of rows.satnames) inRange(r.stdMag, -3, 8, r.en); return rows.satnames.length + ' satellites';
});

test('planets, dwarf planets and moons', () => {
  for (const r of rows.planets) {
    assert(r.src in SOURCES, r.src); assert(['measured', 'estimated'].includes(r.flag)); assert(HEB.test(r.he));
    if (r.mass && r.rmean && r.density) { const d = r.mass / (4 / 3 * Math.PI * r.rmean ** 3) / 1e12; assert(Math.abs(d / r.density - 1) < .06, `${r.id} density ${d.toFixed(3)} listed ${r.density}`); }
    if (r.mass && r.vesc) { const v = Math.sqrt(2 * 6.6743e-20 * r.mass / (r.req || r.rmean)); assert(Math.abs(v / r.vesc - 1) < .06, `${r.id} escape ${v}`); }
  }
  const f = id => rows.planets.find(r => r.id === id); assert(f('Jupiter').moons >= 95 && f('Saturn').moons >= 274); for (const id in C.BODY) assert(f(id), id); return rows.planets.length + ' bodies';
});

const prose = [], both = (o, where) => { assert(o && typeof o.he === 'string' && typeof o.en === 'string' && o.he && o.en, where); prose.push([where, o]); };
test('facts.js', () => {
  for (const [k, b] of Object.entries(FACTS.body)) { both(b.found, k); both(b.why, k); for (const p of ['eye', 'bino', 'scope']) if (b[p]) both(b[p], k + p); }
  for (const k in C.BODY) for (const p of ['eye', 'bino', 'scope']) assert(FACTS.body[k][p], k + ' ' + p);
  for (const [k, s] of Object.entries(FACTS.star)) {
    assert(k in C.STAR, k + ' is not in content.js'); assert(s.src in SOURCES, s.src); both(s.text, k); both(s.look, k); assert(Array.isArray(s.disputed));
    for (const [f, lo, hi] of [['mass', .05, 60], ['radius', .1, 1200], ['temp', 2000, 40000], ['age', .5, 13500], ['lum', .001, 1e6], ['ly', 4, 3000]]) for (const v of [s.num[f]].flat()) { assert(v !== undefined, k + f); inRange(v, lo, hi, k + ' ' + f); }
    for (const v of Object.values(s.num)) if (Array.isArray(v)) assert(v.length === 2 && (v[1] === null || v[0] < v[1]), k);
  }
  const ids = new Set(rows.ngc.flatMap(r => [r.id, r.alt]).concat('LMC', 'SMC')); for (const [k, d] of Object.entries(FACTS.dso)) { assert(ids.has(k), k); assert(k in C.DSO, k + ' is not in content.js'); both(d.text, k); both(d.look, k); assert(d.src in SOURCES, d.src); inRange(d.year, -800, 2026, k); }
  for (const s of Object.values(SOURCES)) assert(s.title && /^https?:/.test(s.url) && s.license); const used = new Set([...Object.values(FACTS.star), ...Object.values(FACTS.dso), ...rows.planets].map(x => x.src)); for (const k in SOURCES) if (!used.has(k)) assert(['jplMoons', 'nssdc'].includes(k), 'unused source ' + k);
  return `${Object.keys(FACTS.body).length} bodies, ${Object.keys(FACTS.star).length} stars, ${Object.keys(FACTS.dso).length} deep-sky objects`;
});
test('language of the texts', () => {
  for (const [w, o] of prose) { assert(HEB.test(o.he), w + ' he'); assert(!HEB.test(o.en), w + ' en'); for (const s of [o.he, o.en]) { assert(!EMOJI.test(s), w); assert(!/[—֑-ׇ]/.test(s), w + ' dash or vowel points: ' + s); assert(!/ {2}|\s[.,]/.test(s), w + ' spacing: ' + s); } assert(!/\d-(?=\s|$)/.test(o.he), w + ' minus after the number: ' + o.he); }
  return prose.length * 2 + ' texts';
});
test('content-en.js covers content.js', () => {
  for (const [e, h, t] of [['star', 'STAR', v => v[1]], ['con', 'CON', v => v[2]], ['body', 'BODY', v => v[4]], ['jmoon', 'JMOON', v => v[4]], ['dtype', 'DTYPE', v => v]]) { assert.deepStrictEqual(Object.keys(EN[e]).sort(), Object.keys(C[h]).sort(), e); for (const k in EN[e]) { assert.strictEqual(!!EN[e][k], !!t(C[h][k]), e + ' ' + k); assert(!HEB.test(EN[e][k]), k); } }
  assert.deepStrictEqual(Object.keys(EN.dso).sort(), Object.keys(C.DSO).sort()); for (const k in EN.dso) { assert.strictEqual(!!EN.dso[k].name, !!C.DSO[k][0], k); assert.strictEqual(!!EN.dso[k].text, !!C.DSO[k][2], k); assert(!HEB.test(EN.dso[k].name + EN.dso[k].text)); }
});
console.log(`\n${n} checks passed`);
