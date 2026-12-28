# Accuracy
Full tables and methods: `../test/BENCHMARK.md`. Photo solving: `../test/VISION.md`.

| Quantity | Largest error found, 1900-2050 |
|---|---|
| Moon position | 3.6 arcsec |
| Planet position | 20 arcsec |
| Rise and set, normal cases | 1.4 s (without refraction) |

Real rise and set can differ by minutes, because air bends light differently each day and because hills and houses are in the way.

Larger than all of these:
- **Compass:** a phone is often wrong by 5-15 degrees and more near metal. Aligning on a known star fixes it for a while.
- **Buildings:** 1 m of height at 30 m is about 2 degrees, or 8 minutes of rising time. Unknown heights are assumed to be 12 m and marked.
- **Position:** the spot matters for near buildings. GPS errs by 5-20 m, more indoors.
- **Naked-eye limit:** an estimate, about half a magnitude at best.
- **Dates far from today:** Earth's rotation is uncertain; by 1700 and 2300 times may be off by tens of seconds to minutes.
- **Star distances:** beyond about 1,500 light years they can be wrong by tens of percent.
