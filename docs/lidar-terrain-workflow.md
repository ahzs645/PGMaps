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

## Rust and WebAssembly height normalization

The [reproducible prototype](../scripts/lidar/height-bench/README.md) timed one
million queries in file order per clip in Chromium. Both implementations used
the same ground triangulation and LAS rounding. Each time is the median of six
warm trials alternating which implementation went first. The inclusive column
includes batch copies and JavaScript fallback for exceptional queries.

| Clip | JavaScript | WASM loop | WASM inclusive | Speed ratio | Fallback queries |
| --- | ---: | ---: | ---: | ---: | ---: |
| SW | 294.4 ms | 159.4 ms | 181.0 ms | 1.63× | 408 |
| SE | 300.1 ms | 187.8 ms | 199.4 ms | 1.51× | 109 |
| NW | 253.0 ms | 155.2 ms | 166.3 ms | 1.52× | 522 |
| NE | 418.9 ms | 210.0 ms | 234.5 ms | 1.79× | 232 |

All four million heights matched exactly. The sum of medians fell from
1,266.3 ms to 781.2 ms (1.62×, 38.3% less time). Extra WASM linear memory
was 34–47 MiB per clip. Initializing the module took 64–162 ms per clip and
copying the triangulation took another 37–189 ms. These are separate one-time
costs. The test excludes decoding, building the triangulation, merging neighbour
ground, raster updates and writing files. The 150–174 s height passes above
also include decoding, so applying the benchmark ratio to those times would
overstate the likely benefit.

The app retains its JavaScript implementation. Next, benchmark a bounded
batch inside the actual worker, reuse the WASM instance across batches, measure
peak memory at four workers, and compare complete rasters and seams before
making it the default. Keep the JavaScript path for low-memory devices.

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
