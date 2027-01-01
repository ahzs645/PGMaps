# How fast an area run can go: the measuring scripts

The [PAVICS canopy queue](pavics/README.md) uses the Rust processor here for the provincial BCTS run.
Its guide covers the source mirror, the dense tile comparisons and the restart checks.

For [PGMaps Import & data](../../../docs/research/lidar-storage.md#rust-processing-already-in-pgmaps),
run `python rs_to_tif.py OUT EPSG:3157 --split OUT/viewer` on a zone 10N NAD83(CSRS)
grid. Substitute the actual EPSG code of the computed grid, including EPSG:3153 for
`--albers`. Import `bare-earth.tif` and `canopy-height.tif` separately. The existing
`python rs_to_tif.py OUT reference.tif bem_chm.tif` still writes both bands for FAIB.

The earlier tests below support `docs/research/lidar-pipeline-speed-2026-12-06.md`. They ran on
Google Colab with the point clouds and results on the VM, separately from `../area-run/`.

| File                                                                 | What it measures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `speed_job.py downloads URLS OUT --streams 1,3,6,12,24,48 --secs 45` | MB/s from LidarBC's object store with N downloads at once, each stream reading its own tile to nowhere. Start it on several VMs at the same second to see whether the store or the VM sets the limit.                                                                                                                                                                                                                                                                                                                                                        |
| `speed_job.py decode LAZ OUT --threads 2,4,8 --repeat 2`             | laspy/lazrs decompression, one thread or several, every field or only the used ones (LAS 1.4's layered compression), each run its own process                                                                                                                                                                                                                                                                                                                                                                                                                |
| `speed_job.py where OUT`                                             | The store's address and the time to connect to it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `reproject.py`                                                       | NAD83(CSRS) UTM to BC Albers (EPSG:3153) in closed form, on NumPy or CuPy; `python reproject.py` checks it against PROJ across the four UTM zones                                                                                                                                                                                                                                                                                                                                                                                                            |
| `onepass_gpu.py LAZ OUT --grid bem_chm.tif --cells csm.tif`          | One read of a tile for every product (bare earth, CHM, slope classes, FAIB's metric readings, treetops, treetop bands), reprojected on the GPU. Needs `../basics/` beside it.                                                                                                                                                                                                                                                                                                                                                                                |
| `onepass_job.py [--runs 2] [--extra ID URL]`                         | Times today's two programs (`../basics/basics_gpu.py`, `metrics_gpu.py`) against the one-pass program on FAIB's two finished tiles, and compares its products with FAIB's. All files flat in `/content/pipe`.                                                                                                                                                                                                                                                                                                                                                |
| `rs_tile/`                                                           | The Rust tile engine: bare earth and CHM by FAIB's method on CPUs alone (`cargo build --release`; `rs_tile LAZ OUT --albers [--albers-lattice 25] [--grid x0,y1,w,h] [--neighbours a.laz,b.laz] [--buffer 20] [--threads N] [--fields used\|all]`). Builds for `wasm32-wasip1` and `wasm32-wasip1-threads` as it is. Follows FAIB's rules by default (centimetre lattice, overlap left out, edge returns in the row above, the tile's own returns in the CHM); `QUANTIZE=0 DROP_OVERLAP=0 CELL_EDGE=down NEIGHBOUR_CHM=1` gives the rules before 9 December. |
| `rs_tile` with `--features gpu`                                      | `--gpu` moves every return's height and the highest return per cell to the GPU through wgpu (Vulkan, Metal, DX12, or OpenGL ES with `WGPU_BACKEND=gl`; the same WGSL runs on WebGPU), from the same chunk TINs (`src/gpu.rs`, `src/heights.wgsl`). `--gpu-check` also runs the CPU path, reports how many cells agree and traces the CHM cells more than 1 cm apart; `--synthetic WxH[xD]` makes a test tile in scan-line order instead of reading a LAZ. Checked on FAIB's two tiles on a T4 and an L4 (below).                                             |
| `rs_job.sh "2 4 8 12"`                                               | Builds `rs_tile`, times it by thread count on FAIB's tiles (and `EXTRA_ID`/`EXTRA_URL`), and on a GPU VM compares its rasters with FAIB's (`rs_to_tif.py`, `../basics/compare_basics.py`)                                                                                                                                                                                                                                                                                                                                                                    |
| `gpu_job.sh "2 12"`                                                  | Builds `rs_tile --features gpu` and runs a CPU run and `--gpu-check` on FAIB's two tiles, then compares both with FAIB's rasters and traces any CHM cell the two paths make more than 1 cm apart (the GPU trial, below)                                                                                                                                                                                                                                                                                                                                      |
| `chart_job.sh [RUNS]`                                                | After `gpu_job.sh`: `rs_tile`'s CPU and GPU paths, RUNS runs each, on LidarBC 083D047 2.3.4, the tile of the proposal's speed chart                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `edge_job.py URLS CENTRE NEIGHBOURS OUT`                             | A tile and the tiles round it, each alone, with a 20 m border from its neighbours, and against a 200 m reference; the step at each seam; the tiles as COGs joined by a VRT                                                                                                                                                                                                                                                                                                                                                                                   |

`fieldwork/` holds the ten field tests of the Rust engine against FAIB (21 finished tiles, the
largest tiles, metric bands, file format, VRI heights, cost per tile, border hand-over and a 120-tile
area run); its README lists them and the research note's **Field tests** has the results.

An area's products from a polygon layer to Google Drive, with one launcher, are
`fieldwork/run_area_products.py`; its guide is `docs/lidar-area-products.md`.

An area's own tiles (a licensee's or BCTS's block list) are passed in as arguments or a URL file,
never written into these scripts.

## Running them

With the Colab CLI (`colab new`, `colab upload`, `colab exec`): copy the files to the VM, start each
job under `nohup` from a short `colab exec`, and read its log back. A long `colab exec` in the
foreground stops answering while the VM is busy; `colab restart-kernel` brings the kernel back
without stopping a `nohup` job.

## The GPU trial: where it stands and what is left

`--gpu` was built and checked on an Apple M4 Pro (Metal) only, on a synthetic tile of 1,000 by
800 m with 97.6 million returns (`--synthetic 1000x800x120`):

- Against the CPU path, the CHM agreed within 0.5 mm and the bare earth within 0.06 mm on every
  cell. The differences are f32 against f64.
- With 2 threads, ground and heights took 5.18 s on the CPU and 1.84 s with `--gpu`; with 14
  threads, 0.94 s and 1.18 s.
- Of the GPU path's time, the kernels took 0.19 s. The rest is CPU work round them: preparing and
  uploading each batch (about 0.75 s), reading the counts back for the prefix sum (0.5 s) and the
  triangulation (0.37 s).
- Synthetic returns come in tidier scan order than a flight's, which flatters the CPU path. On FAIB's
  tiles the CPU heights took 71 s of CPU time against 17 s for triangulation (8 vCPUs, `093b097`).

### On FAIB's two tiles, on Colab (6 December 2026)

`gpu_job.sh` ran `--gpu-check` beside a CPU-only run on `092k004_2_1_1` and `093b097_4_3_3`, with
`--albers --albers-lattice 25` and FAIB's `--grid`, on a T4 VM (2 vCPUs) and an L4 VM (12 vCPUs),
NVIDIA driver 580.82.07. Colab's Vulkan does not work (below), so the GPU path ran on wgpu's GL
backend through OpenGL ES 3.2 (`WGPU_BACKEND=gl`); the same `heights.wgsl` ran as GLSL.

- Against the CPU path, on every cell of both tiles: the bare earth within 1.4 mm (`092k004`) and
  2.1 mm (`093b097`); the CHM within 4 mm on `092k004`. On `093b097` all but a handful of CHM cells
  agree within 1 mm (the figure rounds to 100.00 %), and the worst differs by 0.15 m. That cell is
  not yet traced; find it in the two `chm.f32` files before moving more work onto the GPU.
- Against FAIB's rasters (`compare_basics.py`, interior), the GPU and CPU outputs score the same to
  the figure: bare earth mean error 2.6 mm on both tiles; CHM within 10 cm on 97.7 % (`092k004`) and
  97.3 % (`093b097`) of cells; 1 m slope class the same on 99.8 % and 99.5 %.
- Ground and heights, wall seconds (CPU path / GPU path):

  | VM  | Threads | `092k004` (26.1 M triangles) | `093b097` (30.7 M triangles) |
  | --- | ------- | ---------------------------- | ---------------------------- |
  | T4  | 2       | 37.7 / 18.8                  | 56.9 / 25.6                  |
  | L4  | 2       | 22.7 / 12.0                  | 34.9 / 15.9                  |
  | L4  | 12      | 6.2 / 6.1                    | 9.2 / 8.3                    |

- On the T4, the GPU path's 25.6 s on `093b097` is triangulation 14.5 s, preparing batches 6.3 s,
  upload 2.3 s, counts read back 1.2 s, the heights kernel 0.6 s and start-up 0.4 s. The kernels are
  under 2 s; the rest is CPU work round them, as on the Mac.
- A whole tile on the T4 with the CPU path took 73 s (`092k004`) and 110 s (`093b097`), of which
  LAZ decompression is 27 s and 41 s. The GPU path saves 19 s and 31 s of that, about a quarter of a
  tile. (`total_s` of a `--gpu-check` run also holds the CPU check, so it is not the GPU path's.)

So on the 2-vCPU VMs the area figures were measured on, the GPU halves ground and heights; with 12
vCPUs the CPU keeps up and the GPU gains nothing.

### Step 2: the CPU work round the kernels (7 December 2026)

What changed in `gpu.rs` and `heights.wgsl`, run again with `gpu_job.sh` on a T4 (2 vCPUs) and an L4
(12 vCPUs), same driver, same flags:

- **The 0.15 m cell, traced** (`--gpu-check` now traces every CHM cell more than 1 cm apart, return
  by return, and redoes the shader's test in f32 on the CPU). On `093b097` the cell's highest return
  (21.25 m) lay in a ground triangle 0.003 m² in area whose corners were 8.3 m apart in height: a
  sliver on a near-vertical step. The shader held positions as f32 metres from the chunk's corner,
  good to about 1.5e-5 m at 250 m; across a sliver a few millimetres wide that moved the ground under
  the return by 0.15–0.18 m. Positions now go to the GPU as whole metres and an f32 fraction (a vertex
  its whole metres packed in its fourth word, a return its place within its cell), and each triangle
  is tested relative to one of its corners, where whole metres subtract exactly.
- **Batches planned before triangulating** (a TIN of n points has at most 2n − 5 triangles), and each
  chunk's TIN and returns made in one rayon task, the chunks of a batch in parallel, on a thread of
  their own: batch n + 1 is triangulated while the main thread uploads, runs and reads back batch n.
  The arrays go into mapped buffers chunk by chunk, with no concatenated copy; a vertex's chunk offset
  is added on the GPU.
- **The prefix sum on the GPU** (`scan_local`, `scan_sums`, `scan_add`), so the counts are never read
  back: one submission and one read-back a batch.

Against the CPU path, on every cell: the bare earth within 0.07 mm (`092k004`) and 0.3 mm (`093b097`),
was 1.4 and 2.1 mm; the CHM within 5.0 mm and 7.0 mm, with no cell more than 1 cm apart (was 0.15 m).
Against FAIB, GPU and CPU still score the same to the figure: bare earth mean error 2.6 mm; CHM
identical on 91.3 % and 89.6 % of interior cells, within 10 cm on 97.7 % and 97.3 %; 1 m slope class
the same on 99.8 % and 99.5 %.

Ground and heights, wall seconds (CPU path / GPU path), step 1's GPU figure in brackets:

| VM  | Threads | `092k004`          | `093b097`          |
| --- | ------- | ------------------ | ------------------ |
| T4  | 2       | 37.1 / 15.1 (18.8) | 54.8 / 19.3 (25.6) |
| L4  | 2       | 23.2 / 8.9 (12.0)  | 36.4 / 11.6 (15.9) |
| L4  | 12      | 6.3 / 4.0 (6.1)    | 9.2 / 5.3 (8.3)    |

- On the T4, `093b097`'s 19.3 s is 14.3 s of waiting for the CPU to triangulate and prepare the first
  batch (28.2 and 5.5 CPU-seconds on 2 vCPUs), then 2.8 s of upload, 1.8 s of kernels and the read-back,
  and 0.2 s of start-up. A tile is two batches, so only the second batch's CPU work overlaps the
  GPU's. What is left is spade's triangulation on the CPU.
- With 12 vCPUs the GPU path now gains too (4.0 s against 6.3 s, 5.3 s against 9.2 s), where step 1's
  did not.
- Whole tiles on the T4: the CPU path 71 s and 107 s, the GPU path about 49 s and 71 s (`total_s` of a
  `--gpu-check` run less the CPU check). Decompression is 26 s and 39 s of each, and the GPU does not
  touch it.

**The proposal's tile.** `chart_job.sh` times `rs_tile` on LidarBC 083D047 2.3.4 (28.06 million
returns), raw LAZ to bare earth and CHM on its own UTM grid, three runs of each path, each its own
process, as every tool in the proposal's speed chart was timed
(`../area-estimate/charts/chm-speed-by-library.widget.tsx`):

| VM, threads | CPU path, runs (median)       | GPU path, runs (median)       |
| ----------- | ----------------------------- | ----------------------------- |
| T4, 2       | 24.5 / 23.7 / 23.2 s (23.7 s) | 18.6 / 16.7 / 16.9 s (16.9 s) |
| L4, 12      | 5.6 / 5.2 / 5.5 s (5.5 s)     | 5.0 / 4.9 / 4.8 s (4.9 s)     |

On the T4 that is 6.3 times as fast as lidR's 105.7 s and 1.7 times as fast as the CuPy GPU code's
28.4 s on the same VM type. Times are `rs_tile`'s own clock (`total_s`), from the start of the
process to the rasters written as raw f32; the chart's tools were timed from outside the process.

Still to do:

1. ~~Run `--gpu-check` on FAIB's two tiles on a T4 and an L4~~ (done).
2. ~~Trace the 0.15 m cell, move the prefix sum to the GPU, overlap triangulation with the kernels~~
   (done, above).
3. ~~Write the figures into the research note and the proposal's speed chart~~ (done:
   `docs/research/lidar-pipeline-speed-2026-12-06.md`, **The GPU path**, and the chart's rows).
4. Next, if wanted: the triangulation itself is now the GPU path's cost on a small VM. A GPU Delaunay
   (as the CuPy code uses) would take it off the CPU; reading the next tile while this one
   triangulates would hide decompression on a VM with spare cores.

## Traps

- A LAZ with fixed-size chunks lists every chunk at the full size, the last one too, and laz-rs passes
  that on: take the last chunk's point count from the header. Writers also differ on whether the
  first chunk's byte count includes the 8-byte offset before it; fit the counts to where the chunk
  table starts. `rs_tile` does both and checks the totals.
- A whole tile does not fit in WebAssembly's 4 GB: `rs_tile` holds the decompressed tile beside its
  parsed returns. The WASM timings were made on a 10-million-return piece.
- wasmtime 48 refuses `-S threads`; wasmtime 29 runs the threaded build with `-W threads=y -S threads=y`.
- Starting a command through `colab exec` inside single quotes breaks on any single quote in it.
- Colab's NVIDIA VMs have no working Vulkan: with an ICD manifest written, `vkCreateInstance` still
  finds no driver, with Colab's libraries and with NVIDIA's own for the same version. EGL with no
  display works (OpenGL ES 3.2, GL 4.6) once glvnd has an EGL vendor file, which `gpu_job.sh` writes.
  wgpu's own GL path then asks for desktop GL 3.3, which has no compute shaders (the device is
  "lost"), so with `WGPU_BACKEND=gl` `gpu.rs` makes the ES 3.2 context itself. Its EGL config must
  ask for `SURFACE_TYPE 0`: the default asks for a window surface, and there is none.
- A long `colab exec` can lose its connection while the VM carries on: start jobs with `nohup` and
  read their log.
