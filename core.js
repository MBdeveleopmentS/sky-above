// Core: the single source of truth for time, place, positions, brightness, visibility and events.
// No DOM. Runs in the page, in core-worker.js and in Node. Positions: Astronomy Engine (VSOP87/NOVAS based).
(function (root) {
  const A = root.Astronomy || require('./astronomy.js');
  const RAD = Math.PI / 180, DEG = 180 / Math.PI, DAY = 864e5, MIN = 6e4;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = d => ((d + 540) % 360 + 360) % 360 - 180;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sep = (a, b) => 2 * Math.asin(clamp(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2, 0, 1)) * DEG;
  const radec = v => [(Math.atan2(v[1], v[0]) * DEG + 360) % 360, Math.asin(clamp(v[2] / len(v), -1, 1)) * DEG];
  const vec = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
  const time = ms => A.MakeTime(new Date(ms));

  // Measured Delta T (IERS, to 2024) and a flat continuation; the library's own prediction is about 6 s too large for the 2020s.
  const DT = [[2005, 64.7], [2010, 66.07], [2015, 67.64], [2020, 69.36], [2024, 69.18], [2027, 69.1], [2035, 69.6]], EM = A.DeltaT_EspenakMeeus;
  if (A.SetDeltaTFunction && EM) A.SetDeltaTFunction(ut => { const y = 2000 + ut / 365.2425; if (y < 2005 || y > 2060) return EM(ut); for (let i = 1; i < DT.length; i++) if (y <= DT[i][0]) { const [a, u] = DT[i - 1], [b, w] = DT[i]; return u + (w - u) * (y - a) / (b - a); } const k = (y - 2035) / 25; return 69.6 * (1 - k) + EM(ut) * k; });

  // ---------- observer ----------
  const obs = { lat: 31.778, lon: 35.225, alt: 750, acc: null, source: 'default', name: '', tz: 'Asia/Jerusalem', pressure: null, temp: null, horizon: null, bortle: 5, kit: { type: 'eye' }, cloud: null, clock: null, ceiling: null, gaps: null };
  let observer = null, key = '';
  function setObserver(o) { Object.assign(obs, o); observer = new A.Observer(obs.lat, obs.lon, obs.alt || 0); key = obs.lat + ',' + obs.lon + ',' + obs.alt; frames.clear(); return obs; }

  // ---------- frames ----------
  const frames = new Map();
  /** J2000 -> true (airless) east, north, up at ms, as three rows. Precession and nutation included. */
  function frame(ms) {
    let f = frames.get(ms); if (f) return f;
    const r = A.Rotation_EQJ_HOR(time(ms), observer).rot;
    f = [[-r[0][1], -r[1][1], -r[2][1]], [r[0][0], r[1][0], r[2][0]], [r[0][2], r[1][2], r[2][2]]];
    if (frames.size > 400) frames.clear(); frames.set(ms, f); return f;
  }
  const apply = (M, v) => [dot(M[0], v), dot(M[1], v), dot(M[2], v)];
  const azalt = e => [(Math.atan2(e[0], e[1]) * DEG + 360) % 360, Math.asin(clamp(e[2], -1, 1)) * DEG];
  const enu = (az, alt) => [Math.cos(alt * RAD) * Math.sin(az * RAD), Math.cos(alt * RAD) * Math.cos(az * RAD), Math.sin(alt * RAD)];
  /** Refraction in degrees for a true altitude (Saemundsson), scaled by measured or standard pressure and temperature. */
  function refrScale() { const p = obs.pressure ?? 1013.25 * Math.pow(1 - 2.25577e-5 * (obs.alt || 0), 5.25588), t = obs.temp ?? 10; return p / 1010 * 283 / (273 + t); }
  function refraction(h) { const x = Math.max(h, -1), r = 1.02 / Math.tan((x + 10.3 / (x + 5.11)) * RAD) / 60 * refrScale(); return h >= -1 ? r : r * Math.max(0, (h + 4) / 3); }
  /** Direction -> refracted direction. The shader in gfx.js uses the same formula. */
  function refract(e) { const c = Math.hypot(e[0], e[1]); if (c < 1e-6) return e; const h = Math.asin(clamp(e[2], -1, 1)); return norm([e[0], e[1], e[2] + refraction(h * DEG) * RAD / c]); }
  /** Earth's velocity / c in J2000, for stellar aberration (at most 20.5 arcseconds). */
  function beta(ms) { const v = A.BaryState(A.Body.Earth, time(ms)); return [v.vx / 173.1446, v.vy / 173.1446, v.vz / 173.1446]; }
  let bAt = -1, bV = [0, 0, 0]; const betaC = ms => { if (Math.abs(ms - bAt) > 36e5) { bV = beta(ms); bAt = ms; } return bV; };
  const aberr = (v, ms) => { const b = betaC(ms); return norm([v[0] + b[0], v[1] + b[1], v[2] + b[2]]); };

  // ---------- targets: {id, kind:'body'|'star'|'dso'|'jm'|'minor'|'sat', v:[J2000], mag, ...} ----------
  const PLANETS = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
  const RADIUS = { Sun: 695700, Moon: 1737.4, Mercury: 2439.7, Venus: 6051.8, Mars: 3396.2, Jupiter: 71492, Saturn: 60268, Uranus: 25559, Neptune: 24764, Pluto: 1188.3 };
  /** Apparent topocentric direction in J2000 (light time and aberration included). */
  function dir(o, ms) {
    if (o.kind === 'body' || BODYSET.has(o.id)) { const e = A.Equator(o.id, time(ms), observer, false, true).vec; return norm([e.x, e.y, e.z]); }
    if (o.at) return o.at(ms); return aberr(o.v, ms);
  }
  const BODYSET = new Set([...PLANETS, 'Sun', 'Moon', 'Pluto']);
  function body(id, ms) {
    const t = time(ms), q = A.Equator(id, t, observer, false, true), v = norm([q.vec.x, q.vec.y, q.vec.z]), r = { id, v, dist: q.dist, diam: 2 * Math.asin(RADIUS[id] / (q.dist * A.KM_PER_AU)) * DEG, t: ms };
    if (id === 'Sun') { r.mag = -26.74; r.elong = 0; return r; }
    const i = A.Illumination(id, t); r.mag = i.mag; r.phase = i.phase_fraction; r.phaseAngle = i.phase_angle; r.helio = i.helio_dist; r.elong = A.AngleFromSun(id, t); if (id === 'Saturn') r.ring = i.ring_tilt; return r;
  }
  function look(o, ms, air = true) { let e = apply(frame(ms), dir(o, ms)); if (air) e = refract(e); const [az, alt] = azalt(e); return { az, alt, e }; }
  const sunAlt = ms => look({ id: 'Sun' }, ms, false).alt;
  const mags = new Map(), bodyMag = (id, ms) => { const k = id + Math.round(ms / 36e5); let m = mags.get(k); if (m === undefined) { if (mags.size > 4000) mags.clear(); mags.set(k, m = body(id, ms).mag); } return m; }; // changes by less than 0.01 in an hour
  const magOf = (o, ms) => BODYSET.has(o.id) ? bodyMag(o.id, ms) : o.magAt ? o.magAt(ms) : o.mag;

  // ---------- horizon ----------
  /** obs.horizon: 72 heights, one per 5 degrees of azimuth from north, or null. */
  function horizonAt(az) { const h = obs.horizon; if (!h) return 0; const x = ((az % 360) + 360) % 360 / 360 * h.length, i = Math.floor(x), u = x - i; return (h[i % h.length] || 0) * (1 - u) + (h[(i + 1) % h.length] || 0) * u; }

  /** Upper limit of the open sky (balcony above, window frame): same layout as horizon, or null for none. */
  function ceilingAt(az) { const h = obs.ceiling; if (!h) return 90; const x = ((az % 360) + 360) % 360 / 360 * h.length; return Math.min(h[Math.floor(x) % h.length], h[Math.ceil(x) % h.length]); }
  /** Degrees by which a direction clears every obstruction; negative when hidden. */
  const room = (az, alt, r = 0) => Math.min(alt + r - horizonAt(az), obs.ceiling ? ceilingAt(az) - alt + r : 90);

  // ---------- rise, transit, set ----------
  function bisect(f, a, b, tol = 500) { let fa = f(a); for (let i = 0; i < 60 && b - a > tol; i++) { const m = (a + b) / 2, fm = f(m); if (fa <= 0 === fm <= 0) { a = m; fa = fm; } else b = m; } return (a + b) / 2; }
  function golden(f, a, b, tol = 1000) { const g = .6180339887; let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d); while (b - a > tol) { if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); } } return (a + b) / 2; }
  const semis = new Map(), semi = (o, ms) => { if (o.id !== 'Sun' && o.id !== 'Moon') return 0; const k = o.id + Math.round(ms / 6e5); let v = semis.get(k); if (v === undefined) { if (semis.size > 2000) semis.clear(); semis.set(k, v = body(o.id, ms).diam / 2); } return v; };
  /** Height of the upper limb above the mathematical (local=false) or measured (local=true) horizon. */
  const clear = (o, ms, local) => { const l = look(o, ms), r = semi(o, ms); return local ? Math.min(l.alt + r, room(l.az, l.alt, r)) : l.alt + r; };
  const masked = () => !!(obs.horizon || obs.ceiling);
  /**
   * Every stretch between t0 and t1 when at least part of the object clears the true horizon and the personal one.
   * Steps of a minute, 15 s when close to an edge, then bisection: gaps down to about 15 seconds are found.
   * Each: {from,to,full0,full1 (whole disc clear; Sun and Moon), az0,az1,alt0,alt1}.
   */
  function intervals(o, t0, t1) {
    const bins = masked() ? 360 / (obs.horizon || obs.ceiling).length : 0, f = t => clear(o, t, true), whole = t => { const l = look(o, t), r = semi(o, t); return Math.min(l.alt - r, room(l.az, l.alt, -r)); }, out = []; let t = t0, v = f(t), from = v > 0 ? t0 : null;
    const end = b => { const a = look(o, from), z = look(o, b), i = { from, to: b, az0: a.az, alt0: a.alt, az1: z.az, alt1: z.alt }; if (semi(o, from)) { const n = Math.max(8, Math.ceil((b - from) / (2 * MIN))); let p = null, q = null; for (let k = 0; k <= n; k++) { const x = from + (b - from) * k / n; if (whole(x) > 0) { p ??= x; q = x; } } i.full0 = p == null ? null : p > from ? bisect(whole, Math.max(from, p - (b - from) / n), p, 1000) : p; i.full1 = q == null ? null : q < b ? bisect(whole, q, Math.min(b, q + (b - from) / n), 1000) : q; } out.push(i); };
    while (t < t1) { const n = Math.min(t1, t + (bins ? clamp(bins * Math.cos(look(o, t).alt * RAD) * 2 * MIN, 5e3, Math.abs(v) < 1 ? 15e3 : MIN) : Math.abs(v) < 4 ? MIN : 3 * MIN)), w = f(n); if (v <= 0 && w > 0) from = bisect(f, t, n, 500); else if (v > 0 && w <= 0) { end(bisect(f, t, n, 500)); from = null; } t = n; v = w; }
    if (from != null) end(t1); return out;
  }
  function crossings(o, t0, t1, local, step = 10 * MIN) {
    const f = ms => clear(o, ms, local), out = []; let a = t0, fa = f(a);
    for (let t = t0 + step; t <= t1 + step - 1; t += step) { const b = Math.min(t, t1), fb = f(b); if (fa <= 0 !== fb <= 0) { const x = bisect(f, a, b); const l = look(o, x); out.push({ t: x, up: fb > 0, az: l.az, alt: l.alt }); } a = b; fa = fb; }
    return out;
  }
  function transit(o, from) { // next upper culmination
    if (BODYSET.has(o.id)) return A.SearchHourAngle(o.id, observer, 0, time(from), 1).time.date.getTime();
    const f = ms => -look(o, ms, false).alt, w = 23.94 * 36e5; let best = from, bv = 9e9; for (let t = from; t <= from + w; t += w / 48) { const v = f(t); if (v < bv) { bv = v; best = t; } }
    const x = golden(f, best - w / 48, best + w / 48); return x < from ? x + 86164091 : x;
  }
  /** Current or next appearance: geometric rise/set, culmination, and the same against the measured horizon. */
  function appearance(o, ms) {
    const up = clear(o, ms) > 0; let r, s; const back = crossings(o, ms - 25 * 36e5, ms), fwd = crossings(o, ms, ms + 50 * 36e5);
    if (up) { r = back.filter(c => c.up).pop(); s = fwd.find(c => !c.up); } else { r = fwd.find(c => c.up); s = r && fwd.find(c => !c.up && c.t > r.t); }
    const a = r ? r.t : ms, top = transit(o, up || r ? a : ms), tl = look(o, top), out = { up, rise: r || null, set: s || null, top: { t: top, az: tl.az, alt: tl.alt } };
    if (masked()) { const c = crossings(o, a - MIN, s ? s.t + MIN : a + DAY, true); out.localRise = c.find(x => x.up) || null; out.localSet = c.filter(x => !x.up).pop() || null; out.localUp = clear(o, ms, true) > 0; }
    return out;
  }

  // ---------- night and sky brightness (estimates) ----------
  const suns = new Map(); function sunTimes(ms) { const k = key + Math.floor(ms / 6e5); let r = suns.get(k); if (!r) { if (suns.size > 300) suns.clear(); suns.set(k, r = sunTimes_(ms)); } return r; }
  function sunTimes_(ms) { // from local noon before ms to the next noon
    const noon = A.SearchHourAngle('Sun', observer, 0, time(ms), -1).time.date.getTime(), f = d => x => -(sunAlt(x) - d), out = { noon };
    const mid = noon + DAY / 2, hit = (d, a, b) => { const g = x => sunAlt(x) - d; return g(a) > 0 !== g(b) > 0 ? bisect(g, a, b) : null; };
    out.midnight = golden(sunAlt, noon + 8 * 36e5, noon + 16 * 36e5); out.minSun = sunAlt(out.midnight);
    for (const [k, d] of [['set', -.833], ['civil', -6], ['nautical', -12], ['astro', -18]]) { out[k] = hit(d, noon, out.midnight); out[k + 'End'] = hit(d, out.midnight, noon + DAY); }
    return out;
  }
  // zenith sky brightness in V mag per square arcsecond by Bortle class, and by solar depression
  let baseMag = null; const setSkyBase = v => { baseMag = v; }, skyBase = () => baseMag ?? BORTLE[obs.bortle];
  const BORTLE = [0, 21.99, 21.9, 21.7, 21.0, 20.2, 19.3, 18.7, 18.2, 17.6];
  const TWI = [[0, 7.5], [3, 9.8], [6, 13], [9, 16.2], [12, 19], [15, 21.2], [18, 23.5]];
  const lin = m => Math.pow(10, -.4 * m), K = .22; // extinction magnitudes per air mass, typical low site
  const airmass = h => 1 / (Math.sin(Math.max(h, 0) * RAD) + .50572 * Math.pow(Math.max(h, 0) + 6.07995, -1.6364));
  /** Sky brightness toward a direction: light pollution + twilight + moonlight (Krisciunas & Schaefer 1991). */
  function skyMag(ms, e, sun, moon) {
    const X = airmass(azalt(e)[1]); let f = lin(skyBase() - .25 * (Math.min(X, 6) - 1) * (obs.bortle > 3 ? 1 : .5));
    const d = -sun.alt; if (d < 18) { const x = Math.max(d, 0), i = Math.min(5, Math.floor(x / 3)), u = x / 3 - i; f += lin(d < 0 ? 7.5 + d * .35 : TWI[i][1] + (TWI[i + 1][1] - TWI[i][1]) * u); }
    if (moon && moon.alt > 0) { const a = moon.phaseAngle, I = Math.pow(10, -.4 * (3.84 + .026 * Math.abs(a) + 4e-9 * a ** 4)), r = Math.max(1, sep(e, moon.e)), F = Math.pow(10, 5.36) * (1.06 + Math.cos(r * RAD) ** 2) + Math.pow(10, 6.15 - r / 40), B = F * I * Math.pow(10, -.4 * K * airmass(moon.alt)) * (1 - Math.pow(10, -.4 * K * X)); f += lin((20.7233 - Math.log(B / 34.08)) / .92104); }
    return -2.5 * Math.log10(f);
  }
  /** Naked-eye limit for a sky brightness (Schaefer). */
  const nelm = B => 7.93 - 5 * Math.log10(Math.pow(10, 4.316 - B / 5) + 1);
  function kitGain(k = obs.kit) { if (!k || k.type === 'eye') return 0; const D = k.aperture || 50, m = k.mag || 10, exit = D / m, used = Math.min(D, 6.5 * m); return 5 * Math.log10(used / 6.5) - .35 + (exit < 6.5 ? Math.min(1.2, 1.1 * Math.log10(6.5 / exit)) : 0); }
  const sky = new Map();
  function skyState(ms) { const k = Math.round(ms / 2e4); let s = sky.get(k); if (s) return s; const sun = look({ id: 'Sun' }, ms, false), m = body('Moon', ms), l = look({ id: 'Moon' }, ms); s = { sun, moon: { ...l, phase: m.phase, phaseAngle: m.phaseAngle } }; if (sky.size > 500) sky.clear(); sky.set(k, s); return s; }

  // ---------- visibility ----------
  /**
   * Ten checks -> one answer. codes: unsafe, below, hidden, glare, twilight, faint, scope, binoculars, visible, maybe, cloud
   * Every number that led to the answer is returned so that the page can explain it.
   */
  function visibility(o, ms) {
    const l = look(o, ms), s = skyState(ms), r = { alt: l.alt, az: l.az, horizon: horizonAt(l.az), sunAlt: s.sun.alt, moonAlt: s.moon.alt, moonPhase: s.moon.phase, elong: sep(l.e, s.sun.e), t: ms };
    r.cloud = cloudAt(ms); if (o.id === 'Sun') { r.code = l.alt > 0 ? 'unsafe' : 'below'; return r; }
    if (l.alt + semi(o, ms) <= 0) { r.code = 'below'; return r; } if (room(l.az, l.alt, semi(o, ms)) <= 0) { r.code = 'hidden'; r.above = l.alt + semi(o, ms) > r.horizon; r.ceiling = ceilingAt(l.az); return r; }
    if (o.lit === false) { r.code = 'shadow'; return r; }
    const m = magOf(o, ms); if (m == null || !isFinite(m)) { r.code = 'nodata'; return r; }
    r.mag = m; r.ext = K * airmass(l.alt); r.seen = m + r.ext; r.sky = skyMag(ms, l.e, s.sun, o.id === 'Moon' ? null : s.moon); r.limit = nelm(r.sky);
    let need = 0; if (o.kind === 'dso' && o.size) { r.surface = m + 2.5 * Math.log10(Math.max(1, .785 * o.size[0] * o.size[1] * 3600)); need = clamp(Math.log10(Math.max(1, o.size[0])) * 1.1, 0, 2.6); } // extended objects need contrast
    const margin = r.limit - r.seen - need; r.margin = margin;
    if (o.id === 'Moon') r.code = r.elong < 7 ? 'glare' : 'visible';
    else if (r.elong < 8 && s.sun.alt > -6) r.code = 'glare';
    else if (margin > .5) r.code = 'visible'; else if (margin > -.2) r.code = 'maybe';
    else if (s.sun.alt > -10 && nelm(skyBase()) - r.seen - need > 0) r.code = s.sun.alt > -.8 ? 'day' : 'twilight';
    else if (margin + kitGain({ type: 'b', aperture: 50, mag: 10 }) > .3) r.code = 'binoculars'; else if (margin + kitGain({ type: 't', aperture: 150, mag: 75 }) > 0) r.code = 'scope'; else r.code = 'faint';
    r.withKit = obs.kit.type !== 'eye' && margin + kitGain() > .2; r.best = r.code; if (r.cloud != null && r.cloud > 70 && !['day', 'glare'].includes(r.code)) r.code = 'cloud'; return r;
  }
  const GOOD = new Set(['visible', 'maybe', 'binoculars', 'scope']);
  function cloudAt(ms) { const c = obs.cloud; if (!c) return null; const i = Math.round((ms - c.t0) / 36e5); return i >= 0 && i < c.v.length ? c.v[i] : null; }
  /** The practical window: first and last moments an object can really be seen in the night that contains ms, and the best one. */
  function window_(o, ms, { minAlt = 0, equip = 'eye' } = {}) {
    const st = sunTimes(ms), a = st.set ?? st.noon + 6 * 36e5, b = st.setEnd ?? st.noon + 18 * 36e5, ok = equip === 'eye' ? new Set(['visible']) : GOOD; let first = null, last = null, best = null, bs = -1e9;
    const cloud = obs.cloud; obs.cloud = null;
    try { for (let t = a; t <= b; t += 10 * MIN) { const v = visibility(o, t); if (ok.has(v.code) && v.alt >= minAlt) { first ??= t; last = t; const s = Math.min(v.margin ?? 0, 6) + 4 * Math.sin(v.alt * RAD); if (s > bs) { bs = s; best = { t, alt: v.alt, az: v.az }; } } } } finally { obs.cloud = cloud; }
    if (first == null) return null; const good = t => { const c = obs.cloud; obs.cloud = null; const v = visibility(o, t); obs.cloud = c; return ok.has(v.code) && v.alt >= minAlt ? 1 : -1; }; // sharpen both ends to a minute
    if (first > a) first = bisect(good, first - 10 * MIN, first, MIN); if (last + 10 * MIN <= b) last = bisect(good, last, last + 10 * MIN, MIN); return { from: first, to: last, best, night: [a, b] };
  }

  // ---------- Moon ----------
  function moon(ms) {
    const t = time(ms), b = body('Moon', ms), lib = A.Libration(t), ph = A.MoonPhase(t), prev = A.SearchMoonPhase(0, t, -40), ax = A.RotationAxis('Moon', t), sun = body('Sun', ms), N = [ax.north.x, ax.north.y, ax.north.z];
    const M = bodyAxes('Moon', ms), toSun = norm([sun.v[0] * sun.dist - b.v[0] * b.dist, sun.v[1] * sun.dist - b.v[1] * b.dist, sun.v[2] * sun.dist - b.v[2] * b.dist]), ss = radec(apply(M, toSun)), se = radec(apply(M, b.v.map(x => -x)));
    const pole = [0, 0, 1], pa = (p, v) => { const e = norm(cross(pole, v)), n = cross(v, e); return (Math.atan2(dot(p, e), dot(p, n)) * DEG + 360) % 360; };
    const ap = A.SearchLunarApsis(t); return { ...b, phaseLon: ph, age: (ms - prev.date.getTime()) / DAY, km: b.dist * A.KM_PER_AU, geoKm: lib.dist_km, lib: { lat: lib.elat, lon: lib.elon }, sub: { lat: ss[1], lon: wrap(ss[0]) }, earth: { lat: se[1], lon: wrap(se[0]) }, axis: pa(N, b.v), limb: pa(toSun, b.v), apsis: { t: ap.time.date.getTime(), kind: ap.kind, km: ap.dist_km }, earthshine: b.phase < .35 };
  }
  /** Rows: prime meridian, 90 east, north pole of the body in J2000, light time included. */
  function bodyAxes(id, ms, dist) { const d = dist ?? body(id, ms).dist, a = A.RotationAxis(id, time(ms - d * 499004.8)), N = [a.north.x, a.north.y, a.north.z], al = Math.atan2(N[1], N[0]), Q = [-Math.sin(al), Math.cos(al), 0], S = cross(N, Q), w = a.spin * RAD, P = Q.map((q, i) => q * Math.cos(w) + S[i] * Math.sin(w)); return [P, cross(N, P), N]; }
  /** Height of the Sun above a lunar place, in degrees, and whether the place faces us. */
  function lunarSun(m, lat, lon) { const p = vec(lon, lat); return { sun: 90 - sep(p, vec(m.sub.lon, m.sub.lat)), face: 90 - sep(p, vec(m.earth.lon, m.earth.lat)) }; }

  // ---------- time scales ----------
  function clock(ms) {
    const t = time(ms), jd = ms / DAY + 2440587.5, tt = t.tt + 2451545, g = (jd - 2451545) * .01720197 + 6.24006, gast = A.SiderealTime(t), T_ = (jd - 2451545) / 36525, gmst = (((280.46061837 + 360.98564736629 * (jd - 2451545) + .000387933 * T_ * T_) / 15) % 24 + 24) % 24;
    return { utc: ms, jd, mjd: jd - 2400000.5, deltaT: (t.tt - t.ut) * 86400, tt, tai: tt - 32.184 / 86400, tdb: tt + (.001657 * Math.sin(g) + .000022 * Math.sin(2 * g)) / 86400, gmst, gast, last: ((gast + obs.lon / 15) % 24 + 24) % 24, leap: ms > Date.UTC(2017, 0, 1) ? 37 : null };
  }

  // ---------- events ----------
  const NAMES = { Sun: ['השמש', 'the Sun'], Moon: ['הירח', 'the Moon'], Mercury: ['כוכב חמה', 'Mercury'], Venus: ['נוגה', 'Venus'], Mars: ['מאדים', 'Mars'], Jupiter: ['צדק', 'Jupiter'], Saturn: ['שבתאי', 'Saturn'], Uranus: ['אורנוס', 'Uranus'], Neptune: ['נפטון', 'Neptune'] };
  const STARS = { Aldebaran: [[68.98, 16.509], ['אלדברן', 'Aldebaran']], Regulus: [[152.093, 11.967], ['רגולוס', 'Regulus']], Spica: [[201.298, -11.161], ['ספיקה', 'Spica']], Antares: [[247.352, -26.432], ['אנטארס', 'Antares']], M45: [[56.75, 24.117], ['כימה', 'the Pleiades']], Pollux: [[116.329, 28.026], ['פולוקס', 'Pollux']] };
  const memo = new Map();
  const geo = (id, ms) => { if (STARS[id]) return vec(...STARS[id][0]); const k = id + ms; let r = memo.get(k); if (r) return r; const v = A.GeoVector(id, time(ms), true); r = norm([v.x, v.y, v.z]); if (memo.size > 60000) memo.clear(); memo.set(k, r); return r; };
  const target = id => STARS[id] ? { id, kind: 'star', v: vec(...STARS[id][0]), mag: id === 'M45' ? 1.6 : 1 } : { id, kind: 'body' };
  const nm = (id, l) => (STARS[id] ? STARS[id][1] : NAMES[id])[l];
  const ev = (type, t, ids, he, en, x = {}) => ({ id: type + '-' + ids.join('-') + '-' + Math.round(t / 36e5), type, t, ids, he, en, ...x });
  /** When, within hours of an event, can the pair be watched from here. */
  function local(e, hours, slow) {
    let best = null, bs = 1e9; const os = e.ids.filter(i => i !== 'Sun' && (NAMES[i] || STARS[i])).map(target); if (!os.length) return null;
    for (let t = e.t - hours * 36e5; t <= e.t + hours * 36e5; t += 20 * MIN) { const sa = skyState(t).sun.alt; if (sa > -4) continue; const ls = os.map(o => look(o, t)); if (ls.some(l => l.alt < 3 || room(l.az, l.alt) <= 0)) continue; const m = Math.max(...os.map(o => magOf(o, t))); if (sa > -9 && m > 0) continue; const s = Math.abs(t - e.t) / 36e5 * (slow ? .05 : 1) - Math.min(...ls.map(l => l.alt)) * (slow ? 1 : .06); if (s < bs) { bs = s; best = { t, alt: ls[0].alt, az: ls[0].az }; if (ls[1]) best.sep = sep(ls[0].e, ls[1].e); } }
    return best;
  }
  function pairs(t0, t1, out) {
    const go = (a, b, step, lim) => { const f = ms => sep(geo(a, ms), geo(b, ms)); let p = f(t0 - step), q = f(t0), t = t0; while (t < t1) { const n = f(t + step); if (q <= p && q < n) { const x = golden(f, t - step, t + step, 2e4), d = f(x); if (d < lim && x >= t0 && x < t1) { const m = a === 'Moon', el = sep(geo(b === 'M45' || STARS[b] ? a : b, x), geo('Sun', x)); if (el > 9) out.push(ev(m ? 'moon-pair' : 'conjunction', x, [a, b], `${nm(a, 0)} ליד ${nm(b, 0)}`, `${nm(a, 1).replace(/^the /, '').replace(/^./, c => c.toUpperCase())} near ${nm(b, 1)}`, { sep: d, rank: m ? (STARS[b] ? 1 : b === 'Uranus' || b === 'Neptune' ? 0 : 2) : d < .3 ? 5 : d < 1 ? 4 : 3 })); } } p = q; q = n; t += step; } };
    const B = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']; for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) if (!(i > 4 && j > 4)) go(B[i], B[j], DAY, j > 4 ? 1.2 : 4);
    for (const b of B) go('Moon', b, DAY / 4, 6); for (const s in STARS) { go('Moon', s, DAY / 4, 5); for (const b of B.slice(1, 5)) go(b, s, DAY, 3.5); }
  }
  const appLon = (id, ms) => { const t = time(ms), v = A.GeoVector(id, t, true); return A.Ecliptic(v).elon; };
  /** Exact time when the apparent geocentric longitude of a minus b equals angle, refined around a first guess (what almanacs print). */
  function exact(a, b, angle, ms, span) { const f = x => wrap(appLon(a, x) - appLon(b, x) - angle); let p = ms - span, q = ms + span; if (f(p) > 0 === f(q) > 0) return ms; return bisect(f, p, q, 500); }
  function single(t0, t1, out) {
    const T0 = time(t0), each = (f, n = 80) => { let t = T0; for (let i = 0; i < n; i++) { const r = f(t); if (!r) return; const ms = r.ms; if (ms >= t1) return; t = time(ms + DAY); if (ms >= t0) out.push(...[].concat(r.e)); } };
    let q = A.SearchMoonQuarter(T0); const Q = [['מולד הירח', 'New Moon'], ['רבע ראשון', 'First quarter'], ['ירח מלא', 'Full Moon'], ['רבע אחרון', 'Last quarter']];
    while (q.time.date.getTime() < t1) { const ms = exact('Moon', 'Sun', q.quarter * 90, q.time.date.getTime(), 6e5); let x = {}; if (q.quarter === 2) { const km = A.GeoMoon(q.time).Length() * A.KM_PER_AU; x = { km, rank: km < 360000 ? 3 : 1 }; if (km < 360000) x.note = ['קרוב לפריגיאה: הירח גדול בכ-7% מהממוצע', 'Near perigee: about 7% larger than average']; } out.push(ev('moon-phase', ms, ['Moon'], ...Q[q.quarter], { quarter: q.quarter, rank: 1, ...x })); q = A.NextMoonQuarter(q); }
    let ap = A.SearchLunarApsis(T0); while (ap.time.date.getTime() < t1) { out.push(ev('apsis', ap.time.date.getTime(), ['Moon'], ap.kind ? 'הירח באפוגיאה (רחוק)' : 'הירח בפריגיאה (קרוב)', ap.kind ? 'Moon at apogee' : 'Moon at perigee', { km: ap.dist_km, rank: 0 })); ap = A.NextLunarApsis(ap); }
    for (const p of ['Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']) { each(t => { const x = A.SearchRelativeLongitude(p, 0, t), ms = exact(p, 'Sun', 180, x.date.getTime(), 2 * DAY); return { ms, e: ev('opposition', ms, [p], `${nm(p, 0)} בניגוד לשמש`, `${nm(p, 1)} at opposition`, { rank: p === 'Mars' ? 5 : ['Jupiter', 'Saturn'].includes(p) ? 4 : 2 }) }; }); }
    for (const p of ['Mercury', 'Venus']) {
      each(t => { const x = A.SearchMaxElongation(p, t), ms = x.time.date.getTime(), e = x.visibility === 'evening'; return { ms, e: ev('elongation', ms, [p], `${nm(p, 0)} הכי רחוק מהשמש, ב${e ? 'ערב' : 'בוקר'}`, `${nm(p, 1)} at greatest elongation (${e ? 'evening' : 'morning'})`, { angle: x.elongation, evening: e, rank: 3 }) }; });
      for (const [a, he, en] of [[0, 'חולף בין כדור הארץ לשמש', 'at inferior conjunction'], [180, 'מאחורי השמש', 'at superior conjunction']]) each(t => { const ms = exact(p, 'Sun', 0, A.SearchRelativeLongitude(p, a, t).date.getTime(), 2 * DAY); return { ms, e: ev('solar-conj', ms, [p, 'Sun'], `${nm(p, 0)} ${p === 'Venus' ? he.replace('חולף', 'חולפת') : he}`, `${nm(p, 1)} ${en}`, { rank: 0 }) }; });
      each(t => { const x = A.SearchTransit(p, t), ms = x.peak.date.getTime(); return { ms, e: ev('transit', ms, [p, 'Sun'], `מעבר ${nm(p, 0)} על פני השמש`, `Transit of ${nm(p, 1)}`, { rank: 5, t0: x.start.date.getTime(), t1: x.finish.date.getTime() }) }; });
    }
    for (const p of PLANETS) { // stationary points in ecliptic longitude
      const L = ms => A.Ecliptic(A.GeoVector(p, time(ms), true)).elon, d = ms => wrap(L(ms + 432e5) - L(ms - 432e5)); let a = d(t0); for (let t = t0; t < t1; t += 4 * DAY) { const b = d(t + 4 * DAY); if (a > 0 !== b > 0) { const x = bisect(d, t, t + 4 * DAY, 6e5); if (x < t1) out.push(ev('station', x, [p], `${nm(p, 0)} ${b < 0 ? 'מתחיל' : 'מסיים'}${p === 'Venus' ? '' : ''} נסיגה`.replace('נוגה מתחיל', 'נוגה מתחילה').replace('נוגה מסיים', 'נוגה מסיימת'), `${nm(p, 1)} ${b < 0 ? 'begins' : 'ends'} retrograde motion`, { rank: 0 })); } a = b; }
    }
    for (let y = new Date(t0).getUTCFullYear(); y <= new Date(t1).getUTCFullYear(); y++) { const s = A.Seasons(y); for (const [k, he, en] of [['mar_equinox', 'שוויון מרץ', 'March equinox'], ['jun_solstice', 'היפוך יוני', 'June solstice'], ['sep_equinox', 'שוויון ספטמבר', 'September equinox'], ['dec_solstice', 'היפוך דצמבר', 'December solstice']]) { const ms = s[k].date.getTime(); if (ms >= t0 && ms < t1) out.push(ev('season', ms, ['Sun'], he, en, { rank: 1 })); } }
  }
  function lunarEclipses(t0, t1, out) {
    for (let e = A.SearchLunarEclipse(time(t0)); e.peak.date.getTime() < t1; e = A.NextLunarEclipse(e.peak)) {
      const p = e.peak.date.getTime(), c = {}, put = (k, m) => { if (m > 0) { c[k + '0'] = p - m * MIN; c[k + '1'] = p + m * MIN; } }; put('pen', e.sd_penum); put('par', e.sd_partial); put('tot', e.sd_total);
      const alts = Object.fromEntries(Object.entries({ ...c, peak: p }).map(([k, t]) => { const l = look({ id: 'Moon' }, t); return [k, { t, alt: l.alt, az: l.az, seen: l.alt > horizonAt(l.az) }]; })), any = Object.values(alts).some(x => x.seen), K_ = { penumbral: ['ליקוי ירח חצי-צל', 'Penumbral lunar eclipse', 2], partial: ['ליקוי ירח חלקי', 'Partial lunar eclipse', 4], total: ['ליקוי ירח מלא', 'Total lunar eclipse', 5] }[e.kind];
      const sh = shadow(p); out.push(ev('lunar-eclipse', p, ['Moon'], K_[0], K_[1], { rank: any ? K_[2] : 1, kind: e.kind, contacts: alts, umbralMag: sh.umbralMag, seen: any, t0: c.pen0, t1: c.pen1 }));
    }
  }
  /** Earth's shadow at the Moon's distance: centre (J2000 topocentric unit), radii in degrees (Danjon enlargement 1/85 of the parallax... 1.01). */
  function shadow(ms) {
    const t = time(ms), s = A.GeoVector('Sun', t, true), g = A.GeoMoon(t), sd = Math.hypot(s.x, s.y, s.z), md = Math.hypot(g.x, g.y, g.z), axis = [-s.x / sd, -s.y / sd, -s.z / sd], off = A.ObserverVector(t, observer, false), oj = A.RotateVector(A.Rotation_EQD_EQJ(t), A.ObserverVector(t, observer, true));
    const pi_m = 1.01 * Math.asin(6378.137 / (md * A.KM_PER_AU)) * DEG, pi_s = Math.asin(6378.137 / (sd * A.KM_PER_AU)) * DEG, ss = Math.asin(695700 / (sd * A.KM_PER_AU)) * DEG, sm = Math.asin(1737.4 / (md * A.KM_PER_AU)) * DEG, U = pi_m + pi_s - ss, Pn = pi_m + pi_s + ss, d = sep(norm([g.x, g.y, g.z]), axis);
    const c = norm([axis[0] * md - oj.x, axis[1] * md - oj.y, axis[2] * md - oj.z]); return { v: c, umbra: U, penumbra: Pn, d, umbralMag: (U + sm - d) / (2 * sm), penumbralMag: (Pn + sm - d) / (2 * sm) };
  }
  function obscuration(ms, o = observer) { // observer-specific: fraction of the solar disc covered
    const t = time(ms), s = A.Equator('Sun', t, o, false, true), m = A.Equator('Moon', t, o, false, true), rs = Math.asin(695700 / (s.dist * A.KM_PER_AU)) * DEG, rm = Math.asin(1737.4 / (m.dist * A.KM_PER_AU)) * DEG, d = sep(norm([s.vec.x, s.vec.y, s.vec.z]), norm([m.vec.x, m.vec.y, m.vec.z]));
    let f = 0; if (d < rs + rm) { if (d <= Math.abs(rs - rm)) f = rm >= rs ? 1 : (rm / rs) ** 2; else { const a = Math.acos((d * d + rs * rs - rm * rm) / (2 * d * rs)), b = Math.acos((d * d + rm * rm - rs * rs) / (2 * d * rm)); f = (rs * rs * (a - Math.sin(2 * a) / 2) + rm * rm * (b - Math.sin(2 * b) / 2)) / (Math.PI * rs * rs); } }
    return { f, d, rs, rm, mag: Math.max(0, (rs + rm - d) / (2 * rs)) };
  }
  function solarEclipses(t0, t1, out) {
    const K_ = { total: ['ליקוי חמה מלא', 'Total solar eclipse'], annular: ['ליקוי חמה טבעתי', 'Annular solar eclipse'], partial: ['ליקוי חמה חלקי', 'Partial solar eclipse'] };
    for (let e = A.SearchGlobalSolarEclipse(time(t0)); e.peak.date.getTime() < t1; e = A.NextGlobalSolarEclipse(e.peak)) {
      const p = e.peak.date.getTime(), l = A.SearchLocalSolarEclipse(time(p - 1.2 * DAY), observer), here = Math.abs(l.peak.time.date.getTime() - p) < DAY / 2 ? l : null, x = { kind: e.kind, global: { t: p, lat: e.latitude, lon: e.longitude }, rank: 2, seen: false };
      if (here) { const C = {}; for (const [k, q] of [['c1', here.partial_begin], ['c2', here.total_begin], ['peak', here.peak], ['c3', here.total_end], ['c4', here.partial_end]]) if (q) { const t = q.time.date.getTime(), g = look({ id: 'Sun' }, t); C[k] = { t, alt: g.alt, az: g.az, seen: g.alt > horizonAt(g.az) }; } const o = obscuration(C.peak.t); Object.assign(x, { contacts: C, localKind: here.kind, obscuration: here.obscuration, magnitude: o.mag, seen: Object.values(C).some(c => c.seen), t0: C.c1.t, t1: C.c4.t }); x.rank = x.seen ? 5 : 2; }
      out.push(ev('solar-eclipse', x.seen ? x.contacts.peak.t : p, ['Sun', 'Moon'], ...K_[e.kind], x));
    }
  }
  /** Path of the central line and a coarse map of the greatest obscuration. */
  function eclipsePath(peak, onStep) {
    const line = []; for (let t = peak - 4 * 36e5; t <= peak + 4 * 36e5; t += 2 * MIN) { const T_ = time(t), s = A.GeoVector('Sun', T_, true), m = A.GeoMoon(T_), k = A.KM_PER_AU, M = [m.x * k, m.y * k, m.z * k], d = norm([M[0] - s.x * k, M[1] - s.y * k, M[2] - s.z * k]), rot = A.Rotation_EQJ_EQD(T_), q = v => { const r = A.RotateVector(rot, new A.Vector(v[0], v[1], v[2], T_)); return [r.x, r.y, r.z / .99664719]; }, a = q(M), b = q(d), B = dot(a, b), D = B * B - dot(b, b) * (dot(a, a) - 6378.137 ** 2); if (D < 0) continue; const u = (-B - Math.sqrt(D)) / dot(b, b), p = [a[0] + b[0] * u, a[1] + b[1] * u, a[2] + b[2] * u], lon = wrap(Math.atan2(p[1], p[0]) * DEG - A.SiderealTime(T_) * 15), lat = Math.atan2(p[2] / .99664719, Math.hypot(p[0], p[1])) * DEG; line.push({ t, lat, lon }); }
    const rows = []; for (let la = -85; la <= 85; la += 5) { const r = []; for (let lo = -180; lo < 180; lo += 5) { const o = new A.Observer(la, lo, 0); let best = 0; for (let t = peak - 3 * 36e5; t <= peak + 3 * 36e5; t += 20 * MIN) { const h = A.Horizon(time(t), o, ...(z => [z.ra, z.dec])(A.Equator('Sun', time(t), o, true, true)), null).altitude; if (h < -.5) continue; best = Math.max(best, obscuration(t, o).f); } r.push(+best.toFixed(2)); } rows.push(r); if (onStep) onStep(rows.length / 35); }
    return { line, rows, lat0: -85, lon0: -180, step: 5 };
  }
  const sunLon = ms => A.Ecliptic(A.GeoVector('Sun', time(ms), true)).elon; // of J2000
  function showers(list, t0, t1, out) { // list rows: {code,he,en,peak,start,end,ra,dec,dra,ddec,zhr,r,v,parent}
    for (const s of list) { let t = t0 - 20 * DAY; const x = wrap(s.peak - (() => { const e = A.SunPosition(time(t)); return e.elon - (A.MakeTime(new Date(t)).ut / 36525) * 1.39697; })()); let g = t + ((x + 360) % 360) / .98565 * DAY; const f = ms => { const e = A.SunPosition(time(ms)); return wrap(e.elon - time(ms).ut / 36525 * 1.39697 - s.peak); }; const p = bisect(f, g - 6 * DAY, g + 6 * DAY); for (const q of [p, p + 365.256 * DAY]) if (q >= t0 && q < t1) { const w = showerNight(s, q); out.push(ev('meteors', q, [s.code], `מטר ${s.he}`, s.en, { shower: s.code, zhr: s.zhr, rank: s.zhr >= 80 ? 4 : s.zhr >= 18 ? 3 : 1, ...w })); } }
  }
  function radiant(s, ms) { const e = A.SunPosition(time(ms)), d = wrap(e.elon - time(ms).ut / 36525 * 1.39697 - s.peak); return vec(s.ra + (s.dra || 0) * d, s.dec + (s.ddec || 0) * d); }
  /** Expected rate = ZHR * sin(h) * r^(limit-6.5), averaged sky; the best hour of the night nearest to the peak. */
  function showerNight(s, peak) {
    const ns = [peak - DAY / 2, peak + DAY / 2].map(sunTimes).filter((n, i, a) => !i || Math.abs(n.noon - a[0].noon) > DAY / 4); let best = null;
    for (const n of ns) for (let t = n.civil ?? n.noon + 7 * 36e5; t < (n.civilEnd ?? n.noon + 17 * 36e5); t += 15 * MIN) { const e = refract(apply(frame(t), radiant(s, t))), h = azalt(e); if (h[1] <= 0) continue; const k = skyState(t), up = enu(h[0], Math.max(h[1], 50)), lim = nelm(skyMag(t, up, k.sun, k.moon)) - .25, z = s.zhr * Math.pow(10, -.08 * Math.abs(t - peak) / 36e5 / 6), r = z * Math.sin(h[1] * RAD) * Math.pow(s.r || 2.5, lim - 6.5); if (!best || r > best.rate) best = { t, rate: r, alt: h[1], az: h[0], limit: lim, moon: k.moon.alt > 0 ? k.moon.phase : 0 }; }
    return { local: best, seen: !!best };
  }
  function occultations(stars, t0, t1, out) { // bright stars and planets hidden by the Moon from this place
    const cand = [...stars.filter(s => s.mag < 3.8 && Math.abs(A.Ecliptic(new A.Vector(...s.v, time(t0))).elat) < 7), ...['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].map(id => ({ id, kind: 'body', he: nm(id, 0), en: nm(id, 1) }))];
    for (let t = t0; t < t1; t += 6 * 36e5) { const m = geo('Moon', t + 3 * 36e5); for (const s of cand) { const v = s.v || geo(s.id, t); if (sep(m, v) > 4.2) continue; const f = ms => sep(dir({ id: 'Moon' }, ms), dir(s, ms)); let b = 9, bt = 0; for (let x = t; x < t + 6 * 36e5; x += 10 * MIN) { const d = f(x); if (d < b) { b = d; bt = x; } } if (b > .6 || bt === t) continue; bt = golden(f, bt - 10 * MIN, bt + 10 * MIN); const r = body('Moon', bt).diam / 2; if (f(bt) >= r) continue; const g = ms => f(ms) - r, a = bisect(g, bt - 9e6, bt), z = bisect(g, bt, bt + 9e6), la = look(s, a), lz = look(s, z), sa = sunAlt(a), sz = sunAlt(z), bright = s.kind === 'body'; const ok = (l, su) => l.alt > Math.max(2, horizonAt(l.az)) && (su < -5 || bright && s.id === 'Venus'); if (ok(la, sa) || ok(lz, sz)) out.push(ev('occultation', a, ['Moon', s.id], `הירח מסתיר את ${s.he}`, `The Moon hides ${s.en}`, { rank: bright ? 5 : s.mag < 2 ? 4 : 2, t0: a, t1: z, contacts: { in: { t: a, ...pick(la), seen: ok(la, sa) }, out: { t: z, ...pick(lz), seen: ok(lz, sz) } }, seen: true })); } }
  }
  const pick = l => ({ alt: l.alt, az: l.az });
  /** Galilean moon phenomena: transits, shadow transits, occultations, eclipses. Accuracy about a minute or two. */
  function jupiter(t0, t1) {
    const out = [], R = 71492 / A.KM_PER_AU, N = { io: ['איו', 'Io'], europa: ['אירופה', 'Europa'], ganymede: ['גנימד', 'Ganymede'], callisto: ['קליסטו', 'Callisto'] };
    const st = ms => { const j = A.GeoVector('Jupiter', time(ms), true), d = Math.hypot(j.x, j.y, j.z), T_ = time(ms - d * 499004.8), m = A.JupiterMoons(T_), h = A.HelioVector('Jupiter', T_), ax = A.RotationAxis('Jupiter', T_).north, E = norm([j.x, j.y, j.z]), S = norm([h.x, h.y, h.z]), n = [ax.x, ax.y, ax.z], o = {}; for (const k in N) { const p = [m[k].x / R, m[k].y / R, m[k].z / R], f = u => { const z = dot(p, u), c = [p[0] - u[0] * z, p[1] - u[1] * z, p[2] - u[2] * z], y = dot(c, n); return [Math.hypot(Math.sqrt(Math.max(0, dot(c, c) - y * y)), y / .935) - 1, z]; }; o[k] = [f(E), f(S)]; } return o; };
    const step = 10 * MIN; let p = st(t0); for (let t = t0; t < t1; t += step) { const q = st(t + step); for (const k in N) for (const w of [0, 1]) { const a = p[k][w][0], b = q[k][w][0]; if (a > 0 === b > 0) continue; const x = bisect(ms => st(ms)[k][w][0], t, t + step, 5e3), z = st(x)[k][w][1], start = b < 0, type = z < 0 ? (w ? 'shadow' : 'transit') : (w ? 'eclipse' : 'occult'); const H = { transit: ['מתחיל לחלוף על פני צדק', 'מסיים לחלוף על פני צדק', 'starts to cross Jupiter', 'leaves Jupiter’s disc'], shadow: ['הצל שלו עולה על צדק', 'הצל שלו יורד מצדק', 'casts its shadow on Jupiter', 'shadow leaves Jupiter'], occult: ['נעלם מאחורי צדק', 'מופיע מאחורי צדק', 'goes behind Jupiter', 'reappears'], eclipse: ['נכנס לצל של צדק', 'יוצא מהצל של צדק', 'enters Jupiter’s shadow', 'leaves the shadow'] }[type]; out.push({ t: x, moon: k, type, start, he: `${N[k][0]} ${H[start ? 0 : 1]}`, en: `${N[k][1]} ${H[start ? 2 : 3]}` }); } p = q; }
    return out;
  }
  /** Everything between two dates. opts: {showers, stars}. Sorted by time, with local circumstances. */
  function events(t0, t1, opts = {}) {
    const out = []; pairs(t0, t1, out); single(t0, t1, out); lunarEclipses(t0, t1, out); solarEclipses(t0, t1, out); if (opts.showers) showers(opts.showers, t0, t1, out); if (opts.stars) occultations(opts.stars, t0, t1, out);
    for (const e of out) if (e.seen === undefined && !['season', 'apsis', 'station', 'solar-conj', 'moon-phase'].includes(e.type)) { e.local = local(e, e.type === 'moon-pair' ? 12 : 16, ['opposition', 'elongation'].includes(e.type)); e.seen = !!e.local; if (!e.seen) e.rank = Math.min(e.rank, 1); }
    return out.sort((a, b) => a.t - b.t);
  }

  // ---------- pointing guidance ----------
  function guide(from, to) { const d = sep(enu(from.az, from.alt), enu(to.az, to.alt)), turn = wrap(to.az - from.az), up = to.alt - from.alt; return { d, turn, up }; }

  setObserver({});
  const Core = { A, obs, setObserver, get observer() { return observer; }, time, frame, apply, azalt, enu, vec, radec, sep, norm, dot, cross, wrap, clamp, refraction, refrScale, refract, beta: betaC, aberr, dir, body, look, sunAlt, magOf, horizonAt, ceilingAt, room, masked, intervals, appearance, transit, crossings, sunTimes, skyMag, skyState, nelm, kitGain, airmass, visibility, window: window_, GOOD, cloudAt, moon, bodyAxes, lunarSun, clock, events, shadow, obscuration, eclipsePath, radiant, showerNight, jupiter, guide, bisect, golden, PLANETS, RADIUS, BODYSET, NAMES, BORTLE, setSkyBase };
  root.Core = Core; if (typeof module !== 'undefined') module.exports = Core;
})(typeof self !== 'undefined' ? self : globalThis);
