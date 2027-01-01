# PGMaps timber-volume validation audit and reconstructed observations

## Scope and reproducibility

This audit reads branch `claude/clever-pasteur-t61xnf` at commit **`b40aed71e60ba119349f1db502ef553250f14063`**. It does not change the repository, merge the branch, or claim that the branch is deployed. The principal study is [the validation report](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/docs/forestry-timber-volume-validation.md); its [README](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/scripts/timber-volume-validation/README.md) explicitly calls the Python programs research scripts outside the app and CI.

The study-ready observations are in `evidence/plots_all_reconstructed.json` in the parent `timber-volume-followup` package. There are **150 rows and 150 unique sites in 131 tiles** before the study exclusions, and **147 rows** after reproducing those exclusions. The frozen JSON is 5,294,035 bytes, with SHA-256:

`331cdd1a290f81bb48945d775f024472084a3d6f6c1a29e1551a6e5d08f4cd03`

This is a **fresh retrieval and reconstruction**, not a claimed byte-identical copy of the original study inputs. The repository did not commit its selected observation matrix, source hashes, fitted predictions, or full work directory. The package preserves plot-input hashes in `evidence/input-manifest.json`, and the matrix embeds the CSM archive metadata, per-archive band names and hashes, VRI response properties, exact request URLs and retrieval times. The original reconstruction cache is `/workspace/scratch/1179f0739744/work/volume-validation`; references below to `vexp/` and `plots/` mean that cache. Its individual TIFFs and raw CSVs need not be downloaded again to run the packaged model comparisons. The acquisition script retrieves only CSM raster members, not raw point clouds or the large BEM/CHM products. All 131 CSM retrievals and 150 VRI requests succeeded. ESA CCI was deliberately omitted and remains null; the matrix is intended for the new comparison runner, not an unmodified invocation of the original CCI-dependent analysis script.

### Numerical reproduction check

`research/reproduce_original.py` uses the exact original five-term OLS model, zero-clipped predictions, ordered 147-observation cohort and random seed. Its eight comparisons share the same random fold assignments or TSA groups. The full statistics and verified units are in `results/original-reproduction.json`.

| Metric support and validation | Legacy sampling RMSE (m³/ha) | Corrected sampling RMSE (m³/ha) |
|---|---:|---:|
| Nine-cell means; original random five-fold split | 75.519 | 75.164 |
| Nine-cell means; leave one TSA out | 81.543 | 81.361 |
| Single 20 m cell; same random five-fold split | 91.462 | 86.653 |
| Single 20 m cell; leave one TSA out | 102.605 | 93.871 |

The reconstructed legacy nine-cell results round to the report's **76 and 82 m³/ha**. The corrected CRS extraction changes those nine-cell results by less than 0.4 m³/ha, while single-cell TSA RMSE falls by 8.734 m³/ha. This supports the original table's numerical reproducibility while retaining the scientific limitations described below. The study-mask VRI baseline has n=142, RMSE 114.520 m³/ha and bias −7.406 m³/ha. Raw published VRI values, dropping all missing values, have n=134, RMSE 111.655 m³/ha and bias −1.256 m³/ha. These two VRI summaries have different cohorts and should not be interpreted as a paired improvement.

## What was actually sampled

[plot_volumes.py](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/scripts/timber-volume-validation/plot_volumes.py) selects the visit closest in absolute year difference to the tile flight. [csm_at_plots.py](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/scripts/timber-volume-validation/csm_at_plots.py) then retains samples with a usable 12.5 cm reference volume and gaps from −10 to +2 years. The original filters reproduce 150 rows here. Every site is unique, so this reconstruction does **not** exhibit the particular leakage mechanism of placing repeat visits to the same site in different folds. That does not establish spatial independence.

The selected observations have measurement years 2013–2025 and LiDAR acquisition years 2023–2025. Actual signed gaps are −10 through 0; there are no post-flight field observations in this reconstruction. Before exclusions, five pairs of locations are within 100 m and 35 pairs are within 2 km; the closest pair is approximately 40 m apart. These pairs may share local stand conditions or source pixels. Random row splitting therefore gives a weaker geographic-transfer test than blocked or buffered splitting.

The retained sample has the following composition:

| Establishment | Retained rows |
|---|---:|
| PSP_G | 70 |
| PSP_R | 15 |
| Supplementary | 60 |
| VRI | 2 |
| **Total** | **147** |

It spans 11 TSAs: 100 Mile House 50; Quesnel 24; Williams Lake 14; Fort St. John 13; Dawson Creek 12; North Island 10; MacKenzie 9; Arrowsmith 8; Kamloops 4; Prince George 2; and Sunshine Coast 1. This is an availability sample inside published LiDAR tiles. It is not a probability sample supporting province-wide accuracy or TSA inventory conclusions.

The three exclusions are recorded in `vexp/cohort-audit.json`. Sites `2069120` and `6001682` are removed by the harvest rule, and `6001585` lacks usable LiDAR metrics. The harvest code is `harvest_year >= measurement_year - 1`, not strictly “harvested since measurement.” For `6001682`, the current VRI harvest date is 2013 and the plot measurement is 2014. The report's plain-language description of both exclusions as subsequent harvest is therefore too strong. A new benchmark should retain the original filter for comparison and separately evaluate a clearly dated disturbance rule.

## Reference volume is compiled merchantable volume

The response variable is `ntwb125`: non-PSP `VHA_NTWB_LS` or PSP `VHA_DWB_LIV`, at the 12.5 cm utilization class. Both represent net merchantable live volume per hectare, excluding a 30 cm stump and a 10 cm inside-bark top. They are **compiled plot volume estimates**, rather than direct physical measurements of all wood in the sampled area. Their loss adjustments are not identical: the PSP dictionary describes BEC-based decay, waste and breakage factors; the non-PSP dictionary describes cruiser-called losses. The non-PSP compilation also publishes a distinct NVAF-adjusted field.

The official dictionaries are retained in `plots/`, and their source URLs and hashes are in the manifest. These distinctions matter when comparing net merchantable, gross merchantable, whole-stem, growing-stock and biomass-derived quantities. A model trained against `ntwb125` inherits that target. It cannot acquire a different utilization threshold or gross/net definition simply by changing its display label.

Missing 17.5 cm live or dead fields are coerced to zero in the original AVAST analysis. That mixes known absence with unavailable reference components. A stronger AVAST comparison should explicitly state which reference parts are present and use a complete-case or partial-evidence analysis.

## Spatial support and coordinates

The documentation's description of “0.04–0.1 ha plots versus a 0.36 ha window” is incomplete. The retained observations include **89 fixed-area single-plot visits** and many five-subplot clusters. In the pre-exclusion sample, there are 58 variable-area visits and 61 five-subplot visits. Variable-area expansion factors are based on basal-area factors and plot weights, so no single fixed plot-area number describes all these references. Published fixed main areas also include values below 0.04 ha and above 0.1 ha.

Exact support information is retained without reducing all records to a nominal area:

| JSON location | Meaning |
|---|---|
| `visit.NO_PLOTS` | Published number of plots in the visit |
| `visit.SAMP_TYP` and `samp_typ` | Published sampling type |
| `subplots` | Individual plot-header rows for that visit |
| `subplots[*].PLOT_AREA_MAIN` | Main fixed-area plot hectares, where applicable |
| `subplots[*].PLOT_AREA_SUBPLOT` | Subplot area, where applicable |
| `subplots[*].V_BAF`, `F_RAD`, `PLOT_WT` | Variable-area or fixed-radius design and weights |
| `compiled_by_util` | All published compilation columns at each utilization class |

There are **62 retained observations within three years before the flight; all 62 are fixed-area single plots**. Thus a recent-only improvement is also a sample-design and composition change. It should not be attributed solely to reducing the date gap. Comparisons should use the same paired cohort and explicitly show this confounding.

The original model averages the metric values from nine 20 m cells. A mean of nine cell percentiles or skewness values is not the percentile or skewness of all returns pooled across that window. Likewise, the product of mean height and mean cover is not the mean of their cellwise products. [tile_volume.py](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/scripts/timber-volume-validation/tile_volume.py) fits on these averaged predictors and applies the resulting coefficients to individual 20 m cells. That changes predictor support and warrants a separate single-cell sensitivity analysis.

The original extractor directly passes EPSG:3005 plot coordinates to `ds.index`, while the retrieved rasters declare the CSRS BC Albers horizontal CRS. The reconstruction transforms the coordinates into each raster's actual CRS. **Fourteen of 150 samples move to a different cell**. To distinguish replication from correction, the matrix contains:

- `csm1` and `csm9`: transformed-coordinate extraction, with a boundless centered 3×3 window and missing-cell masking.
- `csm1_legacy` and `csm9_legacy`: the original direct-XY sampling behavior.
- `csm9_valid_counts`: per-band valid-cell counts for the corrected window.
- `csm_support`: native CRS and coordinates, corrected and legacy row/column indices, and nominal cell/window areas.

No selected center is within one raster cell of the raster boundary. Nevertheless, internal no-data cells reduce the valid nine-cell support for some observations. For retained `chm_p95`, 142 windows contain nine valid cells, two contain eight, one contains seven, and two contain six.

All 131 fresh archives contain 60 bands. Their names CSV files have three byte hashes, but their ordered band names agree. This was checked separately for every archive. The original extractor instead carries the first archive's names forward, and a cache-only restart can fall back to generic band labels. A production adapter should validate band names against each input rather than assume a province-wide immutable schema.

## Model evaluation and transferred models

[analyse.py](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/scripts/timber-volume-validation/analyse.py) fits a five-coefficient linear model using an intercept, p95, p95×cover, cover and height standard deviation; predictions are clipped at zero. The “five-fold” split is a seeded random assignment of integers to rows. It is not a spatial split. The leave-one-TSA-out calculation is a more relevant geographic-transfer exercise, but it has no spatial buffer or acquisition-block separation, and some held-out TSAs have very few observations.

The published statistics mean:

- Bias is mean(prediction − reference).
- RMSE is the square root of mean squared residual.
- Percent bias and percent RMSE divide those quantities by the cohort's **mean reference volume**. They are not mean percentage error or MAPE.
- R² is `1 − SSE/SST`, computed from the held-out predictions. It is not squared correlation and can be negative.

The original main VRI row has 142 usable observations while the LiDAR row has 147. Those results should be described as different-cohort comparisons until recomputed on common complete cases. [robust.py](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/scripts/timber-volume-validation/robust.py) also treats missing VRI values as zero, unlike the main table, so its VRI sensitivity results do not preserve the main-table missing-value semantics.

The claim that 82 m³/ha RMSE is “about half” of VRI's 115 m³/ha is not supported by those numbers. It is approximately **29% lower**, before resolving the cohort mismatch. The zero or small average bias across these plots does not establish block-volume accuracy, a ±5% guarantee, or an upper bound on plot error. Spatially correlated and systematic errors do not disappear merely by aggregating more cells. Choosing a model after inspecting this same validation study also requires an independent confirmation dataset before calling the selected method validated for deployment.

The transferred Montmorency calculation has genuine predictor and target transfer limitations. Crucially, the FAIB names descriptions identify `chm_p95`, `chm_ske` and `chm_std` as **point-cloud return statistics**, despite the `chm_` prefix. They should not be dismissed as CHM-surface-only measures. The unresolved mismatch is that the transferred model uses return cover above 2 m, whereas `1 − dns_gap` in the current FAIB archive is the fraction above **1.3 m**; there are also geography, stand, reference-target and nine-cell-support differences. The reported bias tests this particular adaptation, not the universal transferability of international LiDAR models.

The CCI result similarly tests one fixed conversion (`0.7 / 0.4`) against dated merchantable and whole-stem references with different support. It does not establish that all biomass products or locally calibrated biomass-to-volume models have no useful information.

## Whole-tile comparisons and application semantics

The whole-tile model is fitted to **all 128 interior observations** and applied to the three tiles with the most training plots. These are demonstrations of model application and GIS arithmetic, not independent validation of actual tile wood volume. The committed [lidarTile.test.ts](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/src/lib/forestry/timberVolume/lidarTile.test.ts) checks the Williams Lake fixture only. Its volume assertion uses `toBeCloseTo(45050, -1)`, a tolerance of about 5 m³, and its supported-area assertion allows approximately 0.5 ha. This verifies a useful integration path but does not independently validate the fitted forestry model or all three tiles.

The tile table's percentage differences are **not arithmetic errors**. The displayed m³/ha values use each source's own supported area; the percentages use the ground where both sources have a value. [compare.ts](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/src/lib/forestry/timberVolume/compare.ts) sums both estimates on the same eligible raster-cell centers. [Panes.tsx](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/src/pages/dev-forestry-volume/Panes.tsx) displays the common hectares and both common-support densities; the markdown table omits those quantities. Preserve the denominator distinction and add common hectares and common totals to the report. The table also needs an explicit VRI utilization rule, since the trained LiDAR target is net 12.5 cm volume.

[rasterArea.ts](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/src/lib/forestry/timberVolume/rasterArea.ts) uses cell-center inclusion, not fractional polygon/cell intersection. When counted cell area exceeds polygon area, it rescales totals and support downward; the common-footprint calculation does not apply that same rescaling. Overlapping imported raster windows are not deduplicated by this iterator. These are specific geometry risks for small or irregular arbitrary AOIs, to test separately from model accuracy.

Finally, [methods.ts](https://github.com/ahzs645/PGMaps/blob/b40aed71e60ba119349f1db502ef553250f14063/src/lib/forestry/timberVolume/methods.ts) does allow a biomass scenario to become the “best available” result if it is the only usable estimate. That contradicts the report's “never a fallback” statement, although the returned reason labels it a scenario. Imported evidence also receives first rank without a target-definition or validation-quality check. The ranking should distinguish a file's presence from evidence that it measures the requested volume quantity.

## What this reconstruction enables next

The parent comparison runner can now evaluate candidate methods on paired complete cases, preserve plot type and date metadata, compare corrected and legacy extraction, and separate 20 m from nine-cell predictors. The meaningful next checks are grouped and buffered geographic transfer, same-cohort date sensitivity, fixed single-plot sensitivity, train-only preprocessing and retransformation, and VRI-plus-LiDAR hybrids. Those calculations should publish held-out predictions and cohort definitions alongside aggregate statistics. A successful unit test of imports, projection, clipping or arithmetic remains a software result; an out-of-area holdout against a clearly defined compiled plot target is a scientific validation result. Neither alone validates operational block or provincial totals.
