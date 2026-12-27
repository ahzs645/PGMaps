# Offline map packs

An offline pack is a dated download of one area: terrain tiles, the layers computed from them, and snapshots of the avalanche and weather forecasts. PGMaps Field and the web app (`/dev/outdoors`, `/dev/ski-hills`) build packs from the same model (see **The web**).

The model lives in `src/lib/offlinePacks/`. It is pure TypeScript with no DOM, React Native or network access, and it is listed in `scripts/core-typecheck/files.txt`, so it runs unchanged on Hermes, in Node and in browsers. Field's input and output code is in `apps/mobile/src/offline/packFiles.ts`.

## The model

| File | What it holds |
| --- | --- |
| `model.ts` | The manifest (`Pack`, `PackResource`), selectors, the sources and their terms (`PACK_SOURCES`), the size cap, and validators for everything read back from disk |
| `coverage.ts` | Selector to tiles: `corridorPolygon`, `selectorTiles`, `planPack` (tiles per source, size estimate, the first limit an area breaks) |
| `pmtiles.ts` | PMTiles v3 header and root directory (`pmtilesPrefix`, `pmtilesTileId`), shared with the street basemap writer in `src/lib/fieldNotes/streetTiles.ts` |
| `terrain.ts` | Terrarium decoding, bordered elevation grids, `deriveTile` (slope, aspect and baked hillshade PNGs), `hillshadeRgba`, the terrain legends |
| `png.ts` | A small PNG encoder. It writes indexed colour when a tile has 256 colours or fewer, otherwise RGBA (fflate deflate) |
| `snapshots.ts` | The avalanche and weather snapshots: URLs, readers, expiry, and the views that grey or mark old data |
| `avalancheOffer.ts` | Whether to offer the avalanche snapshot: Avalanche Canada's regions joined to their forecasts' valid-until, and the overlap test against the pack's area |
| `expiry.ts` | Freshness (`permanent`, `current`, `stale`, `expired`) per resource and per pack |
| `generation.ts` | Generation-named files and the swap that never leaves half a map |
| `jobs.ts` | The job state machine, validation, repair plans, update checks |
| `transfer.ts` | `transferPack`: fetch, derive and write one pack through an injected `PackIO` |
| `style.ts` | `withPackTerrain`: adds a pack's terrain sources and layers to a MapLibre style |

### Selectors

A pack is chosen by one of four selectors. Each becomes a polygon, and the polygon becomes tiles through the existing `polygonTiles` (`src/lib/fieldNotes/streetPolygon.ts`). The tile planner is not forked.

- `bounds`: a rectangle.
- `polygon`: a drawn or chosen outline.
- `corridor`: a line with a buffer on each side (250 m, 500 m, 1 km or 2 km; at most 5 km). The outline is the union of a capsule around each segment. In Field the line is drawn with the line tool, which then finishes with **Use line**, or chosen from Field notes or the library.
- `route`: a corridor whose line came from a library route or track (the item's id is kept as `routeId`). Field lists library routes and tracks beside its own lines and tracks under **Corridor along a line**.

### Files

Each pack is a folder with one PMTiles file per tile source, one JSON file per snapshot, and `pack.json`. There is no content-addressed store. Field keeps the pack in the download's own folder, beside the street basemap (`map.pmtiles`):

```
pack.json                 manifest: selector, bounds, generation, each resource with its bytes, dates, credit and licence
elevation.g1.pmtiles      terrarium PNG tiles, zoom 8–12
slope.g1.pmtiles          indexed PNG, zoom 10–12
aspect.g1.pmtiles         indexed PNG, zoom 10–12
avalanche.g1.json         the Avalanche Canada products for the pack's sample points
weather.g1.json           the Open-Meteo forecast for the pack's centre
```

Every file name carries the generation that wrote it. A repair or refresh writes the next generation's files, then writes `pack.json.next`, then renames it over `pack.json`, and only then deletes the old files and any orphans. A crash before the rename leaves the old pack whole. A crash after it leaves the new pack and a few orphans, which the next check removes. `readManifest` finishes a swap that stopped between deleting and renaming.

New files are checked before the rename, so a download that arrives damaged never replaces a good one. The forecasts a refresh replaced stay beside the new ones, named by `pack.json.previous`, until the next refresh. If a new forecast later turns out damaged, or `pack.json` cannot be read, **Repair** without a connection puts the kept ones back (`restoreGeneration`) and says so. Tile archives are not kept twice: they are large and do not go out of date, so a damaged one is downloaded again.

### Jobs

`planned → downloading → paused → downloading → ready`, or `failed` from any state. Pause and cancel abort the transfer. Field's existing download checkpoint (`apps/mobile/src/offline/checkpoint.ts`) keeps fetched elevation tiles as well as street tiles, in separate families. Resuming therefore fetches only what is missing, and a new street edition discards only the street tiles. Slope and aspect are computed again after a resume; that takes seconds.

- **Validate** compares each resource's file size with the manifest and checks the PMTiles magic.
- **Repair** writes a new generation of the broken sources. A broken elevation archive takes slope and aspect with it.
- **Refresh** writes a new generation of the snapshots only.
- **Check for updates** (`packUpdates`) reports `same`, `changed` or `unknown` per source. Field's **Check for updates** in Offline maps calls it for every download with a pack (`apps/mobile/src/offline/checkUpdates.ts`), without the network: terrain is a fixed edition, and a forecast past its stale time reads as an update ("Newer conditions than the kept weather: refresh conditions on the download's page"). The street edition stays the basemap check's.

## Sources and their terms

| Source | From | Keep-tiles terms | Credit shown |
| --- | --- | --- | --- |
| Elevation | AWS Terrain Tiles (terrarium PNG), `s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` | Open data on the AWS Registry of Open Data, with no limit on keeping tiles. The sources ask for attribution ([joerd attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)). In Canada the data is CDEM under the Open Government Licence – Canada, with SRTM and GMTED2010 from the USGS. | The full Canadian line, in the layer footer, the download detail and the style attribution |
| Slope, aspect, baked hillshade | Computed on the phone from the kept elevation tiles | Derived from the above | Same as elevation |
| Avalanche forecast | Avalanche Canada public API, `avcan-services-api.prod.avalanche.ca/forecasts/en/products/point` | **Open owner question.** The [terms of use](https://www.avalanche.ca/en/terms-of-use) say "The material on this site may not be reproduced or copied without prior written consent". They say nothing about apps that keep the API's forecasts. The [data sharing policy](https://avalanche.ca/data-sharing-policy) points general users to the public API. The [API documentation page](https://avalanche.ca/api-docs) has no terms. | "Avalanche Canada", plus "a copy for this phone only: check avalanche.ca for the current forecast" |
| Weather | Open-Meteo, the same `forecastUrl` and `readForecast` as the web (`src/lib/mapApps/localWeather.ts`) | Non-commercial use, CC BY 4.0 with credit ([terms](https://open-meteo.com/en/terms)). Owner decision: allowed with a linked credit. | "Weather by Open-Meteo (CC BY 4.0)" |
| Streets | OpenFreeMap, unchanged | Up to 50 MB per download; the app keeps 40 MB | Unchanged |

Until Avalanche Canada answers, the avalanche snapshot is personal and never leaves the phone. It is not exported, shared or put in a field review package. It is labelled as a copy, with its issue time, and is greyed once it expires. To ask, write to info@avalanche.ca (research@avalanche.ca for data).

The option is offered only where it is useful (owner decision, 19 December 2026). When the options open, Field and the web read Avalanche Canada's regions (`/forecasts/en/areas`, about 54 KB gzipped) and products (`/forecasts/en/products`, about 28 KB gzipped) with an 8-second limit (`loadAvalancheRegions`). If the area overlaps a region whose forecast is valid past now (`avalancheOffer`: point in polygon both ways, then edge crossings, and `regionPoint` finds a point strictly inside both), the option is shown and on by default, still labelled as a copy for this phone only. Otherwise it is hidden and left out of the request. A failed or slow read hides it silently. Turning it off is kept. The download asks Avalanche Canada at that same point for each region the area overlaps (`regionPoints`), then at the centre and corners as before in case the region list cannot be read, so an area that only grazes a region keeps that region's forecast (checked against the live API on 19 December 2026: Rogers Pass, Hart Highlands and Prince George each kept the one region they were offered).

Requests send `User-Agent: PGMaps-Field/0.1 (<site>)`. The site origin comes from `SITE` in `src/lib/mapApps/links.ts`, the one place it is set.

## What is drawn where

| Layer | Drawn by | When |
| --- | --- | --- |
| Hillshade | MapLibre Native `hillshade` from the `raster-dem` source | On the phone, live |
| Baked hillshade (option, off by default) | `hillshadeRgba`: Horn's gradient, light from the north-west at 45°, the native layer's shadow `#3d4550` and white highlight as translucent pixels in 32 steps | At download time, z10–12, as PNG tiles. The native layer then draws only below zoom 10 |
| Elevation bands | MapLibre Native `color-relief` with the `['elevation']` ramp (toolkit `ELEVATION_RAMP`), spread over the pack's own range rounded to 50 m | On the phone, live |
| Slope angle | `terrainAnalysisRgba('slope')` from the toolkit, with the avalanche slope classes (27° and over) | At download time, as indexed PNG tiles |
| Aspect | `terrainAnalysisRgba('aspect')`, the eight-sector Okabe–Ito wheel | At download time, as indexed PNG tiles |
| Contours | Not offline | — |
| Sun and shade | Not kept | — |

Each derived tile reads its elevation tile with a one-pixel border from the eight tiles around it, so the computed layers have no seams. At the pack's edge the border is missing and the maths uses one-sided differences. A local check of the real tiles near 54.0°N, −121.53° shows the edge rows matching the rows inside the tile.

The terrain layers go under the first water, line or symbol layer of the street style, so roads and labels stay on top. While an offline download is open, its overlays are in **Map layers → Terrain**: a hillshade switch, one overlay (elevation bands, slope angle or aspect), and a legend built from the same toolkit tables as the web.

**Contours are not feasible offline.** MapLibre Native draws no contours from a DEM, and the web's contour lines (forestry roads, ski hills) come from maplibre-contour, a MapLibre GL JS plugin that Field cannot use. Contours would have to be computed at download time into vector tiles. That means marching squares plus an MVT encoder on Hermes (cost not measured), which was left out of this round.

**Sun and shade** depend on the time of day, so they are not kept. Hillshade covers the need for relief.

## Expiry

- **Tiles never expire.** Their freshness is `permanent`.
- **Avalanche forecast.**
  - The snapshot's `expiresAt` is the earliest `validUntil` among its products, or issue time + 24 h when a product has none.
  - After that, every rating swatch is drawn in `#c4c7cc`, never in that day's danger colour.
  - The status reads "Expired · was valid until …" and each day is marked "· expired".
  - Day names come from the forecast's own dates, never from "today".
  - The phone checks this whenever it draws the detail, so going offline changes nothing.
- **Weather.**
  - Stale 3 hours after it was fetched (`WEATHER_STALE_AFTER_MS`): the status reads "Old forecast · Fetched …".
  - It expires at the end of its last forecast day (local time).
  - The conditions are labelled "At <time> on <date>", the time they were fetched, never "now".
  - Days before today are marked "(past)".
- **Refresh conditions** fetches both snapshots again as a new generation. Field hides it while offline.

## Measured sizes and times

Simulator: iPhone 17, iOS, a dev build, MapLibre React Native 11.5.2 (MapLibre Native iOS 6.31.0), on a shared Mac mini under load. Expect a release build on a phone to be faster.

| Pack | Tiles | Size |
| --- | --- | --- |
| Current view near 54.00°N, −121.54° (about 15 × 33 km), all options | 440 street, 47 elevation (z8–12), 43 slope, 44 aspect | Streets 1.28 MB; elevation 1.87 MB (40 KB per tile); slope 182 KB (4.2 KB per tile); aspect 777 KB (17.7 KB per tile); avalanche 9.8 KB; weather 1.1 KB; `pack.json` 2.3 KB. Total 4.5 MB, of which the pack is 2.8 MB; the estimate was 2.7 MB |
| A 9 km line with 500 m each side | 42 street, 9 elevation, 7 slope, 7 aspect | Pack 0.67 MB (estimate 0.51 MB) |
| Overview near 53.90°N, −121.95°, terrain only | 58 street, 56 elevation | Pack 3.0 MB |

- The first pack took 74 s from tapping Download to a saved entry: street tiles, then elevation, then the derived layers, then the snapshots.
- In the third pack, 110 derived tiles took about 21 s, about 190 ms per tile including the pauses that let the UI draw.
- Repairing a truncated slope archive took under 15 s, and refreshing both snapshots under 8 s.
- The planning estimates in `PACK_SOURCES` are set from these measurements: elevation 40 KB, slope 4.5 KB and aspect 18 KB per tile. The mountainous ground is the large case.

## Simulator spike (Step 1)

Each item below was tested by setting the map's style through Metro's debugger, with a 45-tile terrarium PMTiles file (1.26 MB, z8–12) in the app's Documents folder.

- **(a) A local PMTiles file as a `raster-dem` source works.** The URL is `pmtiles://file:///…/dem.pmtiles` with `encoding: 'terrarium'` and `tileSize: 256`.
- **(b) `hillshade` works.**
- **(c) `color-relief` works** with `['interpolate', ['linear'], ['elevation'], …]`.
- **(d) `{bbox-epsg-3857}` in a raster tile URL works.** An ECCC GeoMet WMS GetMap (`GOES-West_2km_NightIR`, `CRS=EPSG:3857`) drew in the right place under the coastline. MapLibre Native logged some errors while the style was being replaced; those came from the app adding its layers against the swapped-in style, not from the WMS source.

Hermes timings for one 256-pixel tile:

| Step | Time |
| --- | --- |
| Decode a terrarium PNG (fast-png) | 70 ms |
| Convert to elevations | 25 ms |
| Slope maths | 50 ms |
| Aspect maths | 57 ms |
| Elevation maths | 12.5 ms |
| Encode RGBA with fast-png | 115–182 ms |
| Encode with `png.ts` at fflate level 1: slope (indexed) | 25 ms (about 300 B) |
| Encode with `png.ts` at fflate level 1: aspect (indexed) | 51 ms (22 KB) |
| Encode with `png.ts` at fflate level 1: RGBA | 58–99 ms |
| The web's padded approach (decode and analyse the 3 × 3 block per tile): slope | 824 ms |
| The web's padded approach: shade | 915 ms |

Decision:

- Render slope and aspect at download time, as indexed PNG.
- Draw hillshade and elevation bands natively.
- Never decode a 3 × 3 block per tile. The pack decodes each elevation tile once and keeps a 24-tile cache in Hilbert order.

## Known issues

- **Faint seams in the native hillshade.** MapLibre Native draws a one-pixel line along some tile edges, seen at zoom 10–13 in both a rectangle pack and a corridor pack. The DEM tiles are continuous across those edges, so the line comes from how the renderer fills each tile's border from its neighbours.
  - An explicit `maxzoom` on the source did not change it.
  - The computed slope and aspect tiles have no seam of their own. Where they look seamed, it is the hillshade line showing through them.
  - Investigated on 19 December 2026 (simulator, Rogers Pass and 54.0°N, −121.53°):
    - The seams lie exactly on the edges of the covering zoom's tiles, on some edges and part of their length. They appear whenever the DEM tiles load fast: from a pack, and also online from MapLibre's ambient cache on a second load. The first network load online showed none. They stay after panning away and back. Clearing the ambient cache and an explicit `minzoom`/`maxzoom` changed nothing. The likely cause is MapLibre Native's border backfill between neighbouring DEM tiles (`RasterDEMTile::backfillBorder`), which nothing in the style can reach.
    - The strong horizontal line at 54°N is not a rendering seam. It is in the AWS Terrarium data itself (a CDEM sheet edge: the elevation's second difference across that row is 9–12 m against a median of 1 m), shows online too, and stays with every fix below.
    - 512-pixel DEM tiles (four tiles stitched, `tileSize: 512`) remove the seams on the old z12 edges, but the z11 edges still seam. For one area: 3.2 MB for 20 tiles against 1.85 MB for 47 tiles at 256 (+73%), and 45 s against 27 s to build on a Mac. On the phone each would also cost four PNG decodes and a 512-pixel RGBA encode. Not adopted.
    - Baking hillshade at download time from the bordered elevations (as slope) leaves no tile seam. Measured: in Node, 12.5 ms of maths and 2.2 ms of encoding per tile; on the simulator's Hermes (dev build), 13 tiles in 2.7 s, about 210 ms a tile with decoding and pauses. About 30 KB a tile (13 tiles 410 KB). For a 500-tile area that is about 15 MB and 1.5–2 minutes on the phone. It is offered as **Hillshade without seams**, off by default; native hillshade stays the default. The baked look is close to the native layer but not the same: tune `SHADOW_ALPHA` and `HIGHLIGHT_ALPHA` in `terrain.ts` if it matters.
  - Packs written before baked hillshade have no `hillshade` resource and draw the native layer at every zoom, as before. An app bundle older than the option drops a pack that holds one (`validPackSource` rejects an unknown source), so ship the option with or after every bundle that reads packs.
- **Speckled aspect on flat ground.** The toolkit gives every cell steeper than 0.5° an aspect, so valley floors show speckled colours. The web overlay does the same. A minimum slope for the aspect overlay (5° would suit) would need a toolkit option, and it would also make aspect tiles smaller.

## Searching what is saved

The search on Field's **Saved** page looks through everything the phone holds, with or without a connection: favourites, the library, notes, the trip plan, downloads, and the records inside downloaded maps and mini maps. The matching is one pure module (`src/lib/offlineSearch/index.ts`); `apps/mobile/src/search/sources.ts` reads the phone's stores into it.

- Every word typed must match. Words can be unfinished. A word found nowhere is replaced by the closest one that is (one slip in 4 to 7 letters, two in longer words, none in a short word or a number), and the page says what it searched for instead.
- Results can be limited to a topic (yours, camping, trails, water, maps) and to 5, 25 or 100 km from the phone. A topic is read from a record's layer and kind names, so a map that names its layers oddly is found by words but not by topic. Something with no place is left out by a distance limit.
- Records of downloads are indexed once, in slices, and kept until a download changes. A result opens its map on the record.
- The street basemap's own labels are not searched.

## The web

`/dev/outdoors` and `/dev/ski-hills` offer **Download area for offline**, the shared, opt-in `OfflinePacksPanel` (`src/components/ui/offline-packs.tsx`). A page calls `useOfflinePacks()` once, puts the panel in its sidebar and `OfflinePacksMapLayer` inside its `Map`. The browser code is in `src/lib/offlinePacks/web/`; its rules are in `webPacks.ts`, which is pure and core-typechecked with the rest of the model.

### What a web pack holds

- **Elevation**: the AWS Terrarium tiles at the model's zooms (8–12), the same `planPack` tiles as on the phone.
- **Weather** (on by default) and, where the page shows avalanche forecasts (the ski hills), the **avalanche forecast**, offered and on by default only where the area overlaps a region with a current forecast (as on the phone, **Sources and their terms**). Both are fetched through the shared `transferPack` and shown through `weatherView` and `avalancheView`, so they expire, grey and read as on the phone. The avalanche copy stays in this browser for the person's own use, as on the phone: it is never exported or shared.
- **No slope or aspect tiles.** The web's terrain analysis (the toolkit's `MapTerrainAnalysis`) works slope, aspect, shade and the other layers out in the browser from the elevation tiles, offline too, so keeping them would only duplicate the work.
- **No basemap.** The web's basemap is CARTO's, kept by the service worker only as it is viewed (`docs/app-updates-and-caching.md`, **Third-party tiles**). Its terms have not been checked for downloading an area ahead, so a pack does not hold it; the panel says the basemap draws offline only where it was viewed. Esri imagery never.

The area is the map's view, an outline drawn with the shared sketch (`MapSketchDraft`), or a route with 250 m to 2 km each side: a route the page has (the outdoors plan's routes, the ski hill's planned route, a `corridor` selector) or a route or track saved in the library (a `route` selector carrying the item's id). The panel shows the tile count, the zooms and the estimate before anything is fetched, and refuses an area past the model's limits (`PMTILES_MAX_ENTRIES`, `PACK_MAX_BYTES`).

### Where it is kept

| What | Where | Why |
| --- | --- | --- |
| One record per pack (`WebPackRecord`: the `Pack` manifest, its contents, every tile it needs, the tiles the host has none of, its state) | IndexedDB `pgmaps-packs-v1`, store `packs` | The manifest, written last |
| Each elevation tile | Cache Storage `pgmaps-packs-v1`, under the tile's own address (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/z/x/y.png`) | The service worker answers the maps' own requests from it |
| Each snapshot file (`weather.g2.json`) | The same cache, under `/__packs/<id>/<file>` | Generation-named, as on the phone |

The elevation resource in a web manifest is named `elevation.tiles`: its tiles are entries under their own addresses, not one file. A tile two packs share is kept once; removing a pack deletes only the tiles no other pack names (`tilesToDelete`).

`pgmaps-packs-v1` is outside the service worker's four families, so `relieveStorage` never trims a pack and a new `sw.js` never deletes one. Both stores are one `STORE_CATALOGUE` entry, **Offline map packs** (role `download`). **Offline and storage** lists every pack under that entry with its size and the state of its forecasts, and removes one at a time; the entry's **Clear** removes them all. Reading the list never creates the database or the cache.

### How the maps read a pack

The service worker answers a pack's tiles (`packTile` in `public/sw.js`): for a listed tile host, a fresh copy in its own tile cache first, then the pack's copy, then the network, then any old copy. A pack tile never changes, so it is served online too, with no request. The pack cache is opened only if it exists.

A MapLibre `addProtocol` source was the alternative and was not taken. The terrain analysis worker, maplibre-contour's worker and MapLibre's own `raster-dem` sources all `fetch` the Terrarium addresses directly; only the service worker sees all three, and it needs no PMTiles reader because each tile is its own entry. The worker's rules for every other request are unchanged, and nothing is copied from the pack into the tile cache it trims.

- `/dev/outdoors` draws its relief from the same Terrarium tiles (`RegionalReliefLayer`, zoom 12 and under), so a pack draws there unchanged.
- `/dev/ski-hills` draws from Mapterhorn, which is not a kept host. When the page's code loads with the browser offline, `pageDem` (`src/lib/offlinePacks/web/pageDem.ts`) gives its hillshade, 3D terrain, contours and terrain analysis the pack's Terrarium tiles instead, and the legend says so. It is decided once at load: a source swapped under a running map would blank it. A page opened online that loses the network keeps Mapterhorn, with what the browser already holds.

The service worker runs only on the built site, so a pack is read offline only there; the development server unregisters it.

### Downloading, pausing, refreshing

- A download runs only while the page is open, four tiles at a time, and the panel says so. The record is written with every tile the pack needs before the first is fetched (state `partial`), saved again every 64 tiles, and written whole last (`ready`). A closed page leaves the pack **Not finished**; **Resume** fetches only the tiles the cache does not hold.
- Only starting a pack creates its record (`writePack`). Every later save, by a download, repair or refresh, is `updatePack`, which writes in the same transaction as it checks that the record is still there. A pack removed while it downloads, from **Offline and storage**, the panel or another tab, therefore stays removed: the download's next save throws `PackRemovedError` and the job ends, and the removal's broadcast stops it too. Tiles it put after the removal are orphans for the next tidy.
- **Pause** aborts and keeps what arrived; **Resume** carries on; removing a running download stops it and removes what it fetched (tiles another pack names stay). The states are `jobs.ts`'s machine.
- Before starting, `navigator.storage.estimate()` is checked against the estimate with a 25 % margin (`quotaCheck`): a download that would not fit is refused, and one that takes the site past the worker's 80 % pressure share is started with a warning that viewed tiles will be given up. `keepStoragePersistent()` is called as a download starts, never on page load.
- **Refresh forecasts** first saves the record marked `refreshing: { generation, since }`, then fetches the snapshots as the next generation, checks that every new file is held, writes the record (`nextGeneration`, which clears the mark), and only then deletes the old files: a refresh that stops halfway leaves the pack as it was. A failure or a pause clears the mark and leaves the half-written files for the next tidy. **Repair** appears when a ready pack is missing tiles or a file (`packGaps`); it fetches the missing tiles and the forecasts again, through the same refresh.
- Opening the panel tidies the cache: tiles and files no record names (`orphanEntries`: a removed pack's leftovers, an unfinished refresh's next generation) are deleted, never while this page is downloading. Another tab's refresh is protected by its mark: files above the committed generation of a pack marked in the last 15 minutes (`REFRESH_MARK_MS`) are kept. A mark older than that is from a page closed midway, and its files go; a refresh still running past it finds its files gone before it commits, fails, and keeps the old generation. Without the mark, a tab opened during another tab's refresh deleted the new files before the record named them, and the refresh then committed a record naming deleted files and removed the old ones. `src/lib/offlinePacks/web/packs.test.ts` runs both cases, and a removal during a download, against `fake-indexeddb` and an in-memory Cache Storage.
- Each pack row carries its marks (`packBadges`): **Not finished**, tiles missing, **Avalanche forecast expired · was valid until …** in grey, **Old forecast · fetched …** for weather after three hours, and the forecasts themselves, with their dates, under **Forecasts**.

Checked on the iOS simulator on 19 December 2026: the corridor picker lists Field lines, tracks and library routes (**Library · N points**), a library route gives a 500 m corridor, the line tool shows **Use line**, and **Check for updates** on a downloaded area with elevation and weather reported "Terrain and conditions are current." through `packUpdates`.

## Not done

- **Contours.** See above.
