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

## Graphs, table and widgets

| Source | Here |
| --- | --- |
| Station graph (`data/station.html`) | Selecting a station: its readings grouped as the source popup grouped them, then `TimeSeriesChart` with up to four measurements, a range brush and the objective line for each (drawn whenever the readings come within a fifth of it, which the source managed only on first draw and never for ozone). Wind direction is a reading, not a line. |
| AQHI graph (`data/aqhi.html`) | Selecting an area: `PeriodStrip` with the observation and four forecasts (choosing one moves the map to that period), the AQHI scale with a pointer, the health messages, and `TimelineColumnChart`: one column per hour in its AQHI colour, a missing hour hatched at full height, as the source drew it. |
| AQHI table (`data/aqhi-table.html`) | The map's Table button, read by column name (the source's fixed positions no longer match the CSV), sortable, with CSV export. |
| Widgets (`aqhi-widget/*.html`) | The card view of the list (the grid button beside **Map extent**), one `AqhiCard` per area, for all 27 areas rather than three. |
| AQHI modal | **Health messages** in the toolbar. |

The side panel without a selection counts the stations or areas in each class (`SelectableBarChart`, horizontal): select a class to narrow the map, list, table and CSV to it, as the BCTS quarter bars do. Counts follow the search and, with **Map extent** on, the map's settled view. A selected station also shows its CAAQS 2022–2024 management level per pollutant, matched by its exact published name.

The address keeps the view, selection, region and AQHI period (`view`, `id`, `region`, `period`).

## Checks

Run `npm test -- src/pages/dev-gov-air` and `npm run e2e -- gov-air`; the browser tests serve the parser's answer, notices included, from small synthetic rows. `scripts/map-loading/setups/gov-air.mjs` measures the station layer through a camera journey and three view changes (figures in [map-layer-loading.md](map-layer-loading.md), **B.C. air quality**). For a live check, compare a station's readings with its source graph link in the side panel, and the AQHI table with [the source table](https://www.env.gov.bc.ca/epd/bcairquality/data/aqhi-table.html).

## Not built

- The source's 129 hand-placed station labels: names are placed by `MapPolygonLabels` from zoom 7.6, the scale the source showed them at, with collisions resolved by value order.
- A scheduled collector and archive in bcdatamapper ([integration guide](bc-air-monitoring-integration.md)). The live parser serves the current readings and the 30-day histories; anything older needs the collector.
- The CAAQS air-zone layer (`/data/bc/caaqs-2022-2024-air-zones.geojson`, 240 KB): station results are shown, the zone outlines are not drawn.
- Smoke forecasts (the source links to FireSmoke Canada). ECCC's FireWork PM2.5 forecast on GeoMet would fit the weather page's radar stack.
