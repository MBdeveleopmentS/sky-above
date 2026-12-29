// Rain in the next hour and a half at one point, from the last radar pictures. The motion of the rain is measured between pictures and carried on.
// Only arithmetic here: no page, no network, so it also runs in a worker and in tests. A picture is N x N reflectivity in dBZ (0: none), north up.
const Nowcast = (() => {
  const N = 512, M = 128, S = 8, B = 8, RAIN = 19, HORIZON = 90;
  // RainViewer "Universal Blue", from 15 dBZ up (rainviewer.com/api/color-schemes.html). Weaker echoes are half transparent and seldom reach the ground.
  const PAL = '88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e 005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff ff4eff ffffff'.split(' ').map(h => parseInt(h, 16));
  /** RGBA pixels to dBZ. */
  function decode(px) { const o = new Uint8Array(N * N), seen = new Map(); for (let i = 0; i < o.length; i++) { const a = px[i * 4 + 3]; if (a < 8) continue; if (a < 250) { o[i] = 8; continue; } const k = px[i * 4] << 16 | px[i * 4 + 1] << 8 | px[i * 4 + 2]; let v = seen.get(k); if (v === undefined) { let b = 1e9; PAL.forEach((c, j) => { const d = Math.abs((c >> 16) - (k >> 16)) + Math.abs((c >> 8 & 255) - (k >> 8 & 255)) + Math.abs((c & 255) - (k & 255)); if (d < b) { b = d; v = 15 + j; } }); seen.set(k, v); } o[i] = v; } return o; }
  /** Marshall-Palmer, mm per hour. */
  const rate = z => z < 15 ? 0 : Math.pow(Math.pow(10, z / 10) / 200, 1 / 1.6);
  const kmPx = lat => 40075.017 * Math.cos(lat * Math.PI / 180) / (N * 128);
  function small(f) { const o = new Float32Array(M * M), q = N / M; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const z = f[y * N + x]; if (z >= 15) o[(y / q | 0) * M + (x / q | 0)] += Math.min(z, 45) - 10; } for (let i = 0; i < o.length; i++) o[i] = Math.sqrt(o[i] / (q * q)); return o; }
  /** Motion per 10 minutes, in pixels of the full picture, on a B x B grid. Each place mixes the evidence of its neighbours, and a little of the whole picture. */
  function motion(frames, times) {
    const F = frames.map(small), W = 2 * S + 1, bs = M / B, num = new Float32Array(B * B * W * W), en = new Float32Array(B * B * W * W); let mass = new Float32Array(B * B);
    for (let k = 1; k < F.length; k++) { const a = F[k - 1], b = F[k], dt = (times[k] - times[k - 1]) / 600; if (dt < .4 || dt > 2.1) continue; const w = Math.pow(.8, F.length - 1 - k);
      const at = [], add = []; for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { const i = y * M + x; if (!a[i] && !b[i]) continue; const c = (y / bs | 0) * B + (x / bs | 0); at.push(i, x, y, c); if (a[i]) mass[c] += w * a[i]; }
      for (let j = -S; j <= S; j++) for (let i = -S; i <= S; i++) add.push(Math.round(i * dt), Math.round(j * dt));
      for (let p = 0; p < at.length; p += 4) { const v = a[at[p]], x = at[p + 1], y = at[p + 2], o = at[p + 3] * W * W; for (let t = 0, d = 0; d < add.length; t++, d += 2) { const X = x + add[d], Y = y + add[d + 1]; if (X < 0 || Y < 0 || X >= M || Y >= M) continue; const q = b[Y * M + X]; if (v) { num[o + t] += w * v * q * 2; en[o + t] += w * (v * v + q * q); } else if (q) en[o + t] += w * q * q * .25; } } }
    const tot = mass.reduce((s, v) => s + v, 0); if (tot < 12) return null;
    const pick = f => { const s = new Float32Array(W * W), e = new Float32Array(W * W); for (let c = 0; c < B * B; c++) { const w = f(c); if (w < 1e-4) continue; for (let t = 0; t < W * W; t++) { s[t] += w * num[c * W * W + t]; e[t] += w * en[c * W * W + t]; } }
      const q = s.map((v, t) => v / (e[t] + 1e-6)); let b = 0, bi = 0; for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) { let v = 0, n = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const g = (x ? 1 : 2) * (y ? 1 : 2); v += g * q[(j + y) * W + i + x]; n += g; } v /= n; if (v > b) { b = v; bi = j * W + i; } }
      const px = bi % W, py = bi / W | 0, sub = (l, c, r) => { const d = l - 2 * c + r; return d < -1e-6 ? Math.max(-.5, Math.min(.5, (l - r) / (2 * d))) : 0; }; return { u: (px - S + sub(q[bi - 1], q[bi], q[bi + 1])) * N / M, v: (py - S + sub(q[bi - W], q[bi], q[bi + W])) * N / M, q: b }; };
    const all = pick(() => 1), g = []; for (let c = 0; c < B * B; c++) { const cx = c % B, cy = c / B | 0; g.push(pick(d => { const r2 = (d % B - cx) ** 2 + ((d / B | 0) - cy) ** 2; return Math.exp(-r2 / 3) + .06; })); }
    // A place far off the common motion with a weak match follows the common motion.
    return { all, g: g.map(m => { const far = Math.hypot(m.u - all.u, m.v - all.v), k = Math.exp(-((far / 22) ** 2)) * Math.min(1, m.q / Math.max(.05, all.q)); return [all.u + (m.u - all.u) * k, all.v + (m.v - all.v) * k]; }) };
  }
  function at(m, x, y) { const bs = N / B, X = Math.max(0, Math.min(B - 1.001, x / bs - .5)), Y = Math.max(0, Math.min(B - 1.001, y / bs - .5)), i = X | 0, j = Y | 0, a = X - i, b = Y - j, G = (p, q) => m.g[Math.min(B - 1, q) * B + Math.min(B - 1, p)], L = k => (G(i, j)[k] * (1 - a) + G(i + 1, j)[k] * a) * (1 - b) + (G(i, j + 1)[k] * (1 - a) + G(i + 1, j + 1)[k] * a) * b; return [L(0), L(1)]; }
  /** Share of rain, and its strength, in a circle that grows with the time ahead: the further ahead, the less sure where the edge is. */
  function look(f, x, y, r) { let n = 0, h = 0, s = 0; const R = Math.ceil(r); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j); if (d > r) continue; const X = Math.round(x + i), Y = Math.round(y + j); if (X < 0 || Y < 0 || X >= N || Y >= N) return null; const w = 1 - d / (r + 1) * .6, z = f[Y * N + X]; n += w; if (z >= RAIN) { h += w; s += w * rate(z); } } return [h / n, h ? s / h : 0]; }
  /** Minute by minute from now: [minutes from now, chance 0..1, mm per hour]. x, y: the place in the picture; age: minutes since the last picture. */
  function series(last, m, x, y, km, age, step = 2) { const o = []; let px = x, py = y, t = 0; const back = to => { while (t < to) { const d = Math.min(2, to - t), v = m ? at(m, px, py) : [0, 0]; px -= v[0] * d / 10; py -= v[1] * d / 10; t += d; } };
    for (let q = 0; q <= HORIZON; q += step) { const T = q + age; back(T); const l = look(last, px, py, (1.1 + T * .055) / km); if (!l) break; o.push([q, l[0], l[1]]); } return o; }
  // How often rain really was at the place when the picture carried forward said so, by share of rain (docs/SCIENTIFIC_ACCURACY.md); and how fast that is lost with the minutes since the picture.
  const TRUE = [.03, .2, .26, .32, .37, .42, .48, .55, .62, .72, .85], chance = (s, lead = 0) => { const x = Math.max(0, Math.min(1, s)) * 10, i = Math.min(9, x | 0); return Math.max(.03, (TRUE[i] + (TRUE[i + 1] - TRUE[i]) * (x - i)) * Math.exp(-Math.max(0, lead - 5) / 40)); };
  /** In words that a person can use: raining now, when it starts, when it stops, how strong. */
  function read(o, age = 0) { const r = kinds(o); if (r.kind === 'unknown') return r; let p = 0; const a = r.kind === 'coming' || r.kind === 'raining' ? r.start : 0, b = r.stop ?? 1e9; for (const q of o) if (q[0] >= a && q[0] < b) p = Math.max(p, chance(q[1], q[0] + age)); r.p = p; if (r.kind === 'coming' && p < .3) { r.kind = 'maybe'; r.at = r.start; } if (r.kind === 'maybe' && p < .12) r.kind = 'dry'; return r; }
  function kinds(o) {
    if (!o.length) return { kind: 'unknown' }; const ON = .5, OFF = .32; const now = o[0][1] >= .42; let s = now ? 0 : -1, e = -1, i;
    if (!now) for (i = 0; i < o.length; i++) if (o[i][1] >= ON && (o[i + 1] || o[i])[1] >= ON * .9) { s = i; while (s > 0 && o[s - 1][1] >= .42) s--; break; }
    const end = o[o.length - 1][0]; if (s < 0) { const mx = o.reduce((a, b) => b[1] > a[1] ? b : a); return { kind: mx[1] >= .25 ? 'maybe' : 'dry', at: mx[0], chance: mx[1], until: end }; }
    for (i = s + 1; i < o.length; i++) if (o[i][1] < OFF && (o[i + 1] || o[i])[1] < OFF) { e = i; break; }
    const seg = o.slice(s, e < 0 ? o.length : e), mm = seg.reduce((a, q) => a + q[2] * q[1], 0) / Math.max(1e-6, seg.reduce((a, q) => a + q[1], 0)); return { kind: now ? 'raining' : 'coming', start: o[s][0], stop: e < 0 ? null : o[e][0], mm, peak: Math.max(...seg.map(q => q[2])), chance: Math.max(...seg.map(q => q[1])), until: end };
  }
  return { chance, N, decode, motion, at, series, read, rate, kmPx, look, RAIN, HORIZON };
})();
if (typeof module !== 'undefined') module.exports = Nowcast;
