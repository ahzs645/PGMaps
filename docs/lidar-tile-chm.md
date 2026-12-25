# Canopy from your tiles

`/dev/lidar/tiles/` (_Canopy from your tiles_, `src/pages/dev-lidar/tileChm/`) makes a 1 m canopy
height model of each LidarBC point cloud tile in a folder, in the browser, one tile at a time. The
person downloads the tiles (from LidarBC, or through _BC coverage_), chooses the folder, and the page
writes a GeoTIFF for each tile and a VRT mosaicking them.

LidarBC's object store answers byte ranges but sends no CORS headers, so a page cannot read its tiles
itself: the person downloads them, and PGMaps never proxies them.

## The method

FAIB's canopy height model as lidR runs it (`scripts/lidar/chm-compare/chm_lidr.R`, `p2r_1m`), in
`src/lib/lidar/tileChm.ts`:

1. Withheld returns and classes 7 and 18 are dropped.
2. The ground returns (classes 2 and 9) are triangulated (delaunator, in coordinates relative to the
   tile's corner). Returns at the same position keep the lowest.
3. Each kept return takes its height above the triangle under it. A return outside the triangulation
   takes lidR's `tin()` extrapolation, `knnidw(3, 1, 50)`: the inverse-distance mean of the three
   nearest ground returns within 50 m, else the nearest ground return. The height is rounded to the
   file's z scale, as lidR writes it.
4. Heights above 80 m are dropped; each 1 m cell takes its highest return; a cell below 0 reads 0.
   The grid is the file's extent on whole metres; a return on a cell's edge goes to the cell east of
   it and south of it, as lidR places it.

The file is decoded twice, chunk by chunk through laz-perf's `ChunkDecoder`, and never held whole: the
first pass keeps ground returns, the second makes heights and keeps one value a cell. Change
`CHM_METHOD` (`tileChmFolder.ts`) when the result changes, so finished tiles are made again.

### Checked against lidR

The Albreda tile (LidarBC 083D047 2.3.4, 2020, 28.1 million returns) against lidR 4.3.3's `p2r_1m`
from the research note's third round (`docs/research/lidar-chm-methods-and-sources-2026-12-03.md`):

| Cells                        | Count     |
| ---------------------------- | --------- |
| Holding a height in both     | 1,431,484 |
| Empty in both                | 760,278   |
| Holding a height in one only | 0         |
| Equal                        | 1,427,888 |
| Within 1 cm                  | 1,428,059 |
| Within 10 cm                 | 1,428,718 |
| Mean absolute difference     | 2.6 mm    |

Of the 3,425 cells more than 1 cm apart, 3,055 lie within 50 m of the edge of the survey's returns,
where lidR's 200 m chunks with 20 m buffers triangulate different ground from one triangulation of
the whole tile; most of the rest lie on lidR's chunk lines.

## A folder of tiles

`src/lib/lidar/tileChmFolder.ts` decides what a folder holds and what a run does:

- **Tiles** are the LAS and LAZ files at the top of the folder (not COPC), read by their headers. A
  file naming no CRS is left out and listed.
- **Surveys.** Tiles share ground and a mosaic only with tiles of the same CRS and LidarBC year (from
  the file name), so two flights over one place stay apart.
- **Edges.** With _Join the ground over shared edges_ on, each tile's ground model takes its
  neighbours' ground returns within `CHM_NEIGHBOUR_BUFFER_M` (20 m) of its extent, the buffer the
  research note found within 3 cm of a whole-area run. A run first reads, once a tile, the ground each
  tile lends its neighbours (`*_edges_<hash>.bin`, named for the file and the boxes so a changed file
  or a new neighbour reads it again), then makes the tiles. This costs one more pass of each tile.
- **Outputs**, in `chm-1m/` inside the folder: `<tile>_chm1m.tif` (Float32, 256-cell tiles, Deflate
  with the floating-point predictor, NaN for no data, the tile's own CRS; `chmGeoTiff.ts`),
  `<tile>_chm1m.json` (the record: method, source file, neighbours used, counts, time),
  `<tile>_chm1m_preview.png` (the map's picture) and one `chm1m_<crs>_<year>.vrt` a survey.
- **Resume.** The record is written last. A tile whose record names the same method, file size and
  date, and neighbours, and whose GeoTIFF is there, is not made again.
- **The mosaic.** Tiles' grids sit on whole metres in one CRS, so the VRT places each at a whole-cell
  offset. A cell on the line between two tiles is filled from one tile's returns, not both.

- **A web page to send.** The map's _Save as a web page…_ takes the models themselves, joined where they share a CRS and
  whole-metre grid, read from the folder only for the part that is saved ([saving a map](map-html.md)).

### Browsers

- **Chrome and Edge** (`showDirectoryPicker`): the outputs go into the folder, and a later visit
  carries on. Nothing is kept in the browser's own storage.
- **Other browsers** read the folder through a file input: the outputs are kept for the visit and
  downloaded from the tile list and the mosaic section.

### Limits

| Limit               | Value                 | Constant                 |
| ------------------- | --------------------- | ------------------------ |
| Cell                | 1 m                   | `CHM_CELL_M`             |
| Highest height kept | 80 m                  | `CHM_MAX_HEIGHT_M`       |
| Neighbours' ground  | 20 m past the extent  | `CHM_NEIGHBOUR_BUFFER_M` |
| Extrapolation       | 3 returns within 50 m | `CHM_EXTRAPOLATE`        |
| Tiles at once       | 1 to 4 workers        | `MAX_WORKERS`            |
| Map picture         | 512 cells a side      | `PREVIEW_MAX`            |

Each worker holds one tile's ground model: about half a gigabyte for the Albreda tile (4.2 million
ground returns, 8.3 million triangles).

## Speed

Headless Chrome (Playwright's Chromium) on a cloud container with 4 vCPUs of an Intel Xeon at 2.1 GHz
and 15 GB, one tile at a time (the page's default below 8 cores), three neighbouring 2020 tiles of
LidarBC 083D047 (107.4 million returns, 439 MB of LAZ), with _Join the ground over shared edges_ on:

| Tile      | Returns | Ground pass | Triangulation | Heights | Made in |
| --------- | ------- | ----------- | ------------- | ------- | ------- |
| 2.3.2     | 30.0 M  | 20 s        | 7 s           | 37 s    | 65 s    |
| 2.3.4     | 28.1 M  | 20 s        | 5 s           | 33 s    | 58 s    |
| 2.4.3     | 49.2 M  | 35 s        | 13 s          | 65 s    | 114 s   |
| Edges     |         |             |               |         | 70 s    |
| **Total** | 107.4 M |             |               |         | 318 s   |

About 2.3 s a million returns for a tile, and 3 s a million with the edge pass. Node runs the same
code in the same time (64 s and 106 s for 2.3.2 and 2.4.3 alone), at 0.85 to 0.93 GB resident; a
LidarBC tile of 30 to 50 million returns takes one to two minutes on a machine of this class.

What the run checked:

- **The page's file is the method's.** Without neighbours, the GeoTIFF the page wrote equals a Node
  run of the same tile in every cell (2.3.2 through _Read a folder only_ and its download).
- **Joining the edges.** On 2.3.4, joining its neighbours' ground changed 4,209 cells, 3,776 of them
  within 20 m of the tile's edge and all but one within 50 m; every other cell is unchanged. (lidR's
  reference ran on the tile alone, so these cells move away from it.)
- **The mosaic.** GDAL (rasterio) reads each GeoTIFF and the VRT in EPSG:2955 on the tiles' own
  cells; the VRT equals each tile where that tile holds a value, and holds 1,913 fewer filled cells
  than the three tiles together, the cells on the lines between them.
- **Cells on the line.** Those 1,913 cells take each tile's part of the cell's returns, so the two
  tiles' heights there differ by 2 to 4 m on average, with or without the joined ground.
- **Resume.** After a reload and the same folder, the three tiles read _Made earlier_ and the run
  button _All made_, with nothing decoded.
