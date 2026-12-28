// Two languages, one switch. Geometry (sky, compass, orbits) is never mirrored.
var LANG = (() => { try { return JSON.parse(localStorage.getItem('sky.lang')) || 'he'; } catch { return 'he'; } })();
var T = (he, en) => LANG === 'he' ? he : en;
if (typeof document !== 'undefined') { document.documentElement.lang = LANG; document.documentElement.dir = LANG === 'he' ? 'rtl' : 'ltr'; }
function setLang(l) { try { localStorage.setItem('sky.lang', JSON.stringify(l)); } catch { } location.reload(); }
