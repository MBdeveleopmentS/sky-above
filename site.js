// Site: the observing spot as a place in space. Floor, balcony opening, buildings, terrain -> one directional mask that Core uses.
// Metres east (e) and north (n) of the saved position. Heights above the ground at the spot; the ground is taken as level nearby.
const Site = (() => {
  const RAD = Math.PI / 180, DEG = 180 / Math.PI, N = 720, wrap = d => ((d + 540) % 360 + 360) % 360 - 180;
  const blank = () => ({ floor: 0, floorH: 3, eye: 1.6, open: null, boxes: [], polys: [], terrain: null });
  const of = p => ({ ...blank(), ...(p.site || {}) }), eyeH = s => s.floor * s.floorH + s.eye;
  const corners = b => { const c = Math.cos(b.rot * RAD), s = Math.sin(b.rot * RAD); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const u = x * b.w / 2, v = y * b.d / 2; return [b.e + u * c + v * s, b.n - u * s + v * c]; }); };
  const inside = (P, x, y) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > y !== P[j][1] > y && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r; };
  const solids = s => [...s.boxes.map(b => ({ pts: corners(b), h: b.h, name: b.name, est: b.est, src: b })), ...s.polys.filter(b => !b.off).map(b => ({ pts: b.pts, h: b.h, name: b.name, est: b.est, src: b }))];
  /** Nearest and farthest distance from (x,y) along an azimuth to a polygon, or null. */
  function cast(P, x, y, sx, sy) { let near = Infinity, far = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const ax = P[j][0] - x, ay = P[j][1] - y, bx = P[i][0] - P[j][0], by = P[i][1] - P[j][1], q = sx * by - sy * bx; if (Math.abs(q) < 1e-9) continue; const t = (ax * by - ay * bx) / q, u = (ax * sy - ay * sx) / q; if (t > .05 && u >= 0 && u <= 1) { near = Math.min(near, t); far = Math.max(far, t); } } return far ? [near, far] : null; }
  const at = (a, i) => { const x = i / N * a.length, k = Math.floor(x), u = x - k; return a[k % a.length] * (1 - u) + a[(k + 1) % a.length] * u; };
  /** {horizon,ceiling}: 720 lower and upper limits in degrees, or nulls. x,y: metres moved from the spot. */
  function mask(p, x = 0, y = 0, floorEye) {
    const s = of(p), h = floorEye ?? eyeH(s), S = solids(s).filter(b => !inside(b.pts, x, y)), away = x || y; if (!S.length && !s.open && !s.terrain) return { horizon: p.horizon && !away ? p.horizon : null, ceiling: null };
    const lo = new Array(N).fill(0), up = s.open && !away ? new Array(N).fill(90) : null; for (const b of S) { b.r = b.pts.map(q => Math.atan2(q[0] - x, q[1] - y) * DEG); b.c = b.r[0]; b.a0 = Math.min(...b.r.map(a => wrap(a - b.c))); b.a1 = Math.max(...b.r.map(a => wrap(a - b.c))); }
    for (let i = 0; i < N; i++) { const az = i / N * 360, sx = Math.sin(az * RAD), sy = Math.cos(az * RAD); let v = 0; if (s.terrain) v = Math.max(v, at(s.terrain, i)); if (p.horizon && !away) v = Math.max(v, at(p.horizon, i)); for (const b of S) { const d = wrap(az - b.c); if (b.a1 - b.a0 < 170 && (d < b.a0 - .6 || d > b.a1 + .6)) continue; const c = cast(b.pts, x, y, sx, sy); if (c) v = Math.max(v, Math.atan2(b.h - h, b.h > h ? c[0] : c[1]) * DEG); } if (up) { const d = Math.abs(wrap(az - s.open.dir)); if (d > s.open.half) v = 90; else up[i] = s.open.up; } lo[i] = v; } return { horizon: lo, ceiling: up };
  }
  /** What stands in a direction: {type:'wall'|'ceiling'|'building'|'terrain'|'scan', name, dist, est}. */
  function what(p, az, alt) {
    const s = of(p); if (s.open) { if (Math.abs(wrap(az - s.open.dir)) > s.open.half) return { type: 'wall' }; if (alt > s.open.up) return { type: 'ceiling' }; } const h = eyeH(s); let r = null; for (const b of solids(s)) { if (inside(b.pts, 0, 0)) continue; const c = cast(b.pts, 0, 0, Math.sin(az * RAD), Math.cos(az * RAD)); if (!c) continue; const a = Math.atan2(b.h - h, c[0]) * DEG; if (a >= alt && (!r || c[0] < r.dist)) r = { type: 'building', name: b.name, dist: c[0], est: b.est, src: b.src }; } if (r) return r;
    const i = ((az % 360) + 360) % 360 / 360 * N; if (p.horizon && at(p.horizon, i) >= alt) return { type: 'scan' }; if (s.terrain && at(s.terrain, i) >= alt) return { type: 'terrain' }; return null;
  }
  // ---------- data from outside ----------
  const M = 111320, toEN = (la, lo, p) => [(lo - p.lon) * M * Math.cos(p.lat * RAD), (la - p.lat) * M];
  /** OpenStreetMap footprints. Heights: tagged, from the number of floors, or unknown (12 m assumed and marked). */
  async function buildings(p, r = 250) {
    const q = `[out:json][timeout:20];way(around:${r + 90},${p.lat.toFixed(3)},${p.lon.toFixed(3)})["building"];out tags geom;`, j = JSON.parse(await Net.raw('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q))); if (!Array.isArray(j.elements)) throw Error('format'); const out = [];
    for (const e of j.elements) { if (!e.geometry || e.geometry.length < 4) continue; const t = e.tags || {}, hh = parseFloat(t.height), fl = parseFloat(t['building:levels']); out.push({ id: 'w' + e.id, pts: e.geometry.slice(0, -1).map(g => toEN(g.lat, g.lon, p).map(x => +x.toFixed(1))), h: hh > 0 ? hh : fl > 0 ? +(fl * 3.1 + 1).toFixed(1) : 12, est: hh > 0 ? 'tag' : fl > 0 ? 'floors' : 'none', name: t.name || [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ') || '' }); } return out.filter(b => b.pts.some(q => Math.hypot(q[0], q[1]) < r) || inside(b.pts, 0, 0)); // asked around a rounded point, sorted out here
  }
  /** Terrain skyline from the Copernicus 90 m elevation model through Open-Meteo; Earth curvature and refraction included. */
  async function terrain(p, eye) {
    const D = [.4, .8, 1.5, 3, 5, 8, 12, 18, 27, 40, 60], az = 36, P = [[+p.lat.toFixed(3), +p.lon.toFixed(3)]]; for (let i = 0; i < az; i++) for (const d of D) { const a = i * 10 * RAD, la = P[0][0] + d * 1000 * Math.cos(a) / M; P.push([la, P[0][1] + d * 1000 * Math.sin(a) / (M * Math.cos(p.lat * RAD))]); } const z = []; for (let i = 0; i < P.length; i += 100) { const c = P.slice(i, i + 100), j = JSON.parse(await Net.raw(`https://api.open-meteo.com/v1/elevation?latitude=${c.map(q => q[0].toFixed(4)).join(',')}&longitude=${c.map(q => q[1].toFixed(4)).join(',')}`)); if (!Array.isArray(j.elevation) || j.elevation.length !== c.length) throw Error('format'); z.push(...j.elevation); }
    const out = []; for (let i = 0; i < az; i++) { let m = 0; D.forEach((d, k) => { const x = d * 1000, dz = z[1 + i * D.length + k] - z[0] - eye - .87 * x * x / 12742000; m = Math.max(m, Math.atan2(dz, x) * DEG); }); out.push(+m.toFixed(2)); } return { deg: out, ground: z[0] };
  }
  /** Where to stand: spots on a grid around, ranked by how long the object is clear tonight. */
  function spots(p, track, radius = 60) { const s = of(p), S = solids(s), out = [], step = Math.max(8, radius / 5), eval_ = (x, y, eye) => { const m = mask(p, x, y, eye); let n = 0, first = null, last = null, run = 0, best = 0; for (const q of track) { const lo = m.horizon ? m.horizon[Math.round(q.az * 2) % 720] ?? at(m.horizon, q.az * 2) : 0, up = m.ceiling ? m.ceiling[Math.round(q.az * 2) % 720] : 90; if (q.ok && q.alt > lo && q.alt < up) { n++; run++; first ??= q.t; last = q.t; best = Math.max(best, run); } else run = 0; } return { x, y, n, best, first, last }; }; const here = eval_(0, 0); for (let x = -radius; x <= radius; x += step) for (let y = -radius; y <= radius; y += step) { const d = Math.hypot(x, y); if (d < 5 || d > radius || S.some(b => inside(b.pts, x, y))) continue; const r = eval_(x, y, 1.6); r.d = d; r.az = (Math.atan2(x, y) * DEG + 360) % 360; out.push(r); } return { here, list: out.filter(r => r.n).sort((a, b) => b.n - a.n - (b.d - a.d) * .02 * 0 || a.d - b.d) }; }
  return { of, eyeH, mask, what, corners, solids, inside, buildings, terrain, spots, blank };
})();
if (typeof window !== 'undefined') window.Site = Site; if (typeof module !== 'undefined') module.exports = Site;
