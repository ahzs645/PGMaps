# Compare PGMaps and Whitebox drainage in Chromium

For the interactive workflow, see [Terrain & watersheds](../../../docs/lidar-terrain.md)
at `/dev/lidar/terrain/`. The page and this benchmark use the same Whitebox command sequence.

Use the terrain GeoTIFF from a LiDAR export or a provincial DEM crop. Run from the
repository root with the project's dependencies, toolkit and Playwright Chromium installed.
Set `CHROMIUM` to a local Chrome or Chromium executable if needed.

```sh
npm run toolkit:build
node scripts/lidar/whitebox-browser/check.mjs terrain.tif first-run
node scripts/lidar/whitebox-browser/check.mjs larger.tif wider-run 516217.5 5980633.5
```

Supply a new output directory. Use a single elevation band in metres on an unrotated,
north-up, pixel-is-area 1 m grid with a supported projected EPSG code. The PGMaps
catchment limit is 4,194,304 cells. Work on a crop with upstream coverage.

Without coordinates the test selects the greatest PGMaps accumulation at least 30 cells
inside the outer edge. For comparisons, copy the projected easting and northing in
`run.json` from the first run. The numbers above are an example for EPSG 3157.
Both engines then use the containing cell, with no stream snapping. A small channel
shift can move most of the contributing area off that cell.

## Outputs and checks

Playwright sends the local DEM and installed WASM to a Chromium worker with all requests
intercepted. It saves one local archive and unpacks it into the requested directory.
The test runs independently of the LiDAR page. No Whitebox CLI installation is needed.

- PGMaps routes with its default depression filling, exports contributing area and fill
  depth GeoTIFFs, and writes the upstream polygon and 1 ha stream lines as WGS84 GeoJSON.
  `streamTests` records reach counts and lengths for 0.5, 1, 2 and 5 ha across the full
  grid. The minimum reach length is zero.
- The installed [Whitebox WASM](https://github.com/opengeos/whitebox-wasm) runs slope,
  aspect, profile and plan curvature, hillshade, depression filling with flat correction,
  D8 direction and accumulation, stream extraction at 10,000 cells, Strahler order and
  an outlet watershed. The worker supplies a numeric NoData sentinel to Whitebox for
  terrain exports with NaN NoData so missing neighbours do not invalidate entire stencils.
  The source stays unchanged.
- The run fails on tool errors, an invalid outlet, disagreement between contributing
  cell count and outlet accumulation within either engine, a change in Whitebox
  accumulation coverage, or a Whitebox stream mask inconsistent with the threshold.
- `run.json` records the two hashes, browser and engine versions, actual arguments,
  tool messages, timings in seconds, outlet cell centre and overlap in cells.
  `pgSeconds` covers PGMaps routing alone. `compileSeconds` includes the local transfer,
  WASM compilation and tool listing. `wallSeconds` covers the whole worker calculation
  including both engines through validation, excluding browser startup and archive transfer.

Treat the network as modelled drainage. Check `truncated` for Whitebox and
`basin.truncated` for PGMaps. Edge or NoData contact means upstream terrain may be
missing. Rerun with more terrain and the same outlet before drawing conclusions.
Verify diversions and culverts against mapping and field evidence.
