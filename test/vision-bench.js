/* Long measurements behind test/VISION.md.  node test/vision-bench.js <part> [count] [seed]
 * parts: lists (centroid lists by field and depth), photos (rendered photographs), negatives, hints */
"use strict";
const S = require("./vision-synth.js"), Vision = require("../vision.js");
const [part, count, seed] = [process.argv[2] || "lists", +process.argv[3] || 10, +process.argv[4] || 1];
const cat = S.loadCatalog(), solver = new Vision.Solver(cat), built = solver.build(), u = S.rng(seed), w = 4000, h = 3000;
const med = a => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : NaN);
console.log("tables", Math.round(built.ms), "ms", (built.bytes / 1e6).toFixed(1), "MB");

function tally(name, runs) {
  const good = runs.filter(r => r.good);
  console.log(name.padEnd(34), "solved", good.length + "/" + runs.length, "wrong", runs.filter(r => r.ok && !r.good).length,
    "| stars", med(runs.map(r => r.n)), "| error '", med(good.map(r => r.e.centre * 60)).toFixed(2), "worst corner '", Math.max(0, ...good.map(r => r.e.worst * 60)).toFixed(1),
    "| ms", med(runs.map(r => r.ms)), "max", Math.max(...runs.map(r => r.ms)));
}
function judge(r, pose, W, H, fov, n, ms) {
  if (!r.ok) return { ok: false, good: false, n, ms, code: r.reason.code };
  const e = S.poseError(r.pose, pose, W, H);
  return { ok: true, good: e.centre < 0.15 + 0.003 * fov, e, n, ms };
}

if (part === "lists") {
  for (const fov of [8, 12, 20, 30, 45, 65, 80, 90]) for (const limit of [3.5, 4.5, 5.5, 6.5]) {
    const runs = [];
    for (let i = 0; i < count; i++) {
      const pose = S.randomPose(u, w, h, fov, u.range(-0.04, 0.04));
      const list = S.centroidScene(u, cat, pose, w, h, { limit, noise: 0.8, magNoise: 0.35, missing: 0.1, falseStars: 4 });
      const t = Date.now(), r = solver.solve(list, w, h, {});
      runs.push(judge(r, pose, w, h, fov, list.length, Date.now() - t));
    }
    tally(`fov ${fov} limit ${limit}`, runs);
  }
}

if (part === "photos") {
  const W = 2000, H = 1500;
  const kinds = {
    clean: {}, "strong gradient": { gradient: 1.2, sky: 60 }, "city sky": { sky: 110, noise: 6, gradient: 0.8, drop: 1.2 },
    "roof, windows, lamps": { roof: 0.3, lamp: 3 }, "part cloud": { clouds: 0.6 }, "hot pixels": { hot: 400 }, "trail 9 px": { trail: { dx: 8, dy: 4 } }, "soft focus": { fwhm: 5.5 }, "planets": { planets: 3 }
  };
  const only = process.argv[5];
  for (const [name, o] of Object.entries(kinds)) if (!only || name.startsWith(only)) for (const known of [false, true]) {
    const runs = [], codes = {};
    for (let i = 0; i < count; i++) {
      const fov = u.range(25, 90), pose = S.randomPose(u, W, H, fov, u.range(-0.04, 0.04)), limit = u.range(4, 6) - (o.drop || 0);
      const extra = [];
      for (let k = 0; k < (o.planets || 0); k++) extra.push({ id: "planet" + k, v: Vision.unproject(pose, u() * W, u() * H), mag: u.range(-3, 1) });
      const img = S.render(u, cat, pose, W, H, Object.assign({ limit, noise: 3.5, extra }, o));
      const t = Date.now(), r = Vision.locate(img, solver, known ? { fov: fov * u.range(0.95, 1.05), extra } : { extra });
      const j = judge(r, pose, W, H, fov, r.stars.length, Date.now() - t);
      if (r.ok && extra.length) j.good = j.good && r.matches.filter(m => m.id).length >= extra.length - 1;
      if (!r.ok) codes[r.reason.code] = (codes[r.reason.code] || 0) + 1;
      runs.push(j);
    }
    tally(name + (known ? ", lens known" : ", blind"), runs);
    if (Object.keys(codes).length) console.log("   reasons", JSON.stringify(codes));
  }
}

if (part === "negatives") {
  const logs = [], ms = [];
  let accepted = 0;
  for (let i = 0; i < count; i++) {
    const kind = ["uniform", "clusters", "mirrored", "mirrored, lens known", "stretched", "uniform, hints"][i % 6];
    const n = Math.round(Math.pow(10, u.range(0.85, 2.3))), opts = { maxMs: 5000 };
    let list;
    if (kind.startsWith("uniform")) list = Array.from({ length: n }, () => ({ x: u() * w, y: u() * h, flux: Math.pow(10, -2 * u()) }));
    else if (kind === "clusters") {
      const c = Array.from({ length: 4 }, () => [u() * w, u() * h, u.range(50, 600)]);
      list = Array.from({ length: n }, () => { const q = c[Math.floor(u() * 4)]; return { x: q[0] + q[2] * u.normal(), y: q[1] + q[2] * u.normal(), flux: Math.pow(10, -2 * u()) }; });
    } else {
      const fov = Math.exp(u.range(Math.log(6), Math.log(92))), pose = S.randomPose(u, w, h, fov, u.range(-0.04, 0.04));
      let limit = 8.5;
      while (limit > 2.5 && S.starsInPose(cat, pose, w, h, limit).length > n) limit -= 0.25;
      list = S.centroidScene(u, cat, pose, w, h, { limit, noise: 0.8, magNoise: 0.35, missing: 0.05, falseStars: 2 });
      if (kind === "stretched") for (const s of list) { s.y = 0.72 * s.y + 0.14 * h + 0.25 * (s.x - w / 2); }
      else for (const s of list) s.x = w - 1 - s.x;
      if (kind.endsWith("known")) opts.fov = fov;
    }
    if (kind.endsWith("hints")) { opts.fov = u.range(20, 80); const a = u.range(0, 6.28), z = u.range(-1, 1), s = Math.sqrt(1 - z * z); opts.dir = [s * Math.cos(a), s * Math.sin(a), z]; opts.dirErr = 20; }
    const t = Date.now(), r = solver.solve(list, w, h, opts);
    ms.push(Date.now() - t);
    if (r.ok) { accepted++; console.log("FALSE ACCEPT", kind, list.length, r.matchCount, r.falseProb, r.fov); }
    logs.push([Math.log10(r.ok ? r.falseProb : r.reason.detail.bestFalseProb), kind, list.length]);
  }
  logs.sort((a, b) => a[0] - b[0]);
  console.log("false accepts", accepted, "of", count, "| best log10 false probabilities:", logs.slice(0, 6).map(l => l[0].toFixed(1) + " " + l[1] + " n" + l[2]).join("; "), "| ms", med(ms), Math.max(...ms));
}

if (part === "hints") {
  const cases = { "good compass": 8, "compass wrong by 40 deg": 40, "compass wrong by 120 deg": 120 };
  for (const [name, off] of Object.entries(cases)) for (const fovOff of [1, 1.6]) {
    const runs = [];
    for (let i = 0; i < count; i++) {
      const fov = u.range(50, 80), pose = S.randomPose(u, w, h, fov, u.range(-0.03, 0.03)), limit = u.range(3.5, 5);
      const list = S.centroidScene(u, cat, pose, w, h, { limit, noise: 0.8, magNoise: 0.35, missing: 0.1, falseStars: 4 });
      const a = u.range(0, 6.283), t0 = off * Math.PI / 180, [r0, d0, f0] = pose.R, dir = f0.map((v, q) => v * Math.cos(t0) + Math.sin(t0) * (Math.cos(a) * r0[q] + Math.sin(a) * d0[q]));
      const t = Date.now(), r = solver.solve(list, w, h, { fov: fov * fovOff, dir, dirErr: 20 });
      runs.push(judge(r, pose, w, h, fov, list.length, Date.now() - t));
    }
    tally(name + (fovOff > 1 ? ", lens wrong x1.6" : ", lens known"), runs);
  }
}
