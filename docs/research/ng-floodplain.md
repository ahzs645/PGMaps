# Floodplains and their land-cover change: New Graph Environment's flooded, floodplains, stac_floodplains_bc and drift

Research of 20 December 2026 (branch `research/ng-floodplain`). Four repositories by New Graph
Environment Ltd. (GitHub `NewGraphEnvironment`) that together model where British Columbia's
floodplains are and how their land cover changed between 2017 and 2023. Read as shallow clones,
never run. What came of it is the page `/dev/floodplains`.

## The repositories

| repo                                                                                          | what it does                                                                                                                                                                                                        | language          | licence (code)                                        | data it ships or publishes                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [flooded](https://github.com/NewGraphEnvironment/flooded) (`89f785d`)                         | The valley confinement algorithm (VCA, Nagel et al. 2014, after BlueGeo): valley floors from a DEM, a stream network with upstream area and precipitation, and a flood factor. `fl_valley_confine()` and its steps. | R (terra, sf)     | MIT; adapts BlueGeo (MIT) and bcfishpass (Apache-2.0) | `inst/testdata`: a small DEM, slope, coho-accessible streams (order 4+) and waterbodies in the Bulkley group (BULK), from link / fwapg (FWA, OGL-BC) and ClimateBC precipitation. Not copied. |
| [floodplains](https://github.com/NewGraphEnvironment/floodplains) (`0e2a330`)                 | The pipeline: species-accessible network (`link`), flooded's VCA on MRDEM-30 at flood factors 2, 4, 6, then drift's land-cover change inside the ff04 floodplain, per watershed group.                              | R, shell          | MIT                                                   | Its outputs are published through stac_floodplains_bc.                                                                                                                                        |
| [stac_floodplains_bc](https://github.com/NewGraphEnvironment/stac_floodplains_bc) (`e5e1c4e`) | The published catalogue: 23 watershed groups in 4 regions, each item a transition COG (2017 × 2023 codes, already sieved to 1 ha) and classified COGs per year, with the tree loss and gain in its properties.      | Python, R scripts | MIT (scripts)                                         | The catalogue's metadata and rasters are **CC BY 4.0** (`ATTRIBUTION.md`), derived from Impact Observatory IO LULC (CC BY 4.0, modified), MRDEM-30 (OGL-Canada) and the FWA (OGL-BC).         |
| [drift](https://github.com/NewGraphEnvironment/drift) (`195159d`)                             | Land-cover change: fetch annual IO LULC from STAC, classify, cross-tabulate two years (`from × 1000 + to`), sieve small patches, summarise and vectorise.                                                           | R (terra)         | MIT                                                   | `inst/extdata/example_20xx.tif`: 326 × 314 cells of IO LULC (CC BY 4.0). Two copied as test fixtures (16 KB each).                                                                            |

`terra` (the R raster package all of them use) is GPL-3: its source was not read; the raster steps
were written from its and GDAL's documentation.

## Reachable from the browser

Checked with `curl -H 'Origin: https://pgmaps.ahmadjalil.com'`:

- The catalogue's bucket `stac-floodplains-bc.s3.us-west-2.amazonaws.com`: `Access-Control-Allow-Origin: *`,
  `Range` allowed in preflight, `206` answers. COGs: Int32 transition codes (nodata −2147483648) and
  uint8 classes (nodata 255), 10 m, UTM 9 / 10 / 11, 512-px tiles, deflate, overviews to ~300 px.
- The STAC API `images.a11s.one`: CORS `*`; `/search` takes the fields extension, so the 23 items'
  properties come in 58 KB (their full geometries are ~6.7 MB).
- MRDEM-30 (`canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif`): CORS `*`,
  ranges, one Float32 COG for Canada in EPSG:3979.
- The FWA API (`features.hillcrestgeo.ca/fwa`): `fwa_streams_vw` carries `upstream_area_ha`,
  `map_upstream` and `channel_width`, `fwa_watershed_groups_poly` the groups' outlines.

## What was built

All new files; `src/App.tsx` and `scripts/write-spa-fallback.mjs` gain one route each.

- `src/lib/floodplain/grid.ts`: raster steps on a grid (Horn slope, exact Euclidean distance,
  8-neighbour cost distance, bucketed inverse-distance interpolation, 3 × 3 focal max / min / mode,
  patch labelling, GDAL-style line burning, polygon scan lines).
- `src/lib/floodplain/vca.ts`: flooded's `fl_valley_confine()` (provenance header; notices in
  `src/lib/floodplain/NOTICE-FLOODED.md`).
- `src/lib/floodplain/transition.ts`: drift's transition codes, summary, sieve, the catalogue's
  tree loss / gain / net and a per-class balance.
- `src/lib/floodplain/cogSummary.ts`, `floodplain.worker.ts`, `floodplainClient.ts`: a transition
  COG counted tile by tile in a worker at full resolution, optionally inside polygons.
- `src/lib/floodplain/stac.ts`, `tiles.ts`: the catalogue's items, and a `pgmaps-floodplain://`
  tile protocol that warps the UTM COGs to Web Mercator tiles in the worker (as the Sentinel-2
  protocol does; same `tileReadWindow` and warp grid), coloured as change (loss, gain, other
  change, no change) or as the IO LULC classes.
- `src/lib/floodplain/vcaRun.ts`, `vca.worker.ts`, `vcaClient.ts`: VCA for the area in view:
  MRDEM-30's window (≤ 1500 × 1500 cells, 1 km margin), FWA streams of order ≥ 3, drawn as one
  picture with the valley's hectares inside the view.
- `src/pages/DevFloodplains.tsx` and `src/pages/dev-floodplains/` (`FloodplainLayers.tsx`,
  `ChangeSummary.tsx`, `ValleyDelineation.tsx`): **`/dev/floodplains?wsg=NECR`**. Pick one of the 23
  groups; the map shows change, 2017 or 2023 land cover through the shared hand-off
  (`useMapLayerHandoff` + `MapRasterHandoff`); "Count change at 10 m" counts the group's
  transition COG (in the FWA group outline or over the item's footprint) beside the published
  figures, with the area by class and the largest transitions; "Delineate in this view" runs VCA.

## Tested against what the repos publish

`npx vitest run src/lib/floodplain/` (27 tests; 21 run by default, 6 gated on network or a checkout):

- **drift README** (the example's 2017 → 2023 table): reproduced exactly: Trees → Trees 4918 cells,
  49.18 ha, 39.95 %; Rangeland → Rangeland 3026; Trees → Rangeland 2111; Crops → Rangeland 998;
  Water → Water 938; Trees → Water 98. (`transition.test.ts`)
- **stac_floodplains_bc NECR item** (live, `PGMAPS_LIVE_FLOODPLAINS=1`): the full-resolution count
  gives tree loss 4598.4 ha, gain 2229.8, net −2368.6 over the footprint and 4463.8 / 2199.3 /
  −2264.5 inside the FWA group, equal to the item's properties to 0.1 ha. (`cogSummary.live.test.ts`)
- **flooded's VCA vignette** (`FLOODED_REPO=<checkout>`, its `inst/testdata`): gentle slope 280 449
  cells (published 280 449), within distance 277 917 (277 943), cost below 110 718 (110 827), flooded
  30 650 (30 559), valley 288.8 ha (287.3); without precipitation 19 801 cells (19 838); with
  waterbodies 306.3 ha (304.8); flood factors 2 / 4 / 6: 202.7 / 249.5 / 306.3 ha (203.7 / 249.8 /
  304.8). Within 0.6 %; the steps' differences are documented in the test. (`vca.flooded.test.ts`)
- Unit tests of each grid step on small known grids, the STAC parsing (an off-bucket href is
  refused), the tile URL and colours, the masked tally, the DEM window snapping and the area inside
  the view against the projected outline's shoelace area. (`grid.test.ts`, `catalogue.test.ts`)

In the browser (Playwright, Chromium with software GL, on a shared and heavily loaded machine, 20
December 2026): `/dev/floodplains?wsg=NECR` drew the change tiles, then 2023 land cover; "Count
change at 10 m" in the group gave 4,463.8 / 2,199.3 / −2,264.5 ha, the published figures, in ~31 s;
"Delineate in this view" at zoom ~12 by Vanderhoof read a 326 × 306-cell MRDEM-30 window and 18 FWA
stream lines and delineated 661.1 ha in 5-8 s of worker time; `?wsg=BULK` drew the Bulkley's tiles;
the phone layout (390 × 844) showed the map with the sheet collapsed. No page errors.

`scripts/map-loading/measure.mjs` with `scripts/map-loading/setups/floodplains.mjs` (software
rendering, `--executable`: presence and requests only, not frame timings), NECR at zoom 10: the
`floodplain-change` layer was on every frame of the drag (181 frames), zoom in (38), zoom out (51)
and the three changes of source (change → 2017 → 2023 → change), with no frame all empty during a
gesture. Its request count read 0: the tiles' byte ranges are fetched in the worker, which the
script does not see. Not yet done: a run on a real GPU for frame timings, and the row in
`docs/map-layer-loading.md` and bullet in `docs/agent-rules/map-layers.md` the skill asks for (shared
files, left for the merge).

## Where else it fits in PGMaps

- The road designer's stream and riparian screens (`src/pages/dev-forestry-roads/riparian.ts`,
  `StreamsPanel.tsx`): a valley floor from VCA would be a better "floodplain or not" than a fixed
  buffer, from the same FWA inputs `src/lib/watershed/modelledWidth.ts` reads.
- `/dev/nechako` (`src/pages/DevNechako.tsx`): NECR's floodplain change is the same watershed group.

## Open questions

- Where the remaining VCA differences come from: GDAL's inverse-distance node convention (cell
  centres here; offsets moved the area −1.5 % to +2.3 %), `terra`'s mode ties, and its cost
  distance's exact step rule. Not resolvable without reading GPL source or running R.
- The browser run has no waterbodies (flooded ORs lakes and wetlands in) and reads precipitation
  nowhere, so its stream depths use the no-precipitation branch.

## Not built (ranked)

1. Summary per floodplain polygon (drift's `dft_transition_vectors()` over floodplains' gpkg,
   19.6 MB per group): needs a vector source the browser can query by area.
2. Waterbodies in the browser VCA (FWA lakes, wetlands, rivers polygons in the window).
3. Export of the delineated valley as a polygon / GeoTIFF.
4. Annual pairs (2017-2018 … 2022-2023) with the 1 ha sieve, from IO LULC on Planetary Computer.
5. VCA on LiDAR (HRDEM 1-2 m) for a reach.
