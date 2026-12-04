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
| `faib_treetops.py` | FAIB's treetops made again from FAIB's own CHM and matched cell for cell with its shapefile, for each candidate smoothing (no point cloud needed) |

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

## Results, 4 December 2026 (T4: 2 vCPUs, 12.7 GB RAM)

Interior cells (the outer 50 m left out), our run against FAIB's file:

| Tile | Returns | Bare earth within 5 cm (MAE) | CHM within 5 cm (MAE) | Same slope class, 1 m / 11 m |
| --- | --- | --- | --- | --- |
| 092K004 2.1.1 | 86.0 M | 99.95 % (2.6 mm) | 97.1 % (2.8 cm) | 99.81 % / 99.99 % |
| 093B097 4.3.3 | 126.5 M | 99.98 % (2.6 mm) | 96.7 % (3.6 cm) | 99.47 % / 99.97 % |

Every slope class that differs is one class off. CHM cells identical to the millimetre: 75 % and 76 %;
99th percentile difference 0.54 m and 0.64 m, cause not traced. Median wall time 108.6 s and 138.3 s,
of which 34–48 s is moving returns to BC Albers on the CPU (only for FAIB's grid); Albreda 083D047
2.3.4 (28.1 M returns, own UTM grid) 34.0 s, bare earth and slope about 1 s of it.

**FAIB's treetop smoothing**, which the specification does not name (`faib_treetops.py`, 092K004 2.1.1,
33,031 treetops):

| Smoothing before the 3 × 3 maximum | FAIB's treetops found | Extra |
| --- | --- | --- |
| 3 × 3 mean, empty cells skipped | 99.3 % | 45 |
| Gaussian, σ = 1 cell | 62.9 % | 8,032 |
| None | 40.6 % | 59,499 |
| 3 × 3 median (the lidR tutorial's, which the specification cites) | 20.7 % | 3,772 |

All four rows also apply the 70° slope rule. No transmission line comes within 1 km of this sheet,
so the 20 m line rule is untested here.
