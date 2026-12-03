# Canopy height models: LidarBC algorithms against Meta, ETH, SCANFI and FAIB

Runs on a Google Colab VM through the [Colab CLI](https://github.com/googlecolab/google-colab-cli).
The LidarBC point clouds are downloaded to the VM only; the machine that starts the run receives
only the results (`summary.json`, `quicklook.png`, the LiDAR CHMs as COGs).

```bash
pip install google-colab-cli
colab sessions            # first time: prints a Google sign-in link, paste back the code
scripts/lidar/chm-compare/run_on_colab.sh
```

| File              | Runs on              | Does                                                                                                                         |
| ----------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `run_on_colab.sh` | the starting machine | starts a VM, uploads the scripts and `sites.json`, runs the job, downloads results, stops the VM (`KEEP_SESSION=1` keeps it) |
| `remote_job.py`   | the VM               | installs lidR (r2u binaries) and rasterio once; per site downloads the LAZ, runs the two steps, times each stage             |
| `chm_lidr.R`      | the VM               | the lidR CHMs listed below, in the tile's own CRS                                                                            |
| `compare_chm.py`  | the VM               | puts every other source on the LiDAR's 1 m grid (nearest) and measures it                                                    |
| `sites.json`      |                      | the tiles: id, LAZ link, flight year, the FAIB product ZIP when the tile has one                                             |

## The CHMs

| Name              | Method                                                                                                                                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `p2r_1m`          | Highest return per 1 m cell, class 7 dropped, clamped below 0, above 80 m dropped. This is FAIB's provincial CHM (Provincial Lidar Forest Information Product Specifications v4.0 §3.2: `lasheight -replace_z`, `lasgrid -highest`), and the reference every other figure is measured against. |
| `p2r_050`         | Highest return per 0.5 m cell                                                                                                                                                                                                                                                                  |
| `p2r_050_sub`     | As above with each return a 0.15 m disc (the subcircle trick, Khosravipour et al. 2014)                                                                                                                                                                                                        |
| `p2r_050_fill`    | p2r with empty cells filled by a TIN                                                                                                                                                                                                                                                           |
| `tin_050`         | Delaunay TIN of first returns (`dsmtin`)                                                                                                                                                                                                                                                       |
| `pitfree_050`     | Pit-free (Khosravipour et al. 2014): first-return TINs above 0, 2, 5, 10, 15, 20, 25, 30 m, edges over 1.5 m dropped above 0 m, the maximum of the layers                                                                                                                                      |
| `pitfree_050_sub` | Pit-free with a 0.15 m subcircle                                                                                                                                                                                                                                                               |
| `p95_20m`         | 95th percentile of first returns per 20 m cell, the area-based approach's height (FAIB's canopy structure metrics are 20 m)                                                                                                                                                                    |

Spike-free (Khosravipour et al. 2016) is a LAStools tool under licence and is not run. The ground is a
TIN of class 2 returns (`normalize_height(tin())`).

## The other sources

Each is read by byte range at the tile, the way PGMaps' own readers do (`src/lib/rasterSources/`):

| Source                                                                   | Cell          | Compared at         |
| ------------------------------------------------------------------------ | ------------- | ------------------- |
| FAIB provincial CHM (`bem_chm` band 2), when the tile is `faib_complete` | 1 m BC Albers | 1 m, blocks         |
| Meta CHM v2 (Source Cooperative)                                         | about 0.7 m   | 1 m, blocks         |
| Meta CHM v1 (AWS)                                                        | about 1 m     | 1 m, blocks         |
| ETH Global Canopy Height 2020 (Esri Living Atlas LERC tiles)             | about 10 m    | 10, 20, 30 m blocks |
| SCANFI v2 height, the years either side of the flight                    | 30 m          | 30 m blocks         |
| ECHOSAT (Pauls et al. 2026), the flight year's band, Sentinel-2 zone file | 10 m          | 10, 20, 30 m blocks |
| UMD/GLAD forest height 2020 (Potapov et al. 2022), 10° tiles             | 30 m          | 30 m blocks         |
| NTEMS Forest Canopy Height 2022 (NRCan), from NFIS's ZIP                 | 30 m          | 30 m blocks         |

A block is 10, 20 or 30 m of the LiDAR grid, counted when 90 % of its cells hold data; the source's
mean in the block is compared with the LiDAR block's maximum, 95th percentile and mean, because each
source means something different by "canopy height". Cells a source masks (ETH's Esri copy masks
open ground) are counted as not covered, never as zero. ECHOSAT's zone files are BigTIFFs of up to
200 GB read by byte range; NTEMS 2022 is a deflated 10 GB ZIP, so the VM downloads it once, keeps the
8.6 GB GeoTIFF in `/content/chm/cache` and deletes the ZIP. Nothing of either reaches the machine that
starts the run. NEON's CHM (Earth Engine) covers NEON's US
sites only and has nothing in BC. UMD/GLAD 2019's file answered 404 on 3 December 2026; its 2020
map (above) is GLAD's current one.

`CHM_REFERENCE_ONLY=1 run_on_colab.sh results/maps` makes only `dtm_1m` and `p2r_1m` from the LiDAR
and measures every map against them: the run to use when only the maps change.

## How fast

`summary.json`'s `speed` holds the VM (CPUs, memory), the setup time, the LAZ download time and rate,
each lidR method's seconds (`lidr.timings_s`), each source's read seconds, and the total.
