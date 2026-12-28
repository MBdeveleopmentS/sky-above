/* Fast checks of vision.js and vision-worker.js.  node test/vision.test.js  (exit code 1 on failure) */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const S = require("./vision-synth.js"), Vision = require("../vision.js");
const t0 = Date.now(), cat = S.loadCatalog(), solver = new Vision.Solver(cat), W = 1600, H = 1200;
let failed = 0;
function check(name, ok, info) { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + name + (info === undefined ? "" : "  " + info)); }
const minutes = (r, pose, w, h) => S.poseError(r.pose, pose, w, h).centre * 60;

async function main() {
  const built = solver.build();
  check("tables built", built.ms < 5000 && built.bytes < 40e6, Math.round(built.ms) + " ms, " + (built.bytes / 1e6).toFixed(1) + " MB");

  { // projection round trip with distortion
    const u = S.rng(1), pose = S.randomPose(u, W, H, 75, -0.04);
    let worst = 0;
    for (const [x, y] of [[0, 0], [W - 1, 0], [300, 900], [W - 1, H - 1]]) { const p = Vision.project(pose, Vision.unproject(pose, x, y)); worst = Math.max(worst, Math.hypot(p[0] - x, p[1] - y)); }
    check("project and unproject agree", worst < 1e-6, worst.toExponential(1) + " px");
  }
  { // blind and hinted solving of centroid lists
    const u = S.rng(2);
    let blind = 0, hinted = 0, wrong = 0, n = 0;
    for (const fov of [10, 20, 35, 65, 65, 80, 90]) for (const limit of fov < 15 ? [6.8, 7.5] : fov < 30 ? [5.8, 6.5] : [4.5, 5.5]) {
      const pose = S.randomPose(u, 4000, 3000, fov, u.range(-0.04, 0.04)), list = S.centroidScene(u, cat, pose, 4000, 3000, { limit, noise: 0.8, magNoise: 0.35, missing: 0.1, falseStars: 4 });
      n++;
      const a = solver.solve(list, 4000, 3000, {}), b = solver.solve(list, 4000, 3000, { fov: fov * 1.04, dir: pose.R[2], dirErr: 15 });
      for (const r of [a, b]) if (r.ok) { if (minutes(r, pose, 4000, 3000) < 5) r === a ? blind++ : hinted++; else wrong++; }
    }
    check("blind solving", blind >= n - 1, blind + "/" + n); check("solving with hints", hinted >= n - 1, hinted + "/" + n); check("no wrong answer", wrong === 0);
  }
  { // a compass that is wrong by 40 degrees
    const u = S.rng(3);
    let good = 0;
    for (let i = 0; i < 5; i++) {
      const pose = S.randomPose(u, 4000, 3000, 65, 0), list = S.centroidScene(u, cat, pose, 4000, 3000, { limit: 4.5, noise: 0.8, magNoise: 0.3, missing: 0.1, falseStars: 3 });
      const c = Math.cos(40 * Math.PI / 180), s = Math.sin(40 * Math.PI / 180), dir = pose.R[2].map((v, k) => v * c + pose.R[0][k] * s);
      const r = solver.solve(list, 4000, 3000, { fov: 65, dir, dirErr: 20 });
      if (r.ok && minutes(r, pose, 4000, 3000) < 5 && Math.abs(r.hintError - 40) < 0.5) good++;
    }
    check("wrong compass is corrected", good === 5, good + "/5");
  }
  { // nothing but the sky may be accepted
    const u = S.rng(4);
    let accepted = 0;
    for (let i = 0; i < 12; i++) {
      let list;
      if (i % 2) list = Array.from({ length: 12 + 8 * i }, () => ({ x: u() * 4000, y: u() * 3000, flux: Math.pow(10, -2 * u()) }));
      else { const pose = S.randomPose(u, 4000, 3000, 65, 0); list = S.centroidScene(u, cat, pose, 4000, 3000, { limit: 4.5, noise: 0.5 }); for (const s of list) s.x = 3999 - s.x; }
      const r = solver.solve(list, 4000, 3000, { maxMs: 1500 });
      if (r.ok) accepted++;
      if (!i) check("reason has both languages", r.reason.code === "no_match" && /[א-ת]/.test(r.reason.he) && /[a-z]/.test(r.reason.en) && r.confidence === null && typeof r.reason.detail.stars === "number");
    }
    check("random and mirrored fields refused", accepted === 0, accepted + " accepted of 12");
    check("empty input", solver.solve([], 100, 100, {}).reason.code === "few_stars");
  }
  { // rendered photographs: ground, windows, lamps, hot pixels, gradient and planets
    const u = S.rng(5), pose = S.randomPose(u, W, H, 65, -0.02), extra = [{ id: "Jupiter", v: Vision.unproject(pose, 500, 300), mag: -2.5 }];
    const img = S.render(u, cat, pose, W, H, { limit: 5.2, noise: 3.5, gradient: 0.8, hot: 200, roof: 0.25, lamp: 2, extra });
    const r = Vision.locate(img, solver, { extra });
    check("photo with roof, lamps and hot pixels", r.ok && minutes(r, pose, W, H) < 1, r.ok ? minutes(r, pose, W, H).toFixed(2) + "'" : r.reason.code);
    check("planet matched by id", r.ok && r.matches.some(m => m.id === "Jupiter" && m.cat === -1));
    check("confidence is a word, probability a number", r.confidence === "verified" && r.falseProb < 1e-5 && r.matchCount === r.matches.length && r.rms < 2);
    const code = o => Vision.locate(S.render(u, cat, pose, W, H, Object.assign({ noise: 3.5 }, o)), solver, { maxMs: 800 }).reason.code;
    check("explains smear", code({ limit: 4.3, trail: { dx: 70, dy: 35 } }) === "blur");
    check("explains few stars", code({ limit: 0 }) === "few_stars");
    check("explains bright sky", code({ limit: 0, sky: 140 }) === "bright");
    check("explains overexposure", code({ limit: 0, sky: 250 }) === "overexposed");
    check("explains clouds", code({ limit: 0.5, clouds: 1.4, sky: 40 }) === "clouds");
  }
  { // stacking: the sky turns, a satellite crosses the reference frame, where its place is known
    const u = S.rng(6), base = S.poseTo([0.12, 0.9914, 0.0525].map((v, i, a) => v / Math.hypot(...a)), 0.4, W, H, 65, -0.02), turn = (v, t) => [v[0] * Math.cos(t) - v[1] * Math.sin(t), v[0] * Math.sin(t) + v[1] * Math.cos(t), v[2]];
    const frames = [];
    for (let i = 0; i < 6; i++) {
      const f = S.render(u, cat, Object.assign({}, base, { R: base.R.map(r => turn(r, -i * 0.0015)) }), W, H, { limit: 5, noise: 6 });
      if (i === 0) for (let x = 200; x < 1400; x++) for (let c = 0; c < 3; c++) f.data[4 * (600 * W + x) + c] = 240;
      frames.push(f);
    }
    const one = Vision.detect(frames[0]), mean = Vision.stack(frames, { mode: "mean" }), sigma = Vision.stack(frames, { mode: "sigma" }), trails = Vision.stack(frames, { mode: "trails" });
    const line = r => { let s = 0; for (let x = 300; x < 1300; x++) s += r.data[4 * (600 * W + x) + 1] - r.data[4 * (620 * W + x) + 1]; return s / 1000; };
    const deep = Vision.detect(sigma), r = Vision.locate(sigma, solver);
    check("stack uses every frame", sigma.used === 6 && mean.used === 6);
    check("stack is less noisy", deep.noise < 0.6 * one.noise && deep.stars.length > one.stars.length, one.noise.toFixed(2) + " -> " + deep.noise.toFixed(2));
    check("satellite removed by clipping", line(mean) > 5 * Math.abs(line(sigma)) && line(trails) > 150, line(mean).toFixed(1) + " -> " + line(sigma).toFixed(2));
    check("stack stays on the first frame", r.ok && minutes(r, base, W, H) < 0.5);
    const e = Vision.enhance(sigma, {});
    // A stretched picture may show more, but only where the input has light.
    let ghosts = 0;
    for (const s of Vision.detect(e).stars.slice(0, 80)) {
      let top = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const x = Math.round(s.x) + i, y = Math.round(s.y) + j; if (x >= 0 && y >= 0 && x < W && y < H) top = Math.max(top, sigma.float[3 * (y * W + x) + 1]); }
      if (top < sigma.float[1] + 1) ghosts++;
    }
    check("enhance keeps size and adds no stars", e.width === W && e.data.length === 4 * W * H && ghosts === 0);
  }
  { // panorama of two photographs
    const u = S.rng(7), a = S.poseTo([0, 1, 0], 0.2, 800, 600, 65, 0), b = S.poseTo([Math.sin(0.6), Math.cos(0.6), 0], 0.3, 800, 600, 65, 0);
    const p = Vision.panorama([a, b].map((pose, i) => ({ img: S.render(u, cat, pose, 800, 600, { limit: 4.5, noise: 2, sky: 20 + 15 * i }), pose })), { size: 1200 });
    const v = Vision.unproject(a, 400, 300), q = Vision.panoProject(p.proj, v), back = Vision.panoUnproject(p.proj, q[0], q[1]);
    check("panorama", p.width <= 1201 && S.angle(v, back) < 1e-5 && p.data[4 * (Math.round(q[1]) * p.width + Math.round(q[0])) + 3] === 255, p.width + "x" + p.height);
  }
  { // the worker, with the worker globals imitated
    const out = [], waiting = new Map(), box = { performance, Blob, atob, console, postMessage: m => { if (m.ok === undefined) out.push(m.progress); else waiting.get(m.id)(m); } };
    box.self = box; vm.createContext(box);
    const load = f => vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), box);
    box.importScripts = load; load("vision-worker.js");
    let id = 0;
    const call = (fn, ...args) => new Promise(done => { waiting.set(++id, done); box.onmessage({ data: { id, fn, args } }); });
    const bad = await call("locate", {}), json = f => JSON.parse(fs.readFileSync(path.join(S.DATA, f)));
    const init = await call("init", json("stars.json"), json("mid.json"));
    const u = S.rng(8), pose = S.randomPose(u, 1000, 750, 65, 0), r = await call("locate", S.render(u, cat, pose, 1000, 750, { limit: 5, noise: 3 }), { fov: 65 });
    check("worker", bad.ok === false && init.ok && r.ok && r.result.ok && minutes(r.result, pose, 1000, 750) < 1.5 && out.length > 0, bad.error);
  }
  console.log(failed ? failed + " FAILED" : "all passed", ((Date.now() - t0) / 1000).toFixed(1) + " s");
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
