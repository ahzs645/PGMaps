# How fast an area run can go: the measuring scripts

The tests behind `docs/research/lidar-pipeline-speed-2026-12-06.md`. Every one runs on a Google
Colab VM; point clouds and results stay on the VM. Nothing here is part of the area run itself
(`../area-run/`); it measures what changing it would do.

| File | What it measures |
|---|---|
| `speed_job.py downloads URLS OUT --streams 1,3,6,12,24,48 --secs 45` | MB/s from LidarBC's object store with N downloads at once, each stream reading its own tile to nowhere. Start it on several VMs at the same second to see whether the store or the VM sets the limit. |
| `speed_job.py decode LAZ OUT --threads 2,4,8 --repeat 2` | laspy/lazrs decompression, one thread or several, every field or only the used ones (LAS 1.4's layered compression), each run its own process |
| `speed_job.py where OUT` | The store's address and the time to connect to it |
| `reproject.py` | NAD83(CSRS) UTM to BC Albers (EPSG:3153) in closed form, on NumPy or CuPy; `python reproject.py` checks it against PROJ across the four UTM zones |
| `onepass_gpu.py LAZ OUT --grid bem_chm.tif --cells csm.tif` | One read of a tile for every product (bare earth, CHM, slope classes, FAIB's metric readings, treetops, treetop bands), reprojected on the GPU. Needs `../basics/` beside it. |
| `onepass_job.py [--runs 2] [--extra ID URL]` | Times today's two programs (`../basics/basics_gpu.py`, `metrics_gpu.py`) against the one-pass program on FAIB's two finished tiles, and compares its products with FAIB's. All files flat in `/content/pipe`. |
| `rs_tile/` | The Rust tile engine: bare earth and CHM by FAIB's method on CPUs alone (`cargo build --release`; `rs_tile LAZ OUT --albers [--albers-lattice 25] [--grid x0,y1,w,h] [--neighbours a.laz,b.laz] [--buffer 20] [--threads N] [--fields used\|all]`). Builds for `wasm32-wasip1` and `wasm32-wasip1-threads` as it is. |
| `rs_tile` with `--features gpu` | `--gpu` moves every return's height and the highest return per cell to the GPU through wgpu (Vulkan, Metal or DX12; the same WGSL runs on WebGPU), from the same chunk TINs (`src/gpu.rs`, `src/heights.wgsl`). `--gpu-check` also runs the CPU path and reports how many cells agree; `--synthetic WxH[xD]` makes a test tile in scan-line order instead of reading a LAZ. A trial, not yet run on a LidarBC tile. |
| `rs_job.sh "2 4 8 12"` | Builds `rs_tile`, times it by thread count on FAIB's tiles (and `EXTRA_ID`/`EXTRA_URL`), and on a GPU VM compares its rasters with FAIB's (`rs_to_tif.py`, `../basics/compare_basics.py`) |
| `edge_job.py URLS CENTRE NEIGHBOURS OUT` | A tile and the tiles round it, each alone, with a 20 m border from its neighbours, and against a 200 m reference; the step at each seam; the tiles as COGs joined by a VRT |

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

Still to do, in order:

1. On a Colab GPU VM (T4 with 2 vCPUs, and L4 with 12), build with `cargo build --release --features
   gpu` and run `--gpu-check` on FAIB's two finished tiles, with `--albers --albers-lattice 25` and
   FAIB's `--grid`, as `rs_job.sh` does. Record agreement with the CPU path and with FAIB's rasters
   (`rs_to_tif.py`, `../basics/compare_basics.py`), and every `gpu_*` timing beside the CPU path's.
   wgpu needs a Vulkan driver there; if no adapter is found, install the NVIDIA Vulkan driver for the
   VM's driver version and say so here.
2. If the GPU path wins, move the CPU work round the kernels onto the GPU: compute the cells there,
   do the prefix sum there instead of reading the counts back, and overlap one batch's triangulation
   with the previous batch's kernels.
3. Write the figures into `docs/research/lidar-pipeline-speed-2026-12-06.md` (or a dated successor)
   and the proposal's speed chart only once they are measured on LidarBC tiles.

## Traps

- A LAZ with fixed-size chunks lists every chunk at the full size, the last one too, and laz-rs passes
  that on: take the last chunk's point count from the header. Writers also differ on whether the
  first chunk's byte count includes the 8-byte offset before it; fit the counts to where the chunk
  table starts. `rs_tile` does both and checks the totals.
- A whole tile does not fit in WebAssembly's 4 GB: `rs_tile` holds the decompressed tile beside its
  parsed returns. The WASM timings were made on a 10-million-return piece.
- wasmtime 48 refuses `-S threads`; wasmtime 29 runs the threaded build with `-W threads=y -S threads=y`.
- Starting a command through `colab exec` inside single quotes breaks on any single quote in it.
