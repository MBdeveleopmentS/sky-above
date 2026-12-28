// Sky: the live map. Rendering, view, pointer input, phone orientation. Positions come from Core only.
const Sky = (() => {
const $ = i => document.getElementById(i), RAD = Math.PI / 180, DEG = 180 / Math.PI;
const { dot, cross, norm, wrap, clamp, azalt, enu, vec } = Core;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), mulV = Core.apply;
const mulM = (P, Q) => P.map(r => [0, 1, 2].map(j => r[0] * Q[0][j] + r[1] * Q[1][j] + r[2] * Q[2][j]));
const tr = M => [0, 1, 2].map(i => [M[0][i], M[1][i], M[2][i]]), flat = M => new Float32Array([...M[0], ...M[1], ...M[2]]);
const iso = s => '\u2066' + s + '\u2069', fx = (x, d) => x.toFixed(d);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const hooks = {}; const on = (n, f) => (hooks[n] ||= []).push(f), emit = (n, ...a) => (hooks[n] || []).forEach(f => f(...a));

// ---------- preferences and place ----------
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('sky.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('sky.' + k, JSON.stringify(v)); } catch { } } };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, cityName = c => T(c[0], c[1]);
const home = CITY.find(c => c[4] === zone) || CITY[0];
let place = store.get('place', { name: home[0], en: home[1], lat: home[2], lon: home[3], tz: home[4], alt: null, source: 'default' });
const opt = Object.assign({ lines: true, names: true, photos: true, grid: false, eq: false, ecl: false, bounds: false, ground: true, day: false, red: false, dark: 2, sats: true, minor: true, dens: 1, mode: 'map', air: 1, theme: 'space', quality: 'auto', flipX: false, flipY: false, kit: 0 }, store.get('opt', {}));
const saveOpt = () => store.set('opt', opt);
const BORT = [8, 6, 4, 2], SKYQ = [['מרכז עיר', 'City centre', 4.1, .10, 1], ['פרברים', 'Suburbs', 5.1, .4, .5], ['כפר', 'Countryside', 6.1, 1, .12], ['מדבר', 'Desert', 6.8, 1.45, 0]];
let kits = store.get('kits', [{ name: '10×50', type: 'bino', aperture: 50, mag: 10, afov: 65 }, { name: '130/650', type: 'scope', aperture: 130, focal: 650, eyepiece: 25, afov: 52, barlow: 1, mirror: 'inverted' }]);
const kitOf = k => { if (!k) return { type: 'eye' }; const mag = k.type === 'bino' ? k.mag : k.focal * (k.barlow || 1) / k.eyepiece; return { ...k, mag, field: k.afov / mag, exit: k.aperture / mag, dawes: 116 / k.aperture }; };
/** Sky darkness guessed from the nearest listed town, until the person sets it. */
const SMALL = /Mitzpe Ramon|Katzrin/, TOWN = /Eilat|Safed|Kiryat Shmona|Ariel|Arad|Dimona|Afula|Tiberias|Nahariya/;
function guessDark(p) { let r = 2; for (const c of CITY) { const d = Math.hypot(c[2] - p.lat, (c[3] - p.lon) * Math.cos(p.lat * RAD)) * 111.2, k = SMALL.test(c[1]) ? 2 : TOWN.test(c[1]) ? (d < 7 ? 1 : 2) : d < 9 ? 0 : d < 25 ? 1 : 2; if (k < r) r = k; } return r; }
const mapSky = () => SKYQ[opt.mode === 'map' && !store.get('darkSet', false) ? 2 : opt.dark]; // the chart stays rich in the city
function applyPlace() { if (!store.get('darkSet', false)) opt.dark = guessDark(place); Core.setObserver({ lat: place.lat, lon: place.lon, alt: place.alt ?? 100, tz: place.tz, name: place.name, source: place.source, acc: place.acc ?? null, ...maskOf(place), bortle: BORT[opt.dark], kit: kitOf(opt.mode === 'scope' || opt.mode === 'bino' ? kits.find(k => k.type === opt.mode) : kits[opt.kit - 1]) }); bodySim = 0; }
/** Skyline used everywhere: the higher of the scanned profile, terrain and buildings, plus what is overhead. See site.js. */
let hzData = null; function maskOf(p) { const m = window.Site ? Site.mask(p) : { horizon: p.horizon || null, ceiling: null }; hzData = null; if (m.horizon || m.ceiling) { const N = (m.horizon || m.ceiling).length, lo = m.horizon || Array(N).fill(-90), up = m.ceiling || Array(N).fill(90); hzData = new Float32Array(N * 2); for (let i = 0; i < N; i++) { hzData[i * 2] = lo[i]; hzData[i * 2 + 1] = up[i]; } } return m; }
function setPlace(p, quiet) { place = p; applyPlace(); store.set('place', p); emit('place', p, quiet); }

// ---------- clock: monotonic, never confused with the present ----------
let simBase = Date.now(), realBase = performance.now(), rate = 1, epoch0 = Date.now() - performance.now();
const simNow = () => simBase + (performance.now() - realBase) * rate;
const live = () => rate === 1 && Math.abs(simNow() - Date.now()) < 1500;
const setSim = (ms, r = rate) => { simBase = ms; realBase = performance.now(); rate = r; emit('time'); };
const goLive = () => setSim(Date.now(), 1);
document.addEventListener('visibilitychange', () => { if (!document.hidden && rate === 1 && Math.abs(simNow() - Date.now()) < 36e5 * 24 && wasLive) goLive(); wasLive = live(); });
let wasLive = true;

// ---------- objects ----------
const bodies = {}, objs = [];
const GREEK = { Alp: ['α', 'אלפא', 'alpha'], Bet: ['β', 'בטא', 'beta'], Gam: ['γ', 'גמא', 'gamma'], Del: ['δ', 'דלתא', 'delta'], Eps: ['ε', 'אפסילון', 'epsilon'], Zet: ['ζ', 'זטא', 'zeta'], Eta: ['η', 'אטא', 'eta'], The: ['θ', 'תטא', 'theta'], Iot: ['ι', 'יוטא', 'iota'], Kap: ['κ', 'קפא', 'kappa'], Lam: ['λ', 'למדא', 'lambda'], Mu: ['μ', 'מיו', 'mu'], Nu: ['ν', 'ניו', 'nu'], Xi: ['ξ', 'קסי', 'xi'], Omi: ['ο', 'אומיקרון', 'omicron'], Pi: ['π', 'פאי', 'pi'], Rho: ['ρ', 'רו', 'rho'], Sig: ['σ', 'סיגמא', 'sigma'], Tau: ['τ', 'טאו', 'tau'], Ups: ['υ', 'אופסילון', 'upsilon'], Phi: ['φ', 'פי', 'phi'], Chi: ['χ', 'כי', 'chi'], Psi: ['ψ', 'פסי', 'psi'], Ome: ['ω', 'אומגה', 'omega'] };
for (const id in BODY) { const o = { k: 'body', kind: 'body', id, he: BODY[id][0], en: id === 'Sun' ? 'Sun' : id, mag: 0, v: [1, 0, 0], rank: -5 }; bodies[id] = o; objs.push(o); }
const jm = Object.keys(JMOON).map(id => { const m = JMOON[id], o = { k: 'jm', kind: 'jm', id, he: m[0], en: m[1], mag: m[2], v: [1, 0, 0], rank: 3, at: () => o.v }; objs.push(o); return o; });
const name = o => LANG === 'he' ? o.he : o.en || o.he;
let bodyAt = -1e15, bodySim = 0, planetSet = Gfx && Gfx.starSet(new Float32Array(5), true), sats = [], minors = [], radiants = [];
function updateBodies(ms) {
  if (Math.abs(ms - bodySim) < 400 && performance.now() - bodyAt < 1e5) return; bodySim = ms; bodyAt = performance.now();
  const S = Core.body('Sun', ms), sp = S.v.map(x => x * S.dist);
  for (const id in bodies) { const b = bodies[id], q = id === 'Sun' ? S : Core.body(id, ms); Object.assign(b, q); const p = b.v.map(x => x * b.dist); b.rad = b.diam / 2 * RAD; b.L = id === 'Sun' ? b.v.map(x => -x) : norm([sp[0] - p[0], sp[1] - p[1], sp[2] - p[2]]); if (!b.ax || Math.abs(ms - b.axT) > 1500) { b.axT = ms; b.ax = Core.bodyAxes(id, ms, b.dist); } }
  const J = bodies.Jupiter, KM = Astronomy.KM_PER_AU, m = Astronomy.JupiterMoons(Core.time(ms - J.dist * 499004.8)), jp = J.v.map(x => x * J.dist), sh = J.L.map(x => -x); J.spots = [];
  for (const o of jm) { const q = m[o.id], f = [q.x, q.y, q.z]; o.off = f; const p = f.map((x, i) => jp[i] + x); o.v = norm(p); o.dist = Math.hypot(...p); o.rad = Math.asin(JMOON[o.id][3] / (o.dist * KM)); const R = 71492 / KM, behind = u => { const z = dot(f, u), c = [f[0] - u[0] * z, f[1] - u[1] * z, f[2] - u[2] * z]; return [z, Math.hypot(...c) / R]; }, a = behind(J.v), s = behind(sh); o.hid = a[1] < .97 && a[0] > 0; o.dark = s[1] < .97 && s[0] > 0; if (s[0] < 0 && s[1] < 1) { const z = -Math.sqrt(1 - s[1] ** 2) * R - s[0]; J.spots.push({ p: f.map((x, i) => (x + sh[i] * z) / R), r: JMOON[o.id][3] / 71492 }); } }
}
const pos = o => o.k === 'body' || o.k === 'jm' || o.k === 'sat' || o.k === 'minor' ? o.v : Core.aberr(o.v, fr ? fr.ms : simNow());

// ---------- catalogues ----------
let bright, mid, brightObjs = [], lines = {}, bounds = null, dso = [], conList = [], photos = [], pagePics = {}, ready = false; const tiles = {}, know = {}; let tileLoads = 0;
const unpack = j => { const s = atob(j.d), n = j.n, f = new Float32Array(n * 5); for (let i = 0; i < n; i++) { const o = i * 8, c = k => s.charCodeAt(o + k), ra = (c(0) + c(1) * 256 + c(2) * 65536 + .5) / 16777216 * 2 * Math.PI, de = ((c(3) + c(4) * 256 + c(5) * 65536 + .5) / 16777216 - .5) * Math.PI, q = Math.cos(de); f[i * 5] = q * Math.cos(ra); f[i * 5 + 1] = q * Math.sin(ra); f[i * 5 + 2] = Math.sin(de); f[i * 5 + 3] = c(6) / 16; f[i * 5 + 4] = c(7) / 80 - .5; } return f; };
const getJ = u => fetch(u).then(r => { if (!r.ok) throw Error(u + ' ' + r.status); return r.json(); });
/** Knowledge table as objects: {cols,rows} -> [{col:value}] */
async function table(n) { if (know[n]) return know[n]; const j = await getJ(`data/k/${n}.json`); const rows = (j.rows || []).map(r => Array.isArray(r) ? Object.fromEntries(j.cols.map((c, i) => [c, r[i]])) : r); rows.meta = { source: j.source, license: j.license, retrieved: j.retrieved, dataDate: j.dataDate }; rows.raw = j; return know[n] = rows; }
const countTo = (a, lim) => { let lo = 0, hi = a.length / 5; while (lo < hi) { const m = lo + hi >> 1; a[m * 5 + 3] <= lim ? lo = m + 1 : hi = m; } return lo; };
const dim = d => { const p = String(d).split('x').map(parseFloat); return [p[0] || 5, p[1] || p[0] || 5]; };
const keysOf = o => o.keys = [o.he, o.en, o.desig, ...(o.alt || [])].filter(Boolean).map(fold);
async function load() {
  const [st, ln, ds] = await Promise.all(['data/stars.json', 'data/lines.json', 'data/dso.json'].map(getJ)), f = new Float32Array(st.length * 5);
  st.forEach((s, i) => {
    const v = vec(s[1], s[2]); f.set([...v, s[3], s[4] ?? .5], i * 5); const g = s[7] && GREEK[s[7].split('-')[0]], n = s[7] && s[7].split('-')[1] || '', c = CON[s[9]], k = STAR[s[10]];
    const bay = g && c ? `${g[0]}${n} ${c[1]}` : s[8] && c ? `${s[8]} ${c[1]}` : s[0] ? 'HIP ' + s[0] : '';
    const o = { k: 'star', kind: 'star', id: 'HIP' + s[0] + '_' + i, hip: s[0], v, ra: s[1], dec: s[2], mag: s[3], ci: s[4], pc: s[5], sp: s[6], con: s[9], proper: s[10], he: k ? k[0] : (s[10] && iso(s[10])) || (g && c ? `${g[1]}${n ? ' ' + n : ''} ב${c[0].replace(/^ה/, "")}` : iso(bay)), en: s[10] || bay, desig: bay, named: !!s[10], g: g && g[0] + n, rank: s[10] ? s[3] : 6 + s[3] };
    if (g && c) o.alt = [`${g[2]} ${c[1]}`, `${g[1]} ${c[0]}`, `${g[1]} ב${c[0].replace(/^ה/, "")}`]; else o.alt = [bay]; if (s[0]) o.alt.push('hip ' + s[0]); brightObjs.push(o);
  });
  for (const o of brightObjs) if (!o.proper && !o.desig) { const m = brightObjs.find(x => x !== o && x.named && dot(x.v, o.v) > .9999999); o.he = m ? `בן לוויה של ${m.he}` : 'כוכב ללא שם'; o.en = m ? `Companion of ${m.en}` : 'Unnamed star'; o.rank += 4; }
  objs.push(...brightObjs); if (Gfx) { bright = Gfx.starSet(f); bright.a = f; }
  const byDist = (c, v) => brightObjs.filter(o => o.con === c && dot(o.v, v) > .5);
  for (const id in ln) {
    lines[id] = ln[id].map(l => { const o = []; l.forEach((p, i) => { const v = vec(p[0], p[1]); if (i) { const a = o[o.length - 1], n = Math.ceil(Math.acos(clamp(dot(a, v), -1, 1)) * DEG / 6); for (let k = 1; k < n; k++) o.push(norm(mix(a, v, k / n))); } o.push(v); }); return o; });
    const c = CON[id]; if (!c) continue; const pts = ln[id].flat().map(p => vec(p[0], p[1])); let v = norm(pts.reduce((a, p) => a.map((x, i) => x + p[i]), [0, 0, 0])); if (id === 'Ser') v = vec(236, 10);
    const o = { k: 'con', kind: 'con', id, he: c[0], en: c[1], v, r: Math.max(...pts.map(p => Math.acos(clamp(dot(p, v), -1, 1)))) * DEG, mag: Math.min(9, ...byDist(id, v).map(s => s.mag)), rank: 1.5 }; conList.push(o); objs.push(o);
  }
  const E = window.EN || { dso: {} }, add = (n, d, alt, type, mag, dm, ra, dec) => { const x = DSO[n] || []; const o = { k: 'dso', kind: 'dso', id: n, he: x[0] || (DTYPE[type] || 'עצם') + ' ' + n, en: (E.dso[n] && E.dso[n].name) || alt || n, desig: n + (d ? ` · ${d}` : ''), alt: [n, d, alt, n.replace(' ', '')].filter(Boolean), v: vec(ra, dec), ra, dec, mag, dim: dm, size: dim(dm), type, ly: x[1], rank: x[0] ? 2.5 : 5 }; dso.push(o); objs.push(o); };
  ds.o.forEach(d => add(...d)); DSO_EXTRA.forEach(d => add(d[0], '', '', d[1], d[2], d[3], d[4], d[5]));
  for (const n in ds.p || {}) { const [file, credit] = ds.p[n]; pagePics[n] = { n, credit, url: file.join('|') }; const o = dso.find(o => o.id === n); if (o) o.credit = credit; }
  for (const n in ds.t) { const [file, c, credit] = ds.t[n], cs = c.map(p => vec(p[0], p[1])); photos.push({ n, credit, url: file.join('|'), v: norm(cs.reduce((a, p) => a.map((x, i) => x + p[i]), [0, 0, 0])), size: Math.acos(clamp(dot(cs[0], cs[2]), -1, 1)) * DEG / 1.414, cs }); const o = dso.find(o => o.id === n); if (o) o.credit = credit || 'Stellarium'; }
  objs.forEach(keysOf); ready = true; emit('ready');
  if (Gfx) getJ('data/mid.json').then(j => { const a = unpack(j); mid = Gfx.starSet(a); mid.a = a; });
}
function addObjs(list) { for (const o of list) { keysOf(o); objs.push(o); } }
function wantTiles(F) {
  if (view.fov > 14 || F.lim < 8.6) return; const c = mulV(tr(F.H), F.e0), dec = Math.asin(clamp(c[2], -1, 1)) * DEG, ra = (Math.atan2(c[1], c[0]) * DEG + 360) % 360, r = view.fov * Math.max(W, H_) / Math.min(W, H_) * .6, need = new Set();
  for (let d = Math.max(0, Math.floor((dec - r + 90) / 30)); d <= Math.min(5, Math.floor((dec + r + 90) / 30)); d++) { const e = Math.min(89.9, Math.abs(dec) + r), w = e > 85 ? 180 : r / Math.cos(e * RAD); for (let k = Math.floor((ra - w) / 60); k <= Math.floor((ra + w) / 60); k++) need.add(d * 6 + ((k % 6) + 6) % 6); }
  for (const i of need) { const t = tiles[i]; if (t) { t.used = performance.now(); continue; } if (tileLoads > 2) continue; tileLoads++; tiles[i] = { used: performance.now() }; getJ(`data/t${i}.json`).then(j => { const a = unpack(j); tiles[i].set = Gfx.starSet(a); tiles[i].set.a = a; }).catch(() => setTimeout(() => delete tiles[i], 8000)).finally(() => tileLoads--); }
  const have = Object.keys(tiles).filter(i => tiles[i].set && !need.has(+i)); if (have.length > (lean ? 2 : 5)) { have.sort((a, b) => tiles[a].used - tiles[b].used); Gfx.starDrop(tiles[have[0]].set); delete tiles[have[0]]; } F.need = need;
}

// ---------- view ----------
const view = { az: 180, alt: 35, fov: 70, cx: 0, cy: 0 }; let W = 1, H_ = 1, dpr = 1, dprMax = 2, lean = false, sel = null, track = false, fly = null, vel = [0, 0], insets = { top: 0, bottom: 0 };
const FMIN = .004, FMAX = 130;
const sensor = { on: false, F: null, U: null, tF: null, tU: null, auto: 0, man: store.get('man', 0), manAlt: store.get('manAlt', 0), abs: false, got: 0, calib: false, acc: null, err: null, raw: null };
let ar = null; // {f: focal length in CSS px} while the camera is behind the map
function camBasis() {
  let R, F; if (sensor.on && sensor.F) { F = sensor.F; R = norm(cross(F, sensor.U)); } else { F = enu(view.az, view.alt); R = [Math.cos(view.az * RAD), -Math.sin(view.az * RAD), 0]; } let U = cross(R, F);
  if (opt.mode === 'scope' && !ar) { const m = (kits.find(k => k.type === 'scope') || {}).mirror; if (m === 'mirror' || m === 'inverted') R = R.map(x => -x); if (m === 'inverted') U = U.map(x => -x); } return [R, U, F];
}
let cover = () => ({ side: 0, bottom: H_ - 64 }); // screens.js reports what panels cover
function centre() { if (ar) return [W / 2, H_ / 2]; const c = cover(); return [(W - c.side) / 2, c.side ? H_ / 2 : (Math.min(70, H_ * .1) + c.bottom) / 2]; }
let fr = null, limNow = 6;
function frame(ms = simNow()) {
  updateBodies(ms); const H = Core.frame(ms), E = camBasis(), K = ar ? ar.f : Math.min(W, H_) / 2 / Math.tan(view.fov * RAD / 4), q = mapSky(); let lim = Math.min(12.6, q[2] + (opt.dens - 1) * 1.2 + 1.12 * Math.max(0, Math.log2(62 / view.fov)));
  if (opt.mode !== 'map' && !ar) { const s = Core.skyState(ms); lim = Core.nelm(Core.skyMag(ms, E[2][2] > .05 ? E[2] : enu(view.az, 20), s.sun, s.moon)) + (opt.mode === 'eye' ? 0 : Core.kitGain()); lim = Math.min(lim, 12.8); }
  fr = { ms, t: Core.time(ms), H, E, V: mulM(E, H), Vt: null, K, lim, cx: view.cx, cy: view.cy, e0: E[2], refr: opt.air * Core.refrScale(), rect: !!ar }; fr.Vt = tr(fr.V); return fr;
}
const toView = v => mulV(fr.E, opt.air < .02 ? mulV(fr.H, v) : Core.refract(mulV(fr.H, v)));
function put(d) { const z = d[2]; if (fr.rect) { if (z < .12) return null; const s = fr.K / z; return [fr.cx + d[0] * s, fr.cy - d[1] * s, z]; } if (z < -.7) return null; const s = fr.K / (1 + z); return [fr.cx + d[0] * s, fr.cy - d[1] * s, z]; }
const project = v => put(toView(v)), projectE = e => put(mulV(fr.E, e));
function unprojectE(x, y) { const a = (x - fr.cx) / fr.K, b = (fr.cy - y) / fr.K; if (fr.rect) return norm(mulV(tr(fr.E), [a, b, 1])); const r = a * a + b * b; return mulV(tr(fr.E), [2 * a / (1 + r), 2 * b / (1 + r), (1 - r) / (1 + r)]); }
function unproject(x, y) { const e = unprojectE(x, y), [az, alt] = azalt(e), t = alt - Core.refraction(alt - Core.refraction(alt)); return mulV(tr(fr.H), enu(az, t)); }
const localScale = p => fr.rect ? fr.K / p[2] : fr.K / (1 + p[2]);
const altOf = v => dot(fr.H[2], v), hidden = v => opt.ground && !ar && (() => { const e = mulV(fr.H, v), l = azalt(e); return Core.masked() ? l[1] < -.5 || Core.room(l[0], l[1], .5) < 0 : l[1] + .5 < 0; })();

// ---------- draw ----------
const cv = $('ov'), g = cv.getContext('2d');
function resize() { W = innerWidth; H_ = innerHeight; dpr = Math.min(devicePixelRatio || 1, dprMax); cv.width = W * dpr; cv.height = H_ * dpr; const c = centre(); view.cx = c[0]; view.cy = c[1]; }
const CI = { Mars: 1.45, Jupiter: .85, Saturn: 1.0, Venus: .8, Mercury: .95, Uranus: .5, Neptune: .4 };
function drawBodies(dayK) {
  const pts = [], F = fr, order = Object.values(bodies).sort((a, b) => b.dist - a.dist);
  for (const o of jm) if (!o.hid && !o.dark && view.fov < 12) pts.push(...o.v, o.mag - 1.4, .8);
  for (const b of order) { const p = project(b.v); if (!p) continue; const r = b.rad * localScale(p), big = b.id === 'Sun' || b.id === 'Moon', shown = big && opt.mode === 'map' ? Math.max(r, 8) : r; b.px = shown;
    if (!big && r < 9) pts.push(...b.v, Math.max(b.mag, -4.6) + (r > 2 ? (r - 2) * 1.6 : 0), CI[b.id]); if (b.id === 'Sun' && r < 60) pts.push(...b.v, -9, .55); if (b.id === 'Moon') pts.push(...b.v, -1 - 6 * b.phase + (r > 14 ? (r - 14) * .5 : 0), .55); }
  for (const s of sats) if (s.v && s.up && s.lit > .02 && s.mag < 7.5) pts.push(...s.v, s.mag, .6); for (const m of minors) if (m.v && m.mag < Math.max(F.lim, 6)) pts.push(...m.v, m.mag, .8);
  const lim = opt.mode === 'map' ? Math.min(F.lim - dayK * 5.5, 7.2) : Math.min(F.lim, 7.2); if (pts.length) { Gfx.starUpdate(planetSet, new Float32Array(pts)); F.g.beta = [0, 0, 0]; Gfx.stars(planetSet, 999, lim, 0, 0, 1); }
  for (const b of order) {
    const d0 = toView(b.v), p = put(d0); if (!p) continue; const r = b.px * dpr; if (r < 1.6 || Math.hypot(p[0] - W / 2, p[1] - H_ / 2) > Math.hypot(W, H_) / 2 + b.px * 2.5) continue;
    const s = F.V, d = [dot(s[0], b.v), dot(s[1], b.v), dot(s[2], b.v)], k = 1 / (1 + d[2]), X = mulV(F.Vt, [1 - d[0] * d[0] * k, -d[0] * d[1] * k, -d[0]]), Y = mulV(F.Vt, [-d[0] * d[1] * k, 1 - d[1] * d[1] * k, -d[1]]), Z = b.v, L = b.L, N = b.ax[2], l3 = q => [dot(q, X), dot(q, Y), dot(q, Z)];
    const o = { tex: BODY[b.id][1], x: p[0] * dpr, y: p[1] * dpr, r, kind: b.id === 'Moon' ? 1 : b.id === 'Sun' ? 2 : b.id === 'Saturn' ? 3 : 0, flat: BODY[b.id][3], dim: 1, B: flat(b.ax.map(l3)), L: l3(L), N: l3(N) };
    if (b.id === 'Moon' && b.phase > .985) { const sh = Core.shadow(F.ms), q = [sh.v[0] - b.v[0], sh.v[1] - b.v[1], sh.v[2] - b.v[2]].map(x => x / b.rad); if (sh.penumbralMag > 0) o.shadow = [dot(q, X), dot(q, Y), sh.umbra * RAD / b.rad, sh.penumbra * RAD / b.rad]; }
    if (b.spots && b.spots.length) { o.spots = new Float32Array(12); b.spots.slice(0, 4).forEach((q, i) => o.spots.set([dot(q.p, X), dot(q.p, Y), q.r], i * 3)); } Gfx.body(o);
  }
}
/** Where the buttons are, so that no name is written underneath them. */
let uiR = [], uiT = 0; const uiBoxes = () => { const n = performance.now(); if (n - uiT > 400) { uiT = n; uiR = ['tools', 'camui', 'guidebar'].map(i => document.getElementById(i)).filter(e => e && !e.hidden && e.offsetHeight).map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }); } return uiR; };
let stage = null; let boxes = [], picks = []; const SANS = 'Assistant,system-ui,sans-serif', SERIF = SANS;
function label(txt, x, y, font, col, al = 'center', force) {
  if (x < -60 || x > W + 60 || y < -20 || y > H_ + 20) return false; if (g.font !== font) g.font = font; const w = g.measureText(txt).width, h = 15, bx = al === 'center' ? x - w / 2 : al === 'left' ? x : x - w, b = [bx - 4, y - h, bx + w + 4, y + 5];
  if (!force) for (const o of boxes) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false; boxes.push(b); g.textAlign = al; g.lineWidth = 3; g.strokeStyle = 'rgba(4,5,6,.75)'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y); return b;
}
function path(vs, f = project) { let on = false; g.beginPath(); for (const v of vs) { const p = f(v); if (!p || Math.abs(p[0]) > 4 * W || Math.abs(p[1]) > 4 * H_) { on = false; continue; } on ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); on = true; } g.stroke(); }
const DIR = () => T('צפון|צפון-מזרח|מזרח|דרום-מזרח|דרום|דרום-מערב|מערב|צפון-מערב', 'North|North-east|East|South-east|South|South-west|West|North-west').split('|'), dirName = az => DIR()[Math.round(az / 45) % 8];
const inView = p => p && p[0] > -40 && p[0] < W + 40 && p[1] > -40 && p[1] < H_ + 40;
function overlay(dayK) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H_); g.direction = LANG === 'he' ? 'rtl' : 'ltr'; g.lineJoin = 'round'; boxes = [[0, 0, W, 62 + insets.top], ...uiBoxes()]; picks = []; const fov = ar ? 2 * Math.atan(Math.min(W, H_) / 2 / ar.f) * DEG : view.fov, near0 = clamp((fov - 1.5) / 8, 0, 1), al = ar ? ar.alpha : 1; g.globalAlpha = al;
  const cE = unprojectE(fr.cx, fr.cy), c = azalt(cE), st = fov > 50 ? 15 : fov > 15 ? 5 : fov > 4 ? 1 : fov > .8 ? .2 : 0, span = Math.min(180, fov * 1.6);
  if (opt.grid && st) { g.lineWidth = 1; g.strokeStyle = 'rgba(150,175,190,.20)'; const azs = Math.min(180, span / Math.max(.12, Math.cos(c[1] * RAD)));
    for (let a = Math.ceil((c[1] - span) / st) * st; a <= c[1] + span; a += st) { if (a <= -90 || a >= 90) continue; const l = []; for (let k = -24; k <= 24; k++) l.push(enu(c[0] + azs * k / 24, a)); path(l, projectE); const p = projectE(enu(c[0], a)); if (p && st >= 1) label(iso(a + '°'), p[0], p[1] - 3, '13px ' + SANS, 'rgba(190,210,220,.65)'); }
    const as = fov > 15 ? 15 : st; for (let a = Math.ceil((c[0] - azs) / as) * as; a <= c[0] + azs; a += as) { const l = []; for (let k = -20; k <= 20; k++) l.push(enu(a, clamp(c[1] + span * k / 20, -89.9, 89.9))); path(l, projectE); } }
  if (opt.ground && !ar && Core.masked()) { const l = [], w = Math.min(180, span / Math.max(.2, Math.cos(c[1] * RAD))), n = 360; for (let k = 0; k <= n; k++) { const z = c[0] - w + 2 * w * k / n; l.push(enu(z, Math.max(-.6, Math.min(89, Core.horizonAt(((z % 360) + 360) % 360))))); } g.lineWidth = 1; g.strokeStyle = 'rgba(166,169,168,.45)'; path(l, projectE); if (Core.obs.ceiling) { const u = l.map((_, k) => { const z = c[0] - w + 2 * w * k / n; return enu(z, Core.ceilingAt(((z % 360) + 360) % 360)); }); path(u.filter((_, k) => { const z = (((c[0] - w + 2 * w * k / n) % 360) + 360) % 360; return Core.ceilingAt(z) < 89 && Core.ceilingAt(z) > Core.horizonAt(z); }), projectE); } }
  if (opt.eq && st) { const [ra, de] = Core.radec(unproject(fr.cx, fr.cy)), rs = Math.min(180, span / Math.max(.12, Math.cos(de * RAD))); g.lineWidth = 1; g.strokeStyle = 'rgba(196,160,150,.22)';
    for (let a = Math.ceil((de - span) / st) * st; a <= de + span; a += st) { if (Math.abs(a) >= 90) continue; const l = []; for (let k = -24; k <= 24; k++) l.push(vec(ra + rs * k / 24, a)); if (Math.abs(a) < 1e-6) { g.strokeStyle = 'rgba(214,150,130,.6)'; path(l); g.strokeStyle = 'rgba(196,160,150,.22)'; } else path(l); }
    const as = fov > 15 ? 15 : st; for (let a = Math.ceil((ra - rs) / as) * as; a <= ra + rs; a += as) { const l = []; for (let k = -20; k <= 20; k++) l.push(vec(a, clamp(de + span * k / 20, -89.9, 89.9))); path(l); } }
  if (opt.ecl) { const e = 23.4393 * RAD, l = []; for (let k = 0; k <= 180; k++) { const a = k * 2 * RAD; l.push([Math.cos(a), Math.sin(a) * Math.cos(e), Math.sin(a) * Math.sin(e)]); } g.strokeStyle = 'rgba(255,190,120,.42)'; g.lineWidth = 1; g.setLineDash([6, 6]); path(l); g.setLineDash([]); }
  if (opt.bounds && bounds && fov > 1) { g.strokeStyle = 'rgba(190,190,160,.26)'; g.lineWidth = 1; g.setLineDash([3, 4]); for (const b of bounds) if (dot(b[0], mulV(tr(fr.H), cE)) > Math.cos(Math.min(178, fov * 1.6 + 25) * RAD)) path(b); g.setLineDash([]); }
  if (opt.lines && fov > 1.5 && opt.mode !== 'bino' && opt.mode !== 'scope') for (const id in lines) { const s = sel && sel.k === 'con' && sel.id === id, o = conList.find(o => o.id === id), p = o && project(o.v); if (!s && o && !p && o.r < 40) continue; g.strokeStyle = s ? 'rgba(255,130,100,.95)' : `rgba(150,182,205,${(ar ? .7 : .36) * near0 * (1 - dayK * .5)})`; g.lineWidth = s ? 1.6 : 1; for (const l of lines[id]) if (!(opt.ground && l.every(v => altOf(v) < -.02))) path(l); }
  if (ar) { g.strokeStyle = 'rgba(236,239,241,.5)'; g.lineWidth = 1; const l = []; for (let k = -40; k <= 40; k++) l.push(enu(c[0] + k * 1.5, 0)); path(l, projectE); }
  const D = DIR(); for (let i = 0; i < 8; i++) { const a = Core.obs.horizon && !ar ? Core.horizonAt(i * 45) * 0 : 0, p = projectE(enu(i * 45, a)); if (p) { const main = i % 2 === 0; label(D[i], p[0], p[1] + 24, `${main ? '500 21px' : '400 15px'} ${SERIF}`, i === 0 ? '#ff8264' : main ? '#eceff1' : '#b5bcc1', 'center', main); } }
  { const p = projectE([0, 0, 1]); if (p && fov > 12) { g.strokeStyle = 'rgba(236,239,241,.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(p[0] - 7, p[1]); g.lineTo(p[0] + 7, p[1]); g.moveTo(p[0], p[1] - 7); g.lineTo(p[0], p[1] + 7); g.stroke(); label(T('מעל הראש', 'Overhead'), p[0], p[1] + 24, '14px ' + SANS, 'rgba(236,239,241,.8)'); } }
  let near = null, nd = 46; const seen = (o, p, pr) => { picks.push([o, p[0], p[1], pr]); const d = Math.hypot(p[0] - fr.cx, p[1] - fr.cy) - pr * 4; if (d < nd && o.k !== 'con' && (o.k !== 'star' || o.named)) { nd = d; near = o; } };
  const sci = opt.mode !== 'map' && !ar;
  for (const id in bodies) { const o = bodies[id], p = project(o.v); if (!inView(p) || hidden(o.v)) continue; if (o.mag > fr.lim + (sci ? .3 : 1.5) && fov > (sci ? 0 : 20)) continue; seen(o, p, 4); label(name(o), p[0], p[1] + Math.min(o.px || 0, 1e4) * (id === 'Saturn' ? 1.4 : 1) + 20, `500 16px ${SANS}`, '#ffd9c9'); }
  if (fov < 3) for (const o of jm) { const p = project(o.v); if (inView(p) && !o.hid && !o.dark) { seen(o, p, 3); label(name(o), p[0], p[1] + 18, `14px ${SANS}`, '#d8dde0'); } }
  for (const s of sats) if (s.v && s.up) { const p = project(s.v); if (s.path && (s === sel || s.show)) { for (const q of s.path) { g.strokeStyle = q.lit ? 'rgba(255,236,190,.85)' : 'rgba(160,170,180,.45)'; g.lineWidth = q.lit ? 1.6 : 1; path(q.pts, projectE); } } if (inView(p) && !hidden(s.v)) { const d = satSize(s, p, fov); s.px = d > 60 ? 2e3 : d * .6; seen(s, p, Math.max(3, Math.min(d * .4, 60))); drawSat(s, p, d); if (s === sel || s.main) label(name(s), p[0], p[1] + Math.min(d / 2, 300) + (s === sel && d <= 60 ? 28 : 16), `500 14px ${SANS}`, s.lit > .02 ? '#ffecbe' : '#9aa3a9'); } } else if (s.path && (s === sel || s.show)) for (const q of s.path) { g.strokeStyle = q.lit ? 'rgba(255,236,190,.85)' : 'rgba(160,170,180,.45)'; g.lineWidth = 1.4; path(q.pts, projectE); }
  if (opt.minor) for (const m of minors) if (m.v && (m === sel || m.mag < Math.min(fr.lim, 10))) { const p = project(m.v); if (!inView(p) || hidden(m.v)) continue; seen(m, p, 1); g.strokeStyle = '#c9b2e0'; g.lineWidth = 1; g.beginPath(); g.moveTo(p[0], p[1] - 5); g.lineTo(p[0] + 5, p[1]); g.lineTo(p[0], p[1] + 5); g.lineTo(p[0] - 5, p[1]); g.closePath(); g.stroke(); if (m.tail) { const q = project(norm([m.v[0] + m.tail[0] * .035, m.v[1] + m.tail[1] * .035, m.v[2] + m.tail[2] * .035])); if (q) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + (q[0] - p[0]) / d * 26, p[1] + (q[1] - p[1]) / d * 26); g.stroke(); } } label(name(m), p[0], p[1] + 20, `14px ${SANS}`, '#d9c7ea'); }
  for (const r of radiants) { const p = project(r.v); if (!inView(p)) continue; g.strokeStyle = 'rgba(255,208,160,.85)'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.moveTo(p[0] + Math.cos(a) * 6, p[1] + Math.sin(a) * 6); g.lineTo(p[0] + Math.cos(a) * 15, p[1] + Math.sin(a) * 15); } g.stroke(); label(T('ראדיאנט: ', 'Radiant: ') + T(r.he, r.en), p[0], p[1] + 32, `14px ${SANS}`, '#ffd9b0'); }
  if (ready) {
    const nl = 1.75 + (opt.dens - 1) * .9 + 1.05 * Math.max(0, Math.log2(75 / fov)), bl = sci ? fr.lim : fr.lim - dayK * 3;
    for (const o of brightObjs) { if (o.mag > bl) break; if (hidden(o.v)) continue; const p = project(pos(o)); if (!inView(p)) continue; if (ar) { g.strokeStyle = `rgba(236,239,241,${o.mag < 2.6 ? .9 : .4})`; g.lineWidth = 1; if (o.mag < 4.2) { g.beginPath(); g.arc(p[0], p[1], Math.max(2.5, 7 - o.mag * 1.2), 0, 7); g.stroke(); } } seen(o, p, Math.max(0, 3 - o.mag * .6)); if (opt.names && o.mag < nl && (o.named || fov < 25 && o.g || fov < 6 && o.mag < 5 || fov < 1)) label(fov < 25 && !o.named ? iso(o.g || o.desig) : name(o), p[0] + 9, p[1] - 6, `${o.mag < 1.6 ? 15 : 14}px ${SANS}`, o.mag < 1.6 ? '#e6eaec' : '#b9c0c5', 'left'); }
    if (opt.mode !== 'eye') for (const o of dso) { if (hidden(o.v)) continue; const key = o.rank < 3; if (o !== sel && (o.ngc ? fov > 6 || o.mag > fr.lim : fov > (key ? 48 : 14) && !(o.id === 'M31' || o.id === 'M45' || o.id === 'M42'))) continue; const p = project(o.v); if (!inView(p)) continue; seen(o, p, 0); const r = Math.max(5, o.size[0] / 120 * RAD * localScale(p)); if (r < 26) { g.strokeStyle = 'rgba(150,215,200,.65)'; g.lineWidth = 1; g.beginPath(); g.ellipse(p[0], p[1], Math.min(r, 9), Math.min(r, 9) * .6, -.5, 0, 7); g.stroke(); } if (opt.names) label(key ? name(o) : iso(o.id), p[0], p[1] + Math.min(r, 160) + 16, `14px ${SANS}`, '#a5d6c9'); }
    if (opt.names && fov > 14 && opt.mode !== 'bino') for (const o of conList) { if (hidden(o.v)) continue; const p = project(o.v); if (!inView(p)) continue; if (fov > 85 && o.mag > 2.7) continue; const b = label(name(o), p[0], p[1], `400 ${fov > 90 ? 16 : 18}px ${SERIF}`, sel === o ? '#ff8264' : 'rgba(150,188,214,.80)'); if (b) picks.push([o, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, -1, b]); }
  }
  emit('overlay', g, { project, projectE, label, SANS, SERIF, fov });
  if (sensor.on) { g.strokeStyle = 'rgba(236,239,241,.8)'; g.lineWidth = 1.2; g.beginPath(); g.arc(fr.cx, fr.cy, 17, 0, 7); g.stroke(); if (ar && sensor.err > 0) { const r = sensor.err * RAD * fr.K; if (r > 20 && r < 600) { g.setLineDash([4, 5]); g.beginPath(); g.arc(fr.cx, fr.cy, r, 0, 7); g.stroke(); g.setLineDash([]); } } }
  if (sel) mark(); g.globalAlpha = 1;
  if ((opt.mode === 'bino' || opt.mode === 'scope') && !ar) { const k = Core.obs.kit, R = 2 * fr.K * Math.tan(Math.min(k.field, view.fov * 4) * RAD / 4); g.fillStyle = '#000'; g.beginPath(); g.rect(0, 0, W, H_); g.arc(fr.cx, fr.cy, R, 0, 7, true); g.fill('evenodd'); label(`${iso(k.name)}  ${iso('×' + fx(k.mag, 0))}  ${iso(fx(k.field, k.field < 2 ? 2 : 1) + '°')}`, fr.cx, Math.min(fr.cy + R + 26, cover().bottom - 12), `14px ${SANS}`, '#a9b0b6', 'center', true); }
  return near;
}
function mark() {
  const v = pos(sel), p = v && project(v), m = 34; if (!v || sel.k === 'con' && p) return; const C = cover(), Rr = W - C.side, top = 76 + insets.top, bot = C.bottom - 10;
  if (p && p[0] > 0 && p[0] < Rr && p[1] > top - 40 && p[1] < bot) { const r = Math.max(16, Math.min(sel.px || 0, 2e3) + 9); if (r < 260) { g.strokeStyle = '#ff8264'; g.lineWidth = 1.6; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(p[0], p[1], r, i * Math.PI / 2 + .35, i * Math.PI / 2 + 1.22); g.stroke(); } } return; }
  const d = toView(v), a = Math.atan2(-d[1], d[0]), cx = fr.cx, cy = fr.cy, c = Math.cos(a), s = Math.sin(a), k = Math.min(c > 0 ? (Rr - (W < 820 && LANG === 'he' ? 82 : m) - cx) / c : c < 0 ? ((W < 820 && LANG !== 'he' ? 82 : m) - cx) / c : 1e9, s > 0 ? (bot - m - cy) / s : s < 0 ? (top + m - cy) / s : 1e9), x = cx + c * k, y = cy + s * k;
  g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#ff8264'; g.beginPath(); g.moveTo(15, 0); g.lineTo(-8, -11); g.lineTo(-3, 0); g.lineTo(-8, 11); g.fill(); g.restore();
  const deg = Math.round(Math.acos(clamp(d[2], -1, 1)) * DEG); { const q = `${name(sel)}, ${T('עוד ', '')}${iso(deg + '°')}`, qx = clamp(x - c * 24, W < 820 && LANG !== 'he' ? 128 : 80, Rr - (W < 820 && LANG === 'he' ? 128 : 80)), qy = y - s * 26 + (Math.abs(s) < .5 ? 30 : 5); g.font = `500 15px ${SANS}`; const w = g.measureText(q).width / 2 + 7; g.fillStyle = 'rgba(8,9,11,.86)'; g.fillRect(qx - w, qy - 17, w * 2, 24); label(q, qx, qy, `500 15px ${SANS}`, '#ffb7a4', 'center', true); };
}
/** Satellites: positions from Orbit. The selected and bright ones every frame, the rest twice a second. */
/** Satellites on the map are small models (blender/build_sats.py), turned to where they fly. [picture, metres from side to side] */
const SAT_M = { iss: 102.9, css: 59.8, hst: 17.8, eo: 18.1, sat: 15.7, star: 23.7, rb: 11.7, ball: 2.3 }, satImg = {};
const satKind = s => s.look3 ??= s.id === 'ISS' ? 'iss' : s.id === 'CSS' ? 'css' : +s.norad === 20580 ? 'hst' : (n => /R\/B|AGENA|CENTAUR/.test(n) ? 'rb' : /STARLINK/.test(n) ? 'star' : /AJISAI|LAGEOS|STARLETTE|STELLA|LARES/.test(n) ? 'ball' : /ENVISAT|AQUA|TERRA|AURA|ALOS|ADEOS|MIDORI|SENTINEL|LANDSAT|METOP|NOAA|ERS|SPOT|COSMO-SKYMED|YAOGAN|GAOFEN|RESURS/.test(n) ? 'eo' : 'sat')(`${s.en} ${(s.alt || []).join(' ')}`.toUpperCase());
function satPic(k) { const i = satImg[k] ||= Object.assign(new Image(), { src: `img/s/${k}.webp` }); return i.complete && i.naturalWidth ? i : null; }
/** Side in pixels: a readable miniature that grows as you zoom in, and its true size once that is larger. */
function satSize(s, p, fov) { const k = satKind(s), real = SAT_M[k] / ((s.look?.range || 1000) * 1000) * localScale(p), eye = opt.mode !== 'map' && !ar, lit = s.lit > .02; return Math.max(real, (s === sel || s.main ? 34 : lit ? 25 : 19) * (eye ? .7 : Math.min(5.5, (60 / Math.max(fov, .5)) ** .55))); }
function drawSat(s, p, d) { const i = satPic(satKind(s)), lit = s.lit > .02; if (!i) { g.fillStyle = lit ? '#ffecbe' : '#7e878e'; g.beginPath(); g.arc(p[0], p[1], 2, 0, 7); g.fill(); return; } const q = s.v2 && project(s.v2), a = q && Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-4 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0; if (lit && d < 60) { const r = d * .62, w = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); w.addColorStop(0, 'rgba(255,236,190,.42)'); w.addColorStop(1, 'rgba(255,236,190,0)'); g.fillStyle = w; g.fillRect(p[0] - r, p[1] - r, 2 * r, 2 * r); } g.save(); g.translate(p[0], p[1]); g.rotate(a); if (!lit) g.globalAlpha = .5; g.imageSmoothingQuality = 'high'; g.drawImage(i, -d / 2, -d / 2, d, d); g.restore(); }
let satAt = 0; function updateSats(now) { if (!window.Orbit || !opt.sats) return; const full = now - satAt > 500 || Math.abs(rate) > 1; if (full) satAt = now; const o = Core.obs; for (const s of sats) { if (!full && s !== sel && !s.main) continue; try { const l = Orbit.look(s.tle, fr.ms, { lat: o.lat, lon: o.lon, alt: o.alt }); s.v = l.j2000; s.v2 = l.alt > -1 ? Orbit.look(s.tle, fr.ms + 1500, { lat: o.lat, lon: o.lon, alt: o.alt }).j2000 : null; s.up = l.alt > -1; s.lit = l.sun; s.mag = l.mag ?? 99; s.look = l; } catch { s.v = null; s.up = false; } } }
function updateMinors() { if (!window.Orbit) return; for (const m of minors) if (!m.v || Math.abs(fr.ms - m.t) > 3e5) { try { const r = Orbit.minor(m.el, fr.ms); m.v = norm(r.j2000); m.mag = r.mag; m.r = r; m.dist = r.delta; m.tail = m.comet ? r.tail : null; m.t = fr.ms; } catch { m.v = null; m.t = fr.ms; } } }

// ---------- loop, with quality that adapts to the measured frame time ----------
let last = 0, hudAt = 0, stopped = false, paused = false, ema = 16, slow = 0; const t0 = performance.now(), stats = { fps: 0, cpu: 0 };
const Q = { battery: [1, 30], low: [1, 60], balanced: [1.5, 60], high: [2, 120], ultra: [3, 240], auto: [2, 120] }; let fastN = 0, raised = 0;
function setQuality(q) { opt.quality = q; dprMax = Q[q][0]; slow = 0; saveOpt(); resize(); }
let due = 0; function tick(now) { if (stopped) return; requestAnimationFrame(tick); if (paused || document.hidden) { last = now; return; } if (opt.quality === 'battery' || stage && !stage.fast) { if (now < due) return; due = now + 31; } const d = now - last; if (d < 200) { ema += (d - ema) * .04; stats.fps = 1000 / ema; if (ema > 34) { if (opt.quality === 'auto' && ++slow > 160 && dprMax > 1) { dprMax -= .25; slow = 0; resize(); } } else { slow = Math.max(0, slow - 1); if (opt.quality === 'auto' && !stage) { if (raised > 0 && ema > raised * 1.3) { dprMax -= .5; raised = -1; fastN = 0; resize(); } else if (raised >= 0 && ema < 14 && stats.cpu < 6 && dprMax < Math.min(3, devicePixelRatio) && ++fastN > 260) { raised = ema; dprMax += .5; fastN = 0; resize(); } } } } const a = performance.now(); render(now); stats.cpu += (performance.now() - a - stats.cpu) * .05; }
function render(now) {
  const dt = Math.min(.1, (now - last) / 1000 || .016); last = now; const c = centre(), e = calm || ar ? 1 : 1 - Math.exp(-dt * 9); view.cx += (c[0] - view.cx) * e; view.cy += (c[1] - view.cy) * e; const H = Core.frame(simNow()), where = o => azalt(Core.refract(mulV(H, pos(o) || [1, 0, 0])));
  if (sensor.on && sensor.tF) { if (!sensor.F) { sensor.F = sensor.tF; sensor.U = sensor.tU; }
    const d = Math.acos(clamp(dot(sensor.F, sensor.tF), -1, 1)) * DEG + .35 * Math.acos(clamp(dot(sensor.U, sensor.tU), -1, 1)) * DEG, k = 1 - Math.exp(-dt * (3 + 15 * clamp((d - .25) / 5, 0, 1))); sensor.F = norm(mix(sensor.F, sensor.tF, k)); sensor.U = norm(mix(sensor.U, sensor.tU, k)); const q = azalt(sensor.F); view.az = q[0]; view.alt = q[1];
  } else if (fly) { const k = Math.min(1, (now - fly.t) / fly.d), s = k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, q = sel && fly.sel ? where(sel) : fly.to; view.az = fly.az + wrap(q[0] - fly.az) * s; view.alt = fly.alt + (q[1] - fly.alt) * s; view.fov = Math.exp(Math.log(fly.f0) + (Math.log(fly.f1) - Math.log(fly.f0)) * s); if (k === 1) fly = null; }
  else if (track && sel) { const q = where(sel); view.az = q[0]; view.alt = q[1]; } else if (!ptr.size && Math.hypot(...vel) > .5 && !calm) { pan(vel[0] * dt, vel[1] * dt); vel = vel.map(x => x * Math.exp(-dt * 4.5)); }
  if ((opt.mode === 'bino' || opt.mode === 'scope') && !fly && !ar) view.fov = Math.min(view.fov, Core.obs.kit.field * 1.25);
  const F = frame(); const hold = track && sel && !sensor.on && !fly, fast = hold && sel.k === 'sat'; if (fast) updateSats(now); if (hold) { const q = where(sel); view.az = q[0]; view.alt = q[1]; frame(F.ms); } if (!fast) updateSats(now); updateMinors();
  const real = opt.mode === 'eye' || opt.mode === 'bino' || opt.mode === 'scope', sun = mulV(fr.H, bodies.Sun.v), day = opt.day || real, dayK = day ? clamp((sun[2] + .2) / .3, 0, 1) : 0, q = mapSky(), T_ = (now - t0) / 1000;
  if (!ar && Gfx) {
    const G = fr.g = { W: Math.round(W * dpr), H: Math.round(H_ * dpr), dpr, cx: fr.cx * dpr, cy: fr.cy * dpr, K: fr.K * dpr, invE: flat(tr(fr.E)), invJ: flat(fr.Vt), Hm: flat(fr.H), Em: flat(fr.E), refr: fr.refr, beta: Core.beta(fr.ms), hz: hzData }; Gfx.begin(G);
    let mw = q[3], glow = q[4]; if (real) { const s = Core.skyState(fr.ms), B = Core.skyMag(fr.ms, fr.E[2][2] > .05 ? fr.E[2] : enu(view.az, 25), s.sun, s.moon); mw = clamp(Math.pow(10, .45 * (B - 21.5)), 0, 1.4); glow = q[4] + (s.moon.alt > 0 && s.sun.alt < -8 ? s.moon.phase ** 2 * .9 * Math.sin(s.moon.alt * RAD) : 0); }
    Gfx.sky(MW, mw * (stage ? stage.mw : 1) * (.62 * clamp((view.fov - 2) / 25, .12, 1)) * (1 - dayK), day ? 1 : 0, glow, sun, opt.air);
    if (ready) { const lim = (real ? fr.lim : fr.lim - dayK * 5.5) + (1 - opt.air) * (real ? Math.max(0, 6.8 - fr.lim) : dayK * 5.5), tw = calm || Math.abs(rate) !== 1 || opt.quality === 'battery' ? 0 : opt.air;
      if (opt.photos && opt.mode !== 'eye' && opt.mode !== 'bino') for (const p of photos) { const z = project(p.v); if (!z) continue; const px = p.size * RAD * localScale(z); if (px < 34 || z[0] < -px || z[0] > W + px || z[1] < -px || z[1] > H_ + px || opt.ground && altOf(p.v) < -.03) continue; p.o ||= Gfx.image(p.url, p.cs); Gfx.photo(p.o, clamp((px - 34) / 130, 0, 1) * (1 - dayK) * (opt.mode === 'scope' ? .22 : .95), /^(LMC|SMC)/.test(p.n) ? .004 : .1); }
      if (lim > -2) { Gfx.stars(bright, countTo(bright.a, lim + 1), lim, T_, tw, opt.air); if (mid && lim > 6) Gfx.stars(mid, countTo(mid.a, lim + 1), lim, T_, tw, opt.air); wantTiles(fr); if (fr.need) for (const i of fr.need) if (tiles[i]?.set) Gfx.stars(tiles[i].set, countTo(tiles[i].set.a, lim + 1), lim, T_, tw, opt.air); } }
    if (!stage || stage.bodies) drawBodies(dayK); if (opt.ground) Gfx.ground(.93, dayK);
  }
  const near = stage ? (g.setTransform(1, 0, 0, 1, 0, 0), g.clearRect(0, 0, g.canvas.width, g.canvas.height), null) : overlay(dayK); if (now - hudAt > 120) { hudAt = now; emit('hud', near); }
}

// ---------- pointer ----------
const ptr = new Map(); let moved = 0, pinch = 0, downAt = 0, lastMove = 0;
function pan(dx, dy) { const s = 2 * DEG / fr.K, f = opt.mode === 'scope' ? (kits.find(k => k.type === 'scope') || {}).mirror : ''; if (f === 'mirror' || f === 'inverted') dx = -dx; if (f === 'inverted') dy = -dy; view.az = (view.az - dx * s / Math.max(.14, Math.cos(view.alt * RAD)) + 360) % 360; view.alt = clamp(view.alt + dy * s, -89.9, 89.9); }
function zoomAt(f, x, y) { if (ar) return; const a = azalt(unprojectE(x, y)); view.fov = clamp(f, FMIN, FMAX); if (sensor.on || track) return; fr.K = Math.min(W, H_) / 2 / Math.tan(view.fov * RAD / 4); const b = azalt(unprojectE(x, y)); if (Math.abs(view.alt) < 80) { view.az = (view.az + wrap(a[0] - b[0]) + 360) % 360; view.alt = clamp(view.alt + a[1] - b[1], -89.9, 89.9); } }
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size === 1) { moved = 0; downAt = performance.now(); } else moved = 99; vel = [0, 0]; fly = null; pinch = 0; cv.classList.add('drag'); });
cv.addEventListener('pointermove', e => {
  const o = ptr.get(e.pointerId); if (!o || !fr) return; const n = [e.clientX, e.clientY], dx = n[0] - o[0], dy = n[1] - o[1]; ptr.set(e.pointerId, n);
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { if (ar) emit('arzoom', d / pinch); else zoomAt(view.fov * pinch / d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } pinch = d; if (!sensor.on && !track) pan(dx / 2, dy / 2); return; }
  moved += Math.hypot(dx, dy); if (moved < 7) return; const k = (fr.rect ? 1 : 2) * DEG / fr.K;
  if (sensor.calib) { sensor.man = wrap(sensor.man - dx * k / Math.max(.2, Math.cos(view.alt * RAD))); sensor.manAlt = clamp(sensor.manAlt + dy * k, -20, 20); return; } if (sensor.on) { if (moved < 40 || ar) return; stopSensor(); emit('handover'); }
  if (track) { track = false; } pan(dx, dy); const now = performance.now(), dt = Math.max(8, now - lastMove) / 1000; lastMove = now; vel = [vel[0] * .6 + dx / dt * .4, vel[1] * .6 + dy / dt * .4];
});
const up = e => { if (!ptr.delete(e.pointerId)) return; pinch = 0; if (!ptr.size) cv.classList.remove('drag'); if (performance.now() - lastMove > 70) vel = [0, 0]; if (e.type === 'pointerup' && moved < 7 && performance.now() - downAt < 600) { const o = pick(e.clientX, e.clientY); emit('pick', o); } };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => { e.preventDefault(); fly = null; zoomAt(view.fov * Math.exp(clamp(e.deltaY, -160, 160) * (e.ctrlKey ? .01 : .0022)), e.clientX, e.clientY); }, { passive: false });
cv.addEventListener('keydown', e => { const s = 60, k = { ArrowLeft: [s, 0], ArrowRight: [-s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key]; if (k) { stopSensor(); track = false; pan(...k); } else if (e.key === '+' || e.key === '=') zoomBy(.7); else if (e.key === '-') zoomBy(1.43); else return; e.preventDefault(); });
function zoomBy(m) { const to = clamp((fly ? fly.f1 : view.fov) * m, FMIN, FMAX); if (sensor.on) { view.fov = to; return; } fly = { t: performance.now(), d: calm ? 1 : 260, az: view.az, alt: view.alt, to: [view.az, view.alt], sel: track, f0: view.fov, f1: to }; }
function pick(x, y) {
  let best = null, bs = 30; for (const [o, px, py, pr, b] of picks) { let d; if (b) { if (x < b[0] - 6 || x > b[2] + 6 || y < b[1] - 8 || y > b[3] + 8) continue; d = 15; } else { const r = o.k === 'body' ? Math.min(o.px || 0, 600) : o.k === 'dso' ? Math.min(60, o.size[0] / 120 * RAD * fr.K * .5) * .6 : 0; d = Math.max(0, Math.hypot(px - x, py - y) - r) - pr * 1.6; if (o.k === 'dso' && r > 20) d += 8; } if (d < bs) { bs = d; best = o; } }
  if ((!best || bs > 9) && fr.lim > 6.5 && !ar) { const u = unproject(x, y); let m = Math.cos(16 / fr.K * 2), hit = null; for (const s of [mid, ...[...(fr.need || [])].map(i => tiles[i]?.set)]) if (s) { const n = countTo(s.a, fr.lim); for (let i = 0; i < n; i++) { const j = i * 5, q = s.a[j] * u[0] + s.a[j + 1] * u[1] + s.a[j + 2] * u[2]; if (q > m) { m = q; hit = [s.a, j]; } } }
    if (hit) { const [a, j] = hit, v = norm([a[j], a[j + 1], a[j + 2]]), [ra, dec] = Core.radec(v); best = { k: 'star', kind: 'star', id: 'f' + ra.toFixed(5) + dec.toFixed(5), v, ra, dec, mag: a[j + 3], ci: a[j + 4], he: 'כוכב חלש ללא שם', en: 'Faint unnamed star', desig: 'Tycho-2', faint: true }; } }
  return best;
}
function idealFov(o) { if (o.k === 'body') return o.id === 'Moon' || o.id === 'Sun' ? 1 : clamp(o.rad * DEG * (o.id === 'Saturn' ? 7 : 4.2), .004, 1); if (o.k === 'jm') return .12; if (o.k === 'sat') return 10; if (o.k === 'dso') return clamp(o.size[0] / 60 * 2.2, .12, 14); if (o.k === 'con') return clamp(o.r * 2.6, 20, 80); return o.faint ? Math.min(view.fov, 2) : 6; }
function goto(o, zoom, fov) { fly = { t: performance.now(), d: calm ? 1 : zoom ? 1700 : 1000, az: view.az, alt: view.alt, to: azalt(mulV(fr.H, pos(o))), sel: true, f0: view.fov, f1: fov || (zoom ? idealFov(o) : o.k === 'con' ? clamp(view.fov, 35, 75) : Math.min(Math.max(view.fov, 3), 70)) }; track = true; }
const select = o => { sel = o; if (!o) track = false; };

// ---------- search ----------
const FIN = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
function fold(s) { return String(s).toLowerCase().normalize('NFD').replace(/[\u2066-\u2069\u0300-\u036f\u0591-\u05c7'"׳״`’\-–·.,()]/g, '').replace(/[ךםןףץ]/g, c => FIN[c]).replace(/יי/g, 'י').replace(/וו/g, 'ו').replace(/\s+/g, ' ').trim(); }
const soft = s => s.replace(/[אויהע]/g, '').replace(/ט/g, 'ת').replace(/ק/g, 'כ').replace(/ס/g, 'ש');
function lev(a, b) { if (Math.abs(a.length - b.length) > 2) return 9; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; }
const ALIAS = { כימה: 'M45', פליאדות: 'M45', כסיל: 'Ori', 'חגורת אוריון': 'Alnilam', 'orions belt': 'Alnilam', 'כוכב צפון': 'Polaris', polestar: 'Polaris', 'north star': 'Polaris', 'עגלה גדולה': 'UMa', 'העגלה הגדולה': 'UMa', 'big dipper': 'UMa', חמה: 'Sun', לבנה: 'Moon', ונוס: 'Venus', מרקורי: 'Mercury', מרס: 'Mars', יופיטר: 'Jupiter', סטורן: 'Saturn', סאטורן: 'Saturn', 'כוכב הערב': 'Venus', 'כוכב השחר': 'Venus', 'זנב העקרב': 'Shaula', milkyway: 'Sgr', 'milky way': 'Sgr', 'שביל החלב': 'Sgr', 'אלפא קנטאורי': 'Rigil Kentaurus', 'southern cross': 'Cru', 'black hole': 'M87', 'חור שחור': 'M87', 'תחנת החלל': 'ISS', iss: 'ISS', 'space station': 'ISS' };
const aliasMap = Object.fromEntries(Object.entries(ALIAS).map(([k, v]) => [fold(k), v]));
function find(q, n = 30) {
  const f = fold(q); if (!f) return []; const out = [], al = Object.keys(aliasMap).filter(k => k === f || f.length > 2 && k.startsWith(f)).map(k => aliasMap[k]), s = soft(f);
  for (const o of objs) { let b = 99; if (al.includes(o.id) || al.includes(o.en)) b = -1; else for (const k of o.keys || []) { const i = k.indexOf(f); if (k === f || k === 'ה' + f || 'ה' + k === f) b = Math.min(b, 0); else if (i === 0) b = Math.min(b, 10); else if (i > 0 && k[i - 1] === ' ') b = Math.min(b, 14); else if (i > 0 && f.length > 2) b = Math.min(b, 24); else if (f.length > 3 && o.rank < 6 && !/\d/.test(f)) { const w = k.slice(0, f.length + 1); if (lev(f, k) <= 1 || lev(f, w) <= 1 && f.length > 4) b = Math.min(b, 34); else if (s.length > 1 && soft(k) === s) b = Math.min(b, 36); else if (f.length > 5 && lev(f, k) <= 2) b = Math.min(b, 44); } } if (b < 99) out.push([b + o.rank, o]); }
  return out.sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
}

// ---------- phone orientation: measured values only ----------
let decl = null; getJ('data/decl.json').then(j => decl = j).catch(() => { });
function declination() { if (window.Native && Native.declination) try { return +Native.declination(Core.obs.lat, Core.obs.lon, Core.obs.alt); } catch { } if (!decl) return 0; const y = clamp((place.lat + 90) / 10, 0, 17.999), x = clamp((place.lon + 180) / 10, 0, 35.999), i = Math.floor(y), j = Math.floor(x), u = x - j, w = y - i; return (decl[i][j] * (1 - u) + decl[i][j + 1] * u) * (1 - w) + (decl[i + 1][j] * (1 - u) + decl[i + 1][j + 1] * u) * w; }
const screenAngle = () => ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) * RAD;
function axes(X, Y, Z) { // device axes in east, north, up -> where the back camera looks
  const s = screenAngle(), U = Y.map((y, i) => y * Math.cos(s) + X[i] * Math.sin(s)), d = (sensor.auto + sensor.man) * RAD, rot = v => [v[0] * Math.cos(d) + v[1] * Math.sin(d), v[1] * Math.cos(d) - v[0] * Math.sin(d), v[2]]; let F = rot(Z.map(z => -z)), u = rot(U);
  if (sensor.manAlt) { const R = norm(cross(F, u)), a = sensor.manAlt * RAD, tilt = v => { const c = cross(R, v); return v.map((x, i) => x * Math.cos(a) + c[i] * Math.sin(a)); }; F = tilt(F); u = tilt(u); } sensor.tF = F; sensor.tU = u; sensor.got++; sensor.at = performance.now();
}
function onPose(e) { const [x, y, z, w] = e.q; sensor.raw = e; sensor.acc = e.acc; sensor.err = e.err > 0 ? e.err : null; sensor.compass = true; sensor.auto = sensor.dec ??= declination(); axes([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]); }
function onOri(e) {
  if (e.alpha == null && e.beta == null) return; const abs = e.type === 'deviceorientationabsolute' || e.absolute === true; if (sensor.abs && !abs) return; if (abs) sensor.abs = true; sensor.raw = { alpha: e.alpha, beta: e.beta, gamma: e.gamma, abs };
  const a = (e.alpha || 0) * RAD, b = (e.beta || 0) * RAD, c = (e.gamma || 0) * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(c), sg = Math.sin(c), X = [ca * cg - sa * sb * sg, cg * sa + ca * sb * sg, -cb * sg], Y = [-cb * sa, ca * cb, sb], Z = [cg * sa * sb + ca * sg, sa * sg - ca * cg * sb, cb * cg];
  if (abs) { sensor.auto = declination(); sensor.compass = true; }
  else if (e.webkitCompassHeading != null && !(e.webkitCompassAccuracy < 0)) { sensor.err = e.webkitCompassAccuracy || null; const o = wrap(e.webkitCompassHeading + declination() - Math.atan2(Y[0], Y[1]) * DEG); if (!sensor.compass || (cb > .35 && Math.abs(wrap(o - sensor.auto)) > 25 && sensor.off++ > 25)) { sensor.auto = o; sensor.compass = cb > .35; sensor.off = 0; } else if (cb > .35) sensor.auto = wrap(sensor.auto + wrap(o - sensor.auto) * .03); }
  axes(X, Y, Z);
}
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Returns true when real readings arrive, otherwise a reason: 'none' | 'blocked'. */
async function startSensor() {
  if (sensor.on) return true; Object.assign(sensor, { F: null, tF: null, got: 0, abs: false, compass: false, off: 0, auto: 0, dec: null, acc: null, err: null });
  if (window.Native && Native.startSensors) { if (!Info.sensors || !Info.sensors.rotation) return 'none'; Native.startSensors(60); }
  else {
    const ask = window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission; if (!window.DeviceOrientationEvent) return 'none'; let native = null; if (ask) native = ask.call(DeviceOrientationEvent).catch(() => 'err');
    try { const p = window.claude && await Promise.race([claude.use('permissions'), wait(2500)]); if (p && p.request) { try { sessionStorage.setItem('sky.sensor', 1); } catch { } await p.request(['motion']); } } catch { }
    if (ask) { let r = await native; if (r !== 'granted') { try { r = await DeviceOrientationEvent.requestPermission(); } catch { r = 'err'; } } if (r !== 'granted') return 'blocked'; } addEventListener('deviceorientationabsolute', onOri); addEventListener('deviceorientation', onOri);
  }
  for (let i = 0; i < 25 && sensor.got < 2; i++) await wait(100); if (sensor.got < 2) { stopSensor(); return 'blocked'; } sensor.on = true; track = false; fly = null; if (!ar && opt.mode === 'map' && (view.fov < 25 || view.fov > 80)) view.fov = 60; try { sessionStorage.removeItem('sky.sensor'); } catch { } emit('sensor', true); return true;
}
function stopSensor() { if (window.Native && Native.stopSensors) Native.stopSensors(); removeEventListener('deviceorientationabsolute', onOri); removeEventListener('deviceorientation', onOri); if (sensor.on) view.alt = clamp(view.alt, -89.9, 89.9); const was = sensor.on; sensor.on = false; sensor.calib = false; sensor.F = null; if (was) emit('sensor', false); }
function saveCalib() { sensor.calib = false; store.set('man', sensor.man); store.set('manAlt', sensor.manAlt); }
/** The chosen object is exactly in the middle: take the difference as the correction. */
function alignTo(o) { const a = azalt(Core.refract(mulV(fr.H, pos(o)))), q = azalt(sensor.F || fr.E[2]); sensor.man = wrap(sensor.man + wrap(a[0] - q[0])); sensor.manAlt = clamp(sensor.manAlt + a[1] - q[1], -20, 20); saveCalib(); }

let MW; let Info = {}; try { if (window.Native && Native.info) Info = JSON.parse(Native.info()); } catch { }
function start() {
  applyPlace(); dprMax = Q[opt.quality][0]; if (Info.insets) insets = Info.insets; addEventListener('resize', resize); resize(); if (!Gfx) return false; MW = Gfx.texture('img/milkyway.jpg');
  Gfx.cv.addEventListener('webglcontextlost', e => { stopped = true; emit('lost'); }); frame(); requestAnimationFrame(tick); return load();
}
function face() { const c = [...Object.values(bodies).filter(b => !['Sun', 'Uranus', 'Neptune', 'Mercury'].includes(b.id)), ...conList.filter(o => ['Ori', 'Sco', 'Cyg', 'UMa', 'Leo', 'Cas', 'Peg', 'Cru', 'Tau'].includes(o.id))].map(o => [azalt(mulV(fr.H, o.v)), o]).filter(x => x[0][1] > 15), b = c.sort((x, y) => (x[1].mag ?? 0) - (y[1].mag ?? 0))[0]; if (b) { view.az = b[0][0]; view.alt = clamp(b[0][1], 22, 60); } }
return { $, on, emit, store, opt, saveOpt, SKYQ, BORT, view, sensor, stats, hooks, name, iso, fx, bodies, jm, objs, find, fold, table, know, addObjs, dirName, DIR, zone, cityName, Info, insets,
  get place() { return place; }, setPlace, applyPlace, get kits() { return kits; }, setKits(k) { kits = k; store.set('kits', k); applyPlace(); }, kitOf,
  now: simNow, live, setSim, goLive, get rate() { return rate; }, get fr() { return fr; }, get sel() { return sel; }, select, get track() { return track; }, set track(v) { track = v; }, goto, zoomBy, idealFov, face, pos, project, projectE, unproject,
  satKind, get sats() { return sats; }, setSats(l) { const ids = new Set(sats); for (let i = objs.length - 1; i >= 0; i--) if (ids.has(objs[i])) objs.splice(i, 1); sats = l; addObjs(l); }, get minors() { return minors; }, setMinors(l) { minors = l; addObjs(l); }, setRadiants(l) { radiants = l; }, setBounds(b) { bounds = b; }, get stars() { return brightObjs; }, get dso() { return dso; }, get cons() { return conList; }, lineData: () => lines, get stage() { return stage; }, set stage(v) { stage = v; },
  /** A still of the real sky around a direction (J2000 vector, or [az, alt] with ground) on a new canvas. lines: constellation to draw. */
  shot(v, fov, w, h, o = {}) { const c = document.createElement('canvas'); c.width = w; c.height = h; if (!Gfx || !ready || ar) return c; const keep = { ...view }, K = { day: opt.day, mode: opt.mode, ground: opt.ground, photos: opt.photos }, T_ = [track, sel, fly, stage]; try { track = false; sel = null; fly = null; stage = { mw: o.mw ?? 2.6 }; Object.assign(opt, { day: !!o.day, mode: 'map', ground: !!o.ground, photos: o.photos !== false }); frame(); const q = v.length === 3 ? azalt(mulV(fr.H, v)) : v; view.az = q[0]; view.alt = clamp(q[1], -89, 89); view.fov = fov; frame(); render(performance.now()); const G = c.getContext('2d'), s = Math.max(w / Gfx.cv.width, h / Gfx.cv.height), P = v.length === 3 ? project(v) : [W / 2, H_ / 2], dx = clamp(w / 2 - P[0] * dpr * s, w - Gfx.cv.width * s, 0), dy = clamp(h * (o.y ?? .5) - P[1] * dpr * s, h - Gfx.cv.height * s, 0); G.filter = `brightness(${o.b ?? 1.35})`; G.drawImage(Gfx.cv, dx, dy, Gfx.cv.width * s, Gfx.cv.height * s); G.filter = 'none'; if (o.lines && lines[o.lines]) { G.strokeStyle = 'rgba(190,212,240,.75)'; G.lineWidth = w / 330; G.lineJoin = 'round'; for (const l of lines[o.lines]) { G.beginPath(); let on = false; for (const p of l) { const z = project(p); if (!z) { on = false; continue; } const x = z[0] * dpr * s + dx, y = z[1] * dpr * s + dy; on ? G.lineTo(x, y) : G.moveTo(x, y); on = true; } G.stroke(); } } } catch (e) { console.warn('shot', e); } finally { Object.assign(view, keep); Object.assign(opt, K); [track, sel, fly, stage] = T_; frame(); render(performance.now()); } return c; }, photoOf: id => photos.find(p => p.n === id) || pagePics[id],
  startSensor, stopSensor, saveCalib, alignTo, onPose, declination, setCover(f) { cover = f; }, get ar() { return ar; }, set ar(v) { ar = v; if (Gfx) Gfx.cv.style.visibility = v ? 'hidden' : ''; }, pause(v) { paused = v; }, stop() { stopped = true; }, render, frame, resize, setInsets(i) { insets = i; }, setLean(v) { lean = v; }, setQuality, isReady: () => ready, start, wait, clamp, get size() { return [W, H_]; },
  jump(o, f) { sel = o; fly = null; track = true; view.fov = f || idealFov(o); frame(); const q = azalt(Core.refract(mulV(fr.H, pos(o)))); view.az = q[0]; view.alt = q[1]; } };
})();
window.sky = Sky;
