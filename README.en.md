<p align="center"><a href="https://raw.githubusercontent.com/MBdeveleopmentS/sky-above/updates/sky-above.apk"><img src="docs/media/hero-en.webp" width="100%" alt="Sky Above: a figure on a roof points a phone at star trails around the pole star"></a></p>

<h3 align="center">A personal sky observatory for Android: what is above you now, when, and where to look.</h3>

<p align="center"><a href="https://raw.githubusercontent.com/MBdeveleopmentS/sky-above/updates/sky-above.apk"><img src="docs/media/download-en.png" width="340" alt="Download for Android"></a></p>

<p align="center">No ads · No account · No payment · The map works offline<br>Android 8 and up · Hebrew and English · <a href="README.md">עברית</a></p>

<br>

<img src="docs/media/map-en.webp" width="100%" alt="Point it. Know it. Every light gets a name: star, planet, galaxy, satellite.">

### The sky map
The map turns with the phone and shows what lies in that direction, for your place and time. You can also identify through the camera, or search for an object and be guided to it.

<img src="docs/media/when-en.webp" width="100%" alt="What. When. Where. Eclipses, meteors, the station, with a reminder beforehand.">

### Forecast by the minute
“Rain in 20 minutes, for about half an hour”: the app reads the rain radar around you, works out on the phone where the rain is going, and shows it on a map. Hours and days ahead use the middle value of several models.

### Events and observing
Eclipses, meteor showers, space station passes and meetings of the Moon and planets, calculated for your place. An hourly cloud forecast tells you when tonight is best.

<img src="docs/media/widgets-en.webp" width="100%" alt="Widgets: coming days, rain, tonight, the sky now, the Moon, an encyclopedia, the space station and the next event.">

### On the home screen
Nine widgets, at any size you like, on a dark, white or transparent background. You can also turn on an alert before rain arrives, which works while the app is closed and the screen is off.

<img src="docs/media/deep-en.webp" width="100%" alt="Go deeper. 110 Messier objects, a Moon atlas and a 3D solar system.">

### Up close
Every star, nebula and planet has its own page, with an explanation, a picture and the best time to see it. There is also a Moon atlas, an encyclopedia, an orbit laboratory, an observing journal and sky photography.

<img src="docs/media/share-en.webp" width="100%" alt="Five pictures to share: Saturn, the Orion Nebula, Jupiter, the Moon and Betelgeuse.">

### Share what you found
The Share button turns any object or event into a designed picture with a true fact about it. Five designs, for a story or a post, in Hebrew or English.

## The film, 36 seconds, in Hebrew
<a href="https://github.com/MBdeveleopmentS/sky-above/raw/main/docs/media/film.mp4"><img src="docs/media/film.webp" width="100%" alt="The film, playing without sound"></a>

<p align="center"><a href="https://github.com/MBdeveleopmentS/sky-above/raw/main/docs/media/film.mp4">Download it with the music</a></p>

## How accurate is it?
Automatic tests compare the calculations with reference sources, among them the JPL DE421 ephemeris. These are the largest differences found:

| Compared | Cases | Largest difference |
|---|---:|---:|
| Rise and set, without refraction | 480 | 1.4 seconds |
| Moon's place in the sky | 180 | 10 arcseconds |
| Planets' places in the sky | 1,260 | 20 arcseconds |
| Greatest lunar eclipse | 34 | 19 seconds |
| Start of a satellite pass, against SGP4 | 197 | 0.5 seconds |

For comparison, the Moon is about 1,800 arcseconds wide. [More on accuracy and limits](docs/SCIENTIFIC_ACCURACY.md)

## Install and update
1. Download the [installation file](https://raw.githubusercontent.com/MBdeveleopmentS/sky-above/updates/sky-above.apk) on the phone and open it.
2. Allow the installation from an unknown source, if Android asks.
3. That is all. At every opening the app looks for a new version and asks whether to download it. The download goes on in the background, and then the installation window opens. This can be turned off in Settings.

## Your privacy
Photos and the journal stay on the phone. There is no account, no tracking and no server of ours. The forecast gets a position rounded to about 1 km, and the rain radar one rounded to about 10 km. This happens while the app is closed only if you added a forecast widget or turned rain alerts on. Buildings and terrain around you, only when you ask for them, get one rounded to about 100 m.

## For developers
JavaScript and WebGL 2 without interface libraries or a bundler, inside a small Java shell.

```sh
node --test test/*.test.js      # calculations
android/test/run.sh             # Java that needs no Android
android/build.sh 15 4.3.0       # the APK; android/README.md lists what it needs
windows/build.sh                # the Windows installer, built on Linux
```

[Changelog](CHANGELOG.md) · [Architecture](ARCHITECTURE.md) · [Android](android/README.md) · [Data sources](docs/DATA_SOURCES.md)

## Licence
The code is under [GPL-3.0](LICENSE). Data, photographs, libraries and the fonts keep their own licences, and some photographs have none recorded: [full list](NOTICE.md). Andromeda photograph on this page: LEE ang and HG731GZ, CC BY 3.0. The weather in the screens is sample data. Forecast: Open-Meteo. Rain radar: [RainViewer](https://www.rainviewer.com/).
