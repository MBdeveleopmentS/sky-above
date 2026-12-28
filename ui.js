// UI: shared pieces. Escaping, icons, one sheet with a back stack, lists, time strips, altitude curve, formatting.
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const bdi = x => `<bdi>${x}</bdi>`, fx = (x, d = 0) => x.toFixed(d).replace(/^-(?=0(\.0*)?$)/, '').replace('-', '−'), deg = (x, d = 0) => bdi(fx(x, d) + '°');
const loc = () => LANG === 'he' ? 'he-IL' : 'en-GB', nf = (x, d = 0) => bdi(x.toLocaleString(loc(), { maximumFractionDigits: d }));
const fmt = (d, o) => new Intl.DateTimeFormat(loc(), { timeZone: Sky.place.tz, ...o }).format(d);
let H12 = Sky.store.get('h12', false); const hc = () => H12 ? 'h12' : 'h23', hm = d => bdi(fmt(d, { hour: H12 ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: hc() })), hms = d => bdi(fmt(d, { hour: H12 ? 'numeric' : '2-digit', minute: '2-digit', second: '2-digit', hourCycle: hc() }));
/** A time range, earlier hour first in reading order in both languages. */
const span = (a, b) => LANG === 'he' ? `${hm(a)} עד ${hm(b)}` : `${hm(a)}–${hm(b)}`;
const dayKey = d => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' }), dmy = d => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' }), wday = d => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
function rel(d, n = Sky.now()) { const k = dayKey(d); return k === dayKey(n) ? '' : k === dayKey(n + 864e5) ? T('מחר', 'tomorrow') : k === dayKey(n - 864e5) ? T('אתמול', 'yesterday') : fmt(d, { day: 'numeric', month: 'numeric' }); }
const at = d => { const r = rel(d); return (r ? r + ' ' : '') + hm(d); };
function tzShift(ms) { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: Sky.place.tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms)) p[x.type] = +x.value; return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; }
const toInput = ms => new Date(ms + tzShift(ms)).toISOString().slice(0, 16), fromInput = s => { const u = Date.parse(s + ':00Z'); return u - tzShift(u - tzShift(u)); };
const dur = ms => { const m = Math.round(ms / 6e4); return m < 60 ? T(`${m} דק׳`, `${m} min`) : m < 2880 ? T(`${Math.floor(m / 60)} שע׳ ${m % 60 ? 'ו-' + m % 60 + ' דק׳' : ''}`, `${Math.floor(m / 60)} h ${m % 60 ? m % 60 + ' min' : ''}`) : T(`${Math.round(m / 1440)} ימים`, `${Math.round(m / 1440)} days`); };
/** Rough time left. */ const left = ms => ms < 36e5 ? dur(ms) : ms < 1728e5 ? T(`${Math.round(ms / 36e5)} שעות`, `${Math.round(ms / 36e5)} h`) : T(`${Math.round(ms / 864e5)} ימים`, `${Math.round(ms / 864e5)} days`);
/** The Moon as it looks at this phase angle (0 new, 180 full), northern sky. */
const moonIcon = (p, px) => { const k = Math.cos(p * Math.PI / 180), w = p < 180, rx = Math.abs(k) * 9; return `<svg class="mi" viewBox="0 0 20 20" style="width:${px}px;height:${px}px" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#1f2937" stroke="none"/><path d="M10 1A9 9 0 0 ${w ? 1 : 0} 10 19A${rx.toFixed(2)} 9 0 0 ${(k > 0) === w ? 0 : 1} 10 1z" fill="#dfe3ea" stroke="none"/></svg>`; };
const nm = o => esc(Sky.name(o));

let toastT; function toast(m, ms = 4600) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }

const UI = (() => {
  /** Returns to the place that was being read, also when the page fills in a moment later. */
  let turn = 0; let seen = 0; // when the last screen appeared; a page that loads first appears later than the call
  const land = (y, m = seen) => { const s = $('sheet'), t0 = performance.now(), t1 = () => Math.max(t0, seen); let stop = false; const end = () => { stop = true; }; for (const e of ['pointerdown', 'wheel']) s.addEventListener(e, end, { once: true, passive: true }); const f = () => { if (stop || performance.now() - t0 > 2500) return; if (Math.abs(s.scrollTop - y) > 2) s.scrollTop = y; if (Math.abs(s.scrollTop - y) > 2 || seen === m || performance.now() - t1() < 300) requestAnimationFrame(f); }; s.scrollTop = y; if (y > 0) requestAnimationFrame(f); };
  const ROOT = new Set(['home', 'events', 'profile']); const stack = []; let quiet = false, dirn = 1; let cur = null, cleanup = null, redraw = null;
  const B = document.body.classList;
  function show(name, html, o = {}) {
    seen = performance.now(); if (cleanup) { const c = cleanup; cleanup = null; c(); } redraw = o.live || null; cur = name; const s = $('sheet'), f = $('body').cloneNode(false); $('body').replaceWith(f); f.innerHTML = html; f.className = [o.bleed ? 'bleed' : '', !o.bleed && (stack.length > 1 || o.tall && !ROOT.has(name)) ? 'deep' : '', quiet ? '' : dirn < 0 ? 'inb' : 'ina'].join(' '); document.documentElement.style.removeProperty('--tint'); document.documentElement.style.removeProperty('--deep'); $('stT').textContent = o.title || f.querySelector('h1,h2')?.textContent || ''; if (o.tall && !o.bleed) { const on = () => f.isConnected ? $('stick').classList.toggle('on', s.scrollTop > 40) : s.removeEventListener('scroll', on); s.addEventListener('scroll', on, { passive: true }); } $('stA').innerHTML = o.actions || ''; $('stick').classList.toggle('has', !!o.tall); $('stick').classList.remove('on'); // a fresh node drops the last screen's listeners
    s.hidden = false; s.scrollTop = 0; s.classList.toggle('up', !!o.up); s.classList.remove('st'); B.add('panel'); B.toggle('tall', !!o.tall); $('back').hidden = !o.tall || stack.length < 2 && ROOT.has(name); $('back').setAttribute('aria-label', T('חזרה', 'Back')); $('close').hidden = !!o.tall && innerWidth < 820; s.dataset.p = name; const beat = o.live && o.tall && innerWidth < 820 ? setInterval(() => document.hidden || o.live(), 500) : 0; if (beat) o.live(); cleanup = () => { clearInterval(beat); o.close && o.close(); }; nav(); Sky.pause(!!o.tall && innerWidth < 820 && !o.sky); if (o.tall && innerWidth < 820 && typeof wake === 'function') wake(false); return $('body');
  }
  /** Open a screen: fn(...args) must call UI.show. root clears the stack. */
  function go(fn, args = [], root) { if (root) stack.length = 0; const t = stack[stack.length - 1]; if (t) t[2] = $('sheet').scrollTop; stack.push([fn, args, 0]); turn++; dirn = 1; return fn(...args); }
  /** Swap the top screen, for a small sheet that grows into a page. */
  function replace(fn, args = []) { stack.pop(); return go(fn, args); }
  function back() { if (stack.length > 1) { stack.pop(); const [f, a, y] = stack[stack.length - 1]; dirn = -1; const m = seen; f(...a); land(y, m); dirn = 1; return true; } if (cur && !ROOT.has(cur) && document.body.classList.contains('tall') && ['home', 'events', 'profile'].includes(tab)) { window.tab(tab); return true; } if (cur) { close(); return true; } return false; }
  /** Each destination keeps the pages that were open in it. */
  const kept = {}; const stash = () => { const t = stack[stack.length - 1]; if (t && stack.length > 1) { t[2] = $('sheet').scrollTop; kept[tab] = stack.slice(); } else delete kept[tab]; }, restore = k => { const s = kept[k]; delete kept[k]; if (!s) return false; stack.length = 0; stack.push(...s); nav(k); const [f, a, y] = stack[stack.length - 1], m = seen; f(...a); land(y, m); return true; };
  function again() { const s = stack[stack.length - 1]; if (s) { const y = $('sheet').scrollTop; quiet = true; s[0](...s[1]); quiet = false; $('sheet').scrollTop = y; } }
  function close(keep) { if (cleanup) { const c = cleanup; cleanup = null; c(); } stack.length = 0; cur = null; redraw = null; $('sheet').hidden = true; $('stick').classList.remove('has', 'on'); $('body').innerHTML = ''; B.remove('panel', 'tall'); if (!keep) Sky.select(null); Sky.pause(false); nav(); }
  let tab = 'sky'; function nav(t) { root(); if (t) tab = t; const B_ = [...$('bar').querySelectorAll('button')], u = $('bar').querySelector('u'); B_.forEach((b, i) => { b.removeAttribute('aria-current'); if (b.dataset.t === tab) { b.setAttribute('aria-current', 'page'); if (u) u.style.transform = `translateX(${(LANG === 'he' ? 4 - i : i) * 100}%)`; } }); }
  Sky.on('hud', n => redraw && redraw(n));
  /** Full-screen stage over everything (3D views). */
  function stage(build, onClose) { const d = document.createElement('div'); d.className = 'stage'; d.innerHTML = '<div style="position:absolute;inset:0;padding-top:var(--st);padding-bottom:var(--sb)"></div>'; document.body.append(d); Sky.pause(true); const end = () => { if (!d.isConnected) return false; onClose && onClose(); d.remove(); stages.pop(); root(); Sky.pause(B.contains('tall') && innerWidth < 820); return true; }; stages.push(end); root(); build(d.lastChild, end); return end; }
  const stages = [];
  /** A sheet over the screens: back closes it first. */ function over(end) { const f = () => { const i = stages.indexOf(f); if (i >= 0) stages.splice(i, 1); root(); return end(); }; stages.push(f); root(); return f; }
  /** Tells Android when one more "back" would leave the app, so that it can show its own preview of leaving. */ function root() { try { window.Native && Native.atRoot && Native.atRoot(cur === 'home' && stack.length < 2 && !stages.length); } catch { } typeof Update !== 'undefined' && Update.hold(cur, tab); }
  return { stash, restore, show, go, replace, over, get turn() { return turn; }, get over_() { return stages.length; }, get deep() { return stack.length; }, back: () => stages.length ? stages[stages.length - 1]() : back(), again, close, nav, stage, get tab() { return tab; }, get cur() { return cur; }, up(v = true) { $('sheet').classList.toggle('up', v); } };
})();

const list = (rows, cls = '') => `<ul class="list ${cls}">${rows.join('')}</ul>`;
const li = (id, title, sub, right = '', o = {}) => `<li class="${o.cls || ''}"><button data-id="${esc(id)}" class="${o.pic ? 'pic' : ''}">${o.pic || ''}<span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><i class="${o.up ? 'up' : ''}">${right}</i>${o.extra || ''}</button></li>`;
const onList = (el, f) => el.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) f(b.dataset.id, b); });
const dl = rows => `<dl>${rows.filter(Boolean).map(r => `<dt>${r[0]}</dt><dd>${r[1]}${r[2] ? `<small>${r[2]}</small>` : ''}</dd>`).join('')}</dl>`;
const chips = (id, items, on) => `<div class="chips" id="${id}">${items.map(([k, t]) => `<button data-k="${k}" aria-pressed="${k === on}">${t}</button>`).join('')}</div>`;
const onChips = (id, f) => $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; for (const c of $(id).children) c.setAttribute('aria-pressed', c === b); f(b.dataset.k); });
const sw = (id, t, on, sub) => `<label class="sw" for="${id}"><span>${t}${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" id="${id}" ${on ? 'checked' : ''}></label>`;
/** Night strip: dark hours, the window an object can be seen, and now. Time always runs left to right. */
function strip(night, win, now) { const [a, b] = night, X = t => 100 * Core.clamp((t - a) / (b - a), 0, 1); return `<svg class="strip" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><path d="M0 4H100" stroke="#33393c" stroke-width="1.5" stroke-linecap="butt" vector-effect="non-scaling-stroke"/>${win ? `<path d="M${X(win.from).toFixed(1)} 4H${X(win.to).toFixed(1)}" stroke="#eeebe4" stroke-width="5" stroke-linecap="butt" vector-effect="non-scaling-stroke"/>` : ''}${now > a && now < b ? `<path d="M${X(now).toFixed(1)} 0V8" stroke="#ff8264" stroke-width="2" vector-effect="non-scaling-stroke"/>` : ''}</svg>`; }
/** Altitude over 24 hours around the shown time, with the measured skyline. */
function curve(o) {
  const n = Sky.now(), w = Math.max(280, Math.min($('sheet').clientWidth || innerWidth, 760) - 34), y = a => 54 - a * .55; let d = '', h = ''; for (let k = 0; k <= 48; k++) { const l = Core.look(o, n + (k - 24) * 18e5); d += (k ? 'L' : 'M') + (w * k / 48).toFixed(1) + ' ' + y(l.alt).toFixed(1); if (Core.obs.horizon) h += 'L' + (w * k / 48).toFixed(1) + ' ' + y(Core.horizonAt(l.az)).toFixed(1); }
  const lab = [-8, -4, 4, 8].map(q => `<text x="${w / 2 + q * w / 24}" y="90" text-anchor="middle">${fmt(n + q * 36e5, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</text>`).join('');
  return `<svg class="curve" viewBox="0 0 ${w} 92" direction="ltr" role="img" aria-label="${T('גובה מעל האופק לאורך היממה', 'Altitude over the day')}"><defs><clipPath id="cu"><path d="M0 0H${w}V54H0z"/></clipPath><clipPath id="cd"><path d="M0 54H${w}V74H0z"/></clipPath></defs>${h ? `<path d="M0 54${h}L${w} 54z" fill="#23282b" stroke="none"/>` : ''}<path d="M0 54H${w}" stroke="#4a5257" stroke-width="1"/><path d="${d}" clip-path="url(#cu)" stroke="#eeebe4" stroke-width="2"/><path d="${d}" clip-path="url(#cd)" stroke="#5b6468" stroke-width="1.5"/><path d="M${w / 2} 2V74" stroke="#ff8264" stroke-width="1.5"/><text x="${w / 2}" y="90" text-anchor="middle" style="fill:#ff8264">${fmt(n, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</text>${lab}</svg>`;
}
const ACC = { measured: () => T('נמדד', 'measured'), calc: () => T('חושב', 'calculated'), est: () => T('הערכה', 'estimate'), unc: () => T('לא ודאי', 'uncertain') };
