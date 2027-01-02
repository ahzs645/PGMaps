# Replaying the external model comparison

BC-model-review.html is self-contained. The evidence package contains the frozen predictions on the elevated points, the summary tables, and the PGMaps scripts. It omits upstream source, weights and the full point clouds. The measurements are for research. Follow the release-specific licences linked in README.md.

## Reading the evidence

- comparison.csv covers all plots, the other twelve plots and each site separately. external-summary.csv is pooled. external-plots.csv and external-trees.csv retain individual scores. The best candidate for a tree can differ from its unique match.
- TreeLearn 10 m is IMHF3G. TreeLearn small is TYZJ4E. SCATR means ALS-XL-20-pts, SCFI means FIV2 and FF3D means ForestFormer3D. rank denotes the existing ranker, plusFI adds FIV2, pair adds both FIV2 and FF3D, and hybrid adds all five. The earlier column, graph, sat and fora predictions remain available.
- tree-boundaries.csv and shared-returns.csv trace best IDs, missing returns, foreign returns and off-screen totals. timing.csv uses the elevated point count even though model inference also used the lower points.
- stability.csv and stability-trees.csv compare FIV2 on EN22063_10. SCFI and again are two three-thread runs. single1 and single2 are single-thread repeats. The single-thread directory holds the complete FIV2 sensitivity run. It retains the original FF3D inputs to isolate the change in FIV2.
- rerun.csv records secondary ALS checks. slow uses the initial attention implementation and one CPU math thread. validation is the main three-thread pass. sensitivity also uses chunked normalization, after the EN22071 plots. Plot order, threading and sparse operations can all affect outcomes. These checks do not isolate a single cause.

## Rescore the saved masks

Use Python 3.12 and the two earlier evidence archives, Gaffney-trials-evidence.zip and Tree-separation-results.zip. Extract them into their own directories. The commands below assume the three unpacked directories are siblings and start in the new evidence package. For a repository checkout, point lidar at the absolute scripts/lidar directory.

```sh
export lidar="$PWD/code"
export d="$lidar/forestry-trials/separation"
export ext="$lidar/forestry-trials/external"
export EVIDENCE="$PWD/../Gaffney-trials-evidence/evidence"
export PREVIOUS="$PWD/../Gaffney-trials-evidence/result"
export w="$PWD/../Tree-separation-results"
export PYTHONPATH="$d:$lidar"
export REPORT="$PWD"
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m pip install numpy==2.5.4 scipy==1.18.1 scikit-learn==1.8.0 matplotlib==3.11.2
python "$ext/verify_external.py"
python "$ext/score.py"
python "$ext/review.py"
python "$ext/sections.py"
python "$ext/repeat.py"
```

The first command after installation checks the stored tables before any outputs are replaced. Optional browser_check.py uses Playwright and /usr/bin/chromium. A fresh rendering can differ slightly between systems.

## New inference

Run in a new working directory with the preceding absolute variables still set. The commands fetch the seven public files and pinned source trees. No third-party job is submitted. The adapters load the trained tensors in weights-only mode after removing unrelated training logs. Source checks guard against upstream code drift. Keep inference separate from the saved evidence.

```sh
export las="$PWD/bc"
export PYTHONPATH="$PWD/TreeLearn:$d:$lidar"
python -m pip install torch==2.9.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install spconv==2.3.8 cumm==0.7.11 jakteristics==0.6.2 'laspy[lazrs]' tqdm torch-geometric==2.6.1
python -m pip install torch-scatter==2.1.2+pt29cpu torch-cluster==1.6.3+pt29cpu -f https://data.pyg.org/whl/torch-2.9.0+cpu.html
python "$lidar/borfit_reference.py" "$las"
python "$ext/fetch.py"
python "$ext/extract.py" SCsp SCnet FIsp FInet FF
python "$ext/run_treelearn.py" IMHF3G
python "$ext/run_treelearn.py" TYZJ4E
export OMP_NUM_THREADS=3 MKL_NUM_THREADS=3 MALLOC_ARENA_MAX=2
first="EN22063_10 EN22063_0 EN22063_1 EN22063_5 EN22065_0 EN22065_1 EN22065_10 EN22065_5 EN22069_10"
last="EN22071_0 EN22071_1 EN22071_10 EN22071_5"
MODEL=SCATR python "$ext/run_scatr.py" $first
MODEL=SCATR BOUNDED=1 python "$ext/run_scatr.py" $last
MODEL=SCFI python "$ext/run_scatr.py" $first $last
python "$ext/run_forest.py" $first $last
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
for v in plusFI pair hybrid; do VARIANT=$v python "$ext/hybrid.py"; done
python "$ext/score.py"
python "$ext/verify_external.py"
```

For the sensitivity analysis, repeat FIV2 with OMP_NUM_THREADS and MKL_NUM_THREADS set to 1 in a separate copy of the inference directory. Keep the same plot order. Refit plusFI and pair there, holding FF3D fixed, then run score.py SCFI plusFI pair. Record repeated masks apart from the main run. Do not mix files while the ranker is building its features.

## Add SegmentAnyTreeV2

Run this after New inference, in the same directory and with the same variables. It leaves the frozen comparison unchanged. Scoring writes external-*.csv, so score in a copy if you want to keep the earlier tables.

```sh
python -m pip install torchvision==0.24.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install timm==1.1.0 addict==2.4.0 einops==0.8.2 numba==0.68.1 SharedArray==3.2.4 yapf==0.43.0 psutil wandb
python "$ext/fetch.py" SegmentAnyTreeV2 SAT2
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python "$ext/run_satv2.py"
for v in plusSAT satOnly; do VARIANT=$v python "$ext/hybrid.py"; done
python "$ext/score.py" SCFI SAT2 plusFI plusSAT satOnly
```

On the saved archives with the frozen SCFI masks this gives 73.09% for plusSAT and 71.13% for satOnly. Masks from a new inference run will score somewhat differently.

Set STEP=3 before run_satv2.py for upstream's window spacing. To prepare the northern plots, run borfit_reference.py with --manifest borfit-north.csv.
