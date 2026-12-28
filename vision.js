/* Astrophotography and plate solving. No DOM, no dependencies: works in a page, in a worker and in Node.
 *
 * Conventions
 *   Pixels: the centre of the top left pixel is (0,0), so the image centre is ((w-1)/2,(h-1)/2).
 *   Camera frame: x right in the image, y down, z forward. pixel = c + f*(x/z,y/z)*(1+k1*r2).
 *   Sky frame: unit vectors, J2000 (x to RA 0, z to the north pole). R maps sky to camera (row major, 9 numbers in 3 rows).
 *   Field of view: always along the LONG side of the image, unless the name says otherwise. */
(function (root) {
"use strict";

const DEG = Math.PI / 180;
const LOG10 = Math.LN10;
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ------------------------------------------------------------------ explanations */

const REASONS = {
  ok:          ["השמיים זוהו", "Sky identified"],
  blur:        ["התמונה מרוחה. צריך להשעין את הטלפון או לקצר את החשיפה", "The photo is smeared. Rest the phone on something or shorten the exposure"],
  few_stars:   ["יש מעט מדי כוכבים בתמונה. כדאי חשיפה ארוכה יותר או מקום חשוך יותר", "Too few stars in the photo. Try a longer exposure or a darker place"],
  clouds:      ["נראה שיש עננים או אובך שמסתירים את הכוכבים", "Clouds or haze seem to hide the stars"],
  bright:      ["השמיים בתמונה בהירים מדי והכוכבים נבלעים בהם", "The sky in the photo is too bright and drowns the stars"],
  overexposed: ["התמונה שרופה. צריך להוריד חשיפה או ISO", "The photo is overexposed. Lower the exposure or the ISO"],
  no_match:    ["נמצאו נקודות אור, אבל הן לא מתאימות בוודאות לאף אזור בשמיים", "Points of light were found, but they do not certainly match any part of the sky"],
  bad_input:   ["אי אפשר לקרוא את התמונה", "The image cannot be read"]
};
function reason(code, detail) {
  const t = REASONS[code];
  return { code, he: t[0], en: t[1], detail: detail || {} };
}

/* Why did a photo fail? The most specific measured cause wins, otherwise "no_match". */
function explain(n, diag, detail) {
  const d = Object.assign({ stars: n }, detail);
  if (diag) Object.assign(d, { elong: diag.elong, background: diag.bright, saturated: diag.saturated, cloud: diag.cloudy });
  if (diag) {
    if (diag.saturated > 0.25 || diag.bright > 0.85) return reason("overexposed", d);
    if (diag.blur) return reason("blur", d);
    if (n < 12 && diag.bright > 0.4) return reason("bright", d);
    if (n < 25 && diag.cloudy > 0.5) return reason("clouds", d);
  }
  if (n < 8) return reason("few_stars", d);
  return reason("no_match", d);
}

/* ------------------------------------------------------------------ detection */

/* Average bin x bin blocks into one luminance plane. */
function luminance(img, bin) {
  const { data, width } = img;
  const w = Math.floor(width / bin), h = Math.floor(img.height / bin);
  const L = new Float32Array(w * h), k = 1 / (4 * bin * bin);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = 0; j < bin; j++) {
        let p = ((y * bin + j) * width + x * bin) * 4;
        for (let i = 0; i < bin; i++, p += 4) s += data[p] + 2 * data[p + 1] + data[p + 2];
      }
      L[y * w + x] = s * k;
    }
  }
  return { L, w, h };
}

/* Median and robust sigma of the first n values of buf after three rounds of 3-sigma clipping. Sorts buf. */
function clippedMedian(buf, n) {
  const a = buf.subarray(0, n).sort();
  let lo = 0, hi = n, med = 0, sig = 0;
  for (let round = 0; round < 3; round++) {
    const m = hi - lo;
    if (m < 5) break;
    med = 0.5 * (a[lo + ((m - 1) >> 1)] + a[lo + (m >> 1)]);
    sig = (a[lo + Math.floor(m * 0.8413)] - a[lo + Math.floor(m * 0.1587)]) / 2;
    const low = med - 3 * sig, high = med + 3 * sig;
    while (lo < hi && a[lo] < low) lo++;
    while (hi > lo && a[hi - 1] > high) hi--;
  }
  return [med, sig];
}

/* Statistics on a grid of tiles. */
function tileStats(P, w, h, T) {
  const gw = Math.max(1, Math.round(w / T)), gh = Math.max(1, Math.round(h / T));
  const med = new Float32Array(gw * gh), sig = new Float32Array(gw * gh);
  const buf = new Float32Array(4096);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x0 = Math.floor(i * w / gw), x1 = Math.floor((i + 1) * w / gw);
    const y0 = Math.floor(j * h / gh), y1 = Math.floor((j + 1) * h / gh);
    const area = (x1 - x0) * (y1 - y0), step = Math.max(1, Math.ceil(area / 900)) | 1;
    let n = 0, c = 0;
    for (let y = y0; y < y1; y++) for (let x = x0 + ((step - c % step) % step); x < x1; x += step) {
      if (n < 4096) buf[n++] = P[y * w + x];
      c = (y - y0 + 1) * 7;
    }
    const r = clippedMedian(buf, n);
    med[j * gw + i] = r[0]; sig[j * gw + i] = r[1];
  }
  return { gw, gh, med, sig };
}

function medianFilterGrid(g, gw, gh) {
  const out = new Float32Array(g.length), v = [];
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    v.length = 0;
    for (let b = Math.max(0, j - 1); b <= Math.min(gh - 1, j + 1); b++)
      for (let a = Math.max(0, i - 1); a <= Math.min(gw - 1, i + 1); a++) v.push(g[b * gw + a]);
    v.sort((p, q) => p - q);
    out[j * gw + i] = v[v.length >> 1];
  }
  return out;
}

/* Bilinear interpolation of a tile grid, one row at a time. */
function gridRow(g, gw, gh, w, h, y, out) {
  const fy = clamp((y + 0.5) * gh / h - 0.5, 0, gh - 1), j = Math.min(gh - 1, Math.floor(fy)), j2 = Math.min(gh - 1, j + 1), ty = fy - j;
  for (let x = 0; x < w; x++) {
    const fx = clamp((x + 0.5) * gw / w - 0.5, 0, gw - 1), i = Math.floor(fx), i2 = Math.min(gw - 1, i + 1), tx = fx - i;
    out[x] = (g[j * gw + i] * (1 - tx) + g[j * gw + i2] * tx) * (1 - ty) + (g[j2 * gw + i] * (1 - tx) + g[j2 * gw + i2] * tx) * ty;
  }
  return out;
}

/* Separable 1 4 6 4 1 filter: close to the matched filter for a star about 2.5 pixels wide. */
function smooth5(src, w, h) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      const a = o + (x > 1 ? x - 2 : 0), b = o + (x > 0 ? x - 1 : 0), d = o + (x < w - 1 ? x + 1 : w - 1), e = o + (x < w - 2 ? x + 2 : w - 1);
      tmp[o + x] = (src[a] + src[e] + 4 * (src[b] + src[d]) + 6 * src[o + x]) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const c = y * w, a = Math.max(0, y - 2) * w, b = Math.max(0, y - 1) * w, d = Math.min(h - 1, y + 1) * w, e = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x++) dst[c + x] = (tmp[a + x] + tmp[e + x] + 4 * (tmp[b + x] + tmp[d + x]) + 6 * tmp[c + x]) / 16;
  }
  return dst;
}

/* How far the background is from a smooth quadratic surface: clouds, haze, terrain. Returns residual / level. */
function backgroundTexture(g, gw, gh) {
  const N = 6, A = new Float64Array(N * N), b = new Float64Array(N), row = new Float64Array(N);
  const basis = (i, j) => {
    const u = gw > 1 ? 2 * i / (gw - 1) - 1 : 0, v = gh > 1 ? 2 * j / (gh - 1) - 1 : 0;
    row[0] = 1; row[1] = u; row[2] = v; row[3] = u * u; row[4] = u * v; row[5] = v * v;
  };
  let mean = 0;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    basis(i, j);
    const z = g[j * gw + i]; mean += z;
    for (let p = 0; p < N; p++) { b[p] += row[p] * z; for (let q = 0; q < N; q++) A[p * N + q] += row[p] * row[q]; }
  }
  mean /= g.length;
  const c = solveLinear(A, b, N);
  if (!c) return 0;
  const res = [];
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    basis(i, j);
    let z = g[j * gw + i];
    for (let p = 0; p < N; p++) z -= c[p] * row[p];
    res.push(Math.abs(z));
  }
  res.sort((p, q) => p - q);
  return 1.4826 * res[res.length >> 1] / (mean + 4);
}

/* Find stars.
 * opts: maxSide (working size, default 2200), sigma (threshold, default 5), maxStars (default 400) */
function detect(img, opts) {
  opts = opts || {};
  if (!img || !img.data || !(img.width > 15) || !(img.height > 15) || img.data.length < img.width * img.height * 4)
    throw new Error("detect: RGBA image expected");
  const W = img.width, H = img.height;
  const bin = Math.max(1, Math.ceil(Math.max(W, H) / (opts.maxSide || 2200)));
  const { L, w, h } = luminance(img, bin);
  const long = Math.max(w, h), T = Math.max(16, long / 40);

  // Background, subtracted in place into D. Its level is kept for the diagnostics.
  const st = tileStats(L, w, h, T), { gw, gh } = st;
  const bg = medianFilterGrid(st.med, gw, gh);
  const D = new Float32Array(w * h), row = new Float32Array(w);
  let saturatedCount = 0;
  for (let y = 0; y < h; y++) {
    gridRow(bg, gw, gh, w, h, y, row);
    for (let x = 0, p = y * w; x < w; x++, p++) { D[p] = L[p] - row[x]; if (L[p] >= 250) saturatedCount++; }
  }
  const S = smooth5(D, w, h);
  const ns = tileStats(S, w, h, T), noiseGrid = ns.sig;
  // 8-bit files quantise a dark sky to a few levels, so the measured noise may be far too small.
  const floor = opts.noiseFloor || 0.32;
  for (let i = 0; i < noiseGrid.length; i++) noiseGrid[i] = Math.max(noiseGrid[i] * 1.02, floor);
  const sortedNoise = Float32Array.from(noiseGrid).sort(), noiseMed = sortedNoise[sortedNoise.length >> 1];

  // Connected components above the local threshold.
  const k = opts.sigma || 5, mark = new Uint8Array(w * h);
  const thr = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    gridRow(noiseGrid, ns.gw, ns.gh, w, h, y, row);
    for (let x = 0, p = y * w; x < w; x++, p++) { thr[p] = k * row[x]; if (S[p] > thr[p]) mark[p] = 1; }
  }
  const maxDiam = Math.max(16, 0.016 * long), maxArea = Math.max(150, Math.PI / 4 * maxDiam * maxDiam * 2);
  const stack = new Int32Array(w * h), found = [], hot = [];
  let blobs = 0, edges = 0;
  for (let p0 = 0; p0 < mark.length; p0++) {
    if (mark[p0] !== 1) continue;
    let n = 0, top = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    stack[top++] = p0; mark[p0] = 2;
    while (n < top) {
      const p = stack[n++], x = p % w, y = (p - x) / w;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let b = y > 0 ? -1 : 0; b <= (y < h - 1 ? 1 : 0); b++) for (let a = x > 0 ? -1 : 0; a <= (x < w - 1 ? 1 : 0); a++) {
        const q = p + b * w + a;
        if (mark[q] === 1) { mark[q] = 2; stack[top++] = q; }
      }
    }
    if (n > maxArea) { blobs++; continue; }
    if (minX < 1 || minY < 1 || maxX > w - 2 || maxY > h - 2) { edges++; continue; }
    const pix = stack.slice(0, n);
    for (const part of deblend(pix, S, w)) {
      const s = measure(part, L, D, S, thr, w, h, k);
      if (!s) continue;
      if (s.diam > maxDiam && s.elong < 2.5) { blobs++; continue; }
      // A lit window or a sign: a sharp plateau that is not simply clipped. Stars have wings.
      if (s.half >= 14 && s.saturated < 0.3 * s.half && s.high > 0.7 * s.half) { blobs++; continue; }
      if (!isolated(s, S, w, h)) { edges++; continue; }
      if (isHot(s, img, bin)) { hot.push({ x: s.px * bin + (bin >> 1), y: s.py * bin + (bin >> 1) }); continue; }
      found.push(s);
    }
  }
  found.sort((a, b) => b.flux - a.flux);

  // Consistent elongation of the well measured stars means that the phone moved.
  const good = found.filter(s => s.snr > 7 && s.area >= 9).slice(0, 80);
  let el = 1, cs = 0, sn = 0;
  if (good.length) {
    const e = good.map(s => s.elong).sort((a, b) => a - b);
    el = e[e.length >> 1];
    for (const s of good) { cs += Math.cos(2 * s.angle * DEG); sn += Math.sin(2 * s.angle * DEG); }
  }
  const coherence = good.length ? Math.hypot(cs, sn) / good.length : 0;
  const blurAngle = 0.5 * Math.atan2(sn, cs) / DEG;
  const blur = (good.length >= 5 && el > 1.6 && coherence > 0.7) || (good.length >= 3 && el > 2 && coherence > 0.92);
  // A single long streak among round stars is a satellite, a plane or an edge.
  const stars = found.filter(s => s.elong < Math.max(2.6, 1.7 * el)).slice(0, opts.maxStars || 400).map(s => ({
    x: (s.x + 0.5) * bin - 0.5, y: (s.y + 0.5) * bin - 0.5,
    flux: s.flux * bin * bin, peak: s.peak, fwhm: s.fwhm * bin, elong: s.elong, angle: s.angle, snr: s.snr,
    // Leaves and roofs raise the local noise. The solver looks at stars from calm sky first.
    weight: Math.pow(Math.min(1, 1.5 * noiseMed * k / s.thr), 2)
  }));

  const levels = Float32Array.from(bg).sort(), level = levels[levels.length >> 1];
  const texture = backgroundTexture(bg, gw, gh);
  const widths = stars.slice(0, 60).map(s => s.fwhm).sort((a, b) => a - b);
  return {
    stars, background: level, noise: noiseMed, hot,
    diag: {
      blur, elong: +el.toFixed(2), blurAngle: blur ? +blurAngle.toFixed(1) : null, coherence: +coherence.toFixed(2),
      fwhm: widths.length ? +widths[widths.length >> 1].toFixed(2) : null,
      cloudy: +clamp(texture / 0.2, 0, 1).toFixed(2), bright: +(level / 255).toFixed(3),
      saturated: +(saturatedCount / (w * h)).toFixed(4), n: stars.length, blobs, edges, hot: hot.length, bin
    }
  };
}

/* Split a component that holds several clear peaks. */
function deblend(pix, S, w) {
  if (pix.length < 14) return [pix];
  const peaks = [];
  for (const p of pix) {
    const v = S[p];
    if (v > S[p - 1] && v >= S[p + 1] && v > S[p - w] && v >= S[p + w] && v > S[p - w - 1] && v >= S[p + w + 1] && v > S[p - w + 1] && v >= S[p + w - 1]) peaks.push(p);
  }
  if (peaks.length < 2) return [pix];
  peaks.sort((a, b) => S[b] - S[a]);
  const keep = [];
  for (const p of peaks) {
    const x = p % w, y = (p - x) / w;
    let ok = true;
    for (const q of keep) {
      const qx = q % w, qy = (q - qx) / w, d = Math.hypot(qx - x, qy - y);
      if (d < 4) { ok = false; break; }
      let valley = Infinity;
      for (let t = 1; t < d; t++) valley = Math.min(valley, S[Math.round(y + (qy - y) * t / d) * w + Math.round(x + (qx - x) * t / d)]);
      if (valley > 0.7 * S[p]) { ok = false; break; }
    }
    if (ok) keep.push(p);
    if (keep.length >= 8) break;
  }
  if (keep.length < 2) return [pix];
  const parts = keep.map(() => []);
  for (const p of pix) {
    const x = p % w, y = (p - x) / w;
    let best = 0, bd = Infinity;
    keep.forEach((q, i) => { const qx = q % w, d = (qx - x) ** 2 + ((q - qx) / w - y) ** 2; if (d < bd) { bd = d; best = i; } });
    parts[best].push(p);
  }
  return parts;
}

function measure(pix, L, D, S, thr, w, h, k) {
  let peak = -Infinity, sPeak = -Infinity, at = 0, flux = 0, mx = 0, my = 0, sat = 0;
  for (const p of pix) {
    const d = D[p] > 0 ? D[p] : 0, x = p % w;
    if (S[p] > sPeak) { sPeak = S[p]; at = p; }
    if (D[p] > peak) peak = D[p];
    if (L[p] >= 250) sat++;
    flux += d; mx += d * x; my += d * ((p - x) / w);
  }
  if (!(flux > 0)) return null;
  mx /= flux; my /= flux;
  let xx = 0, yy = 0, xy = 0, half = 0, high = 0;
  for (const p of pix) {
    if (D[p] > 0.5 * peak) half++;
    if (D[p] > 0.8 * peak) high++;
    const d = D[p] > 0 ? D[p] : 0, x = p % w, dx = x - mx, dy = (p - x) / w - my;
    xx += d * dx * dx; yy += d * dy * dy; xy += d * dx * dy;
  }
  xx = xx / flux + 0.12; yy = yy / flux + 0.12; xy /= flux;
  const t = (xx + yy) / 2, q = Math.hypot((xx - yy) / 2, xy);
  const px = at % w;
  return {
    x: mx, y: my, px, py: (at - px) / w, flux, peak, sPeak, area: pix.length, half, high, saturated: sat, diam: 2 * Math.sqrt(pix.length / Math.PI),
    fwhm: sat > 2 ? 2 * Math.sqrt(pix.length / Math.PI) : Math.sqrt(flux / (1.133 * peak)),
    elong: Math.sqrt((t + q) / Math.max(1e-3, t - q)), angle: 0.5 * Math.atan2(2 * xy, xx - yy) / DEG, snr: sPeak * k / thr[at], thr: thr[at]
  };
}

/* A star stands on flat sky. The edge of a roof or a leaf has a long bright or dark arc beside it.
 * Neighbouring stars in a crowded field only make short arcs, and those are fine. */
function isolated(s, S, w, h) {
  const r = Math.max(4, 0.75 * s.diam * Math.min(2.2, Math.sqrt(s.elong)) + 2.5), lim = 0.4 * s.sPeak, N = 24, ring = [];
  for (let i = 0; i < N; i++) {
    const x = Math.round(s.x + r * Math.cos(i * 2 * Math.PI / N)), y = Math.round(s.y + r * Math.sin(i * 2 * Math.PI / N));
    const v = x < 0 || y < 0 || x >= w || y >= h ? 0 : S[y * w + x];
    ring.push(v > lim ? 1 : v < -lim ? -1 : 0);
  }
  for (const sign of [1, -1]) {
    let run = 0, longest = 0, total = 0;
    for (let i = 0; i < 2 * N; i++) {
      run = ring[i % N] === sign ? run + 1 : 0;
      if (run > longest) longest = run;
      if (i < N && ring[i] === sign) total++;
    }
    if (longest >= 6 || total >= 12) return false;
  }
  return true;
}

/* Hot pixel: nearly all the light sits in one pixel of the full size image. Optics never do that. */
function isHot(s, img, bin) {
  const { data, width: W, height: H } = img;
  const lum = (x, y) => { const p = (y * W + x) * 4; return Math.max(data[p], data[p + 1], data[p + 2]); };
  let best = -1, bx = 0, by = 0;
  for (let y = (s.py - 1) * bin; y < (s.py + 2) * bin; y++) for (let x = (s.px - 1) * bin; x < (s.px + 2) * bin; x++) {
    if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue;
    const v = lum(x, y);
    if (v > best) { best = v; bx = x; by = y; }
  }
  if (best < 0) return false;
  const outer = [];
  for (let i = -2; i <= 2; i++) outer.push(lum(bx + i, by - 2), lum(bx + i, by + 2));
  for (let i = -1; i <= 1; i++) outer.push(lum(bx - 2, by + i), lum(bx + 2, by + i));
  outer.sort((a, b) => a - b);
  const base = outer[8];
  let ring = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) ring += Math.max(0, lum(bx + i, by + j) - base);
  return ring < 0.3 * (best - base);
}

/* ------------------------------------------------------------------ small linear algebra */

/* Gauss elimination with pivoting. A is N x N row major, destroyed. */
function solveLinear(A, b, N) {
  b = Float64Array.from(b);
  for (let i = 0; i < N; i++) {
    let p = i;
    for (let r = i + 1; r < N; r++) if (Math.abs(A[r * N + i]) > Math.abs(A[p * N + i])) p = r;
    if (Math.abs(A[p * N + i]) < 1e-14) return null;
    if (p !== i) {
      for (let c = 0; c < N; c++) { const t = A[i * N + c]; A[i * N + c] = A[p * N + c]; A[p * N + c] = t; }
      const t = b[i]; b[i] = b[p]; b[p] = t;
    }
    for (let r = i + 1; r < N; r++) {
      const m = A[r * N + i] / A[i * N + i];
      if (!m) continue;
      for (let c = i; c < N; c++) A[r * N + c] -= m * A[i * N + c];
      b[r] -= m * b[i];
    }
  }
  for (let i = N - 1; i >= 0; i--) {
    for (let c = i + 1; c < N; c++) b[i] -= A[i * N + c] * b[c];
    b[i] /= A[i * N + i];
  }
  return b;
}

/* Kabsch problem solved in Horn's quaternion form (always a proper rotation, so mirror images cannot enter here).
 * H = sum of cam * sky^T, row major. */
function rotationFromCovariance(H) {
  const [xx, yx, zx, xy, yy, zy, xz, yz, zz] = [H[0], H[1], H[2], H[3], H[4], H[5], H[6], H[7], H[8]];
  // Sab here: a = sky component, b = camera component.
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy]
  ];
  const V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) off += N[p][q] * N[p][q];
    if (off < 1e-24) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) {
      if (Math.abs(N[p][q]) < 1e-300) continue;
      const th = (N[q][q] - N[p][p]) / (2 * N[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let i = 0; i < 4; i++) { const a = N[i][p], b = N[i][q]; N[i][p] = c * a - s * b; N[i][q] = s * a + c * b; }
      for (let i = 0; i < 4; i++) { const a = N[p][i], b = N[q][i]; N[p][i] = c * a - s * b; N[q][i] = s * a + c * b; }
      for (let i = 0; i < 4; i++) { const a = V[i][p], b = V[i][q]; V[i][p] = c * a - s * b; V[i][q] = s * a + c * b; }
    }
  }
  let m = 0;
  for (let i = 1; i < 4; i++) if (N[i][i] > N[m][m]) m = i;
  const w = V[0][m], x = V[1][m], y = V[2][m], z = V[3][m];
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)
  ];
}

const flat = R => (R.length === 9 ? R : [R[0][0], R[0][1], R[0][2], R[1][0], R[1][1], R[1][2], R[2][0], R[2][1], R[2][2]]);

/* Sky vector to pixel, or null when it is behind the camera or outside the valid range of the lens model. */
function project(pose, v) {
  const R = flat(pose.R);
  const z = R[6] * v[0] + R[7] * v[1] + R[8] * v[2];
  if (z <= 0.02) return null;
  const u = (R[0] * v[0] + R[1] * v[1] + R[2] * v[2]) / z, t = (R[3] * v[0] + R[4] * v[1] + R[5] * v[2]) / z;
  const r2 = u * u + t * t, k = pose.k1 || 0;
  if (1 + 3 * k * r2 <= 0) return null;
  const s = pose.f * (1 + k * r2);
  return [pose.cx + u * s, pose.cy + t * s];
}

/* Undistorted normalised radius from the distorted one. */
function undistort(rd, k) {
  if (!k) return rd;
  let r = rd;
  for (let i = 0; i < 12; i++) {
    const e = r * (1 + k * r * r) - rd, d = 1 + 3 * k * r * r;
    if (d < 0.05) return rd;
    r -= e / d;
    if (Math.abs(e) < 1e-12) break;
  }
  return r;
}

/* Pixel to a unit vector in the sky. */
function unproject(pose, x, y) {
  const R = flat(pose.R);
  let u = (x - pose.cx) / pose.f, t = (y - pose.cy) / pose.f;
  const rd = Math.hypot(u, t);
  if (rd > 0) { const s = undistort(rd, pose.k1 || 0) / rd; u *= s; t *= s; }
  const n = 1 / Math.sqrt(u * u + t * t + 1);
  u *= n; t *= n;
  return [R[0] * u + R[3] * t + R[6] * n, R[1] * u + R[4] * t + R[7] * n, R[2] * u + R[5] * t + R[8] * n];
}

/* ------------------------------------------------------------------ probability */

const lgTable = [0, 0];
function lgFactorial(n) {
  for (let i = lgTable.length; i <= n; i++) lgTable[i] = lgTable[i - 1] + Math.log(i);
  return lgTable[n];
}
/* log10 of P(at least k successes in n trials). */
function logTail(n, k, p) {
  if (k <= 0) return 0;
  if (k > n) return -Infinity;
  p = clamp(p, 1e-12, 0.999999);
  const lp = Math.log(p), lq = Math.log1p(-p);
  let max = -Infinity;
  const t = [];
  for (let i = k; i <= n; i++) {
    const v = lgFactorial(n) - lgFactorial(i) - lgFactorial(n - i) + i * lp + (n - i) * lq;
    t.push(v);
    if (v > max) max = v;
    if (v < max - 40) break;
  }
  let s = 0;
  for (const v of t) s += Math.exp(v - max);
  return Math.min(0, (max + Math.log(s)) / LOG10);
}

/* ------------------------------------------------------------------ solver */

/* Search bands by field of view along the long side. `m` = catalogue stars per field used to form pairs.
 * In each band only the brightest stars of every neighbourhood are used, so that the Milky Way does not swamp the rest. */
const BANDS = [
  { lo: 66, hi: 100, m: 30 }, { lo: 44, hi: 66, m: 26 }, { lo: 28, hi: 44, m: 22 }, { lo: 18, hi: 28, m: 18 },
  { lo: 12, hi: 18, m: 15 }, { lo: 8, hi: 12, m: 13 }, { lo: 4.7, hi: 8, m: 11 }
];
const TOLERANCE = 0.0065;      // first match radius, as a fraction of the field of view
const ACCEPT = -5;             // log10 of the corrected false alarm probability

/* One bit per cell on the six faces of a cube: "is there a catalogue star near this direction?" */
class SkyBits {
  constructor(radius) {
    this.n = Math.min(4096, Math.ceil(2 / radius));
    this.radius = radius;
    this.bits = new Uint32Array(Math.ceil(6 * this.n * this.n / 32));
  }
  static face(x, y, z) {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    if (ax >= ay && ax >= az) return x > 0 ? 0 : 1;
    if (ay >= az) return y > 0 ? 2 : 3;
    return z > 0 ? 4 : 5;
  }
  add(x, y, z) {
    const n = this.n, r = this.radius, chord2 = r * r;
    for (let face = 0; face < 6; face++) {
      const axis = face >> 1, d = (axis === 0 ? x : axis === 1 ? y : z) * (face & 1 ? -1 : 1);
      if (d < 0.5) continue;                       // the cube corner is at 1/sqrt(3) = 0.577
      const u = (axis === 0 ? y : x) / d, v = (axis === 2 ? y : z) / d, reach = 3.2 * r + 2 / n;
      const i0 = Math.max(0, Math.floor((u - reach + 1) * n / 2)), i1 = Math.min(n - 1, Math.floor((u + reach + 1) * n / 2));
      const j0 = Math.max(0, Math.floor((v - reach + 1) * n / 2)), j1 = Math.min(n - 1, Math.floor((v + reach + 1) * n / 2));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const a = (i + 0.5) * 2 / n - 1, b = (j + 0.5) * 2 / n - 1, s = 1 / Math.sqrt(1 + a * a + b * b);
        if (2 - 2 * s * d * (1 + a * u + b * v) > chord2 * 1.1) continue;
        const c = (face * n + j) * n + i;
        this.bits[c >>> 5] |= 1 << (c & 31);
      }
    }
  }
  has(x, y, z) {
    const n = this.n, ax = x < 0 ? -x : x, ay = y < 0 ? -y : y, az = z < 0 ? -z : z;
    let f, u, v;
    if (ax >= ay && ax >= az) { f = x > 0 ? 0 : 1; u = y / ax; v = z / ax; }
    else if (ay >= az) { f = y > 0 ? 2 : 3; u = x / ay; v = z / ay; }
    else { f = z > 0 ? 4 : 5; u = x / az; v = y / az; }
    let i = ((u + 1) * n * 0.5) | 0, j = ((v + 1) * n * 0.5) | 0;
    if (i >= n) i = n - 1; if (j >= n) j = n - 1;
    const c = (f * n + j) * n + i;
    return (this.bits[c >>> 5] >>> (c & 31)) & 1;
  }
}

class Solver {
  /* cat: Float32Array [x,y,z,mag, x,y,z,mag, ...] sorted from bright to faint. Vision.catalog builds it. */
  constructor(cat) {
    if (!cat || cat.length < 400) throw new Error("Solver: catalogue expected");
    this.cat = cat;
    this.n = cat.length >> 2;
    this.tables = new Array(BANDS.length).fill(null);
    this.buildMs = 0;
  }

  /* Tables are made on first use. This makes all of them now (or those that overlap [lo,hi]). */
  build(lo, hi, progress) {
    BANDS.forEach((b, i) => {
      if ((lo === undefined || b.hi > lo) && (hi === undefined || b.lo < hi)) this.table(i);
      if (progress) progress((i + 1) / BANDS.length);
    });
    return { ms: this.buildMs, bytes: this.bytes() };
  }
  bytes() {
    let s = this.cat.byteLength;
    for (const t of this.tables) if (t) s += t.pi.byteLength + t.pj.byteLength + t.start.byteLength + t.sky.bits.byteLength;
    return s;
  }

  /* The brightest stars of every neighbourhood of the given angular radius: a star is kept while fewer than m
   * brighter ones were kept around it. Returns a rank count for every star. */
  uniform(radius, m, limit) {
    const cat = this.cat, cell = radius / 2.5, rows = Math.ceil(Math.PI / cell), start = [0], cols = [];
    for (let r = 0; r < rows; r++) {
      const c = Math.max(1, Math.ceil(2 * Math.PI * Math.cos(Math.min(Math.abs((r + 0.5) * cell - Math.PI / 2), Math.PI / 2)) / cell));
      cols.push(c); start.push(start[r] + c);
    }
    const count = new Uint16Array(start[rows]), out = [], cosR = Math.cos(radius);
    const centre = new Float32Array(start[rows] * 3);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols[r]; c++) {
      const d = (r + 0.5) * cell - Math.PI / 2, a = (c + 0.5) * 2 * Math.PI / cols[r], i = 3 * (start[r] + c);
      centre[i] = Math.cos(d) * Math.cos(a); centre[i + 1] = Math.cos(d) * Math.sin(a); centre[i + 2] = Math.sin(d);
    }
    for (let i = 0; i < this.n && out.length < limit; i++) {
      const x = cat[4 * i], y = cat[4 * i + 1], z = cat[4 * i + 2];
      const dec = Math.asin(clamp(z, -1, 1)), row = clamp(Math.floor((dec + Math.PI / 2) / cell), 0, rows - 1);
      let ra = Math.atan2(y, x); if (ra < 0) ra += 2 * Math.PI;
      if (count[start[row] + Math.min(cols[row] - 1, Math.floor(ra / (2 * Math.PI) * cols[row]))] >= m) continue;
      out.push(i);
      for (let r = Math.max(0, row - 3); r <= Math.min(rows - 1, row + 3); r++) {
        const cn = cols[r], cd = Math.cos((r + 0.5) * cell - Math.PI / 2);
        const span = Math.min(cn >> 1, Math.ceil(3.2 * cell / Math.max(cd, 0.02) / (2 * Math.PI) * cn) + 1), c0 = Math.floor(ra / (2 * Math.PI) * cn);
        for (let c = c0 - span; c <= c0 + (2 * span + 1 > cn ? cn - span - 1 : span); c++) {
          const q = start[r] + ((c % cn) + cn) % cn;
          if (centre[3 * q] * x + centre[3 * q + 1] * y + centre[3 * q + 2] * z > cosR) count[q]++;
        }
      }
    }
    return out;
  }

  table(b) {
    if (this.tables[b]) return this.tables[b];
    const t0 = now(), { lo, hi, m } = BANDS[b], cat = this.cat;
    const mid = Math.sqrt(lo * hi), t = Math.tan(mid * DEG / 2);
    const area = 4 * Math.asin(t * 0.75 * t / Math.sqrt((1 + t * t) * (1 + 0.5625 * t * t)));   // solid angle of a 4:3 field
    const radius = Math.acos(1 - area / (2 * Math.PI));
    const pairStars = this.uniform(radius, m, 40000), checkStars = this.uniform(radius, Math.round(m * 2.2), 75000);

    const tol = TOLERANCE * mid * DEG, sky = new SkyBits(tol);
    for (const i of checkStars) sky.add(cat[4 * i], cat[4 * i + 1], cat[4 * i + 2]);

    // Pairs of stars, ordered by separation. A coarse 3-D grid finds the neighbours.
    const maxC = 2 * Math.sin(Math.min(0.72 * hi, 65) * DEG / 2), minC = 2 * Math.sin(0.15 * lo * DEG / 2);
    const g = clamp(Math.floor(2 / maxC), 1, 40), head = new Int32Array(g * g * g).fill(-1), next = new Int32Array(pairStars.length);
    const cellOf = v => Math.min(g - 1, Math.floor((v + 1) * g / 2));
    let cap = 1 << 16, a = new Int32Array(cap), c = new Int32Array(cap), s = new Float32Array(cap), n = 0;
    for (let k = 0; k < pairStars.length; k++) {
      const i = pairStars[k], x = cat[4 * i], y = cat[4 * i + 1], z = cat[4 * i + 2], X = cellOf(x), Y = cellOf(y), Z = cellOf(z);
      for (let u = Math.max(0, X - 1); u <= Math.min(g - 1, X + 1); u++)
        for (let v = Math.max(0, Y - 1); v <= Math.min(g - 1, Y + 1); v++)
          for (let w = Math.max(0, Z - 1); w <= Math.min(g - 1, Z + 1); w++)
            for (let q = head[(u * g + v) * g + w]; q >= 0; q = next[q]) {
              const j = pairStars[q], dx = x - cat[4 * j], dy = y - cat[4 * j + 1], dz = z - cat[4 * j + 2], d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > maxC * maxC || d2 < minC * minC) continue;
              if (n === cap) {
                cap *= 2;
                const grow = (T, o) => { const r = new T(cap); r.set(o); return r; };
                a = grow(Int32Array, a); c = grow(Int32Array, c); s = grow(Float32Array, s);
              }
              a[n] = i; c[n] = j; s[n++] = Math.sqrt(d2);
            }
      const h = (X * g + Y) * g + Z; next[k] = head[h]; head[h] = k;
    }
    const B = 4096, start = new Int32Array(B + 1), bucket = v => Math.min(B - 1, Math.floor((v - minC) / (maxC - minC) * B));
    for (let i = 0; i < n; i++) start[bucket(s[i]) + 1]++;
    for (let i = 0; i < B; i++) start[i + 1] += start[i];
    const pi = new Int32Array(n), pj = new Int32Array(n), fill = start.slice();
    for (let i = 0; i < n; i++) { const k = fill[bucket(s[i])]++; pi[k] = a[i]; pj[k] = c[i]; }
    const table = {
      sky, start, pi, pj, minC, maxC, B, bucket, pairStars: pairStars.length, checkStars: checkStars.length,
      hitRate: checkStars.length * Math.PI * tol * tol * 1.3 / (4 * Math.PI), ms: now() - t0
    };
    this.buildMs += table.ms;
    return (this.tables[b] = table);
  }

  /* stars: output of detect (x,y,flux). opts:
   *   fov, fovErr (relative, 0.12)   expected field along the long side, degrees
   *   fovRange [lo,hi]               hard limits, default [5,95]
   *   dir [x,y,z], dirErr            expected centre in the sky and its error in degrees (25)
   *   hintOnly                       do not fall back to a blind search when the hints fail
   *   extra [{id,v:[x,y,z],mag}]     planets, matched and returned with cat -1 and id
   *   diag                           detect().diag, used to explain a failure
   *   maxMs (9000), progress(fraction) */
  solve(stars, w, h, opts) {
    opts = opts || {};
    const t0 = now(), range = opts.fovRange || [5, 95], long = Math.max(w, h);
    const run = {
      w, h, long, cx: (w - 1) / 2, cy: (h - 1) / 2, t0, end: t0 + (opts.maxMs || 9000), tested: 0, checked: 0, bestLog: 0,
      extra: opts.extra || [], progress: opts.progress
    };
    const list = (stars || []).map((s, index) => ({ x: s.x, y: s.y, flux: s.flux * (s.weight === undefined ? 1 : s.weight), index })).filter(s => isFinite(s.x) && isFinite(s.y) && s.x >= 0 && s.y >= 0 && s.x <= w && s.y <= h)
      .sort((a, b) => b.flux - a.flux).slice(0, 300);
    run.stars = list;
    let hit = null;
    if (list.length >= 6 && w > 0 && h > 0) {
      run.order = spreadOrder(list, w, h);
      const phases = [];
      const err = opts.fovErr || 0.12;
      const near = opts.fov ? [Math.max(range[0], opts.fov * (1 - err)), Math.min(range[1], opts.fov * (1 + err))] : null;
      const cone = opts.dir ? { v: unit(opts.dir), err: opts.dirErr === undefined ? 25 : opts.dirErr } : null;
      if (cone) phases.push({ fov: near || range, cone });
      if (!opts.hintOnly) {
        if (near) phases.push({ fov: near });
        phases.push({ fov: range });
      } else if (!cone) phases.push({ fov: near || range });
      for (let i = 0; i < phases.length && !hit; i++) hit = this.search(run, phases[i], i, phases.length);
    }
    const detail = {
      stars: list.length, ms: Math.round(now() - t0), hypotheses: run.tested, bestFalseProb: Math.pow(10, run.bestLog),
      timeout: !hit && now() > run.end
    };
    if (!hit) {
      return {
        ok: false, pose: null, fov: null, ra: null, dec: null, roll: null, matches: [], matchCount: 0, rms: null, confidence: null,
        falseProb: null, reason: explain(list.length, opts.diag, detail)
      };
    }
    return this.result(run, hit, opts, detail);
  }

  result(run, hit, opts, detail) {
    const { pose, matches, rms, log } = hit, R = pose.R;
    const c = unproject(pose, run.cx, run.cy), up = unproject(pose, run.cx, run.cy - pose.f * 0.01);
    const ra = Math.atan2(c[1], c[0]), dec = Math.asin(clamp(c[2], -1, 1));
    const east = [-Math.sin(ra), Math.cos(ra), 0], north = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
    const roll = Math.atan2(dot(up, east), dot(up, north)) / DEG;
    const span = px => {
      const a = undistort(px / 2 / pose.f, pose.k1);
      return 2 * Math.atan(a) / DEG;
    };
    const falseProb = Math.pow(10, Math.max(log, -300));
    Object.assign(detail, { matches: matches.length, rmsPx: +rms.toFixed(2), rmsArcmin: +(rms / pose.f / DEG * 60).toFixed(2), falseProb });
    const out = {
      ok: true, pose: { R: [R.slice(0, 3), R.slice(3, 6), R.slice(6, 9)], f: pose.f, cx: pose.cx, cy: pose.cy, k1: pose.k1 },
      fov: span(run.long), hfov: span(run.w), vfov: span(run.h), ra: (ra / DEG + 360) % 360, dec: dec / DEG, roll: (roll + 360) % 360,
      matches, matchCount: matches.length, rms, confidence: "verified", falseProb, reason: reason("ok", detail)
    };
    if (opts.dir) out.hintError = Math.acos(clamp(dot(unit(opts.dir), c), -1, 1)) / DEG;
    return out;
  }

  /* One phase: every band that overlaps the allowed fields, pairs of image stars in growing depth. */
  search(run, phase, phaseIndex, phaseCount) {
    const { long, order } = run, fMax = f => long / 2 / Math.tan(f * DEG / 2);
    const jobs = [];
    BANDS.forEach((b, i) => {
      const lo = Math.max(b.lo, phase.fov[0]), hi = Math.min(b.hi, phase.fov[1]);
      if (hi > lo || (phase.fov[0] === phase.fov[1] && hi === lo)) jobs.push({ band: i, fLo: fMax(hi * 1.001), fHi: fMax(lo * 0.999), lo, hi });
    });
    const pairs = imagePairs(order, long);
    // A wide lens may bend the field: later rounds also assume barrel or pincushion distortion.
    const rounds = [
      { from: 0, to: 14, k: 0, look: 13 }, { from: 14, to: 45, k: 0, look: 18 }, { from: 0, to: 20, k: -0.07, look: 13 },
      { from: 0, to: 20, k: 0.07, look: 13 }, { from: 45, to: 120, k: 0, look: 24 }
    ];
    for (let r = 0; r < rounds.length; r++) for (let j = 0; j < jobs.length; j++) {
      const round = rounds[r], job = jobs[j];
      if (round.k && job.hi < 40) continue;
      const hit = this.scan(run, job, pairs, round, phase.cone);
      if (run.progress) run.progress((phaseIndex + (r + (j + 1) / jobs.length) / rounds.length) / phaseCount);
      if (hit) return hit;
      if (now() > run.end) return null;
    }
    return null;
  }

  /* Every catalogue pair with a possible separation is laid on the image pair. The separation gives the focal length,
   * the pair gives the rotation, and the other bright stars say at once whether the guess is any good. */
  scan(run, job, pairs, round, cone) {
    const cat = this.cat, tab = this.table(job.band), { sky, start, pi, pj } = tab, fMid = Math.sqrt(job.fLo * job.fHi);
    const order = run.order, K = Math.min(order.length, round.look), patience = round.look > 13 ? 5 : 3, X = new Float64Array(K), Y = new Float64Array(K), Q = new Float64Array(K);
    const U = new Float64Array(K), V = new Float64Array(K), T = new Float64Array(K);
    const n = order.length, need = Math.min(3, n - 2);
    const place = s => {
      let x = s.x - run.cx, y = s.y - run.cy;
      if (round.k) { const r = Math.hypot(x, y) / fMid, q = r > 0 ? undistort(r, round.k) / r : 1; x *= q; y *= q; }
      return [x, y];
    };
    const P = order.slice(0, Math.max(K, 40)).map(place);
    let coneCos = -2, near = null;
    if (cone) {
      coneCos = cone.err >= 180 ? -2 : Math.cos(cone.err * DEG);
      near = cone.err + 0.72 * job.hi >= 180 ? -2 : Math.cos((cone.err + 0.72 * job.hi) * DEG);
    }
    const cxv = cone ? cone.v : [0, 0, 0];

    for (let p = round.from; p < Math.min(round.to, pairs.length); p++) {
      if (now() > run.end) return null;
      const [ia, ib] = pairs[p], [x1, y1] = P[ia], [x2, y2] = P[ib];
      const s1 = x1 * x1 + y1 * y1, s2 = x2 * x2 + y2 * y2, d = x1 * x2 + y1 * y2;
      let k = 0;
      for (let i = 0; i < Math.min(n, K) && k < K; i++) if (i !== ia && i !== ib) { X[k] = P[i][0]; Y[k] = P[i][1]; Q[k] = X[k] * X[k] + Y[k] * Y[k]; k++; }
      // Range of chords for the allowed focal lengths.
      let cMin = Infinity, cMax = 0;
      for (let i = 0; i <= 6; i++) {
        const g = Math.pow(job.fLo * Math.pow(job.fHi / job.fLo, i / 6), 2), ch = Math.sqrt(Math.max(0, 2 - 2 * (d + g) / Math.sqrt((s1 + g) * (s2 + g))));
        cMin = Math.min(cMin, ch); cMax = Math.max(cMax, ch);
      }
      if (cMax < tab.minC || cMin > tab.maxC) continue;
      const from = start[tab.bucket(Math.max(cMin, tab.minC))], to = start[tab.bucket(Math.min(cMax, tab.maxC)) + 1];
      for (let e = from; e < to; e++) {
        const A = 4 * pi[e], B = 4 * pj[e], ax = cat[A], ay = cat[A + 1], az = cat[A + 2], bx = cat[B], by = cat[B + 1], bz = cat[B + 2];
        if (cone && (ax * cxv[0] + ay * cxv[1] + az * cxv[2] < near || bx * cxv[0] + by * cxv[1] + bz * cxv[2] < near)) continue;
        const dx = ax - bx, dy = ay - by, dz = az - bz, ch2 = dx * dx + dy * dy + dz * dz, c = 1 - ch2 / 2, sin2 = ch2 * (1 - ch2 / 4), c2 = c * c;
        const q1 = 2 * d - c2 * (s1 + s2), q0 = d * d - c2 * s1 * s2, disc = q1 * q1 - 4 * sin2 * q0;
        if (disc < 0) continue;
        const g = (-q1 + Math.sqrt(disc)) / (2 * sin2);
        if (!(g > 0)) continue;
        const f = Math.sqrt(g);
        if (f < job.fLo || f > job.fHi) continue;
        const sin = Math.sqrt(sin2), n1 = 1 / Math.sqrt(s1 + g), n2 = 1 / Math.sqrt(s2 + g);
        // Orthonormal frame on the image pair ...
        const e1x = x1 * n1, e1y = y1 * n1, e1z = f * n1;
        const e2x = (x2 * n2 - c * e1x) / sin, e2y = (y2 * n2 - c * e1y) / sin, e2z = (f * n2 - c * e1z) / sin;
        const e3x = e1y * e2z - e1z * e2y, e3y = e1z * e2x - e1x * e2z, e3z = e1x * e2y - e1y * e2x;
        let ready = 0;
        // ... and on the catalogue pair, both ways round.
        for (let flip = 0; flip < 2; flip++) {
          const E1x = flip ? bx : ax, E1y = flip ? by : ay, E1z = flip ? bz : az, Tx = flip ? ax : bx, Ty = flip ? ay : by, Tz = flip ? az : bz;
          const E2x = (Tx - c * E1x) / sin, E2y = (Ty - c * E1y) / sin, E2z = (Tz - c * E1z) / sin;
          const E3x = E1y * E2z - E1z * E2y, E3y = E1z * E2x - E1x * E2z, E3z = E1x * E2y - E1y * E2x;
          if (cone && (e1z * E1x + e2z * E2x + e3z * E3x) * cxv[0] + (e1z * E1y + e2z * E2y + e3z * E3y) * cxv[1] + (e1z * E1z + e2z * E2z + e3z * E3z) * cxv[2] < coneCos) continue;
          run.tested++;
          let hits = 0;
          for (let i = 0; i < k && hits + k - i >= need; i++) {
            if (i === ready) {                              // star i in the frame of the pair, shared by both orientations
              const qn = 1 / Math.sqrt(Q[i] + g), qx = X[i] * qn, qy = Y[i] * qn, qz = f * qn;
              U[i] = qx * e1x + qy * e1y + qz * e1z; V[i] = qx * e2x + qy * e2y + qz * e2z; T[i] = qx * e3x + qy * e3y + qz * e3z;
              ready++;
            }
            const u = U[i], v = V[i], t = T[i];
            if (sky.has(u * E1x + v * E2x + t * E3x, u * E1y + v * E2y + t * E3y, u * E1z + v * E2z + t * E3z)) { if (++hits >= need) break; }
            else if (hits === 0 && i >= patience) break;    // several bright stars in a row without a counterpart
          }
          if (hits < need) continue;
          const R = [
            e1x * E1x + e2x * E2x + e3x * E3x, e1x * E1y + e2x * E2y + e3x * E3y, e1x * E1z + e2x * E2z + e3x * E3z,
            e1y * E1x + e2y * E2x + e3y * E3x, e1y * E1y + e2y * E2y + e3y * E3y, e1y * E1z + e2y * E2z + e3y * E3z,
            e1z * E1x + e2z * E2x + e3z * E3x, e1z * E1y + e2z * E2y + e3z * E3y, e1z * E1z + e2z * E2z + e3z * E3z];
          // Second look with more stars before the costly refinement.
          let all = 0;
          for (const [px, py] of P) {
            const s = 1 / Math.sqrt(px * px + py * py + g), x = px * s, y = py * s, z = f * s;
            all += sky.has(R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z);
          }
          if (logTail(P.length - 2, all - 2, tab.hitRate) > (P.length < 12 ? -2.5 : -4)) continue;
          run.checked++;
          const hit = this.verify(run, { R, f, cx: run.cx, cy: run.cy, k1: round.k }, cone, coneCos, job);
          if (hit) return hit;
        }
      }
    }
    return null;
  }

  /* Catalogue stars (and planets) that fall in the picture, bright first. */
  inField(run, pose, max, margin) {
    const cat = this.cat, R = pose.R, half = Math.hypot(run.w, run.h) / 2 / pose.f, rim = undistort(half, pose.k1);
    const lim = Math.cos(Math.min(1.35, Math.atan(rim) + 0.02 + (margin || 0))), out = [];
    const put = (x, y, z, mag, id, extra) => {
      const p = project(pose, [x, y, z]);
      if (p && p[0] >= 0 && p[1] >= 0 && p[0] < run.w && p[1] < run.h) out.push({ x: p[0], y: p[1], v: [x, y, z], mag, cat: id, extra });
    };
    for (const e of run.extra) put(e.v[0], e.v[1], e.v[2], e.mag, -1, e.id);
    for (let i = 0; i < this.n && out.length < max; i++) {
      const j = 4 * i;
      if (R[6] * cat[j] + R[7] * cat[j + 1] + R[8] * cat[j + 2] > lim) put(cat[j], cat[j + 1], cat[j + 2], cat[j + 3], i);
    }
    return out.sort((a, b) => a.mag - b.mag);
  }

  /* Refine a guess, count what matches, and accept it only if chance cannot explain the count. */
  verify(run, pose, cone, coneCos, job) {
    const { stars, long } = run, angle0 = 2 * Math.atan(long / 2 / pose.f) / DEG;
    // Distortion is fitted when there are enough stars to tell it apart from the focal length.
    const bend = n => (angle0 > 25 ? n >= 9 : angle0 > 7 && n >= 20);
    const steps = [[0.011, 35, 60], [0.008, 35, 70], [0.006, 50, 100], [0.0045, 80, 160], [0.0035, 120, 240]];
    let m = null;
    for (let i = 0; i < steps.length; i++) {
      const [r, nd, nc] = steps[i];
      m = matchUp(stars, nd, this.inField(run, pose, nc), r * long);
      if (m.length < 5) return null;
      if (i === 0) pose = this.kabsch(pose, stars, m);
      const next = refine(pose, stars, m, { k1: bend(m.length), long });
      if (!next) return null;
      pose = next;
    }
    const fov = 2 * Math.atan(undistort(long / 2 / pose.f, pose.k1)) / DEG;
    if (!(fov > job.lo * 0.93 && fov < job.hi * 1.07) || Math.abs(pose.k1) * Math.pow(long / 2 / pose.f, 2) > 0.2) return null;
    if (cone && dot(pose.R.slice(6, 9), cone.v) < Math.cos(Math.acos(clamp(coneCos, -1, 1)) + 2 * DEG)) return null;

    // Test several depths and radii. Each is one more chance to be lucky, so each is paid for.
    const best = { log: 0 }, field = this.inField(run, pose, 700), depths = [8, 12, 18, 28, 45, 75, 130, 300].filter((d, i, a) => i === 0 || a[i - 1] < stars.length);
    let tries = 0;
    for (const nd of depths) for (const ratio of [1, 2, 3.5]) {
      const dn = Math.min(nd, stars.length), nc = Math.min(field.length, Math.round(dn * ratio)), list = field.slice(0, nc);
      const wideMatch = matchUp(stars, dn, list, 0.0035 * long);
      if (wideMatch.length < 5) continue;
      const rms = Math.sqrt(wideMatch.reduce((s, q) => s + q.d2, 0) / wideMatch.length);
      for (const r of [0.0035 * long, clamp(2 * rms, 0.0007 * long, 0.0035 * long)]) {
        tries++;
        const k = matchUp(stars, dn, list, r).length;
        // Chance that a random point has a catalogue star in reach: mean density, and what is really found just beside each star.
        const p = Math.max(nc * Math.PI * r * r / (run.w * run.h), besides(stars, dn, list, r));
        const log = logTail(dn - 3, k - 3, p);         // the fit itself uses up about three stars
        if (log < best.log) Object.assign(best, { log, r, nc, dn });
      }
    }
    if (!best.dn) return null;
    const log = Math.min(0, best.log + Math.log10(Math.max(1, run.tested) * Math.max(1, tries)));
    if (log < run.bestLog) run.bestLog = log;
    if (log > ACCEPT) return null;

    // Accepted. Final fit with everything that belongs.
    for (let i = 0; i < 4; i++) {
      const list = this.inField(run, pose, Math.min(900, Math.max(60, stars.length * 3)));
      m = matchUp(stars, stars.length, list, best.r);
      const next = m.length >= 6 && refine(pose, stars, m, { k1: bend(m.length), long });
      if (!next) break;
      pose = next;
    }
    const rms = Math.sqrt(m.reduce((s, q) => s + q.d2, 0) / m.length);
    const matches = m.map(q => {
      const o = { star: stars[q.star].index, cat: q.c.cat, dx: q.dx, dy: q.dy };
      if (q.c.extra !== undefined) o.id = q.c.extra;
      return o;
    }).sort((a, b) => a.star - b.star);
    return { pose, matches: matches, rms, log };
  }

  kabsch(pose, stars, m) {
    const H = new Float64Array(9);
    for (const q of m) {
      const s = stars[q.star], v = q.c.v;
      let x = (s.x - pose.cx) / pose.f, y = (s.y - pose.cy) / pose.f;
      const rd = Math.hypot(x, y), k = rd > 0 ? undistort(rd, pose.k1) / rd : 1;
      x *= k; y *= k;
      const n = 1 / Math.sqrt(x * x + y * y + 1), c = [x * n, y * n, n];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) H[a * 3 + b] += c[a] * v[b];
    }
    return Object.assign({}, pose, { R: rotationFromCovariance(H) });
  }
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function unit(v) { const n = 1 / Math.hypot(v[0], v[1], v[2]); return [v[0] * n, v[1] * n, v[2] * n]; }

/* Two orders zipped together: plain brightness, and "the brightest of every corner first". Street lights, windows and trees
 * come in bunches and are often brighter than any star, so brightness alone would fill the list with them. */
function spreadOrder(list, w, h) {
  const G = 4, count = new Int32Array(G * G);
  const ranked = list.map((s, i) => {
    const c = Math.min(G - 1, Math.floor(s.x / w * G)) + G * Math.min(G - 1, Math.floor(s.y / h * G));
    return { s, i, rank: count[c]++ };
  });
  const byCorner = ranked.slice().sort((a, b) => a.rank - b.rank || a.i - b.i), out = [], used = new Set();
  const take = r => { if (!used.has(r.i)) { used.add(r.i); out.push(r.s); } };
  for (let k = 0; k < ranked.length; k++) { take(ranked[k]); take(byCorner[k]); }
  return out;
}

/* Pairs of bright stars, neither too close (no leverage) nor too far apart (lens errors). */
function imagePairs(order, long) {
  const n = Math.min(order.length, 22), out = [];
  for (let j = 1; j < n; j++) for (let i = 0; i < j; i++) {
    const d = Math.hypot(order[i].x - order[j].x, order[i].y - order[j].y) / long;
    if (d > 0.17 && d < 0.68) out.push([i, j, i + j]);
  }
  return out.sort((a, b) => a[2] - b[2]);
}

/* Mutual nearest neighbours within r pixels. */
function matchUp(stars, nd, field, r) {
  nd = Math.min(nd, stars.length);
  const cs = Math.max(r, 1), grid = new Map(), key = (i, j) => i * 65536 + j;
  for (let i = 0; i < nd; i++) {
    const k = key(Math.floor(stars[i].x / cs) + 1, Math.floor(stars[i].y / cs) + 1), g = grid.get(k);
    if (g) g.push(i); else grid.set(k, [i]);
  }
  const bestOfStar = new Array(nd).fill(null), r2 = r * r;
  for (const c of field) {
    const X = Math.floor(c.x / cs) + 1, Y = Math.floor(c.y / cs) + 1;
    let b = -1, bd = r2;
    for (let i = X - 1; i <= X + 1; i++) for (let j = Y - 1; j <= Y + 1; j++) {
      const g = grid.get(key(i, j));
      if (g) for (const s of g) { const d = (stars[s].x - c.x) ** 2 + (stars[s].y - c.y) ** 2; if (d < bd) { bd = d; b = s; } }
    }
    if (b >= 0 && (!bestOfStar[b] || bd < bestOfStar[b].d2)) bestOfStar[b] = { star: b, c, d2: bd, dx: stars[b].x - c.x, dy: stars[b].y - c.y };
  }
  return bestOfStar.filter(Boolean);
}

/* The match rate for the same picture shifted a little: an honest chance level even where stars or false points bunch up. */
function besides(stars, nd, field, r) {
  let hits = 0, all = 0;
  for (let i = 0; i < 12; i++) {
    const a = i * 2.399963, d = r * (4 + 1.7 * i), dx = d * Math.cos(a), dy = d * Math.sin(a);
    hits += matchUp(stars, nd, field.map(c => ({ x: c.x + dx, y: c.y + dy })), r).length;
    all += nd;
  }
  return hits / all;
}

/* Least squares on pixel residuals: three small rotations, focal length and, if asked, k1. Huber weights. */
function refine(pose, stars, m, o) {
  const N = o.k1 ? 5 : 4;
  let { f, k1 } = pose, R = pose.R.slice();
  if (!o.k1 && m.length < 9) k1 = pose.k1;
  for (let it = 0; it < 5; it++) {
    const A = new Float64Array(N * N), b = new Float64Array(N), Jx = new Float64Array(N), Jy = new Float64Array(N), res = [];
    const pts = [];
    for (const q of m) {
      const v = q.c.v, x = R[0] * v[0] + R[1] * v[1] + R[2] * v[2], y = R[3] * v[0] + R[4] * v[1] + R[5] * v[2], z = R[6] * v[0] + R[7] * v[1] + R[8] * v[2];
      if (z < 0.05) continue;
      const u = x / z, t = y / z, r2 = u * u + t * t, s = 1 + k1 * r2;
      const ex = stars[q.star].x - pose.cx - f * u * s, ey = stars[q.star].y - pose.cy - f * t * s;
      pts.push([u, t, r2, s, ex, ey]); res.push(Math.hypot(ex, ey));
    }
    if (pts.length < 4) return null;
    const sorted = res.slice().sort((a, c) => a - c), scale = Math.max(0.3, 1.5 * sorted[sorted.length >> 1]);
    pts.forEach(([u, t, r2, s, ex, ey], i) => {
      const w = res[i] <= scale ? 1 : scale / res[i];
      // Rotation about x, y, z of the camera: d(u,t).
      const du = [-u * t, 1 + u * u, -t], dt = [-(1 + t * t), u * t, u];
      for (let c = 0; c < 3; c++) {
        const dr = 2 * k1 * (u * du[c] + t * dt[c]);
        Jx[c] = f * (s * du[c] + u * dr); Jy[c] = f * (s * dt[c] + t * dr);
      }
      Jx[3] = u * s * f; Jy[3] = t * s * f;                 // relative change of f
      if (N > 4) { Jx[4] = f * u * r2; Jy[4] = f * t * r2; }
      for (let p = 0; p < N; p++) {
        b[p] += w * (Jx[p] * ex + Jy[p] * ey);
        for (let q = 0; q < N; q++) A[p * N + q] += w * (Jx[p] * Jx[q] + Jy[p] * Jy[q]);
      }
    });
    if (N > 4) {                                           // weak prior: about 5 % distortion at the edge
      const sigma = Math.min(0.12 * Math.max(1, 0.35 / Math.pow(o.long / 2 / f, 2)), 5), pr = scale * scale / (sigma * sigma);
      A[4 * N + 4] += pr; b[4] -= pr * k1;
    }
    const d = solveLinear(A, b, N);
    if (!d || !(Math.abs(d[3]) < 0.3)) return null;
    R = rotate(R, d[0], d[1], d[2]);
    f *= 1 + d[3];
    if (N > 4) k1 += d[4];
    if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) + Math.abs(d[3]) < 1e-9) break;
  }
  return Object.assign({}, pose, { R, f, k1 });
}

/* exp([a,b,c]x) * R */
function rotate(R, a, b, c) {
  const th = Math.hypot(a, b, c);
  if (th < 1e-15) return R;
  const x = a / th, y = b / th, z = c / th, s = Math.sin(th), k = 1 - Math.cos(th), q = 1 - k;
  const M = [q + x * x * k, x * y * k - z * s, x * z * k + y * s, x * y * k + z * s, q + y * y * k, y * z * k - x * s, x * z * k - y * s, y * z * k + x * s, q + z * z * k];
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = M[i * 3] * R[j] + M[i * 3 + 1] * R[3 + j] + M[i * 3 + 2] * R[6 + j];
  return o;
}

/* Catalogue from the app's data files. Index i below stars.length is row i of stars.json, the rest follow mid.json. */
function catalog(stars, mid) {
  const nm = mid ? mid.n : 0, out = new Float32Array(4 * (stars.length + nm));
  const put = (i, ra, dec, mag) => {
    const c = Math.cos(dec * DEG);
    out[4 * i] = c * Math.cos(ra * DEG); out[4 * i + 1] = c * Math.sin(ra * DEG); out[4 * i + 2] = Math.sin(dec * DEG); out[4 * i + 3] = mag;
  };
  stars.forEach((s, i) => put(i, s[1], s[2], s[3]));
  if (mid) {
    const raw = typeof atob === "function" ? atob(mid.d) : Buffer.from(mid.d, "base64").toString("latin1"), at = i => raw.charCodeAt(i);
    for (let i = 0; i < nm; i++) {
      const p = 8 * i, u24 = o => at(p + o) | at(p + o + 1) << 8 | at(p + o + 2) << 16;
      put(stars.length + i, (u24(0) + 0.5) / 16777216 * 360, (u24(3) + 0.5) / 16777216 * 180 - 90, at(p + 6) / 16);
    }
  }
  return out;
}

/* Detect and solve in one call. */
function locate(img, solver, opts) {
  opts = opts || {};
  const found = detect(img, opts.detect), out = solver.solve(found.stars, img.width, img.height, Object.assign({ diag: found.diag }, opts));
  out.stars = found.stars; out.diag = found.diag;
  return out;
}

/* ------------------------------------------------------------------ alignment and stacking */

/* 3x3 homography (row major) through matched points by least squares, in scaled coordinates. */
function fitHomography(from, to, w, h) {
  const s = 2 / Math.max(w, h), ox = w / 2, oy = h / 2, N = 8;
  const A = new Float64Array(N * N), b = new Float64Array(N);
  const add = (r, z) => { for (let i = 0; i < N; i++) { b[i] += r[i] * z; for (let j = 0; j < N; j++) A[i * N + j] += r[i] * r[j]; } };
  for (let i = 0; i < from.length; i++) {
    const x = (from[i].x - ox) * s, y = (from[i].y - oy) * s, u = (to[i].x - ox) * s, v = (to[i].y - oy) * s;
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  // Between frames of one tripod the perspective terms are tiny. A whisper of a prior keeps few stars from inventing them.
  A[6 * N + 6] += 1e-4 * from.length; A[7 * N + 7] += 1e-4 * from.length;
  const q = solveLinear(A, b, N);
  if (!q) return null;
  const T = [s, 0, -ox * s, 0, s, -oy * s, 0, 0, 1], I = [1 / s, 0, ox, 0, 1 / s, oy, 0, 0, 1];
  return mul3(I, mul3([q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], 1], T));
}
/* Rotation, shift and scale. */
function fitSimilarity(from, to) {
  const n = from.length;
  let fx = 0, fy = 0, tx = 0, ty = 0, a = 0, b = 0, d = 0;
  for (let i = 0; i < n; i++) { fx += from[i].x / n; fy += from[i].y / n; tx += to[i].x / n; ty += to[i].y / n; }
  for (let i = 0; i < n; i++) {
    const x = from[i].x - fx, y = from[i].y - fy, u = to[i].x - tx, v = to[i].y - ty;
    a += x * u + y * v; b += x * v - y * u; d += x * x + y * y;
  }
  if (!(d > 0)) return null;
  a /= d; b /= d;
  return [a, -b, tx - a * fx + b * fy, b, a, ty - b * fx - a * fy, 0, 0, 1];
}
function mul3(A, B) {
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return o;
}
function apply3(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

/* Transform from the reference picture to another frame of the same sky.
 * Every pair of bright stars of equal length proposes a rotation and shift; the one that explains most stars wins (an
 * exhaustive RANSAC), then all matched stars refine it. Returns {H, inliers, rms} or null. */
function alignStars(ref, stars, w, h) {
  const n = Math.min(24, ref.length), m = Math.min(24, stars.length), long = Math.max(w, h);
  if (n < 5 || m < 5) return null;
  const pairs = [];
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (i !== j) pairs.push([Math.hypot(stars[i].x - stars[j].x, stars[i].y - stars[j].y), i, j]);
  pairs.sort((a, b) => a[0] - b[0]);
  const at = v => { let lo = 0, hi = pairs.length; while (lo < hi) { const c = (lo + hi) >> 1; if (pairs[c][0] < v) lo = c + 1; else hi = c; } return lo; };
  const top = ref.slice(0, 40), topFrame = stars.slice(0, 60), r = Math.max(3, 0.003 * long);
  let best = null, tried = 0;
  for (let s = 1; s < 2 * n - 2 && tried < 60000; s++) for (let i = Math.max(0, s - n + 1); 2 * i < s; i++) {
    const j = s - i, a = ref[i], b = ref[j], d = Math.hypot(a.x - b.x, a.y - b.y), tol = 2 + 0.004 * d;
    if (d < 0.08 * long) continue;
    for (let k = at(d - tol); k < pairs.length && pairs[k][0] < d + tol; k++) {
      tried++;
      const H = fitSimilarity([a, b], [stars[pairs[k][1]], stars[pairs[k][2]]]);
      let quick = 0;                                      // most proposals fail on the first few stars
      for (let q = 0; q < Math.min(8, top.length); q++) {
        const p = apply3(H, top[q].x, top[q].y);
        for (const t of topFrame) if (Math.abs(t.x - p.x) < r && Math.abs(t.y - p.y) < r) { quick++; break; }
      }
      if (quick < 4) continue;
      const got = matchUp(topFrame, topFrame.length, top.map(t => apply3(H, t.x, t.y)), r).length;
      if (!best || got > best.got) best = { H, got };
    }
    if (best && best.got > 0.7 * Math.min(top.length, topFrame.length)) { s = Infinity; break; }
  }
  if (!best || best.got < Math.max(5, 0.3 * Math.min(top.length, topFrame.length))) return null;
  let H = best.H, m2 = null;
  for (const lim of [r, r * 0.7, Math.max(1.5, r * 0.4), Math.max(1.5, r * 0.4)]) {
    m2 = matchUp(stars, stars.length, ref.map((s, i) => Object.assign(apply3(H, s.x, s.y), { i })), lim);
    if (m2.length < 5) return null;
    const from = m2.map(q => ref[q.c.i]), to = m2.map(q => stars[q.star]);
    H = (m2.length >= 12 ? fitHomography(from, to, w, h) : fitSimilarity(from, to)) || H;
  }
  let e = 0;
  for (const q of m2) { const p = apply3(H, ref[q.c.i].x, ref[q.c.i].y); e += (p.x - stars[q.star].x) ** 2 + (p.y - stars[q.star].y) ** 2; }
  return { H, inliers: m2.length, rms: Math.sqrt(e / m2.length) };
}

/* Pixels that shine in a dark frame. */
function hotPixels(dark, limit) {
  const { data, width: w, height: h } = dark, n = w * h, buf = new Float32Array(Math.min(n, 60000)), step = Math.max(1, Math.floor(n / buf.length));
  for (let i = 0; i < buf.length; i++) { const p = 4 * i * step; buf[i] = Math.max(data[p], data[p + 1], data[p + 2]); }
  const [med, sig] = clippedMedian(buf, buf.length), lim = med + Math.max(limit || 12, 8 * sig), out = [];
  for (let i = 0, p = 0; i < n; i++, p += 4) if (Math.max(data[p], data[p + 1], data[p + 2]) > lim) out.push(i);
  return out;
}
/* Copy of the frame where the listed pixels take the median of their neighbours. */
function repair(frame, list) {
  if (!list.length) return frame;
  const { width: w, height: h } = frame, src = frame.data, data = new Uint8ClampedArray(src), bad = new Set(list), v = [];
  for (const i of list) {
    const x = i % w, y = (i - x) / w;
    for (let c = 0; c < 3; c++) {
      v.length = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = x + a, Y = y + b;
        if (X >= 0 && Y >= 0 && X < w && Y < h && !bad.has(Y * w + X)) v.push(src[4 * (Y * w + X) + c]);
      }
      if (v.length) { v.sort((p, q) => p - q); data[4 * i + c] = v[v.length >> 1]; }
    }
  }
  return { data, width: w, height: h };
}

/* Noise of single pixels in luminance, from the differences between neighbours. At least 0.7 of a level. */
function pixelNoise(img) {
  const { data, width: w, height: h } = img, n = Math.min(40000, w * h >> 1), jump = Math.max(2, Math.floor(w * h / n) - 1), buf = new Float32Array(n);
  const lum = p => (data[p] + 2 * data[p + 1] + data[p + 2]) / 4;
  let k = 0;
  for (let i = 0; i + 1 < w * h && k < n; i += jump) buf[k++] = lum(4 * i) - lum(4 * i + 4);
  return Math.max(0.7, clippedMedian(buf, k)[1] / Math.SQRT2);
}

function shrink(img, bin) {
  if (bin <= 1) return img;
  const w = Math.floor(img.width / bin), h = Math.floor(img.height / bin), data = new Uint8ClampedArray(w * h * 4), k = 1 / (bin * bin);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let j = 0; j < bin; j++) for (let i = 0; i < bin; i++) s += img.data[4 * ((y * bin + j) * img.width + x * bin + i) + c];
    data[4 * (y * w + x) + c] = s * k; data[4 * (y * w + x) + 3] = 255;
  }
  return { data, width: w, height: h };
}

/* Stacking one frame at a time. Memory does not grow with the number of frames: 20 bytes per pixel for the running sums, plus
 * `warm` frames (5) that are kept until the first robust estimate is made in "sigma" mode.
 * opts: mode "mean" | "sigma" | "trails", dark, kappa (3), align (true, false for trails), maxSide, warm */
class Stacker {
  constructor(opts) {
    this.o = Object.assign({ mode: "sigma", kappa: 3, warm: 5 }, opts);
    if (!["mean", "sigma", "trails"].includes(this.o.mode)) throw new Error("stack: unknown mode " + this.o.mode);
    if (this.o.align === undefined) this.o.align = this.o.mode !== "trails";
    this.log = []; this.used = 0; this.clipped = 0; this.seen = 0; this.queue = [];
  }
  start(frame) {
    this.bin = this.o.maxSide ? Math.max(1, Math.ceil(Math.max(frame.width, frame.height) / this.o.maxSide)) : 1;
    this.srcW = frame.width; this.srcH = frame.height;
    if (this.o.dark) {
      const d = this.o.dark;
      if (d.width !== frame.width || d.height !== frame.height) throw new Error("stack: the dark frame has another size");
      this.hot = hotPixels(d);
      this.dark = shrink(repair(d, this.hot), this.bin).data;
    } else this.hot = [];
  }
  /* Returns {used, code, inliers, rms, shift, rotation}. The first usable frame is the reference. */
  add(frame) {
    if (!frame || !frame.data || !(frame.width > 0)) return this.note({ used: false, code: "bad_input" });
    if (this.srcW === undefined) this.start(frame);
    if (frame.width !== this.srcW || frame.height !== this.srcH) return this.note({ used: false, code: "size" });
    let H = null, info = {};
    let clean = repair(frame, this.hot);
    if (this.o.align || this.o.mode === "sigma") {
      const found = detect(clean, this.o.detect);
      clean = repair(clean, found.hot.map(p => p.y * frame.width + p.x));
      if (this.o.align) {
        const stars = found.stars.map(s => ({ x: (s.x + 0.5) / this.bin - 0.5, y: (s.y + 0.5) / this.bin - 0.5, flux: s.flux * s.weight })).sort((a, b) => b.flux - a.flux);
        if (found.diag.blur && this.used) return this.note({ used: false, code: "blur" });
        if (stars.length < 6) return this.note({ used: false, code: "few_stars" });
        if (!this.ref) this.ref = stars;
        else {
          const a = alignStars(this.ref, stars, Math.floor(this.srcW / this.bin), Math.floor(this.srcH / this.bin));
          if (!a) return this.note({ used: false, code: "no_match" });
          H = a.H;
          info = { inliers: a.inliers, rms: +a.rms.toFixed(2), rotation: +(Math.atan2(H[3], H[0]) / DEG).toFixed(3) };
        }
      }
    }
    clean = shrink(clean, this.bin);
    if (!this.sigma0) this.sigma0 = pixelNoise(clean);
    const w = this.w = clean.width, h = this.h = clean.height, n = w * h;
    if (H) { const c = apply3(H, w / 2, h / 2); info.shift = [+(c.x - w / 2).toFixed(1), +(c.y - h / 2).toFixed(1)]; }
    if (!this.mean) {
      this.mean = new Float32Array(3 * n);
      if (this.o.mode !== "trails") this.count = new Uint16Array(n);
      if (this.o.mode === "sigma") this.m2 = new Float32Array(n);
    }
    const f = { data: clean.data, H };
    if (this.o.mode === "sigma" && this.queue) {
      this.queue.push(f);
      if (this.queue.length >= this.o.warm) this.flush();
    } else this.accumulate(f);
    this.used++;
    return this.note(Object.assign({ used: true, code: "ok" }, info));
  }
  note(r) { this.log.push(r); return r; }

  /* One row of a frame in the geometry of the reference: r g b per pixel, NaN outside. */
  row(f, y, out) {
    const { w, h, dark } = this, d = f.data, H = f.H;
    const value = p => (dark ? d[p] - dark[p] : d[p]);
    if (!H) { for (let x = 0, p = 4 * y * w; x < w; x++, p += 4) { out[3 * x] = value(p); out[3 * x + 1] = value(p + 1); out[3 * x + 2] = value(p + 2); } return; }
    for (let x = 0; x < w; x++) {
      const z = H[6] * x + H[7] * y + H[8], X = (H[0] * x + H[1] * y + H[2]) / z, Y = (H[3] * x + H[4] * y + H[5]) / z;
      const i = Math.floor(X), j = Math.floor(Y);
      if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) { out[3 * x] = NaN; continue; }
      const a = X - i, b = Y - j, p = 4 * (j * w + i), q = p + 4 * w;
      for (let c = 0; c < 3; c++) out[3 * x + c] = (value(p + c) * (1 - a) + value(p + 4 + c) * a) * (1 - b) + (value(q + c) * (1 - a) + value(q + 4 + c) * a) * b;
    }
  }
  accumulate(f) {
    const { w, h, mean, count, m2, o } = this, r = new Float32Array(3 * w), k2 = o.kappa * o.kappa, floor = this.sigma0 * this.sigma0;
    for (let y = 0; y < h; y++) {
      this.row(f, y, r);
      for (let x = 0, p = y * w; x < w; x++, p++) {
        const a = r[3 * x], b = r[3 * x + 1], c = r[3 * x + 2], q = 3 * p;
        if (a !== a) continue;
        if (o.mode === "trails") {
          if (a > mean[q]) mean[q] = a; if (b > mean[q + 1]) mean[q + 1] = b; if (c > mean[q + 2]) mean[q + 2] = c;
          continue;
        }
        const n = count[p];
        if (m2) {
          const d = (a - mean[q] + 2 * (b - mean[q + 1]) + c - mean[q + 2]) / 4;
          this.seen++;
          if (n > 2 && d * d > k2 * Math.max((m2[p] + 4 * floor) / (n + 3), 0.4 * floor)) { this.clipped++; continue; }
          m2[p] += d * d * n / (n + 1);
        }
        const t = 1 / (n + 1);
        mean[q] += (a - mean[q]) * t; mean[q + 1] += (b - mean[q + 1]) * t; mean[q + 2] += (c - mean[q + 2]) * t;
        count[p] = n + 1;
      }
    }
  }
  /* First frames together: clip around the median, so that a satellite in one of them cannot spoil the start. */
  flush() {
    const list = this.queue, { w, h, mean, count, m2 } = this, F = list.length, rows = list.map(() => new Float32Array(3 * w));
    this.queue = null;
    if (!F) return;
    const lum = new Float64Array(F), v = new Float64Array(F);
    for (let y = 0; y < h; y++) {
      list.forEach((f, i) => this.row(f, y, rows[i]));
      for (let x = 0, p = y * w; x < w; x++, p++) {
        let n = 0;
        for (let i = 0; i < F; i++) { const r = rows[i]; lum[i] = (r[3 * x] + 2 * r[3 * x + 1] + r[3 * x + 2]) / 4; if (lum[i] === lum[i]) v[n++] = lum[i]; }
        if (!n) continue;
        const s = v.subarray(0, n).sort(), med = (s[(n - 1) >> 1] + s[n >> 1]) / 2;
        for (let i = 0; i < n; i++) s[i] = Math.abs(s[i] - med);
        s.sort();
        const lim = this.o.kappa * Math.max(this.sigma0, 1.4826 * s[n >> 1]);
        let a = 0, b = 0, c = 0, l = 0, l2 = 0, k = 0;
        for (let i = 0; i < F; i++) {
          if (lum[i] !== lum[i]) continue;
          this.seen++;
          if (n > 2 && Math.abs(lum[i] - med) > lim) { this.clipped++; continue; }
          const r = rows[i]; a += r[3 * x]; b += r[3 * x + 1]; c += r[3 * x + 2]; l += lum[i]; l2 += lum[i] * lum[i]; k++;
        }
        if (!k) continue;
        mean[3 * p] = a / k; mean[3 * p + 1] = b / k; mean[3 * p + 2] = c / k;
        count[p] = k; m2[p] = Math.max(0, l2 - l * l / k);
      }
    }
  }
  /* {data,width,height, float (linear r g b, 0..255, finer than 8 bits), used, frames, log, clipped (fraction)} */
  finish() {
    if (!this.used) throw new Error("stack: no usable frame (" + (this.log.map(l => l.code).join(",") || "none given") + ")");
    if (this.queue) this.flush();
    const n = this.w * this.h, data = new Uint8ClampedArray(4 * n), m = this.mean;
    for (let i = 0; i < n; i++) { data[4 * i] = m[3 * i]; data[4 * i + 1] = m[3 * i + 1]; data[4 * i + 2] = m[3 * i + 2]; data[4 * i + 3] = 255; }
    return { data, width: this.w, height: this.h, float: m, used: this.used, frames: this.log.length, log: this.log, clipped: this.seen ? this.clipped / this.seen : 0 };
  }
}
function stack(frames, opts, progress) {
  const s = new Stacker(opts);
  frames.forEach((f, i) => { s.add(f); if (progress) progress((i + 1) / frames.length); });
  return s.finish();
}

/* ------------------------------------------------------------------ enhancement */

/* Only subtracts, scales, smooths and remaps what was measured. Nothing is drawn or invented.
 * opts (each step is off when false or 0): hot, gradient, balance, denoise 0..1, stretch 0..1 */
function enhance(img, opts, progress) {
  const o = Object.assign({ hot: true, gradient: true, balance: true, denoise: 0.5, stretch: 0.5 }, opts);
  const { width: w, height: h } = img, n = w * h, P = [0, 1, 2].map(() => new Float32Array(n)), report = {};
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) P[c][i] = img.float ? img.float[3 * i + c] : img.data[4 * i + c];
  const step = v => progress && progress(v);

  if (o.hot) {
    let fixed = 0;
    const v = new Float32Array(8);
    for (const A of P) {
      const src = A.slice();
      for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const c = src[i];
        if (c < 40 || c < 2 * src[i - 1] || c < 2 * src[i + 1] || c < 2 * src[i - w] || c < 2 * src[i + w]) continue;
        v[0] = src[i - w - 1]; v[1] = src[i - w]; v[2] = src[i - w + 1]; v[3] = src[i - 1]; v[4] = src[i + 1]; v[5] = src[i + w - 1]; v[6] = src[i + w]; v[7] = src[i + w + 1];
        v.sort();
        if (c - v[4] > 30 && v[7] - v[4] < 0.25 * (c - v[4])) { A[i] = v[4]; fixed++; }
      }
    }
    report.hot = fixed;
  }
  step(0.15);

  // Background level per channel; with `gradient`, a smooth second degree surface that ignores the ground and bright objects.
  const T = Math.max(16, Math.max(w, h) / 24), back = [], noise = [];
  const pedestal = 8;
  P.forEach((A, c) => {
    const st = tileStats(A, w, h, T), sorted = Float32Array.from(st.med).sort(), noises = Float32Array.from(st.sig).sort();
    back[c] = sorted[sorted.length >> 1]; noise[c] = Math.max(0.15, noises[noises.length >> 1]);
    const fit = o.gradient && fitSurface(st.med, st.gw, st.gh);
    if (!fit) return;
    let lo = Infinity, hi = -Infinity;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const u = 2 * (x + 0.5) / w - 1, v = 2 * (y + 0.5) / h - 1, z = fit[0] + fit[1] * u + fit[2] * v + fit[3] * u * u + fit[4] * u * v + fit[5] * v * v;
      if (z < lo) lo = z; if (z > hi) hi = z;
      A[i] += back[c] - z;
    }
    (report.gradient = report.gradient || [])[c] = +(hi - lo).toFixed(1);
  });
  step(0.35);

  if (o.balance) {
    // Neutral sky by subtraction, then a gentle gain so that the average star is white.
    const ratio = [[], []], lim = back.map((b, c) => b + 12 * noise[c]);
    for (let i = 0; i < n; i += 3) {
      const r = P[0][i], g = P[1][i], b = P[2][i];
      if (g > lim[1] && r > lim[0] && b > lim[2] && Math.max(r, g, b) < 235) { ratio[0].push((g - back[1]) / (r - back[0])); ratio[1].push((g - back[1]) / (b - back[2])); }
    }
    const gain = ratio.map(q => (q.length < 60 ? 1 : clamp(q.sort((x, y) => x - y)[q.length >> 1], 0.75, 1.35)));
    const gains = [gain[0], 1, gain[1]], common = Math.min(...back);
    P.forEach((A, c) => { for (let i = 0; i < n; i++) A[i] = (A[i] - back[c]) * gains[c] + common; back[c] = common; noise[c] *= gains[c]; });
    report.gains = gains.map(g => +g.toFixed(3));
  }
  step(0.45);

  if (o.denoise > 0) {
    // Luminance: undecimated wavelets with soft thresholds, so stars (many sigma) pass. Colour: noisier and less visible, smoothed harder.
    const Y = new Float32Array(n), Cr = new Float32Array(n), Cb = new Float32Array(n);
    for (let i = 0; i < n; i++) { Y[i] = (P[0][i] + 2 * P[1][i] + P[2][i]) / 4; Cr[i] = P[0][i] - Y[i]; Cb[i] = P[2][i] - Y[i]; }
    waveletDenoise(Y, w, h, 3, 2.2 * o.denoise); step(0.6);
    waveletDenoise(Cr, w, h, 4, 4 * o.denoise); step(0.7);
    waveletDenoise(Cb, w, h, 4, 4 * o.denoise);
    for (let i = 0; i < n; i++) { const r = Y[i] + Cr[i], b = Y[i] + Cb[i]; P[0][i] = r; P[2][i] = b; P[1][i] = (4 * Y[i] - r - b) / 2; }
  }
  step(0.85);

  const data = new Uint8ClampedArray(4 * n);
  if (o.stretch > 0) {
    // asinh curve on the luminance, the same factor for all three colours, so hues stay as recorded.
    const L0 = (back[0] + 2 * back[1] + back[2]) / 4, s0 = (noise[0] + 2 * noise[1] + noise[2]) / 4 / 1.6;
    const black = L0 - Math.max(3 * s0, 0.25 * L0 * (1 - o.stretch)), white = 250, sky = (L0 - black) / (white - black), target = 0.05 + 0.1 * o.stretch;
    let lo = 1e-3, hi = 1e4;                               // strength that puts the sky at the target level
    for (let k = 0; k < 60; k++) { const a = Math.sqrt(lo * hi); if (Math.asinh(a * sky) / Math.asinh(a) < target) lo = a; else hi = a; }
    const a = Math.min(Math.sqrt(lo * hi), 3 + 300 * o.stretch), norm = Math.asinh(a);
    for (let i = 0; i < n; i++) {
      const r = P[0][i], g = P[1][i], b = P[2][i], x = ((r + 2 * g + b) / 4 - black) / (white - black);
      if (!(x > 0)) { data[4 * i + 3] = 255; continue; }
      let k = Math.asinh(a * x) / norm / x * 255 / (white - black);
      const top = Math.max(r, g, b) - black;
      if (top * k > 255) k = 255 / top;                    // a bright star keeps its colour instead of burning out
      data[4 * i] = (r - black) * k; data[4 * i + 1] = (g - black) * k; data[4 * i + 2] = (b - black) * k; data[4 * i + 3] = 255;
    }
    report.stretch = { black: +black.toFixed(2), strength: +a.toFixed(2) };
  } else {
    const lift = Math.max(0, pedestal - Math.min(...back));
    for (let i = 0; i < n; i++) { data[4 * i] = P[0][i] + lift; data[4 * i + 1] = P[1][i] + lift; data[4 * i + 2] = P[2][i] + lift; data[4 * i + 3] = 255; }
  }
  step(1);
  return { data, width: w, height: h, report };
}

/* Second degree surface through a tile grid, with outliers (hills, lamps, the Moon) dropped in rounds. */
function fitSurface(g, gw, gh) {
  const N = 6, keep = new Uint8Array(g.length).fill(1);
  let c = null;
  const basis = (i, j) => { const u = 2 * (i + 0.5) / gw - 1, v = 2 * (j + 0.5) / gh - 1; return [1, u, v, u * u, u * v, v * v]; };
  for (let round = 0; round < 6; round++) {
    const A = new Float64Array(N * N), b = new Float64Array(N), res = [];
    let n = 0;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      if (!keep[j * gw + i]) continue;
      const r = basis(i, j); n++;
      for (let p = 0; p < N; p++) { b[p] += r[p] * g[j * gw + i]; for (let q = 0; q < N; q++) A[p * N + q] += r[p] * r[q]; }
    }
    if (n < 0.35 * g.length || n < 12) break;
    const s = solveLinear(A, b, N);
    if (!s) break;
    c = s;
    const all = new Float64Array(g.length);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const r = basis(i, j); let z = g[j * gw + i];
      for (let p = 0; p < N; p++) z -= c[p] * r[p];
      all[j * gw + i] = z; res.push(Math.abs(z));
    }
    res.sort((x, y) => x - y);
    const lim = Math.max(0.5, 3 * 1.4826 * res[res.length >> 1]);
    for (let i = 0; i < g.length; i++) keep[i] = Math.abs(all[i]) < lim ? 1 : 0;
  }
  return c;
}

/* A trous wavelets (B3 spline). Coefficients below k sigma shrink to zero, larger ones lose k sigma at most, strong ones nothing. */
function waveletDenoise(A, w, h, scales, k) {
  const n = w * h, out = new Float32Array(n), buf = new Float32Array(Math.min(20000, n)), jump = Math.max(1, Math.floor(n / buf.length));
  let cur = A.slice();
  for (let s = 0; s < scales; s++) {
    const low = atrous(cur, w, h, 1 << s);
    for (let i = 0; i < buf.length; i++) buf[i] = cur[i * jump] - low[i * jump];
    const t = k * clippedMedian(buf, buf.length)[1];
    for (let i = 0; i < n; i++) {
      const d = cur[i] - low[i], a = Math.abs(d);
      if (a > t) out[i] += a > 3 * t ? d : Math.sign(d) * (a - t) * 1.5;
    }
    cur = low;
  }
  for (let i = 0; i < n; i++) A[i] = out[i] + cur[i];
}
function atrous(src, w, h, d) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h), mir = (i, n) => (i < 0 ? Math.min(-i, n - 1) : i >= n ? Math.max(0, 2 * n - 2 - i) : i);
  for (let y = 0; y < h; y++) for (let x = 0, o = y * w; x < w; x++)
    tmp[o + x] = (src[o + mir(x - 2 * d, w)] + src[o + mir(x + 2 * d, w)] + 4 * (src[o + mir(x - d, w)] + src[o + mir(x + d, w)]) + 6 * src[o + x]) / 16;
  for (let y = 0; y < h; y++) {
    const a = mir(y - 2 * d, h) * w, b = mir(y - d, h) * w, c = y * w, e = mir(y + d, h) * w, f = mir(y + 2 * d, h) * w;
    for (let x = 0; x < w; x++) dst[c + x] = (tmp[a + x] + tmp[f + x] + 4 * (tmp[b + x] + tmp[e + x]) + 6 * tmp[c + x]) / 16;
  }
  return dst;
}

/* ------------------------------------------------------------------ panorama */

/* Stereographic map. proj = {center,right,down (unit vectors), scale (pixels per unit), cx, cy}. */
function panoProject(q, v) {
  const z = dot(v, q.center);
  if (z < -0.95) return null;
  const k = 2 / (1 + z) * q.scale;
  return [q.cx + dot(v, q.right) * k, q.cy + dot(v, q.down) * k];
}
function panoUnproject(q, x, y) {
  const a = (x - q.cx) / q.scale, b = (y - q.cy) / q.scale, r2 = (a * a + b * b) / 4, s = 1 / (1 + r2), z = (1 - r2) * s;
  return [0, 1, 2].map(i => a * s * q.right[i] + b * s * q.down[i] + z * q.center[i]);
}

/* items: [{img, pose}] with poses from Solver.solve. opts: size (longest side, 2400), up (sky vector that should point up,
 * for example the zenith), feather (0.25 of the short side), match (true: level the skies of overlapping photos) */
function panorama(items, opts, progress) {
  const o = Object.assign({ size: 2400, feather: 0.25, match: true }, opts);
  items = items.filter(t => t && t.img && t.pose);
  if (!items.length) throw new Error("panorama: nothing to join");
  const cams = items.map(({ img, pose }) => ({ img, pose: Object.assign({}, pose, { R: flat(pose.R) }), w: img.width, h: img.height }));
  let centre = [0, 0, 0];
  for (const c of cams) for (let i = 0; i < 3; i++) centre[i] += c.pose.R[6 + i];
  centre = Math.hypot(...centre) > 0.05 ? unit(centre) : cams[0].pose.R.slice(6, 9);
  const upHint = o.up || cams[0].pose.R.slice(3, 6).map(v => -v);
  let up = upHint.map((v, i) => v - dot(upHint, centre) * centre[i]);
  if (Math.hypot(...up) < 1e-3) up = cams[0].pose.R.slice(3, 6).map(v => -v);
  up = unit(up);
  const down = up.map(v => -v), right = [down[1] * centre[2] - down[2] * centre[1], down[2] * centre[0] - down[0] * centre[2], down[0] * centre[1] - down[1] * centre[0]];
  const q = { type: "stereographic", center: centre, right, down, scale: 1, cx: 0, cy: 0 };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of cams) for (let i = 0; i <= 24; i++) for (const [x, y] of [[i / 24, 0], [i / 24, 1], [0, i / 24], [1, i / 24]]) {
    const p = panoProject(q, unproject(c.pose, x * (c.w - 1), y * (c.h - 1)));
    if (!p) continue;
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
  }
  // Never larger than the sharpest photo deserves.
  q.scale = Math.min(o.size / Math.max(x1 - x0, y1 - y0), Math.max(...cams.map(c => c.pose.f)));
  const W = Math.max(1, Math.ceil((x1 - x0) * q.scale)), H = Math.max(1, Math.ceil((y1 - y0) * q.scale));
  q.cx = -x0 * q.scale; q.cy = -y0 * q.scale;

  const sample = (c, v, out) => {                          // colour and weight of one photo at one direction
    const p = project(c.pose, v);
    if (!p || !(p[0] >= 0 && p[1] >= 0 && p[0] < c.w - 1 && p[1] < c.h - 1)) return 0;
    const i = p[0] | 0, j = p[1] | 0, a = p[0] - i, b = p[1] - j, k = 4 * (j * c.w + i), l = k + 4 * c.w, d = c.img.data;
    for (let t = 0; t < 3; t++) out[t] = (d[k + t] * (1 - a) + d[k + 4 + t] * a) * (1 - b) + (d[l + t] * (1 - a) + d[l + 4 + t] * a) * b;
    const e = Math.min(p[0], p[1], c.w - 1 - p[0], c.h - 1 - p[1]) / (o.feather * Math.min(c.w, c.h)), s = clamp(e, 0.001, 1);
    return s * s * (3 - 2 * s);
  };
  const N = cams.length, shift = cams.map(() => [0, 0, 0]), va = [0, 0, 0], vb = [0, 0, 0];
  if (o.match && N > 1) {
    // Additive level per photo and colour, from the medians of the differences in the overlaps.
    const diff = new Map();
    for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) {
      const v = panoUnproject(q, x * W / 120, y * H / 120);
      for (let i = 0; i < N; i++) if (sample(cams[i], v, va)) for (let j = i + 1; j < N; j++) if (sample(cams[j], v, vb)) {
        const k = i * N + j; if (!diff.has(k)) diff.set(k, [[], [], []]);
        for (let t = 0; t < 3; t++) diff.get(k)[t].push(vb[t] - va[t]);
      }
    }
    for (let t = 0; t < 3; t++) {
      const A = new Float64Array(N * N), b = new Float64Array(N);
      for (let i = 0; i < N; i++) A[i * N + i] = 0.02;
      for (const [k, d] of diff) {
        if (d[t].length < 10) continue;
        const i = Math.floor(k / N), j = k % N, m = d[t].sort((x, y) => x - y)[d[t].length >> 1];
        A[i * N + i]++; A[j * N + j]++; A[i * N + j]--; A[j * N + i]--; b[i] += m; b[j] -= m;
      }
      const s = solveLinear(A, b, N);
      if (s) for (let i = 0; i < N; i++) shift[i][t] = s[i];
    }
  }
  const data = new Uint8ClampedArray(4 * W * H), cones = cams.map(c => Math.cos(Math.min(1.5, Math.atan(undistort(Math.hypot(c.w, c.h) / 2 / c.pose.f, c.pose.k1 || 0)) + 0.03)));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = panoUnproject(q, x, y);
      let r = 0, g = 0, b = 0, s = 0;
      for (let i = 0; i < N; i++) {
        const R = cams[i].pose.R;
        if (R[6] * v[0] + R[7] * v[1] + R[8] * v[2] < cones[i]) continue;
        const k = sample(cams[i], v, va);
        if (!k) continue;
        r += k * (va[0] + shift[i][0]); g += k * (va[1] + shift[i][1]); b += k * (va[2] + shift[i][2]); s += k;
      }
      if (!s) continue;
      const p = 4 * (y * W + x);
      data[p] = r / s; data[p + 1] = g / s; data[p + 2] = b / s; data[p + 3] = 255;
    }
    if (progress && y % 64 === 0) progress(y / H);
  }
  return { data, width: W, height: H, proj: q };
}

const Vision = {
  detect, Solver, locate, catalog, project, unproject, explain, reasons: REASONS,
  stack, Stacker, alignStars, hotPixels, enhance, panorama, panoProject, panoUnproject
};
if (typeof module !== "undefined" && module.exports) module.exports = Vision;
root.Vision = Vision;
})(typeof self !== "undefined" ? self : globalThis);
