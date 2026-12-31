# Individual-tree method benchmark (Colab)

Runs the individual-tree methods on stratified plots of one LidarBC tile that has a FAIB enhanced-inventory
product, times each from outside, and scores it against FAIB's treetops and the VRI polygon. Findings:
`docs/research/lidar-tree-method-benchmark-2026-12-04.md`.

Run on a Colab GPU runtime with Drive mounted (`colab drivemount`); everything lives in `/content/tb`, and
built environments, weights and results are kept on Drive under `pgmaps-tree-benchmark/`.

1. `bash setup.sh base`, then `satv2`, `legacy` (ForestFormer3D and SCATR-ITS share one CUDA 11.6 build; it
   installs `reqs-ff3d.txt` and `reqs-scatr.txt`) and `treeiso`. A stage restores its environment from Drive
   when one is kept.
2. `bash weights.sh`: ForestFormer3D (Zenodo, checksum checked) and SCATR-ITS ALS-XL-20 weights.
3. `python3 prepare.py /content/tb/data`: downloads the tile and FAIB's product, reads VRI, picks and crops the
   plots, writes `plots.json`.
4. `python3 run_bench.py [methods] [--plots p1,..] [--runs N]`: one measured job at a time (`measure.py`),
   resumable, copied to Drive as each finishes. Runners: `lidr_one.R`, `faib_chm_tops.py`, `run_treeiso.sh`,
   `run_satv2.sh`, `run_scatr.sh`, `run_ff3d.sh` (with `snap_labels.py`).
5. `python3 score.py data results results/results.json`, then `python3 build_report.py data/plots.json
   results/results.json report.md`.

After the benchmark (sections **How far the methods' trees and crowns overlap**, **Why ForestFormer3D found
no trees** and **Can R be dropped?** of the write-up):

- `python3 compare_methods.py DATA RESULTS OUT`: each method's tops and crowns against every other's and
  FAIB's (`overlap.json`), with the figures drawn by `compare_figures.py`.
- `python3 ff3d_patch.py`: adds the environment switches `FF3D_SCORE_TH`, `FF3D_EDGE_SHARE` and `FF3D_DEBUG`
  to ForestFormer3D's prediction step (inert when unset); `run_ff3d.sh` reads `FF3D_SCALE`, and
  `bash ff3d_sweep.sh OUTROOT "p4 p2" "name:TH:EDGE_SHARE[:debug[:SCALE]] ..."` runs settings.
- `py_trees.py` (Python) and `rs_trees/` (Rust, `cargo build --release`) rewrite the R CHM methods from their
  papers, with the same outputs as `lidr_one.R`. `bash lang_bench.sh PLOTS OUT REPS` times all three on the
  same cores, and `python3 compare_ports.py DATA REF CAND OUT.json [r_ py_]` sets one against another.

`bash model_sizes.sh [DIR]` (no GPU needed) fetches the 3D models' released weights and prints each file's
parameters and bytes (section **How big the models are** of the write-up).

The field check (section **Against FAIB's field plots** of the write-up), on FAIB's permanent sample plots:

1. `python3 gt_select.py OUT`: the plot search. FAIB's ground plot compilations (PSP, OGL-BC) and LidarBC's
   tile index give `OUT/manifest.json` (plot visits whose live trees are mapped, measured within a year of a
   flight) and `OUT/trees.csv` (their tree rows).
2. `python3 gt_prepare.py OUT/manifest.json OUT/trees.csv GT`: reads each tile's header, downloads the tiles
   whose points reach their plots, crops 40 m round each plot centre (`GT/plots/<site>.laz`) and places the
   trees by azimuth and distance (`GT/field/<site>.csv`, `.json`). About an hour for 183 tiles on Colab.
3. `bash gt_run.sh GT fast|scatr|satv2|all`: the six CHM methods in Rust, lidR's Li 2012, SCATR-ITS and
   SegmentAnyTreeV2 v3 on every crop, into `GT/results/<method>/<site>/`.
4. `python3 gt_score.py GT OUT.json`: matches each method's trees to the field trees and prints the tables;
   `python3 gt_score.py --report OUT.json` prints them again from a saved run.

`run_ff3d.sh` patches two lines of the ForestFormer3D clone (an unset variable on empty train lists, a missing
`import torch` in `tools/test.py`) and ignores `test.py`'s exit code, whose metric fails on unlabelled input
after the prediction is written. Never commit the tile, crops, labels or results.
