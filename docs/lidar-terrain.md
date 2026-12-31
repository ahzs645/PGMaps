# Terrain & watersheds

Open **Terrain & watersheds** from the LiDAR library at `/dev/lidar/terrain/`. It runs [Whitebox WASM](https://github.com/opengeos/whitebox-wasm) in a dedicated browser worker. Source elevations and results stay in the tab. Basemaps, the Whitebox engine and reference overlays may use the network. A refresh discards the analysis.

## From LiDAR to terrain

1. Process local LAS or LAZ in **LiDAR road restoration** and pass the terrain file to this workspace. Alternatively, select a local DEM from the BC catalogue or another bare-earth product. Use one elevation band in metres. A canopy height model or a surface model will give misleading slopes and flow paths. The reader rejects obvious incompatible metadata but cannot identify every mislabelled raster.
2. Use a north-up pixel-is-area GeoTIFF in BC Albers or a supported UTM zone with square cells up to 5 m. Keep compatible neighbouring ground, especially above the outlet. The workspace accepts at least five rows and columns and at most 4,194,304 cells (`MAX_CATCHMENT_CELLS`), with no side longer than 8,192 (`MAX_SIDE`). Larger inputs need **Crop** or a prepared subset. Crop takes up to 2,048 native cells each way (`CROP_SIDE`), centred on the requested outlet or the grid centre, shifting inward at the file edge. It preserves resolution. The window can cut the watershed.
3. Leave **Streams and watershed** on for drainage, or turn it off to compute only slope in degrees, aspect, hillshade, profile curvature and plan curvature. All five use the unconditioned ground. Whitebox receives a temporary copy with a numeric NoData sentinel of −9999 m to protect the derivative kernels from NaN neighbours. PGMaps rejects a valid elevation equal to that sentinel. It applies the band's GDAL scale and offset before analysis. Treat derivatives next to gaps or the outer boundary with care.
4. With drainage on, choose a stream threshold of 0.5, 1, 2 or 5 ha. PGMaps rounds the area up to a whole number of cells using actual pixel area. For an exploratory run leave both coordinates empty. PGMaps suggests the largest contributing area in the interior, excluding 30 cells around the grid edge or a quarter of the shorter side on small grids. To compare runs, enter the same projected easting and northing in the DEM's CRS each time. A fixed outlet uses its containing cell and never moves to a channel automatically.
5. Select a [lossless GeoTIFF format](raster-file-formats.md), then **Run Whitebox**. The page reports the active operation. **Cancel** terminates the worker. Rerunning with new parameters starts a fresh worker. Panning, changing layers, inspecting a cell and opening charts reuse the completed analysis.

## Check the results

**Results** reports valid cells over the entire analysis window. Choose any computed raster, toggle the stream and watershed overlay or click a cell to see values. **Use as outlet** fills the next run's coordinates. Check the suggested point in a channel before interpreting its area. A point beside the channel can have only one upstream cell. When a larger stream is within 25 m the warning offers its coordinates for a separate comparison. It could be a different channel.

Whitebox fills depressions with flat correction, computes D8 pointers and accumulation, extracts streams, assigns Strahler orders and delineates an upstream basin at a raster pour point. GeoToolkit follows the Whitebox pointers to generate the stream vectors and longest upstream ground profile. PGMaps checks the stream mask against the threshold, validates the basin against the D8 upstream mask cell by cell, and compares its size to the outlet accumulation. Grid-edge or NoData contact, including diagonal contact, means upstream coverage may be incomplete. Extend compatible terrain and reroute at the same outlet. Verify diversions, culverts and channels against mapping and field evidence. The network does not establish a regulatory stream class.

**Graphs** uses GraphKit. Histograms count finite cells in the selected window, with unsupported cells stated separately. The threshold plot counts stream cells across the full window using the same D8 accumulation at four cutoffs. This count is different from network length and the number of reaches. The profile reports original ground elevation against distance upstream, beginning at the outlet. Right-click or long-press each chart to open its report figure.

**Watershed area by elevation** uses only the contributing cells at the selected outlet. The curve and `hypsometry.csv` report hectares at or above each ground elevation across 20 equal elevation intervals. All cells at the highest elevation count at the final threshold. A constant surface has a single row. A truncated basin has only a partial curve. Compare areas only after checking the map and coverage warnings.

The [browser performance checks](lidar-terrain-workflow.md) explain the one-pass option, memory limits, repeated reads and timings.

**Download GIS package** saves a ZIP containing one projected GeoTIFF per layer and a `run.json` record with source name and size, SHA-256 of the normalized input window, geometry, support, requested parameters, tool version, CLI arguments, messages, per-operation times and histograms. Routing adds the outlet raster, WGS84 GeoJSON lines and basin, and a distance/elevation CSV. The overlay and map are for inspection. The GeoTIFFs carry native resolution, NoData and the declared vertical EPSG code for elevation layers. Preserve the source file and survey records for comparisons.

For an independent comparison against PGMaps' own routing run the [Chromium benchmark](../scripts/lidar/whitebox-browser/README.md). It shares the Whitebox commands but uses the PGMaps routing surface for its separate comparison outputs.

## Time and coverage at the same outlet

These measurements used Chromium 154 and Whitebox WASM 0.6.1 on the [same shared machine as the LiDAR tests](lidar-terrain-workflow.md). The three saved 1 m DEMs used EPSG 3157. Each run kept the outlet at easting 516217.5 m and northing 5980633.5 m, the stream threshold at 1 ha and the GeoTIFF compression at DEFLATE. Crop was off.

| DEM | Valid cells | Analysis | Total with exports | GIS ZIP | Upstream area and coverage |
| --- | ---: | ---: | ---: | ---: | --- |
| Reference, 660 × 740 | 488,400 | 14.7 s | 21.0 s | 17.4 MB | 20.5563 ha, clipped by grid edge |
| Four-tile LiDAR subset, 660 × 741 | 481,144 | 8.1 s | 14.9 s | 17.8 MB | 0.0001 ha, outlet off stream |
| Reference plus 500 m, 1,660 × 1,740 | 2,888,400 | 39.7 s | 82.3 s | 102.2 MB | 36.4552 ha, no edge or gap contact |

The worker clock includes reading the DEM window, loading Whitebox, computing all 11 operations and checking the basin. Total adds layer summaries, writing GeoTIFFs and assembling the ZIP. It excludes creating the source DEM, opening the page and saving the ZIP to disk. The larger run spent 42.6 s preparing the layers and archive. Deferring file creation until download is worth testing. These single observations depend on machine load and browser caching.

Adding upstream coverage changed the modelled area by 15.8989 ha. The LiDAR subset had 7,916 missing cells. Its fixed outlet fell off the extracted channel, so the model returned only that cell. Inspect the 24 m alternative against the watercourse before accepting it. The page leaves the original coordinates in place until a new outlet is chosen.

The first two measurements preceded the addition of the watershed elevation CSV. With that CSV enabled, repeat runs took 36.3 s and 29.5 s including exports while other tests shared the CPU. These measurements cannot isolate the cost of the chart. The wider reference already included the CSV.

Across the three final packages, all 39 GeoTIFFs matched the standalone Whitebox runs in grid, CRS, mask and values at Float32 precision. Some derivatives retained extra Float64 precision. Independently counting the contributing DEM cells at each elevation reproduced all 43 CSV rows. This verifies the browser integration. Field checks are still needed to confirm drainage.

### Check the extent before shifting an outlet

The small LiDAR DEM suggested a point 24.04 m away at E 516194.5, N 5980626.5. This point is just 7.5 m inside the west edge. The interface flags suggested points within the 25 m search radius of a grid edge. Before moving the outlet, test the original coordinates again with more terrain.

We compared two cells on the clipped DEM and on a 2,048 × 2,048 window of the full four-tile 1 m product. Values below are the D8 accumulation read from the exported GeoTIFFs. Both larger-window Whitebox runs used the same normalized DEM checksum. The 1 ha channel threshold is 10,000 cells.

| Point | Small LiDAR DEM | Larger LiDAR DEM | Larger basin check |
| --- | ---: | ---: | --- |
| Original | 1 cell | 22,581 cells | 2.2581 ha, touches missing terrain |
| Suggested | 30,612 cells | 40 cells | 0.0040 ha, off stream |

At the original point the unfilled elevation stayed at 683.445 m. At the suggested point it stayed at 683.440 m. Depression filling on the wider grid changed both elevations to approximately 683.452 m and changed their flow directions. The larger window contained 97,759 missing cells. Even an outlet on a modelled channel can have an incomplete watershed. Neither LiDAR area establishes the true drainage boundary.

Computing and exporting the larger window took 164.9 s at the alternative outlet and 106.2 s when reusing that saved window at the original point. The runs had different source files and CPU loads. Across six packages, including the direct LiDAR transfer and these two larger windows, independent checks matched all 106 area-by-elevation rows, the 24 stream-cell counts and the profile endpoints.

To repeat the small synthetic checks with the actual WASM engine and a local browser, run

```sh
npx vitest run src/pages/dev-lidar/terrain/analysis.test.ts src/pages/dev-lidar/state/web/terrain.test.ts src/pages/dev-lidar/workspaceTools.test.ts
npx playwright test tests/e2e/lidar-terrain.spec.ts --workers 1
```
