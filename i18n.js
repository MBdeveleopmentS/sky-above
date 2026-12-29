// Two languages, one switch. Geometry (sky, compass, orbits) is never mirrored.
var LANG = (() => { try { return JSON.parse(localStorage.getItem('sky.lang')) || 'he'; } catch { return 'he'; } })();
var DESK = typeof window !== 'undefined' && !!window.Desk; // the Windows app (windows/)
var T = (he, en) => LANG === 'he' ? he : en;
if (DESK) T = (he, en) => { const s = LANG === 'he' ? he : en; return typeof s !== 'string' ? s : LANG === 'he' ? s.includes('טלפון') ? s.replace(/טלפון/g, 'מחשב') : s : /phone/i.test(s) ? s.replace(/\bphone/g, 'computer').replace(/\bPhone/g, 'Computer') : s; };
if (typeof document !== 'undefined') { document.documentElement.lang = LANG; document.documentElement.dir = LANG === 'he' ? 'rtl' : 'ltr'; }
function setLang(l) { try { localStorage.setItem('sky.lang', JSON.stringify(l)); } catch { } location.reload(); }
