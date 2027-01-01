# Publication maps and research figures

PGMaps can produce a print figure, its analysis data and an editable QGIS project from the same filtered layer. For a first run try the [simulated station CSV](examples/publication/simulated-stations.csv) and [river line](examples/publication/simulated-river.geojson). All 90 temperatures are synthetic. The river places the observations in context and does not constrain the interpolation.

![Observed temperatures at 90 simulated stations alongside a local temperature surface. Both maps use the same degree Celsius key.](assets/publication-maps/river.png)

## Work in the map

1. In **City data** at `/dev/data`, choose **Add data** and import both files. CSV coordinates are WGS 84 decimal degrees. Use unique headers such as `station,latitude,longitude,temperature`. Put each observation on its own row. Review skipped rows and check the position of at least one known station. GeoJSON, KML and zipped shapefiles can also be loaded through City data.
2. Choose **Publication map**. Set **Source layer** to the stations and **Context layer** to the river. Choose **Load template** and open [temperature.json](examples/publication/temperature.json). Alternatively set the method to IDW, use `temperature` with °C, set the radius to 700 m and choose the side-by-side page.
3. Inspect both maps with **Enlarge preview**. Check the source, observation count, north direction, colour key, units, distance scale and missing values. Confirm the physical size against your journal’s instructions. Choose **Download** after selecting a format.
4. To change the palette, legend, bounds or other live items in QGIS, open `figure.qgz` and select **Project → Layouts → Publication map**. Save a copy under a new name. For exact paper artwork, edit the SVG or regenerate it with the corrected settings.

The same dialog is available in **MMGIS** (`/dev/mmgis`) after loading a mission, **Explorer** (`/explorer`) for supported vector layers, and the **Nechako portal** (`/dev/nechako/portal`) in the map export controls for visible local vectors. Use the workspace’s filters first. Mixed sources offer separate points, lines and polygons. Check the selected layer even if it was hidden in the source workspace. Exports use the filtered data extent and an optional context layer. Basemap tiles, dashboard controls and the browser viewport are excluded.

### Export a project without changing its package

- In a `story-map-v1` project such as `/projects/roadless-areas-bc-ecoregions`, choose **Sources and downloads → Publication map**. The map offers loaded, visible GeoJSON point and polygon layers. Joined columns and filters that completely hide other features carry through. Dimmed features remain in the data and print at full opacity. The preview explains differences in symbols, outlines and fills. Choose the layer from either side of a comparison. Raster slides, basemap tiles and the story text stay in the interactive view.
- For a research-records `map-explorer-v1` project, try `/projects/nechako-watershed-research-portal`. Apply a topic or decade filter, then choose **Publication map** in the sidebar title bar. On a phone, expand the bottom sheet first. Symbol size represents filtered record links per mapped place. One record can link to several places, several places may share one coordinate and some coordinates are proxies. Unmapped records are excluded. Screen clusters and pie counters are replaced by individual place symbols. Check `coordinateSource` and the warnings before treating these as sampling locations.
- Both actions read the current project in the browser. The existing project schema, scenes and files are unchanged. Use **Load template** for reusable print settings. For direct file input with the CLI, use the formats in [Local commands](#local-commands).

## Choose an analysis

| Question | Settings | What to report |
| --- | --- | --- |
| Where did we sample? | `layer`, with optional labels | Existing point, line or polygon symbology and feature count |
| How do areas compare? | `graduated`, numeric field and class rule | For rates, supply the correct denominator before mapping. Use equal intervals, quantiles or explicit breaks. |
| How concentrated are observations? | `kde` with no field, or a nonnegative weight | Density per km². Quartic distance is the support radius. Gaussian distance is standard deviation σ. |
| How does a measurement vary between stations? | `idw` with a numeric field | Inverse distance squared within the chosen radius. Empty neighbourhoods are NoData. |
| How do equal hexagons compare? | `hex` with optional field | Occupied cells only. The distance is side length. Blank field counts points, a field gives the arithmetic mean. |
| Where do high or low values cluster? | `gi-star` with a numeric field | Fixed-distance binary neighbourhoods including the focal site. Inspect `gi_z` and `gi_neighbors` in the result. |

**Temperature is a measurement.** A temperature-weighted density surface adds heat values per unit area and changes with sampling effort. Use IDW, measured points or cell means to describe temperature. Validate an interpolation against withheld observations before relying on it. A cool patch near a river does not establish a causal cooling effect. State the time of day, season, sensor type and comparison area when assessing heat islands.

- Distance analyses use WGS 84 UTM in metres. The input and context must fit within 6° of the chosen zone’s central meridian, between 80°S and 84°N. For current-layer and graduated maps that exceed that window but fit the BC region (140°W to 113°W, 47°N to 61°N), PGMaps uses NAD83 / BC Albers (EPSG:3005). Distances on the page are projected grid distances. For KDE, IDW, hexagons and Gi* select a local subset first. National or wider degree plots, regressions, seasonal graphs and exceedance curves can use an EPSG:4326 companion map without a distance scale. Reproject local grid, GCJ-02 or BD-09 data to WGS 84 before import. Coordinate range checks cannot identify every datum mismatch.
- Use at most 50,000 features and 650,000 vertices per input. Point analyses need individual Point geometries. Repeated parts in the same collection keep one measurement. Subset oversized inputs or prepare the results in a GIS and export the polygons. Filtered observations and spatial resolution stay independent of browser zoom and export DPI.
- If you leave distance blank, inspect the proposed distance before saving. Set it explicitly for comparisons. Quartic KDE uses a normalized radial kernel. Gaussian KDE uses bilinear binning, a separable kernel truncated at 3.4σ in each direction and discrete normalization. Both use padded grids without boundary correction. Raster cell size is recorded separately from image DPI. KDE zeros and IDW missing pixels have different meanings.
- Gi* labels use unadjusted two-sided normal thresholds. The regular layout uses 95% and 99% bands. The paired research design also distinguishes 90%. A site with no other neighbour, all sites as neighbours or a missing reading has no local comparison. Treat the results as exploratory, especially with few sites, sparse coverage, repeated observations or many tests. Report distance and sensitivity to other defensible neighbourhoods.
- For a map with many narrow regions, use **Polygon outlines → Fine** to lighten the edges or **None** to omit them. Very long category names can take the place of the share chart. If two labels would still print identically, shorten or rename them before export.
- Custom breaks are strictly increasing lower bounds for the succeeding classes. Ties at a break enter the upper class. A list of three breaks gives four classes. Automatic keys begin with four significant digits and use more if neighbouring labels would coincide. Use the full numerical breaks in `methods.json` to reproduce classifications. Class shares normally count features, occupied cells, positive KDE pixels or valid IDW pixels. Polygon area shares use spherical areas in km², subtract holes and count overlapping features separately. Check topology and dissolve overlaps when needed.

## Reuse a paper’s style

Choose **Figure style**. The menu shows designs compatible with the current geometry and fields. Each selection links to its reference. A style supplies a layout and defaults. New observations determine the calculations. The title and source may live in metadata and the accompanying caption when the reference omits them from the drawing. Keep the caption with the artwork.

| Design key | Required inputs | Reference and adaptation |
| --- | --- | --- |
| `map` | Any supported vector layer | Standard PGMaps print page with editable key, grid, north arrow and metric scale. Widths include 85 mm and 170 mm, paired maps, A4 and Letter landscape. |
| `plate` | Vector overview, optional context, up to four detail images and two field photos | [Dai et al., Fig. 5](https://doi.org/10.3390/rs15030596). Missing detail slots use local map zooms. Supply your own credited PNG/JPEG files for the other panels. |
| `susceptibility` | Polygon measure, four ordered classes without missing data, optional `classField` for names | [Dai et al., Fig. 9](https://doi.org/10.3390/rs15030596). Class areas, degree labels and a perspective pie. The method visualizes an existing score. It does not estimate susceptibility. |
| `coordinates` | Point layer | [Cai et al., Fig. 7](https://doi.org/10.1038/s41597-025-06534-z). Independently scaled longitude and latitude axes. |
| `cells` | Individual sites, optionally a measure, or a polygon grid with a numeric field | [Caspari et al., Fig. 4](https://doi.org/10.1038/s41597-024-03354-5). Local metric hexagons or the supplied cell geometry. |
| `density` | Individual points or previously computed density polygons | [Tennekes, Fig. 15](https://doi.org/10.18637/jss.v084.i06). The London example uses the paper’s historical grid. |
| `clusters` | Sites with a numeric field and a meaningful distance | [Li et al., Fig. 1A and E](https://doi.org/10.1073/pnas.2417179122). Measured values and Gi* at one local extent. |
| `corridor` | Polygon cells with a saved layer style. Use point context and `contextLabelField` for stations. | [Uddin et al., Fig. 9](https://doi.org/10.1371/journal.pone.0280275). Labels with leaders, measured scale and a class key. |
| `ranks` | Two numeric columns, `field` and `secondField` | [Wu et al., Fig. 2](https://doi.org/10.1371/journal.pone.0164553). Empirical Pr(X ≥ x) among positive values. Each distinct value enters a descriptive log–log fit once. This fit cannot establish a power law. |
| `regression` | Response `field`, positive log predictor `secondField`, linear `thirdField` and optional `groupField` | [Cao et al., Fig. 1b–c](https://doi.org/10.1038/ncomms12509). Standard major axis, Pearson r and panel-specific complete pairs. Up to ten colour groups. |
| `seasonal` | Two measurements with the same units and a separate `groupField` for the period | [Tomkins et al., Fig. 4](https://doi.org/10.1038/s41467-026-75731-0). Naturally ordered, equally spaced periods, medians, 25–75% and 10–90% ribbons, frequency histograms. Each series has its own y scale. |

For `plate` and `susceptibility`, supply an optional north-up 8-bit grayscale hillshade GeoTIFF, pixel-is-area, in the map’s projected CRS. Check the EPSG code on the live map or in `methods.json`. Limit it to 64 MB and 20 million pixels. Include the full print frame. The artwork uses a display copy up to 2,450 pixels on the long side. QGIS also receives the source raster. Field images have 8 MB individual and 24 MB combined limits. Review image rights, EXIF metadata and supplied observations before sharing.

## Outputs and templates

| File | Use |
| --- | --- |
| `figure.qgz` | Portable QGIS project with attached vectors, rasters, styles and a live **Publication map** layout. Paper designs also have a **Research figure** layout containing an attached SVG snapshot. Changing a layer does not redraw that snapshot or recalculate static statistics. Regenerate the figure after changing the data. |
| `figure.svg`, vector PDF | Vector paths and text, with raster layers or photos embedded where needed. The browser PDF embeds DejaVu Sans or DejaVu Serif. For unsupported glyphs, use SVG or the raster PDF with suitable local fonts and check the result. |
| PNG or raster PDF | Flattened artwork at 300 or 600 dpi. A higher setting does not add data resolution. |
| `publication.json`, `figure.qpt` | Portable `pgmaps-publication-v1` settings and a native print layout. **Load template** reads the JSON settings also embedded in a PGMaps QPT. It does not execute native template expressions. Reselect data, context, hillshade and photos, and update field keys, source and title. |
| `result.geojson` or `result.tif` | Calculated vector features or a single-band georeferenced measurement surface. Other available inputs have their own files. |
| `publication.zip` | QGZ, SVG, QPT, settings, `methods.json`, data, QML files and any paper caption. Separate PDF and PNG downloads are available. |

QGZ and ZIP contain the full filtered records, including attributes that are invisible on the page. Use a figure-only format for public sharing if the records are sensitive. Review labels, group names and image contents in every format. Keep the raw GeoJSON sidecar where a column mixes types, as desktop drivers may convert values. Some mixed or space-padded labels and category keys need a separate text column for consistent display. Edit the generated `pgmaps_*` field in QGIS to change the displayed text when present. The original attributes stay available.

## Local commands

Use the project’s usual recursive checkout, dependencies and `npm run toolkit:build`. For `--print` install Playwright Chromium with `npx playwright install chromium` or set `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` to a local Chromium executable. The optional print stage bundles the local renderer and runs an offline browser. Each command expects a new output directory with an existing parent.

```sh
D=docs/examples/publication
npm run publication:map -- "$D/simulated-stations.csv" --inspect
npm run publication:map -- "$D/simulated-stations.csv" \
  --context "$D/simulated-river.geojson" --template "$D/temperature.json" \
  --out river-figure --print
npm run publication:map -- "$D/simulated-stations.csv" \
  --context "$D/simulated-river.geojson" --template "$D/hotspots.json" \
  --settings '{"distance":950,"title":"Exploratory clusters at 950 m"}' \
  --out river-clusters --print
```

Also try [quartic density](examples/publication/density.json), [Gaussian density](examples/publication/gaussian.json), [hexagon means](examples/publication/hexagons.json) and [degree axes](examples/publication/coordinates.json). Omit `--context` for graphs with their own axes. The CLI reads CSV, GeoJSON, KML, `pgmaps-mission-v1` and `nechako-workspace-v1` JSON. Select IDs from `--inspect` with `--layer` and `--context-layer`. To use a separate file supply `--context` and its optional layer ID. Explicit `--settings` keys override a saved template before validation. A PGMaps `.qpt` also works with `--template`.

For image panels, use `--settings '{"design":"plate"}'`. Repeat `--detail` up to four times and `--photo` up to twice. Provide `--image-credit` and optionally repeat `--image-caption` in detail-then-photo order. Pass `--relief hillshade.tif` for shaded terrain.

```sh
npm run publication:studies -- --out published-charts --print
npm run publication:studies -- --data path/to/Inputs --out all-studies --print
```

The first command reproduces the two sets of digitized thermal graphs and the reported Zhouqu inset from the [included tables and attribution notes](examples/publication/studies/README.md). The second also reads the research kit’s five input folders. The London and UK maps use precomputed densities or grids and calibrated paper frames. To recover those specific projections, overlays and credits, use `publication:studies --data`. Reusing their QPT or JSON settings on a layer creates a new map fitted to its data. The Zhouqu terrain map uses independent elevation bands. Dhaka uses the signs of the supplied scores. Shenzhen uses the public supplement, which has more rows than the filtered study. These examples do not rerun the authors’ full research pipelines.

## Native QGIS rendering

Use Python with PyQGIS available. The following was tested with QGIS 3.40.6 on Linux. Trust the project, layout and style files before opening them. QGIS documents can contain expressions or external resources.

```sh
QT_QPA_PLATFORM=offscreen /usr/bin/python3 scripts/publication-qgis.py \
  river-figure/figure.qgz --out river-qgis --dpi 600
QT_QPA_PLATFORM=offscreen /usr/bin/python3 scripts/publication-qgis.py \
  river-clusters/figure.qgz --out clusters-qgis --research
```

The script checks the saved project after reopening and prints the live layout to PDF and PNG. `--research` also prints the paper snapshot. Qt may turn snapshot text into outlines or use different font metrics. Use `--print` for selectable research PDF text.

To reuse a trusted native layout, pass `--template /path/to/layout.qpt` to **publication-qgis.py** and optionally `--style /path/to/result.qml`. Give the primary map item ID `map` and a comparison frame ID `observations`. Match fields and geometry. Recheck symbols, fixed labels, linked legends and scale after changing the source. PGMaps settings preserve method and layout choices. Save the workspace too when a figure uses its current layer style.

## Agent workflow

The [PGMaps publication skill](../.agents/skills/pgmaps-publication-maps/SKILL.md) uses the existing page-scoped WebMCP interface or the same local CLI. In City data, `add_observations_csv` accepts `name` and `csv` up to 500,000 characters. A file picker remains available for local files.

1. Call `list_map_experiences` with `query` set to `QGIS`. Use `open_map_experience` with the selected `id`. Wait for `list_publication_layers` on the destination page, then check filtered counts, skipped rows, fields, numeric measures and allowed designs.
   For a project package, use `find_map_projects` and `open_map_project` from `/projects`. Apply the scene or research filters before listing the publication layers. Wait for source data to load if the list is empty.
2. Call `prepare_publication_map` with `layerId`, optional `contextId` and the settings as top-level keys. For example, use `method: "idw"`, `field: "temperature"`, `units: "°C"`, `distance: 700` and `page: "comparison"`.
3. Wait for the dialog to register `read_publication_preview` and `export_publication_map`. Check the preview tool until it returns `ready` or `error`. Review the preview visually, especially labels, point overlap, attribution and class boundaries.
4. Call `export_publication_map` for the requested format. Valid values are `svg`, `png`, `pdf`, `pdf-raster`, `qgz`, `qpt`, `json`, `data` and `zip`.

The [QGIS Map Workflow](https://github.com/maydengximin-sketch/qgis-map-workflow) inspired the sequence of checks. PGMaps performs analysis locally and can hand off to PyQGIS for native rendering. It does not require a QGIS MCP server or issue arbitrary commands to a running QGIS desktop.
