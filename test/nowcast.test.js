const test = require('node:test'), assert = require('node:assert'), N = require('../nowcast.js'), S = N.N;
/** Discs of rain moving by (u, v) pixels each 10 minutes. */
const frames = (u, v, D, n = 5) => [...Array(n)].map((_, k) => { const z = new Uint8Array(S * S), a = n - 1 - k; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) for (const [cx, cy, r] of D) { const q = Math.hypot(x - (cx - u * a), y - (cy - v * a)) / r; if (q < 1) z[y * S + x] = Math.max(z[y * S + x], 40 - 15 * q); } return z; }), T = [0, 600, 1200, 1800, 2400], km = N.kmPx(32), run = (F, x, y, age = 0) => { const m = N.motion(F, T); return { m, r: N.read(N.series(F[F.length - 1], m, x, y, km, age)) }; };
const D = [[150, 256, 18], [300, 120, 25], [330, 380, 22], [90, 100, 20]];
test('pixel size at 32 degrees', () => assert.ok(Math.abs(km - .5186) < .001));
test('motion is found', () => { for (const [u, v] of [[14, 0], [0, 12], [-9, 7], [20, 14]]) { const m = N.motion(frames(u, v, D), T); assert.ok(Math.hypot(m.all.u - u, m.all.v - v) < 1.6, `${u},${v}: ${m.all.u},${m.all.v}`); } });
test('a missing picture does not double the speed', () => { const F = frames(12, 0, D, 6); F.splice(3, 1); const m = N.motion(F, [0, 600, 1200, 2400, 3000]); assert.ok(Math.abs(m.all.u - 12) < 1.6, String(m.all.u)); });
test('start and length of a shower', () => { const { r } = run(frames(14, 0, D), 256, 256); assert.equal(r.kind, 'maybe', 'an hour ahead is never sure'); assert.ok(Math.abs(r.start - 63) <= 7, 'start ' + r.start); assert.ok(Math.abs(r.stop - 89) <= 9 || r.stop === null, 'stop ' + r.stop); });
test('the age of the picture is taken off', () => { const a = run(frames(14, 0, D), 230, 256).r, b = run(frames(14, 0, D), 230, 256, 10).r; assert.ok(Math.abs(a.start - b.start - 10) <= 4, `${a.start} ${b.start}`); });
test('raining now, until it stops', () => { const { r } = run(frames(14, 0, D), 145, 256); assert.equal(r.kind, 'raining'); assert.ok(Math.abs(r.stop - 9) <= 5, 'stop ' + r.stop); });
test('rain that goes away is not announced', () => assert.equal(run(frames(-14, 0, D), 256, 256).r.kind, 'dry'));
test('no rain at all: no motion, dry', () => { const F = [0, 1, 2, 3, 4].map(() => new Uint8Array(S * S)); const { m, r } = run(F, 256, 256); assert.equal(m, null); assert.equal(r.kind, 'dry'); });
test('past the edge of the picture nothing is claimed', () => { const o = N.series(frames(14, 0, D)[4], N.motion(frames(14, 0, D), T), 4, 256, km, 0); assert.ok(o.length < 20); });
test('colours to dBZ', () => { const px = new Uint8ClampedArray(S * S * 4); px.set([0x88, 0xdd, 0xee, 255, 0xff, 0xee, 0, 255, 100, 100, 90, 60, 0xc1, 0, 0, 255]); assert.deepEqual([...N.decode(px).slice(0, 5)], [15, 35, 8, 50, 0]); });
test('the further ahead, the less sure', () => { assert.ok(N.chance(1, 10) > .7); assert.ok(N.chance(1, 60) < .3); assert.equal(N.chance(0, 0), .03); });
test('strength', () => { assert.ok(Math.abs(N.rate(23) - 1) < .02); assert.ok(Math.abs(N.rate(40) - 11.5) < .2); });
