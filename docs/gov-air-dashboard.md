# B.C. air quality dashboard

Open **Dev → Government map catalog → Air-quality dashboard** at `/dev/gov/air`.
It rebuilds every page of B.C.'s [air-monitoring visualization](https://github.com/bcgov/air-monitoring-visualization) (Apache-2.0; `src/pages/dev-gov-air/NOTICE-AIR-MONITORING.md`) on the same GeoToolkit controls as the [BCTS schedule](bcts-sales.md): the twelve maps, the station and AQHI graphs, the AQHI table and the three AQHI widgets. `/dev/gov` lists each source page with a link to its view here.

## Where the readings come from

The CSVs on `www.env.gov.bc.ca` send no CORS header, so a browser on another site cannot read them ([access findings](bc-air-monitoring-integration.md)). The Province's public CSV parser (`csv-parser.api.gov.bc.ca`) does allow it, but prints PHP notices before its JSON. `source.ts` takes the JSON array from behind the notices, keeps rows with a value, and checks the columns the page reads; a changed format fails with a message instead of drawing a wrong map. On 18 December 2026 the recovered rows of the station list, both AQHI files and a station history matched the CSVs field for field.

| Stream | Read | Fallback |
| --- | --- | --- |
| Station list and latest readings (`bc_air_monitoring_stations.csv`) | Live, on load and every 10 minutes while the tab is visible | The copy synced from bcdatamapper (`/data/bc/bc_air_monitoring_stations.csv`), under a warning that it may be months old |
| AQHI observations and forecasts (`AQHIWebMap.csv`) | Live, with the stations | None: the error names the feed and keeps the previous read |
| Station or AQHI-area history (`Hourly_Raw_Air_Data/Station/{id}.csv`, about 30 days) | When a station or area is selected | None |
| CAAQS 2022–2024 station results | From `/data/bc/` (bcdatamapper), when a station is selected | Hidden when missing |

History IDs are checked (`HISTORY_ID`) before they reach a URL: an EMS ID or an `AQHI-…` area ID in capitals, the case the server needs. Missing and blank values stay `null`; zero is a reading. Times are the source's fixed-PST columns, read as UTC−8 and shown in Pacific local time; the source's `DATE` text is never parsed.

## One map for twelve

| Source page | View | Notes |
| --- | --- | --- |
| AQHI map (`map_aqhi.html`) | `?view=aqhi` (default) | AQHI rounded half up, 11 and above `10+`; the six Lower Mainland sub-areas are drawn under the points and coloured by their own AQHI (the source drew them grey). The period switch shows the observation or any of the four maximum forecasts. |
| PM2.5, PM10, O₃, NO₂, SO₂, TRS and their rolling averages (`map_pm25.html` …) | `?view=pm25`, `pm25-24hr`, `pm10`, `pm10-24hr`, `o3`, `o3-8hr`, `no2`, `so2`, `trs` | Each source renderer's breaks and colours, copied into `views.ts`; a boundary value takes the higher class, as there. A station that does not measure the pollutant is a hollow circle; a reading older than three hours is faded. |
| All stations (`map_stations.html`) | `?view=stations` | Every station, with all its readings in the side panel. |
| Northeast (`ne-stations-map.html`) | `?region=northeast` | The source map's own extent, `init_NE.js`, as a region preset beside six others. |

The source's objectives disagreed between pages (NO₂ 60, 70 or 100 ppb; ozone 62 or 63 ppb). `OBJECTIVES` keeps one per measurement, the pollutant map's: PM2.5 24 h 25 µg/m³, PM10 24 h 50 µg/m³, O₃ 8 h 62 ppb, NO₂ 1 h 60 ppb, SO₂ 1 h 70 ppb, TRS 1 h 5 ppb. They are the maps' figures, labelled as such, not a standards authority.

### Provincial overview

The default view, **Reset** and **Show the whole province** fit the B.C. preset. An explicit region link keeps its own extent. The overview follows pane and fullscreen size changes until the user moves the map. The standard fit leaves 16 px on either side, 56 px at the top and 100 px at the bottom. Below 520 px of map width with the legend on, the bottom allowance becomes the smaller of 176 px and 42% of the height to keep Vancouver Island clear. Opening and closing the legend leaves the camera alone.

**Layers → B.C. boundary** starts on. The outline is for orientation at provincial scale. It fades to zero width at zoom 8. Its light tint fades between zooms 4.5 and 7 and switches off with either thematic overlay so their colours stay true. The street map labels the province from zoom 2.8 to below 5 with **Map labels** on.

Regenerate `bc-overview.geojson` with `node scripts/build-gov-air-outline.mjs`. It combines the seven B.C. CAAQS 2022–2024 air zones in bcdatamapper, takes the exterior rings, retains islands of at least 150 km² and simplifies the shoreline at 0.01° before rounding to four decimal places. The app loads this small display asset independently of the optional air-zone assessments.

## Graphs, table and widgets

| Source | Here |
| --- | --- |
| Station graph (`data/station.html`) | Selecting a station: its readings grouped as the source popup grouped them, then `TimeSeriesChart` with up to four measurements, a range brush and the objective line for each (drawn whenever the readings come within a fifth of it, which the source managed only on first draw and never for ozone). Wind direction is a reading, not a line. |
| AQHI graph (`data/aqhi.html`) | Selecting an area: `PeriodStrip` with the observation and four forecasts (choosing one moves the map to that period), the AQHI scale with a pointer, the health messages, and `TimelineColumnChart`: one column per hour in its AQHI colour, a missing hour hatched at full height, as the source drew it. |
| AQHI table (`data/aqhi-table.html`) | The map's Table button, read by column name (the source's fixed positions no longer match the CSV), sortable, with CSV export. |
| Widgets (`aqhi-widget/*.html`) | The card view of the list (the grid button beside **Map extent**), one `AqhiCard` per area, for all 27 areas rather than three. |
| AQHI modal | **Health messages** in the toolbar, with the SO₂-adjusted (`3*`) row the AQHI page added and the links the map pages carried (advisories, subscriptions, the data archive, objectives, the data licence, FireSmoke). |
| "N stations selected" pager | A click where points overlap lists every shown point within 10 px of it at the top of the side panel (eight, then **+N more**); pick one to switch. |
| Station labels (`labels_stations.js`) | Station names from zoom 7.6, the scale the source showed them at, placed by `MapPolygonLabels` with collisions resolved by value order, and the six Lower Mainland AQHI area names in grey caps, as the source drew them on every map. |

Two additional data layers start off and can be enabled in **Layers**.

- **CAAQS air zones (2022–2024).** The seven air zones from `/data/bc/caaqs-2022-2024-air-zones.geojson` (bcdatamapper), coloured by the management level the Province published for the view's pollutant (PM2.5 for the PM, AQHI, TRS and all-station views; ozone, NO₂ or SO₂ for theirs). Read only when switched on. The source wrapper had an air-zones KML commented out.
- **PM2.5 forecast (ECCC).** GeoMet's `RAQDPS.SFC_PM2.5`, the operational surface PM2.5 forecast that carries the FireWork wildfire emissions, hourly for about 72 hours, in GeoMet's 1–100 µg/m³ style under the stations. It opens on the latest hour at or before now; `PlaybackControls` steps and plays it. Each hour hands over through the shared raster hand-off and the next and previous hours are warmed. The source only linked to FireSmoke Canada.

The side panel without a selection counts the stations or areas in each class (`SelectableBarChart`, horizontal): select a class to narrow the map, list, table and CSV to it, as the BCTS quarter bars do. Counts follow the search and, with **Map extent** on, the map's settled view. A selected station also shows its CAAQS 2022–2024 management level per pollutant, matched by its exact published name.

The address keeps the view, selection, region and AQHI period (`view`, `id`, `region`, `period`). The catalog's **AQHI summary table** link opens the table directly with `?table=aqhi`. An open table follows the current feed (`table=aqhi` or `table=stations`). On a phone a selected area's or station's details scroll into view below the map and list.

The history panels keep their chart mounted at the previous width while a divider moves. `PaneChart` scales the preview until release. The map's `MapFloatingPanel` stacks the legend and optional forecast above the scale and the coordinate readout. The two cards fit side by side from 37 rem of available width. Below that they stack, with the forecast taking up to 60% of the shared space when both cards are present. Long class lists scroll below the control that closes them.

## Checks

Run `npm test -- src/pages/dev-gov-air` and `npm run e2e -- gov-air`; the browser tests serve the parser's answer, notices included, from small synthetic rows. `scripts/map-loading/setups/gov-air.mjs` measures the station layer through a camera journey and three view changes (figures in [map-layer-loading.md](map-layer-loading.md), **B.C. air quality**). For a live check, compare a station's readings with its source graph link in the side panel, and the AQHI table with [the source table](https://www.env.gov.bc.ca/epd/bcairquality/data/aqhi-table.html).

## Not built

- **A scheduled collector and archive in bcdatamapper** ([integration guide](bc-air-monitoring-integration.md)). Every source page shows the same 30 days the live parser serves, so nothing the source had is missing; anything older needs a collector. It waits on a storage decision: bcdatamapper has no scheduled workflows, and committing hourly readings there would add to its repository and to the Pages site (589 MB of 1 GB) every hour.
- **The source's hand-placed label positions** (129 in `labels_stations.js`, 122 drawn, with fixed offsets and angles). They were placed for the 2017 station list on an ArcGIS basemap; most of today's 98 stations differ, so names are placed from the live list instead.
- **Two hard-coded notices**: the Quesnel Senior Secondary relocation (station `E208096`, no longer in the feed) and South Okanagan's missing AQHI (the area reports an AQHI again). Both were true when written and are not now.
- **The northeast map's re-centring on every click**, left out on purpose: it moves the map out from under the pointer.
