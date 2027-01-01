# Canopy from your tiles

`/dev/lidar/tiles/` (_Canopy from your tiles_, `src/pages/dev-lidar/tileChm/`) makes a 1 m canopy
height model of each LidarBC point cloud tile in a folder, in the browser, one to four tiles at a time. The
person downloads the tiles (from LidarBC, or through _BC coverage_), chooses the folder, and the page
writes a GeoTIFF for each tile and a VRT mosaicking them.

LidarBC's object store answers byte ranges but sends no CORS headers, so a page cannot read its tiles
itself: the person downloads them, and PGMaps never proxies them.

## The method

FAIB's canopy height model as lidR runs it (`scripts/lidar/chm-compare/chm_lidr.R`, `p2r_1m`), in
`src/lib/lidar/tileChm.ts`:

1. Withheld returns and classes 7 and 18 are dropped.
2. The ground returns (classes 2 and 9) are triangulated (delaunator, in coordinates relative to the
   tile's corner). Returns at the same position keep the lowest.
3. Each kept return takes its height above the triangle under it. A return outside the triangulation
   takes lidR's `tin()` extrapolation, `knnidw(3, 1, 50)`: the inverse-distance mean of the three
   nearest ground returns within 50 m, else the nearest ground return. The height is rounded to the
   file's z scale, as lidR writes it.
4. Heights above 80 m are dropped; each 1 m cell takes its highest return; a cell below 0 reads 0.
   The grid is the file's extent on whole metres; a return on a cell's edge goes to the cell east of
   it and south of it, as lidR places it.

The browser decodes one chunk at a time. The first pass keeps ground returns.
The second makes heights and keeps one value per cell. Change
`CHM_METHOD` (`tileChmFolder.ts`) when the result changes, so finished tiles are made again.

### Checked against lidR

The Albreda tile (LidarBC 083D047 2.3.4, 2020, 28.1 million returns) against lidR 4.3.3's `p2r_1m`
from the research note's third round (`docs/research/lidar-chm-methods-and-sources-2026-12-03.md`):

| Cells                        | Count     |
| ---------------------------- | --------- |
| Holding a height in both     | 1,431,484 |
| Empty in both                | 760,278   |
| Holding a height in one only | 0         |
| Equal                        | 1,427,888 |
| Within 1 cm                  | 1,428,059 |
| Within 10 cm                 | 1,428,718 |
| Mean absolute difference     | 2.6 mm    |

Of the 3,425 cells more than 1 cm apart, 3,055 lie within 50 m of the edge of the survey's returns,
where lidR's 200 m chunks with 20 m buffers triangulate different ground from one triangulation of
the whole tile; most of the rest lie on lidR's chunk lines.

## A folder of tiles

`src/lib/lidar/tileChmFolder.ts` decides what a folder holds and what a run does:

- **Tiles** are the LAS and LAZ files at the top of the folder (not COPC), read by their headers. A
  file naming no CRS is left out and listed.
- **Surveys.** Tiles share ground and a mosaic only with tiles of the same CRS and LidarBC year (from
  the file name), so two flights over one place stay apart.
- **Edges.** With _Join the ground over shared edges_ on, each tile's ground model takes its
  neighbours' ground returns within `CHM_NEIGHBOUR_BUFFER_M` (20 m) of its extent, the buffer the
  research note found within 3 cm of a whole-area run. A run first reads, once a tile, the ground each
  tile lends its neighbours (`*_edges_<hash>.bin`, named for the file and the boxes so a changed file
  or a new neighbour reads it again), then makes the tiles. The edge scan also keeps the tile’s own
  ground as ordered, signed LAS XYZ integers for the model worker. The model reuses that ground
  when the complete list fits. Otherwise it streams the tile again. No extra point cache is written
  to disk.
- **Outputs** in `chm-1m/` inside the folder include `<tile>_chm1m.tif` (Float32, 256-cell tiles,
  selected compression, NaN for no data, the tile's own CRS, `chmGeoTiff.ts`),
  `<tile>_chm1m.json` (the record: method, source file, neighbours used, counts, time),
  `<tile>_chm1m_preview.png` (the map's picture) and one `chm1m_<crs>_<year>.vrt` a survey.
- **Resume.** The record is written last. A tile whose record names the same method, file size and
  date, and neighbours, and whose GeoTIFF is there, is not made again.
  If a finished tile needs to supply missing ground to a neighbour, stopping that scan or
  failing to read its points leaves the finished model available for the next attempt.
- **The mosaic.** Tiles' grids sit on whole metres in one CRS, so the VRT places each at a whole-cell
  offset. A cell on the line between two tiles is filled from one tile's returns, not both.

- **A web page to send.** The map's _Save as a web page…_ takes the models themselves, joined where they share a CRS and
  whole-metre grid, read from the folder only for the part that is saved ([saving a map](map-html.md)).

### Browsers

- **Chrome and Edge** (`showDirectoryPicker`): the outputs go into the folder, and a later visit
  carries on. Nothing is kept in the browser's own storage.
- **Other browsers** read the folder through a file input: the outputs are kept for the visit and
  downloaded from the tile list and the mosaic section.

### Limits

| Limit               | Value                 | Constant                 |
| ------------------- | --------------------- | ------------------------ |
| Cell                | 1 m                   | `CHM_CELL_M`             |
| Highest height kept | 80 m                  | `CHM_MAX_HEIGHT_M`       |
| Neighbours' ground  | 20 m past the extent  | `CHM_NEIGHBOUR_BUFFER_M` |
| Extrapolation       | 3 returns within 50 m | `CHM_EXTRAPOLATE`        |
| Tiles at once       | 1 to 4 workers        | `MAX_WORKERS`            |
| Map picture         | 512 cells a side      | `PREVIEW_MAX`            |

Each worker holds one tile's ground model: about half a gigabyte for the Albreda tile (4.2 million
ground returns, 8.3 million triangles).

## Planning a browser run

For a block, start with **BC coverage**. The download step looks up the selected extent in
New Graph Environment’s LidarBC STAC catalogue (CC BY 4.0) and matches the stored asset URL.
It labels product medians when a file is missing from the catalogue, the search fails, or the
selection spans over 0.25° in either direction. A COPC's size cannot stand in for its source LAZ.
Counts for the entire map view still use the product median.

The optional downloaded-file check makes a separate read. Each LAS or LAZ worker marks cells
containing any return as it decodes. Each batch transfers at most 512 KiB. The cells are 2 m in
the source projection, coarser if a side would exceed 2,048 cells. The page tests up to 250,000
BC Albers sample locations against these grids. The resulting percentage estimates where
returns exist. Vegetation also counts, and small gaps can fall between samples.

Choose the same flight and include a ring of adjacent tiles around the area of interest.
Joining the ground can correct high or low heights at interior edges. It leaves the outer
perimeter exposed. At a shared cell the standard VRT uses the last valid source in file order.
For joined tiles from a single flight, **Download maximum VRT** keeps the highest valid
height across those cells. It uses GDAL 3.12 or newer and leaves the source tiles
and standard VRT intact. The map still shows the per-tile previews. Keep the GeoTIFFs beside
whichever VRT you open. Older GIS readers should use the standard VRT.

For **Tree inventory**, flatten the chosen mosaic to a single 1 m GeoTIFF and select
**Local · canopy height**. Provide at least 30 m of context around the property.
The buffered work rectangle must fit within 160 ha. For example, from the output folder
with GDAL 3.12 or newer installed, run

```sh
gdal_translate -co TILED=YES -co COMPRESS=DEFLATE chm1m_3157_2024_max.vrt canopy.tif
```

The folder estimate starts with LAS header counts and the selected number of workers.
It schedules the edge and model passes separately, since every required edge must be ready
before the first model starts. A lone tile runs on one worker. The low end uses the faster
Albreda measurements below. The upper end allows extra time for competing workers.
The range is a planning aid for compressed LAZ. Processor, ground density, other work,
and saved edges can all change it. Download, optional coverage, and subsequent inventory
are separate. During modelling the remaining time uses observed progress on this machine.
The elapsed clock includes the edge pass. Each tile’s own model time starts after that pass.
The lower estimate for standard POINT14 v3 tiles allows 0.35 s per million returns
for edges and 1.5 s for a full model, before applying the ground reuse discount.
The original rates of 0.7 s and 2.3 s apply to other tiles. The upper estimate
keeps the allowance for the full decoder and competition for CPU time.
For tiles eligible for reuse the lower estimate removes one third of the model time.
The upper estimate allows for a repeat scan. The ground cache gets 96 MiB per selected
worker, up to 384 MiB total and 96 MiB per file. The earliest pending models have priority.
Each point takes 12 bytes, with possible unused space in the last 65,536-point chunk.
The model worker receives these buffers by transfer and drops them before triangulation.
**Download tile timings and details** gives the per-tile records, including ground,
triangulation and height times in milliseconds, even from a read-only folder. The
`stats.reads` fields record the number of full decodes, cache outcome, point and byte
counts and edge time. Metadata reads are separate. A new joined tile usually takes
two decodes with reuse or three on overflow or when its budget is exhausted. With
saved edges or no neighbours the regular two-pass method runs.

## Automatic LAZ decompression

Standard LAS 1.4 format 6 LAZ files with a single POINT14 v3 item use
[batched decompression](../scripts/lidar/laz-batch/README.md) automatically.
The worker reads the coordinates, classification and flags needed for the
model in one call per chunk. Other point formats, extra dimensions, oversized
chunks and unavailable modules use the existing laz-perf reader. The model
and the way adjacent tiles share ground are unchanged.

The finished tile shows **batched LAZ** when every compressed chunk used
the new reader and **mixed LAZ** if both readers ran. The timing download
includes `stats.decompression.batchCalls`, `batchPoints` and `pointCalls`.
Each new model includes its own fresh edge read. A return read twice counts twice.
The original record of a finished tile stays unchanged if it later lends ground.
The [four-tile comparison](lidar-terrain-workflow.md#batched-laz-decompression)
includes both height engines.

## Optional Rust height calculation

In **Canopy from your tiles**, switch on **Use Rust for canopy heights** before
starting a run. This applies to new tiles. The ground model, height limits, LAS
rounding, edge extrapolation and output format stay the same. Existing results
remain current. To compare engines, use **Read a folder only** in a fresh tab
for each run so both process the same inputs from scratch.

JavaScript is the default. The experimental option loads a small Rust WebAssembly
module in each worker and copies the ground mesh once. Allow up to 448 MiB extra
per active tile during setup. Reduce **Tiles at once** if memory is tight. Larger
meshes, unavailable modules and failed allocations use JavaScript. If the module
stops during a run, the worker recalculates the pending batch in JavaScript and
continues with the same ground surface.

The finished tile shows which engine ran. **Download tile timings and details**
includes `stats.normalization` on new records. `engine` identifies `javascript`,
`rust-wasm` or `mixed` and `reason` explains a fallback when present. `wasmPoints`
counts heights computed by Rust. Outside the triangulation the worker always
uses the existing JavaScript extrapolator. `wasmBytes` measures the module's
linear memory, `batches` counts calls and `kernelMs` totals their elapsed time.
Both `setupMs` and `kernelMs` are already part of `timingsMs.heights`. Compare
the full page clock for the time saved across parallel workers.

## Speed

See the [matched before and after measurements](lidar-terrain-workflow.md) for the
current browser path. The four-tile page clock went from 6 min 40 s to 5 min 14 s
in a pair of fresh runs. The earlier runs below illustrate how much CPU load matters.

### Prince George, 13 July 2024 survey

Four adjacent 093G097 tiles, EPSG 3157, tested in headless Chromium 154 on a shared
4-vCPU, 16 GiB machine. The catalogue sizes matched all four LAZ files, 1,929,106,455
bytes total. The old 574 MB per-file approximation would give about 2.30 GB.
The browser used **Read a folder only**, four workers, joined ground and LERC + DEFLATE.
Other jobs were active. Repeat measurements on the target machine before planning a batch.

| Tile | Returns | LAZ | Read ground | Triangulate | Heights | Model including write |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SW 3.1.4 | 68.08 M | 436 MB | 291 s | 83 s | 476 s | 14 min 16 s |
| SE 3.2.3 | 76.09 M | 494 MB | 344 s | 57 s | 466 s | 14 min 36 s |
| NW 3.3.2 | 73.85 M | 481 MB | 295 s | 43 s | 506 s | 14 min 10 s |
| NE 3.4.1 | 79.39 M | 519 MB | 346 s | 55 s | 493 s | 15 min 3 s |

The models ran concurrently after about **3 min 42 s** for the shared ground pass.
Allow **about 19 minutes** for this job under similar load. The page clock showed
18 min 43 s and the automation saw all four results after 18 min 45 s. A separate
single-tile run of 3.2.3 took 7 min 5 s without neighbours. The first four-tile
forecast of 4 min 38 s to 10 min 51 s was too short. The revised range for the same
headers is 3 min 58 s to 21 min 42 s. This example informed the revision. A measured
pace can also change when load shifts or a worker moves to a different phase.

| Separate operation | Input | Elapsed |
| --- | --- | ---: |
| Fetch three additional LAZ files and the DEM references in parallel | Original LAZ already on disk | 1 min 48 s |
| Check downloaded point coverage | 76.09 M returns, 20.45 ha block | 3 min 19 s |
| Check coverage on four clips | 22.16 M returns, 16 ha at the junction | 48 s |
| Joined canopy on those clips | 4 workers, two runs | 2 min 41 s and 3 min 1 s |
| Tree inventory, then ZIP export | Original 20.45 ha block | 22 s + 12 s |
| Tree inventory, then ZIP export | 40.83 ha spanning both seams | 24 s + 16 s |
| Same inventory from maximum mosaic | Same block and settings | 32 s + 20 s |
| Restoration including ground and slope | One full 76.09 M tile | 4 min 33 s |
| Prepare four unthinned clips and hashes outside the browser | 660 × 740 m rectangle, low priority | 13 min 13 s |
| Restoration on the four clips | 22.16 M returns, 30 m context | 3 min 2 s |

These timings measure individual operations. They exclude manual setup, interactive
inspection and, for inventory, flattening the VRT. The four full tiles exceed the
two-pass vegetation workflow's input limit. Terrain-only mode streams these files.
Canopy modelling used all 297,400,959 returns as input.

**Check the joins.** For 3.2.3 compare the canopy with the highest eligible return in
each cell minus the corresponding provincial 1 m DEM, floored at zero. This is a second
ground model from the same survey. Differences over 2 m within 30 m of the north or
west grid edges fell from 254 to 2 cells after joining. The worst difference fell from
38.87 to 2.05 m there. Of the remaining 93 discrepancies across the tile, 91 lie on
the exposed south or east sides. All 204,326 supported cells on the original interior
block stayed within 1 cm of their earlier values.

The VRT and its four source rasters agreed on source order and NoData. Of 5,557 cells
with valid heights from multiple tiles, 712 were over 2 m lower than the highest
contributing height. Joining ground leaves this choice of canopy value unchanged.
Check the raw returns before interpreting a narrow break on a tile line.
Inside the crossing block, 1,190 cells had eligible returns from multiple input tiles.
Comparing to the maximum return elevation across files minus the provincial DEM,
the average absolute difference was 1.205 m with the standard VRT and 0.088 m with
the maximum VRT. The number more than 2 m apart fell from 184 to zero. Both VRTs
were checked against independent pixel merges.

**Check the inventory.** The crossing gave 9,094 crown candidates, 44 proposed stands
and 9,736 additional review points. Every candidate matched the sampled mosaic height
within 1 cm. Of 8,197 candidates with both diameter estimates, 1,404 crossed the
height/diameter threshold of 100 when switching models. A local canopy raster supplies
no measured diameters or stem sections. Keep review points out of totals and verify
stems in the field. Roughly half this block was outside the model's calibration range.
With the maximum mosaic, the same inventory gave 9,083 candidates, 45 stands and 9,711
review points. The two sets shared 9,072 locations at centimetre precision.

**Check the drainage extent separately.** The [Chromium comparison](../scripts/lidar/whitebox-browser/README.md)
uses PGMaps routing and the existing Whitebox WebAssembly package. At E 516217.5,
N 5980633.5, the 1 m provincial DEM gave Whitebox catchments of 20.5563 ha on the
small clip and 36.4552 ha with 500 m more terrain on every side. The larger PGMaps
catchment was 36.4571 ha. Neither expanded polygon touched a grid or NoData boundary.
Always test for boundary contact and rerun at the same outlet with more upstream terrain
when needed. A canopy buffer is too small to guarantee drainage coverage.
On the clipped LiDAR ground model the same coordinates landed off the channel and
returned only one contributing cell. Check the outlet on the actual surface, including
upstream gaps, before accepting a basin. Slope in Restoration is percent grade.
The Whitebox test exports degrees.

### What to optimize

The [existing Rust processor](../scripts/lidar/speed/README.md) ran as a native release
build on the same machine. In the tile's UTM grid we used `--fields used`, a 20 m
buffer, `QUANTIZE=0 DROP_OVERLAP=0 CELL_EDGE=down NEIGHBOUR_CHM=0 HEIGHT_STEP=0`.
The 76.09 M tile alone on one thread took 77.21 s, including 25.01 s decompression,
5.05 s parsing and 41.88 s for ground and heights. On four threads with three LAZ
neighbours it took 83.47 s, including 47.85 s reading neighbours.

For all four, read each file once with `--read-only --dump-returns` and `--border-out`
using the three other extents grown by 20 m as `--border-boxes`. Then use `--returns`,
`--direct-returns` and the other three borders as `--neighbours`. The four-thread
sequential run spent 353 s reading, 234 s modelling and used 4.13 GB of temporary
data. It reproduced the uncached native 3.2.3 grid exactly. The native output was
raw Float32. Browser runs also compressed GeoTIFFs, rendered maps and made previews.
CPU contention varied, so the 9 min 47 s native result cannot predict a WASM speedup.

Across 9,107,417 common source cells, 9,104,415 agreed within 1 cm. Of 413 cells
differing by over 2 m, 107 were within 30 m of an edge. The other 306 were clustered
on 3.3.2 where the provincial DEM has no values. The median distance from their
centres to a ground return was 12.47 m. Another 101 cells had a height only in Chromium.
Check sparse ground, edge extrapolation and masks before substituting the Rust engine.

The [browser terrain and timing checks](lidar-terrain-workflow.md) cover reuse on the
same survey, one-pass terrain, Whitebox drainage and the optional Rust worker.
This worker shares the browser's ground surface. The separate native processor above
builds its own surface.
The [height benchmark](../scripts/lidar/height-bench/README.md) compares point heights
before rasterization.

### Albreda, 2020 survey

Headless Chrome (Playwright's Chromium) on a cloud container with 4 vCPUs of an Intel Xeon at 2.1 GHz
and 15 GB, one tile at a time (the page's default below 8 cores), three neighbouring 2020 tiles of
LidarBC 083D047 (107.4 million returns, 439 MB of LAZ), with _Join the ground over shared edges_ on:

| Tile      | Returns | Ground pass | Triangulation | Heights | Made in |
| --------- | ------- | ----------- | ------------- | ------- | ------- |
| 2.3.2     | 30.0 M  | 20 s        | 7 s           | 37 s    | 65 s    |
| 2.3.4     | 28.1 M  | 20 s        | 5 s           | 33 s    | 58 s    |
| 2.4.3     | 49.2 M  | 35 s        | 13 s          | 65 s    | 114 s   |
| Edges     |         |             |               |         | 70 s    |
| **Total** | 107.4 M |             |               |         | 318 s   |

About 2.3 s a million returns for a tile, and 3 s a million with the edge pass. Node runs the same
code in the same time (64 s and 106 s for 2.3.2 and 2.4.3 alone), at 0.85 to 0.93 GB resident; a
LidarBC tile of 30 to 50 million returns takes one to two minutes on a machine of this class.

What the run checked:

- **The page's file is the method's.** Without neighbours, the GeoTIFF the page wrote equals a Node
  run of the same tile in every cell (2.3.2 through _Read a folder only_ and its download).
- **Joining the edges.** On 2.3.4, joining its neighbours' ground changed 4,209 cells, 3,776 of them
  within 20 m of the tile's edge and all but one within 50 m; every other cell is unchanged. (lidR's
  reference ran on the tile alone, so these cells move away from it.)
- **The mosaic.** GDAL (rasterio) reads each GeoTIFF and the VRT in EPSG:2955 on the tiles' own
  cells; the VRT equals each tile where that tile holds a value, and holds 1,913 fewer filled cells
  than the three tiles together, the cells on the lines between them.
- **Cells on the line.** Those 1,913 cells take each tile's part of the cell's returns, so the two
  tiles' heights there differ by 2 to 4 m on average, with or without the joined ground.
- **Resume.** After a reload and the same folder, the three tiles read _Made earlier_ and the run
  button _All made_, with nothing decoded.
