# New Graph Environment's STAC catalogues for PGMaps

Research date: 2026-12-20. Every figure below comes from requests made that day, unless it says otherwise. Built on it: `/dev/lidar/catalogue/` (`src/pages/dev-lidar/stacCatalogue/`), the STAC client in `src/lib/stac/` and `src/lib/lidar/stacCatalogue.ts`, and the UAV orthophoto layer in `src/lib/uavImagery/`.

## TL;DR

- **A browser can query `https://images.a11s.one` directly.** It is a stac-fastapi / pgstac API. It answers `Access-Control-Allow-Origin: *`, and its preflight allows `POST` with `Content-Type`. Checked with curl using a PGMaps `Origin` header, and from a real Chromium page on another origin (`http://127.0.0.1:42331`): three `POST /search` calls answered 200.
- **The files it points at are a mix.** LidarBC's DEM, DSM and LAZ files on `nrs.objectstore.gov.bc.ca` answer range requests (206) but send no CORS headers, and the preflight gets a 403, so they can only be links (as `docs/research/bc-lidar-portal.md` found). NRCan's COPC copies (`canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com`) and the UAV bucket (`imagery-uav-bc.s3.amazonaws.com`) both send `Access-Control-Allow-Origin: *`, allow the `Range` header and answer 206. A browser can stream them.
- **What it adds over PGMaps' LidarBC discovery** (the ArcGIS `LiDAR_BC_S3_Public` index): exact file sizes; point counts and LAS version/format; each DEM tile's share of valid cells (`raster:bands[0].statistics.valid_percent`) and its *data* footprint, not the sheet's square (flood-mapping strips show as partial); DSMs paired with their DEM item, so the index's broken `*_dsm.tif` links are not offered; the provincial 2 m Albers DEM mosaic; NRCan COPC copies that stream in the browser (for example every 093g/2019 Prince George floodplain tile); and 245 UAV images (orthophoto, DTM, DSM) from New Graph's fish-habitat flights.
- **It is not faster.** For the same bbox near Prince George, the ArcGIS index answered in 0.24 to 0.28 s and the STAC search in 0.55 to 0.60 s (curl, one run each). Both found the same 40 point-cloud tiles. In the browser, the catalogue search (both collections, in parallel) took 1.06 to 1.62 s over three runs. Keep ArcGIS for coverage and use STAC for the details.
- **UAV near Prince George:** Chilako River (ortho, DTM, DSM, 2024-10-05) is 17 km from downtown. Then Pedley Creek (61 km, 2026-09-13), Kenneth Creek (66 km), a tributary to Kerry Lake (85 km), a tributary to the Parsnip River (88 km) and Fern Creek (95 km). There are Nechako tributaries further west.
- **Licences:** all five repositories are MIT (New Graph Environment Ltd.). No code was ported: the client is written from the STAC API spec, so no NOTICE entry is needed. The data licences are separate: the catalogue records and the UAV imagery are CC BY 4.0 (New Graph Environment), LidarBC files are under the Open Government Licence – British Columbia, and NRCan COPC files are under the Open Government Licence – Canada. The airphoto collection (`stac-airphoto-bc`) is marked proprietary and is not used.

## The repositories

Each one was cloned with `git clone --depth 1` and read only. No scripts, R or installers were run.

| Repository | What it does | Licence | Language | Client-side? | Fits in PGMaps | Built here |
| --- | --- | --- | --- | --- | --- | --- |
| `stac_elevation_bc` | Builds `stac-elevation-bc`: one item per LidarBC DEM tile (102,460 items), with the DSM as a second asset where one exists (95,888), the data footprint as the geometry, `valid_percent`, `file:size` and `lidarbc:delivery`. It also builds the 2 m Albers mosaic items (`lidarbc:datetime_unknown`). | MIT | R + Python | Search: yes. Files: links only (no CORS on the NRS store; the files are not COGs) | LiDAR tools: the coverage page, and the road designer's acquisition list | Searched by `searchLidarCatalogue`; DEM, DSM, valid % and sizes on each delivery card |
| `stac_pointcloud_bc` | Builds `stac-pointcloud-bc`: one item per LAZ tile with `pc:count`, `las:version`, `las:point_format` and `file:size`. Where NRCan publishes one, it adds a `copc` asset whose point count it has checked against the LAZ. Its README reads only a window of points from the COPC copies, with range requests. | MIT (scripts); catalogue CC BY 4.0 | Python (README examples in R too) | Search: yes. COPC: streamable. LAZ: links only | LiDAR Import & data (streaming COPC), tree tools | Point clouds, points and COPC per delivery; a "Stream COPC in 3D" link into `/dev/lidar/data/?copc=…` |
| `stac_uav_bc` | Builds `stac-imagery-uav-bc` from New Graph's drone flights (OpenDroneMap output): an 8-bit RGBA orthophoto COG (about 5 cm, 512 px tiles, 5 overviews) and float32 DTM/DSM COGs (10 cm, nodata −9999), with the watershed group, stream name and region | MIT; imagery CC BY 4.0 | R | Yes: COGs over CORS with range reads | A map layer; stream and fish-habitat work | UAV panel (nearest flights, links) and orthophoto tiles through `pgmaps-uav://` |
| `stacs` | Registers a finished catalogue into pgstac and checks that the API serves exactly what was published (id sets both ways, body digests) | MIT | Python | No: it is server-side tooling | None directly. It explains why the catalogue can be trusted to match the files (it is verified by digest, not by count) | Nothing |
| `m1rr0r` | Mirrors New Graph's reports and workflows for sharing | MIT | HTML / R | n/a | None | Nothing |

## What was built

**`/dev/lidar/catalogue/`** ("LiDAR catalogue (STAC)" in the LiDAR tool library). You either search the map view (clipped round its centre to 0.25°, a block and its surroundings) or load a block file (the polygons are sent as `intersects`). The page lists every delivery that covers the area, newest first, with the 2 m mosaic last. Each delivery card shows:

- DEM tiles, grid and total size
- DSM count
- DEM tiles under 95 % valid cells
- LAZ count and size, and the point count
- COPC copies

Each card can draw its footprints on the map. It has a file list to download (`.txt`), and per tile a DEM, DSM or LAZ link plus "Stream COPC in 3D", which opens Import & data with the COPC URL filled in. `?area=w,s,e,n` reopens a search. The UAV panel lists the six nearest flights with "Go to" buttons and COG links, and shows the orthophotos as a tile layer with the flight outlines.

- `src/lib/stac/search.ts`: a generic STAC `POST /search` with paging. It follows `next` links: POST with a `body` (the token), `merge`, and GET. It caps items and pages, takes an abort signal, and raises typed errors.
- `src/lib/lidar/stacCatalogue.ts`: parses elevation and point-cloud items, takes flight dates from file names only when they agree with the delivery's year, groups items by delivery, and checks the area.
- `src/lib/uavImagery/`: the UAV catalogue (read once, 245 items, one request) and the tile protocol. The protocol reuses the Sentinel-2 warp (`tileReadWindow` and `warpTile` now take the native pixel size and an alpha band) and the COG reader (its error messages now name the source).
- `src/pages/dev-lidar/state/catalogue.ts`: Effect atoms (`readFamily` + `timedRead`), as the LiDAR tool's migration requires.

## Tests

- **Vitest:** 67 tests in 10 files pass. They cover the new STAC, catalogue, UAV, tile and state code, plus the Sentinel-2 tests touched by the shared warp, using small real responses trimmed into `src/lib/lidar/stacCatalogue.fixture.json` (about 14 KB, checked 2026-12-20).
- **Browser, against the live API.** In Chromium from a page on `127.0.0.1:42331`, `searchLidarCatalogue` over `-122.80,53.88,-122.70,53.95` found 3 deliveries:
  - 093/093g/2024: 42 DEM tiles with 42 DSMs (12 under 95 % valid), 40 LAZ, 14.7 GB, 2,386 million points, no COPC.
  - 093/093g/2019: 4 DEM sheets (1:20,000), 40 LAZ (9.2 GB) and 40 COPC copies.
  - The 2 m mosaic: 2 tiles.

  A wider area was refused with the "Zoom in" message. The UAV catalogue read 245 images in 83 flights. One z17 orthophoto tile over the Chilako flight took 2 range requests (206) and 1.3 s, and drew 64,509 of 65,536 pixels: river, gravel bar and autumn trees, checked by eye (`uav-tile-chilako-z17.png` in the scratchpad shots).
- **The page (Playwright, dev server, live API).** `/dev/lidar/catalogue/?area=…` showed "3 deliveries: 48 elevation and 80 point-cloud records.", with the cards 093/093g/2024, 093/093g/2019 and albers 2 m.
  - The 2019 card's "Stream COPC in 3D" opened `/dev/lidar/data/?copc=…` with the URL field filled in.
  - The nearest flights started with Chilako River (17 km).
  - "Go to Chilako River" drew the orthophoto inside its outline.
  - Requests: 3 to `images.a11s.one` and 20 to the UAV bucket, with no page errors.
  - I looked at the screenshots.

  The machine was heavily loaded by other work. Several page loads crashed the renderer, and so did loads of the existing `/dev/lidar/coverage/` page. Launch timeouts came on top of that, so the check passed on its fourth attempt, with `--disable-dev-shm-usage` and a 4 GB heap.
- **Map loading** (`scripts/map-loading/measure.mjs`, SwiftShader): zero frames without the UAV layer in the drag, zoom-in and zoom-out phases, and when zooming in and out over the flight. The figures are in `docs/map-layer-loading.md`.
- **`npm run check:changed -- --base origin/main`:** eslint, prettier, typecheck:core, the road-design boundary check and vitest all pass. The first run caught `window` in `ImportWorkspace`'s `?copc=` read, which broke 6 tests that render without a DOM. It now reads `globalThis.location`, and a new test covers the prefill.

## Open questions

- **Refresh and ownership.** The README says the catalogue is refreshed monthly, but nothing in the API states when it was last refreshed. If New Graph stops hosting `images.a11s.one`, the page fails with its error message and the ArcGIS-based tools keep working.
- **COPC coverage.** Only a minority of LidarBC tiles have a COPC copy. LidarBC itself publishes none (its LAZ files are not COPC and its GeoTIFFs are not COGs).
- **UAV DTM/DSM as raster sources.** The raster-source `stac` access kind takes one asset per collection with `samples: [0]`. To use the UAV DTM/DSM, it needs a filter by item kind (`dtm`, `dsm`) and nodata −9999.

## Ideas not built, ranked

1. **The road designer's acquisitions (`lidarAcquisitions.ts`) from STAC.** Per block: the DEM size to download, DSM yes or no, a partial-tile warning, and COPC available. These are the facts a planner needs before choosing a flight, and the ArcGIS index has none of them.
2. **A block DEM or CHM read in the browser from COPC.** Crop a COPC by the block's polygon, as `stac_pointcloud_bc`'s README does with a window (74 MB of 434 MB there), and grid it with the existing point-cloud tools. It works only where a COPC exists.
3. **UAV DTM/DSM as raster sources** (above): stream-reach terrain profiles at 10 cm.
4. **`stac-floodplains-bc`** (not looked at in depth): floodplain mapping near Prince George's rivers.
5. **The airphoto collection:** proprietary licence. Do not use it without asking New Graph.
