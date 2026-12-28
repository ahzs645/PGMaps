# PGMaps inventory trial replay

Open Gaffney-inventory-trials.html after downloading, or use the PDF briefing in the project folder. The second page has four selectable scenes with synchronized tree views. Drag a panel, choose the method, select a tree to isolate its closest ID, and use Zoom to inspect nearby returns. Scores always use all eligible returns. The saved examples are illustrative. Read forest-inventory-rs/TRIALS.md for the decision, assumptions, corrections, data credits and open validation work.

## Repository layout

The [trial findings](../forest-inventory-rs/TRIALS.md) and [Rust crate](../forest-inventory-rs/README.md) are maintained alongside these scripts. The workspace evidence archive is named Gaffney-trials-evidence.zip. The source tree omits coordinates, point clouds and model files. The archive includes a stand-alone copy of the parent folder's score_crown_review.py. To use the current repository scripts against a fresh extraction, run from the extracted root, set PYTHONPATH to the absolute scripts/lidar directory and invoke the desired script by its absolute path. Keep the extracted viewer templates with the corresponding report code.

## Short offline check

Extract the evidence ZIP into an empty working directory. Run the commands from there. The code copy in PGMaps relies on the evidence ZIP for the data and frozen predictions. The Rust crate sits next to the research scripts in the archive. Use Python 3.12 with requirements.txt and Rust 1.85 or later. R is unnecessary. Check the original hashes before running the analyses, which replace output files in the extracted copy.

```sh
sha256sum -c CHECKSUMS.sha256
python -m pip install -r requirements.txt
python verify.py
python report.py
```

## Rerun the research

```sh
export EVIDENCE="$PWD/evidence"
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
export CARGO_TARGET_DIR="$PWD/target"
cargo test --offline --release --manifest-path forest-inventory-rs/Cargo.toml
cargo build --offline --release --manifest-path forest-inventory-rs/Cargo.toml
export EXE="$CARGO_TARGET_DIR/release/pgmaps-forest"
"$EXE" scale forest-inventory-rs/examples/scale.csv
python pathways.py
python spectral.py
python hybrid.py
python counts.py
python diameter.py
python products.py
python rescue.py
python air.py
python support.py
python examples.py
python audit.py
python verify.py
python report.py
```

Add --features gdal to the Rust test command for the optional GIS build with GDAL, PROJ and GEOS installed. The synthetic scale example is deliberately independent of the study data. Running check.py is optional. It uses Playwright, /usr/bin/chromium and PyMuPDF and writes the PDF and inspection images. Set REPORT to the same output directory for report.py and check.py. The default HTML path is the current directory.

## Checkpoint verification

Saved mask and feature arrays allow the above tests without model downloads. To reproduce the separate sparse network checks, use the same EVIDENCE path and put the pinned, hash-checked sat.safetensors and fora.safetensors in WEIGHTS. Review their model cards before reuse. The following example downloads about 91 MB from Hugging Face. The extra dependencies pertain only to gpu_check.py. Install a platform-appropriate PyTorch build.

```sh
export WEIGHTS="$PWD/weights"
mkdir -p "$WEIGHTS"
(cd "$WEIGHTS" && python ../weights.py)
python gpu_ref.py
python layout_check.py
python -m pip install torch==2.9.1 safetensors==0.8.0 spconv==2.3.8 cumm==0.7.11
python gpu_check.py --unchanged-1x1
python gpu_check.py
```

The first spconv run documents the gap with untouched weights. The second uses the basis probe to align the pointwise projections with the NumPy convention. The --cuda switch requires a CUDA PyTorch build and a compatible CUDA spconv wheel instead of the CPU packages. It refuses CPU fallback. It only checks tensors on the frozen crop. Use the full upstream proposal and clustering pipeline for end-to-end validation. The original CPU decoder and its scoring settings are under evidence. To rerun the entire adapter, supply the two weight files in evidence and run PILOT=pilot python networks.py sat fora there. The complete earlier source history, including earlier candidate processing, is linked from TRIALS.md.

## File guide

- inputs holds the earlier BC stem lists, paired-tree attributes, plot and hectare summaries, VRI pieces, top caches, crown matching flags, fixed products and airborne crops. Raw LAZ extraction is outside this replay. BC-plots.csv records field dates and coordinates. BEC and diameter reference values are fixed inputs from earlier work.
- satellite contains 63 small crops with coordinates, URLs, masks or bands and scaling metadata. The three STAC responses are in the root. spectral.py uses the crops offline. scenes.py and optical.py are optional acquisition utilities for the public STAC service and COGs. Scene choices can change when repeating the query. Retain the included inputs for the published comparison.
- evidence/pilot holds normalized BorFIT clouds. evidence/out contains candidate features, previous CPU IDs, 20 cm grids and inverse point mappings. Prior tables ranking.csv and previous-simulation.csv under result are retained for comparison. All other study tables use the current scripts.
- result/counts.csv, counts-holdouts.csv and fold-sensitivity.csv provide pooled and grouped diagnostics. The lo and hi columns in counts.csv give the minimum and maximum block projection after dropping a calibration group each time. They are not confidence limits. hectares.csv is the one-hectare BC Albers ledger, sorted by absolute disagreement.
- result/volume.csv and species.csv include positional shifts in metres. Calculate the central comparison from rows with both shifts zero. s2.csv contains per-footprint spectral observations. basal-shares.csv contains the four group predictions per plot.
- result/common.csv, constrained.csv, disagreement.csv, layers.csv and simulation.csv are the literature adaptations. sectors.csv contains the 5,000-repeat alternatives. nearby.csv stores the paired geographic check. structure.csv contains 19 individual tests plus inner-fold selection.
- result/rescue.csv and support.csv summarize three fits. Their plot details include unit-scale F1, while summary F1 is in percent. Tree details and saved label arrays are for seed 17. Negative matched_id means no unique match. The previous network labels are CPU adapter outputs. air-transfer.csv uses field proximity only.
- result/diameters.csv, classes.csv, gross.csv and paired-estimates.csv cover the 512 paired stems. products.csv uses the separate 243-stem sample. Only the synthetic scale values appear in synthetic.csv. No result is a cruise, harvested volume, assessed timber value or approved provincial product.
- result/browser.log, rust-final.log, gdal-final.log, scale.log, layout-check.csv, sparse.log, the unchanged projection log and JSON comparisons preserve test evidence. The original failed projection check remains as first-attempt.log. The standard model control is expected to differ from the adapter.
