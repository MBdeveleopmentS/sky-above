// What the page may ask of Windows: nothing here reaches files or programs by a name that the page chooses.
const { contextBridge, ipcRenderer: R } = require('electron');
const say = c => (...a) => { R.send(c, ...a); }, ask = c => (...a) => R.sendSync(c, ...a);
contextBridge.exposeInMainWorld('Desk', {
  info: ask('info'), updateState: ask('updateState'), updateCheck: say('updateCheck'), updateDownload: say('updateDownload'), updateLater: say('updateLater'), updateInstall: say('updateInstall'), updateConfig: say('updateConfig'),
  schedule: say('schedule'), canNotify: () => true, notifyPermission: () => { }, bg: ask('bg'), setBg: say('setBg'), setLang: say('setLang'),
  on: f => { R.on('event', (_, name, data) => f(name, data)); }
});
