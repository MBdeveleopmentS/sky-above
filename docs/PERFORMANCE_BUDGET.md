# Performance
Targets for a mid-range phone, and what was measured here. The computer has two cores and **no graphics chip**, so frame rates below
say nothing about a phone.

| Item | Target | Measured |
|---|---|---|
| Map frame | 60 fps | 26 fps with software drawing; phone not measured |
| Visible windows for one object, one night | never blocks more than 100 ms | split into 12 steps, about 35 ms each here |
| Photo solving | 9 s limit | see `../test/VISION.md`; phone not measured |
| APK | under 60 MB | see `SHA256SUMS` and RELEASE_NOTES |
| Moon ground / station model | under 100,000 triangles each | 82,720 / 20,204 |

The map stops drawing under full pages and when hidden. Settings has six quality levels; Automatic lowers resolution when frames are slow.
Settings > Diagnostics shows frame rate and memory on the phone.
