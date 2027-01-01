# Browser LiDAR performance and drainage checks

## Where to start

In the PGMaps LiDAR library at `/dev/lidar/`, choose the tool for the output.

| Input and goal | Page | Output |
| --- | --- | --- |
| Neighbouring canopy tiles | `/dev/lidar/tiles/` with joined ground | 1 m canopy heights, source-order and maximum VRTs, per-tile times |
| Classified LAS or LAZ to bare earth | `/dev/lidar/restoration/` → **Terrain and slope only** | Elevation in metres, slope in percent, coverage and methods |
| Vegetation metrics and return density | Same page → **Restoration metrics** | 17 rasters including the same ground and slope products |
| Existing DEM, terrain derivatives, streams or a watershed | `/dev/lidar/terrain/` | [Whitebox layers, GraphKit graphs, vectors, CSV and run log](lidar-terrain.md) |

The one-pass path reads LAS or chunked LAZ, excludes withheld points and uses class 2
ground. It computes cell means and up to three local gap-filling passes. A valid slope
needs all nine cells in the neighbourhood. The manifest separates measured and filled
cells. Vegetation and return-density counts require the second, normalized pass. The
two workflows retain separate limits. Terrain allows 400 million returns, 12 million
grid cells and 64 MiB per chunk. Full restoration allows 768 MiB, 150 million returns
and 4,194,304 cells per grid. Keep neighbouring tiles in one horizontal and vertical CRS.

After the run, select **Open DEM in Terrain & watersheds**. This sends the elevation
layer regardless of which product is displayed. The file stays in this browser tab.
Save other products before navigating. The pending transfer expires after a minute
if the receiving page never opens. Reloading requires a saved GeoTIFF. Whitebox uses
square ground cells up to 5 m and reports slope in degrees. For the complete four-tile
extent below, 2 m cells fit the drainage window. At 1 m use the crop control and
check upstream truncation. The maximum VRT is for the canopy workflow only.

## Same four LidarBC files

The tests used the 13 July 2024 Prince George survey 093G097, EPSG 3157,
297,400,959 points in 1,929,106,455 bytes. Both runs started in fresh headless
Chromium 154 sessions on the same shared machine with four vCPUs and 16 GiB.
Each used **Read a folder only**, four concurrent tiles, a 20 m neighbour buffer,
1 m output and LERC + DEFLATE. No precomputed edges or models were supplied.
Timings exclude download, page load, folder selection and subsequent GIS export.

| Measurement | Original | Reused ground |
| --- | ---: | ---: |
| Cold estimate | 3 min 58 s – 21 min 42 s | 2 min 58 s – 21 min 42 s |
| App clock | 6 min 40 s | 5 min 14 s |
| Browser polling from click to all done | 401.93 s | 314.51 s |
| First observed modelling phase | 108.69 s | 131.47 s |
| Full point decodes | 12 | 8 |
| Extra cache allocation | 0 | 213 MiB |

The page clock saved **86 s (21.5%)**. The initial pass took longer with the cache.
The separate ground scan then disappeared for every model. Preparation of each
retained ground list took 0.24–0.36 s. Per-tile model times overlap. Never add them
to estimate the batch elapsed time.

| Tile | Earlier model | New model | New triangulation | New height pass | Cached points |
| --- | ---: | ---: | ---: | ---: | ---: |
| SW 3.1.4 | 254.70 s | 164.38 s | 10.79 s | 150.50 s | 5,739,246 |
| SE 3.2.3 | 282.70 s | 182.88 s | 8.96 s | 171.11 s | 4,681,331 |
| NW 3.3.2 | 265.23 s | 167.66 s | 8.18 s | 156.12 s | 4,196,891 |
| NE 3.4.1 | 291.68 s | 184.12 s | 8.11 s | 174.07 s | 3,837,807 |

The four GeoTIFFs and two VRTs matched byte for byte across both runs and the
earlier busy session. GDAL read 9,101,960 valid mosaic cells, with zero mask
changes or value differences. Of 5,557 cells shared by sources, 1,326 had more
than 2 m between source heights. The median spread was 0.54 m and the 95th
percentile was 8.67 m. Ground joining cannot combine the canopy returns from
different files. The maximum VRT matched the highest available source in every cell.
Use that VRT for highest-return screening and check the exposed outer perimeter.
See the [edge comparison](lidar-tile-chm.md) for the provincial DEM cross-check.

These are individual observations. Other jobs can change both decode and geometry
times. The earlier 18 min 45 s run was under heavier load. Native Rust took 9 min
47 s with different intermediate storage and output work, including 413 cells more
than 2 m apart from Chromium. Neither measurement isolates the cache's effect.

## One-pass terrain from the same survey

The worker streamed all four LAZ files in sequence for the 1 m ground and slope
products. These timings include other test processes on the same machine. The
canopy and terrain workflows have different outputs, algorithms and worker counts.

| Four original tiles | Result |
| --- | ---: |
| Class 2 ground | 18,455,275 returns |
| Full projected grid | 3,290 × 2,795 |
| Cells with observed ground | 5,685,882 (61.83%) |
| Cells filled from neighbours | 3,282,010 (35.69%) |
| Remaining NoData | 227,658 (2.48%) |
| Read and accumulate | 628.38 s |
| Finish terrain and slope | 4.89 s |
| Click to results in Chromium | 637.21 s |
| Export a ZIP with both Float32 layers and manifest | 10.98 s |

The 40.8 ha crossing rectangle was also processed with four unthinned clips,
each with 30 m of surrounding context where available. On the same 22,162,473
returns the two workflows produced byte-identical terrain and slope GeoTIFFs.

| Four clips | Full restoration | Terrain and slope only |
| --- | ---: | ---: |
| Ground scan | 52.03 s | 61.75 s |
| Terrain and slope | 0.68 s | 0.33 s |
| Normalized metrics | 65.48 s | Skipped |
| Worker total | 118.18 s | 62.08 s |
| Click to results | 119.06 s | 64.24 s |

Skipping the second pass reduced observed time to results by **46.0%**.
Another terrain-only run for the Whitebox transfer took 45.95 s. Shared CPU
load varies. Use the timings as planning examples. In the 600 × 680 m interior,
all 402,981 valid ground cells, 392,486 valid slope cells and both masks matched
the full 1 m grids. This checks reproducibility. A supported cell can contain
an interpolated height. Class labels, density, the local gap algorithm and
vertical datum still need review for a survey decision.

The four clips passed directly to Whitebox in Chromium. Its automatic example
outlet drained 11.8943 ha and touched both a gap and the window edge. Treat it
as an exploratory result. The [fixed outlet tests](lidar-terrain.md) compare the
same coordinate on two provincial DEM extents and on the LiDAR-derived ground.

## Batched LAZ decompression

The [chunk decoder](../scripts/lidar/laz-batch/README.md) runs automatically
in the browser for standard POINT14 v3 tiles. It reads only the fields needed
for canopy and terrain. The following runs used fresh Chromium 154 sessions,
the same four 093G097 files, four workers, a 20 m ground buffer and 1 m
LERC + DEFLATE tiles. The first two rows isolate the decoder change with
Rust height normalization on. The third row uses the new default settings.

| Decoder and heights | Page clock | Longest edge read | Longest height pass | Peak MiB |
| --- | ---: | ---: | ---: | ---: |
| laz-perf and Rust heights | 3 min 50 s | 96.7 s | 123.0 s | 2,680 |
| Batched LAZ and Rust heights | 2 min 7 s | 46.8 s | 70.1 s | 2,649 |
| Batched LAZ and JavaScript heights | 2 min 16 s | 43.1 s | 81.1 s | 2,411 |

The decoder change saved **103 seconds (44.8%)** on this run.
The four workers ran concurrently. The page clock includes both passes,
triangulation and GeoTIFF writing. Timings exclude the download and folder
selection. Peak memory is sampled proportional set size across Chromium
processes at roughly one-second intervals. Individual runs on shared hardware
can vary. The height pass still includes decoding and updating the grid.

| Tile | Returns | laz-perf calls | Batch calls | Edge before → after | Heights before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| SW | 68,075,239 | 136,150,478 | 2,724 | 84.3 → 41.7 s | 108.4 → 62.3 s |
| SE | 76,086,791 | 152,173,582 | 3,044 | 92.3 → 44.9 s | 121.8 → 68.7 s |
| NW | 73,847,616 | 147,695,232 | 2,954 | 90.4 → 44.3 s | 113.8 → 63.2 s |
| NE | 79,391,313 | 158,782,626 | 3,176 | 96.7 → 46.8 s | 123.0 → 70.1 s |

Two passes over 297,400,959 returns took 11,898 chunk calls in place of
594,801,918 per-point decoder calls. Neither batched run needed fallback.
All four GeoTIFFs and both VRTs matched byte for byte across all three
runs. The grid, counts, masks and neighbour inputs agreed. The maximum
mosaic retained 9,101,960 filled cells and the same 5,557 overlapping cells.

These timings motivated lowering the optimistic estimate for eligible files.
The old estimate started at 2 min 58 s. The updated lower estimate is about
1 min 48 s for this folder. The upper estimate still allows slower machines,
competing work and fallback to complete-record decompression.

## Rust and WebAssembly height normalization

On the [canopy tile page](lidar-tile-chm.md#optional-rust-height-calculation),
**Use Rust for canopy heights** runs a Rust triangle walk in the existing
worker. JavaScript remains the default. Both paths build the same ground mesh,
read each of these files twice and use the existing edge extrapolator and
raster writer. Changing the switch preserves finished tiles.

### Complete neighbouring tiles

These Chromium 154 runs used the four full files, settings and machine
above. The rows are in run order. Each used a new browser with no previous
canopy outputs. Builds and other processing jobs ran separately. The
cold estimate was 2 min 58 s to 21 min 42 s for every run. The estimator
does not assume a Rust speedup.

| Run | Page clock | Longest edge read | Longest height pass | Peak MiB | Steady MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Released JavaScript (21826bf9d) | 4 min 7 s | 90.9 s | 143.4 s | 2,424 | 2,360 |
| Rust, waiting for garbage collection | 3 min 49 s | 94.5 s | 123.9 s | 3,639 | 2,383 |
| JavaScript control, switch off | 3 min 57 s | 88.7 s | 137.2 s | 2,461 | 2,345 |
| Rust, releasing old mesh buffers | 3 min 41 s | 89.1 s | 121.1 s | 2,702 | 2,341 |

The final run saved **16 s (6.8%)** against the JavaScript control.
The four height passes each finished 13.5–18.4 s sooner. The extra 241 MiB
of peak memory and the limited hardware sample favour keeping Rust opt-in.
These are individual measurements on a shared machine. The edge stage is
unchanged and shows some timing variation on its own. Use the same files on
the intended hardware before planning a large batch.

Memory is Linux proportional set size across all Chromium processes, sampled
about once per second. Shorter peaks can be missed. Steady memory is the
median from 12 seconds after all workers reached heights until 19 seconds
before the shortest height pass would end. The final worker releases the
old arrays after a successful copy on browsers with `ArrayBuffer.transfer`.
This reduced the observed peak by 937 MiB versus waiting for garbage collection.
Allow up to 448 MiB extra per active tile during setup even on those browsers.

| Tile | JS height pass | Rust height pass | Rust loop within pass | Mesh setup | WASM MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| SW | 125.92 s | 109.92 s | 27.43 s | 1111 ms | 404.5 |
| SE | 137.17 s | 118.78 s | 24.26 s | 980 ms | 332.1 |
| NW | 127.89 s | 113.66 s | 23.54 s | 944 ms | 296.6 |
| NE | 134.68 s | 121.14 s | 20.09 s | 1145 ms | 272.9 |

Rust computed 296,283,962 of 296,497,697 eligible point heights.
JavaScript handled the remaining 213,735, including extrapolation and
the rest of a batch after an unusually long triangle walk. The pass also
decodes LAZ, filters points and updates the raster. The four workers overlap.
Rust interpolation accounted for 20–27 s of each 110–121 s height pass
using laz-perf. This led to the [separate decoder comparison](#batched-laz-decompression).

The four GeoTIFFs and two VRTs matched byte for byte across all runs.
Reading both mosaics back showed identical heights and NoData masks. The
maximum VRT had 9,101,960 filled cells and chose the higher source at all
5,557 overlaps. The same 1,326 overlaps still differed by more than
2 m between source tiles. Sampling the new mosaics at the 9,094 and
9,083 saved treetop positions from the two inventory checks reproduced
every recorded height exactly. These inventories overlap. The comparison
checks consistency with the previous outputs. It does not test field accuracy.

### Smaller areas

A separate Chromium test ran four neighbouring clips with 22,162,473 returns
and the basemap disabled. With the machine free, the time from clicking Make
to all tiles finishing was 29.1 s for JavaScript and 32.8 s with Rust. With
repository checks running concurrently, the times were 36.2 s and 40.1 s,
respectively. The workload during those concurrent checks varied. All four
clip rasters and both VRTs matched across the runs. Time a representative
sample before using Rust for a folder of small files.

### Isolated height queries

The [benchmark scripts](../scripts/lidar/height-bench/README.md) also time
one million queries per clip in Chromium. Times are medians of six warm trials
alternating which engine goes first. Inclusive time covers copies and JavaScript
fallback. Decoding, triangulation, raster updates and setup are separate.

| Clip | JavaScript | WASM loop | WASM inclusive | Speed ratio | Fallback queries |
| --- | ---: | ---: | ---: | ---: | ---: |
| SW | 219.7 ms | 125.2 ms | 133.3 ms | 1.65× | 408 |
| SE | 216.2 ms | 130.3 ms | 137.6 ms | 1.57× | 109 |
| NW | 189.0 ms | 112.9 ms | 122.1 ms | 1.55× | 522 |
| NE | 221.8 ms | 138.2 ms | 146.8 ms | 1.51× | 232 |

All four million heights matched exactly. The sum of the clip medians
fell from 846.6 ms to 539.8 ms (1.57×). The complete tile measurements
above include the rest of the work needed to deliver the GeoTIFFs.

## Other implementations and next steps

- [lasR](https://github.com/r-lidar/lasR) combines operations in a pipeline.
  The current joined pass combines neighbouring and local ground collection.
  [lidR's catalogue guide](https://github.com/r-lidar/lidR/blob/master/vignettes/lidR-LAScatalog-engine.Rmd)
  describes buffered chunks and worker scheduling. The local cache has a bounded
  streaming fallback so a dense tile can finish with an extra pass.
- [copc.js](https://github.com/connormanning/copc.js/blob/master/readme.md)
  reads spatial hierarchy pages and nodes. Spatial requests are worth testing
  for an indexed COPC area of interest. An ordinary LAZ chunk table alone cannot
  guarantee spatially selective reads.
- The [OpenGIS Whitebox skill](https://github.com/znlgis/opengis-skills/blob/main/gis/whitebox-tools/SKILL.md)
  documents CLI and Python operations. [Whitebox WASM](https://github.com/opengeos/whitebox-wasm)
  provides a browser execution path. [WhiteboxGUI](https://github.com/opengeos/whiteboxgui)
  and [pysheds](https://github.com/pysheds/pysheds) illustrate interactive parameter
  controls and drainage analysis. The pysheds example snaps the outlet to high
  accumulation. Here a nearby stream is an explicit alternative so fixed-coordinate
  comparisons remain reproducible. The PGMaps workflow keeps the original DEM, masks,
  outlet choice, actual parameters and stage timings for an independent GIS check.
- GeoToolkit's `/analysis/whitebox` is reusable with a host-provided runner.
  GraphKit already handles histograms, numeric series, report figures and elevation
  profiles. For circular aspect avoid an ordinary mean. A future compass plot should
  account for 0°/360° wrap and exclude undefined aspect on flat ground.
- The wide reference DEM took 39.7 s for analysis and 82.3 s with exports.
  Try showing a validated preview while the GIS files are prepared, then measure
  time to first map, time to download and peak memory. Keep the source precision
  for downloads. A Float32 preview can lose information from Float64 derivatives.
