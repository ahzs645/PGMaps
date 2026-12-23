# Detail DEM areas and folder imports

**Layers → Add folder** reads nested shapefiles with their own sidecars and coordinate system.
The role dialog suggests numbered operational road names from `FEATURE_NAME`/`FEATURE_NA`
and a canonical block filename such as `ABC123.shp`; every choice remains editable before import.
Boundary copies, historical openings, visual inventory and other reference files stay reference.
References start hidden on import and reopening. Planned blocks remain visible. When **Load
proposed roads into the road switcher and profile** is checked, each proposed line also becomes
an editable road. Its empty vertical alignment follows the calculation ground; importing a line
does not invent formation controls. Disconnected multiline parts remain separate. Reimporting
an identical named road does not duplicate it. Numbered names belonging to another block are
kept distinct, never assigned to the enclosing folder's block.

**Prepare 1 m DEM download boxes after import** opens an area review, without reading elevation.
It makes boxes for the proposed roads and planned blocks being imported, never their reference
layers, and starts off when the import also chooses a terrain (a sheet's contours). With no
layer chosen as a proposed road or planned block (a file's layers start as reference unless their
names say otherwise) the option is off and says so, and no area review opens after the import.
It makes buffered rectangles per feature rather than a huge envelope between distant blocks. Feature envelopes above the per-box budget split into native tiles at most 2,048 m a side (`HRDEM_BOX_SIDE`); all their cells are retained. Envelopes above the total download budget still require a smaller selection.
When the boxes are more than one download takes (`HRDEM_MAX_DOWNLOAD_BOXES`,
`HRDEM_MAX_DOWNLOAD_CELLS`), they are cut into batches in order (`demDownloadBatches`) and the
dialog starts on the first: **Download** picks the next batch, or **Boxes I tick**. A multipart
block's boxes are named by part. Choose individual features, change the buffer, omit boxes, show
them on the plan, or download their GeoJSON. Reference layers explicitly used as cutblock buffers are excluded from these
automatic DEM candidates. Other reference shapes remain selectable. No file or elevation
request starts until the user chooses an output or **Load this area**.

**Download 1 m DEMs** writes a ZIP with one Float32 GeoTIFF per successful box, the boxes, and a
coverage report naming every failed box. The native 1 m grid, EPSG:3979, CGVD2013 and no-data
survive export. Each GeoTIFF is written in the **1 m DEM file format** chosen in the dialog
(`RasterFormatField`, kind elevation; `docs/raster-file-formats.md`): LERC + DEFLATE by default,
every height within 5 mm, or an exact format; the coverage report names it. Downloads do not replace calculation terrain. **Load this area** loads a single
box into the project's calculation terrain and embeds it in the project file; Undo restores the
previous terrain. A failed or uncovered box leaves the existing terrain unchanged.

## Which source

The dialog asks for the area first, then lists the four sources with what each is (cell,
what the heights were measured from, whether it loads directly or is downloaded first, its
datum), what it is good for (**Design and quantities** for 1 m airborne LiDAR, **Route
screening** for GEM-15 and CDED), and what it holds under the area. A moment after the area
or buffer settles (`CHECK_DELAY_MS` in `DetailAreaDialog.tsx`) each source is checked, and a
change of area cancels the checks still running:

- **NRCan HRDEM** (`checkHrdemCoverage`, `demAvailability.ts`): its 1 m mosaic answers every
  search with one 500 km tile whose index alone is about 11 MB, so the check reads instead the
  outline each LiDAR project publishes (`hrdem-lidar`, an `extent` GeoJSON of about 100 KB, kept
  for the session) and counts `DEM_CHECK_SAMPLES` × `DEM_CHECK_SAMPLES` points of the area's box
  inside them. The outlines are generalized: west of Prince George on the Fraser they held 79%
  where the mosaic's pixels held 86%, and they agreed exactly (100% or 0%) at the other places
  measured (7 December 2026).
- **LidarBC**: the tile index and its evidence, as listed below. A tile is a footprint, so the
  row says how many tiles are listed, and that they look empty when every one does.
- **Google GEM-15** (`checkGem15Coverage`): opens the area's cells and reads one overview window
  about `DEM_CHECK_SAMPLES` cells across, counting the same points with an elevation.
- **BC CDED**: its files send no CORS headers, so it is _Not checked_ inside BC and _Not here_
  outside it.

`recommendDemSource` (`demSources.ts`) names the best source, and the dialog starts on it until
the reader picks another; a source given by the command that opened the dialog (a road's
**Find terrain**) is a pick. The rule: NRCan where its outlines cover `DEM_FULL_SHARE` of the
area, because it loads directly; else LidarBC where it lists tiles that do not all look empty;
else NRCan where it covers at least `DEM_PARTIAL_LIDAR_SHARE` (a stated screen: the road usually
runs where the survey does, and gaps stay missing); else GEM-15 where it holds at least
`DEM_MIN_SHARE`; else whatever NRCan holds; else CDED, but only where GEM-15 could not be read,
since GEM-15 covers nearly all land and an empty answer from it means water, snow or ice. A
source still being checked holds the answer until it replies, so a slow check never lets a
lesser source be called best. Several blocks and roads at once are NRCan's alone; the other
rows say _One area at a time_. Every share is a screen: loading reports the share actually read.

Measured in the app on 7 December 2026 with a 2 km view: Prince George's riverside, NRCan
(100%, with 6 LidarBC tiles and GEM-15 at 95% round the river); the Fraser west of it, LidarBC
(NRCan 79%); near Mackenzie, LidarBC (NRCan none); northern BC at 57.5° N and Washington State,
GEM-15; offshore at 50° N, 131° W, none.

## Sources and coverage

Native ground comes only from NRCan's `hrdem-mosaic-1m` STAC collection and its **dtm** COG asset,
using integer pixel windows of the base image, never a DSM or resampled overview. Files are on
`canelevation-dem.s3.ca-central-1.amazonaws.com`, which supports CORS and byte-range requests.
The very large mosaic files are never downloaded whole. The batch retains at most two open
mosaics so adjacent boxes reuse their metadata and byte blocks.

The national model's 1 m coverage is incomplete in BC. A catalogue tile's broad envelope does
not establish coverage: valid native cells do. Missing cells remain null, and a wholly empty
window is an error. There is no automatic substitute for missing 1 m ground. A user may separately
choose the regional screening source, which keeps its own resolution and datum label.

The plan's **NRCan 1 m relief** uses NRCan's WMS `dtm-hillshade` at
`datacube.services.geo.ca/wrapper/ogc/elevation-hrdem-mosaic`: the best available HRDEM display
source can be 1–2 m, rendered at map scale. The older `/ows/elevation` address answers with a
redirect that carries no CORS header, so a browser loads no tile from it. It is display only,
never analytical ground. It loads visible 512 px tiles from z9 through z16 and reuses z16 above
that; each view asks for the same few tiles at any zoom. NRCan draws flat ground mid-grey and
publishes BC in project-sized patches, so the plan raises its contrast and floor until flat ground
reads at about the basemap's tone, and fades it to half strength toward z9, where NRCan's own
rendering is strongest. It is switched in the map's **Basemap** control and in Layers → **Base
map**, the same setting in both. Regional Terrarium relief sits underneath, capped at z12, with
the regional contours (`RegionalContourLayer`, `src/components/ui/map-regional-contours.tsx`, from the same Terrarium tiles) over both. Both
relief layers sit under the basemap's water and roads, or over imagery and under the labels when
Satellite is chosen; switching basemap moves them and keeps their loaded tiles, so the relief does
not blank or ask NRCan again. Ground a pan or a zoom out newly exposes stays empty until NRCan
answers, about 0.5–1.7 s a tile (November 2026); MapLibre draws loaded parent tiles meanwhile,
so a zoom in keeps the relief. The selected project terrain is drawn above these context layers, and
Sentinel stays above the rasters and below engineering layers. Selecting **Basemap** in the
terrain display list disables both relief backgrounds.

**Show nearby active FSR records (1 km)** is off by default. On load/download it queries each
box's buffered local area, merges overlapping query windows and deduplicates source road IDs.
It never queries the huge envelope between scattered boxes. FTEN active FSR tenure records are
review context, not proof of a built or usable road. Refreshing preserves user road judgements.
A failed area says records were not read, rather than reporting no FSRs.

## LidarBC: download, then load back

**Source → LidarBC · download, then load** lists the LidarBC bare-earth DEM tiles under the chosen
area (one block, road or the map view): 1:2,500 tiles first, then the older 1:20,000 sheets, newest
first, read live from the LidarBC tile index (`lidarBcDem.ts`, layers 5 and 6 of
`LiDAR_BC_S3_Public`). The files sit on the NRS object store, which sends no CORS headers, so the page
can link to them but never read them: each tile is a plain link, the reader downloads it, then picks
the files with **Load downloaded files…**. Sizes shown are the product's median from the
`docs/research/bc-lidar-portal.md` survey; the index carries none.

The files are read back through `Blob` slices (`localDemWindow.ts`), so only the strips the area
crosses are read: a 618 MB 1:20,000 sheet is fine. The window is the area's own bounding box,
widened by the buffer, in the files' projection (UTM, NAD83(CSRS)); the NRCan box drawn in
Canada-wide LCC comes out turned in UTM and needs a rectangle up to 2.7× larger, so it is not
reused. Cells stay native unless **Cell size** asks for 2–4 m, each the mean of its known source
cells, which a long or diagonal road needs to fit the road terrain's cell limit (the reference road with a
100 m buffer is about 5 million 1 m cells); the terrain's name and record say so. Several tiles of one acquisition join on their shared grid, the first file
wins where two overlap, and missing cells stay missing. The DEMs carry no vertical key; LidarBC states
CGVD2013 for them, and the terrain's vertical reference says so. The preparation record identifies
each file by a SHA-256 of its name, size and modified time, not its bytes, which would hold the
whole file in memory.

A listed tile is a footprint, not coverage. Under the reference block's roads (November 2026) the index lists
sheet `093i003` (NDMP Floodplains 2019), but the sheet has elevations only in its south-west corner;
the roads have no public LiDAR (no 1:2,500 tiles, no point-cloud tiles, no HRDEM). A load reports the
share of the area with elevations and names any file that had none there; a load with no elevations
at all is refused and the terrain is unchanged.

Before anything is downloaded, each listed tile also says whether it can hold elevations under the
area (`lidarBcDemEvidence.ts`, loaded with the list): the LiDAR coverage page's check
(`src/lib/lidar/lidarBcAreaCoverage.ts`), which sets each DEM against its own survey's point-cloud
tiles. A DEM holds no elevations where its survey published no points, so a sheet whose survey has
no point-cloud tile under the area reads _Likely empty here_ and is listed last; one partly under them
reads _at most N%_. A survey with no point clouds in the index cannot be checked and says so. The check
is an upper bound and never stops a load; the load's own share stays the measurement.

Above the tiles the dialog states LidarBC's acquisition status for the area (`lidarBcStatus`, the
layer behind LidarBC's availability dashboard): planned, flown ("Actual Acquisition") or available,
by year. It is the only public sign of LiDAR flown but not yet published; the reference block's roads read
"Actual Acquisition (2024)" with no tiles. The owner names the service "Progress_Dummy_Data", so the
line is a lead to confirm with lidar@gov.bc.ca, never a promise, and a failed read says "not read"
without hiding the tiles.

### In PGMaps Desktop: download and load in one step

In the desktop app (`apps/desktop`) the dialog adds **Download and load**. The app's main process is
not a page, so the object store's missing CORS headers do not stop it: it downloads the tiles itself
into a cache in the app's data folder (`apps/desktop/src/lidar/LidarBcTileCache.ts`), one at a time,
with progress in the busy bar and a cancel that keeps tiles already finished. The page then reads
each tile by byte range from `pgmaps://lidarbc-cache/<key>.tif` and loads the area as above, so a
618 MB sheet still costs only the strips the area crosses. A tile already in the cache is not
downloaded again; past 20 GB the least recently used tiles are removed. **Local compute → Show /
Clear LidarBC tile cache** opens or empties it. The app fetches only URLs on the object store under
`/gdwuts/` ending `.tif` (`lidarBcTileUrl` in `src/lib/desktop/contract.ts`), and keeps a file only
if it starts as a TIFF does and is as long as the response said.

Which tiles: one acquisition, as one read joins (`lidarBcFetchPlan.ts`). The newest 1:2,500 survey
with tiles that can hold elevations here, else the newest 1:20,000 sheets; tiles the area check
finds likely empty are left out, and the dialog says how many. The record names each tile by the
SHA-256 of its URL. The tile list and its links stay below the button, and **Load downloaded files…**
still loads any file the reader chose.

What the 1 m DEM is for, as the dialog says: it places the road's stream crossings and the flow
paths under the trees. Drainage measures each crossing's whole catchment on the regional DEM
([Drainage](drainage.md#whole-catchments-at-the-crossings)), and a stream's width comes from crews'
measurements ([Provincial stream data](provincial-stream-data.md#measured-widths-and-the-class-they-give)):
round Prince George, the LiDAR network with FWA found 84% of known crossings, but a width read from
1 m LiDAR gave the crew's class for 8% of channels
([research note](../research/lidar-water-features-2026-12-16.md)).

Checked in the real app (December 2026): at Prince George two 1:2,500 tiles (13 MB) downloaded and
loaded a block with 100% coverage in about 6 s.

## BC CDED: download, then load back

**Source → BC CDED** is for where no LiDAR is published. CDED is BC's terrain from TRIM air photos:
posts every 0.75 arc-seconds, about 14 m east–west by 23 m north–south at 54° N. It is no finer than
the regional terrain and does not resolve a road bench; it is an independent survey, so it is a second
opinion on a hillside. The dialog names the half-sheets under the area from the NTS grid
(`cdedTilesFor`, no index is queried) and links them on `pub.data.gov.bc.ca`, which sends no CORS
headers; the reader downloads the zips (about 2 MB each) and picks them as they are. `cdedDem.ts`
unzips, parses the USGS-format ASCII DEM and keeps the posts around the area at their own spacing as a
WGS84 terrain, voids kept. Heights are stated as CGVD28 by the product specification; the files'
header datum code is kept in the preparation record and the claim is unverified for these files. A
link can be dead where BC publishes no file. Findings behind this:
`docs/research/bc-road-terrain-sources-2026-11-12.md`.

## Google GEM-15: loads directly

**Source → Google GEM-15 (15 m, experimental)** reads Google's GEM-15 v1.1 bare-earth **DTM**
straight into the project (`gem15Dem.ts`), for anywhere no LiDAR is published. GEM-15 is a
near-global 15 m elevation model made from sub-metre optical stereo satellite imagery (mostly
2022–2024), with the bare earth estimated by a machine-learning model (Sentinel-1, NISAR, GEDI and
the imagery as inputs). Its producer marks it experimental and under review, and lists seams where
imagery dates meet, errors under dense forest, and regional offsets from airborne LiDAR. So it is
screening terrain like CDED, not ground to build from; the dialog and the load notice say so, and
the terrain's 15 m cells are what Review's terrain rows judge.

It is published as one cloud-optimized GeoTIFF per 1° × 1° cell, in the cell's WGS84 UTM zone
(EPSG:326xx), on Google Cloud Storage
(`storage.googleapis.com/climate-and-sustainability/gem-15_v1.1.0`), which answers byte ranges
and sends CORS `*` (checked 7 December 2026). The cells under the area are named from the grid as
the static STAC catalogue names them (`gem15Cell`: `{group}/w{west}s{south}`, a negative edge
written `m`, e.g. `p50_m130/wm123s53` for 123–122° W, 53–54° N), and each cell's `dtm/zall/mosaic.tif`
is opened through the shared raster opener (`rasterDeps`), which answers a cell with no file as
missing. The window is read by `readLocalDemWindow`, as LidarBC files are, at the native 15 m
cells: nothing resampled, NaN (water with a 9 m buffer, snow and ice, salt pans) kept missing.
One road terrain has one grid, so where the area's cells lie in two UTM zones only the zone of the
area's centre is read and the others are named in the notice. Heights are on EGM2008
(EPSG:3855), as Google states, and the terrain's vertical reference says so; they are not shifted
to CGVD2013. The preparation record names each cell's file by a SHA-256 of its URL and carries the
credit: "This dataset is produced by Google", CC BY 4.0. The DSM and its percentile bands are not
read: road grades need bare earth.

Sources: [GEM-15 v1.1 in the Earth Engine catalogue](https://developers.google.com/earth-engine/datasets/catalog/projects_climate-and-sustainability_assets_gem-15_v1_1),
[its STAC catalogue](https://storage.googleapis.com/climate-and-sustainability/gem-15_v1.1.0/stac/catalog.json),
Batchu et al. (2026), doi:10.31223/X55N75.

## Your own large DEM

**Import your own terrain** (and _Add GeoTIFFs to ground mosaic_) reads a bare-earth GeoTIFF whole
when it holds at most 4,194,304 cells and 64 MB. A larger file, such as a 5 × 5 km cut-out at 1 m or a
whole operating area, is read by window instead (`ownDem.ts`, `ownDemImport.ts`), through the same
`Blob`-slice reader as LidarBC (`readLocalDemWindow`), so only the rows the window crosses are read
and nothing else of the file is held in memory.

- **What is asked.** The import asks the part to read and its cells, with the vertical datum when the
  file names none: _Under the roads_ (the open project's roads with their section reach and 300 m),
  _Around the map view_, _Around the middle of the file_, or _The whole file_; at the file's own cells or
  2, 3 or 4 times them, each the mean of the file's cells under it, as Load 1 m DEM reads them. A piece
  is the largest square the cell limit allows (2,048 cells across), moved inside the file where it would
  run off it. The dialog says what each choice reads, and refuses one past the limit. It starts on the
  roads, else the view, else the whole file at 1 or 2 m, else the middle of the file.
- **What is recorded.** The terrain embeds only the window, as every terrain does, and names the file
  it came from (`TerrainMetadata.ownDem`): its name, size, CRS, cell, extent, the cells read and a
  fingerprint, the SHA-256 of its size and its first and last 1 MiB (the header and tile index). The
  whole file is not hashed: that would hold a 1 GB file in memory. A project file opens anywhere
  without the file.
- **Kept in this browser.** The file is kept as a `Blob` in the `pgmaps-forestry-roads-dems-v1`
  database (`ownDemStore.ts`), listed under **Offline and storage** as _Your own terrain files_. The
  browser keeps a stored `Blob` on disk and reads its slices on demand. It is removed with the last
  project that names it. If the browser will not keep it (storage full, a private window), the terrain
  read stands and the notice says so.
- **Following the road.** When a road runs past the window (`roadsPastGrid`, the contour fill's rule),
  the next window is read from the kept file at the same cells: the window and the roads together,
  snapped to the file's grid from its corner so every cell lines up with the one read before; if that
  passes the cell limit, the roads with as much ground round them as the limit allows, the ground
  farthest from them let go and the notice saying so; if the roads alone
  pass it, refused with their size (`ownDemExtension`). It happens once for each set of roads, as one
  undo step, _Read more of …_; Undo stays undone. A terrain changed since it was read (pads, a mosaic,
  road surfaces) is never read over: its checksum no longer matches the one recorded.
- **Without the file.** Review's terrain row offers _Read more of …_ while the road has gaps. Where this
  browser does not hold the file it asks for it, and takes it only when its size and fingerprint match.
- **A desktop build.** The terrain names the file the same way; a desktop build would keep its path
  rather than a copy, and only `readKeptOwnDem` would change.

This is a step towards a terrain read in tiles on demand (the approach of Cesium's terrain tiles or
Civil 3D's data clip boundaries); every analysis still reads one grid.

## Ground the road reads

The Layers pane's **Terrain** group says which ground the roads are analysed on (`RoadProject.ground`,
`groundLayers.ts`, `GroundSourcesField.tsx`): **the terrain**, **the regional DEM**, or both. With both,
**Where both have ground** chooses between **the finer cells** (the usual choice: a 1 m terrain first,
the regional DEM where it has no cells) and **the one listed first**, with each row's arrows setting the
order. Each row shows its cell size and, with both read, its place in the reading order.

- **One point, one layer.** Every point a section, the profile, a quantity or a route search reads is
  read from the first layer that has ground there (`groundSource`). The layers are never merged into
  one grid and nothing here changes the terrain; that is what Review's **Fill from the regional DEM**
  does for a contour terrain, by baking the fill into its grid.
- **Absent is as before.** A project with no choice stored reads its terrain alone, through the
  terrain's own source object, so every figure and every analysis cache is unchanged; turning the
  regional DEM off again removes the choice from the project (`storedGround`).
- **The regional DEM is loaded for the session**, round the roads, `REGIONAL_GROUND_MARGIN_M` past
  them for sections and 1.5 km wider so a few edits do not load it again (`useRegionalGround.ts`), and
  again when a road goes past it. It is the Terrarium DEM at zoom 12, about 20 m cells in BC, from mixed
  sources with an unverified vertical datum: expect a step of a metre or two where it meets the terrain.
  While it loads, the roads read the terrain alone; a load past the loader's 64 tiles is said in the pane.
- **Said where it is used.** The profile dots the stretches whose centreline ground comes from the
  regional DEM and keys them; Review's terrain row reads _too coarse for earthworks where N% of the road
  reads the regional DEM_, judged like a contour fill. Both find the stretches from the terrain's own
  source (`groundStretches`: a station the terrain has no ground for, whose ground is known, read the
  regional DEM), so Review, the report and the profile agree without the regional DEM at hand.
- **The step at a join is shown, never smoothed.** At each place the ground passes between the terrain
  and the regional DEM the profile draws a dashed line with the step between them there
  (`groundJoins`, read at the terrain's last station). On the Saxton test file the regional DEM sat
  5.9 m below the LiDAR at the file's edge, and between 8.8 m below and 5.8 m above it along the road
  (median 2.4 m below). Neither surface is moved to meet the other, as for the contour fill; until a
  profile is designed the formation follows the ground, so Review's grade row reads the step as a grade.
- **Not offered** beside the regional DEM itself, the synthetic training terrain or a project on the
  flat plane (`regionalGroundUnavailable`). Block sheets and road tracing read the terrain alone.
- **With your own large DEM**, the finer cells still come first: a road past the window reads more of
  the file, and the regional DEM answers only where neither has ground.

## Limits and budgets

| Limit                           | Value                     | Enforcing constant/code                                 | When exceeded                                                                     |
| ------------------------------- | ------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Native cells per box            | 4,194,304                 | `terrain.ts` `MAX_ROAD_RASTER_CELLS` / `detailWindow`   | Larger feature envelopes split into bounded native tiles                          |
| Boxes per download              | 64                        | `hrdem.ts` `HRDEM_MAX_DOWNLOAD_BOXES`                   | Boxes are cut into batches (`demDownloadBatches`); the dialog starts on the first |
| Native cells per download       | 32 million                | `HRDEM_MAX_DOWNLOAD_CELLS`                              | As above; or omit boxes or reduce the buffer                                      |
| Buffer                          | 0–2,000 m                 | `detailWindow`                                          | Invalid input refused; UI offers 0–1,000 m                                        |
| Mosaic items per box            | 4                         | `HRDEM_MAX_ITEMS`                                       | Refused, with no unbounded pagination                                             |
| Time per box                    | 90 s                      | `HRDEM_TIMEOUT_MS`                                      | Aborted and recorded as unread                                                    |
| Individual byte response        | 32 MiB                    | `HRDEM_MAX_RANGE_BYTES` / `RangeClient`                 | Refused; whole-file HTTP 200 also refused                                         |
| Byte transfer per mosaic/window | 64 MiB                    | `RangeClient`                                           | Refused; choose a smaller box                                                     |
| Range requests at once          | 4                         | `RangeClient` read queue                                | Further ranges queue                                                              |
| Open mosaics in a batch         | 2                         | `readHrdemWindow` session cache                         | Older handles released                                                            |
| Native boxes at once            | 1                         | `downloadHrdemBoxes`                                    | Reads sequentially and can be cancelled                                           |
| FSR queries at once             | 2                         | `detailFsr.ts` `loadDetailFsrs`                         | Further local windows queue                                                       |
| LidarBC tiles listed per area   | 60                        | `lidarBcDem.ts` `LIDAR_BC_MAX_TILES`                    | List is cut and says so; choose a smaller area                                    |
| LidarBC files read at once      | 12                        | `localDemWindow.ts` `LOCAL_DEM_MAX_FILES`               | Refused; load fewer files                                                         |
| LidarBC cells read back         | 4,194,304                 | `MAX_ROAD_RASTER_CELLS` / `readLocalDemWindow`          | Refused, naming the cell size that fits; pick one road or a smaller buffer        |
| LidarBC cell size               | 1–4 × the file's cell     | `LOCAL_DEM_MAX_CELL_FACTOR`                             | Refused                                                                           |
| LidarBC tiles per desktop load  | 12                        | `contract.ts` `LIDAR_BC_FETCH_MAX_TILES`                | The plan takes the first 12 of the acquisition                                    |
| LidarBC tile size (desktop)     | 2 GiB                     | `LIDAR_BC_MAX_TILE_BYTES`                               | Download refused and its partial file removed                                     |
| LidarBC tile cache (desktop)    | 20 GB                     | `LidarBcTileCache.ts` `LIDAR_BC_CACHE_BUDGET_BYTES`     | Least recently used tiles removed, never the current request's                    |
| GEM-15 cells per area           | 4                         | `gem15Dem.ts` `GEM15_MAX_CELLS`                         | Refused before any read; pick one road or a smaller buffer                        |
| GEM-15 cells read back          | 4,194,304                 | `MAX_ROAD_RASTER_CELLS` / `readLocalDemWindow`          | Refused; pick one road or a smaller buffer                                        |
| Coverage check sample           | 32 × 32 points            | `demAvailability.ts` `DEM_CHECK_SAMPLES`                | Shares are counted to about 0.1%; loading reports the share read                  |
| NRCan projects per check        | 12                        | `DEM_CHECK_MAX_PROJECTS`                                | Share left _Not checked_                                                          |
| GEM-15 overview pixels per file | 262,144                   | `DEM_CHECK_MAX_PIXELS`                                  | A coarser overview is read; past the coarsest, the file is not counted            |
| Delay before the checks         | 350 ms                    | `DetailAreaDialog.tsx` `CHECK_DELAY_MS`                 | Checks start once the area stays put; a change cancels them                       |
| Share that covers an area       | 95%                       | `demSources.ts` `DEM_FULL_SHARE`                        | Below it a source reads _Partial_                                                 |
| Share taken as nothing          | 2%                        | `DEM_MIN_SHARE`                                         | Reads _Not here_                                                                  |
| Partial 1 m LiDAR still best    | 50%                       | `DEM_PARTIAL_LIDAR_SHARE`                               | Below it, GEM-15's full 15 m terrain is recommended instead                       |
| Own GeoTIFF read whole          | 4,194,304 cells and 64 MB | `ownDem.ts` `readsByWindow`, `OWN_DEM_WHOLE_READ_BYTES` | Read by window; the import asks the part and its cells                            |
| Own GeoTIFF window              | 4,194,304 cells           | `ownDemPlan` / `MAX_ROAD_RASTER_CELLS`                  | Refused in the dialog, naming the size and cells; choose coarser cells or a piece |
| Own GeoTIFF cell size           | 1–4 × the file's cell     | `OWN_DEM_MAX_CELL_FACTOR`                               | Not offered                                                                       |
| Ground read past a road         | section reach + 300 m     | `OWN_DEM_FOLLOW_MARGIN_M`                               | —                                                                                 |
| Own GeoTIFF rows read at once   | 4,194,304 cells           | `localDemWindow.ts` `LOCAL_DEM_STRIP_CELLS`             | Read in strips of rows                                                            |
| Own GeoTIFF fingerprint         | 1 MiB from each end       | `OWN_DEM_FINGERPRINT_BYTES`                             | —                                                                                 |
| Kept file grace before pruning  | 24 h                      | `ownDemStore.ts` `OWN_DEM_PRUNE_GRACE_MS`               | Kept until a project delete finds no project naming it                            |
| Regional ground past the roads  | 300 m                     | `groundLayers.ts` `REGIONAL_GROUND_MARGIN_M`            | Loaded again, wider, when a road goes past it                                     |
| Regional ground load margin     | 1,500 m                   | `useRegionalGround.ts` `REGIONAL_LOAD_MARGIN_M`         | Past 64 tiles, the roads' own box with 300 m is loaded instead                    |
| Regional DEM tiles per load     | 64                        | `terrain.ts` `REGIONAL_MAX_TILES`                       | The pane says the roads span more than one load                                   |

Provider requests do not poll or automatically retry failures. Large native loads and downloads
require the explicit action in the review dialog. The geometry and budgets are covered by unit
tests; the folder/import/profile and native-loader flows have browser regression coverage.

Sources: [NRCan CanElevation access documentation](https://nrcan.github.io/CanElevation/stac-dem-mosaics/),
[HRDEM mosaic metadata](https://open.canada.ca/data/en/dataset/0fe65119-e96e-4a57-8bfe-9d9245fba06b).
