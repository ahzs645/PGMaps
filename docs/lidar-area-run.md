# An operating area's DEM, slope and canopy from LidarBC, on Colab

How the Eaglet operating area (BCTS Prince George, 18,426 ha, 122 LidarBC tiles) got a 1 m bare-earth
DEM, slope classes and canopy height model in December 2026, and how to do the next area the same way.
The scripts are in `scripts/lidar/area-run/` and `scripts/lidar/area-estimate/`. Nothing in this
pathway stores LiDAR on the machine that starts it: the tiles go from LidarBC to Colab, and the
rasters from Colab to Google Drive.

Keep an area's polygons, tile list, results and pictures outside the repository: they are a
licensee's or BCTS's. Only the method and the timings below live here.

For the province-wide canopy queue, see [BCTS canopy processing on PAVICS](research/lidar-pavics-chm-2026-12-15.md)
for the deployed Rust change, validation, progress checks and restart procedure.
The [earlier PAVICS benchmark](research/lidar-pavics-scaling-2026-12-11.md) measures
1 m bare-earth and canopy tiles with shared neighbour borders at 16–40 threads.
The Colab timings below include different products and stages.

## The pathway

### 1. The tile list

```bash
python3 -I scripts/lidar/area-estimate/area_estimate.py AREA.shp OUT
```

`OUT/tiles.csv` lists every LidarBC sheet touching the area (newest flight per sheet) with its URL,
size and returns; `OUT/summary.json` the time each approach would take. To run one part of a large
area, give `area_estimate.py` only the polygons for that part (Eaglet was 4 of the 64 PG polygons).

### 2. The tiles, on a GPU

```bash
pip install google-colab-cli && colab sessions                      # once: sign in
python3 scripts/lidar/area-run/run_area_on_colab.py OUT/tiles.csv OUT/run \
    --gpu L4 --vms 1 --name eaglet --drive eaglet-lidar
```

Each VM downloads its tiles from LidarBC, makes `<tile>_chm_1m.tif`, `_bem_1m.tif` and
`_slope_pct_1m.tif` (`tile_products.py`), and writes them to `My Drive/eaglet-lidar`. Only each
tile's timing `<tile>.json` comes back. Each tile is made with its neighbours' ground within 20 m,
so the ground models meet (**Joining tiles**, below). With `--drive`, the run stops until Drive is mounted on each
VM: run the `colab drivemount -s <vm>` it prints, open the link in a browser signed in to the Drive
account, allow, and press Enter. Run the same command again to resume: tiles already in Drive are
skipped.

### 3. The whole area, on a CPU

```bash
python3 scripts/lidar/area-run/run_mosaic_on_colab.py AREA.shp eaglet-lidar OUT --name eaglet
```

It starts a high-memory CPU VM (`eaglet-mosaic`: 8 CPUs, 51 GB, no GPU), waits for Drive to be
mounted on it the same way as step 2, runs `mosaic.py` there under `nohup` and follows its log. When
it is done it brings back only the small files, deletes the previews from Drive, keeps the run's
inputs beside the rasters (below), stops the VM and draws the pictures (step 4). Run it again to
resume: a VM still running the job is followed rather than started twice. The area is reprojected
to the tiles' own CRS, read from a tile's record; `mosaic.py` refuses tiles in more than one CRS, so
an area across two UTM zones is run as two parts.

`mosaic.py` writes, to `My Drive/eaglet-lidar/mosaic`:

| File | What it is |
| --- | --- |
| `eaglet_dem_1m.tif` | Bare earth, every tile's own cells on its own 1 m grid; gaps between tiles up to 40 m wide filled |
| `eaglet_slope_class_1m.tif` | Horn's slope of the joined DEM in percent, in the block sheet's classes, colours in the file |
| `eaglet_chm_1m.tif` | Canopy height; where tiles overlap, the higher return |
| `eaglet_chm_class_1m.tif` | The CHM in the block sheet's 5 m classes, colours in the file |
| `eaglet_hillshade_1m.tif` | The DEM shaded from the north-west at 45° |
| `eaglet_dem_1m.qml`, `eaglet_chm_1m.qml` | QGIS styles: an elevation tint, and the canopy ramp of *LiDAR canopy compared* |
| `eaglet_mosaic.json` | Hectares by class inside the area, the DEM's range there, and how the tiles joined |

and, to `My Drive/eaglet-lidar/inputs`, what the run started from: the area's file (a shapefile with
its sidecars), `tiles.csv`, `summary.json`, and the run's `run.log`, `vm-*.json` and `failed-*.json`
(named `run_…`). With these and the commit of the scripts, the area can be run again or checked
without the machine that started it. `OUT/mosaic/inputs.json` lists what was kept.

Back in `OUT/mosaic` come `eaglet_mosaic.json`, 8 m previews of the whole area
(`preview_{dem,chm,slope_class,chm_class}_8m.tif`) and 1 m crops of the median tile cut from the
mosaic (`preview_tile_*_1m.tif`, `preview_tile.json`): about 100 MB for an area of Eaglet's size.

### 4. Pictures and the results page

```bash
python3 scripts/lidar/area-run/area_pictures.py OUT/mosaic OUT/pictures       # step 3 runs this itself
python3 scripts/lidar/area-run/area_report.py AREA.shp OUT --name eaglet --folder eaglet-lidar
```

`area_pictures.py` draws the area's DEM, slope classes, CHM and CHM classes, and the median tile at
1 m, in the colours of *LiDAR canopy compared* and the block sheet. `area_report.py` writes
`OUT/report/index.html` with the pictures in `OUT/report/art/`: the area's figures, the layers to
switch between, the tile index coloured by time, returns or download, the median tile, where the
time went and what is on Drive. Every figure is read from the run's files (`OUT/run`, `tiles.csv`,
`OUT/mosaic`, the area's polygons); the template `area_report.html` holds nothing about a
particular area. Open it in a browser, or publish the folder as an artifact. `--label` sets the
area's name on the page; `--cu-per-hour` the Colab price, which otherwise is the L4's measured
2.73 an hour when every VM was an L4.

Keep `OUT` (it is small: timings, previews, pictures and the page) outside the repository, and the
rasters on Drive.

## What we learned

### Machines

- **One GPU a VM, and one GPU VM at a time on this account.** Colab gives each VM one GPU. On
  3 December 2026 it refused a second L4 ("precondition failed") and refused A100 and H100
  outright, so the area ran on one L4. Ask for the second VM anyway: the runner gives its tiles to
  the first if it is refused.
- **L4 over T4.** On the median Eaglet tile (108 million returns) an L4 VM made all three rasters in
  35 s and a T4 VM in 93 s. Most of the difference is the CPU: reading LAZ is decompression, and the
  L4 VM has 12 vCPUs against the T4's 2. The L4 costs 2.73 compute units an hour; Eaglet, with the
  tests, used about 4.6.
- **The GPU work is about 0.22 s per million returns** on an L4: 53 minutes for Eaglet's 14.7
  billion. Reading the LAZ was 39 of those minutes, the ground triangulation 6, everything else 8.
- **The mosaic needs memory, not a GPU.** `mosaic.py` holds the whole area in memory (27,905 ×
  23,713 cells for Eaglet), which a high-memory CPU VM (51 GB) managed. An area several times larger
  needs splitting into parts, or the merge rewritten to work in windows.

### Downloads set the pace

The run took 90 minutes, of which the GPU was busy 53. Tiles came from LidarBC's object store three
at a time (`FETCHERS`, `AHEAD` in `area_job.py`), at 13–26 MB/s a stream early on and 3–8 MB/s late.
A tile averaged 126 s to download and 26 s to make. Measured since (`docs/research/lidar-pipeline-speed-2026-12-06.md`):
the store gives about 85–110 MB/s in all, which one VM reaches with about 24 downloads at once, and
more VMs only share it (four together got 73 MB/s).

### Colab CLI

- `colab exec` can hang or come back empty while the VM is busy. The runner times each call out,
  retries, and never takes an empty answer as "started": a job is started under `nohup` and checked
  with `pgrep`, never run in the foreground of an `exec`.
- `colab drivemount` needs a person (or a browser they let you drive) to allow access, once per VM.
  It sometimes prints "mount failed" when the mount worked: list `/content/drive/MyDrive` to check.
  Don't mount while another `exec` is talking to the same VM: both lost the connection.
- A stopped VM loses `/content`; start the next step on a new VM, mount Drive again and read from
  Drive.
- The CLI's own `colab exec` output is not a reliable record of a job. Every runner writes the job's
  log on the VM and reads it back in polls; `run.log` in `OUT/run` is the record the results page
  reads (start to finish, VMs refused, tiles failed).

### Joining tiles

- **Join by copying each tile's cells, not through a VRT.** The first mosaic was a GDAL VRT with NaN
  as no data, and its 8 m previews showed no-data lines along many tile edges. `merge` in
  `mosaic.py` copies every tile's finite cells into one array, never letting a tile's empty corner
  cover its neighbour; after it, Eaglet's tiles met with no overlap in the DEM and only 0.46 ha of gaps,
  which are filled.
- **Slope from the joined DEM.** A tile's own slope is one-sided along its edges. Slope worked out
  after joining reads the neighbouring tile's ground.
- **`gdaldem slope` writes −9999 where it has no answer.** Classed as a number that is "under 20 %",
  and every gap read as flat ground. `classify` reads the band's no-data value.
- **Keep the GDAL dataset while using its band.** `gdal.Open(path).GetRasterBand(1)` fails on its
  first use, because the dataset is closed as soon as the line ends.
- **Overlapping canopy keeps the higher return.** 22 ha of Eaglet lay in two tiles' CHMs, differing
  by a median of 1 m and up to 56 m. The highest return of both tiles is the CHM's own definition.
- **Give every tile its neighbours' ground.** Eaglet's December 2026 tiles were each triangulated
  from their own returns alone. At a tile's edge the TIN then has ground on one side only and closes
  itself with long, thin triangles, so the DEM is wrong in a thin line along the edge: mostly by
  centimetres, on about 0.6 ha of 18,426 by more than 50 cm, and by up to 22 m on single cells. The
  joined DEM still looks whole, because the two tiles meet without a gap. `area_job.py` now saves
  each tile's ground within 20 m of its neighbours as it reads it (`edges.py`), and makes a tile only
  once all its neighbours are read, as FAIB (a 20 m buffer) and `rs_tile` do. The canopy gains too:
  heights near an edge are taken above that ground.
- **Checked on one Eaglet tile and its eight neighbours**, against `rs_tile`'s bordered tile, with
  the job's own code and kernels run on a CPU in place of the GPU. Within 10 m of the tile's edge
  (60,099 cells), ground within 1 cm went from 97.5 % to 99.997 % of cells, cells off by more than
  50 cm from 39 to none, and the worst from 3.99 m to 0.03 m; the rest of the tile did not change.
  The borders were 23 MB for nine tiles. Not yet run on a Colab GPU.
- **What it costs.** No extra reading on one VM. About a row of the area waits on the VM's disk (15
  tiles, some 25 GB, for Eaglet), and a second VM would read about 38 of Eaglet's 122 tiles twice.
- **Tiles made before that keep their edges.** `<name>_mosaic.json` lists them under `edges`, and
  `mosaic.py` prints a warning. Run an old area again into a new folder: tiles already in a folder
  are never made twice.

### Storage

The Mac that starts a run had 14 GB free. Nothing above stores LAZ or full rasters on it: the 96 GB
of Eaglet's LAZ lived only on the VM's disk, a tile at a time, and the 2.1 GB of mosaics only on
Drive. Read Drive for desktop's copy only for small files: opening a raster there downloads it.

## Eaglet, for comparison

| | |
| --- | --- |
| Area | 18,426 ha in 4 polygons, 122 sheets flown 2024–25 |
| Returns | 14.7 billion, 96 GB of LAZ |
| Tiles | 1 L4 VM, 90 minutes, 53 of them on the GPU, no tile failed |
| Mosaic | 1 high-memory CPU VM |
| Ground | 582–926 m, mean 693 m |
| Slope | 74 % under 20 %, 8 % at 40 % or steeper |
| Canopy | 22 % under 5 m, 28 % 20 m or taller |
