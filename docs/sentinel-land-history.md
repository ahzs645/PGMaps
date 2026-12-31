# Sentinel-2 land history in PGMaps

Open `/dev/sentinel` from the Dev Library or Forestry. The saved maps work without a satellite account or live imagery requests. The PGMaps page uses GeoToolkit's map, polygon selection, image and canvas layers, PNG decoder and palette scales. The experimental rules and study sites stay in PGMaps.

## Draw a polygon anywhere in British Columbia

Open **Area**, find a municipality or enter latitude and longitude, then use **Satellite** or **Topo** to pick out a stand. Choose **Draw polygon**, place three or more corners and choose **Finish**. Drag corners in **Edit polygon** to adjust the boundary. The default district map includes two local reference images. **Fire area** and **Harvest area** open saved Landsat examples near Prince George. Choose **Check B.C. records** on either example to query the province.

The browser sends the bounding box to DataBC for historical fire perimeters and consolidated cutblocks. It intersects the actual drawing with each record in B.C. Albers, then combines overlapping footprints within each source. Fire and harvest totals can cover the same ground. The elapsed years use calendar years and the latest dated overlap. Harvest uses the end date when present, then the midpoint or start. The fire perimeter may enclose unburned islands. Missing records leave past activity uncertain.

Choose a record under **Vegetation recovery** to highlight its overlap and measure that footprint. To use a year you know independently, select **Whole polygon** and supply the year. **Measure recovery** compares three summers using the [NBR and NDVI method and sensitivity checks](sentinel-recovery.md). **Check vegetation** can read current conditions alone. B.C. vegetation inventory estimates use area-weighted projected age and height on eligible treed stands. When the disturbance year is known, the survey must postdate it. These observations cannot establish how many trees have returned.

- Draw up to 50 km across for provincial records. Each source returns up to 250 candidates. A partial result can miss the newest event. Redraw a smaller area to check.
- For Sentinel-2 use a compact area up to 5 km across within a single image tile. The browser sends an approximate centre to Earth Search or Planetary Computer, then requests only the required image blocks. Each summer has a 24-request and 32 MiB range budget. At least ten clear 20 m cell centres must cover at least 60% of the sampled footprint. The first baseline summer is 2017.
- The vegetation inventory query accepts up to 0.35° across and rejects responses reaching 500 features. An unavailable service displays a separate message. GeoJSON export includes your drawing and the analysis, excluding source record geometries.

For a regression check, run `npx vitest run src/pages/dev-sentinel` and `npx playwright test tests/e2e/sentinel.spec.ts`. Replays of captured DataBC responses for the 29.44 ha fire example found 29.44 ha inside the 2023 fire perimeter and 29.41 ha inside a harvested area. The recorded polygons overlap. The saved 30 m Landsat grid identified fire in just 89 of 317 cell centres in 2023.

## Other examples

1. In **Soil**, select C3 and July 2024. The map switches to that month. Click again to return, then choose **Possibly bare days per year** in the legend. The 2021–2025 average for C3 is about 66 possible bare days and 134 unknown days per year. Each square is a kilometre across and can include several land uses. The [separate field study](sentinel-soil-research.md) shows how monthly sampling can miss rapid change.
2. In **Forest**, select **Harvest and fire**. The harvest midpoint is 2022, the opening lists completion in April 2023 and the fire followed in July. The centre 30 m pixel has no mapped event. Nine of 25 cells in its neighbourhood show fire in 2023. Switch from disturbance type to start year, or click a cell to inspect it. The [forest comparison](sentinel-forest-research.md) checks three sites against annual CanLaD, burn mapping and provincial records.
3. **Check a point** carries the selected location forward. Lookups send coordinates to the indicated provider when requested. The Esri basemap may request tiles for the visible area. Choose **Cropland** only inside known agricultural land. For forest, sample two years at the same pin to compare June–August median normalized burn ratio (NBR). Each median requires at least two usable dates. A decline can prompt a records check. It cannot establish a cause, severity or stand age.

## Repeating the Delta measurement

From the PGMaps root, in a Python environment with NumPy, requests, tifffile and imagecodecs, run the following. The first command makes several hundred public range requests on an empty cache. The second reads only cached files. Neither changes the checked-in sample.

```sh
python scripts/check-sentinel-delta.py /tmp/delta-cogs
python scripts/check-sentinel-delta.py /tmp/delta-cogs --offline
```

The check reruns the scene selection and measurements on a fixed 5 × 5 grid. With `--output /tmp/candidate.json` it also writes a new file for comparison if the catalogue has changed. The analysis uses these steps.

- Read the monthly scenes for tile 10UDV from [Earth Search](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a). Choose the lowest tile cloud percentage each month, breaking ties by item ID. The saved grid contains the 60 scene IDs.
- The public grid contains 25 squares, ordered west to east in rows A through E, north to south. Each 100 ha square aggregates 2,500 native cells. No farm outlines or individual farm locations are needed. The July 2024 background stays fixed. Only the overlay changes with the calendar.
- Read the same UTM 10N window for all squares per acquisition. Keep scene classes 4 and 5 and positive reflectances. Apply the band metadata offset only if `earthsearch:boa_offset_applied` is false. Average all four valid 10 m red and near-infrared subpixels to 20 m. Use native shortwave infrared and mask pixels. Include cells by centre.
- For each square and month, store the usable cell count and medians of NDVI, NBR and NBR2 scaled by 10,000. Leave the indices null below 60% usable cells. A replay of the cached source blocks reproduced all 1,500 rows. Of 938 usable observations, 447 were green, 108 met the possible bare-soil criteria and 383 were uncertain. The map suppresses annual estimates with fewer than six usable months per year on average and leaves gaps unfilled.
- The saved forest reference image uses Sentinel-2 scene `S2A_10UEE_20210627_1_L2A`, a 20 m window from column 2048, row 2560, 512 cells wide and 1024 high. The red, green and blue channels show B11, B08 and B04 respectively. This image predates the recorded events. The saved evidence for subsequent change comes from Landsat and B.C. records. We could not complete a Sentinel-2 series across the fire because the network began returning HTTP 503.

## Forest layers

The 30 m CanLaD extract stores native classes, start year and end year in the RGB channels, using year minus 1984 and zero for missing. The upper-left corner is (−1727100, 7478100) in the product's Lambert projection. It contains two adjacent 256 × 256 windows. A separate read of the source blocks matched all 131,072 cells. For combined defoliation and harvest, only the end year dates the harvest. See the [NRCan release notes](sentinel-canlad-readme.txt) and [source links and licences](sentinel-forest-research.md).

The displayed outlines come from OGL–BC historical fires and RESULTS managed openings. The DataBC point check uses two independent WFS queries in B.C. Albers, with a limit of 50 records per layer. Consolidated cutblocks are Access Only. The examples retain point findings without distributing cutblock shapes. Errors, missing records and undated events are separate outcomes.

## Access, validation and scale

The [Copernicus Data Space quota table](https://documentation.dataspace.copernicus.eu/Quotas.html) lists 10,000 monthly requests and 10,000 monthly processing units for general-user Sentinel Hub APIs. Direct HTTP access to COGs has a separate 50,000-request limit there. Providers have different terms, quotas and availability. Check the current plan before scaling.

The live sample uses [Planetary Computer](https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a) without a key. It makes one catalogue GET and at most twelve monthly GETs per point-year. It uses a single native pixel in each band, correcting raw digital numbers for the baseline 04.00 offset. A successful year is reused while the point panel stays open. Switching pins cancels pending requests. HTTP 429 or 503 stops new batches.

An independent comparison of eight matching clear dates produced mean absolute differences below 0.001 for NDVI, NBR and NBR2 between Planetary Computer and AWS. That checks processing consistency. The agricultural interpretation still needs local validation.

The original field research replay needed five cached catalogues, 284 TIFF headers and 284 compressed image blocks. Reopening or recolouring the public grid uses zero satellite queries. The grid file is about 34 kB.

For broader coverage, fetch windows once for many parcels, cache the observations by scene and geometry version, and update only new dates. Budget compute, storage, transfer and attribution separately. Use all clear dates and local validation before comparing agricultural practices. Contains modified Copernicus Sentinel data (2021–2025).
