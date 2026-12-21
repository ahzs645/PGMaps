# fly

`footprint.ts`, `selection.ts` and `flyTables.ts` are TypeScript ports of parts of the fly R package
([github.com/NewGraphEnvironment/fly](https://github.com/NewGraphEnvironment/fly), version 0.24.3, commit
343b16d5, MIT), by New Graph Environment Ltd.:

| fly | here |
|---|---|
| `fly_bearing()` (heading from the neighbouring frames of the roll, the leg-end rule of fly#87) | `flightBearings` |
| `fly_footprint()`, flat-terrain sizing only (film 9 in × scale; digital pixels × GSD of the calibrated camera) | `frameSize`, `footprints` |
| `fly_rectangles()` (ring rear-left, rear-right, front-right, front-left, rotated clockwise onto the heading) | `rectangle` |
| `fly_georef_gcps()` (which image corner goes on which ground corner for a quarter turn) | `imageCorners` |
| `fly_coverage()` | `coverageBy` |
| `fly_select(mode = "minimal")` (greedy set cover to a target share of the area) | `selectMinimal` |
| `inst/extdata/camera_formats.csv`, the withheld calibrations, `film_rotations.csv` | `CAMERA_FORMATS`, `WITHHELD_CALIBRATIONS`, `ROLL_ROTATIONS` |

`coverageBy` and `selectMinimal` keep fly's definitions but count the ground on a grid of cells
(`coverageGrid.ts`, PGMaps' own, with its error bound) rather than by exact polygon unions, and the
minimal selection also stops at a frame adding under 0.5% of the area (`minGain`, PGMaps' addition).

Not ported: the elevation-model sizing, the thumbnail download and warping, and fly's other modes. The
tests check the port against the numbers fly's README publishes for its bundled example (with
`PGMAPS_FLY_TESTDATA` pointing at the example's centroids and area, extracted outside the repo; no
catalogue record is committed: the BC Airphoto Centroids are "Access Only" and are read live).

```
MIT License

Copyright (c) 2026 New Graph Environment Ltd.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
