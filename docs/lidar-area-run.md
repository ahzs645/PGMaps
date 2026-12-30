# An operating area's DEM, slope and canopy from LidarBC, on Colab

How the Eaglet operating area (BCTS Prince George, 18,426 ha, 122 LidarBC tiles) got a 1 m bare-earth
DEM, slope classes and canopy height model in December 2026, and how to do the next area the same way.
The scripts are in `scripts/lidar/area-run/` and `scripts/lidar/area-estimate/`. The source clouds go straight from LidarBC to Colab. Colab writes the rasters to Google Drive.
A mounted Drive folder may cache raster files locally during validation or publication.

Keep an area's polygons, tile list, results and pictures outside the repository: they are a
licensee's or BCTS's. Only the method and the timings below live here.

For new areas from any polygon layer, [one launcher](lidar-area-products.md) runs every step with the
Rust engine. The Eaglet release below used the Colab scripts on this page.

For the province-wide canopy queue, see [BCTS canopy processing on PAVICS](research/lidar-pavics-chm-2026-12-15.md)
for the deployed Rust change, validation, progress checks and restart procedure.
The [earlier PAVICS benchmark](research/lidar-pavics-scaling-2026-12-11.md) measures
1 m bare-earth and canopy tiles with shared neighbour borders at 16–40 threads.
The Colab timings below include different products and stages.

## Corrected release on 23 December 2026

The shared Eaglet root now holds the corrected individual sheets. Its five mosaics and the
standalone report use the same Colab production run. Keep new runs in a **fresh private Drive
folder and a fresh results directory**. Reusing either path can skip work based on old receipts.

| Checked item | Result |
| --- | --- |
| Inputs | 122 sheets, 14,712,582,856 returns, about 96 GB of LAZ |
| Grid | 1 m Float32, NaN nodata, NAD83(CSRS) / UTM 10N (EPSG:3157) with CGVD2013(CGG2013) height |
| Tile processing | 86 sheets on an L4, then 36 on a T4. 6,267 s elapsed including restart, no failures |
| Mosaic | 873.73 s on a high-memory CPU. Combined elapsed time about 1 h 59 min before publication |
| Edge checks | 778 expected directed references present. One of 5,124 ground chunks used CPU fallback |
| Delivery | 122 BEMs (620.5 MB), 122 CHMs (1,050.4 MB), 122 percent slopes (1,094.0 MB), 122 JSON records (0.24 MB), 2,765,159,504 bytes total |
| Archive | 488 original tile files plus README, VM and failure records, all independently copied and checked. The interim report is an additional copy. Original mosaics and original report have their own archive |
| Readback | All 488 live file IDs and sharing flags retained. Google Drive SHA-256 and sizes matched the checked source for every file |

This run used the standard Colab reader, eight simultaneous downloads and a twelve-file queue.
Nine inputs were cached from the pilot. It resumed with saved borders. The first session's
completion list was reconstructed from its verified receipts. The [16-sheet hybrid benchmark](../scripts/lidar/area-run/hybrid/README.md)
remains a separate experiment because some output cells differed.

Inside the area, the original unbuffered and corrected releases differed by more than 50 cm
on 0.3850 ha of ground and 2.2134 ha of canopy where both had values. Another 1.7316 ha gained
ground coverage. A large canopy difference can have several causes. Review the source returns
at extremes.
These counts measure changes between processing runs. Field accuracy remains unmeasured.

### Choosing neighbours across survey years

Keep the **20 m ground buffer across compatible surveys** for this Colab workflow.
The corrected release used the newest flight per sheet. Eight neighbouring pairs on seven
sheets span 2024 and 2025. The [same-year and adaptive trials](research/lidar-neighbour-tests-2026-12-23.md)
found that removing other-year ground made large edge errors more frequent. Both adaptive
filters added work without improving the withheld ground or canopy proxy checks.
The corrected neighbour list stands. The Drive README and report identify the affected sheets.

Before step 2, check dates, horizontal and vertical references, units and local ground
continuity. Separate incompatible inputs. [`edges.py`](../scripts/lidar/area-run/edges.py)
uses bounding boxes, so a complete graph alone cannot establish compatibility.
Only class 2 ground crosses a tile boundary during triangulation. Each tile supplies its own
canopy observations. If dated earthworks or a persistent offset suggest a real ground change,
compare the affected edges in a fresh private run before changing the release. The trial
filters are experimental. The [browser workflow](lidar-tile-chm.md) remains survey-scoped.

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
    --gpu L4 --vms 1 --name eaglet --drive area-private-new --fetchers 8 --ahead 12
```

The flags reproduce the corrected run's queue. Defaults are three fetchers and four files
ahead per VM. The downloader checks the inventory byte count on cache hits and retries short
files. A size check alone does not establish source identity. Use a new cache for a changed
inventory. Pilot a central sheet with `--tiles SHEET_ID`, inspect its receipt, then remove that
flag to finish the same run.

Each VM downloads its tiles from LidarBC, makes `<tile>_chm_1m.tif`, `_bem_1m.tif` and
`_slope_pct_1m.tif` (`tile_products.py`), and writes them to `My Drive/area-private-new`. Only each
tile's timing `<tile>.json` comes back. Each tile is made with its neighbours' ground within 20 m,
so the ground models meet (**Joining tiles**, below). With `--drive`, the run stops until Drive is mounted on each
VM: run the `colab drivemount -s <vm>` it prints, open the link in a browser signed in to the Drive
account, allow, and press Enter. Repeat the command only to resume the same run. Tiles already in Drive are skipped.

### 3. The whole area, on a CPU

```bash
python3 scripts/lidar/area-run/run_mosaic_on_colab.py AREA.shp area-private-new OUT --name eaglet
```

It starts a high-memory CPU VM (`eaglet-mosaic`: 8 CPUs, 51 GB, no GPU), waits for Drive to be
mounted on it the same way as step 2, runs `mosaic.py` there under `nohup` and follows its log. When
it is done it brings back only the small files, deletes the previews from Drive, keeps the run's
inputs beside the rasters (below), stops the VM and draws the pictures (step 4). Run it again to
resume: a VM still running the job is followed rather than started twice. The area is reprojected
to the tiles' own CRS, read from a tile's record; `mosaic.py` refuses tiles in more than one CRS, so
an area across two UTM zones is run as two parts.

`mosaic.py` writes, to `My Drive/area-private-new/mosaic`:

| File | What it is |
| --- | --- |
| `eaglet_dem_1m.tif` | Bare earth, every tile's own cells on its own 1 m grid; gaps between tiles up to 40 m wide filled |
| `eaglet_slope_class_1m.tif` | Horn's slope of the joined DEM in percent, in the block sheet's classes, colours in the file |
| `eaglet_chm_1m.tif` | Canopy height; where tiles overlap, the higher return |
| `eaglet_chm_class_1m.tif` | The CHM in the block sheet's 5 m classes, colours in the file |
| `eaglet_hillshade_1m.tif` | The DEM shaded from the north-west at 45° |
| `eaglet_dem_1m.qml`, `eaglet_chm_1m.qml` | QGIS styles: an elevation tint, and the canopy ramp of *LiDAR canopy compared* |
| `eaglet_mosaic.json` | Hectares by class inside the area, the DEM's range there, and how the tiles joined |

and, to `My Drive/area-private-new/inputs`, what the run started from: the area's file (a shapefile with
its sidecars), `tiles.csv`, `summary.json`, and the run's `run.log`, `vm-*.json` and `failed-*.json`
(named `run_…`). With these and the commit of the scripts, the area can be run again or checked
without the machine that started it. `OUT/mosaic/inputs.json` lists what was kept.

Back in `OUT/mosaic` come `eaglet_mosaic.json`, 8 m previews of the whole area
(`preview_{dem,chm,slope_class,chm_class}_8m.tif`) and 1 m crops of the median tile cut from the
mosaic (`preview_tile_*_1m.tif`, `preview_tile.json`): about 100 MB for an area of Eaglet's size.

### 4. Pictures and the results page

```bash
python3 scripts/lidar/area-run/area_pictures.py OUT/mosaic OUT/pictures       # step 3 runs this itself
python3 scripts/lidar/area-run/area_report.py AREA.shp OUT --name eaglet --folder area-private-new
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

## Publish corrected tiles and preserve links

Use the same inventory, run receipts and mosaic throughout. The commands below take paths
outside Git. Install NumPy, rasterio and pyproj for the release checks, plus GeoPandas, SciPy
and Pillow for the report. The Drive connector can copy files on the server. The filesystem
commands also work with ordinary directories. Make sure only the intended recipient folder
is shared. Keep the private source, border files, manifests, raw points and logs private.

### 1. Freeze the sources and compare mosaics

Use `--keep` on the mosaic runner when measuring changes. Before stopping that VM, upload
`compare_mosaics.py` and run it there against frozen previous and corrected mosaic directories.
Preserve its two JSON files under `OUT/checks` and stop the VM when finished.

```bash
python3 compare_mosaics.py OLD_MOSAIC NEW_MOSAIC /content/mosaic/mask.tif CHECKS --name eaglet
```

The script checks the CRS, affine and band layout. It counts gains and losses separately,
rounds both surfaces to centimetres before subtraction and records the largest absolute
changes inside the boundary with their surrounding 7 × 7 windows. Each 1 m cell is 0.0001 ha.
A change of exactly 50 cm is excluded from the greater-than-50-cm count.

### 2. Inspect and archive

From the repository root set `OUT` to the private run folder, `SOURCE` to the corrected tiles,
`LIVE` to the original recipient folder and `BACKUP` to a separate new archive directory.
Use a scratch directory outside the source and destination. The CSV defines the only sheet
names eligible for replacement. Check for duplicate display names in Drive before using a mount.

```bash
tools=scripts/lidar/area-run
release="$tools/tile_release.py"
csv="$OUT/tiles.csv"
proof="$OUT/release"
mkdir -p "$proof"
python3 "$release" inspect "$csv" "$SOURCE" "$proof/checked.json"
python3 "$release" archive "$csv" "$LIVE" "$BACKUP" "$proof/archived.json"
```

The inspect step opens every native raster and checks shape, affine, CRS, masks, ranges,
CHM coverage, point counts and neighbour lists. Review `different_year_pairs` against the
[survey boundary checks](#choosing-neighbours-across-survey-years). Archive
creates independent copies without overwriting existing files. Before editing folder notes
or a report, copy those separately and verify them too. Keep earlier maps and their supporting
files together. Never recreate the baseline from a partially updated folder.

For Drive, this release used provider-side copies and compared server hashes before writing.
To use that route, capture complete non-recursive listings before publication, after copying,
and after sync. Save each as a JSON array of file metadata objects with `name`, `id`, `size`,
`sha256Checksum` and `shared`. Use file metadata lookups to fill missing hashes. The script
also accepts the connector's `title` and `sha256_checksum` keys. Normalize each listing with
`python3 "$release" inventory "$csv" LISTING.json MANIFEST.json`. Keep `original.json`,
`archived.json` and `published.json` in the proof directory. Verify that original and archive
sizes and hashes match, with distinct IDs, before the first edit. The provider archive
manifest replaces the filesystem archive manifest in this workflow.

### 3. Preview, publish, verify and recover

```bash
publish_tiles() {
  python3 "$release" publish "$csv" "$SOURCE" "$LIVE" "$proof/archived.json" "$proof/checked.json" "$@"
}
publish_tiles
publish_tiles --apply --limit 1
# Verify the pilot's four live IDs, bytes and sharing on the provider before continuing.
publish_tiles --apply --workers 4 --min-free-gb 1.5
python3 "$release" verify "$csv" "$LIVE" "$proof/checked.json"
# For Drive, read fresh metadata after sync and normalize it into published.json first.
python3 "$release" audit "$csv" "$proof/original.json" "$proof/archived.json" \
  "$proof/checked.json" "$proof/published.json"
```

The default preview makes no edits. Apply rewrites existing file handles, checks the bytes
again and writes the receipt last. It skips matching files and rejects unexpected edits.
This is a sequence of file updates. Cloud sync can reorder them, so avoid concurrent edits
and use the provider audit to confirm the final state. Check actual folder access separately
from the shared flag. The free-space floor stops new writes if space runs low. Allow extra room for the Drive cache.

After interruption, repeat the preview with the same frozen manifests. Investigate any
unexpected bytes against the archive and Drive history. To roll back an approved release,
use the verified archive as source and reverse the checked and archived manifests in
`publish`. Preview before applying, then verify against the archived digest list. Restore
the matching folder notes, report and mosaics from their archives if reverting the whole set.

### 4. Refresh the handoff

For a sequential restart, keep one `VM {…}` line followed by the completed `TILE id …`
lines per session in the private run log. Include a measured final line in the form
`Total elapsed including restart, finished in N s, 0 failed`. Reconcile every ID against
the saved receipts. This explicit total avoids dividing elapsed time between sequential
VMs. Ordinary single-run and parallel logs still work. For a new run use its own mosaic
time or omit the optional flag.

```bash
python3 "$tools/area_report.py" "$AREA" "$OUT" --name eaglet --folder "$LIVE_NAME" \
  --release "$proof/checked.json" --changes "$OUT/checks" --mosaic-seconds 873.73 \
  --standalone --destination "$proof/report"
node "$tools/verify-report.mjs" "$proof/report/index.html" 122
```

Use the original geometry as `AREA` and the shared folder's display name as `LIVE_NAME`.
The optional `--changes` directory must contain both outputs of the comparison step.
The browser check uses the project's Playwright package and Chromium or installed Chrome.
It verifies three tile index views and decodes all eight pictures offline. For an existing
shared release, update `report/index.html`, root `README.txt` and root `vm.json` in place
after verification. The hardware record includes the final VM and the session breakdown.
Check `failed.json` separately. Historical logs under `inputs/` remain historical. Verify
these files against fresh provider hashes too. The HTML contains area geometry and sheet
names, so share it only with the intended audience.

## What we learned

### Machines on the original 3 December run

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

### Downloads on the original run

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
- **Give every tile its neighbours' ground.** Eaglet's original tiles were each triangulated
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
  The borders were 23 MB for nine tiles. The subsequent full GPU run is recorded above.
- **What it costs.** No extra reading on one VM. About a row of the area waits on the VM's disk (15
  tiles, some 25 GB, for Eaglet), and a second VM would read about 38 of Eaglet's 122 tiles twice.
- **Tiles made before that keep their edges.** `<name>_mosaic.json` lists them under `edges`, and
  `mosaic.py` prints a warning. Run an old area again into a new folder: tiles already in a folder
  are never made twice.

### Storage and class boundaries

The original 96 GB of compressed points were streamed through the VM a tile at a time.
Budget separately for the individual products, the five mosaics (about 2.1 GB), archive copies,
temporary work and the Drive cache. The tile slope is one-sided at its outermost cells.
For slope classes across tile boundaries, use the joined DEM. The classifier includes a value
exactly on a break in the lower class, so the fifth slope class starts above 40% and the fifth
canopy class starts above 20 m.
