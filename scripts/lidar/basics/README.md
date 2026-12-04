# The basics: bare earth, CHM and slope class

The figures in _LiDAR basics for BC: canopy height, bare earth and slope class_ (December 2026), made
so they can be run again. Everything here runs on a GPU machine; point clouds and FAIB's files are
downloaded there, never to the computer running the script.

```bash
RESULTS=/somewhere/outside/the/repo scripts/lidar/basics/run_basics.sh [session name]
```

`run_basics.sh` starts a T4 GPU machine through the Colab CLI, uploads the scripts below (with
`../chm-compare/engine_gpu.py` and `engine_common.py`, whose GPU kernels they reuse), runs
`basics_job.py` there and brings back `results.tar.gz`: timings, the comparison with FAIB and one
figure. Set `KEEP_SESSION=1` to keep the machine for another run, and `JOB=metrics_job.py` to run
the canopy metrics check instead of the basics.

| Script                  | What it does                                                                                                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `basics_gpu.py`         | One tile, one pass: ground TIN on the GPU, read at 1 m cell centres (bare earth) and under every return (CHM); Horn slope in percent, raw and on the ground averaged over 11 × 11 m, in PGMaps' block-sheet classes. With `--grid FAIB.tif` the returns are moved to FAIB's BC Albers grid before gridding |
| `compare_basics.py`     | Our bare earth and CHM against FAIB's `bem_chm` band for band; slope classes from both bare earths by the same code; `--figure` draws CHM, shaded bare earth and slope classes                                                                                                                             |
| `basics_job.py`         | The tiles (`TILES`), runs each `runs` times as its own process (wall time and peak memory), compares the last run with FAIB's file                                                                                                                                                                         |
| `run_basics.sh`         | Starts the machine, runs the job, polls its log, brings the results back                                                                                                                                                                                                                                   |
| `faib_treetops.py`      | FAIB's treetops made again from FAIB's own CHM and matched cell for cell with its shapefile, for each candidate smoothing (no point cloud needed)                                                                                                                                                          |
| `metrics_gpu.py`        | FAIB's 48 point-cloud canopy metrics (20 m) from one tile, in every reading the specification leaves open (1,279 readings), on FAIB's grid                                                                                                                                                                 |
| `compare_metrics.py`    | Those readings against FAIB's `csm` file band by band, as FAIB rounds them; names the reading that agrees best                                                                                                                                                                                             |
| `metrics_job.py`        | The two FAIB tiles through `metrics_gpu.py` and `compare_metrics.py` (`JOB=metrics_job.py run_basics.sh`)                                                                                                                                                                                                  |
| `faib_treetop_bands.py` | FAIB's 12 treetop bands made again from its treetops shapefile and compared with its `csm` file (no point cloud needed)                                                                                                                                                                                    |

The tiles: LidarBC 083D047 2.3.4 (2020, no FAIB product; timing only, on its own UTM grid, the tile
every earlier timing used), 092K004 2.1.1 (2024) and 093B097 4.3.3 (2023), both finished by FAIB,
made on FAIB's own grid and compared with its file.

FAIB's method is its _Provincial Lidar Forest Information Product Specifications_ v4.0 (§3.1, §3.2,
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

| Tile          | Returns | Bare earth within 5 cm (MAE) | CHM within 5 cm (MAE) | Same slope class, 1 m / 11 m |
| ------------- | ------- | ---------------------------- | --------------------- | ---------------------------- |
| 092K004 2.1.1 | 86.0 M  | 99.95 % (2.6 mm)             | 97.1 % (2.8 cm)       | 99.81 % / 99.99 %            |
| 093B097 4.3.3 | 126.5 M | 99.98 % (2.6 mm)             | 96.7 % (3.6 cm)       | 99.47 % / 99.97 %            |

Every slope class that differs is one class off. CHM cells identical to the millimetre: 75 % and 76 %;
99th percentile difference 0.54 m and 0.64 m, cause not traced. Median wall time 108.6 s and 138.3 s,
of which 34–48 s is moving returns to BC Albers on the CPU (only for FAIB's grid); Albreda 083D047
2.3.4 (28.1 M returns, own UTM grid) 34.0 s, bare earth and slope about 1 s of it.

**FAIB's treetop smoothing**, which the specification does not name (`faib_treetops.py`, 092K004 2.1.1,
33,031 treetops):

| Smoothing before the 3 × 3 maximum                                | FAIB's treetops found | Extra  |
| ----------------------------------------------------------------- | --------------------- | ------ |
| 3 × 3 mean, empty cells skipped                                   | 99.3 %                | 45     |
| Gaussian, σ = 1 cell                                              | 62.9 %                | 8,032  |
| None                                                              | 40.6 %                | 59,499 |
| 3 × 3 median (the lidR tutorial's, which the specification cites) | 20.7 %                | 3,772  |

All four rows also apply the 70° slope rule. No transmission line comes within 1 km of this sheet,
so the 20 m line rule is untested here.

**FAIB's 20 m canopy metrics** (`metrics_job.py`, `faib_treetop_bands.py`): the readings FAIB's file
holds, and the share of cells (one in from the edge) within FAIB's rounding step, 092K004 2.1.1 /
093B097 4.3.3. Ground left out throughout (FAIB's classes 1, 3, 4 and 5).

| Bands                        | Reading                                                                              | Within one step                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `chm_b02`…`b98`              | From 0 m: share below each percentage of the cell's maximum                          | mean 94.7 % / 97.5 % (b02 lowest, 74 % / 94 %)                                |
| `chm_all`                    | Every return, those under the cutoff too                                             | 98.6 % / 97.0 % within 0.1 %                                                  |
| avg, min, max, std, ske, kur | Above 1.37 m; sample SD; ske = m3 / (var × SD sample), kur = m4 / (var × var sample) | 93.5–99.3 % / 95.1–99.2 %                                                     |
| `chm_qav`                    | Above 1.37 m, mean of squares                                                        | 78.5 % / 82.1 % within 0.1 %                                                  |
| `cov_gap`, `dns_gap`         | Below 1.37 m (the CSV says 1.3 m)                                                    | 98.5, 99.0 % / 97.8, 97.9 %                                                   |
| `chm_p02`…`p98`              | Above 1.37 m (percentile rule cannot be told apart)                                  | 92–96 % / 91–96 %                                                             |
| `chm_vc0`…`vc3`              | Entropy above 1.37 m, bins from 1.37 m, over ln of the bins holding returns          | 92.6–96.5 % / 94.1–95.5 %                                                     |
| `TTall`…`TTstd`              | FAIB's treetops: linear percentiles, the same moment forms                           | exact on the 98 % of cells whose treetops are the shapefile's (092K004 2.1.1) |

Each tile took 2.7 and 3.9 minutes for all 1,279 readings (61 s and 89 s on the GPU).
