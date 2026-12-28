// New versions of the app that comes from GitHub. Android downloads and installs (Updates.java); this file only tells the user, once, in plain words.
const Update = (() => {
  const st = () => natJson('updateState', { on: false }); let told = 0, asked = 0;
  const notes = s => { try { const n = typeof s.notes === 'string' ? JSON.parse(s.notes) : s.notes; return (n && (n[LANG] || n.en) || []).slice(0, 6); } catch { return []; } };
  /** What stands under "Updates" in About. */
  const line = s => ({ checking: T('בודק אם יש גרסה חדשה', 'Looking for a new version'), current: T('הגרסה הכי חדשה מותקנת', 'You have the latest version'), waiting: T(`גרסה ${bdi(s.version)} תרד כשיהיה Wi-Fi`, `Version ${s.version} will download on Wi-Fi`), downloading: T(`מוריד את גרסה ${bdi(s.version)}, ${bdi(s.percent + '%')}`, `Downloading version ${s.version}, ${s.percent}%`), ready: T(`גרסה ${bdi(s.version)} מוכנה. לחץ כדי להתקין`, `Version ${s.version} is ready. Tap to install`), failed: T('הבדיקה לא הצליחה. לחץ כדי לנסות שוב', 'The check did not succeed. Tap to try again') }[s.state] || T('לחץ כדי לבדוק', 'Tap to check'));
  const tap = () => { const s = st(); s.state === 'ready' ? ask(s) : Native.updateCheck(); };
  function ask(s) {
    const L = notes(s);
    overSheet(`<h2>${T(`גרסה ${bdi(s.version)} מוכנה`, `Version ${s.version} is ready`)}</h2>${L.length ? `<ul class="nw">${L.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<p>${T('אנדרואיד יבקש ממך לאשר. היומן, התמונות וההגדרות נשארים.', 'Android will ask you to confirm. Your journal, photos and settings stay.')}</p><div class="ask"><button class="btn keepit">${T('אחר כך', 'Later')}</button><button class="btn yes">${T('התקן', 'Install')}</button></div>`, (d, drop) => { d.querySelector('.keepit').onclick = drop; d.querySelector('.yes').onclick = () => { drop(); Native.updateInstall(); }; });
  }
  /** Not over the opening, the first question about the place, the camera or a sheet. */
  const calm = () => !Motion.opening && !UI.over_ && ['home', 'events', 'profile'].includes(UI.cur) && !document.hidden;
  function whenCalm(f, n = 0) { if (calm()) f(); else if (n < 150) setTimeout(() => whenCalm(f, n + 1), 2000); }
  function on(d) {
    const s = { ...st(), ...d }; const b = document.querySelector('[data-r=upd] small'); if (b) b.innerHTML = line(s);
    if (d.state === 'notInstalled') return toast(T('העדכון לא הותקן. אפשר לנסות שוב ב"על האפליקציה".', 'The update was not installed. You can try again under “About”.'), 7000);
    if (d.state !== 'ready') return;
    if (s.ask) { if (!asked++) whenCalm(() => { const n = st(); if (n.state === 'ready') ask(n); }); } else if (!told++) whenCalm(() => toast(T(`גרסה ${s.version} ירדה, ותותקן אחרי שתצא מהאפליקציה.`, `Version ${s.version} was downloaded and will install after you leave the app.`), 6000));
  }
  /** Rows for About; none in a browser or in the Google Play version. */
  function rows() {
    const s = st(); if (!s.on) return [];
    return [{ id: 'upd', t: T('עדכונים', 'Updates'), v: line(s), act: true, tap }, { id: 'upA', t: T('עדכון אוטומטי', 'Automatic updates'), s: T('בודק בכל פתיחה ומוריד מיד. באנדרואיד 12 ומעלה, ההתקנה נעשית אחרי שיוצאים', 'Looks at every opening and downloads at once. On Android 12 and up it installs after you leave'), on: s.auto, f: v => { Native.updateConfig(v, st().wifi); UI.again(); } }, { id: 'upW', t: T('הורדה רק ב-Wi-Fi', 'Download only on Wi-Fi'), s: T('כל עדכון הוא כ-31MB', 'Each update is about 31 MB'), on: s.wifi, off: !s.auto, f: v => Native.updateConfig(st().auto, v) }];
  }
  /** A quiet installation closes the app, so not while something is being written, photographed or measured. */
  const READ = /^(home|events|event|profile|object|peek|weather|tonight|settings|set-|credits|policy|ency|planets|alerts|journal|entrypage)/;
  const hold = (cur, tab) => { try { window.Native && Native.updateHold && Native.updateHold(!(cur ? READ.test(cur) : tab === 'sky')); } catch { } };
  return { on, rows, hold, st };
})();
