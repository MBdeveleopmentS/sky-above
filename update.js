// New versions of the app that comes from GitHub. Android looks, downloads and installs (Updates.java, UpdateService.java); this file asks the user and tells what is going on.
const Update = (() => {
  const st = () => natJson('updateState', { on: false }); const asked = {}; let opened = null;
  const mb = s => bdi(Math.max(1, Math.round((s.size || 33e6) / 1048576)) + ' MB');
  /** What stands under "Updates" in About. */
  const line = s => ({ checking: T('בודק אם יש גרסה חדשה', 'Looking for a new version'), current: T('הגרסה הכי חדשה מותקנת', 'You have the latest version'), available: T(`גרסה ${bdi(s.version)} זמינה. לחץ כדי להוריד`, `Version ${s.version} is available. Tap to download`), downloading: T(`מוריד את גרסה ${bdi(s.version)}, ${bdi(s.percent + '%')}`, `Downloading version ${s.version}, ${s.percent}%`), ready: T(`גרסה ${bdi(s.version)} מוכנה. לחץ כדי להתקין`, `Version ${s.version} is ready. Tap to install`), failed: s.percent > 0 ? T('ההורדה נעצרה. לחץ כדי להמשיך', 'The download stopped. Tap to go on') : T('הבדיקה לא הצליחה. לחץ כדי לנסות שוב', 'The check did not succeed. Tap to try again') }[s.state] || T('לחץ כדי לבדוק', 'Tap to check'));
  const tap = () => { const s = st(); s.state === 'ready' ? (window.Native || Desk).updateInstall() : s.state === 'available' ? offer(s) : s.state === 'downloading' ? toast(T('ההורדה ממשיכה גם אם תצא מהאפליקציה.', 'The download goes on even if you leave the app.')) : (window.Native || Desk).updateCheck(); };
  /** The question: a sheet from the bottom, with what is new. Closing it in any other way means "not now". */
  function offer(s) {
    if (opened) return; let yes = false, N = []; try { N = JSON.parse(s.notes || '{}')[LANG] || []; } catch { }
    opened = overSheet(`<h2>${T(`גרסה ${bdi(s.version)} זמינה`, `Version ${s.version} is available`)}</h2>${N.length ? `<ul class="new">${N.slice(0, 6).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<p>${T(`ההורדה (${mb(s)}) ${DESK ? 'רצה ברקע. בסוף האפליקציה תיסגר לרגע ותיפתח בגרסה החדשה.' : 'תמשיך ברקע גם אם תצא מהאפליקציה.'}`, `The download (${mb(s)}) ${DESK ? 'runs in the background. At the end the app closes for a moment and opens in the new version.' : 'goes on in the background even if you leave the app.'}`)}${s.metered ? ' ' + T('אתה לא מחובר ל-Wi-Fi, אז היא תשתמש בחבילת הגלישה.', 'You are not on Wi-Fi, so it will use mobile data.') : ''}</p><div class="ask"><button class="btn" data-u="no">${T('לא עכשיו', 'Not now')}</button><button class="btn pri" data-u="yes">${T('הורד', 'Download')}</button></div>`, (e, drop) => { e.querySelector('[data-u=no]').onclick = drop; e.querySelector('[data-u=yes]').onclick = () => { yes = true; drop(); (window.Native || Desk).updateDownload(); toast(DESK ? T('מוריד ברקע. אפשר להמשיך להשתמש.', 'Downloading in the background. Keep using the app.') : T('מוריד ברקע. אפשר להמשיך להשתמש או לצאת.', 'Downloading in the background. Keep using the app or leave it.'), 6000); }; }, () => { opened = null; if (!yes) (window.Native || Desk).updateLater(); });
  }
  /** Not over the opening, a sheet, the camera, or something being written or measured. */
  const READ = /^(home|events|event|profile|object|peek|weather|tonight|settings|set-|credits|policy|ency|planets|alerts|journal|entrypage)/;
  const calm = () => !Motion.opening && !UI.over_ && !document.hidden && (UI.cur ? READ.test(UI.cur) : UI.tab === 'sky');
  function whenCalm(f, n = 0) { if (calm()) f(); else if (n < 1200) setTimeout(() => whenCalm(f, n + 1), 500); }
  function on(d) {
    const s = { ...st(), ...d }; const b = document.querySelector('[data-r=upd] small'); if (b) b.innerHTML = line(s);
    if (d.state === 'notInstalled') return toast(T('העדכון לא הותקן. אפשר לנסות שוב ב"על האפליקציה".', 'The update was not installed. You can try again under “About”.'), 7000);
    if (d.state === 'available') { const key = 'a' + s.version; if (d.byHand) return offer(s); if (s.ask && !asked[key]) { asked[key] = 1; whenCalm(() => { const n = st(); if (n.state === 'available') offer(n); }); } return; }
    if (d.state !== 'ready' || !s.ask || asked['r' + s.version]) return; asked['r' + s.version] = 1;
    whenCalm(() => { if (st().state !== 'ready') return; toast(T(`גרסה ${s.version} ירדה. ${DESK ? 'מתקין ופותח מחדש.' : 'אחרי ההתקנה פותחים את האפליקציה שוב.'}`, `Version ${s.version} was downloaded. ${DESK ? 'Installing and opening again.' : 'After installing, open the app again.'}`), 9000); (window.Native || Desk).updateInstall(); });
  }
  /** Rows for About; none in a browser or in the Google Play version. */
  function rows() {
    const s = st(); if (!s.on) return [];
    return [{ id: 'upd', t: T('עדכונים', 'Updates'), v: line(s), act: true, tap }, { id: 'upA', t: T('לבדוק אם יש גרסה חדשה', 'Look for new versions'), s: T('בכל פתיחה. ההורדה מתחילה רק אחרי שתאשר', 'At every opening. Nothing is downloaded until you say yes'), on: s.auto, f: v => { (window.Native || Desk).updateConfig(v, st().wifi); UI.again(); } }, !DESK && { id: 'upW', t: T('עדכונים רק ב-Wi-Fi', 'Updates only on Wi-Fi'), s: T(`לא לשאול ולא להוריד בחבילת הגלישה. כל עדכון הוא כ-${mb(s)}`, `No question and no download on mobile data. Each update is about ${mb(s)}`), on: s.wifi, off: !s.auto, f: v => (window.Native || Desk).updateConfig(st().auto, v) }].filter(Boolean);
  }
  return { on, rows, st };
})();
