# Can PGMaps reproduce a manually delineated tree?

## December trial update

The [current trial results](TRIALS.md) add real Sentinel-2, partial field coverage, a new crown filter, model weight layout tests and a correction to the Bernoulli simulation below. Use its corrected stem-list totals when quoting that exercise. The [replay scripts](../forestry-trials/README.md) accompany the new results.

## Decision for the Gaffney example

Keep the canopy model as a preliminary screen. Its lower observed error on matched plot footprints is the best local evidence for choosing a method. It cannot determine the true volume of the 30 ha block. VRI gives 5,914 m³ of live net volume at 17.5 cm and PGMaps gives 2,789 m³. Spruce-leading stands account for 2,759 m³ of that difference. Visit polygons 23332520 and 19963980 first and add independent controls outside the high-disagreement area. The block lacks an official AVAST estimate, FAIB Tier 2 estimate and independent cruise total.

## Tree identity experiment

The [BorFIT data and field guide](https://doi.org/10.1594/PANGAEA.980505) distinguish manual point segmentation from species annotation. We used 13 drone plots across four northern BC sites. These are separate from the airborne volume plots. There were 5,112,446 input returns and 2,674,942 at least 2 m above the ground surface. The reference ground flag was used for normalization. Both streams require at least 30 elevated returns per ID and a top at least 5 m high. Ground, unclassified and low returns have no eligible tree ID. Numeric IDs are local to a method and plot. Match by shared original points, maximizing the number of one-to-one matches at intersection over union of at least 0.50. F1 is twice the matches divided by reference plus predicted count. Scores pool plots. An unmatched candidate is not proof of a non-tree.

| Input | Matched of 504 | Unmatched candidates | F1 | Pairs with both matched out of 2,503 within 5 m |
| --- | ---: | ---: | ---: | ---: |
| Grid | 166 | 237 | 36.6% | 199 |
| Two-view SAM | 189 | 246 | 40.3% | 260 |
| Raw Whitebox 5 cm | 288 | 833 | 35.4% | 833 |
| Whitebox 25 cm plus column | 277 | 425 | 45.9% | 666 |
| Agreement between 5 and 25 cm | 255 | 193 | 53.6% | 583 |
| PGMaps fusion | 253 | 160 | 55.2% | 511 |
| Fusion plus ForAINet support | 260 | 162 | 56.2% | 536 |
| Fusion plus both checkpoints | 261 | 167 | 56.0% | 550 |
| SegmentAnyTree CPU adapter | 33 | 135 | 9.8% | 22 |
| ForAINet CPU adapter | 38 | 132 | 11.3% | 13 |

PGMaps fusion ranks proposals from the grid, SAM and raw 5 cm and 25 cm inventories by estimated overlap. It uses shape, vertical occupancy, displacement by height, width and agreement with other candidates. An ExtraTrees regressor with 128 trees and minimum leaf size three is trained on the other three sites. Each proposal receives as its training target its highest manual point IoU. The test site contributes no training rows. Accept predictions at or above 0.30 in descending order and assign remaining points when at least 60% of that proposal is still available. Tests also included thresholds 0.45 and 0.60. The two network support variants add candidate overlap and coverage features from their default predictions. These trials reuse the same four folds to compare ideas. Freeze the choices and use fresh sites before reporting operational accuracy.

The main table uses seed 17. Across seeds 17, 23, 42, 81 and 113, average F1 was 55.22% for fusion, 55.62% with ForAINet support and 55.21% with that support shuffled inside each plot. Actual support won three of five paired runs. These are repeatability checks on the same sites. The gain is too small to justify a regional compute purchase. At a stricter 0.75 point overlap, the seed-17 F1 fell from 35.33% for fusion to 34.99% with ForAINet support. The ranking depends on how much crown purity matters.

Visual review matters most where trees overlap. Under the screening rule of a neighbour within 3 m horizontally and over 2 m taller, fusion recovered 72/217 versus 181/287 elsewhere. Raw 5 cm recovered 107/217. Use the raw groups to look for omissions. On EN22063_10, reference IDs 51 and 52 both favour raw candidate 74, while 58 and 46 both favour 79. Only 51 and 58 match. A second selected crop on EN22063_5 recovered 8, 23, 7 and 9. The seven examples deliberately show successes and failures. Only full-plot scoring contributes to the table.

## Hugging Face and computation

The [SegmentAnyTree](https://huggingface.co/torch-pointcloud/segment-any-tree.for-instance.nibio/tree/965d6be3b9aec87f594d61b540d003af7a498d88) and [ForAINet](https://huggingface.co/torch-pointcloud/forainet.for-instance.prs-eth/tree/ce1571ecd9442652ea3e6d325440d2a1cbb8c459) checkpoint tensors came from the Hugging Face Hub. See weights.py and networks.py for exact revisions and SHA-256 values. Both models received one identical 20 cm grid per plot, 1,034,284 occupied voxels in total. The fourth feature follows the respective model definition, elevation above minimum for SegmentAnyTree and raw elevation for ForAINet. The [upstream architecture](https://github.com/arthurdjn/pytorch-pointcloud/blob/6b4730b346f7313767ff4682eca39fee5464709f/src/torch_pointcloud/models/forainet.py) uses sparse convolutions. This experiment used a local NumPy CPU implementation. Direct small-grid convolution and transpose checks passed. Every floating checkpoint parameter was consumed. Native spconv logits, offsets, proposals, final masks and CUDA timing have not been matched.

This adapter uses SciPy connected components on shifted points within 0.3 m without the upstream neighbour cap, scikit-learn mean shift with bandwidth 0.6, learned proposal scoring and greedy suppression at 0.30 IoU. The test's four score and minimum-size settings were 0.60/100, 0.60/30, 0.35/30 and 0.10/10. Threshold units are voxels. Standard inference and proposal decoding totaled 266.87 and 311.80 CPU seconds respectively. Selection, I/O, feature preparation and scoring were excluded. Relaxing the settings improved SegmentAnyTree to 11.40% F1, with ForAINet highest at 11.28% under the default settings. The unexpectedly poor standalone scores may reflect implementation or domain differences. They cannot rank native models. No new paid jobs or remote uploads of plot inputs for inference were used.

A [prior T4 run](https://huggingface.co/jobs/ahzs645/6b1c721b83f78225c49eb2e0) used a different windowed adapter on a full tile. It covered 84,608,005 source returns, zero missing, unique owners and 93,772 candidate IDs in 38,095.558 seconds. That is approximately US$4.23 at US$0.40/hour before actual billing. This establishes coverage only.

## Can optics help?

Adding return counts and intensity resulted in 55.02% F1. Adding point RGB gave 53.26%. Averaging RGB from returns within 2 m of the highest point of each 0.5, 3 and 10 m cell gave 54.47%, 54.88% and 55.56%. Shifting the 10 m cell origin by half a pixel in x, y or both changed F1 to 55.51%, 55.08% or 53.50%. The apparent gain is unstable. Colour from the point cloud has no new wavelength, second season or independent satellite observation.

In a separate diagnostic we supplied manual crowns to remove segmentation error. Geometry, pulse and RGB reproduced 12 of 201 released species codes on three plot-00 sites. All 26 scored trees at one site had codes missing from its training sites. Released species labels can include model output, so this measures agreement only. Exclude model-generated species fields from any independent field validation.

[Queinnec et al.](https://doi.org/10.1080/07038992.2022.2130742) report Canadian boreal species-group mapping with Sentinel-2 and LiDAR. [Aranguren et al.](https://doi.org/10.3390/rs17122028) identify seasonal red-edge and near-infrared bands. [Hastings et al.](https://doi.org/10.3390/rs12020309) examine how crown architecture affects delineation. A useful BC test would compare LiDAR, optics, and both together on independent plots with species basal area by BEC stratum. Match date, disturbance history and footprint. Keep entire sites out and report spruce and pine errors separately.

## Five research questions applied locally

All five exercises adapt ideas from the literature. None claims to reproduce the authors' datasets, models or accuracy.

1. [Tompalski, BC](https://doi.org/10.3390/f6082608). Keep canopy totals fixed. Divide volume among candidate peaks or estimate positive-volume stem count using a sheet-held-out canopy regression. The latter predicted 245 stems in aggregate against 252 in the field lists. Use three classes below 0.15, 0.15 to below 0.35 and at least 0.35 m³. Mean plot total variation, half the sum of absolute volume-share differences, fell from 33.4 percentage points for equal volume to 25.1 for height cubed and 23.3 with training-stem quantiles. The latter had 58.5% absolute volume error summed across bins. This is a distribution scenario and cannot identify the merchantable stems.
2. [White, Alberta](https://doi.org/10.5558/tfc2014-072). The Rust scale check detected offsetting +15 and −15 m³ errors, zero bias and 10% absolute error. It rejected inconsistent footprint IDs. These were synthetic records. Real block geometry, post-harvest scale, utilization, deductions and load reconciliation remain required.
3. [Montzka, Washington](https://doi.org/10.3390/rs17101761). Compare live VRI 17.5 cm on each intersected plot, weighting polygon densities by intersection area and normalizing the small circle-area differences. On 12 common plots, VRI had +44.0% bias and 69.8% absolute error. Canopy had −1.6% and 40.3%. Absolute error is summed absolute plot error divided by total observed volume. VRI projection years and observation dates can differ. These are different plots from the earlier eight-plot comparison.
4. [Temesgen, Oregon](https://doi.org/10.3389/ffgc.2021.745916). Simulate independent Bernoulli inclusion of field stems at four fractions with 2,000 realizations each. Direct volume is the sum divided by the sampling fraction. The direct weight is canopy MSE divided by canopy MSE plus direct variance. Estimate canopy MSE per hectare on other sheets using inner sheet exclusions. Estimate the squared-volume sum from retained trees or smooth it using a canopy regression fitted on other sheets. At 30% inclusion, sample alone gave 29.7% mean absolute error, equal weighting 25.6%, sample-derived variance 28.0%, and smoothing 25.1%. At 15%, equal weighting won. The exercise uses listed stem totals, which differ by 0.141 m³ on plot 4045252 from the compiled target. This is a simplified composite estimator. A real Fay–Herriot fit would require stand estimates and defensible design variances. The percentages do not prescribe cruise intensity.
5. [Penner, Canada](https://doi.org/10.1093/forestry/cpad033). Split peak-height cubes at 55%, 70% or 85% of plot P95 and fit separate slopes for lower and upper field volume. Absolute error was 47.8%, 46.0% and 52.8% compared with 48.7% for one pooled predictor. The baseline canopy predictor still performed better. The 12 plots occupy 0.642 ha across six LiDAR sheets, with each test sheet excluded from the local fit.

The companion evidence archive contains the input tables, point IDs, scripts, results, model provenance and inspection examples. See [the API crosswalk](PORT.md) for the Rust scope. These findings support planning research only.

Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), [BorFIT](https://doi.org/10.1594/PANGAEA.980505), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). BC returns were normalized, filtered, voxelized, analysed and recoloured. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia.
