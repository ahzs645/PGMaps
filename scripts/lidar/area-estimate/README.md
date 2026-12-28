# How long an area's canopy height model takes

The figures and charts in the proposal to FAIB (_Faster LiDAR canopy products for BC_, December 2026),
made so they can be run again for another area or changed.

## The estimate

```bash
pip install geopandas pyogrio
python3 -I scripts/lidar/area-estimate/area_estimate.py AREA.shp OUT_DIR \
    --faib-index FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX_<date>.shp
```

- **The area** is any polygon file GDAL opens. A shapefile shared without its `.shx` still reads.
  `province` in its place reads every file in LidarBC's index instead (attributes only, no
  polygons): about 144,000 sheets, some 40 minutes with `--workers 32`. A file whose header cannot be
  read is left out, counted in `files_unread` and listed in `unread.txt`, never guessed.
- **The tiles** are LidarBC's point-cloud files touching any polygon, newest flight per 1:2,500
  sheet. Each file's size and point count come from its length and its LAS header (375 bytes by
  range request), so nothing is downloaded in full.
- **FAIB's status** comes from its _Provincial Lidar Forest Information Product Index_, which is on
  `nrs.objectstore.gov.bc.ca/sihgte/` as a ZIP. Only `map_tile` and `status` are read; the index also
  names staff, and those fields are never read or kept. Without `--faib-index` the status columns and
  `chart_rows.json` are left out.
- **Time** is `RATES` (seconds per million returns, measured on the tiles and machines named in the
  script) times the area's returns. `EDGE_FACTOR` is the extra read of tile borders when edges are
  joined. Change a rate only from a new measured run, and the research note with it
  (`docs/research/lidar-chm-methods-and-sources-2026-12-03.md`, **How fast**).

Outputs, in `OUT_DIR`:

| File              | What it holds                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `summary.json`    | Every figure the proposal quotes: area, sheets, TB, returns, hours by approach and by number of GPUs, by year, by FAIB status |
| `tiles.csv`       | One row per sheet: file, year, URL, bytes, points, share inside the area, FAIB status                                         |
| `chart_rows.json` | The rows `charts/area-returns-by-year.widget.tsx` draws                                                                       |

Keep `OUT_DIR` and the area file outside the repository when the area is someone else's (an
operating area, a licensee's blocks): only the method lives here.

For the BCTS Prince George operating areas (3 December 2026): 64 polygons, 747,521 ha, 2,903 sheets,
1.40 TB, 228.8 billion returns; 64 h on one T4 GPU, 83 h with edges joined.

## The charts

`charts/*.widget.tsx` are the docs' charts exactly as published: Claude Docs widget
modules, not app code (nothing in the build, lint or type check reads `scripts/`). To change one, edit
the file and paste it as the widget's code. Each draws from its `data` rows, so new figures need only
new rows:

- `chm-speed-by-library.widget.tsx`: seconds for one tile by library, from `RATES`.
- `area-returns-by-year.widget.tsx`: billions of returns by year flown, split by FAIB status, from
  `chart_rows.json`. Its title and bottom note name the area; change them with the rows.
- `tier-time-per-tile.widget.tsx`: each tier in GPU-minutes a tile and as a multiple of the CHM
  run, with the time for the area, BC's unfinished tiles and all BC land tiles on 1, 8 and 32 GPUs.
  New hours, tile counts or GPU counts are new rows.
- `lefi-processing-plan.widget.tsx`: the processing diagram (one pass per tile, what is aggregation
  and what is calculation, external inputs, arrow width as effort). A diagram, not a chart: its
  boxes and figures are typed, so change them in the file.

## Checking the browser tool

`../tile-chm-check/` holds the scripts that tested _Canopy from your tiles_ (`/dev/lidar/tiles/`) in
headless Chrome against lidR (`docs/lidar-tile-chm.md`, **Speed**):

| Script            | What it does                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `folder-run.cjs`  | Runs the page on a folder through a stand-in folder handle, pulls the outputs back, reloads and checks resume |
| `memory-run.cjs`  | The same with no folder picker (other browsers): file input and downloads                                     |
| `node-run.mts`    | One tile's CHM in Node, alone, for comparison                                                                 |
| `compare-tif.mjs` | A page GeoTIFF against lidR's `p2r_1m` and against `node-run.mts`                                             |
| `seams.mjs`       | Cells two tiles share, joined and alone                                                                       |

Start the dev server (`npm run dev`) and set `PGMAPS_URL` if it is not on port 5173. Tiles stay
outside the repository.
