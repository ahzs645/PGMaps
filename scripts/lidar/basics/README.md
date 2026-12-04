# The basics: bare earth, CHM and slope class

The figures in *LiDAR basics for BC: canopy height, bare earth and slope class* (December 2026), made
so they can be run again. Everything here runs on a GPU machine; point clouds and FAIB's files are
downloaded there, never to the computer running the script.

```bash
RESULTS=/somewhere/outside/the/repo scripts/lidar/basics/run_basics.sh [session name]
```

`run_basics.sh` starts a T4 GPU machine through the Colab CLI, uploads the scripts below (with
`../chm-compare/engine_gpu.py` and `engine_common.py`, whose GPU kernels they reuse), runs
`basics_job.py` there and brings back `results.tar.gz`: timings, the comparison with FAIB and one
figure. Set `KEEP_SESSION=1` to keep the machine for another run.

| Script | What it does |
| --- | --- |
| `basics_gpu.py` | One tile, one pass: ground TIN on the GPU, read at 1 m cell centres (bare earth) and under every return (CHM); Horn slope in percent, raw and on the ground averaged over 11 × 11 m, in PGMaps' block-sheet classes. With `--grid FAIB.tif` the returns are moved to FAIB's BC Albers grid before gridding |
| `compare_basics.py` | Our bare earth and CHM against FAIB's `bem_chm` band for band; slope classes from both bare earths by the same code; `--figure` draws CHM, shaded bare earth and slope classes |
| `basics_job.py` | The tiles (`TILES`), runs each `runs` times as its own process (wall time and peak memory), compares the last run with FAIB's file |
| `run_basics.sh` | Starts the machine, runs the job, polls its log, brings the results back |

The tiles: LidarBC 083D047 2.3.4 (2020, no FAIB product; timing only, on its own UTM grid, the tile
every earlier timing used), 092K004 2.1.1 (2024) and 093B097 4.3.3 (2023), both finished by FAIB,
made on FAIB's own grid and compared with its file.

FAIB's method is its *Provincial Lidar Forest Information Product Specifications* v4.0 (§3.1, §3.2,
§5.1). Slope is not a FAIB delivery, so the slope classes are compared on the same code run on the two
bare earths. "Interior" in `compare.json` leaves out the 50 m round each tile: FAIB read its
neighbours' returns 20 m past the edge, and these runs read one tile.

`basics_gpu.py` is the same method as `../area-run/tile_products.py`, which made Eaglet's
rasters (`docs/lidar-area-run.md`): the same ground triangulation read at 0.25 m and at 1 m, the
same CHM, Horn's slope. This folder is the check of that method against FAIB's own files, and the
area run is how an area is made; quote the area run's rates for time, since it decompresses LAZ on
every CPU (`LazrsParallel`) and this check does not.

The time for a whole area comes from `../area-estimate/area_estimate.py` (an area file, or
`province` for every LidarBC tile) times the rates measured here.
