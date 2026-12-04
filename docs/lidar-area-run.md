# An operating area's DEM, slope and canopy from LidarBC, on Colab

How the Eaglet operating area (BCTS Prince George, 18,426 ha, 122 LidarBC tiles) got a 1 m bare-earth
DEM, slope classes and canopy height model in December 2026, and how to do the next area the same way.
The scripts are in `scripts/lidar/area-run/` and `scripts/lidar/area-estimate/`. Nothing in this
pathway stores LiDAR on the machine that starts it: the tiles go from LidarBC to Colab, and the
rasters from Colab to Google Drive.

Keep an area's polygons, tile list, results and pictures outside the repository: they are a
licensee's or BCTS's. Only the method and the timings below live here.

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
tile's timing `<tile>.json` comes back. With `--drive`, the run stops until Drive is mounted on each
VM: run the `colab drivemount -s <vm>` it prints, open the link in a browser signed in to the Drive
account, allow, and press Enter. Run the same command again to resume: tiles already in Drive are
skipped.

### 3. The whole area, on a CPU

The mosaic needs the area's outline in the tiles' CRS (LidarBC's UTM zone, EPSG 3157 for zone 10):

```bash
ogr2ogr -t_srs EPSG:3157 OUT/area_utm.geojson AREA.shp
colab new -s eaglet-mosaic --high-mem                              # 8 CPUs, 51 GB, no GPU
colab upload -s eaglet-mosaic scripts/lidar/area-run/mosaic.py /content/mosaic.py
colab upload -s eaglet-mosaic OUT/area_utm.geojson /content/area_utm.geojson
colab drivemount -s eaglet-mosaic                                  # consent in the browser, then Enter
colab exec -s eaglet-mosaic -f start.py                            # starts mosaic.py under nohup, below
```

```python
# start.py
import subprocess
subprocess.Popen("nohup python3 /content/mosaic.py /content/drive/MyDrive/eaglet-lidar "
                 "/content/drive/MyDrive/eaglet-lidar/mosaic eaglet /content/area_utm.geojson "
                 "> /content/mosaic.log 2>&1 &", shell=True)
```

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
| `preview_*_8m.tif` | 8 m copies for drawing pictures; download these, then delete them from Drive |

Follow it with `tail /content/mosaic.log` through `colab exec`, and `colab stop` the VM when it
prints `DONE`.

### 4. Pictures of the area

```bash
colab download -s eaglet-mosaic /content/mosaic/preview_dem_8m.tif PREVIEWS/preview_dem_8m.tif   # and the other three
python3 scripts/lidar/area-run/area_pictures.py PREVIEWS PICTURES
```

`area_pictures.py` draws `area_dem.jpg`, `area_slope_class.jpg`, `area_chm.jpg` and
`area_chm_class.jpg` in the same colours, about 100 MB of downloads for an area of Eaglet's size.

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
A tile averaged 126 s to download and 26 s to make. More VMs would each fetch their own share; more
fetchers on one VM have not been tried.

### Colab CLI

- `colab exec` can hang or come back empty while the VM is busy. The runner times each call out,
  retries, and never takes an empty answer as "started": a job is started under `nohup` and checked
  with `pgrep`, never run in the foreground of an `exec`.
- `colab drivemount` needs a person (or a browser they let you drive) to allow access, once per VM.
  It sometimes prints "mount failed" when the mount worked: list `/content/drive/MyDrive` to check.
  Don't mount while another `exec` is talking to the same VM: both lost the connection.
- A stopped VM loses `/content`; start the next step on a new VM, mount Drive again and read from
  Drive.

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
- **Tile edges are not joined in the ground model.** Each tile's TIN is made from its own returns,
  so the DEM on either side of a tile edge comes from a different TIN; the step between them has not
  been measured. FAIB joins edges with a 20 m buffer; doing that
  here means reading each neighbour's border, about 30 % more time (`EDGE_FACTOR` in
  `area_estimate.py`).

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
