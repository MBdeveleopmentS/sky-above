// New versions of the app that comes from GitHub. Android downloads and installs (Updates.java); this file only tells the user, once, in plain words.
const Update = (() => {
  const st = () => natJson('updateState', { on: false }); let asked = 0;
  /** What stands under "Updates" in About. */
  const line = s => ({ checking: T('בודק אם יש גרסה חדשה', 'Looking for a new version'), current: T('הגרסה הכי חדשה מותקנת', 'You have the latest version'), waiting: T(`גרסה ${bdi(s.version)} תרד כשיהיה Wi-Fi`, `Version ${s.version} will download on Wi-Fi`), downloading: T(`מוריד את גרסה ${bdi(s.version)}, ${bdi(s.percent + '%')}`, `Downloading version ${s.version}, ${s.percent}%`), ready: T(`גרסה ${bdi(s.version)} מוכנה. לחץ כדי להתקין`, `Version ${s.version} is ready. Tap to install`), failed: T('הבדיקה לא הצליחה. לחץ כדי לנסות שוב', 'The check did not succeed. Tap to try again') }[s.state] || T('לחץ כדי לבדוק', 'Tap to check'));
  const tap = () => { st().state === 'ready' ? Native.updateInstall() : Native.updateCheck(); };
  /** Not over the opening, a sheet, the camera, or something being written or measured. */
  const READ = /^(home|events|event|profile|object|peek|weather|tonight|settings|set-|credits|policy|ency|planets|alerts|journal|entrypage)/;
  const calm = () => !Motion.opening && !UI.over_ && !document.hidden && (UI.cur ? READ.test(UI.cur) : UI.tab === 'sky');
  function whenCalm(f, n = 0) { if (calm()) f(); else if (n < 1200) setTimeout(() => whenCalm(f, n + 1), 500); }
  function on(d) {
    const s = { ...st(), ...d }; const b = document.querySelector('[data-r=upd] small'); if (b) b.innerHTML = line(s);
    if (d.state === 'notInstalled') return toast(T('העדכון לא הותקן. אפשר לנסות שוב ב"על האפליקציה".', 'The update was not installed. You can try again under “About”.'), 7000);
    if (d.state !== 'ready') return;
    if (s.ask && !asked++) whenCalm(() => { if (st().state !== 'ready') return; toast(T(`גרסה ${s.version} ירדה. אחרי ההתקנה פותחים את האפליקציה שוב.`, `Version ${s.version} was downloaded. After installing, open the app again.`), 9000); Native.updateInstall(); });
  }
  /** Rows for About; none in a browser or in the Google Play version. */
  function rows() {
    const s = st(); if (!s.on) return [];
    return [{ id: 'upd', t: T('עדכונים', 'Updates'), v: line(s), act: true, tap }, { id: 'upA', t: T('עדכון אוטומטי', 'Automatic updates'), s: T('בודק בכל פתיחה, מוריד מיד ופותח את חלון ההתקנה', 'Looks at every opening, downloads at once and opens the installation window'), on: s.auto, f: v => { Native.updateConfig(v, st().wifi); UI.again(); } }, { id: 'upW', t: T('הורדה רק ב-Wi-Fi', 'Download only on Wi-Fi'), s: T('כל עדכון הוא כ-31MB', 'Each update is about 31 MB'), on: s.wifi, off: !s.auto, f: v => Native.updateConfig(st().auto, v) }];
  }
  return { on, rows, st };
})();
