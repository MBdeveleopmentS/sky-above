// node test/explore3d.test.js : numbers behind the 3D scenes against Astronomy Engine and textbook values.
const assert = require('assert'), path = require('path'), root = path.join(__dirname, '..');
globalThis.Astronomy = require(path.join(root, 'astronomy.js')); try { globalThis.Orbit = require(path.join(root, 'orbit.js')); } catch { }
require(path.join(root, 'explore3d.js'));
const A = Astronomy, M = Explore3D._math, G = Earth3D._math, len = v => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), DEG = Math.PI / 180;
const ang = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b) / len(a) / len(b)))) / DEG;
const T0 = Date.UTC(2026, 11, 27, 14), P = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'], ok = s => console.log('ok  ' + s);
let worst = 0;
for (const ms of [T0, Date.UTC(1950, 5, 1), Date.UTC(2100, 0, 1)]) for (const id of ['Earth', ...P]) {
  const t = A.MakeTime(new Date(ms)), ref = A.RotateVector(A.Rotation_EQJ_ECL(), A.HelioVector(id, t)), v = M.ephemeris.planet(id, t); worst = Math.max(worst, len(sub(v, [ref.x, ref.y, ref.z])) / len(v));
}
assert(worst < 1e-7, worst); ok(`planet positions equal HelioVector (relative difference ${worst.toExponential(1)})`);
// orbit curves against direct ephemeris, away from the sample points
for (const id of ['Mercury', 'Earth', 'Jupiter', 'Neptune']) { const o = M.createOrbit(ms => M.ephemeris.planet(id, A.MakeTime(new Date(ms))), M.PLANETS[id].T); o.build(T0); let w = 0; for (let s = -.5; s <= .5; s += .0371) { const ms = T0 + s * o.period, v = M.ephemeris.planet(id, A.MakeTime(new Date(ms))); w = Math.max(w, len(sub(o.at(ms), v)) / len(v)); } assert(w < 5e-6, id + w); ok(`${id} orbit curve within ${w.toExponential(1)} of the ephemeris`); }
// as seen from the Earth in the scene: elongation, side of the Sun, order in ecliptic longitude
for (const ms of [T0, Date.UTC(2027, 7, 2, 10), Date.UTC(2040, 8, 8)]) {
  const t = A.MakeTime(new Date(ms)), E = M.ephemeris.planet('Earth', t), sun = E.map(x => -x), lon = v => (Math.atan2(v[1], v[0]) / DEG + 360) % 360, scene = {}, ref = {};
  for (const id of P) { const g = sub(M.ephemeris.planet(id, t), E); scene[id] = lon(g); const e = A.GeoVector(id, t, false), r = A.RotateVector(A.Rotation_EQJ_ECL(), e); ref[id] = lon([r.x, r.y, r.z]); assert(Math.abs(ang(g, sun) - A.AngleFromSun(id, t)) < .02, id); }
  const order = o => Object.keys(o).sort((a, b) => o[a] - o[b]).join(' '); assert.equal(order(scene), order(ref)); ok('order and elongation from Earth, ' + new Date(ms).toISOString().slice(0, 10) + ': ' + order(scene));
}
// body axes
{ const t = A.MakeTime(new Date(T0)), [p, e, n] = M.bodyAxes('Earth', T0); assert(Math.abs(ang(n, [0, 0, 1]) - 23.44) < .02); assert(Math.abs(dot(p, e)) < 1e-9);
  const s = M.ephemeris.planet('Earth', t).map(x => -x), lon = Math.atan2(dot(s, e), dot(s, p)) / DEG, lat = Math.asin(dot(s, n) / len(s)) / DEG, g = G.subPoint('Sun', T0);
  assert(Math.abs(lat - g.lat) < .03 && Math.abs(lon - g.lon) < .05, [lat, g.lat, lon, g.lon].join()); ok(`Earth in the solar system faces the Sun like Earth3D: ${lat.toFixed(2)}, ${lon.toFixed(2)}`);
  assert(Math.abs(ang(M.bodyAxes('Uranus', T0)[2], [0, 0, 1]) - 82.2) < .3); ok('Uranus lies on its side');
  const m = M.ephemeris.Moon(t), ax = M.bodyAxes('Moon', T0); assert(ang(ax[0], m.map(x => -x)) < 10); ok('the Moon keeps its near side to the Earth'); }
// the equinox: the Sun over the equator, and at 12:00 UTC over the meridian given by the equation of time
{ const eq = A.Seasons(2026).mar_equinox.date.getTime(), s = G.subPoint('Sun', eq); assert(Math.abs(s.lat) < .003, s.lat);
  const noon = G.subPoint('Sun', Date.UTC(2026, 2, 20, 12)); assert(Math.abs(noon.lon - 7.45 / 4) < .1, noon.lon); ok(`equinox: Sun over latitude ${s.lat.toFixed(4)}; at 12:00 UTC over longitude ${noon.lon.toFixed(2)}`);
  const jun = G.subPoint('Sun', A.Seasons(2026).jun_solstice.date.getTime()); assert(Math.abs(jun.lat - 23.436) < .01); ok('June solstice: ' + jun.lat.toFixed(3));
  const hor = A.Horizon(A.MakeTime(new Date(T0)), new A.Observer(G.subPoint('Moon', T0).lat, G.subPoint('Moon', T0).lon, 0), ...(() => { const q = A.Equator('Moon', A.MakeTime(new Date(T0)), new A.Observer(G.subPoint('Moon', T0).lat, G.subPoint('Moon', T0).lon, 0), true, true); return [q.ra, q.dec]; })()); assert(hor.altitude > 89.9, hor.altitude); ok('sub-lunar point: Moon at altitude ' + hor.altitude.toFixed(2)); }
if (globalThis.Orbit) { const m = require(path.join(root, 'data/k/minor.json')), row = m.rows.find(r => r[3] === 'Ceres'), el = Object.fromEntries(m.cols.map((c, i) => [c, row[i]]).filter(q => q[1] != null)), v = M.minorAt(el, T0), path_ = M.minorPath(el, el.q, 4000); assert(Math.min(...path_.map(p => len(sub(p, v)))) < .003); ok('Ceres lies on its drawn orbit'); }
