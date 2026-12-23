# LiDAR ground support across survey years

**Decision for Colab area runs, 23 December 2026.** Keep the 20 m buffer of class 2
ground returns across compatible survey boundaries. Restricting neighbours by year
removed useful ground along tile edges. Two adaptive filters retained more ground,
but neither improved the validation scores and both left holes on individual sheets.
The [corrected Eaglet release](../lidar-area-run.md#corrected-release-on-23-december-2026)
stands. Neither experimental filter is enabled in production.

## What changed between trials

On a Colab NVIDIA L4 we tested all seven sheets touching the eight cross-year pairs
in the 122-sheet release. Three were flown in September 2024 and four in May 2025.
Both trials used the same 1,542,369,013 returns, 1 m grid, EPSG:3157 horizontal reference
and CGVD2013(CGG2013) heights. The second trial verified the source hashes against the first.

[The area runner](../../scripts/lidar/area-run/edges.py) finds neighbours by extent.
Ground samples on both sides help constrain the triangles at the edge. Removing one
side can leave long, thin triangles or no ground estimate. The bare-earth model (BEM)
samples the terrain at the centre of each cell. The canopy height model (CHM) uses
only the target sheet's own returns, normalized against a 0.25 m ground grid before
taking the highest eligible height per 1 m cell. A change to the ground fit can
therefore change the CHM even where the centre BEM value stays fixed.

| Ground supplied to the target | Borrowed returns removed | How it works |
| --- | ---: | --- |
| Current mixed years | 0 | Use all 2,714,479 borrowed class 2 returns within the 20 m margin across the seven sheets. |
| Same-year only | 667,284 | Drop every other-year neighbour, keeping all same-year borders. |
| Strict adaptive | 112,344 | Prefer same-year returns, reject conflicting ground and drop other-year points more than 21 m from reliable contact. |
| Conservative adaptive | 5,501 | Keep distant points if that neighbour has reliable contact elsewhere. Still drop neighbours with no reliable contact. |

Both adaptive rules retained same-year ground and gave it priority within 20 cm
horizontally. For other-year points within 2 m of same-year ground, they fitted a
plane to 16 same-year returns within 4 m. They rejected poorly constrained fits
and required a median absolute residual below 20 cm. A conflict required an offset
above the larger of 0.50 m and five times that residual plus 10% of the nearest
horizontal distance. A majority of five to nine nearby contacts within 2 m had
to flag a conflict. The nearest reliable vote applied out to 21 m. These thresholds
were experimental. We tried the conservative variant after seeing the strict
filter remove support on individual tiles.

## Changes to the delivered maps

The first trial repeated the current settings after the same-year pass. The two
baseline passes differed by at most 1 cm in ground and 0 cm in canopy on the seven
sheets. In both trials we joined the test sheets with seven unchanged surrounding
sheets in production order. We kept the first finite ground value, filled narrow
ground gaps and kept the highest finite canopy value. The reconstructed baselines
matched the published masks and centimetre-rounded heights within the tested area.

The change counts and maxima cover unique 1 m cells inside **805.53 ha** of the operating area.
Changes are absolute differences from the current map, strictly above each threshold.
All three alternatives preserved joined coverage there.

| Alternative | Product | Cells changing >10 cm | Cells changing >50 cm | Largest change | Cells losing support on full tiles before joining |
| --- | --- | ---: | ---: | ---: | ---: |
| Same-year only | BEM | 329 | 81 | 7.81 m | 59,067 |
| Same-year only | CHM | 658 | 234 | 9.06 m | 988 |
| Strict adaptive | BEM | 29 | 4 | 0.80 m | 374 |
| Strict adaptive | CHM | 0 | 0 | 0.09 m | 14 |
| Conservative adaptive | BEM | 27 | 4 | 0.80 m | 194 |
| Conservative adaptive | CHM | 0 | 0 | 0.07 m | 14 |

The last column counts the entire seven sheets, including margins outside the area
and overlapping cells on separate tiles. Check these masks before using individual
tiles for terrain or drainage work. A complete mosaic can hide a loss of support.

At all 81 large same-year ground changes the current BEM was closer to the median
of nearby class 2 returns within 2 m. Median absolute differences were 7 cm for
the current map and 91 cm for same-year only. The current BEM also agreed more
closely at the four large adaptive changes. This check reuses source points.
Among 2,451 adjacent pairs of cells spanning survey years, ground steps over 50 cm
rose from 41 to 47 with same-year filtering and to 42 with either adaptive rule.
Natural slopes also produce steps. Neither diagnostic establishes field accuracy.

## Withheld ground and canopy checks

The second trial compared all four methods on the same cells. We used target
ground returns within 3 m of other-year ground and within 35 cm of a cell centre.
The reference was their median elevation per cell. In five interleaved folds we
withheld all ground in each test cell from the target triangulation, neighbouring
strips and selection step. Each eligible cell was tested once.

For the canopy proxy we subtracted that withheld ground from the highest eligible
target return in the cell, applying the 80 m ceiling and scoring proxy heights
of at least 2 m. This shares the observed canopy returns and differs from the
production normalization on slopes. We had no independent field tree heights.

The table reports mean absolute error (MAE) and counts of errors over 50 cm for
14,432 ground cells and 14,484 canopy cells supported by **all four** methods.

| Rule | BEM MAE | BEM errors >50 cm | CHM proxy MAE | CHM proxy errors >50 cm |
| --- | ---: | ---: | ---: | ---: |
| Current mixed years | 4.635 cm | 1 | 7.662 cm | 31 |
| Same-year only | 5.402 cm | 50 | 13.709 cm | 455 |
| Strict adaptive | 4.639 cm | 1 | 7.664 cm | 31 |
| Conservative adaptive | 4.638 cm | 1 | 7.664 cm | 31 |

Same-year filtering also lost 590 ground and two canopy validation cells relative
to the baseline. Neither adaptive method lost validation cells, though both lost
support elsewhere on the full sheets. Their MAE differences from the baseline were
under 0.005 cm. Treat these as practically unchanged. The checks measure local
interpolation near one survey boundary. One corner sheet contributed just two
ground checks and no canopy checks.

## Colab timings for seven sheets

The first trial took 395.72 s for one decode and three passes (mixed, same-year,
mixed repeat). Downloads and file checks took 324.88 s and partly overlapped that
work. The first pass included initialization.

In the second trial all rules shared 261.10 s of LAZ decoding. Downloads and checks
took 147.16 s and overlapped processing. The following times exclude those stages,
GPU warm-up, border reads and validation. Raster passes include percent slope and
GeoTIFF writes. The mixed repeat took 57.76 s.

| Rule | Extra selection | Raster pass | Combined |
| --- | ---: | ---: | ---: |
| Current mixed years | — | 58.14 s | 58.14 s |
| Same-year only | — | 61.59 s | 61.59 s |
| Strict adaptive | 10.60 s | 59.99 s | 70.59 s |
| Conservative adaptive | 9.05 s | 106.79 s | 115.83 s |

Combined times use unrounded measurements. Selection alone cost 1.29–1.51 s
per sheet. The conservative pass ran later
under different load, so its total slowdown cannot be attributed to filtering.

## When to revisit the decision

Both adaptive rules rejected all shifted samples in simulated 1.5 m cuts and fills
and retained the surrounding slope. Both retained a smaller 15 cm shift over the same 30 m stretch.
No verified disturbance crossed the tested edges. Harvesting may change only the
canopy, and points at different positions on a slope can have different elevations.
Check dates, units, horizontal and vertical references, local ground continuity
and evidence of road work or slope failure before accepting a cross-year edge.
Separate incompatible surveys. For dated terrain changes, test a targeted exclusion
against independent control where available. Require reproducible improvement on
held-out ground without worsening large errors, canopy or coverage before adoption.
The [browser tool](../lidar-tile-chm.md) retains its same-CRS and same-year rule.

To repeat the tests, use the private `Eaglet-same-year-test.zip` and
`Eaglet-adaptive-trial.zip` methods with the frozen LAZ files, saved borders,
reference tiles and unresampled mosaic windows in fresh private directories.
The trials used PGMaps `14f766328` and `9e7cb7d38` respectively, with identical
area-run code. Keep source lists, coordinates, rasters and review files outside Git.
For production checks follow the [area release procedure](../lidar-area-run.md#publish-corrected-tiles-and-preserve-links).
