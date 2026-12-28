# Comparing dense-tile surface pipelines

This is a benchmark. The standard area job, its resume logic and its neighbour cache stay unchanged.
Run the tests against a private working directory with disposable LAZ storage. Never point a benchmark
output at an area job or publish its tile receipts as a production run.

## What changes

- The reference is the existing Colab reader. It already uses Rust through laspy's parallel laz-rs
  backend. It reads every dimension and uses NumPy to select returns.
- The experimental reader requests the base point fields, elevation, classification and flags from
  laz-rs. A separate native Rust pass packs those records directly into the GPU pipeline's three
  float32 arrays and one ground mask. It keeps overlap, drops withheld returns and classes 7 and 18,
  and applies the LAS scale and offset in double precision before shifting to local coordinates.
  It supports LAS point formats 6 through 10. Older formats stop with an error.
- The threaded pass reads one tile ahead. The process pass uses a separate interpreter and two
  alternating memory-mapped files. Budget 26 bytes per return of the largest tile in shared memory,
  plus working memory for decoding and the GPU. Both passes call the existing GPU triangulation,
  canopy, Horn slope and GeoTIFF writer, including the existing CPU fallback on a failed chunk.
- The CPU comparison runs the standalone Rust surface engine with five workers and two threads
  each. It converts the saved strips to the Rust binary layout before the timer starts. The timer
  includes reading cached LAZ, surface computation, writing intermediate arrays, calculating slope
  with SciPy and writing the same three 1 m cloud-optimised GeoTIFF products. The Colab passes
  include reading, surfaces and writing. They exclude environment setup, downloads, building
  neighbour caches, the area mosaic, transfer to Drive and output comparison.

## Reproduce

Use Python 3.11 or later, NumPy, laspy with lazrs, pyproj, SciPy, rasterio and rustc. Colab also
needs a compatible CuPy with GPU Delaunay support. On the compute hosts, add the area-run and
chm-compare directories to PYTHONPATH or stage their required files together in the working directory.
Use a trusted tile inventory and binaries from this checkout.

1. Select once. Use an existing run's full-area CSV, its LAS header boxes keyed by maptile
   (from area_job.read_boxes), and the full set of saved ground strips under `borders/`.
   Choose a single projection, vertical datum and survey year. Set YEAR to that year.
   The selector ranks tiles by total returns, checks the neighbours' years and verifies the
   saved strips. Count measures processing work. Use the footprint as well to estimate returns per square metre.
   Use the original source CRS WKT, including its vertical component, in `crs.wkt`.
2. Copy the same manifest, WKT and referenced strips to both machines. Set BENCH to this directory
   and CACHE to empty, host-local scratch. In separate clean working directories, set the
   download worker count for each host and run the fetch step. Keep inputs and outputs outside Git.

```bash
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 GDAL_NUM_THREADS=1
export PYTHONPATH="$BENCH/..:$BENCH/../../chm-compare"
python "$BENCH/prepare.py" select tiles.csv boxes.json "$YEAR" --count 16
# On each host, after staging the inputs
python "$BENCH/prepare.py" fetch "$CACHE" --workers "$DOWNLOADERS"
```

3. On PAVICS, set CPU_LIST to ten or fewer permitted logical CPUs and RS_TILE to the release
   binary built from `scripts/lidar/speed/rs_tile`. Keep the rest of the account idle.
   Transfer the resulting archive to the comparison VM and extract it under `cpu/`.

```bash
taskset -c "$CPU_LIST" python "$BENCH/cpu.py" "$RS_TILE" "$CACHE" products
python -m zipfile -c cpu.zip products sha.json fetch.json
```

4. On a Colab GPU with sufficient memory, use the same local cache for all passes. Run each
   separately. The reference goes first and may pay a one-time CUDA compilation cost. Compare
   wall times because the worker stages overlap. Leave space for the outputs and the two buffers.

```bash
export RAYON_NUM_THREADS=10
rustc --edition=2021 -O --crate-type=cdylib "$BENCH/pack.rs" -o libpack.so
python "$BENCH/gpu.py" "$CACHE" ref
python "$BENCH/gpu.py" "$CACHE" hyb --rust libpack.so --overlap
python "$BENCH/pipeline.py" "$CACHE" ipc --rust libpack.so
python -m zipfile -e cpu.zip cpu
python "$BENCH/compare.py" ref hyb cpu threads.json
python "$BENCH/compare.py" ref ipc cpu processes.json
python "$BENCH/repeat.py" "$CACHE" repeat --rust libpack.so
```

5. The last command checks every kept X, Y, Z and ground flag on the largest tile against the
   reference reader. It then triangulates and rasterizes one set of decoded points twice. This
   check isolates run-to-run variation. It needs enough memory for two decoded copies and sits
   outside the timed runs.

6. Check the input hashes and the native-resolution results before cleaning the dedicated cache.
   Each comparison verifies grid, CRS, dtype and NaN nodata, then measures mask changes, exact
   differences on jointly valid cells and whole-file SHA-256 equality. Thresholds use rounded
   hundredths of a metre for BEM and CHM and hundredths of a percentage point for slope.
   `over_1`, `over_10` and `over_50` are strict. Count mask differences separately.
   The CPU and CUDA engines have different precision and triangulators. They also differ at
   the exact north and south limits of a ground strip. CPU includes the north limit and GPU
   includes the south limit. Slope uses different floating-point evaluation orders.
   Equality with the Colab reference and equality with the CPU run are separate questions.

For synthetic packing, grid, mask and threshold tests, run
`python -m unittest discover -s "$BENCH" -p test_hybrid.py`. No GPU or area data is required.

## Measured comparison

One batch of 16 large point-format 6 tiles used 3.16 billion input returns. The three Colab
runs used the same L4. All 672 ground chunks per pass ran on the GPU. Time below includes
the complete cached tile stage, with one run per method.

| Method | Batch wall time |
| --- | ---: |
| PAVICS Rust CPU, ten logical CPUs | 334.91 s |
| Colab standard reader | 642.01 s |
| Colab selective Rust reader with one background thread | 349.91 s |
| Colab selective Rust reader with a separate process | 329.63 s |

The process version used 48.7% less time than standard Colab. Its 1.6% lead over PAVICS
is too small to establish a consistent throughput advantage from one pass. The Colab reference
and the separate process produced 16 byte-identical CHMs. Across the 16 BEMs, 20 cells changed
by 1 cm. Across the slope rasters, 859 cells changed by 0.01 percentage point. All masks matched.

Against the CPU products, 99.987% of jointly valid BEM cells and 98.574% of jointly valid
CHM cells agreed within 1 cm. Some canopy values and coverage masks differed substantially.
Keep one method throughout a production mosaic. Use the separate-process variant for further
testing when GPU processing is required.
