# Android app

Plain Java, no AndroidX, no native libraries. One activity with a WebView that serves the packaged web app at `https://sky.app/`.
Package `app.sky.observatory` (debug: `app.sky.observatory.debug`), minSdk 26, targetSdk 36.

## Build
```
android/build.sh [versionCode] [versionName]     # e.g. android/build.sh 7
android/test/run.sh                              # tests of the helpers that need no Android
```
Needs the Ubuntu packages for `javac`, `aapt2`, `dalvik-exchange`, `zipalign`, `apksigner` and two platform jars: API 36 for the code (`SKY_JAR`) and API 33 for the resource
attributes (`SKY_RES`), because this `aapt2` cannot read the resource tables of API 34 and later. No attribute newer than 33 is used.

Two editions come out of one source, into `release/` (ignored by git):

| Edition | Files | Updates |
|---|---|---|
| direct | `observatory-release.apk`, `observatory-debug.apk` (debuggable, `chrome://inspect` works) | by itself, from the GitHub project named in `android/REPO` |
| play | `observatory-play.aab`, `observatory-play.apk` | by Google Play only. Play does not allow an app to update itself, so the code and its permissions are not in it |

The build stops if `index.html` names a script or image that does not exist. `ALLOW_INCOMPLETE=1` turns that into a warning; do not ship such a build.

**Signing key.** The first build creates `~/sky-build/keys/sky.jks` (alias `sky`) and its password in `sky.pass`, readable by the owner only.
Both are outside the repository. Back them up: without them a new version cannot be installed over the old one. `SKY_KEYS=<folder>` uses another place.
The debug APK is signed with the same key.

**Android Studio.** `settings.gradle`, `build.gradle` and `app/build.gradle` describe the same sources (AGP 8.11.1, Gradle 8.13, JDK 17, compileSdk 36; `SKY_KEYS` for signing).
This project has **never been built here**, because Google's Maven repository is blocked. The wrapper jar and scripts are not included;
Android Studio uses the pinned Gradle version, or run `gradle wrapper` once.

## Install
Copy `observatory-release.apk` to the phone, open it, allow "install unknown apps" for the app that opened it. Or `adb install -r observatory-release.apk`.
Each update needs a higher versionCode.

## Updates (direct edition)
Code: `app/src/direct/java`. At every opening the app reads `update.json` from the `updates` branch, and the page asks whether to download a newer version. After a yes, `UpdateService` downloads it as a foreground service, so leaving the app or battery saving does not stop it, and a lost connection is tried again for an hour. It checks the size, the SHA-256, the package name,
the version and the signing certificate; Android checks the certificate again. An interrupted download goes on from where it stopped. Then Android's installation window opens.
It waits while something is being written, photographed or measured, and someone who declines is not asked again about that version for a day. Publishing a version: `tools/release.sh`.
If you fork the project, change `android/REPO` and sign with your own key.

## Widgets and rain alerts
The page works out two weeks ahead (`widgets.js`) and hands them to Android, which keeps them in a file. `Faces.java` draws all nine widgets through `Pen`, without Android classes, so `tools/build_widget_previews.sh` draws the same pictures
on a computer: the previews in the phone's widget list, and every kind in 16 sizes at several hours. `Feeds.java` fetches the forecast and the radar while the app is closed, only for a widget that shows them or for the rain alert.
`Nowcast.java` is `nowcast.js` in Java, and `Fuse.java` is `fuse` of `screens.js`. When the page has a forecast or a look at the radar, it hands the same numbers over (`widgetFeed`). `RainRule.java` decides when to look (every 10 to 60 minutes, by the distance of the nearest rain) and what deserves an alert; `RainWatch.java` does it with inexact alarms.

## Permissions
Asked at the moment of use; the app works without any of them.

| Permission | Why |
|---|---|
| CAMERA | live view behind the sky map, and sky photos |
| ACCESS_FINE / COARSE_LOCATION | your place on Earth sets the sky. Only while the app is on screen. Approximate is enough |
| POST_NOTIFICATIONS (13+) | alerts you schedule |
| WRITE_EXTERNAL_STORAGE (8 and 9 only) | saving to Pictures and Downloads |
| INTERNET, ACCESS_NETWORK_STATE | weather, satellite orbits, solar activity, articles |
| REQUEST_INSTALL_PACKAGES (direct edition only) | installing the app's own updates |
| FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, WAKE_LOCK (direct edition only) | downloading an update that the user approved |
| RECEIVE_BOOT_COMPLETED, VIBRATE | alerts survive a restart; short vibration |

No exact-alarm, microphone, background location or media-reading permission.

## Bridge: additions and interpretation
Everything in ARCHITECTURE.md is implemented. In addition:
* `info().insets` is `{top,bottom,left,right}` in CSS px; event `insets` with the same fields when it changes. The page also receives `env(safe-area-inset-*)`: use one of the two.
* `info().cameras`: `pixelW/H` is the largest JPEG, and `sensorW/H`, `hfov`, `vfov` describe exactly the part of the sensor in it, so `f_px = pixelW * focal / sensorW` holds. Unknown values are null.
* `pose` also has `rot`, the display rotation. `acc` and `err` are what the phone claims; many phones claim 3 near metal.
* Between `startSensors` and `stopSensors` the screen orientation is locked, so it cannot flip while pointing overhead.
* `location` may arrive several times per request; the last has `final:true`. `source` is `gps`, `network`, `fused` or `last`. `alt` is above the WGS84 ellipsoid (about 20 m more than sea level in Israel).
* Errors carry a stable `error` code and a `message` in the chosen language. `setLang("he"|"en")` chooses it; otherwise the phone's language decides.
* `capture`: `i` counts from 1. JPEGs are upright for the phone held in its natural position (image x = device x, image up = device y on the back camera), whatever way it is turned. `w`,`h` are after that rotation. `time` is the start of the exposure.
  If only one of `iso`/`expNs` is given, the other follows from the light meter. `intervalMs` runs from start to start; 0 means as close together as possible.
  Extra frame fields: `focus` (`inf|manual|auto|fixed`, what was really used) and `focusD` in dioptres. Cancelling ends with `done` and `cancelled:true`. One capture at a time.
* `saveToGallery`, `saveExport`, `shareExport` report through event `saved {op,name,ok,error,message}`. For `share`, `ok` means that the share sheet opened.
  `saveExport` puts pictures in Pictures/Sky Above (gallery) and everything else in Download/Sky Above.
* `trim {level}` comes only on a real memory shortage, not each time the app is hidden.
* `schedule` returns the number of pending alerts, or -1. `http` ids come back as strings; a failure has `status:0`. Only GET.
* `tts {ok,state:"start"|"done"|"error",message}`. `raw()` starts its sensors at the first call and stops them five seconds after the last, so the first answer has nulls.
* `systemInfo().usedMb` is the app process only; Android does not tell about the WebView's renderer.
* Links: `link {url}` is repeated until the page defines `window.__native`, for up to 30 seconds.
* Pages get a Content-Security-Policy: scripts only from the package, inline or `blob:`. No `eval`, no scripts from the network.

**Alerts are not exact.** Without the exact-alarm permission Android may delay them. The app approaches each alert with several wake-ups; expect up to about ten minutes late in deep sleep,
and some makers' battery savers delay or drop more. Set satellite alerts with that much lead. A force-stopped app gets no alerts until it is opened.

## Tested, and not
Version 3.1.1 ran on one Samsung phone. Later versions were tested in Chrome with an invented Android bridge, on a JVM, and with `apksigner`, `aapt2` and bundletool. Not tested: other phones, an emulator, lint, a Gradle build.
On Android 12+ device-to-device transfer may still copy app data; `allowBackup=false` does not cover it.
