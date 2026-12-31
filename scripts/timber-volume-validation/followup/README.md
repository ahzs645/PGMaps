# PGMaps timber-volume research continuation

> **In this repository.** Received 2 December 2026 and checked in PGMaps
> (`docs/forestry-timber-volume-validation.md`, **The follow-up benchmark**). The input matrix is
> committed gzipped: `gunzip -k evidence/plots_all_reconstructed.json.gz` first. The 7 MB
> `results/predictions.json` and the PNG figure are left out; the run regenerates them. Pin
> `scikit-learn==1.8.0`: under 1.9 `GroupKFold` assigns the 50 km blocks to folds differently and every
> `spatial50km_buffer2km` figure changes. `fold_spread.py` measures that spread over 20 assignments
> (`results/fold_spread.json`).

Start with **PGMaps-timber-volume-next-methods.md**. It contains the findings,
new calculations, primary-source links and implementation priorities.

This package reviews PGMaps commit `b40aed7` and supplies an independent research
benchmark. It does not deploy a model or change PGMaps main.

## Included

- A frozen reconstruction of 150 selected public BC observations; 147 meet the
  original analysis filters. Raw numeric VRI comparisons use 134 observations.
- Twelve benchmark variants, including two VRI baselines, with 246 metric records
  and 23,874 saved out-of-fold predictions. Repeated subset definitions are
  explicitly identified; these are not 246 independent experiments.
- A common-test-set check for the 51 recent single fixed-area observations.
- A replay of the original reported linear-model results.
- A figure and full JSON/Markdown results, plus independent numerical verification.
- A registry of 12 additional calculation pathways and detailed source notes.
- A 38-plot coastal BC dataset extracted from a published supplement, with a
  different volume definition. It was not pooled with the FAIB observations.
- Verified NTEMS download/service-access evidence; no national volume raster.

## Re-run the frozen benchmark

Use Python 3.12 or a compatible environment. From the extracted package directory:

```bash
python -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python compare_models.py evidence/plots_all_reconstructed.json --output results
.venv/bin/python summarise_results.py
.venv/bin/python research/reproduce_original.py
```

The requirements specify compatible ranges. Exact versions used for the saved
run are recorded in `evidence/environment.json`; use matching versions when exact
numerical reproduction matters. The input hash is in `results/metadata.json`.
No network access is needed to rerun the benchmark on the packaged matrix.

`compare_models.py` uses fixed screening hyperparameters. Every learned scaling,
calibration coefficient and smearing factor is fitted inside the training fold.
The random split replicates the original study; stronger comparisons hold out
whole TSAs or 50 km blocks with a 2 km training exclusion buffer. Missing raw VRI is
never converted to zero. The separate study-masked baseline excludes explicitly
non-treed records according to the original rule; numeric values on those
records are also retained in the raw baseline.

The recent and recent-single-fixed cohorts contain the same sites. Their
duplicate TSA results are not independent corroboration. RMSE percentages are
relative to the observed mean, not prediction intervals or block-level accuracy.

## Optional fresh public-source reconstruction

The frozen matrix is sufficient for reproducing the reported comparisons. A
fresh fetch can change data, metadata, timestamps and results. The optional
scripts below download public plot tables, dictionaries, the LiDAR product index,
and only the canopy-structure TIFF members of relevant provincial ZIPs. They do
not download raw LAS/LAZ or the national 9.63 GB NTEMS raster.

```bash
.venv/bin/python -m pip install -r requirements-refetch.txt
.venv/bin/python evidence/download_plot_inputs.py
WORK="$PWD/evidence" .venv/bin/python evidence/plots_in_tiles.py
WORK="$PWD/evidence" .venv/bin/python evidence/plot_volumes.py
.venv/bin/python evidence/reconstruct_plot_metrics.py
.venv/bin/python compare_models.py evidence/vexp/plots_all.json --output results-refetched
```

`plots_in_tiles.py` and `plot_volumes.py` are preserved from the cited PGMaps
commit. `reconstruct_plot_metrics.py` adds per-archive band validation, native-CRS
sampling, valid-cell counts, legacy metrics, full plot/visit design metadata and
cached source requests. The original input-manifest paths record where the
research retrieval occurred; the URLs and hashes identify the source bytes.
The portable refetch wrapper has been syntax checked; it was not used to repeat
the entire download a second time.

## Important interpretation limits

The 147-reference cohort contains single plots and multi-plot clusters, fixed and
variable area designs, different net-volume compilation conventions and lags up
to 10 years. The strict-date comparison also changes program and geography. The
51 recent paired references include only two in Prince George TSA. The new log
model is an exploratory candidate and fails across the broad cohort; do not
promote it to a province-wide default from these results.

The three source-study tile imports are arithmetic/model demonstrations, not
independent block-volume validation. No AOI confidence interval is estimated in
this package. Field support, temporal alignment, disturbance and applicability
must be resolved before an operational model is fitted.

## Sources and attribution

FAIB plot tables and LiDAR products are public Government of British Columbia
data; preserve their source metadata and applicable open-government attribution.
Source URLs and hashes are embedded in the matrix and manifests. NTEMS evidence
comes from NRCan's published portal and archive metadata under the Open
Government Licence–Canada.

The coastal supplement is from Kelley, Trofymow and Bone (2022),
https://doi.org/10.3390/rs14092204, an open-access paper. Its extraction metadata
records attribution, targets, plot sizes and limits. The supplement's predictor
selection was performed by the original authors and is not an independently
reproduced feature-selection exercise.

`SHA256SUMS.txt` covers the deliverable files except itself. Intermediate bytecode,
environments, raw point clouds and downloaded national rasters are excluded.
