# Map presentation across clients

A match means the same area, records, classifications and colours at the same zoom. The native and browser map engines place labels independently. A saved camera, a shared link or a project's own extent can replace the initial city view.

## Using the controls

- The scale uses the same metric steps on web and phone. Both measure across the middle of the map and hide the scale above 60° of pitch. The phone shows the scale beside the attribution button. In landscape they share the top row with the map name.
- The Food spinner uses the same sound levels on web and phone. Choose **Off**, **Subtle** (default) or **Standard** under **Options → Wheel sounds** on the phone or **Filters → Wheel sounds** in Restaurant Roulette on the web. Each device or browser keeps its own preference.

- On phones, use **+** beside the map title for a point, photo, line or polygon. On web, download a field file to keep changes after leaving a map.
- Choose **Map layers → Appearance** on the phone or **Map layers and appearance** on the web. For light streets with a dark interface, choose **Streets**, **Light** for the map and **Dark** for the app. Preferences belong to that device or browser. Imagery, terrain, PDFs and authored project styles keep their own colours.
- On a phone map with loaded records, tap the grid below Layers or tap the map title and **Table**. The table starts from the current results. Search and the layer picker narrow the table without changing the map. Tap a heading to sort ascending, descending or back to the original order. Scroll vertically through the matching rows. Swipe horizontally for more columns. The header and Name stay in view. A row opens the original item and selects it on the map when it has geometry. A project row can open its guide.
- **All** includes every matching record. **Visible** uses the bounds of the map, including records grouped in clusters. A line or area qualifies when its bounding box intersects the view. Unlocated rows appear only in **All**. The website and installed web app track changes to the map behind the table. The native full-screen table holds the opening extent through rotation. Close it, move the map and reopen it to change the area.
- **Columns** keeps Name visible. Choose the next column, hide fields or restore defaults. The phone remembers these settings locally for the map and selected layer. Searches use visible fields. **Summary** shows frequencies or numeric statistics for all matching rows.
- The top-right **…** menu offers **Results**, **Share CSV** and **Share Excel**. Both exports include every matching row in the selected order, including rows offscreen. Both use the visible columns. The phone creates a single worksheet with a frozen header and filters. The browser retains its own layer-specific schemas. Tile-only layers without a collection of records have no phone table. Offline tables can only show attributes kept in the download.

## Shared decisions

| Area | Source and behaviour |
| --- | --- |
| Basemaps and actions | `packages/map-apps/src/controls.ts` holds the commands, presets, validated preferences, the city camera and online providers. Both street maps use CARTO Positron and Dark Matter. Satellite uses Esri imagery, Hybrid adds place labels and boundaries, and Terrain uses Esri topography. |
| Offline | Downloads still use the existing OpenFreeMap street data, local style and local glyphs. The online tile services do not enter downloads. Imported PMTiles, raster maps and georeferenced PDFs have different styling constraints. |
| Cluster labels | `apps/mobile/src/basemap/styles.ts` selects Open Sans Bold for CARTO. The Noto glyphs in that service drew digits about three points low. The alternate and downloaded styles have Noto Sans with different metrics. They retain that font with a small same-colour halo. The native label is anchored at the cluster centre. |
| Explorer | `packages/map-apps/src/explorer.ts` defines the five default layer colours, cluster radius, size thresholds and geometry paint. Group points separately by dataset. |
| Food Safety | `packages/map-apps/src/food-safety/visualization.ts` defines parsing, the date window and zoom settings. The latest inspection across the full feed determines the end month. `src/lib/mapApps/colours.ts` uses the web violation buckets and provides the same counts to the table. A zero requires an inspection. Grey is no inspection during that window. The two renderers use the same ring palettes and hazard order from `src/lib/mapApps/foodBands.ts`. The phone tallies both sets of wedges from one source. It keeps up to 256 generated ring images and registers them again when the map style changes on return from Field. |
| Drought | `src/maps/drought/constants.ts` holds the opening year, peak selection, colours and opacity. The annual view uses the highest available level per basin. Grey indicates an explicit report without a numeric rating. Transparent areas have no report. A chart tap selects a report start date on the phone. |
| Tables | Web and native call the same viewport filter, text search, three-state sort and stable null-last ordering in `src/lib/mapApps/table.ts`. Both use the toolkit CSV writer with formula protection. The native adapter `src/lib/mapApps/resultTable.ts` retains row identity, map swatches and raw measurements. It adds columns when structured facts are available. The phone groups whole fields beside Name according to the screen width and text size. Swipe horizontally or use the arrows to move between groups. A shared missing value explanation can span neighbouring fields. It never replaces a null in sorting, statistics or exports. |

## Coverage and next checks

| Maps | Next comparison |
| --- | --- |
| Explorer and Food Safety | The reference run matched 2,337 Explorer records and 457 Food Safety records. The May 2025 through April 2026 window produced a downtown group of 72 in both views. Test additional datasets, individual markers above zoom 13.5, heatmaps, timeline and bucket changes separately. |
| CANUE, Air Quality and Census | Compare the active variable, date, unit, null treatment, city-wide breaks, polygon opacity and chart selections. The phone includes narrower snapshots for some sources. |
| Transit, Parks & Trails, EV Chargers and Property Crime | Check route and stop visibility, trail widths and park fills, connector classes and time or category filters against the matching web layers. |
| Heat & Shade, Drinking water, Flood, Monitoring and Litter | Check the chosen source and date, then the symbols and legend thresholds. |
| Network coverage, ICBC crashes and WARS wildlife collisions | The phone's network view uses cell sites. The browser also has carrier overlays. A local TELUS MVT request returned the HTML application shell during this check. Retest against a working tile source. Compare collision periods and aggregation separately. |
| Drought | Check multi-day windows against the web timeline. The phone offers a year or a report start date. |
| BC Assessment, ParcelMap, BCER wells and Remediation | Check parcel and property geometry, category colours, identify fields and which layers expose rows. A tile hit alone cannot populate a complete table. |
| Walkability, Index Lab, Density Lab and Correlation Lab | Compare metric definitions and regional coverage before paint. Some phone entries are summary views. Advanced web analyses require their own checks. |
| Projects | Compare an authored camera, visible layers and styles per scene. Some specialist layers still need the web reader. Reading and comparison layouts can suppress floating tools. |

## How to check a change

1. Start with the same snapshot and filters. Use a 390 × 844 viewport centred at longitude −122.764593, latitude 53.909784 and zoom 12 for the reference city view. Check a second zoom and a different aspect ratio.
2. Put new defaults, data parsing, category order and thresholds in a shared pure module. Test the actual web definition and phone adapter together. Compare counts, legend bins and a selected record before comparing screenshots. Recheck results after a search.
3. Inspect light and dark Streets, then change to imagery and back. Check a single-digit, two-digit and three-digit count, the attribution button, notes and the selection highlight. Run the basemap hand-off setup in [Map layer loading](map-layer-loading.md) for changes to web loading. Test downloaded maps without a connection.
4. Run `npm run check:changed` and `npm --prefix apps/mobile run typecheck`. Exercise `tests/e2e/mini-map-tools.spec.ts`, the map table tests and the iOS flows `ios-map-controls.yaml`, `ios-map-table.yaml` and `ios-map-view-switch.yaml` under `apps/mobile/test/flows`. Start each flow on the default Food Safety map. Validate the Android renderer and a physical phone separately.
