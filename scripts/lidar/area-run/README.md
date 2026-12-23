# An area's 1 m DEM, slope and canopy height on Colab

Makes FAIB's per-tile rasters for every LidarBC tile under an area on a Colab GPU, then joins them
into whole-area rasters on a Colab CPU, all through the [Colab CLI](https://github.com/googlecolab/google-colab-cli).
The LAZ is downloaded by the VMs only, and with `--drive` the rasters go to Google Drive: the machine
that starts the run keeps only timings and small previews.

**The whole pathway, with commands and what the Eaglet run taught us, is
[`docs/lidar-area-run.md`](../../../docs/lidar-area-run.md).**

```bash
pip install google-colab-cli && colab sessions        # once: sign in
python3 -I scripts/lidar/area-estimate/area_estimate.py AREA.shp OUT     # the tile list, OUT/tiles.csv
python3 scripts/lidar/area-run/run_area_on_colab.py OUT/tiles.csv OUT/run --gpu L4 --name area --drive area-lidar
python3 scripts/lidar/area-run/run_mosaic_on_colab.py AREA.shp area-lidar OUT --name area
python3 scripts/lidar/area-run/area_report.py AREA.shp OUT --name area --folder area-lidar
```

| File | Runs on | Does |
| --- | --- | --- |
| `run_area_on_colab.py` | the starting machine | starts the GPU VMs, splits the tiles between them, follows the jobs, brings back each tile's timings (and rasters without `--drive`) |
| `area_job.py` | each GPU VM | checks download sizes, reads tiles once, saves borders and resumes. Defaults to three fetchers and four ahead. The corrected run used `--fetchers 8 --ahead 12` |
| `edges.py` | each GPU VM | which tiles touch, and the ground returns each lends its neighbours (20 m) so the ground models meet |
| `tile_products.py` | each GPU VM | one tile: ground TIN, heights, the three rasters (needs `../chm-compare/engine_gpu.py`) |
| `run_mosaic_on_colab.py` | the starting machine | starts a high-memory CPU VM, runs `mosaic.py` on it, brings back the previews, keeps the run's inputs on Drive, stops the VM, draws the pictures |
| `mosaic.py` | a high-memory CPU VM | joins the tiles into the area's DEM, slope classes, CHM, CHM classes and hillshade, with QGIS styles, hectares by class, 8 m previews and the median tile's 1 m crops |
| `test_edges.py` | anywhere | checks the borders and the job's order without a GPU: `python3 -m unittest scripts/lidar/area-run/test_edges.py` |
| `area_pictures.py` | anywhere | draws the area's pictures and the median tile's from the previews |
| `area_report.py`, `area_report.html` | anywhere | the results page, every figure read from the run's files |
| `compare_mosaics.py` | mosaic VM | measures changes in aligned DEM and CHM windows inside the area and over the full grid |
| `tile_release.py` | private workspace with mounted folders | inspects native rasters and neighbours, archives, previews and publishes existing files, verifies checksums and provider IDs |
| `verify-report.mjs` | machine with project dependencies | opens a standalone release report offline, verifies the tile index and decodes eight embedded images |

Per tile, in the tile's own CRS on whole metres, heights to the centimetre:

| Raster | What it is |
| --- | --- |
| `<tile>_chm_1m.tif` | FAIB's CHM (v4.0 §5, band 2): noise and withheld returns dropped, heights above a ground TIN, ≤ 80 m, highest per 1 m cell |
| `<tile>_bem_1m.tif` | FAIB's bare earth (band 1): the same ground TIN (class 2, with the neighbours' ground within 20 m) read at each 1 m cell centre |
| `<tile>_slope_pct_1m.tif` | Horn's slope of the tile's bare earth, percent; its outermost cells are one-sided (the mosaic's slope is not) |

- **One GPU a VM.** Colab gives each VM one GPU (`--gpu T4|L4|G4|A100|H100`, as your plan allows);
  `--vms N` runs N VMs at once and splits the tiles between them by returns. A VM the plan refuses
  is reported and its tiles go to the others.
- **Resuming.** Run the same command again: tiles already made are not sent, a VM still running is
  followed rather than started twice, and a VM's job skips tiles it already made.
- **Tile edges.** A tile waits for all its neighbours, so its ground is built from both sides of
  every edge. The borders stay in the output folder (`borders/`, a few MB a tile) for a resumed run or
  another VM. `<tile>.json` lists the tile's `neighbours` and any that could not be read
  (`neighbours_missing`). `mosaic.py` warns of those and of tiles made before this. For a correction
  use new private results and Drive folders. Never clear completion records from the live delivery.
- **Timings.** Each tile's `<tile>.json` holds its read, ground, raster and write seconds and the
  download time; `vm.json` the VM's GPU, CPUs and memory.

Keep the area's polygons, tile list, results and pictures outside the repository when the area is
someone else's.

The [dense-tile benchmark](hybrid/README.md) tests selective Rust decoding with GPU triangulation and compares both surfaces and slope with the CPU engine.

For a release, follow [archive, verification and rollback](../../../docs/lidar-area-run.md#publish-corrected-tiles-and-preserve-links).
Run the synthetic suite in this directory with Python, NumPy, SciPy, pyproj, rasterio,
`laspy[lazrs]` and Rust installed. Two additional CRS label checks use GDAL's Python bindings.

```bash
python3 -m unittest -v test_edges test_mosaic_crs hybrid.test_hybrid test_tile_release
```
