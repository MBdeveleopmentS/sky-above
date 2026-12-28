// Store: photos, journal and downloaded data in IndexedDB on this device. Net: providers with provenance, age and health.
const Store = (() => {
  let db; const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open('observatory', 1); r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('journal', { keyPath: 'id' }); d.createObjectStore('photos', { keyPath: 'id' }); d.createObjectStore('cache', { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(Error('blocked')); });
  const run = async (s, mode, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(s, mode), r = f(t.objectStore(s)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
  return { get: (s, id) => run(s, 'readonly', o => o.get(id)), all: s => run(s, 'readonly', o => o.getAll()), put: (s, v) => run(s, 'readwrite', o => { o.put(v); }), del: (s, id) => run(s, 'readwrite', o => { o.delete(id); }), clear: s => run(s, 'readwrite', o => { o.clear(); }) };
})();

const Net = (() => {
  const waiting = {}; let n = 0; const health = {};
  /** Text from an allowed host: through the Android app when present, otherwise fetch (the claude.ai page blocks it). */
  function raw(url, bin) {
    if (window.Native && Native.http) return new Promise((ok, no) => { const id = 'h' + ++n; const t = setTimeout(() => { delete waiting[id]; no(Error('timeout')); }, 30000); waiting[id] = r => { clearTimeout(t); r.status >= 200 && r.status < 300 ? ok(bin ? r.b64 ? r.body : no(Error('format')) : r.body) : no(Error('status ' + r.status)); }; Native.http(id, url); });
    const c = new AbortController(), t = setTimeout(() => c.abort(), 15000); return fetch(url, { signal: c.signal }).then(r => { if (!r.ok) throw Error('status ' + r.status); return bin ? r.blob() : r.text(); }).finally(() => clearTimeout(t));
  }
  /** A picture, as a blob. Through Android it arrives as base64. */
  const bin = async url => { const d = await raw(url, true); if (typeof d !== 'string') return d; const s = atob(d), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Blob([b], { type: 'image/png' }); };
  const PROVIDERS = {
    weather: { name: 'Open-Meteo', site: 'https://open-meteo.com/', ttl: 12e5, stale: 864e5, kind: ['תחזית', 'forecast'], url: () => `https://api.open-meteo.com/v1/forecast?latitude=${Core.obs.lat.toFixed(2)}&longitude=${Core.obs.lon.toFixed(2)}&current=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m,wind_direction_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&hourly=weather_code,uv_index,wind_gusts_10m,wind_speed_250hPa,temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,apparent_temperature,wind_direction_10m,surface_pressure,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m&forecast_days=7&timeformat=unixtime`, check: t => { const j = JSON.parse(t); if (!j.hourly || !j.hourly.time.length || !j.hourly.cloud_cover) throw Error('format'); return j; } },
    // Five national models at the same place. The forecast shown is their middle value; when this request fails, the first provider alone is used.
    models: { name: 'Open-Meteo, models', site: 'https://open-meteo.com/', ttl: 36e5, stale: 6 * 36e5, kind: ['תחזית', 'forecast'], url: () => `https://api.open-meteo.com/v1/forecast?latitude=${Core.obs.lat.toFixed(2)}&longitude=${Core.obs.lon.toFixed(2)}&hourly=precipitation,cloud_cover,temperature_2m&models=ecmwf_ifs025,icon_seamless,gfs_seamless,meteofrance_seamless,ukmo_seamless&forecast_days=7&timeformat=unixtime&timezone=auto`, check: t => { const j = JSON.parse(t); if (!j.hourly || !j.hourly.time.length || Object.keys(j.hourly).filter(k => /^precipitation_/.test(k)).length < 2) throw Error('format'); return j; } },
    tle: { name: 'CelesTrak, visual', site: 'https://celestrak.org/', ttl: 864e5 / 2, stale: 864e5 * 7, kind: ['מדוד ומחושב', 'measured orbit, computed position'], url: () => 'https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=tle', check: tles },
    stations: { name: 'CelesTrak, stations', site: 'https://celestrak.org/', ttl: 864e5 / 4, stale: 864e5 * 4, kind: ['מדוד ומחושב', 'measured orbit, computed position'], url: () => 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle', check: tles },
    launches: { name: 'CelesTrak, last 30 days', site: 'https://celestrak.org/', ttl: 864e5 / 2, stale: 864e5 * 3, kind: ['מדוד ומחושב', 'measured orbit, computed position'], url: () => 'https://celestrak.org/NORAD/elements/gp.php?GROUP=last-30-days&FORMAT=json', check: omms },
    kp: { name: 'NOAA SWPC, Kp', site: 'https://www.swpc.noaa.gov/', ttl: 18e5, stale: 6 * 36e5, kind: ['מדוד', 'measured'], url: () => 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', check: arr },
    xray: { name: 'NOAA GOES X-ray', site: 'https://www.swpc.noaa.gov/', ttl: 6e5, stale: 2 * 36e5, kind: ['מדוד', 'measured'], url: () => 'https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json', check: arr },
    wind: { name: 'NOAA SWPC, solar wind', site: 'https://www.swpc.noaa.gov/', ttl: 6e5, stale: 2 * 36e5, kind: ['מדוד', 'measured'], url: () => 'https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json', check: t => { const j = JSON.parse(t); if (!j) throw Error('format'); return j; } },
    mag: { name: 'NOAA SWPC, magnetic field', site: 'https://www.swpc.noaa.gov/', ttl: 6e5, stale: 2 * 36e5, kind: ['מדוד', 'measured'], url: () => 'https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json', check: t => { const j = JSON.parse(t); if (!j) throw Error('format'); return j; } }
  };
  function arr(t) { const j = JSON.parse(t); if (!Array.isArray(j) || !j.length) throw Error('format'); return j; }
  function omms(t) { const l = Orbit.parseOMM(t); if (!l.some(s => s.ok)) throw Error('format'); return t; }
  function tles(t) { const l = Orbit.parseTLE(t); if (!l.some(s => s.ok)) throw Error('format'); return t; }
  /** {data, at, age, stale, live, source, error}. Falls back to the last good copy and says how old it is. Never invents data. */
  async function get(id, force) {
    const p = PROVIDERS[id], key = id + (id === 'launches' ? ':v2' : '') + (id === 'weather' || id === 'models' ? `:v3:${Core.obs.lat.toFixed(1)},${Core.obs.lon.toFixed(1)}` : ''), h = health[id] ||= { tries: 0, fails: 0 }; let c = null; try { c = await Store.get('cache', key); } catch { }
    const pack = (r, error) => r ? { data: r.data, at: r.at, age: Date.now() - r.at, stale: Date.now() - r.at > p.stale, live: Date.now() - r.at < p.ttl, source: p.name, site: p.site, kind: T(...p.kind), error } : { data: null, error, source: p.name, site: p.site };
    if (c && !force && Date.now() - c.at < p.ttl) return pack(c); if (h.next > Date.now() && !force) return pack(c, h.error); h.tries++;
    for (let i = 0; i < 2; i++) try { const data = p.check(await raw(p.url())); const r = { id: key, at: Date.now(), data }; h.ok = r.at; h.error = null; h.wait = 0; try { await Store.put('cache', r); } catch { } return pack(r); } catch (e) { h.error = String(e.message || e); if (i === 0 && window.Native) await new Promise(r => setTimeout(r, 1500)); else break; }
    h.fails++; h.wait = Math.min((h.wait || 3e4) * 2, 36e5); h.next = Date.now() + h.wait; return pack(c, h.error);
  }
  return { get, raw, bin, health, PROVIDERS, online: () => !!window.Native || !window.claude, onHttp: r => { const f = waiting[r.id]; if (f) { delete waiting[r.id]; f(r); } } };
})();

let savedCb = null;
/** Save a file for the user: Android Downloads, the claude.ai download capability, or a plain browser download. */
async function saveFile(name, mime, data) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  if (window.Native && Native.saveExport) { const b = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); }); return new Promise(ok => { const t = setTimeout(() => { savedCb = null; ok(true); }, 8000); savedCb = d => { clearTimeout(t); savedCb = null; ok(!!d.ok); }; Native.saveExport(name, mime, b); }); }
  if (window.claude) { const d = await Promise.race([claude.use('downloads'), new Promise(r => setTimeout(r, 3000))]); if (!d) return false; try { await d.save({ filename: name, data: blob }); return true; } catch { return false; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); return true;
}
