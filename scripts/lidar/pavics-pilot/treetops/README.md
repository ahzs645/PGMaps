# Prince George treetop trials on PAVICS

[Results, timings and limits](../../../../docs/research/prince-george-treetops-2026-12-20.md) · [Previous forest pilot](../README.md)

For the separate multispectral and return-profile comparisons, the 30 ha GPU trial, tallest-tree rankings and the [offline atlas compiler](../../../../docs/research/lidar-analysis-workflows.md#compile-the-offline-tree-atlas), see the [LiDAR workflow guide](../../../../docs/research/lidar-analysis-workflows.md).

The original forest command still uses a 5 m minimum height and a fixed disk of 2.5 m radius. Compile `forest.rs` with the adjacent `treetops/peaks.rs` module in place. The variable disk, exclusions, crown labels, height selection and species experiment are separate research options.

## Inputs

Use a private PAVICS working directory. Allow about 4 GB of temporary storage for the selected trial and use a GDAL build with Zstandard support. Keep rasters, reference geometry, matched labels, trained models and outputs outside Git. The run uses the existing city batch with the following files under `$city`.

- `tiles/*_bem_chm.tif` contains 184 native EPSG 3153 sheets with BEM and CHM bands in that order. Only the paired performance check needs these files.
- `city/chm.tif` is the full uncut north-up 1 m Float32 CHM mosaic. Each overlap uses the highest finite canopy value. Missing cells are NaN. The batch bounds heights at 80 m. `city/treetops.tif` holds the earlier full-resolution 5 m fixed-window mask. It must match exactly. A byte of 2 means incomplete support, 1 marks an apex, and 0 means other.
- `boundary.geojson` holds a WGS84 polygon made by closing the [City boundary](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Administrative_Boundaries/MapServer/0). The [City building outline](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Administrative_Boundaries/MapServer/1) cache has a `building-support/inventory.json` object with `count` and `offsets`. Each offset names a WGS84 GeoJSON feature collection in the same directory. The batch used 40,754 polygons in 1,000-record pages.
- The reference fetcher caches only public tree inventory attributes and infrastructure geometry. It checks object IDs or, for street lights with regenerated IDs, the multiset of pole IDs and locations using two page sizes. Reuse the original snapshot to replay a measurement. Live City services and provincial CSV tables can change.

## Replay

Use Linux x86-64, Rust 2021 edition and the birdy Python environment with NumPy, SciPy, Rasterio, Shapely 2.1, pyproj, requests, PyArrow, GeoPandas and scikit-learn. Use a fresh scratch folder and keep assertions enabled. The combined footprint of the Python process, arrays and GIS caches can exceed 12 GiB. These commands are for PAVICS. Bind the whole shell to an available subset of its CPUs within the account budget. The trial used up to six CPUs with one numerical thread per process.

```sh
set -eu
umask 077
: "${city:?absolute path to city batch}" "${code:?absolute path to treetops source folder}"
: "${cpus:?comma-separated allowed CPU IDs within the account budget}"
taskset -pc "$cpus" "$$"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 GDAL_NUM_THREADS=1 PROJ_NETWORK=OFF
work=$(mktemp -d "$city/treetop-trials-XXXXXXXX")
cd "$work"
cp "$code"/*.py "$code"/*.rs .
rustc --edition=2021 -O -C target-cpu=native --crate-type cdylib lib.rs -o libtops.so
rustc --edition=2021 -O --test lib.rs -o rust_test
./rust_test
python check.py
python reference.py
python field.py "$city"
python maps.py "$city"
python accuracy.py "$city"
python species.py "$city"
python export_trial.py "$city"
python check.py "$city"
```

For the optional paired calculation comparison, transfer the earlier `scripts/lidar/pavics-pilot/forest.rs` from commit `ec94c0281` as `before.rs` into the working folder. Keep the new source tree intact. Run both on the same single CPU. The executable reports the internal compute interval, excluding input file reads and output file writes. The script alternates order and compares the complete output byte streams. It stops if the number of sheets changes.

```sh
rustc --edition=2021 -O -C target-cpu=native before.rs -o before
rustc --edition=2021 -O -C target-cpu=native "$code/../forest.rs" -o forest
taskset -c "${cpus%%,*}" python parity.py "$city" "$PWD/before" "$PWD/forest"
```

## Reading the outputs

`maps.py` runs the 5 m minimum-height trial. `adaptive.tif` precedes exclusions. `exclusions.tif` uses bit 0 for structures and bit 1 for lights, signals and bridges. `labels.tif` holds UInt32 crown IDs, with 0 unassigned. The seed order is row-major on the full mosaic. `crowns.parquet` describes only seeds inside the city. Coordinates are projected cell centres. Area is the number of assigned square metres, including connected pixels outside the municipality for a crown at the boundary. The equivalent circular diameter is twice the square root of area divided by π.

`accuracy.py` records all 13 parameter settings and five geographic folds in `accuracy.json`. `species.py` records class order, sample sizes, out-of-fold confusion matrices (true rows and predicted columns), scores and timing in `species.json`. This five-species trial covers the labelled evaluation only.

For the separate [25-class citywide experiment](../../../../docs/research/prince-george-species-2026-12-20.md), reuse the selected export, the matching private atlas and five archived Sentinel-2 scene descriptions. Run `city_features.py`, then the `validate` and `predict` stages of `city_classify.py` on PAVICS. Only the original three atlas inputs plus `pg-species.bin.gz` and `city-report.json` are required to rebuild the scored map. Keep inventory names, trial results, provisional scores and VRI separate.

`export_trial.py` creates a separate `selected/` folder only if all five folds choose the 3 m masked variable setting. It checks counts and one-to-one pair metrics before writing. The result includes `treetops.tif`, `labels.tif`, city-only `treetops.parquet` with GeoParquet point geometry, `summary.json` and a new `species.json`. Use the matching folder's label grid to join crown IDs. Never join identifiers across trials. The full grids are uncut, while the GeoParquet contains municipal points. Read the native resolution for individual crowns.

The method uses the published [local maximum filter concept](https://r-lidar.github.io/lidRbook/itd.html). The Rust detectors and priority-based region growing were written independently. The [B.C. forest inventory ground plot data](https://open.canada.ca/data/en/dataset/824e684b-4114-4a05-a490-aa56332b57f4) are available under the Open Government Licence – British Columbia. The City of Prince George supplies the separate municipal inventory and map layers.
