# Third-party material

The program is under the GNU General Public License, version 3 (`LICENSE`). The following parts belong to others and keep their own terms.

## Code
| Part | Author | Licence |
|---|---|---|
| `astronomy.js`, Astronomy Engine | Don Cross | MIT, text in the file |
| `vendor/satellite.min.js`, satellite.js | Shashwat Kandadai and others | MIT, text in the file |
| `vendor/qrcode.min.js`, qrcode-generator | Kazuhiko Arase | MIT, `vendor/licenses/qrcode-generator.txt` |
| `icons.js`, Phosphor Icons | Phosphor Icons | MIT, `vendor/licenses/phosphor.txt` |

## Data
| Part | Source | Licence |
|---|---|---|
| Stars (`data/stars.json`, `mid.json`, `t*.json`) | HYG and AT-HYG, David Nash | CC BY-SA 4.0 |
| Constellation lines and borders | d3-celestial, Olaf Frohn | BSD-3-Clause, `vendor/licenses/d3-celestial.txt` |
| Exoplanets, meteor showers, pulsars, supernovae, variable stars, Moon sites, some minor bodies, satellite names (`data/k/`) | Stellarium | GPL-2.0-or-later, `vendor/licenses/GPL-2.0.txt` |
| Weather | Open-Meteo, at run time | CC BY 4.0 |
| Rain radar | RainViewer, at run time | free for personal, educational and small community use, with credit |
| Coastline (`data/coast.json`) | Natural Earth | public domain |
| Nebulae and galaxies (`data/k/ngc.json`) | OpenNGC, Mattia Verga | CC BY-SA 4.0 |

Every file in `data/k/` names its source and licence in its own `source` and `license` fields. The data was selected, converted and shortened for this app.

## Pictures and font
| Part | Source | Licence |
|---|---|---|
| Milky Way | Axel Mellinger, through Stellarium | may be modified and redistributed with credit to the original (Stellarium, CREDITS 4.4) |
| Moon and Sun | LROC, SDO HMI, Ruslan Kabatsayev | CC BY-SA 4.0 |
| Jupiter (`img/h/`) | Askaniy Anpilogov, from pictures of NASA, JPL-Caltech, SSI, SwRI, MSSS, ASI, INAF, JIRAM and Björn Jónsson, through CelestiaContent; colours adjusted | CC BY 3.0 |
| Saturn (`img/h/`) | Askaniy Anpilogov, from pictures of NASA, JPL-Caltech and Björn Jónsson, through CelestiaContent; colours adjusted | CC BY 3.0 |
| Neptune (`img/h/`) | ItzImcool, from pictures of NASA and JPL, through CelestiaContent; colours adjusted | CC BY 4.0 |
| Io (`img/h/`) | ItzImcool, from pictures of NASA, JPL-Caltech, ASI, USGS, SwRI, MSSS, G. Eichstädt, J. Perry, J. Rogers and AstroChara, through CelestiaContent; colours adjusted | CC BY 4.0 |
| Mars (`img/h/`) | NASA 3D Resources; colours adjusted | free of copyright |
| Other planets | James Hastings-Trew, Oleg Pluton, NASA/JPL, through Stellarium | as given there |
| Vesta | USGS, coloured by RVS | public domain |
| Earth | NASA Blue Marble and Black Marble, Natural Earth | public domain |
| Galilean moons, Pluto | Oleg Pluton, Kexitt, John van Vliet, RVS | CC BY 4.0, CC BY-SA |
| Nebulae, clusters, galaxies | the photographers in `data/credits.json`, through Stellarium | per picture, in the same file |
| `fonts/` | Assistant | SIL Open Font License 1.1, `fonts/OFL-assistant.txt` |

**Pictures without a recorded licence.** For a few photographers `data/credits.json` has a credit and an empty licence: Plover Hill Observatory, Stephane Dumont, Trevor Gerdes,
Maxime Spano and the Digitized Sky Survey (M39), 19 pictures in all. They came with Stellarium. The GPL of this project does not cover them, and nothing here gives you rights in them.
The Google Play edition is built without them (`android/play_www.py`), and the share pictures the app makes never contain them; such an object is shown as its place among the stars.
If you hold the rights to a picture and want it removed, open an issue.
