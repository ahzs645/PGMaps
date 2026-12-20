# Prince George treetop trials · 20 December 2026

[Replay instructions and source](../../scripts/lidar/pavics-pilot/treetops/README.md) · [Earlier paired forest trial](bcts-road-water-forest-2026-12-20.md)

## Decision

Use the faster fixed-radius Rust kernel in the existing forest pilot. It preserved all three output layers. Keep the 3 m variable-radius map with exclusions as a separate candidate layer for urban review. It found 594 additional distinct matches within 2.5 m of mapped trees, a gain of 10.91 percentage points. Lowering the minimum height alone accounted for 429 of those 594 net additional matches. The gain after subtracting matches at offset locations was 8.48 points. Don't transfer the urban setting to timber inventory or publish a species map on this evidence.

## Inputs and benchmark design

PAVICS used the 184 retained 1 m LiDARBC sheets for the [Prince George municipal boundary](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Administrative_Boundaries/MapServer/0). Of those, 181 intersect the city and three supply nearby terrain within 125 m. The catalogue year is 2024. Six file names include dates extending into 2025. The joined uncut grid covers 608,866,074 cells in EPSG 3153. Candidate detection and crown growth work across sheet boundaries. Municipal totals include only in-city cell centres. The existing BEM and CHM products were reused and the original peak mask was left alone.

The [City parks inventory](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Parks/MapServer) supplied 5,502 point features. Exclude 55 planted in 2024 or later and two without baseline support. Keep the same 5,445 locations in every trial, counting a newly unsupported location as a miss unless a nearby peak matches. Most planting years are unknown. Recorded heights are scarce and no higher than 3 m. The inventory does not cover all city trees. A local maximum can be a branch, shrub, structure or neighbouring crown.

For each distance, maximum-cardinality bipartite matching uses each peak and inventory point at most once. The score is the share of reference trees with a distinct nearby candidate. It cannot measure precision or full-population recall. Controls move each location 20 m north, south, east and west, retaining 21,748 pairs with both centres supported inside the city. Match each direction separately with the same one-to-one rule. The **excess** is the paired tree match rate minus the paired control rate in percentage points. A control can land on a real tree. The earlier city proximity check allowed peak reuse for controls and is not directly comparable.

## Detection results

The baseline used a 2.5 m radius. The variable version uses radii of 1.5 m for heights below 10 m, 2.5 m for 10 to under 20 m and 3.5 m at 20 m and above. Each complete disk needs finite support. Collapse 8-connected flat maxima to their first row-major pixel. These are independently implemented settings inspired by the [local maximum filter](https://r-lidar.github.io/lidRbook/itd.html).

| Height and treatment | City peaks | Within 2.5 m | Within 5 m | Offset matches at 2.5 m | Excess |
| --- | ---: | ---: | ---: | ---: | ---: |
| 5 m fixed | 4,360,535 | 2,707 (49.72%) | 3,656 | 12.71% | 36.99 |
| 5 m variable | 4,526,810 | 2,839 (52.14%) | 3,761 | 14.85% | 37.28 |
| 5 m fixed with exclusions | 4,258,326 | 2,697 (49.53%) | 3,614 | 10.96% | 38.56 |
| 5 m variable with exclusions | 4,362,466 | 2,825 (51.88%) | 3,724 | 12.65% | 39.21 |
| Previous row and area ≥4 m² | 4,265,385 | 2,809 (51.59%) | 3,694 | 11.80% | 39.77 |
| 3 m fixed | 4,614,431 | 3,136 (57.59%) | 4,149 | 14.66% | 42.92 |
| 3 m fixed with exclusions | 4,475,447 | 3,126 (57.41%) | 4,112 | 12.53% | 44.87 |
| 3 m variable | 5,112,574 | 3,315 (60.88%) | 4,273 | 18.02% | 42.85 |
| **3 m variable with exclusions** | **4,872,648** | **3,301 (60.62%)** | **4,253** | **15.15%** | **45.47** |

The excluded area combines [building footprints](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Administrative_Boundaries/MapServer/1) and [transportation assets](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Transportation_Infrastructure/MapServer). The test used 40,754 footprints, 8,562 street-light features buffered 1.5 m, 66 signals buffered 2 m and 31 bridge lines buffered 4 m. The building layer describes 2009 capture and a 2014 update. Exclusions remove possible overhangs and cannot catch every recent building. In the 3 m variable trial, exclusions removed 239,926 candidates, lost 14 matches within 2.5 m and reduced nearby control agreement by 2.87 percentage points. Keep the unmasked input for review.

## Calibration limits

The [B.C. ground plot compilations](https://open.canada.ca/data/en/dataset/824e684b-4114-4a05-a490-aa56332b57f4) contained 7,341 permanent and 9,512 other site headers. Screening those coordinates and visits took 2.58 s. Both in-city permanent sites were measured in 1998 with RGPS coordinates. There were no other in-city sites in the second compilation. None passed the existing DGPS or PPP and ±1-year requirements. **Forest-plot calibration remains untested.** It requires contemporary georeferenced plot boundaries, mapped stems and tree measurements.

As a separate urban test, group inventory locations by 1 km grid square and withhold whole groups in five folds. Select the setting with the largest training excess at 2.5 m among 13 combinations (fixed or variable, 3 m or 5 m, with or without exclusions, both masked methods at 4 and 7 m and the 5 m variable masked area filter). All five training folds selected the masked 3 m variable setting. Pooled withheld excess rose from 36.99 to 45.47 points. This is an exploratory comparison on the same City inventory used to frame the study. It cannot establish performance on a new city, forest type or independent survey.

## Crowns and species

Each seed starts an eight-neighbour connected region. The Rust grower prioritizes the highest available path in 0.1 m bins, stops at excluded or unsupported pixels, caps the radius at 12 m and requires height at least 2 m and 40% of the seed height. The width is the diameter of a circle with the same area. At a 5 m minimum the 4,362,466 in-city crowns had a 6.28 m median diameter and 3.39–10.46 m tenth-to-ninetieth percentile range. The footprints contained 3,833 reference locations in 3,436 distinct crowns. This checks association only. The inventory lacks surveyed crown polygons or widths for measuring boundary or diameter error.

At the selected 3 m minimum, the 4,872,648 in-city candidates had a median estimated crown diameter of 5.97 m. The middle 80% ranged from 2.99 to 10.22 m. There were 168,155 footprints smaller than 4 m². The footprints contained 4,196 reference locations in 3,820 distinct crowns. This broader coverage can include neighbouring trees. Use the one-to-one peak matches for comparing detection settings.

For species, pair each retained peak with at most one stem within 2.5 m. Use only green ash, American elm, Colorado spruce, white spruce and paper birch. Compare fold-training majority, height, height plus width and canopy features using five spatial folds. Extra Trees uses 160 estimators, a minimum of six samples per leaf and seed 2024. Canopy features add mean, standard deviation, proportion above 75% of peak height and finite fraction in 1, 2, 4 and 6 m disks. Coordinates form the groups and never enter the predictors. Species labels come from nearby inventory positions and can be wrong for the detected crown.

| Sample after variable detection and exclusions | Labelled rows | Spatial blocks | Training majority | Height | Height + width | Full canopy | Balanced accuracy, full canopy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 m | 1,350 | 26 | 18.89% | 36.07% | 39.19% | 65.78% | 62.37% |
| 3 m | 1,421 | 27 | 18.72% | 35.96% | 36.52% | 65.52% | 61.99% |

In the 3 m sample the full model correctly classified 363/473 green ash, 175/314 American elm, 215/288 Colorado spruce, 93/176 white spruce and 85/170 paper birch. These are out-of-fold results on matched inventory examples in five common classes. Unknowns and all other species were excluded, so there is no citywide species accuracy estimate. The low fold-training majority score reflects geographic differences in which species was most frequent. Compare feature sets within each row because the samples and folds differ.

## Timing and correctness

All numerical runs used PAVICS with up to six allowed CPUs and single-threaded numerical libraries. The detector timings measure computation on arrays already in memory. Map preparation, calibration, model fitting and export have separate costs.

| Test | Time | Interpretation |
| --- | ---: | --- |
| Combined openings, fixed peaks and TRI, 184 individual sheets | 42.77 → 15.05 s | 2.84× faster, every result byte matched |
| Initial fixed peak detection, whole rectangle | 1.74 s | Matches the pre-existing joined peak mask |
| Variable radius, 5 m minimum, old vs rolling | 24.13 → 2.28 s | Two calls each in alternating order, every cell matched |
| Build building and infrastructure mask | 13.15 s | Cached vector inputs, reusable for different thresholds |
| Apply exclusions at 5 m | 0.83 s | Includes the mask copy |
| Grow crowns at 5 m | 60.60 s | Includes setting barriers |
| Compute widths and verify 5 m Parquet table | 6.22 s | Area-equivalent diameter |
| Apply 4 m² size filter | 1.99 s | Lost 16 mapped matches at 2.5 m |
| Score the 13 settings and folds | 86.09 s | Includes 22.23 s to load inputs and the initial slower variable kernel |
| Select settings and evaluate withheld folds | 0.46 s | Subset of the preceding line, after precomputing candidate matches |
| Fit and predict five species folds, full canopy features | 1.12 s at 5 m, 1.13 s at 3 m | CHM read adds 13.58 s and 12.62 s respectively, feature construction about 0.01 s each |

The rolling kernel stores horizontal triples for five or seven rows. A nonfinite value becomes positive infinity, propagating incomplete support through the chosen disk. Rust tests cover barriers, distance limits and plateau handling. The independent SciPy implementation checked 384 combinations of windows, cutoffs, edges, plateaus and invalid heights. The previous executable and the final forest executable alternated order on one core. Both wrote exactly the same byte masks and Float32 ruggedness across all 184 tiles. This optimization changes the forest screen only. It does not speed up downloading or LAZ decoding.

Two attempted 3 m label files failed when closing the DEFLATE writer. A second check found missing crown pixels in the incomplete output even though both partial files had identical hashes. Both attempts were rejected. The replay code uses bounded windows, a separate TIFF writer for the selected trial and lossless Zstandard compression. It holds the arrays until label positions, area totals and raster readback succeed.

## Selected 3 m export

The successful run took **143.94 s** from the existing CHM, cached exclusion mask and trial inputs through verified export. This excludes LiDAR processing, preparing the mask, choosing thresholds and the separate species experiment. Stages below omit some matching, consistency checks and bookkeeping included in the total.

| Stage | Elapsed |
| --- | ---: |
| Read inputs and prepare city grid | 19.72 s |
| Detect peaks with variable radius | 2.33 s |
| Apply cached exclusions | 0.89 s |
| Grow connected crowns | 73.70 s |
| Calculate widths and check the crown table | 6.09 s |
| Write and verify raster outputs | 22.26 s |
| Write and reopen GeoParquet points | 15.76 s |

The three GIS products total **169.14 MiB**. The crown labels use 105.89 MiB, the peak mask 14.85 MiB and the city point layer 48.39 MiB. The selected folder with the intermediate table and evaluation files uses about 218 MiB. A fresh run of the detector matched every pixel of the original 5 m fixed, 5 m variable and selected 3 m peak grids. A separate readback matched all 4,872,648 peak IDs and their areas to the table. The GeoParquet round trip preserved the geometry, attributes and CRS. The repeated species check reproduced the scores above with 11.10 s for input, 0.009 s for features and 1.11 s for fitting and predicting the five canopy folds.
