# BCTS derived layers and shared tiles, 17 December 2026

The active queue keeps both 1 m float32 bands in each verified tile and assembles the
area CHM. It already skips slope, hillshade and both classes. These trials cover
requests for derived layers and reuse of identical tiles. They give no multiplier
for LAZ downloads, decoding, ground triangulation or the whole queue.

[Aggregate measurements](measurements.json) contain no input tiles, plans or private receipts.

## What passed

The test used 128 distinct LidarBC files represented by two-band rasters from 16
earlier areas. Source counts ranged from 80,721,154 to 376,892,004 returns, totalling
13,959,737,595. We used existing raster products, without decoding those points again.
We hashed the entire two-band file for each reuse test. For the derivation test we
read one 512 × 512 window near each tile centre from the **joined area rasters**.
The windows cover 33,554,432 grid cells including gaps. The fixed selection requires
at least one quarter of a window to have terrain. It does not cover every edge case.

For each window, the baseline reads and prepares the terrain twice and classifies
with NumPy searchsorted. The candidate reads the terrain and a one-cell halo once,
shares the in-memory GDAL dataset between the two DEM operations and counts crossed
thresholds with a reusable boolean array. It still calls GDAL separately for slope
and hillshade. A first read-sharing-only trial took 5.7643 s against 6.0326 s.
The two final passes alternate which method goes first and reverse the order in
the second pass. Each pass uses a single CPU within the existing ten-CPU affinity
mask. Production was active.

| Timed work over 128 inputs | Forward baseline | Forward candidate | Reverse baseline | Reverse candidate | Combined elapsed time saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Four numerical layers | 12.2153 s | 9.9444 s | 12.6095 s | 9.7869 s | 20.5% |
| Copy vs hard link, including SHA-256 readback | 15.6498 s | 13.2771 s | 16.0914 s | 13.8105 s | 14.7% |

Both CPU time and elapsed time improved in each pass. All four arrays matched the
reference rasters and the independent baseline including missing cells. Slope is
compared at its published 0.1 percentage point precision. File opens, output encoding,
reference checks and full area assembly are outside the window timer. The reuse timer
uses warm source files and excludes area eligibility and receipt checks.

The installed tool is in `product-tools-v1/` beside the PAVICS queue. A separate
512 × 512 read after installation matched all four saved products. It is a local
Python command, with no network service or change to the controller. Give it a
directory with aligned 1 m BC Albers `bem.tif` and `chm.tif` masters, a zero-based
column, row, width and height, and a new output filename. The maximum is 2048 × 2048.
It writes a compressed NumPy archive containing the four arrays, EPSG and the GDAL
transform. It refuses to replace an existing file. For a new CHM-only area, first
assemble the bare-earth window from band 1 with the original nearest-centre overlap
rule and the same area mask. A CHM alone cannot supply terrain.

```sh
taskset -c "$cpu" "$py" -B product-tools-v1/derive.py "$masters" 512 512 512 512 "$new_output.npz"
```

Hard links share the underlying bytes, so finished tiles must remain immutable.
All tile replacements use a new file followed by a rename. The sharing tool checks
source completion, plan and output hashes, the flight, grid and ordered neighbour
signature, the source receipt, the linked bytes and the target receipt. It publishes
only to an absent directory for a queued area, using Linux no-replace rename. If the
area starts or the filesystem cannot link, leave the ordinary queue to do its work.
Only one of the 13,811 outstanding tile entries in the scan matched. Its 219,386
bytes were shared from OA-0096 to OA-0086 and verified at both paths. No completed
file was replaced. This is a pre-staging tool. The existing controller still uses
its copy fallback for any later matches. The source LAZ may still be needed for borders.

## Storage comparison

| Six area GeoTIFFs only | All six | BEM and CHM | Potential reduction | If numeric slope is also kept |
| --- | ---: | ---: | ---: | ---: |
| Renolds | 948.04 MB | 654.55 MB | 293.49 MB (31.0%) | 143.17 MB (15.1%) |
| Earlier 25 PAVICS sets | 19.53 GB | 9.77 GB | 9.76 GB (50.0%) | 4.73 GB (24.2%) |

The final column is also a saving. Sum the bytes for each layer across the cohort
before dividing the four optional layers by the total. Decimal units, remeasured
on 17 December. Keep the comparisons separate. The percentages exclude working
space, tile files, overviews outside these TIFFs and metadata. They are potential
savings on six-file packages. No deletion is part of this workflow. Retain the
plan, survey references, masks, receipt hashes, grid, GDAL version and method with
the two masters. Verify any rebuilt full export before changing retention.

## Client-side trial

A browser worker read 128 distinct Renolds blocks at full resolution with a one-cell
halo. The comparison uses the same 512 × 512 size as PAVICS but a different dataset.
After decoding, the median for the four layers was 6.7 ms and p95 was 9.3 ms.
Classifying the stored slope and CHM alone took 3.1 ms median and 4.7 ms p95.
Both classes and rounded slope matched across all tested cells. Hillshade differed
in 216 cells. Keep the browser result as a visual preview. No browser path is
enabled in the app by this trial. Timings exclude transfers, decoding, reprojection,
drawing and cold starts. Different GDAL builds, edge handling and float rounding
can change class membership. A live layer needs independent parity and map tests.

PGMaps already has [block sheet rendering](../../../../../../src/lib/forestry/blockSheet/classedRasters.ts)
and [canopy tile loading](../../../../../../src/lib/forestry/canopy/chmTiles.ts).
The sheet gradient differs from the reference Horn method. The canopy loader assumes
Web Mercator blocks align with XYZ. The BCTS files use EPSG:3153. Read just the
intersecting native COG blocks, include neighbours, apply the maths on the native
grid, then warp the display to the map. Keep a bounded cache of decoded blocks in
a worker. Use nearest-neighbour sampling for class codes. Recheck exact values on
the 1 m grid for identify, statistics and exports. Overviews help viewing, but
a slope of averaged elevations is a different quantity.

Related projects and methods include [geotiff.js windows and workers](https://github.com/geotiffjs/geotiff.js),
[OpenLayers WebGL relief](https://openlayers.org/en/latest/examples/webgl-shaded-relief.html),
[deck.gl-geotiff kernels](https://github.com/Gisat/deck.gl-geotiff),
[MapLibre COG protocol projection requirements](https://github.com/geomatico/maplibre-cog-protocol)
and [GDAL DEM processing](https://gdal.org/en/stable/programs/gdaldem.html).

## Optional point metrics

The Rust option for 60 bands at 20 m and treetops needs individual returns and
disables the canopy maximum shortcut. We screened complete decoded return files
on one shared CPU, alternating order, with no neighbouring border inputs in either
arm. The two BEM and two CHM float arrays matched by SHA-256. At 92.38 million
returns the normal and extended calculations took 92.33 and 202.51 s. At 87.42
million they took 86.48 and 185.96 s. Both exceeded the 10% regression stop rule.
No further tiles were run with this flag. Keep it off for the current queue.
The extended metric bands themselves were outside the parity comparison.

## Reproduce

Run `python -B test_products.py` with GDAL Python bindings and NumPy, and
`node --test window.test.mjs`. For a browser check, use
`python -B prepare_client.py /path/to/six-rasters /path/to/new-private-folder`.
It creates about 505 MB of local benchmark blocks and a test page. Serve only
that folder on loopback with `python -m http.server --bind 127.0.0.1 --directory /path/to/new-private-folder`.
Open the page, record the worker output, stop the server and discard the private
test copy. No real raster or generated fixture belongs in Git.

On PAVICS run from the queue root with the Birdy interpreter, single-thread
GDAL, OpenBLAS, MKL and OpenMP settings from `start.sh`. Pick one CPU already in
the live controller mask using `taskset -pc "$(cat controller.pid)"`. Set
`cpu` to that CPU and `r` to a fresh private directory containing these scripts.
The input folder holds the earlier products and their per-tile return counts.

```sh
set -eu
py=/opt/conda/envs/birdy/bin/python
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 GDAL_NUM_THREADS=1
old=../bcts-pg-lidar-2026-12-10/products
taskset -c "$cpu" nice -n 3 "$py" -Bu "$r/compare_products.py" "$old" > "$r/forward.log"
taskset -c "$cpu" nice -n 3 "$py" -Bu "$r/compare_products.py" "$old" --reverse > "$r/reverse.log"
echo completed > "$r/paired.log"
```

The optional `--read-only-trial` isolates the terrain read change. For a new
workspace only, `stage_pair.py --install "$r"` verifies both logs and the tested
source hashes before creating `product-tools-v1`. Run with the same single-CPU
prefix. Use `stage_pair.py --share SOURCE_ID TARGET_ID` to check an eligible pair,
then add `--apply` to publish it. The tool is pinned to the tested queue release.
For the separate metrics screen, run `metrics_probe.py` under that CPU prefix.
It uses read-only descriptors to completed scratch returns without keeping raw
files after the subprocess closes. It checks for input for up to ten minutes
between comparisons and lets an in-progress pair finish.
