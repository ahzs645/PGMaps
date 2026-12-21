# Reproduce the Stuart–Nechako drainage check

[Results and field limitations](../../../../docs/research/stuart-nechako-drainage-2026-12-21.md) · [Output fields](NOTES.md)

Run on PAVICS in the completed [paired-sheet pilot](../README.md) directory with its `products/<area>/summary.json`, `streams-1ha.geojson.gz` inside the same area folder and `ref/<area>-streams.json`. Use the pilot's Python environment with pandas, the original `BCTS_ROOT` archive and `code` pointing at the uploaded `pavics-pilot` sources. Start a shell under the same six-CPU affinity limit as the parent experiment. Allow about 6 GiB of disposable local scratch and keep production tiles read-only. The survey files and outputs stay outside Git.

```sh
set -eu
umask 077
export BCTS_ROOT
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 GDAL_NUM_THREADS=1
run=$(mktemp -d "$PWD/ncd-XXXXXXXX")
trial=$(mktemp -d)
export trial
cp "$code/terrain.py" "$code/flowcore.rs" "$code/pairs.csv" "$run/"
cp "$code/ncd/"*.py "$code/ncd/sections.rs" "$code/ncd/NOTES.md" "$run/"
cd "$run"
rustc --edition=2021 --test sections.rs -o "$trial/tests"
"$trial/tests"
for program in flowcore sections
do
  rustc --edition=2021 -O -C target-cpu=native "$program.rs" -o "$program"
done
python -u surveys.py
python -u prepare.py
python -u regional.py
python -u connected.py
python -u extract.py
```

Before scoring, audit the 75 stream-survey comments and the extra connected-drainage hits against their station IDs. Read whether a code describes the station, a transition, a nearby reach or just a width. The public layer changes over time. Review the exclusions and explicit S6 cases in `evaluate.py` if the sample changes. The fixed sample size and ID checks are guardrails for this experiment. A replay on a new set needs an independently reviewed label list. The `connected.py` inside this folder is a text search bounded to this study region. Keep it separate from the parent pilot's terrain script of the same name.

```sh
python -u evaluate.py
python -u shortlist.py
python -m zipfile -t Stuart-Nechako-Drainage-Pilot.zip
```

The ZIP contains the GeoJSON, tables, summary and reading notes. The second path replay adds two standalone files in `review/`. Use `fish-links.csv` to inspect every first contact and `Drainage-field-review.csv` to select candidates where all three screens agreed. The latter has one `first_for_record` row per first downstream fish observation. The `robust_trace` flag means 21 profiles, no upstream edge influence at the anchor and a positive downstream distance. It says nothing about fish accessibility.

After verifying the outputs, the temporary directory named by `trial` can be reclaimed. The retained `features/`, `prep/`, timings and original segment files support rescoring without generating new grids. Replaying the downstream audit needs the temporary grids, or a fresh run of the preparation and extraction stages. Do not promote predictions into imported or reviewed PGMaps classes.

## Four follow-up experiments

Use the retained first run as a read-only input. Start in the parent pilot directory, set `prior` to the absolute path of the first run and use the same absolute `code`, CPU affinity and environment settings above. The new folder must be another direct child of the pilot. It needs access to BC OpenMaps WFS and HTTP byte ranges for the HYSOGs soil raster. The comparison reuses the first run's compiled `flowcore` and `sections` on the same host. Recompile from their sources when changing hosts.

```sh
set -eu
umask 077
export BCTS_ROOT
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 GDAL_NUM_THREADS=1
follow=$(mktemp -d "$PWD/ncd4-XXXXXXXX")
trial=$(mktemp -d)
export trial
cd "$follow"
cp "$prior/flowcore" "$prior/sections" "$prior/pairs.csv" "$prior/terrain.py" .
cp "$prior/prepare.py" "$prior/evaluate.py" "$prior/extract.py" .
cp "$code/ncd/"*4.py "$code/ncd/GUIDE4.md" .
for d in features prep review survey
do
  ln -s "$prior/$d" "$d"
done
python -u test4.py
python -u context4.py
python -u hydro4.py
python -u soils4.py
python -u score4.py
python -u sensitivity4.py
python -m zipfile -t Stuart-Nechako-Drainage-Comparison.zip
rmdir "$trial"
```

`inputs/` caches the WFS responses and small HYSOGs window. `routed/` holds per-grid measurements and stage timings. `comparison/` and its ZIP carry the four comparisons, controls and map. `sensitivity.json` is a separate exploratory audit. The [field guide](GUIDE4.md) explains the columns. Use a fresh folder when repeating the experiment. No verified field class or production layer is updated.

## Provincial retraining and permit sensitivity

[Interpretation and limitations](../../../../docs/research/bc-drainage-retraining.md) · [Output guide](BC-GUIDE.md)

Use the original paired-sheet run as `prior`. Use a new sibling directory and the same PAVICS environment, private permissions, single-thread library settings and six-CPU affinity as the four follow-up experiments. Keep the source folders read-only. The new trial requires BC OpenMaps, the LiDARBC DEM indexes and public GeoTIFF access. No private keys or raw LAS files are needed. Use a few GiB of local scratch for three concurrent DEM downloads, plus workspace storage for the cache and exports.

```sh
set -eu
umask 077
export BCTS_ROOT
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 GDAL_NUM_THREADS=1
trial=$(mktemp -d)
export trial
run=$(mktemp -d "$PWD/ncdbc-XXXXXXXX")
cd "$run"
cp "$prior/flowcore" "$prior/sections" "$prior/pairs.csv" "$prior/terrain.py" .
cp "$prior/prepare.py" "$prior/evaluate.py" "$prior/extract.py" .
cp "$code/ncd/"bc_*.py "$code/ncd/BC-GUIDE.md" .
for d in features prep review survey
do
  ln -s "$prior/$d" "$d"
done
python -u bc_search.py
python -u bc_connected.py
python -u bc_terrain.py
python -u bc_terrain.py --wide
```

Review `source/*-index.json`, the broader connection hits, `wide_nominations.json` and `bc_extended.json` on PAVICS. Read the entire station context, including adjacent reaches and class changes. The search terms are for discovery. The training filter and the manual exclusions are specific to these records. The digest in `bc_compare.py` stops scoring if the terrain-matched nominations change. Review changes before updating it. Use a clean run for new source snapshots, since the cached responses and measurements belong to the original sample.

```sh
python -u bc_compare.py
python -u bc_permits.py
python -u bc_permits.py --all-pairs
python -u bc_export.py
python -u bc_sensitivity.py
python -m zipfile -t Stuart-Nechako-BC-Review.zip
rmdir "$trial"
```

The first comparison creates a standalone field-only archive. The last step joins both administrative comparisons to the same sites and segments, verifies decisions and unchanged geometry, then packages the extended review. No public data folders, production queues, classes or buffers are modified. Keep the survey caches and archives outside Git. Use a fixed source snapshot for a comparison of model changes.

The sensitivity check writes `combined/sensitivity.csv` and `combined/sensitivity.json` separately after export. Each CSV row omits one operating area from the fixed test scores. The final column comes from a separate refit excluding every permit pair touching the largest approval date.
