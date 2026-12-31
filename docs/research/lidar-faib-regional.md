# PGMaps regional LiDAR tests and FAIB comparison

12 December 2026 · [Numerical results for every band](lidar-faib-regional.json) · [Original CPU profile](lidar-processing-and-faib.md) · [Earlier device tests](lidar-compute-benchmarks.md)

**Keep the existing map on CPU.** Use the new, separate BC Albers workflow to investigate provincial forestry products. Reuse a GPU for batches of canopy rasters if it is already available. A single canopy pass saves about a quarter of a second on a two-sheet mosaic. Even a few seconds of job setup will outweigh that saving. The CPU build and experimental forestry products use different ground models and have different output contracts.

## What was timed

| Workload | Reference | Trial | Interpretation |
| --- | ---: | ---: | --- |
| Native CPU analysis of 84,608,005 returns | 54.63 s | 31.75 s | Median of three paired runs. Nine output hashes unchanged. Excludes EPT, publication and model inference. |
| Four native LAZ sheets, first and second pass | 34.91, 37.10 s | 32.92, 32.13 s | One four-thread decoder vs four workers with one decoder thread each. Two workers with two threads took 38.09, 35.77 s. |
| Two-sheet cover, 4,608,994 valid cells | SciPy 254.07 ms | T4 15.27 ms | 16.6× for this calculation including transfers. 8.18 ms with data resident. |
| SegmentAnyTree, one 50 m core | CPU 133.65 s | T4 111.81 s | 16.3% less time. Both assigned 73,704 returns to instances. |
| ForAINet, same core | CPU 160.92 s | T4 137.98 s | 14.3% less time. Both assigned 54,579 returns to instances. |
| Experimental XGBoost training, 21 folds | CPU 2.31 s | T4 2.84 s | CPU also won including prediction and data preparation, 2.44 vs 2.93 s. |
| Browser WebGPU | JavaScript | SwiftShader | Exact agreement over 2,174,482 eligible cells. No verified hardware adapter. |

The [four-file test](../../scripts/lidar/benchmark_sheets.py) read two adjacent pairs with 406,331,557 returns in total. It measured selective decode, 1 m native surface maxima, grid hashing and worker overhead. It excluded the upfront source hash and any terrain or crown operations. The four output hashes were identical across schedules. The host had four CPU equivalents and 16 GiB RAM. These two passes per configuration are indicative, with normal cache effects and other work on the host. Use whole input files when available. The earlier four-quarter test required an extra 20.90 s to split one tile.

The [T4 raster and species job](https://huggingface.co/jobs/ahzs645/6b1c74f883f78225c49ebfe2) combined the published CHM layers for 093B096444 and 093B096443 on their common 1 m lattice. No valid pixels overlapped. The 21 × 21 window crosses the seam, counts heights above 2 m and requires a valid centre and at least 353 valid cells. Seven timed repetitions followed two warmups, with CUDA synchronization. The maximum difference was 0.00000381 percentage points with identical support. The timing excludes download, TIFF decoding, mosaic construction, startup and final file writes.

**Species composition.** The existing 128-tree scikit-learn forest still trains on CPU. Its packed predictions took 17.82 ms on CPU vs 1.81 ms on CUDA in the earlier test. The new training trial used a separate XGBoost 3.0.5 histogram model with 24 rounds, depth 4, learning rate 0.1 and two CPU threads. The script checks the device reported by the fitted booster. Each of 21 stands was held out once across 443 plots. Training weights sum equally by stand. Stand estimates are clipped at zero and rescaled to 100%. Mean absolute errors across stands and seven species groups were 11.15 percentage points on CPU, 11.17 on GPU and **11.04 for the mean of the other stands**. CPU and GPU estimates differed by up to 2.17 points. These inventory-derived targets do not establish accuracy against field plots. Keep this alternative out of the production model.

**Tree inference.** The 72 windows from core `27-6` shared the same representative IDs in both models and both devices. The paired results used the same 103,663 core rows, zero semantic differences and adjusted Rand index 1 on jointly assigned returns. Times cover the core loop including CPU preprocessing, transfers and clustering. Each pair was run once with CUDA first. The [first job](https://huggingface.co/jobs/ahzs645/6b1c70e5cc12545d656308b9) finished SegmentAnyTree before a CPU tensor mutation error in ForAINet. The [ForAINet retry](https://huggingface.co/jobs/ahzs645/6b1c733483f78225c49eb842) used PyTorch no_grad to support those kernels. The comparison measures agreement between implementations and says nothing about which model identifies real trees better.

**Full-tile SegmentAnyTree completed on 12 December 2026.** The [Hugging Face job](https://huggingface.co/jobs/ahzs645/6b1c721b83f78225c49eb2e0) ran two workers on one T4-small. The [final log records](lidar-faib-regional.json) under `hf.fullTile` contain the terminal counters for each worker and the merged result. Workers covered 483 and 486 disjoint cores, or 969 total, with 66,868 windows. Together they owned 84,608,005 returns exactly once. Every return received a semantic prediction. Of those, 52,790,092 received an instance label. The PGMaps merge at source-row IoU 0.30 produced 93,772 candidate groups. The remaining returns had no instance assignment.

| Stage | Elapsed |
| --- | ---: |
| Inference including window processing | 37,854.379 s |
| Cross-core merge | 179.210 s |
| Other time inside the measured run, by subtraction | 61.969 s |
| Total measured | 38,095.558 s (10 h 34 min 56 s) |

The request-to-finish interval was 10 h 35 min 43 s. At the [listed US$0.40 hourly rate](https://huggingface.co/docs/hub/jobs-pricing), this interval implies about US$4.24 for this job alone. Actual billing is unverified. The job used ephemeral storage. The hashes and counts establish processing coverage. They cannot establish tree accuracy, a durable cross-boundary ID or a speedup over full-tile CPU inference. ForAINet was only timed on smaller areas. See [BCTS projections and the validation plan](lidar-bcts-planning.md).

## Comparison with FAIB

The [provincial specification v4.0](https://nrs.objectstore.gov.bc.ca/pfifor/Provincial_Lidar_Forest_Information_Product_Specifications.pdf?nochache=1) describes three products in §§5.1–5.3. We processed 18 distinct public LAZ sources for five outputs. Surfaces and treetops are cut to provincial 1:2,500 sheet boundaries. The original 093G086444 acquisition had no completed product link in the [provincial index](https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip?nochache=1). We used three available May 2024 sheets farther south for product comparison.

| Sheet | Role | Area with 20 m context | Local treetops | Identical positions / FAIB tops | Shared CHM cells with absolute difference >0.5 m |
| --- | --- | ---: | ---: | ---: | ---: |
| 093G086444 | Main study area | 99.986% | 30,074 | — | — |
| 093G086442 | Southern neighbour | 96.264% | 35,472 | — | — |
| 093B096444 | Method calibration | 95.971% | 46,353 | 46,144 / 46,312 | 1,106 / 2,333,856 |
| 093B096443 | Adjacent comparison | 95.971% | 55,649 | 55,406 / 55,605 | 1,046 / 2,334,588 |
| 093B096442 | Additional eight-neighbour check | 100% | 41,310 | 41,265 / 41,329 | 615 / 2,333,388 |

Context is the fraction of a sheet inside the indexed source union after a 20 m inward buffer. Nominal coverage cannot guarantee actual returns. The first and last study areas each have all eight neighbours. The other three have partial outer coverage. Only the last comparison was run after the main parameter choices were made. We subsequently revised how ground-only pixels are represented and retained the initial results in the sensitivity section of the JSON. All three official products derive from the same acquisitions as their PGMaps counterparts.

- **Ground and canopy.** Each input must match its SHA-256 and EPSG 3157 + CGVD2013. XY is transformed directly to NAD83(CSRS) BC Albers EPSG 3153, retaining the vertical datum. Class 2 ground elevations are averaged at coincident XY, triangulated and sampled at 1 m pixel centres. Classes 1, 3, 4 and 5 use the interpolated ground at each point before clamping negatives to zero and taking maxima. Withheld points are excluded. The first pass retains high returns for investigation. The 90 m screen applies to the structure metrics. The 1 km cores start on the provincial zero lattice and are computed in 200 m panels with 20 m ground context. Local triangulations can differ from a single larger triangulation near gaps. Return records and output cells have one owner.
- **Precision.** With the initial missing-value policy, rounding projected XY to the source centimetre rather than millimetres reduced shared canopy discrepancies above 0.5 m from 26,790 to 1,106 on 093B096444 and 26,404 to 1,045 on 093B096443. This is an empirical implementation choice. The standard does not prescribe this rounding.
- **Zero and missing values.** On 093B096442 all 275 initially missing provincial CHM cells had observed ground and a published height of zero. The final rule assigns zero only to ground-only cells with valid terrain. It preserves NoData in empty cells. Observed 20 m cells entirely below the canopy cutoff get zero canopy statistics and retain missing treetop statistics when no top exists. The comparison originally had 41,266 exact treetop matches. Changing those zeroes affected the smoothed canopy and reduced matches by one. The final CHM has one PGMaps-only cell and no FAIB-only cells on this sheet. All 60 structure bands have matching support here.
- **Treetops.** Use strict local maxima of a 3 × 3 valid-cell mean and require raw CHM ≥4 m. Use the unsmoothed height and exclude slopes above 70° plus 4 m and mapped transmission lines within 20 m. The main sheet lost 57 steep-zone candidates and none to mapped lines. These local maxima differ from the viewer’s roof-filtered watershed and the neural models. The main sheet maximum before any cap was 59.99 m.
- **Remaining differences.** Across three sheets, 142,815 of 143,246 official tops match the exact metre cell. Of 7,001,832 shared canopy cells, 2,767 (0.0395%) differ by more than 0.5 m. The largest difference is 27.37 m. Ground differences above 0.5 m number 19, 30 and 0 in table order. Investigate those outliers, panel edges, missing masks and partial buffers before adoption. The 0.5 m screen is a review threshold selected for this experiment.
- **20 m structure metrics.** Band names and order match the three archive CSVs. The stack implements the 17 cumulative height fractions, count, seven moments, two gap fractions, 17 quantiles, 12 treetop statistics and four entropy measures. The below-cutoff distribution, percentile interpolation, vertical bins and mean-square quadratic statistic are experimental reconstructions. On 093B096442 the 95th percentile of absolute differences for band chm_p95 was 0.0045 m. Mean absolute return-count differences were 1.46 per cell there versus 95.29 and 87.90 on the partially buffered pair. Avoid generalizing from the better-covered sheet.
- **Gap definition.** The v4 table describes fractions above 1.3 m. The example command uses the [LAStools gap option](https://github.com/LAStools/LAStools/blob/master/bin/lascanopy_README.md). On 093B096442 mean absolute differences for first/all return fractions above 1.3 m were 60.44/44.87 percentage points. For fractions below 1.37 m they were 0.025/0.025 points. The archive-oriented stack uses the latter convention and supplies the alternative fractions separately. Obtain a written interpretation before delivery.

## Density and field evidence

The [GeoBC acquisition report](https://nrs.objectstore.gov.bc.ca/gdwuts/metadata/accuracy_rpts/2024/op24bmrs001_summary.pdf) identifies class 12 as scan angles beyond ±29°. All 1,286,314 such records met that definition. No LAS overlap flags were set. After excluding class 12, withheld points and noise, 98.248% of the 2,283,893 in-sheet cells still contained last returns from multiple point-source IDs.

The screen found **7.565% below eight last returns/m²** and 8.311% below eight first returns/m². It includes 5,583 empty last-return cells. The 20 m outer strip was at 5.666% and the interior at 7.670%. We found 755 four-connected empty components of at least two cells, the largest 193 m². Including class 12, 36.556% were below 13.2 last returns/m². Appendix 2 calls for at most 5% outside specification under the applicable method. Determining sidelap requires actual swath geometry and flightline QC. Check low-reflectance targets and the void rules with the survey provider. Do not switch first and last returns cell by cell to pass the screen.

The public [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/ows) returned zero inventory sites in the three study-area queries. No matching independent field plots were available. Before relying on inventory estimates, obtain surveyed ground checkpoints and dated field plots, hold out independent stands and report bias, RMSE, sample size and coverage by slope and ecological stratum. Check the [LEFI delivery requirements](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/lidar_efi_product_delivery_specifications_june2025.pdf) for inventory work. Manual review of randomly sampled tiles, point-cloud checks of extremes, flightline alignment, final naming, metadata and provincial acceptance remain open. These materials are experimental.

## Reading the files

Each folder in the downloadable bundle uses a short product name to keep experiments distinct from provincial deliveries. Open the GeoTIFFs and shapefiles in QGIS. For a quick check, open the standalone HTML review and select a 093B sheet and the Canopy differences layer.

| File | Contents |
| --- | --- |
| `bem_chm.tif` | Two float32 bands at 1 m, bare earth in CGVD2013 metres then height above ground in metres. |
| `csm.tif` | Sixty float32 bands at 20 m, with named bands and NaN for unavailable observations. |
| `cutoff_check.tif` | First and all fractions above 1.30 m, followed by first and all fractions below 1.30 m. |
| `treetops.shp` | Candidate points, CHM, BEM and DSM in metres. Keep the accompanying files together. |
| `terrain_review.tif` | Rounded slope in degrees, three hillshades at 45°, 225° and 315° on a 0–100 scale, then a ground-only observation flag. Missing data are 255. |
| `steep_review.shp` | Slope exclusion zones including the 4 m buffer. |
| `pg_minus_faib.tif`, `review_cells.csv` | Signed ground and canopy differences in metres. CSV lists absolute differences over 0.5 m and one-sided missing values in the comparison grid, in EPSG 3153. |
| `comparison.json` | Bias, absolute differences and support counts by layer, slope, interior, shared edge and band. Slope groups use the provincial BEM where a gradient exists. |
| `density.tif` | Main sheet only, native EPSG 3157. Screened first and last counts, last counts including class 12 and distinct screened last-return source IDs. Missing cells outside the footprint use −1. |

## Reproduction

Use Python 3.12 with the [LiDAR dependencies](../../scripts/lidar/requirements.txt). Run from the repository root. Use fresh output directories and allow roughly 30 GB of working space. The [fetcher](../../scripts/lidar/fetch_faib_sources.py) downloads public data for both groups and caches WFS results. Verify the index date for a rerun. The original index SHA-256 was `7bf3c90234771233181d7faf1d2d7072020ea5487e8c199dea83503f088bef90`. The WFS and index can change. Source LAZ and official ZIP hashes are mandatory.

```bash
set -e
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 RAYON_NUM_THREADS=4
work=$(mktemp -d)
inputs="$work/inputs"
python scripts/lidar/fetch_faib_sources.py --folder "$inputs"
index="$inputs/index.zip"
laz="$inputs/bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz"
python scripts/lidar/process.py --source "$laz" --output "$work/native"
python scripts/lidar/faib_density.py --source "$laz" --index "$index" \
  --grid "$work/native/height-1m.tif" --output "$work/density.tif" > "$work/density.json"
python scripts/lidar/benchmark_sheets.py --source "$inputs" --index "$index"

for area in main south; do
  base="$work/$area"
  options=()
  if [ "$area" = south ]; then options+=(--validation); fi
  python scripts/lidar/faib_sources.py --source "$inputs" --index "$index" \
    --work "$base/stage" --workers 2 "${options[@]}"
  python scripts/lidar/faib_terrain.py --stage "$base/stage" --output "$base/terrain"
  python scripts/lidar/faib_metrics.py --terrain "$base/terrain" --output "$base/metrics"
  python scripts/lidar/faib_products.py --work "$base" --lines "$inputs" --output "$base/archive"
  python scripts/lidar/validate_faib.py --stage "$base/stage" --products "$base/archive" --references "$inputs"
done
python -m unittest discover -s scripts/lidar -p 'test_faib*.py'
```

Use `--xy-step-mm 1` during staging for the precision sensitivity experiment. Add `--strict-nodata` to the product command in a separate directory to repeat the original ground-only policy. The validation area stages only the clipped context of its eight neighbours. Do not mix stage directories from different runs.

For the [regional GPU test](../../scripts/lidar/benchmark_regional.py), use the CUDA 12.8 PyTorch 2.8 image, dependencies from the [initial experiments](lidar-compute-benchmarks.md#reproduction) and XGBoost 3.0.5. Run `python scripts/lidar/benchmark_regional.py` or use `--cpu-check` to test without CUDA. The [browser test](../../scripts/lidar/benchmark_webgpu.py) supports `--run default --require-hardware` and offline JSON export.

For the paired tree test use the earlier pinned SegmentAnyTree container with the isolated dependencies described in the initial experiments, adding laspy 2.5.4 and lazrs 0.6.1. The [pilot](../../scripts/lidar/benchmark_windows.py) uses one prepare call and separate Python processes for each model. The [full runner](../../scripts/lidar/full_tile_cuda.py) expects a fresh directory and a CUDA device. These commands run on an already provisioned host.

```bash
work=$(mktemp -d)
python3 scripts/lidar/benchmark_windows.py prepare --directory "$work"
python3 scripts/lidar/benchmark_windows.py sat --directory "$work"
python3 scripts/lidar/benchmark_windows.py forainet --directory "$work"
# A separate full run can take many hours.
python3 scripts/lidar/full_tile_cuda.py sat --workers 2 --directory "$work/full"
```

Data from the Province of British Columbia under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-license-bc).
