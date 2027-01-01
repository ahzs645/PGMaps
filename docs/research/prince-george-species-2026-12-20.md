# Prince George citywide species experiment, 20 December 2026

The [offline atlas](lidar-analysis-workflows.md#compile-the-offline-tree-atlas) has **4,872,648 LiDAR peaks** with a provisional label, a label score and an independent conifer score. A peak can be a branch or structure. Its score measures relative model support among the available classes. Neither a high score nor agreement verifies a tree's identity.

Use the group layer first. The names reflect a planted urban inventory. **4,315,322 peaks (88.6%)** lie more than a kilometre from its closest training example. Native species missing from the label set can be assigned a familiar urban name. This run supplies hypotheses for review. It cannot estimate citywide species abundance or establish the tallest confirmed tree of a species.

> **Later test, 22 December 2026.** On 1,128 City trees, leaf-off LiDAR from October 2023 separated conifers from broadleaves 97.1% of the time, against 91.2% for summer LiDAR on the same trees. It has since been run citywide and is right for about 90% of forest crowns. See [the comparison](prince-george-tree-health-and-species-2026-12-22.md#why-leaf-off-lidar) and [the citywide run](prince-george-tree-health-and-species-2026-12-22.md#the-citywide-run).

## What was tested

We reused the [3 m selected crowns and 1 m CHM](prince-george-treetops-2026-12-20.md) from 184 LiDARBC sheets. Of 3,301 unique City links within 2.5 m, 2,434 had a common name and 2,414 also had a scientific name. We excluded 13 inconsistent common and scientific name pairs. The [reference filter](../../scripts/lidar/pavics-pilot/treetops/city_classify.py) lists them. A close match can still be a neighbouring crown.

The 2,401 retained examples span 34 one-kilometre blocks. Each named class required at least 15 examples across at least three blocks. There are 23 species or cultivar labels, one crabapple genus class and 191 examples pooled as Other. The group classification uses the original genus even for Other. Larches are conifers. Broadleaf excludes larches.

Five GroupKFold splits withheld complete blocks. Two Extra Trees models used 160 trees each, minimum leaf size four and seed 2024. One predicted the class and one the group. A linear SVM on standardized canopy measurements supplied a separate agreement check. Position, inventory attributes and VRI were excluded from predictors. The label set was defined across the cohort. We selected the feature set by the sum of accuracy and mean class recall on the same folds. This makes the comparison exploratory. There was no independent natural-forest test.

| Predictors | Correct labels | Mean label recall | Correct groups | Mean group recall |
| --- | ---: | ---: | ---: | ---: |
| 18 canopy measures | 1,003 (41.8%) | 19.0% | 2,079 (86.6%) | 76.6% |
| 34 canopy measures | 1,023 (42.6%) | 19.6% | 2,115 (88.1%) | 79.1% |
| 34 plus seasonal NDVI | 1,031 (42.9%) | 19.6% | 2,116 (88.1%) | 79.1% |

Canopy predictors use height, crown diameter and neighbourhoods of 1, 2, 4 and 6 m. The additions describe relative height, variation and the shares above 90% and 100% of the peak. The seasonal feature adds eight correct labels over the 34-measure run. This small difference does not establish a repeatable gain.

We used 2024 Sentinel-2 L2A tile 10UEE from the archived Earth Search records. Take native-pixel red and near infrared reflectance after scale and offset correction, positive values only, with scene classification 4 or 5. Subtract the median available NDVI of 19 April and 29 October from the median of 21 June, 8 July and 1 September. Multiple crowns can share a pixel. **4,759,133** peaks had usable contrast. For the other **113,515**, missing seasonal medians produce a warning and the 34-measure model supplies both scores. No fresh LAZ decoding, raw return intensity, BEC, AlphaEarth or GPU segmentation was used. The earlier five-class trial and northern BC trials used different targets, inputs and references.

## How to read a score

The map shows rounded model support from 0 to 100, without probability calibration. For each labelled row we replaced the fitted predictions and SVM agreement with the corresponding withheld block results. The other rows use models trained on the full reference set.

| Label score | Correct / held out | Agreement |
| --- | ---: | ---: |
| Below 20 | 50 / 292 | 17.1% |
| 20–39 | 353 / 1,134 | 31.1% |
| 40–59 | 377 / 646 | 58.4% |
| 60–79 | 192 / 267 | 71.9% |
| 80–100 | 59 / 62 | 95.2% |

At 60 or above, 251 of 329 matched (76.3% on 13.7% of the City evaluation set). Of the 271,495 citywide peaks at that cutoff, 249,584 are over 1 km from a reference. Only 6,366 score at least 80. Applying the City's agreement rates to all those peaks would assume comparable forests and sampling.

The binary model correctly assigned 1,781 of 1,868 broadleaves and 335 of 533 conifers when forced to choose. For the map, a score of at least 70 in either direction limits assigned groups to 1,922 evaluation examples. Of those, 1,812 matched (94.3%). Across the entire grid the model marked 532,260 peaks as conifer, 2,821,428 as broadleaf and 1,518,960 as uncertain. A species suggestion can disagree with this independent group.

The nearby review filter keeps **18,552** peaks. It requires a named species or cultivar scoring at least 60, agreement with both the linear model and an assigned group, usable seasonal data, height at most 60 m, a reference within 1 km and typical canopy features. This is a review aid. The distance and typicality flags use the full reference footprint, including the linked examples themselves. They have no independent accuracy estimate.

## What each label achieved

Read the last column against **assigned** for the reliability of a suggestion and against **reference** for recall. Twelve classes had no correct examples. A zero in assigned means no held-out example received that label. The test includes pooled and genus labels, so 42.9% is class agreement. Restricted to the 2,048 reference examples with one of the 23 named species or cultivars, 944 matched (46.1%).

| Label | Reference | Assigned | Correct |
| --- | ---: | ---: | ---: |
| Freeman maple | 19 | 26 | 3 |
| Manitoba maple | 39 | 0 | 0 |
| Norway maple | 28 | 21 | 7 |
| Red maple | 32 | 10 | 3 |
| Silver maple | 43 | 5 | 0 |
| Sugar maple | 20 | 0 | 0 |
| Paper birch | 170 | 180 | 83 |
| Black ash | 17 | 0 | 0 |
| Green ash | 464 | 744 | 333 |
| Crabapple (genus) | 162 | 211 | 76 |
| White spruce | 174 | 191 | 93 |
| Colorado blue spruce | 288 | 517 | 220 |
| Scots pine | 18 | 0 | 0 |
| Black poplar | 23 | 7 | 0 |
| Swedish columnar aspen | 62 | 36 | 15 |
| Black cottonwood | 36 | 40 | 20 |
| Mayday tree | 29 | 0 | 0 |
| Chokecherry | 49 | 0 | 0 |
| Douglas-fir | 17 | 0 | 0 |
| Bur oak | 45 | 5 | 0 |
| European mountain ash | 53 | 0 | 0 |
| American linden | 21 | 0 | 0 |
| Littleleaf linden | 87 | 35 | 5 |
| American elm | 314 | 320 | 162 |
| Other inventory types | 191 | 53 | 11 |

## PAVICS resources and replay

Measured in separate Python processes with six logical CPUs allowed, four workers for the main parallel stages, three simultaneous scene reads and one thread per numerical library. The run stayed below the shared ten-core sustained guideline. No GPU or Colab runtime was needed. Allow about 12 GiB RAM for headroom and 1 GiB of extra disk for these stages, excluding existing inputs.

| Stage | Wall seconds | CPU seconds | Peak RSS |
| --- | ---: | ---: | ---: |
| Prepare canopy and satellite features | 90.49 | 91.33 | 8.04 GiB |
| Spatial validation and model choice | 34.04 | 23.39 | 1.50 GiB |
| Refit, score, flag, write and check | 227.55 | 308.90 | 1.50 GiB |

The sum is 352.08 seconds of wall time, excluding setup, staging between commands, earlier surface and crown work, transfer and browser tests. Keep source data and generated results in the private workspace.

Use the [treetop environment and selected export](../../scripts/lidar/pavics-pilot/treetops/README.md) on PAVICS with scikit-learn supporting missing values in Extra Trees. Set absolute paths to the treetop scripts, original city batch, selected folder, matching atlas forest file and archived JSON list of scene items. The scene IDs have the form `S2A_10UEE_20240419_0_L2A`, with S2A for the first three dates and S2B for the last two. The exact list is in `inputs.json`. Run in a new directory on an allocation within the account budget.

```sh
set -eu
umask 077
: "${code:?treetops source}" "${city:?city batch}" "${selected:?selected export}"
: "${forest:?pg-forest.bin.gz}" "${scenes:?scenes.json}"
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 GDAL_NUM_THREADS=1
work=$(mktemp -d "$PWD/inference-XXXXXXXX")
cd "$work"
python -u "$code/city_features.py" "$city" "$selected" "$scenes"
python -u "$code/city_classify.py" validate "$forest" "$selected/paired.npz"
python -u "$code/city_classify.py" predict "$forest" "$selected/paired.npz"
```

Use normal Python with assertions enabled. Review `validation.json` and `validation.parquet` before interpreting the output. The prediction stage checks the classifier script and reference fingerprint. Repeat validation if the script changes, even for formatting. The release compiler pins the score bytes and the report's output identity, classes, chosen models, confusion matrices and score bands. Replay timings may vary. For a new run compare the data, class order, per-block results, grid and flags first. Update release hashes and acceptance checks together only after reviewing differences.

## Files and joins

- `predictions.parquet` contains crown ID, apex cell, zero-based class index, score, conifer score and flags. Join to the matching selected export by crown ID and verify the flat cell. The row and column use the full 21,781-column grid. The label dictionary and confusion matrices are in `city-report.json`.
- `pg-species.bin.gz` contains a little-endian UInt32 JSON header length, UTF-8 header and four UInt8 columns in peak order for class index, label score, conifer score and flags. The grid fingerprint hashes the absolute UInt32LE cell column followed by the absolute UInt32LE crown IDs. The compiler reconstructs both from the delta-encoded forest file.
- Flag bits are 1 for a held-out link, 2 for missing contrast, 4 for distance over 1 km, 8 for unusual geometry, 16 for SVM disagreement and 32 for height over 60 m. The geometry test uses the fifth neighbour distance in ten standardized canopy measures compared with the 99th percentile of reference distances excluding self. Flags can overlap.
- Keep `validation.parquet`, both reports, input manifest and timing logs with the private map kit. The atlas keeps the original trial and stand context separate, exports filtered subsets up to 50,000 rows and shows the tallest qualifying return per 10 m overview cell. Counts and rankings use the underlying filtered peaks.
