# Stream evidence examples

The app page is at `/dev/forestry/streams`. Its fixtures are small, app-owned scenarios in `src/pages/dev-streams/data` with road projects in `src/pages/dev-forestry-roads/streamExamples`. The source map and catalogue remain separate from any user road project. Load examples in a temporary workspace via **Open in road design**. The road link always uses the corrected geometry for the consultant trial. The first trace is retained in the comparison for audit.

The **Reports and GIS** tab includes the [connected drainage guide](../../../docs/research/stream-planning/connected-drainage.md), reach field log, boundary test CSV, five earlier PDF reviews and a ZIP with two QGIS projects, the reference catalogue and screening results. Extract the complete archive before opening either project to preserve relative layer paths. The reports describe the original trials. Use the overlap report for the revised DK045 trace.

## DK045

The [Forsite harvest plan for BC Timber Sales](https://ecoreserves.bc.ca/wp-content/uploads/2013/07/A84612_i4_map_HP_BkDK045-.pdf) was printed in 2010. Page 1 provides the graphic, page 2 the reach widths. The method in `audit.py` aligns the 21 raster strips using the printed UTM 10N controls in NAD83. The comparison window is 458245–459020 E and 5480700–5481080 N. It covers the classified southern reaches. It excludes the northern unclassified drainages from the area metric.

Red reserve and cyan management dots are detected separately. Red also occurs in road strokes, so a northing and connected-component filter restricts that mask. Close small gaps at 4, 5 and 6 m, remove components below 100 m² and fill holes below 100 m². Reserve takes priority in overlap. For each class compute shared area divided by union on the original grid. Vector differences for display are simplified at 0.65 m. Keep the 5 m mask as the central estimate. The three radii test a map interpretation assumption. They give no statistical confidence interval or positional certification.

The revised S6 2-R2 bends below DK1. The revised green fill includes a pocket cut off by the first trace. The colour mask alone cannot explain the printed 2.8 ha WTRA. Keep this distinction in the GIS. Combined reserve and management overlap moves from 91.8% to 92.2% at 5 m. The comparison uses two readings of the same plan. Agreement with public data is a separate test. The length within 15 m of an FWA line drops from 27.0% of 1,357 m to 26.8% of 1,369 m. DK045 uses coarse 30 m ground.

## Marvin Creek

FTEN CUT_BLOCK_SKEY 190414, opening 1184230, TFL52 CP 7M block 5 was harvested in 2007. [LiDARBC tile 093g027_3_3_4](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/dem/bc_093g027_3_3_4_xli1m_utm10_20240713_20240713.tif) was acquired 13 July 2024. The source is EPSG:6653 with NAD83(CSRS) UTM 10N and CGVD2013 heights. All 78,905 one-metre cell centres inside the block have valid ground. This is a coverage test. It does not show pre-harvest terrain or verify present-day channels.

The three A–B alternatives are illustrative, with the first two passing near historical survey points by design. The trial withholds the field-filled width on FWA 700847951 and estimates 1.17 m from area and precipitation. Site widths 0.66 and 0.78 m predate harvest and apply at the sampled locations. Neither the trials nor the sites establish reach classes. All three maximum grades exceed the default 12%.

Compare the automatic 100 m buffer on the sampled 1.953125 m corridor grid, the 900 × 900 project crop and the entire 1,700 × 1,426 tile at 1 m. Each uses the same D8 terrain routing and 0.5, 1, 2 and 5 ha thresholds. Values are contacts with threshold cells. A channel may touch a road repeatedly. All 1 ha contacts on the native grids are edge-limited. At South 172.8 m the crop gives 2.42 ha and the whole tile 5.10 ha. Obtain adjacent tiles and inspect upstream routing, ditches and culverts before using a contributing area for design.

## Rebuild from the reference inputs

Use the previous [DK045](../dk045/) field kit, the public reference catalogue CSV and the [stream check](../stream-check/) Python environment with PyMuPDF 1.26.6. In a scratch directory, supply the original tile above, `tiles.json` with its maptile and s3Url, `093g027_3_3_4.json` from [FWA](https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_streams_vw/items.json), `093g027_3_3_4.blocks` from WHSE_FOREST_TENURE.FTEN_CUT_BLOCK_POLY_SVW and `data/fiss_sites.json` from WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP. The latter two are [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/wfs) GeoJSON in EPSG:4326. Use a longitude-first CQL BBOX covering −122.775, 53.2875, −122.75, 53.3 and pad by 0.002° for FWA. Retain all intersecting records and the fields read by prepare.py. Public layers can change between queries.

Run from the repository root with the paths set to those inputs and an empty output directory.

```sh
scripts=scripts/watershed-atlas/examples
assets=src/pages/dev-streams/data
roads=src/pages/dev-forestry-roads/streamExamples
python "$scripts/prepare.py" "$pdf" "$kit" "$sources" "$out"
node --import tsx "$scripts/trials.ts" "$kit" "$out" "$roads"
python "$scripts/audit.py" "$pdf" "$kit" "$out"
python "$scripts/audit.py" "$pdf" "$kit" "$out" revised
python "$scripts/graphics.py" "$kit" "$out" "$assets" "$catalogue"
gzip -cn "$prince_george_project" > "$roads/prince.road.gz"
gzip -cn "$graham_road_project" > "$roads/graham.road.gz"
```

The trial serializes and reopens each project, checks the mapped crossing evidence in both analysis paths and tests that the automatic screen leaves the engineering estimate unchanged. The manual browser suite is `tests/e2e/forestry-road-stream-examples.spec.ts`.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Contains information from BCFISHPASS made available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). The source map and linked reports retain their respective rights.
