# Data
Each file in `data/k/` holds its own `source`, `license` and `retrieved`. The app lists credits in Settings.

| Data | Source | Used |
|---|---|---|
| Stars | HYG, AT-HYG (CC BY-SA 4.0) | bundled |
| Sun, Moon, planets | Astronomy Engine (MIT) | calculated |
| Constellation lines | d3-celestial | bundled |
| Milky Way, photographs, maps | see Settings and the head of `explore3d.js` | bundled |
| Satellite orbits | CelesTrak | downloaded |
| Rain radar, last two hours | RainViewer; free for personal, educational and small community use, with credit | downloaded, position rounded to 0.1° |
| Five models for rain, cloud and temperature (ECMWF, ICON, GFS, Météo-France, UK Met Office) | Open-Meteo (CC BY 4.0) | downloaded |
| Weather, elevation (Copernicus 90 m) | Open-Meteo (CC BY 4.0) | downloaded |
| Buildings | OpenStreetMap through Overpass (ODbL) | downloaded on request |
| Articles | Wikipedia, Hebrew and English (CC BY-SA 4.0) | downloaded when a page is opened |
| Pictures | Wikimedia Commons, NASA Image Library | downloaded when a page is opened |
| Icons, font | Phosphor (MIT), Assistant (OFL) | bundled |
| Comets | JPL SBDB | downloaded |
| Space weather | NOAA SWPC | downloaded |
| Station and Moon ground models | `blender/build_assets.py`, made for this app | bundled |

No service needs a key or payment. What leaves the phone: position rounded to about 1 km for weather, and to about 100 m for
buildings and terrain, only when the user asks for them. The name of an opened object goes to Wikipedia and NASA; this can be turned off. Photos, the journal and the balcony layout are never sent.
