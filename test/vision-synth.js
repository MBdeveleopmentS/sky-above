/* Synthetic night sky for the vision tests: random pointings, centroid lists and rendered photographs. */
"use strict";
const fs = require("fs"), path = require("path"), Vision = require("../vision.js");
const DATA = path.join(__dirname, "..", "data");

function rng(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  u.normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  u.range = (lo, hi) => lo + (hi - lo) * u();
  return u;
}
const loadCatalog = () => Vision.catalog(JSON.parse(fs.readFileSync(path.join(DATA, "stars.json"))), JSON.parse(fs.readFileSync(path.join(DATA, "mid.json"))));

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => { const n = Math.hypot(...v); return v.map(q => q / n); };
function randomPose(u, w, h, fov, k1) {
  const z = u.range(-1, 1), a = u.range(0, 2 * Math.PI), s = Math.sqrt(1 - z * z), fwd = [s * Math.cos(a), s * Math.sin(a), z];
  return poseTo(fwd, u.range(0, 2 * Math.PI), w, h, fov, k1);
}
function poseTo(fwd, t, w, h, fov, k1) {
  const r0 = norm(cross(fwd, Math.abs(fwd[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), d0 = cross(fwd, r0);
  const right = r0.map((v, i) => v * Math.cos(t) + d0[i] * Math.sin(t)), down = cross(fwd, right);
  // the focal length is chosen so that the field INCLUDING distortion equals fov
  const e = Math.tan(fov * Math.PI / 360), f = Math.max(w, h) / 2 / (e * (1 + (k1 || 0) * e * e));
  return { R: [right, down, fwd], f, cx: (w - 1) / 2, cy: (h - 1) / 2, k1: k1 || 0 };
}
const angle = (a, b) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2)) * 180 / Math.PI;

/* Largest error in the sky, in degrees, over a grid of points in the picture. */
function poseError(a, b, w, h) {
  let worst = 0, centre = angle(Vision.unproject(a, w / 2, h / 2), Vision.unproject(b, w / 2, h / 2));
  for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) worst = Math.max(worst, angle(Vision.unproject(a, i * w / 2, j * h / 2), Vision.unproject(b, i * w / 2, j * h / 2)));
  return { centre, worst };
}

/* Stars in the picture down to a limit, with vignetting-like magnitude scatter. */
function starsInPose(cat, pose, w, h, limit) {
  const out = [];
  for (let i = 0; i < cat.length / 4; i++) {
    if (cat[4 * i + 3] > limit) break;
    const p = Vision.project(pose, cat.subarray(4 * i, 4 * i + 3));
    if (p && p[0] >= 0 && p[1] >= 0 && p[0] <= w - 1 && p[1] <= h - 1) out.push({ x: p[0], y: p[1], mag: cat[4 * i + 3], cat: i });
  }
  return out;
}

/* Centroid list as detect would give it. o: limit, noise px, magNoise, missing (0..1), falseStars (count), planets [{x..}] */
function centroidScene(u, cat, pose, w, h, o) {
  const list = starsInPose(cat, pose, w, h, o.limit + 1).map(s => Object.assign(s, { m: s.mag + (o.magNoise || 0) * u.normal() }))
    .filter(s => s.m < o.limit && u() >= (o.missing || 0));
  const out = list.map(s => ({ x: s.x + (o.noise || 0) * u.normal(), y: s.y + (o.noise || 0) * u.normal(), flux: Math.pow(10, -0.4 * s.m), cat: s.cat }));
  for (let i = 0; i < (o.falseStars || 0); i++) out.push({ x: u() * w, y: u() * h, flux: Math.pow(10, -0.4 * u.range(o.limit - 4, o.limit)), cat: null });
  return out.sort((a, b) => b.flux - a.flux);
}

/* An 8-bit photograph. o: limit (faintest star that reaches 5 sigma), sky (level), noise (sigma), fwhm, gradient,
 * trail {dx,dy} in pixels, hot (count), extra [{v,mag}], lamp, roof, clouds (0..1) */
function render(u, cat, pose, w, h, o) {
  const P = new Float32Array(w * h * 3), sky = o.sky === undefined ? 25 : o.sky, gx = u.range(-1, 1), gy = u.range(-1, 1);
  const noise = o.noise === undefined ? 3 : o.noise, sg = (o.fwhm || 2.4) / 2.355;
  const waves = Array.from({ length: 7 }, () => [u.range(2, 9), u.range(2, 9), u.range(0, 6.28), u.range(0.3, 1)]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let b = sky * (1 + (o.gradient || 0) * (gx * (x / w - 0.5) + gy * (y / h - 0.5)) * 1.4);
    const c = o.clouds ? cloud(waves, x / w, y / h) * o.clouds : 0;
    b += c * 60;
    const p = (y * w + x) * 3; P[p] = b * 1.05; P[p + 1] = b; P[p + 2] = b * 1.1;
  }
  const put = (x, y, flux, tint) => {
    const n = o.trail ? Math.max(1, Math.ceil(Math.hypot(o.trail.dx, o.trail.dy))) : 1, r = Math.ceil(5 * sg) + 1;
    for (let q = 0; q < n; q++) {
      const X = x + (o.trail ? o.trail.dx * ((q + 0.5) / n - 0.5) : 0), Y = y + (o.trail ? o.trail.dy * ((q + 0.5) / n - 0.5) : 0), a = flux / n / (2 * Math.PI * sg * sg);
      for (let j = Math.max(0, Math.round(Y) - r); j <= Math.min(h - 1, Math.round(Y) + r); j++) for (let i = Math.max(0, Math.round(X) - r); i <= Math.min(w - 1, Math.round(X) + r); i++) {
        const v = a * Math.exp(-((i - X) ** 2 + (j - Y) ** 2) / (2 * sg * sg)), k = (j * w + i) * 3;
        P[k] += v * tint[0]; P[k + 1] += v; P[k + 2] += v * tint[1];
      }
    }
  };
  // flux of a star that is just 5 sigma over the noise in a matched filter
  const zero = 5 * noise * 0.62 * Math.sqrt(4 * Math.PI) * sg;
  const list = starsInPose(cat, pose, w, h, Math.min(8.5, o.limit + 1.5));
  for (const e of o.extra || []) { const p = Vision.project(pose, e.v); if (p) list.push({ x: p[0], y: p[1], mag: e.mag }); }
  for (const s of list) {
    const c = o.clouds ? cloud(waves, s.x / w, s.y / h) * o.clouds : 0;
    put(s.x, s.y, zero * Math.pow(10, 0.4 * (o.limit - s.mag)) * Math.exp(-4 * c), [u.range(0.8, 1.2), u.range(0.8, 1.2)]);
  }
  if (o.lamp) for (let i = 0; i < o.lamp; i++) { const X = u() * w, Y = h * u.range(0.75, 1), r = u.range(0.008, 0.03) * w; disc(P, w, h, X, Y, r, 400); }
  if (o.roof) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y > h * (1 - o.roof) + 0.15 * h * Math.abs(x / w - 0.5)) {
    const k = (y * w + x) * 3, win = (Math.floor(x / 23) * 7 + Math.floor(y / 31) * 13) % 11 === 0 && x % 23 < 9 && y % 31 < 14;
    P[k] = win ? 210 : 9; P[k + 1] = win ? 180 : 8; P[k + 2] = win ? 110 : 8;
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) data[4 * i + c] = P[3 * i + c] + noise * u.normal(); data[4 * i + 3] = 255; }
  for (let i = 0; i < (o.hot || 0); i++) { const k = 4 * (Math.floor(u() * w) + w * Math.floor(u() * h)); data[k + Math.floor(u() * 3)] = 255; if (u() < 0.4) data[k] = data[k + 1] = data[k + 2] = 255; }
  return { data, width: w, height: h };
}
function cloud(waves, x, y) { let s = 0, n = 0; for (const [a, b, p, k] of waves) { s += k * Math.sin(a * x + b * y + p + 2 * Math.sin(b * x - a * y)); n += k; } return Math.max(0, s / n + 0.3); }
function disc(P, w, h, X, Y, r, v) {
  for (let j = Math.max(0, Math.floor(Y - 4 * r)); j < Math.min(h, Y + 4 * r); j++) for (let i = Math.max(0, Math.floor(X - 4 * r)); i < Math.min(w, X + 4 * r); i++) {
    const d = Math.hypot(i - X, j - Y) / r, q = d < 1 ? v : v * 0.25 * Math.exp(-1.5 * (d - 1)), k = (j * w + i) * 3;
    P[k] += q; P[k + 1] += q * 0.8; P[k + 2] += q * 0.5;
  }
}
module.exports = { rng, loadCatalog, randomPose, poseTo, poseError, starsInPose, centroidScene, render, angle, DATA };
