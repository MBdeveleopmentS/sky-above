// Event search off the main thread. Same Core as the page, so results agree with the map.
importScripts('astronomy.js', 'core.js');
onmessage = e => { const { id, fn, obs, args } = e.data; try { Core.setObserver(obs); const f = { events: a => Core.events(a.t0, a.t1, { showers: a.showers, stars: a.stars }), path: a => Core.eclipsePath(a.t, p => postMessage({ id, progress: p })) }[fn]; postMessage({ id, ok: true, result: f(args) }); } catch (x) { postMessage({ id, ok: false, error: String(x && x.stack || x) }); } };
