# Personal observatory: architecture and contracts

## Audit of v1 (git tag `v1`)
| File | Role |
|---|---|
| index.html, style.css | One full-screen page, Hebrew RTL. Fonts Frank Ruhl Libre (display) + IBM Plex Sans Hebrew |
| content.js | Hebrew names and short guides: `STAR CON BODY JMOON DSO DSO_EXTRA DTYPE CITY` (classic script globals) |
| gfx.js | `Gfx`: WebGL2 renderer. Sky/Milky Way shader, star points, textured spheres, photographs, ground |
| app.js | Everything else in one block scope: time, frames, projection, input, search, cards, sensors. Exposes `window.sky` |
| astronomy.js | Astronomy Engine 2.1.19 (MIT), global `Astronomy`. Validated against NOVAS/JPL to about 1 arcminute |
| data/ | stars.json (8,920 to mag 6.5: `[hip,ra,dec,mag,bv,pc,spect,bayer,flam,con,proper]`, degrees J2000), mid.json (6.5-8.5), t0..t35.json (deep, 60°x30° tiles), packed base64: 8 bytes per star = ra u24, dec u24, mag*16 u8, (bv+.5)*80 u8, little endian |

Missing in v1: refraction, GPS, camera, horizon profile, weather, alerts, journal, satellites, minor bodies, offline package, tests.

## Decisions
* Keep the web code as the single code base. Classic scripts, no bundler, no minifying.
* Two shells: the **claude.ai page** (no GPS, no network, no background work) and an **Android app** (native Java, WebView at `https://sky.app/`, assets bundled, so it works offline). Features are detected at run time and say so when missing. Never fake a reading.
* Android is built by hand with the Ubuntu toolchain in this sandbox: `/usr/lib/android-sdk/platforms/android-23/android.jar`, javac `--release 8`, `dalvik-exchange` (dx), `aapt`, `zipalign`, `apksigner`. No Gradle, no AndroidX. APIs newer than 23 go through reflection or literal constants.
* Positions come only from Astronomy Engine or the catalogues. The assistant is rule-based on computed positions, no language model.

## Style
Hebrew UI text, natural and short. Palette in style.css (`--bg --ink --dim --panel --line --acc`). No emoji, no gradients for decoration, min 13px text, 44px targets.

## Native bridge contract (`window.Native`, Android only)
Calls are synchronous strings/numbers; results that take time arrive as `window.__native(name, object)`.
* `info()` -> JSON `{sdk,model,version,sensors:{rotation,gyro,mag,light,pressure},cameras:[{id,facing:"back"|"front",focal,sensorW,sensorH,pixelW,pixelH,hfov,vfov,isoMin,isoMax,expMinNs,expMaxNs,manual,raw,minFocus,orientation}]}` (hfov along the long sensor side, degrees)
* `startSensors(hz)`, `stopSensors()` -> events `pose {q:[x,y,z,w],acc:0..3,err:headingErrorDegrees|-1}` (Android TYPE_ROTATION_VECTOR: device to east/magnetic-north/up), `env {lux?,hPa?}`
* `requestLocation()` -> `location {lat,lon,alt,acc,time}` or `{error}`
* `declination(lat,lon,altMeters)` -> degrees
* `capture(json)` with `{id,camera,frames,iso,expNs,focus:"inf"|"auto"|diopters,raw,intervalMs,ev,delayMs}` (iso/expNs null = auto) -> `capture {id,state:"opened"|"frame"|"done"|"error",i,n,url,dng,iso,expNs,focal,w,h,time,rotation,message}`. JPEG files at `https://sky.app/files/<name>`. `cancelCapture()`
* `schedule(json)` replaces every pending alert with `[{id,at,title,body}]`; survives reboot. `notifyPermission()` -> event `perm {name:"notify",granted}`; `canNotify()` boolean
* `http(id,url)` -> `http {id,status,body}`; hosts limited to api.open-meteo.com, celestrak.org, ssd-api.jpl.nasa.gov, nova.astrometry.net
* `brightness(v)` (-1 = system), `keepOn(bool)`, `saveToGallery(name)`, `saveExport(name,mime,base64)`, `shareExport(name,mime,base64)`, `deleteFile(name)`, `vibrate(ms)`
* The hardware back button runs `window.__back && window.__back()`; if that is not `true` the app leaves.

## Vision contract (`vision.js`, no DOM, usable in a worker, in the page and in Node)
`Vision.detect(img{data:Uint8ClampedArray RGBA,width,height}, opts)` -> `{stars:[{x,y,flux,peak,fwhm,elong,angle}],background,noise,hot,diag:{blur,elong,cloudy,bright,saturated,n}}`
`new Vision.Solver(Float32Array x,y,z,mag,... sorted by mag)`; `.solve(stars,w,h,{fov?,fovRange?,dir?:[x,y,z],dirErr?})` -> `{ok,pose:{R:3x3 J2000->camera,f,cx,cy,k1},fov,ra,dec,roll,matches:[{star,cat,dx,dy}],rms,confidence,falseProb,reason}`
Camera frame: x right in image, y down, z forward. Pixel = c + f*(x/z,y/z)*(1+k1*r2). `Vision.project(pose,v)`, `Vision.unproject(pose,x,y)`.
`Vision.stack(frames,{mode:"mean"|"sigma"|"trails",dark?})`, `Vision.enhance(img,{gradient,denoise,stretch,hot,balance})`, `Vision.panorama([{img,pose}],opts)`.
`vision-worker.js`: wraps these by `postMessage({id,fn,args})` -> `{id,ok,result|error,progress?}`.

## Explorer contract (`explore3d.js`)
`Explore3D.open(container,{now:()=>ms,onPick:(id)=>void})`, `.close()`. Own canvas and WebGL2 context, released on close.

## Knowledge data (`data/k/*.json`, built by `tools/build_knowledge.py`), each file `{source,license,retrieved,...}`

## File ownership while agents work in parallel
android/** Android agent. vision.js, vision-worker.js, test/vision* vision agent. explore3d.js explorer agent. tools/build_knowledge.py, data/k/**, facts.js knowledge agent. Everything else: main agent. Nobody but the main agent commits.

## Extension (sections 29-59): one source of truth
`core.js` (main agent) holds the observer state and is the only place that turns a body or star into altitude, magnitude, visibility and events. UI modules ask it; they never compute positions themselves. Exceptions with their own physics, called by core: `orbit.js` (SGP4 satellites, Kepler small bodies) and `vision.js`.

## Orbit contract (`orbit.js`, no DOM; browser global `Orbit`, Node `module.exports`; global `Astronomy` expected)
* `Orbit.parseTLE(text)` -> `[{name,norad,intl,l1,l2,epoch(ms),ok}]` (checksum verified, bad entries ok:false), `Orbit.parseOMM(json)` same shape
* `Orbit.state(sat,ms)` -> `{teme:[km],vel:[km/s],lat,lon,alt(km),speed,period(min),err}`
* `Orbit.look(sat,ms,obs{lat,lon,alt(m)})` -> `{az,alt,range,rate,enu:[e,n,u],j2000:[x,y,z] topocentric unit,sun:0..1 (penumbra aware),phase,mag}`
* `Orbit.passes(sat,obs,t0,t1,{minAlt=10,horizon:(az)=>deg,stdMag})` -> `[{kind:"visible"|"daylight"|"shadow",rise:{t,az},peak:{t,az,alt,range},set:{t,az},lit:[{t0,t1,az0,alt0,az1,alt1}],enterShadow,exitShadow,mag,sunAlt}]`
* `Orbit.track(sat,t0,t1,step)` -> `[{t,lat,lon,alt}]`, `Orbit.footprint(alt)` -> degrees, `Orbit.reliability(sat,ms)` -> `{days,level:"high"|"approx"|"poor"|"invalid",text}` (Hebrew text)
* `Orbit.minor(el,ms)` -> `{helio:[AU ecliptic J2000],j2000:[x,y,z] geocentric AU (light-time corrected),r,delta,phase,mag,elong,tail:[unit antisolar J2000]}`, el `{name,e,q,i,node,peri,tp(JD TT) | a,M,epoch, H,G | M1,k1}`

Explorer also provides `Earth3D.open(container,{now,obs,sats:()=>[...],onPick})` and `.close()`: Earth with real sunlight, terminator, ground track, footprint.
File ownership additions: orbit.js, test/orbit*, test/bench* belong to the orbit agent.

## Product rules (sections 60-82)
* Primary navigation: Sky, Tonight, Camera, Events, Journal. Search is global. Everything else opens in context. The app opens on the sky.
* Two languages. `i18n.js` defines `LANG` ("he"|"en"), `T(he,en)` returning the right string, `document.dir`. Every user-facing string goes through `T`. The sky, compass, orbits and coordinates are never mirrored.
* Accuracy words, never invented percentages: measured / calculated / estimated / uncertain / no data.
* Visual: one near-black ground, warm off-white text, one accent, hairlines instead of cards, tabular numerals, radius 0 or 12, motion only to explain a change. Red mode covers every screen.
* brand/ holds the icon masters (main agent). Release output goes to release/ (outside git: ignored).
