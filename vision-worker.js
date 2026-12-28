/* Worker around vision.js.
 *   in:  {id, fn, args: [...]}
 *   out: {id, progress: 0..1}  while working, then  {id, ok: true, result}  or  {id, ok: false, error}
 *
 * fn         args                                  result
 * init       [stars.json content, mid.json content]  {ms, bytes, stars}. Or one Float32Array made by Vision.catalog.
 * build      [loFov?, hiFov?]                      makes the search tables ahead of time
 * detect     [img, opts]                           Vision.detect
 * solve      [stars, w, h, opts]                   Solver.solve
 * locate     [img, opts]                           detect + solve
 * stack      [frames, opts]                        Vision.stack
 * stackOpen  [opts]      stackAdd [frame]      stackDone []      stackCancel []     one frame at a time
 * enhance    [img, opts]
 * panorama   [items, opts]
 *
 * An image is {data,width,height}, ImageData, a Blob (JPEG or PNG) or an ImageBitmap. Pixel buffers in results are transferred.
 * Jobs run one after another, in the order they arrive. */
"use strict";
importScripts("vision.js");

let solver = null, stacker = null, queue = Promise.resolve();

async function image(v) {
  if (!v) throw new Error("no image");
  if (v.data && v.width) return v;
  const isBlob = typeof Blob !== "undefined" && v instanceof Blob;
  if (!isBlob && !(typeof ImageBitmap !== "undefined" && v instanceof ImageBitmap)) throw new Error("not an image");
  if (typeof OffscreenCanvas === "undefined") throw new Error("this browser cannot decode images in a worker, send ImageData");
  const bitmap = isBlob ? await createImageBitmap(v) : v;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  const d = g.getImageData(0, 0, canvas.width, canvas.height);
  return { data: d.data, width: d.width, height: d.height };
}
const need = () => { if (!solver) throw new Error("call init first"); return solver; };

const api = {
  init(progress, stars, mid) {
    const t = performance.now();
    solver = new Vision.Solver(stars instanceof Float32Array ? stars : Vision.catalog(stars, mid));
    return { ms: performance.now() - t, bytes: solver.bytes(), stars: solver.n };
  },
  build: (progress, lo, hi) => need().build(lo, hi, progress),
  detect: async (progress, img, opts) => Vision.detect(await image(img), opts),
  solve: (progress, stars, w, h, opts) => need().solve(stars, w, h, Object.assign({}, opts, { progress })),
  async locate(progress, img, opts) {
    const s = need(), im = await image(img);
    progress(0.05);
    return Vision.locate(im, s, Object.assign({}, opts, { progress: v => progress(0.15 + 0.85 * v) }));
  },
  async stack(progress, frames, opts) {
    const s = new Vision.Stacker(await withDark(opts));
    for (let i = 0; i < frames.length; i++) { s.add(await image(frames[i])); frames[i] = null; progress((i + 1) / frames.length); }
    return s.finish();
  },
  async stackOpen(progress, opts) { stacker = new Vision.Stacker(await withDark(opts)); return true; },
  async stackAdd(progress, frame) { if (!stacker) throw new Error("call stackOpen first"); return stacker.add(await image(frame)); },
  stackDone() { if (!stacker) throw new Error("call stackOpen first"); const s = stacker; stacker = null; return s.finish(); },
  stackCancel() { stacker = null; return true; },
  enhance: async (progress, img, opts) => Vision.enhance(img && img.float ? img : await image(img), opts, progress),
  async panorama(progress, items, opts) {
    const list = [];
    for (const t of items) list.push({ img: await image(t.img), pose: t.pose });
    return Vision.panorama(list, opts, progress);
  }
};
async function withDark(opts) { return opts && opts.dark ? Object.assign({}, opts, { dark: await image(opts.dark) }) : opts; }

onmessage = e => {
  const { id, fn, args } = e.data;
  queue = queue.then(async () => {
    try {
      if (!Object.prototype.hasOwnProperty.call(api, fn)) throw new Error("unknown function " + fn);
      let last = 0;
      const progress = v => { const t = performance.now(); if (t - last > 60) { last = t; postMessage({ id, progress: v }); } };
      const result = await api[fn](progress, ...(args || []));
      const move = result && typeof result === "object" ? [result.data, result.float].filter(Boolean).map(a => a.buffer) : [];
      postMessage({ id, ok: true, result }, move);
    } catch (err) {
      postMessage({ id, ok: false, error: String((err && err.message) || err) });
    }
  });
};
