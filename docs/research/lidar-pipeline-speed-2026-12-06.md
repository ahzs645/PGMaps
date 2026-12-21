# Making the LiDAR area run faster: five changes measured (6 December 2026)

What each of five proposed changes to the area run (`scripts/lidar/area-run/`, `docs/lidar-area-run.md`)
does to its time and its products, measured on cloud VMs with a T4 or an L4 GPU with `scripts/lidar/speed/`
(README there). No point cloud left the VMs. Tiles: FAIB's two finished tiles used in the earlier comparisons
(`092k004_2_1_1`, 86 million returns; `093b097_4_3_3`), Eaglet's median tile (108 million returns)
and a 3 × 3 block of Eaglet's tiles. FAIB's products were read from its own distribution.

The [11 December PAVICS benchmark](lidar-pavics-scaling-2026-12-11.md) follows the Rust CPU engine
and 20 m border hand-over across eight operating areas. It compares 4, 6, 8 and 10 workers on the
same inputs and checks each output against its production tile.

## Short version

- **Downloads: LidarBC's object store gives about 85–110 MB/s in all, however many VMs ask.** One VM
  reached 85–110 MB/s with 24 streams (today's run uses 3, which gave 21–37 MB/s). Four VMs at once
  shared 73 MB/s; one VM alone straight after got 85 MB/s again. More VMs do not download faster;
  more streams on one VM do, up to about 24. At 85 MB/s Eaglet's 96 GB is about 19 minutes of
  downloading, against the 90-minute run's average of 18 MB/s.
- **Decompressing only the fields used saves about a third of the decompression** (Rust, 8–12
  threads: 4.1 s instead of 6.5–6.6 s on the first tile, 6.5 s instead of 10.6 s on the second; laspy
  on the GPU VM: about a quarter of its reading time). The products are the same.
- **One read for every product, with the move to BC Albers on the GPU, is 4.5–5.4 times faster than
  today's two programs** (39 s against 175 s, 43 s against 235 s, on an L4) and gives the same
  rasters: bare earth and CHM within 0.03 mm in every cell, the 246 metric readings FAIB's bands need
  within half a millimetre. The closed-form reprojection takes 1.8–2.4 s on the GPU where pyproj took
  30–45 s, and agrees with PROJ to 0.000015 mm across BC's four UTM zones.
- **A Rust engine on CPUs alone makes the bare earth and CHM of a tile in 22–38 s on 8 vCPUs** (15–25 s
  on 12 with Albers interpolated from a 25 m lattice of exact nodes, within 2 µm), and the same source,
  unchanged, also compiles to WebAssembly, which runs at 1.4–1.7 times its native time with the same products (on a piece: a whole tile does not fit in
  WebAssembly's 4 GB), and,
  because it interpolates the ground at each return rather than at the cell, its CHM is
  identical to FAIB's in 90–91 % of cells against 75–76 % for the GPU's. Bare earth and slope agree as
  before (96 % of cells identical, 99.95 % within 5 cm; slope classes 99.97–99.99 %).
- **The Rust engine with its heights on the GPU makes the bare earth and CHM of the proposal's chart
  tile in 16.9 s on a T4 GPU with 2 vCPUs** (23.7 s on the CPUs alone), against 28.4 s for the CuPy
  GPU code and 105.7 s for lidR on the same VM type: 6.3 times as fast as lidR. Its products agree
  with the CPU path within 0.3 mm (bare earth) and 7 mm (CHM) in every cell, and with FAIB exactly as
  the CPU path does. On 2 vCPUs what is left is the CPU's triangulation.
- **With a 20 m border from the tiles around it, each tile's products are exactly those of one
  triangulation over the whole area**, so tiles can be written on one Albers lattice and joined by an
  index (a GDAL VRT built in 12 ms) with no mosaic and no seam filling. Without the border, cells
  within 1 m of a tile's edge differ from it in 41 % of cells (up to 3.6 m), and slope classes within
  10 m of an edge in 1.2 %. Reading every neighbour whole made the runs 3.65 times longer; the border
  is only 16.5 % of a tile's returns.
- **Field tests on 21 more of FAIB's finished tiles and a 120-tile area (8 December, below):** the
  CHM is FAIB's to the centimetre in a median 89.5 % of cells (74–95 %), the bare earth in 95.2 %
  (99.96 % within 5 cm); half the CHM cells that differ come from FAIB's centimetre lattice in BC
  Albers and an eighth from overlap returns, and with both the median tile reaches 95.6 %. FAIB's height,
  share and summary bands agree in a median 98–99 % of cells, 96 % of its treetops are found (the
  treetop bands follow them, 80 %), and every file property matches FAIB's. The largest tile in the
  province's header sample (487 million returns) peaks at 8.1 GB. Handing each
  neighbour only its border made a tile 4 times faster than reading neighbours whole, with the same
  products. Per 100 million returns: 17 s on an L4 GPU, 30 s on 8 vCPUs (the cheapest, $0.004), 65 s
  on a T4 GPU with 2 vCPUs. 120 tiles (9.3 billion returns) took 77 minutes on one L4, held by
  downloads at 11 MB/s.
- **Getting closer to FAIB (9 December, below):** with positions on FAIB's centimetre lattice, overlap
  returns left out, a return on a row's edge put in the row above, and only the tile's own returns in
  the CHM (now the engine's defaults), the CHM is FAIB's to the centimetre on a median 98.9 % of the
  cells both fill (98.0–99.5 %) and within 10 cm on 99.91 %, at the same speed. The three tiles that
  stayed near 80 % were water: FAIB masks sea, lakes and open wetland water out of its CHM, by no rule
  the returns give (not adopted). What is left is 1 cm of height where FAIB's returns sit about 0.2 mm
  south of ours, two thirds of it the older inverse UTM series; moving ours to match gives a median
  99.5 %, kept as a setting for comparisons rather than the default.

## Downloads

`speed_job.py downloads`: N streams at once, each reading its own tile from Eaglet's list to nowhere
for 30–60 s. MB/s over all streams.

| Streams | L4 VM, 12 vCPU, Asia | High-memory CPU, 8 vCPU, Asia | CPU, 2 vCPU, US |
|---:|---:|---:|---:|
| 1 | 7.7 | 11.3 | 15.5 |
| 3 (today's `FETCHERS`) | 21.5 | 37.0 | 26.3 |
| 6 | 54.7 | 61.2 | 36.4 |
| 12 | 68.9 | 79.8 | 28.0 |
| 24 | 89.7 | 85.3 | 103.4 |
| 48 | 82.6 (the VM's kernel stopped answering) | 55.9 | 110.0 |

Four VMs (the 8-vCPU one and three 2-vCPU ones, in the US and Asia), started at the same second
with 24 streams each for 60 s: 13.4 + 20.4 + 17.1 + 21.9 = **72.8 MB/s together**. One of them alone,
straight after: **85.0 MB/s**. The limit is the store's, or the line in front of it, not the VM's.

The store is `nrs.objectstore.gov.bc.ca`, 142.34.213.132, the Province's own network in Victoria.
Connecting took 63–175 ms from the VMs. Running next to it is the ministry's question; from these VMs,
what helps is about 24 streams on one VM.

## Reading only the fields used

LidarBC's tiles are LAS 1.4 point format 6, whose LAZ compresses each field in its own layer, so a
reader can skip the layers it does not need. The products need XY and the return numbers, Z, the
classification and its flags.

| Decompression, seconds | Used fields | Every field |
|---|---:|---:|
| Rust (laz-rs), first FAIB tile, 8 vCPU | 4.1 | 6.5 |
| Rust, second FAIB tile, 8 vCPU | 6.5 | 10.6 |
| Rust, Eaglet's median tile, 12 vCPU | 5.5 | 8.7 |
| laspy (lazrs, parallel) on the L4 VM, reading step of the one-pass program, first / second tile | 8.7 / 12.8 | 11.3 / 16.7 |

laspy alone (`speed_job.py decode`), Eaglet's median tile, 108 million returns, 710 MB, each run its
own process, seconds:

| | 1 thread | 2 | 4 | 8 | 12 |
|---|---:|---:|---:|---:|---:|
| 8-vCPU VM, every field | 46.8 | 24.5 | 13.2 | 9.6 | |
| 8-vCPU VM, used fields | 29.6 | 15.5 | 8.4 | 6.1 | |
| L4 VM, every field | 72.1 | 37.7 | 19.8 | 13.0 | 10.9 |
| L4 VM, used fields | 45.0 | 23.7 | 12.9 | 8.6 | 7.5 |

Today's `tile_products.py` already decompresses in parallel (`LazrsParallel`), so the gain for it is
the fields, about a third. Turning the decompressed points into NumPy arrays adds 4–6 s at 8–12
threads whichever fields were read.

## One read, every product

`onepass_gpu.py` reads a tile once (laspy, used fields only), moves the returns to BC Albers on the
GPU (`reproject.py`) and makes the bare earth, CHM, 11 m slope classes, the metric readings FAIB's
bands need, the treetops and the treetop bands. Today the same tile goes through `basics_gpu.py`
and then `metrics_gpu.py`, each reading the LAZ and calling pyproj on the CPU, the metrics program
computing all 1,279 readings. L4 VM, median of two runs each in its own process, start to end:

| Tile | Today: basics + metrics | One pass | Faster by |
|---|---:|---:|---:|
| `092k004_2_1_1` | 66.4 + 108.8 = 175.2 s | 39.1 s | 4.5 × |
| `093b097_4_3_3` | 80.1 + 155.1 = 235.2 s | 43.4 s | 5.4 × |
| Eaglet's median (no FAIB grid) | 30.8 s (UTM, no metrics) | 38.2 s (Albers, metrics, treetops) | |

Where the time went on `093b097_4_3_3`: moving to Albers 44.8 s in pyproj, 2.4 s on the GPU; the
metrics 70.2 s for 1,279 readings, 11.6 s for the 246 FAIB's bands use; reading 19–20 s twice, 12.8 s
once.

Products against today's: bare earth and CHM differ by at most 0.03 mm (float rounding of the two
reprojections), with no cell filled in one and empty in the other; the 246 readings are within 10⁻⁴
in 99.95–100 % of cells. Against FAIB's own files, interior cells:

| | `092k004_2_1_1` | `093b097_4_3_3` |
|---|---:|---:|
| Bare earth identical / within 5 cm | 96.5 % / 99.95 % | 95.3 % / 99.98 % |
| CHM identical / within 5 cm | 74.7 % / 97.1 % | 76.4 % / 96.7 % |
| Slope class at 11 m | 99.99 % | 99.97 % |
| Treetops in FAIB's 1 m cell (F1) | 0.964 | 0.966 |

## A Rust tile engine on CPUs

`rs_tile/` (laz-rs 0.12, spade 2, rayon): reads the LAZ whole, decompresses its chunks in parallel
(used fields), moves every return to Albers in closed form, triangulates the ground in 250 m chunks
with 20 m buffers and interpolates the TIN at each cell centre (bare earth) and at each return (its
height, as LAStools' `lasheight` does), keeping the highest return in each 1 m cell. No GPU. On FAIB's
grid, start to end:

| vCPUs | `092k004_2_1_1` | `093b097_4_3_3` | Eaglet's median |
|---:|---:|---:|---:|
| 2 | 58.7 s | 86.2 s | 83.4 s (L4 VM) |
| 4 | 30.7 s | 52.7 s | 45.1 s (L4 VM) |
| 8 | 22.5 s | 37.9 s | 29.8 s (L4 VM) |
| 12 (L4 VM) | 22.9 s | 33.2 s | 26.8 s |

Most of "reading the returns" is the Albers formula on every return: the same tiles in their own UTM
take 1.1–1.9 s for that step against 9–12 s (8 vCPUs), whole runs 14.6 s, 22.5 s and 16.4 s. Filling the
arrays in parallel instead of one return at a time saved under a second. What did save it: computing
Albers exactly on a lattice over the tile (`--albers-lattice M`) and interpolating each return
bilinearly between the four nodes round it. Across 25–50 m the map from UTM to Albers is all but
straight, and the returns land within 1.7 µm (25 m) or 6.6 µm (50 m) of the exact formula:

| L4 VM, 12 vCPU | Exact | 50 m lattice | 25 m lattice |
|---|---:|---:|---:|
| `092k004_2_1_1`: Albers step / whole run | 8.3 / 21.8 s | 1.8 / 15.3 s | 1.8 / 15.2 s |
| `093b097_4_3_3` | 12.1 / 31.7 s | 2.6 / 22.4 s | 2.7 / 22.4 s |
| Eaglet's median | 10.5 / 25.7 s | 2.2 / 17.5 s | 2.2 / 17.3 s |
| Bare-earth cells more than 1 mm from exact | | 0–4 | 0 |
| CHM cells more than 1 mm from exact (of 2.3–2.5 million) | | 6–41 | 0–12 |

A CHM cell moves only where a return lies within microns of a cell edge and is that cell's highest;
those few cells then hold the neighbouring cell's height. At 25 m that is up to five cells in a
million. The exact formula stays the default.

The 8-vCPU breakdown for `093b097_4_3_3`: decompression 6.5 s, reading the returns and moving them to
Albers 15.3 s, bucketing 3.5 s, triangulation and heights 12.2 s (17 s and 71 s of CPU time).

Against FAIB, the bare earth and slope agree as the GPU's do (96.5 % and 95.4 % of cells identical);
the CHM is identical in **91.3 % and 89.6 %** of cells against 74.7 % and 76.4 % for the GPU, which
interpolates a 0.25 m height grid rather than the TIN at the return. Within 5 cm both agree on 97 %;
the rest is not the height step.

An area run uses the native build. WebAssembly is an option for the same source, for running the
engine in a browser or a WASM runtime; nothing in it is written for one target only.

**As WebAssembly** (`wasm32-wasip1`, run by wasmtime 29 on the 8-vCPU VM), on a 10-million-return
piece of Eaglet's median tile: 9.0 s on one thread against 6.7 s natively (1.34 times as long), the
bare earth the same bytes and the CHM within 0.002 mm. A whole tile does not fit: WebAssembly's
32-bit memory stops at 4 GB, and this engine holds the decompressed tile (3.2 GB for 108 million
returns) beside its parsed returns. To run in a browser or a WASM runtime, it would read the tile a
chunk at a time, as PGMaps' own large-LAZ reader does (`src/lib/lidar/largeLaz*.ts`).
With WASI threads (`wasm32-wasip1-threads`, the same runtime):

| Threads | Native | WebAssembly | |
|---:|---:|---:|---:|
| 1 | 6.7 s | 9.4 s | 1.4 × |
| 4 | 2.0 s | 3.1 s | 1.6 × |
| 8 | 1.6 s | 2.6 s | 1.7 × |

Decompression is where WebAssembly loses most (1.3 s against 0.5 s at 8 threads). wasmtime 48 has
dropped the WASI threads flag; version 29 still runs it.

The first build had a bug the compiler could not see: a LAZ file with fixed-size chunks lists every
chunk at the full size, the last one too, and laz-rs passes that on. The engine now takes the last
chunk's count from the header and checks the total. Writers also differ on whether the first chunk's
byte count includes the 8-byte offset in front of it (laz-rs's own writer counts it, LidarBC's files do
not); the engine fits the counts to where the chunk table starts.

## The GPU path

`rs_tile --gpu` (wgpu 30 through OpenGL ES 3.2 with no display; `gpu.rs`, `heights.wgsl`) keeps the
Rust engine's reading, its Albers step and its TIN, triangulated by spade on the CPU, and moves the
heights to the GPU: each ground triangle is rasterised over the cells and returns under it, the bare
earth read at each cell centre and each return's height above the ground, the highest kept per 1 m
cell. `--gpu-check` runs the CPU path too and compares every cell. Run with `gpu_job.sh` on a T4 GPU
(2 vCPUs of a 2.0 GHz Xeon) and an L4 GPU (12 vCPUs), on FAIB's two tiles and their grid.

**One cell 0.15 m out, traced.** The first build put one CHM cell of `093b097_4_3_3` 0.15 m from the
CPU path's. Traced return by return, its highest return (21.25 m) lay in a ground triangle of 0.003 m²
whose corners were 8.3 m apart in height, a sliver on a near-vertical step. The shader held positions
as f32 metres from the chunk's corner, good to about 0.015 mm at 250 m; across a sliver a few
millimetres wide that moved the ground under the return by 0.15–0.18 m. Positions now reach the GPU
as whole metres and an f32 fraction, and each triangle is tested relative to one of its corners,
where whole metres subtract exactly.

**The CPU work round the kernels.** Batches are planned before triangulating (a TIN of n points has
at most 2n − 5 triangles); each batch's chunks are triangulated in parallel on a thread of their own
while the GPU runs the batch before; the prefix sum that places each triangle's cells runs on the GPU,
so a batch is one submission and one read-back.

Against the CPU path, every cell: bare earth within 0.07 mm (`092k004_2_1_1`) and 0.3 mm
(`093b097_4_3_3`), CHM within 5.0 mm and 7.0 mm, no cell more than 1 cm apart. Against FAIB the two
paths score the same to the figure: bare earth mean error 2.6 mm; CHM identical in 91.3 % and 89.6 %
of interior cells, within 10 cm in 97.7 % and 97.3 %; 1 m slope class the same in 99.8 % and 99.5 %.

Ground and heights, wall seconds, CPU path / GPU path (the first build's GPU figure in brackets):

| GPU, vCPUs | `092k004_2_1_1` | `093b097_4_3_3` |
|---|---:|---:|
| T4, 2 | 37.1 / 15.1 (18.8) | 54.8 / 19.3 (25.6) |
| L4, 2 | 23.2 / 8.9 (12.0) | 36.4 / 11.6 (15.9) |
| L4, 12 | 6.3 / 4.0 (6.1) | 9.2 / 5.3 (8.3) |

On the T4, `093b097_4_3_3`'s 19.3 s is 14.3 s of waiting for the CPU to triangulate and prepare the
first batch (28.2 and 5.5 CPU-seconds on 2 vCPUs), 2.8 s of upload, 1.8 s of kernels and read-back and
0.2 s of start-up. A tile is two batches, so only the second batch's triangulation overlaps the GPU.
Whole tiles on the T4, start to end: the CPU path 71 s and 107 s, the GPU path about 49 s and 71 s, of
which decompression is 26 s and 39 s.

**The proposal's chart tile.** `chart_job.sh` on LidarBC 083D047 2.3.4 (28.06 million returns), raw
LAZ to bare earth and CHM on the tile's own UTM grid, three runs of each path, each its own process:

| GPU, vCPUs | CPU path, runs (median) | GPU path, runs (median) |
|---|---:|---:|
| T4, 2 | 24.5 / 23.7 / 23.2 s (23.7 s) | 18.6 / 16.7 / 16.9 s (16.9 s) |
| L4, 12 | 5.6 / 5.2 / 5.5 s (5.5 s) | 5.0 / 4.9 / 4.8 s (4.9 s) |

On the T4 that is 6.3 times as fast as lidR (105.7 s) and 1.7 times as fast as the CuPy GPU code
(28.4 s), both timed on the same VM type (`lidar-chm-methods-and-sources-2026-12-03.md`). These are
`rs_tile`'s own clock, from the start of the process to the rasters written as raw f32; the other
tools were timed from outside the process. With 12 vCPUs the triangulation is no longer the wait, and
the GPU saves under a second.

What is left on a small VM is spade's triangulation on the CPU. A GPU Delaunay, as the CuPy code uses,
would take it off; reading the next tile while this one triangulates would hide decompression on a
VM with cores to spare.

## Edge buffers and an index instead of the mosaic

`edge_job.py` on the 8-vCPU VM: a 3 × 3 block of Eaglet's tiles, each run three ways on its own
extent on whole metres of BC Albers, so all tiles share one 1 m lattice:

- **alone**: from its own returns, as today;
- **buffered**: with the returns of the tiles next to it in its grid and 20 m round it;
- **reference**: the centre tile with all eight neighbours and a 200 m buffer.

Centre tile against the reference, by distance inside its own footprint:

| | 0–1 m | 1–5 m | 5–20 m | beyond 20 m | its grid outside its footprint |
|---|---:|---:|---:|---:|---:|
| Alone, bare earth same to 1 mm | 59.4 % (95th percentile 9 cm, worst 3.6 m) | 99.4 % | 100 % | 100 % | empty (244,861 cells) |
| Alone, CHM same | 55.1 % (worst 13.5 m) | 98.8 % | 100 % | 100 % | 2,841 cells, 7 % same |
| Buffered, bare earth and CHM | 100 % | 100 % | 100 % | 100 % | 100 % |

Joined:

- **Alone tiles** joined (first value for the DEM, the highest for the CHM, as `mosaic.py` does)
  leave 66 empty cells inside the block and steps of up to 5 m in the DEM; their CHMs overlap on
  1,200–1,500 cells a pair with a 95th-percentile difference of 7–11 m. Slope classes within 10 m of a
  tile edge: 98.8 % as the reference's, 0.3 % with no class.
- **Buffered tiles** overlap their neighbours' grids by 100,000–140,000 cells a side, and every one of
  those cells has the same value in both (three CHM cells in 141,491 differ in one pair). Written as
  COGs (2.4 s for the nine) and joined by `gdal.BuildVRT` with NaN as no data (12 ms), the VRT matches
  the reference in every cell and loses none: the no-data lines the first VRT mosaic showed came from
  tiles without the border. Slope classes near the edges: 100 %.

Cost: the buffered runs read every neighbour whole, 3.65 times the alone runs' time (831 s against
228 s for the nine; the centre tile 158 s against 26 s). What a tile needs from its neighbours is
16.5 % of its own returns (15.3 million against 92.7 million for the centre): a run that keeps each
tile's 20 m border as it reads it, and hands it to the tiles next to it, would add that many points to
the triangulation and no reads. That hand-over is not built yet.

## What follows for an area run

From the figures above (arithmetic, not a measured run):

- The download is the floor: about 19 minutes for Eaglet's 96 GB at the store's 85 MB/s, with one VM
  holding 24 streams.
- A tile of Eaglet's median size downloads in about 9 s at that rate and takes 30–38 s to make on one
  L4 (one pass, every product) or one 8-vCPU VM (Rust, bare earth and CHM). About four such workers
  keep up with the store; more do not help.
- With 20 m borders handed from tile to tile, the products are those of one triangulation of the
  whole area, and the area's rasters are the tiles' own COGs and an index: the 51 GB high-memory
  mosaic step, its seam filling and its memory limit go.

## Field tests (8 December 2026)

Ten tests of the Rust engine against FAIB on more than its two reference tiles, and of how fast a
whole area goes, run with `scripts/lidar/speed/fieldwork/` (README there) on three VMs: a T4 GPU with
2 vCPUs, an L4 GPU with 12 vCPUs, and 8 vCPUs with no GPU. As before, no point cloud left the VMs.

### 1. Twenty-one finished tiles

`pick_tiles.py` drew 24 of FAIB's finished sheets across flight years, densities, canopy heights and
BEC zones. For the three of 2019 (all on 102I, the sparsest tiles picked) FAIB's index gives a ZIP
name with no flight dates, and the distribution has no file there (404), so 21 were compared:
flights of 2023, 2024 and 2025, eight BEC zones (BWBS, CDF, CWH, ESSF, IDF, MS, SBPS, SBS), 33–309
million returns. Older and sparser flights are still untested. Each tile was made from its own
returns, as FAIB's are.

| | lowest tile | median | highest tile |
|---|---:|---:|---:|
| CHM cells the same to the centimetre | 74.0 % | 89.5 % | 95.3 % |
| CHM within 10 cm | 94.2 % | 97.1 % | 99.8 % |
| CHM, 99th percentile of the difference | 0.02 m | 0.64 m | 2.05 m |
| Bare earth the same to the centimetre | 85.2 % | 95.2 % | 97.9 % |
| Bare earth within 5 cm | 99.62 % | 99.96 % | 99.99 % |

The two FAIB tiles of the earlier comparisons (90–91 % of CHM cells) sit at the median. The lowest
CHM figures are two coastal CWH tiles of tall timber.

### 2. Why a cell is not FAIB's

`residuals.py` takes each CHM cell that is not FAIB's to the centimetre (14.5 % of the inner cells of
the 21 tiles) and puts it down to the first cause that explains it:

| Cause | Share of the cells that differ |
|---|---:|
| Fixed by putting positions and heights on FAIB's centimetre lattice in BC Albers (`QUANTIZE=1`) | 49.5 % |
| Fixed by leaving out returns flagged as overlap (`DROP_OVERLAP=1`) | 12.0 % |
| Fixed only by both | 1.0 % |
| The bare earth under the cell differs | 7.4 % |
| A value in one product only (mostly cells along the tile's rotated edge) | 17.6 % |
| Other, within 2 cm / 2–10 cm / 0.1–1 m / over 1 m | 4.6 / 2.7 / 3.7 / 1.5 % |

With both changes the median tile goes from 87.6 % of inner CHM cells the same to 95.6 %, and every
tile gains; three tiles (two CWH, one SBPS) stay at 78–82 %. FAIB rounds coordinates to its
centimetre lattice when it reprojects, and its CHM leaves the overlap returns out: making both the
engine's default is the change these figures argue for. Both are the defaults since 9 December, with
a third rule found after (see _Getting closer to FAIB_); the three low tiles were water.

### 3. Metric bands and treetops

`rs_tile --metrics` makes FAIB's 60 bands on its 20 m grid and its treetops in the same run, in 1–3 s on
tiles of 36–70 million returns and 26 s on the largest (309 million), on 8 vCPUs. A band is counted
the same when within one rounding step (1 cm, 0.001 for fractions, one return for counts), on the
inner cells where both runs counted the same returns (`chm_all` within 0.1 %):

- **Height percentiles** (`chm_p02`…`p98`): median 98.4 % of cells a tile; the worst band on any tile
  90 %.
- **Shares below a height** (`chm_b02`…`b98`): median 98.8 %. They are counted at or below p % of the
  cell's highest return in whole centimetres, as FAIB's are; in cells of standing timber (highest return
  10 m or more) 97–99.9 %, but in bare cells (under 0.5 m) a 1 cm difference in a height moves a return
  across the threshold, and there they agree in as few as 29 % of cells.
- **Mean, maximum, deviation, gaps, vertical complexity, quadratic mean**: median 99.1 %.
- **Treetops**: 92.3–97.3 % of FAIB's treetops found (median 96.2 %), 93–97 % of ours in FAIB's. The
  treetop bands (`TT…`) follow them: a cell with one treetop more or less differs, so 62–97 % of cells
  are the same to the centimetre (median 80 %) and 97–99 % within a metre.

### 4. Files as FAIB writes them

`products_to_tif.py` and `compare_products.py`: on all 21 tiles both files match FAIB's in every
property read: CRS (BC Albers with CGVD2013), size, transform, float32, 512 × 512 tiles, deflate, no
predictor, NaN as no data, pixel interleave, overviews at 2 and 4, band names. Our bare earth and CHM
file was 1.26–2.29 times the size of FAIB's (median 1.33): every cell of FAIB's CHM is on the
centimetre, and ours was not. `products_to_tif.py` now writes the CHM to the centimetre, which makes
the file 0.7–0.8 times FAIB's on the three tiles tried and changes no cell by more than 5 mm.

### 5. The CHM summarised to VRI polygons

`vri_summary.py` reads the treed VRI polygons with 80 % or more inside each tile from DataBC's WFS
(331 polygons in the 21 tiles, heights projected to 31 December 2025) and sets each candidate
summary of the CHM against `PROJ_HEIGHT_1`:

| Summary of the polygon | Bias | Mean abs. difference | Median abs. | r | Within 3 m |
|---|---:|---:|---:|---:|---:|
| Mean of cells 2 m or more | −8.2 m | 8.6 m | 8.0 m | 0.67 | 17 % |
| 90th percentile | −1.4 m | 3.8 m | 3.0 m | 0.79 | 50 % |
| 95th percentile | +0.3 m | 3.7 m | 2.9 m | 0.79 | 53 % |
| 99th percentile | +3.5 m | 4.9 m | 3.8 m | 0.72 | 41 % |
| Treetops, 75th percentile | −0.5 m | 3.7 m | 2.9 m | 0.79 | 52 % |

The 95th percentile of the CHM and the 75th percentile of the treetops sit on the inventory's height
with no bias; the spread is the inventory's against the LiDAR, not ours against FAIB's: every summary
made from our CHM is within 0.1 m of the same summary from FAIB's CHM in each tile's mean (0.00–0.09 m,
one tile's 99th percentile 0.28 m). Which summary FAIB uses for Tier 1 is not stated in its
specification.

### 6. The largest tiles

The two largest files in the province's header sample (487 and 469 million returns): the engine
before reading in pieces peaked at 24.7 and 23.8 GB; reading in pieces, 8.1 and 8.3 GB, in 132 and
128 s on 8 vCPUs, so the largest tile fits on the T4 VM (12.7 GB). On tiles of 36–185 million returns
the peak is 1.4–3.6 GB on 8 vCPUs and 3.7–6.1 GB with the T4.

### 7, 9 and 10. An area run

`area_rs_job.py` on the L4 VM: the 120 sheets FAIB has finished nearest one sheet (`--centre`),
59–114 million returns each, 9.3 billion in all and 49.4 GB of LAZ, downloads
included. It runs three stages at once: 4 downloads, a reader that decodes each tile once
(`--read-only`), keeps its returns on disk and writes the borders its neighbours need, and a worker
that makes a tile's products with the GPU as soon as its own returns and every neighbour's border are
there.

**Border hand-over (test 9).** FAIB's grids are boxes in BC Albers round tiles that are turned in it,
so neighbouring grids overlap: what a tile hands each neighbour is its returns inside that neighbour's
grid and 20 m round it (`--border-boxes`). That is 4.7–13.9 % of a tile's returns (median 11.4 %).
For the tile with eight neighbours, borders gave its products in 13.8 s against 55.0 s with the eight
neighbours read whole, from the same returns (10,109,459 against 10,109,456). The two runs' products
are not bit for bit the same: 18,823 CHM and 336 bare earth cells differ, 99 % of them by less than
0.02 mm, from the 32-bit offsets the GPU heights take from a slightly different origin; three CHM
cells differ by more than 1 mm (the most 2.1 cm) and no bare earth cell by more than 6 mm.

**Decompression hidden (test 7).** The reader took 10 s a tile (median; 0.13 s per million returns)
and the worker 13 s (0.16 s per million), in parallel, so the products of one tile come out about
every 13 s once the returns are there: no tile waited for its own decoding.

**The run (test 10).**

| | |
|---|---:|
| Wall time, 120 tiles | 77.2 min (38.6 s a tile) |
| The worker busy | 47.0 min (61 % of the wall time) |
| Downloads | 49.4 GB at 10.7 MB/s in all (a tile's download 29–345 s, median 41 s) |
| 8 tiles first, one at a time (download, then products from the LAZ alone) | 55.5 s a tile |
| CHM the same as FAIB's to the centimetre, all cells / inner cells | 89.3 % / 89.5 % (median tile; 85–93 %) |
| Bare earth the same to the centimetre | 96.3 % (93–98 %) |

The run was held by its downloads: LidarBC's store gave 10.7 MB/s through 4 streams that evening,
against 85–110 MB/s through 24 streams in the download test, and the worker waited for returns 39 % of
the time. With the borders in, a tile's edge cells agree with FAIB's as well as its inner cells (89.3
and 89.5 %). The cells filled in our products and empty in FAIB's (a median of 157,666 a tile) were
put down here to FAIB's grid outside the tile's footprint. That was wrong: FAIB's CHM holds only the
tile's own returns, so the neighbours' borders filled cells FAIB leaves empty; with the CHM made from
the tile's own returns (the default since 9 December) they are 0–7,233 a tile, except where FAIB
leaves water out (see _Getting closer to FAIB_).

A second run of 40 tiles with 16 streams, to see the worker kept busy, did not finish: its VM was
reclaimed before the first tile was done, and it was not repeated. By the download test's figures
(arithmetic, not measured), at 85 MB/s a tile of this area downloads in about 5 s, so with about 24
streams the worker (13 s a tile on the L4) rather than the store would set the pace.

### 8. Cost per tile

`faib_sample_job.sh timing`: the same five forested tiles (36–185 million returns, 404 million in all)
each run twice on each VM, products only, downloads apart. Prices are Google Cloud's on-demand rates in
us-central1 for the matching machine types, December 2026.

| VM | Price an hour | Time for the five (mean of two runs) | Per 100 million returns | Cost per 100 million returns |
|---|---:|---:|---:|---:|
| L4 GPU, 12 vCPUs (g2-standard-12), GPU heights | $1.000 | 69.5 s | 17.2 s | $0.0048 |
| The same, CPUs only | $1.000 | 80.2 s | 19.8 s | $0.0055 |
| 8 vCPUs, no GPU (n1-highmem-8) | $0.473 | 121.6 s | 30.1 s | $0.0040 |
| T4 GPU, 2 vCPUs (n1-highmem-2 + T4), GPU heights | $0.468 | 262.8 s | 65.0 s | $0.0085 |
| The same, CPUs only | $0.468 | 379.7 s | 93.9 s | $0.0122 |

The 8-vCPU VM makes the products at the lowest cost a return and the L4 at the lowest time; on the T4's
2 vCPUs what is left is the CPU's triangulation, so it is slower than 8 vCPUs with no GPU and costs
twice as much. The 120-tile area run (9.3 billion returns) kept its L4 busy for 47 minutes ($0.78)
and ran for 77 ($1.29): the downloads, not the products, set the bill. Peak
memory with the GPU was 4.0–7.4 GB on the L4.

Prices: the L4 VM from Google's accelerator-optimised price list; n1-highmem-2 ($0.1183) and
n1-highmem-8 ($0.4732) from third-party price lists of Google's rates; the T4 at $0.35 an hour from
Google's GPU price list. Spot and committed-use rates are lower and were not used.

## Getting closer to FAIB (9 December 2026)

Every change test 2 pointed at, and the two it could not explain (the cells one product fills, and the
three tiles that stayed at 78–82 %), tried one at a time with `fieldwork/closer_job.py` on 8 vCPUs:
the three lowest tiles of test 1 (two coastal CWH, one SBPS) and three typical ones, each made with and
without its neighbours' borders and compared with FAIB's on every cell of FAIB's grid. `trace_faib.py`
then followed each cell still different back to the return FAIB's value came from, and the winning
rules were run again on all 21 tiles of test 1. Positions were moved to BC Albers by the exact formula
here; the 25 m lattice of test 1 gave the same cells to within 0.01 point.

### What each change does

CHM cells the same to the centimetre, of the cells both products fill (the first tile's figures in the
first four rows are from a first run of the same job):

| Change | 092L072444 | 092L074131 | 092O073423 | 093B062211 | 093N048312 | 094A072114 |
|---|---:|---:|---:|---:|---:|---:|
| The rules of test 1 | 78.9 % | 88.8 % | 91.3 % | 89.5 % | 89.7 % | 90.7 % |
| Positions rounded to the centimetre in BC Albers | 94.2 % | 95.2 % | 93.8 % | 94.7 % | 94.2 % | 94.4 % |
| Overlap returns left out | 79.1 % | 89.6 % | 93.4 % | 91.1 % | 91.0 % | 92.7 % |
| Both | 94.4 % | 96.0 % | 96.0 % | 96.4 % | 95.5 % | 96.5 % |
| Both, and a return on a row's edge in the cell above | 98.0 % | 98.9 % | 99.1 % | 98.8 % | 98.7 % | 99.1 % |
| … with the neighbours' borders, for the ground only | 98.2 % | 94.5 % | 99.2 % | 98.9 % | 98.8 % | 99.2 % |

- **The centimetre**: rounding each return's position in BC Albers to 0.01 m, as FAIB's files store
  it, is the largest change (+2.5 to +15 points). Doing so after the 25 m lattice instead of the exact
  formula changed nothing.
- **Overlap returns**: +0.2 to +2.1 points; the bare earth does not change.
- **A row's edge**: a return exactly on the line between two rows (common once positions are on the
  centimetre) went in the row below; LAStools' `lasgrid` counts rows up from the bottom and puts it in
  the row above. Changing that adds another 2.4–3.6 points, more than overlap.
- **The neighbours**: FAIB's CHM holds only the tile's own returns. With the neighbours' borders in the
  CHM, 23,000–183,000 cells in FAIB's grid outside the tile were filled in ours and empty in FAIB's (the
  cells test 7 put down to FAIB's footprint); taken for the ground only, none are. The borders raised
  the bare earth by 0.1 point on five tiles and lowered both products on 092L074131 (98.2 to 98.0 % for
  the bare earth); FAIB's products for that tile are dated January 2025 and some of its neighbours'
  June 2026.
- **Two rules tried and not kept**: leaving ground returns out of the CHM made 12–11,900 cells FAIB
  fills and we no longer did, and one tile's CHM has 12,657 cells at exactly 0, which only ground returns
  give; keeping a rounded position on its own side of a whole metre in single precision
  (`KEEP_EDGE_SIDE=1`) changed no cell.

### The three low tiles: water

They were low because test 1 counted every cell one product fills as different. Our CHM fills
373,000–436,000 cells of each that FAIB's leaves empty, in one block each: on the two coastal tiles the
sea (FAIB's bare earth there a flat 2.1 m on one, empty on the other), and on the SBPS tile lakes and
wetlands (36 % of those cells in the Freshwater Atlas's lakes, of which FAIB fills 1,365 of 276,151
cells, and 51 % in its wetlands, of which FAIB fills 12 %). The returns there are classes 1 and 2, as
elsewhere. Of the cells both fill, the three agree in 98–99 %.

Two ways FAIB could leave water out were tried, and neither is it:

- **Long triangles (`lasheight -kill`)**: leaving out a return whose ground triangle has an edge longer
  than 50 or 100 m emptied 2–7 of 435,995 water cells on the first tile; at 10 m it emptied 78 and
  also emptied 6,700 cells FAIB fills; at 5 m, 61,000. The same on the bare earth changed nothing. Water
  in these tiles has ground returns close enough that no length separates it from land.
- **A rule read from the returns**: `water_probe.py` searched each tile for the one threshold (returns
  in the cell, share of single returns, our CHM, unclassified share) that best told the cells FAIB
  leaves empty from the shore cells it fills. Each tile's best rule is a different one, and the best
  on one tile (single returns above 97 %) is right on 73 % of another tile's shore cells.

So FAIB's CHM leaves water out by a mask, very likely a water layer cut from the CHM after it is made;
its specification does not say which. **Decision: not adopted.** Our CHM keeps water at about 0 m,
which is what the returns say; a user who wants FAIB's footprint can mask with the Freshwater Atlas
and the coastline, and the comparisons here count only the cells both products fill.

### What is left: 1 cm, and a fifth of a millimetre

`trace_faib.py` on the cells still different, 30 m or more inside each of the six tiles (112,686
cells):

| Where FAIB's value comes from | Share |
|---|---:|
| A height 1 cm below our highest, the return not on a cell edge | 36.8 % |
| No return within 1.1 cm of FAIB's value: FAIB 1 cm higher (nearest return 1 cm off in a median cell) | 38.6 % |
| … FAIB lower | 1.9 % |
| A return on the cell's edge that FAIB put in the next cell, or our top return on an edge | 9.2 % |
| A return we drop (an overlap return) | 0.3 % |
| Not settled: the trace's own TIN did not give our highest return | 13.3 % |

Most of what is left is a centimetre either way: the same returns, a height rounded to the other side of
a half centimetre. FAIB's bare earth is itself on the centimetre (every cell of its files), and ours,
rounded, is 1 cm off in 1.4–5.6 % of cells, a median 0.2–0.5 mm from the half centimetre. So the two
ground surfaces are a fraction of a millimetre apart. Each way that could happen was tried on the six
tiles (CHM cells the same, of the cells both fill; first tile shown, the others moved the same way):

| Tried | 092L072444 | Result |
|---|---:|---|
| Today's rules | 98.04 % | |
| Positions and heights kept as doubles to the end (now the default, `EXACT=1`) | 98.04 % | no change |
| The same as single precision, as before 10 December (`EXACT=0`) | 98.05 % | no change |
| Heights read at the reprojected position, rounded only to find the cell (`ROUND_AFTER=1`) | 82.1 % | worse on all six (92–96 %) |
| Elevations rounded to the centimetre before the TIN (`QUANTIZE_Z=0.01`) | 98.04 % | no change: they already are |
| The TIN's positions as single-precision whole coordinates (`TIN_F32_ABS=1`) | 37.7 % | far worse |
| Another triangulation (SciPy's Qhull) on the same returns | | agrees with ours to 0.1 mm in all but 1–3 cells in 100,000, and is as far from FAIB (1.8–6.2 % of cells on another centimetre for both) |

What moves it is **where the returns are**: every return moved by the same small distance before it is
rounded to FAIB's centimetre (`ALBERS_SHIFT=dx,dy`, metres). North, east and west are all worse; south
is better on every tile, best at 0.2–0.25 mm:

| Tile | Today | 0.05 mm S | 0.1 mm S | 0.15 mm S | 0.2 mm S | 0.25 mm S | 0.3 mm S | 0.4 mm S |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 092L072444 | 98.04 | 98.41 | 98.79 | 99.17 | 99.54 | 99.16 | 98.79 | 98.02 |
| 092O073423 | 99.05 | 99.13 | 99.22 | 99.30 | 99.39 | 99.34 | 99.25 | 99.09 |
| 093N048312 | 98.65 | 98.78 | 98.91 | 99.05 | 99.19 | 99.28 | 99.14 | 98.87 |
| 094A072114 | 99.10 | 99.20 | 99.32 | 99.43 | 99.54 | 99.63 | 99.52 | 99.29 |
| 093B062211 | 98.81 | 98.95 | 99.10 | 99.25 | 99.39 | 99.36 | 99.21 | 98.93 |
| 092L074131 | 98.94 | 99.12 | 99.32 | 99.50 | 99.68 | 99.49 | 99.32 | 98.97 |

The bare earth follows (0.2 mm south: +0.1 to +0.45 points on each tile). A fifth
of a millimetre is what two ways of computing the inverse UTM differ by. Ours is Krüger's series, which
agrees with PROJ to 0.000015 mm; Snyder's older series (USGS Professional Paper 1395, eqs 8-17 to
8-25), which many tools still use, puts the same returns 0.12–0.14 mm south of it here, more the further
north. With Snyder's series (`TM=snyder`) and the rest of the shift:

| Tile | Today | Snyder | Snyder + 0.05 mm S | Snyder + 0.1 mm S | Snyder + 0.15 mm S | 0.2 mm S alone |
|---|---:|---:|---:|---:|---:|---:|
| 092L072444 | 98.04 | 98.99 | 99.37 | 99.40 | 99.02 | 99.54 |
| 092O073423 | 99.05 | 99.27 | 99.35 | 99.39 | 99.30 | 99.39 |
| 093N048312 | 98.65 | 99.01 | 99.15 | 99.29 | 99.19 | 99.19 |
| 094A072114 | 99.10 | 99.41 | 99.52 | 99.63 | 99.57 | 99.54 |
| 093B062211 | 98.81 | 99.19 | 99.34 | 99.45 | 99.30 | 99.39 |
| 092L074131 | 98.94 | 99.40 | 99.58 | 99.60 | 99.42 | 99.68 |

Median of the six: today 98.9 %, Snyder 99.2 %, Snyder + 0.1 mm 99.4 %, 0.2 mm alone 99.5 %. Snyder's
series explains about two thirds of the offset; the remaining 0.1 mm was not traced (a datum or ellipsoid
constant rounded differently would do it).

**Decision: keep the exact reprojection as the default.** The offset is FAIB's tool, not the ground:
0.2 mm is a thousandth of the returns' own accuracy, it moves 0.5 % of cells by 1 cm, and the shift was
fitted on the same six tiles it is measured on. To compare with FAIB cell for cell, run with
`ALBERS_SHIFT=0,-0.0002` (or `TM=snyder ALBERS_SHIFT=0,-0.0001`); neither changes the time.

### All 21 tiles with the new rules

`rs_tile` now makes its CHM this way by default: positions and heights rounded to the centimetre,
overlap returns dropped, a return on a row's edge in the row above, the neighbours for the ground only,
on the CPU and GPU paths alike (`QUANTIZE=0`, `DROP_OVERLAP=0`, `CELL_EDGE=down`, `NEIGHBOUR_CHM=1` set
each back). On the 21 tiles of test 1, each from its own returns:

| | Lowest tile | Median | Highest tile |
|---|---:|---:|---:|
| CHM the same to the centimetre, cells both fill: rules of test 1 | 74.0 % | 89.5 % | 95.3 % |
| The same, new rules | 98.0 % | 98.9 % | 99.5 % |
| CHM within 10 cm: rules of test 1 | 94.2 % | 97.1 % | 99.8 % |
| The same, new rules | 99.75 % | 99.91 % | 99.98 % |
| Bare earth the same to the centimetre: rules of test 1 | 85.2 % | 95.2 % | 97.9 % |
| The same, new rules | 91.6 % | 97.4 % | 98.6 % |
| CHM the same, of the cells either fills (water counted against): new rules | 58.7 % | 98.4 % | 99.3 % |

The cells our CHM fills and FAIB's does not are now 0–7,233 a tile on 13 tiles and 15,755–435,995 on
eight, three of them the water checked above; the other five were not checked. The time is the same
(7.8–44 s a tile on 8 vCPUs for both rules on 20 tiles; one tile took 92 s against 66 s).

## A second operating area: GPU against CPU, and storage (9 December 2026)

A second operating area of 61 tiles from a 2025 flight, made with `area_products_job.py` on cloud VMs.
Its first 20 tiles (1.1 billion returns with their neighbours' borders) were then made again three
ways to compare them, and `storage_formats.py` wrote those 20 tiles' products in every way below.

### Keeping a GPU VM

Three L4 VMs were started for this area and the test. Each was reclaimed by the provider within about
an hour; the two meant for the area had copied nothing to Drive, waiting for its sign-in. An A100 was
lost the same way on the first area. A share of an area on a GPU VM must copy each tile off the VM as it finishes, and
a CPU VM must stand by to take its last tiles (`--only`, `--label`).

### Time and cost on the same 20 tiles

| VM | Tiles made | Wall time | Products, seconds per 100 million returns | Decode, per 100 million | Cost per tile |
|---|---:|---:|---:|---:|---:|
| L4 GPU, 12 vCPUs, GPU heights | 20 | 9.5 min | 39.5 | 19.8 | $0.0079 |
| The same VM, CPUs only | 9 (VM reclaimed) | | 61.1 | 21.0 | |
| 8 vCPUs, no GPU | 20 | 16.9 min | 70.4 | 42.9 | $0.0067 |

Cost per tile is wall time at the prices in test 8 ($1.000 and $0.473 an hour), downloads included.
On the nine tiles both paths made on the L4, the GPU path took 18–28 s a tile against 30–42 s on its
CPUs (the first tile, 44 s, also ran `--gpu-check`). The GPU VM made the 20 tiles 1.8 times as fast
and cost 18 % more a tile; the 8-vCPU VM stays the cheaper way. The check that the GPU and CPU paths
write the same file to the centimetre (`compare_tile_dirs.py`) did not run: the VM was reclaimed
first.

### Storage

Each band of the 20 tiles written again as a tiled GeoTIFF with 512 px blocks and five average
overviews (GDAL 3.12.2). Size against today's mosaics' way (float32, DEFLATE, floating-point
predictor), the seconds to write all 20 (overviews included) and to read them, and the largest change
to any value. Empty cells stayed empty in every way.

| Way | Bare earth | Canopy height | Write (bare earth) | Read | Largest change |
|---|---:|---:|---:|---:|---:|
| Float32, no compression | 3.31 | 2.36 | 1.3 s | 0.2 s | 0 |
| Float32, PackBits | 2.11 | 1.50 | 2.4 s | 0.2 s | 0 |
| Float32, LZW, predictor 3 | 1.28 | 1.26 | 7.8 s | 1.4 s | 0 |
| Float32, DEFLATE, no predictor | 1.46 | 0.79 | 8.9 s | 1.2 s | 0 |
| **Float32, DEFLATE, predictor 3 (today)** | **1.00 (127 MB)** | **1.00 (178 MB)** | 8.0 s | 1.1 s | 0 |
| Float32, DEFLATE level 9, predictor 3 | 0.99 | 0.99 | 41.1 s | 1.2 s | 0 |
| Float32, ZSTD level 1 / 9 / 19, predictor 3 | 0.99 / 0.98 / 0.97 | 0.99 / 0.98 / 0.97 | 3.5 / 8.6 / 94.8 s | 0.8 s | 0 |
| Float32, LZMA, predictor 3 | 1.54 | 0.74 | 106.1 s | 7.9 s | 0 |
| Float32, LERC lossless | 2.04 | 1.34 | 3.6 s | 0.7 s | 0 |
| Float32, LERC within 5 mm | 0.54 | 0.49 | 3.5 s | 0.6 s | 5 mm (bare earth), 0 (CHM) |
| Float32, LERC + DEFLATE within 5 mm | 0.52 | 0.47 | 5.1 s | 0.7 s | 5 mm, 0 |
| Float32, LERC + ZSTD within 5 mm | 0.52 | 0.47 | 5.0 s | 0.6 s | 5 mm, 0 |
| Whole centimetres, DEFLATE, predictor 2 | 0.57 | 0.51 | 19.0 s | 1.0 s | 5 mm, 0 |
| Whole centimetres, ZSTD level 9, predictor 2 | 0.55 | 0.49 | 10.7 s | 0.9 s | 5 mm, 0 |
| Whole centimetres, LERC + ZSTD lossless | 0.52 | 0.47 | 4.7 s | 0.7 s | 5 mm, 0 |
| JPEG-XL lossless | not built into this GDAL | | | | |

- The CHM is stored to the centimetre, so LERC with a 5 mm bound keeps every CHM value exactly and
  halves the file. The bare earth keeps the TIN's full float, and the same bound rounds it to the
  centimetre: at most 5 mm, well under the survey's vertical accuracy.
- Float32 LERC + DEFLATE within 5 mm is about half today's size, writes faster and reads faster,
  stays in metres (whole centimetres need a reader that applies the file's 0.01 scale), and LERC is
  Esri's own codec. LERC + ZSTD is the same size; whether a given ArcGIS release reads ZSTD inside
  LERC is not yet checked, so LERC + DEFLATE is the safer default.
- The floating-point predictor helps the bare earth and hurts the CHM, whose many equal values and
  empty cells DEFLATE takes better without it. Higher DEFLATE and ZSTD levels and LZMA cost far more
  time for 1–3 %, or come out larger.

## Files

`scripts/lidar/speed/`: `speed_job.py` (downloads, decode, where), `reproject.py` (closed-form UTM to
BC Albers, with its check against PROJ), `onepass_gpu.py` and `onepass_job.py` (one read, every product,
against today's two programs and FAIB), `rs_tile/` and `rs_job.sh` (the Rust engine and its timings,
`rs_to_tif.py` for its rasters), `gpu_job.sh` (its GPU path against the CPU path and FAIB),
`chart_job.sh` (both paths on the proposal's chart tile), `edge_job.py` (buffers and the index).
