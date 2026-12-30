# An area's 1 m bare earth and canopy height, with one launcher

The pathway from a polygon layer (operating areas, watersheds, blocks) to each area's 1 m bare earth,
canopy height model, hillshade, slope and classes in a Google Drive folder, made by the Rust engine
(`scripts/lidar/speed/rs_tile`) with FAIB's method. The Colab
scripts in `docs/lidar-area-run.md`, which use a hand-made tile list, made the corrected Eaglet release
and stay the route for correcting it. The method and its
check against FAIB's products are in `docs/research/lidar-pipeline-speed-2026-12-06.md`.

Nothing in this pathway stores LiDAR on the machine that starts it: each VM reads the tiles from
LidarBC and writes the rasters to Drive. Keep the layer, the area names, the state folder and the
results outside the repository: they are a licensee's or BCTS's.

## The pathway

```bash
pip install google-colab-cli && colab sessions        # once: sign in
python3 scripts/lidar/speed/fieldwork/run_area_products.py \
    --shp AREAS.shp --field NAME_FIELD --value "Area one" --value "Area two" \
    --drive "Folder/Sub" --vms 4 --state ~/area-products-state
```

1. **VMs.** `--vms` machines start (CPU with high RAM by default; `--gpu T4` or `L4` for one GPU
   each). Each receives the code (`fieldwork/`, `rs_tile/` without its build folder, and
   `area-run/mosaic.py`) and the layer, installs the Python packages and Rust, builds `rs_tile`
   (`--features gpu` where there is a GPU), and checks that its GDAL can write `--format`.
2. **Drive.** Each VM asks for Google's consent once. The launcher prints `MOUNT <vm> <link>`; open
   the link, allow, then `touch STATE/go-<vm>` (or `STATE/go` for every VM) and it presses Enter.
3. **Listing.** For each area in turn, one VM runs `area_products_job.py --plan`: the area's polygon,
   LidarBC's index read for it (the latest flight of each map tile within the buffer + 25 m), the
   hectares and the flight years. The folder is named from them (below) and kept in STATE.
4. **Tiles.** The tiles not yet in `Drive/<folder>/tiles` are split into one run per VM, in raster
   order. Each run is `area_products_job.py --only LIST --label <run>`: download, decode with 20 m of
   each neighbour's ground, bare earth and CHM, one two-band `<sheet>_bem_chm.tif` written to Drive as
   it is made. A VM that is free takes the next area's runs, or shares a slow run: the slow run is
   stopped and its remaining tiles split between the two (`--steal`, 6 tiles by default).
5. **Again.** When an area has no runs left its tiles are listed again; anything a lost VM or a
   failed tile left is handed out again, up to three rounds.
6. **Mosaics.** One VM runs `--mosaic-only`: `bem.tif` and `chm.tif` over the area grown by 100 m,
   then the hillshade, slope, slope classes, canopy classes, QGIS styles and `products.json`, then
   `tiles.csv`, `run.json` and `README.txt`.
7. **Records.** `run.json`, `products.json`, `README.txt` and `tiles.csv` are copied to
   `STATE/results/<folder>/`, and the VMs are stopped (unless `--keep`).

Run the same command again to follow or resume a run: STATE holds the VMs, the folders and each run,
and a tile already in Drive is never made again. A VM the service takes back is replaced (up to three
times the number asked for) and its tiles handed out again.

### Folder names

`--folder` (default `{name}_LiDAR_{years}_1m`): `{name}` is the value with spaces as underscores;
`{years}` is the flight year of at least 75 % of the tiles, else the first and last of the years
holding at least 10 % each (`Area_LiDAR_2024-2025_1m`). A year with only a few tiles is left out of
the name but stays in `tiles.csv`.

### In each area's folder

| File                                        | What                                                                                                  |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `tiles/<sheet>_bem_chm.tif`                 | Each LidarBC tile as FAIB's two-band GeoTIFF: band 1 bare earth, band 2 CHM, float32, NaN empty       |
| `bem.tif`                                   | Bare earth, metres above CGVD2013, 1 m, BC Albers (EPSG:3153), on whole metres (FAIB's lattice)       |
| `chm.tif`                                   | Canopy height, metres above the bare earth, same grid; a seam cell is the higher of two tiles' values |
| `hillshade.tif`                             | From the north-west (315°), 45° up; 1 to 255, 0 empty                                                 |
| `slope_pct.tif`                             | Horn's slope in percent, to 0.1 %                                                                     |
| `slope_class.tif`, `chm_class.tif`          | The block sheet's slope classes and 5 m canopy classes, colours in the file, names in `.aux.xml`      |
| `bem.qml`, `chm.qml`                        | QGIS styles                                                                                           |
| `products.json`                             | Hectares in each class inside the area (not the buffer), the bare earth's range                       |
| `tiles.csv`, `run.json`, `README.txt`       | One row per tile with its timings; the settings, machines, format and timings; what the files are     |
| `tiles_part<run>.csv`, `run_part<run>.json` | Each run's own rows and summary, merged into the two above                                            |

## The engine's settings

`area_products_job.py` runs `rs_tile` with `--albers` and the engine's defaults, which are FAIB's
method read exactly. Every setting the engine reads, and what the job uses:

| Setting                                                                              | Default (the job's)                                                                         | What it does                                                                                                                                                       |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--albers`                                                                           | on                                                                                          | Positions reprojected to BC Albers with the exact formula (Krüger's)                                                                                               |
| `--albers-lattice M`                                                                 | 0 (exact)                                                                                   | Interpolate the reprojection from exact nodes every M metres (speed tests only)                                                                                    |
| `--buffer M`                                                                         | 20                                                                                          | Metres of each neighbour's ground read round the tile                                                                                                              |
| `--neighbours`, `--border-out`, `--read-only`                                        | set by the job                                                                              | Read a neighbour's 20 m border once and hand it to each tile that needs it                                                                                         |
| `--grid x0,y1,w,h`                                                                   | the tile's footprint box on whole metres, 3 m wider                                         | The output grid                                                                                                                                                    |
| `--gpu` / `--gpu-check`                                                              | GPU when the VM has one (first tile `--gpu-check`, comparing both paths); `--cpu` otherwise | Where the heights and the CHM are computed; the results are the same                                                                                               |
| `--threads N`                                                                        | all                                                                                         | Worker threads                                                                                                                                                     |
| `--fields all`, `--metrics`, `--cells`, `--dump-returns`, `--returns`, `--synthetic` | off                                                                                         | Inventory metrics and test inputs, not used for area products                                                                                                      |
| `QUANTIZE`                                                                           | 0.01                                                                                        | Positions and CHM values rounded to the centimetre, as FAIB's BC Albers returns are                                                                                |
| `DROP_OVERLAP`                                                                       | `drop`                                                                                      | Overlap returns left out (`chm`: kept in the ground only; `0`: kept)                                                                                               |
| `CELL_EDGE`                                                                          | up                                                                                          | A return on a row's edge goes in the cell above, as `lasgrid` counts rows (`down`: below)                                                                          |
| `NEIGHBOUR_CHM`                                                                      | off                                                                                         | Neighbours give ground only, never a CHM cell, as FAIB's CHM holds only its tile's returns                                                                         |
| `EXACT`                                                                              | on                                                                                          | Elevations kept as exact integers (`0`: the older f32 storage)                                                                                                     |
| `KILL_M`, `BEM_KILL_M`                                                               | none                                                                                        | Leave out returns, or bare earth cells, under a ground triangle with an edge longer than L metres (`lasheight -kill`); tested as FAIB's water rule and not adopted |
| `CHM_DROP_CLASSES`                                                                   | none                                                                                        | Classes kept in the ground but not gridded in the CHM                                                                                                              |
| `HEIGHT_STEP`                                                                        | the file's z scale                                                                          | Metric heights on the file's z lattice (`0`: unrounded)                                                                                                            |
| `B_BELOW`                                                                            | at or below                                                                                 | A metric's break height counts returns at or below it (`1`: strictly below)                                                                                        |
| `QUANTIZE_Z`, `ROUND_AFTER`, `ALBERS_SHIFT`, `TM=snyder`, `TIN_F32_ABS`, `EDGE_OUT`  | off                                                                                         | Comparison switches for matching other tools' rounding and reprojection; never for products                                                                        |
| `READ_BATCH_POINTS`                                                                  | 8,000,000                                                                                   | Returns decoded per batch (memory against speed)                                                                                                                   |
| `WGPU_BACKEND`                                                                       | `gl` on the VMs                                                                             | The GPU path needs EGL there (`/usr/share/glvnd/egl_vendor.d/10_nvidia.json`)                                                                                      |

Every run records the settings it used in `run.json` (`rs_tile_flags`, `env`). Change a default only
in `rs_tile` with the research note's checks run again; set an environment variable for a comparison,
never for an area's products.

## The job's options

| Option                        | Default           | What                                                                                         |
| ----------------------------- | ----------------- | -------------------------------------------------------------------------------------------- |
| `--shp`, `--field`, `--value` | required          | The area: the layer's features where FIELD == VALUE, joined, in BC Albers                    |
| `--buffer-m`                  | 100               | Metres round the area the mosaics cover; tiles within this + 25 m are made                   |
| `--part I/N`                  | 1/1               | This machine's band of tiles in raster order                                                 |
| `--only FILE`, `--label RUN`  | all, the part's I | Only these sheets; the name of this run's records                                            |
| `--streams`, `--ahead`        | 6, 12             | Downloads at once; tiles decoded ahead of the products                                       |
| `--cpu`                       | GPU               | Products on the CPU path                                                                     |
| `--limit N`                   | all               | Only the first N tiles (a trial)                                                             |
| `--format`                    | `lerc-deflate`    | How `bem.tif`, `chm.tif` and `slope_pct.tif` are stored (below)                              |
| `--check-format`              |                   | Check this machine can write `--format`, and stop                                            |
| `--plan`                      |                   | Print the area, its tiles, flight years and the tiles still to make (`PLAN {...}`), and stop |
| `--mosaic-only`               |                   | Every tile made: mosaics, derived rasters and records                                        |
| `--derived-only`              |                   | Mosaics made: the derived rasters and records only                                           |

## Storage formats

`--format` sets how the measured rasters are stored; the class rasters and the hillshade stay DEFLATE.
Sizes against DEFLATE with the floating-point predictor (how every area was stored before), measured
on 20 tiles of a 2025 flight (research note, **Storage**):

| `--format`               | Bare earth |  CHM | Largest change                                                         | Reads in                                      |
| ------------------------ | ---------: | ---: | ---------------------------------------------------------------------- | --------------------------------------------- |
| `lerc-deflate` (default) |       0.52 | 0.47 | 5 mm in the bare earth; none in the CHM, which is in whole centimetres | ArcGIS, QGIS, GDAL, PGMaps                    |
| `lerc-zstd`              |       0.52 | 0.47 | the same                                                               | as above, where the ArcGIS release reads ZSTD |
| `deflate`                |       1.00 | 1.00 | none                                                                   | everything                                    |
| `zstd`                   |       0.98 | 0.98 | none                                                                   | not ArcMap                                    |
| `lzw`                    |       1.28 | 1.26 | none                                                                   | everything                                    |
| `none`                   |       3.31 | 2.36 | none                                                                   | everything                                    |

The job refuses to start a mosaic in a format the VM's GDAL cannot write and read back, and
`run.json` (`format`) records the format and both GDAL versions. The per-tile `_bem_chm.tif` files
stay as before (float32, DEFLATE with the floating-point predictor, lossless), so a tile can be
compared with FAIB's value for value.

## Time and machines

About 50 s of an 8-vCPU CPU machine a tile (decode and products; downloads overlap), so an area of
200 tiles is about 3 hours on one machine and under an hour on four. The mosaics take 10 to 30 minutes
on a high-RAM machine. GPU machines are faster per tile but were taken back within an hour more often
than CPU machines; the launcher replaces a lost machine either way.
