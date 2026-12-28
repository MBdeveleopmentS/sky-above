# Vision: measured results and limits

Node 22, two shared cores. Times are for that machine; phones were not measured.
`node test/vision.test.js` is the fast check (about 40 s). `node test/vision-bench.js lists|photos|negatives|hints [count] [seed]` repeats the measurements.

## Method
Each pair of bright image stars is laid on every catalogue pair of a possible separation. The separation gives the focal length, the pair gives the rotation, other bright stars reject bad guesses at once. Survivors are refined (Kabsch, then least squares for rotation, focal length and k1) and tested: binomial probability of the match count by chance, with the denser of the mean and the locally measured chance level, multiplied by every hypothesis tried and every depth and radius tested. Accepted below 1e-5. Only proper rotations are generated, so a mirrored photo has no solution.

Search tables, all fields 4.7 to 100 degrees: 0.45 to 0.9 s, 20 MB.

## Star lists, field and lens unknown
4000x3000, distortion k1 within 0.04, 0.8 px noise, 0.35 mag scatter, 10 % of stars missing, 4 false stars. Solved out of 8 for each faintest visible magnitude:

| Field (long side) | 3.5 | 4.5 | 5.5 | 6.5 |
|---|---|---|---|---|
| 8 | 0 | 0 | 2 | 7 |
| 12 | 0 | 0 | 2 | 8 |
| 20 | 0 | 5 | 8 | 8 |
| 30 | 3 | 8 | 8 | 8 |
| 45, 65, 80, 90 (each) | 8 | 8 | 8 | 8 |

No wrong answers in 256. The failures have too few stars (medians of 4 to 12). Median centre error 0.4' or less, worst corner 9.3'. Median time at 45 degrees and above: under 0.1 s.

## Rendered photographs
2000x1500, field 25 to 90, limit magnitude 4 to 6 (city: 2.8 to 4.8), run through detection. Out of 8, lens unknown / known: clean 8/8, strong gradient 8/8, city sky 8/7, roof with windows and lamps 7/7, part cloud 8/8, 400 hot pixels 8/8, 9 px smear 7/8, soft focus 7/7, three planets 8/8.
Total 138 of 144, no wrong answers. All 6 failures were explained as too few stars or a bright sky. Median error 0.22' or less.

## Hints (150 lists, field 50 to 80)
Compass off by 8, 40 and 120 degrees, lens right or wrong by a factor of 1.6: 25/25 in each of the six cases, no wrong answers. Median under 0.15 s, worst 2.6 s. Measured before the last change to the order in which stars are tried; the wrong-compass case is also in the fast test.

## Negatives
**0 false accepts in 306**, 5 s limit per field: uniform random points, clusters, mirrored real star fields with the lens unknown and known, stretched star fields, and random points with false hints (51 each). The lowest corrected false alarm probability was 0.1; acceptance needs 0.00001. A further 12 run in the fast test, also 0. With 306 trials the 95 % upper bound on the rate is about 1 %; the probability threshold, not this count, is the argument for a lower one.

## Real photographs
Kept outside the repository. Fields and positions were not given to the solver.

* tetra3 / cedar-solve samples, 23 images (ESA/Gustav Pettersson CC BY-SA 3.0 IGO, and others): all 23 solved, 10 to 20 degrees, including clouds, trees, a roof and two bright city skies. Cedar-solve with its default settings and its simple centroiding solved 19 of them; there the centres agree within 0.4'.
* astrometry.net demo: apod3 (8.4 degrees) and apod4 (33 degrees) solved, within 0.4' of cedar-solve. apod1, apod2, sdss and the two M44 plates were refused; they show fields below the 5 degree limit. apod5 is an artist's picture over a star background and is not counted.
* Phone, 24 mm lens, with rocks and satellites (theatrus/seiza): solved in 0.04 s, field 69.6, centre 49.97 +71.00 against the published 49.94 +70.93. Thirteen named stars fall 0.2 to 1.1 px (up to 4') from the published chart. **Caveat:** this copy has small solver marks drawn on it. They were painted over but not completely, so it is weaker evidence than a clean photo. A second copy with chart lines and labels over it was not solved.
* Wide lens, 97 degrees, Milky Way over desert (dllu/astrostacker): solved in 3.4 s, rms 3.8 px. No reference.
* Telephoto with branches (githubdoe/skysolve): solved, 14 degrees. No reference.
* A star trail panorama was refused, as it should be.

**No clean, untouched phone photo with a known solution was available.** The public Pixel phone data set is on zenodo.org, which this machine may not reach. Try real phone photos before relying on these rates.

## Detection, stacking and the rest
* Detection of a 12 MP frame: 0.36 to 0.45 s. Enhancing 12 MP: 3.7 s. Sigma stack of six 12 MP frames: 6.1 s, about 700 MB in the whole process.
* Nine frames with the sky turning 13 px: alignment error at most 0.16 px, noise 1.02 to 0.33 (mean) and 0.45 (sigma), no hot pixels left of 150. A satellite line of about 200 levels leaves 22 in the mean and none in the sigma stack.
* These image tools were tested on synthetic frames only.

## Limits
* 5 to 95 degrees along the long side, up to about 100. No fisheye. Cropped photos assume the optical centre is the picture centre.
* About 8 real stars are needed, in practice 12 or more. A blind search that fails takes up to 9 s (`maxMs`), longer on slow devices only in the table building.
* Strong smear (over about 40 px) is refused and reported as blur.
* `cloudy` measures uneven background, so hills and the Milky Way raise it too. It only explains failures, it never causes one.
* Refraction is not modelled. Near the horizon it is partly absorbed by the fit.
* Sigma stacking expects a steady sky: when the glow changes between frames, more good pixels are clipped (6 % in one test against 0.5 %). Stacking follows the stars, so the ground blurs.
* From the sixth frame on, clipping compares with the running mean, which is approximate. Full 12 MP stacks may be too much for a phone: use `maxSide`.
