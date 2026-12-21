# Replaying the BCTS paired-sheet experiment

[Results and storage estimates](../../../docs/research/bcts-road-water-forest-2026-12-20.md) · [Layer guide](GUIDE.md) · [Existing channel width calibration](../../../docs/research/stream-class-methods-2026-12-17.md)

For the five agent skills, input dependencies, measured timings and tile counts, see the [LiDAR workflow guide](../../../docs/research/lidar-analysis-workflows.md). It also covers [rebuilding the offline Prince George tree atlas](../../../docs/research/lidar-analysis-workflows.md#compile-the-offline-tree-atlas) and [compiling the pilot maps from cached results](../../../docs/research/lidar-analysis-workflows.md#compile-bcts-maps-and-review-packages).

These research scripts run in a private PAVICS working directory. They leave the production tile archive alone. Only the scripts, input sheet IDs and methods belong in Git. Keep the reference cache, model files, trained parameters, maps and generated products in the working directory. Nothing here changes the web app or the production queue.

The [NCD and HC-NCD pilot](ncd/README.md) reuses the 26 paired sites. See the [field comparisons, timing and limits](../../../docs/research/stuart-nechako-drainage-2026-12-21.md).

## Inputs and environment

The manifest contains 26 public BCTS area IDs with two survey-matched sheets each. Point `BCTS_ROOT` to the PAVICS batch with `areas.csv`, `plans/<id>.json` and `products/OA-<four-digit-id>/tiles/<sheet>_bem_chm.tif`. The plans must carry the sheet name, centre, native grid, acquisition dates and year. Tiles are 1 m EPSG 3153, BEM then CHM, floating point with missing data. The two-sheet comparison uses the full footprint. Use a fresh output folder for any change of input, model or method. Completed stages reuse files in their working directory.

Bundle the PGMaps computation reference from the repository root. This step only packages source. It needs the usual repository Node dependencies. The bundler also creates two in-memory experimental versions for the comparison. It checks that the expected source patterns are still present. A failure means the reference needs review.

```sh
node scripts/lidar/pavics-pilot/build.mjs /tmp/compare.cjs
```

Transfer the bundle and this directory's sources to the remote host. Keep the `treetops/peaks.rs` subpath when compiling `forest.rs`. See the [Prince George treetop trial](treetops/README.md) for the separate variable-radius and crown tests. Run from a dedicated output directory with the bundle named `compare.cjs` there. Set `code` to the absolute path to the transferred source directory and `BCTS_ROOT` to the batch directory. A single working directory may hold the copied sources and the outputs outside the checkout.

Tested on Linux x86-64 with Node 22.21, Rust 1.100.1, Python 3.12.13, NumPy 2.2.6, SciPy 1.17.1, scikit-learn 1.8, Rasterio 1.4.3, pyproj 3.7.2, Shapely 2.1.1, Matplotlib 3.10.8, Pillow and affine. Use CPU PyTorch 2.10 for the neural experiments. Use ordinary Python with assertions enabled. All individual processes inherit a shared CPU allowance. Use six allowed CPUs for this example, leaving headroom below ten for other activity in the same account.

```sh
set -eu
umask 077
export BCTS_ROOT
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 GDAL_NUM_THREADS=1
trial=$(mktemp -d)
export trial
taskset -pc 2,3,4,5,8,12 "$$"   # adapt to the CPUs assigned on this host
for program in flowcore hclass forest bands; do
  rustc --edition=2021 -O -C target-cpu=native "$code/$program.rs" -o "$program"
done
python "$code/verify.py"
python "$code/areas.py"
python "$code/runner.py" 4 26
python "$code/roads.py"
python "$code/connected.py" 26
python "$code/screens.py"
python "$code/atlas.py"
```

`areas.py` downloads only the necessary attributes from the public FWA, DRA and FTEN services. If the original 78 reference GeoJSON responses are available, place them in `ref/` first. Live services can change. `runner.py` compares the original, shared TypeScript and Rust routes, checks the four compressed vector exports, checks the Rust height classes and writes the 1 ha reference network. `roads.py` generates features and held-out road maps. Complete it before `screens.py`, which also measures the review rasters. The scripts use Linux multiprocessing. Replaying with different input sets requires a new manifest and a review of the fold and sample checks.

## Optional neural and combined models

Only use weights you can evaluate. The tested [road-locate revision](https://github.com/KeeganShaw-GIS/road-locate/tree/592eda039a2a6147a714232015b0921913ef8d35) had no repository licence. No upstream source, pretrained tensors or maps are shipped here. The optional experiment reads the published `data/model.pt` as data from `$trial/model.pt`, checks the exact Git blob ID and uses PyTorch's restricted weights-only loader. It never imports the other repository. Obtain the necessary permission before redistributing weights or relying on them for production. The independent baseline and forestry experiments above require no checkpoint.

The transfer prototype implements a conventional [U-Net](https://arxiv.org/abs/1505.04597) using the tensor dimensions, ten feature names and normalization statistics in the file. It selects skip concatenation order by the decoder's running normalizations on unlabelled terrain. The features use local elevation residuals and standard deviations, slope, finite difference curvatures and log D8 accumulation. Local derivatives, flow conditioning, grid projection and masking differ from the Ladysmith workflow. This experiment measures the transfer of those weights in the PGMaps pipeline.

```sh
python "$code/transfer.py" 26
python "$code/fit.py"
python "$code/local_net.py"
python "$code/full_net.py"
python "$code/blended.py"
python "$code/summarize.py"
python "$code/follow_maps.py"
python "$code/deliver.py"
```

The window step provides the reference comparison and decoder convention. The compact network trains from scratch on the 5 m feature grid. The combined model trains a new booster with a frozen 1 m inference score sampled at the same 5 m locations. Each fold excludes entire geographic groups. The ranked maps are held-out predictions, unsuitable as a final province-wide trained model.

The outputs include `site-atlas.pdf`, `review-layers.zip`, `phase2/road-comparison.pdf`, `phase2/follow-up.zip` and detailed measurement files. The original package and atlas use the original pair-only routing. The follow-up contains the connected checks. Retain the stage JSON records, including checksums, with the private run. The desktop command `npm run check:changed` covers repository integration only. Run the numerical tests in the remote session.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Contains information from BCFISHPASS, which is made available here under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
