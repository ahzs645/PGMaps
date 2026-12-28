# Water, weather and streamflow dashboard

Open `/dev/water-temperature` from the development library. This page recreates
the core UNBC WaterTempVIZ workflow using PGMaps' React, MapLibre, shared UI and
GraphKit charts. It includes four-station comparison, search/coverage filters, daily/monthly/
seasonal means, a linked date-range navigator, calendar-aligned seasonality,
air/water scatter plots and filtered daily CSV export.

## Layout

All three tabs are the shared chart dashboard (`docs/shared-ui.md`, "Chart
dashboards"). From 1024px wide nothing on the page scrolls: `TabbedDashboard`
holds the tabs and each view's controls (`DashboardActions`), and the panes
below fill the window. Only long lists and tables scroll, inside their pane.
Drag the bars between panes to resize them. On the water and weather tabs the
layout button hides panes and saves arrangements. Panes, sizes and phone heights are in
`dev-water-temperature/workspace.ts`. Narrower screens stack the same panes
and use ordinary page scrolling.

| Tab              | Left                                     | Right                                                                                         |
| ---------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| Water stations   | Station map or table, selected stations  | Time series over seasonality and air vs. water                                                |
| Weather stations | Station map or table over a station list | Observations chart over the readings table and, for co-located stations, the water comparison |
| Streamflow       | -                                        | Daily discharge over daily water temperature, full width                                      |

The controls share one line with the tabs where they fit and take a second
line where they do not (`DashboardActions`' `width`).

The water and weather tabs are one screen (`Stations` in
`DevWaterTemperature.tsx`, `STATIONS_DASHBOARD` in `workspace.ts`) with one
`StationMap`. Changing tab swaps the stations on it, the list under it and the
charts beside it; the map instance, its view, the pane sizes and the Map | Table
choice stay. Each tab is a hook (`useWaterStations`, `useWeatherStations`) that
returns its stations, panes and controls, so its selection, dates and zooms are
kept behind the others. Marker colours, sizes and the legend are defined once,
in `StationMap.tsx`: do not give a tab a map or a palette of its own.

## Water dashboard comparison with the original reference

Compared against the local reference's `src/pages/index.vue`,
`StationMap.vue`, `TimeseriesChart.vue`, `SeasonalChart.vue` and
`ScatterChart.vue`. It has **four surfaces: the map and three charts**,
not four independent chart panels. Seasonality switches between mean/range
and individual years. PGMaps now follows that arrangement:

| Reference capability                                      | PGMaps preview                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fluid dashboard; collapsible station column               | Full available width and height on desktop; resizable, collapsible station pane, with search/list in a dialog                                                                                                                                                                  |
| Map + time series above two side-by-side comparison plots | Same simultaneous arrangement; stacked plots on phones                                                                                                                                                                                                                         |
| Chart fullscreen                                          | Full-window expansion on each chart, plus the map and entire dashboard; plots resize and stay mounted                                                                                                                                                                          |
| Four station overlays with stable colors                  | Shared map/list selection and matching colors across all plots                                                                                                                                                                                                                 |
| OpenStreetMap, Esri imagery and no basemap                | Uses the shared PGMaps Carto vector basemap, following the site's light/dark theme; no page-specific basemap selector                                                                                                                                                          |
| Station symbols and initial camera                        | Green translucent rings, and larger selected rings in the source's red/blue/green/purple colors, the same on the weather tab. Unselected stations stay green (the source grays them): gray means metadata only. Opens framed on every station; Fit all stations returns to it. |
| Daily/monthly/seasonal aggregation and custom season      | Included, with 75% calendar-day coverage                                                                                                                                                                                                                                       |
| Navigator, drag range, 1m/3m/6m/1y/All                    | Included; presets available in time-series fullscreen too                                                                                                                                                                                                                      |
| Mean/range and individual-year seasonality                | Both display modes, plus local XY drag zoom and reset                                                                                                                                                                                                                          |
| Air/water scatter, minimum air filter and XY zoom         | Included; tooltip identifies station, date and both temperatures                                                                                                                                                                                                               |
| Clickable station legends                                 | One common legend shows/hides a station across all three charts; the source legends operate per chart                                                                                                                                                                          |
| CSV download                                              | Daily observations within the selected dates; hidden series remain in the export                                                                                                                                                                                               |
| PNG/JPEG/SVG/PDF chart exports and chart help             | Included in each chart's three-dots popover                                                                                                                                                                                                                                    |
| Guided tour                                               | Not ported; chart-specific instructions are available in the same popovers                                                                                                                                                                                                     |
| Watershed boundaries and basin filtering                  | Nechako outline and station membership use BC Freshwater Atlas watershed 8886                                                                                                                                                                                                  |

The station pane's map fills the available desktop height, with one line per
selected station below. The map gives way first; opening the daily details on
a short window makes the selected list scroll. Its color/code/name row also toggles
that station across all three plots. The common legend appears in the header
when the station pane is collapsed and inside each expanded chart. Search, coverage
filters and the full station list open in the shared station-browser dialog.
The dialog retains selection and filters, restores focus to its trigger and
closes before the containing fullscreen dashboard when Escape is pressed.

The charts shrink with the window rather than scroll. Fullscreen exit preserves
station selection, the shared range, seasonal display and local scatter zoom.

Page actions, date inputs and range presets share one line of the header;
phones wrap the same controls. Station-pane, fullscreen and library actions use
labeled icon buttons, and CSV keeps a short visible label. Chart headers keep
their controls on one line. The two lower plots keep their controls in their headers and use the remaining
height for plotting. Like the reference, they zoom by dragging an XY rectangle;
Reset zoom appears inside the plot only after zooming. Focus a plot and press
`+` to zoom or `Home` to reset. Seasonality shows one nearby series in its tooltip,
with the observed range or the original individual-year date. Year grouping and
seasonal summaries are cached until the input series changes.
Mean & range remains the default. In either mode, hovering near a line emphasizes
that station or station/year and dims the other lines and bands. The tooltip
shows the observed range in mean mode and the original date in Years mode. Moving away, changing the data or zooming clears the emphasis.
Tooltip content wraps and stays inside each measured chart, including narrow
and fullscreen views. The timeline's vertical Water °C axis starts at zero when
readings are nonnegative, preserves below-zero readings and uses rounded bounds
and readable ticks for the visible date range.

The scatter uses the reference's 2px points and density-dependent opacity,
independently scaled air/water axes, and a clipped 1:1 line. A single high-DPI
canvas renders every paired observation, avoiding thousands of React/SVG nodes.
Hover resolves the nearest observation within 12px and shows its station, date
and temperatures. Filtering or resizing invalidates the old hover. GraphKit
projects the canvas and SVG axes together, with the toolkit’s `XYPlot` forwarding zoom changes.

## Data sources

The Water stations tab reads `stations.json`, `config.json` and selected
daily series from the [UNBC publisher feed](https://nhgwatertemp.unbc.ca/).
Source filenames may include spaces. The browser fetches and caches station
files on demand for the current page session. Downloads include the filtered
daily CSV with published minimum, maximum and reading count, plus links to
15-minute water and hourly air files when published. UNBC's daily water feed
also supplies air values without a per-reading provenance field. The dashboard
labels them as supplied air values. The [Zenodo archive](https://zenodo.org/records/15053907)
is the cited release for the publicly licensed 2019–2024 sub-hourly data.

Vite uses the sibling snapshot at `../unbcwatertemp-viz/public/data` when its
station catalog is present at startup. Set `PGMAPS_WATER_TEMP_DATA_DIR` to
select another snapshot directory.
The middleware serves the catalog, config and named station JSON under
`data/`. The browser fetches weather and streamflow from their public feeds
at runtime.

The station map uses the shared light/dark Carto basemap. On both tabs a green
ring has published readings, a gray one only metadata, and a selected station is
a larger ring in its chart line's colour. The dashed watershed
overlay is Freshwater Atlas named watershed 8886 in PGMaps' existing
stream-order-8 boundary snapshot; it is drawn for reference only, and every
station is listed whether it falls inside it or not.

The station map has a **Map | Table** switch. Table shows the tab's
stations as the shared map table (`useMapTable({ fill: true })`), filling
the map's place: search, sort, column
stats, column picker and CSV as on every map page. Picking a row selects the
station as a map click does. The open table is kept in the URL
(`?table=stations`).

## Weather stations and measured air

Open the Weather stations tab directly with `?view=weather`. The UNBC weather
catalog lists locations, coverage dates, published fields and units, original
downloads, metadata and monthly gzip CSVs. The tab displays one station
and variable at a time at the source interval. It defaults to the last month
of that station's published record and fetches only months intersecting the
chosen date range. A valid range is read as soon as both dates are entered
(there is no Apply step), and the last readings stay up, faded, while the
next range loads. Each interactive window covers up to 92 days to keep the
original-interval chart and table responsive. The original archive link
covers the complete published record. The readings table shows 100
rows a page and scrolls in its pane. Sources, the selected readings as CSV, the
original files and the station metadata are in the observations pane's
three-dots menu (`menuActions`). Beside the station's name, an (i) shows its
location, record, reading counts, time zone and quality codes on hover or tap.

Variable names come from UNBC's per-station data dictionaries (each
station's `MetadataLog.xlsx`, sheet "Params": logger column, parameter,
sensor model, height or depth), kept in `VARIABLE_LABELS` in
`weatherData.ts`. `SV_` columns are the SnowVue10 snow sensor, `SR50AT_` the
SR50AT, and the shortwave, longwave and albedo terms the Apogee SN-500 net
radiometer. Where the dictionary does not settle a meaning the name says only
what is certain: Browntop Mountain's `_2` columns are "second sensor", since
its log lists two anemometers without saying which column is which. Names
sort numerically, so depths read 5, 10, 15 cm. `weatherData.test.ts` pins
every variable the catalog offered in November 2026; a new column UNBC
publishes shows its raw name until it is added there.

Timestamp offsets, source units, multiple quality codes and missing readings
are preserved; units are printed as symbols (Deg C as °C) on screen, and the
CSV keeps them as supplied. The quality code summary, an (i) beside the
reading count, counts supplied codes across the chosen date range;
the filter controls the chart, table and filtered export.
Some codes describe conditions such as nighttime or a station visit. The
filtered CSV keeps the units row and all source columns. François Lake is a
metadata-only station in the reviewed feed.

Nulki Lake and Quesnel Lake West Arm are the two catalog IDs verified as
co-located across the networks. Their comparison has its own pane, shown with the
station and hidden from the layout button; it loads only while shown. It matches the water
feed's daily date labels to the weather station's source calendar dates.
A measured daily air mean requires at least 72 distinct quarter-hour slots
marked Pass. Other sites need reviewed pairings and date conventions before
being used for combined analysis. Weather feed support, attribution and
reuse terms, update cadence, and the provenance of the water feed's supplied
air values remain questions for UNBC.

## Historical streamflow

Open the Streamflow tab with `?view=flow`. It pulls archived daily discharge
from Water Survey of Canada via GeoMet HYDAT for Vanderhoof (08JC001) and
Isle Pierre (08JC002). Choose a Nechako River temperature site independently.
The two charts share their date window and use different vertical units.
With no water station chosen, the discharge chart takes the whole window.
The initial summer 2024 range is a worked example with observations from
both sources. Missing dates stay open and CSV includes the discharge quality
symbol where supplied. The gauge link opens current readings separately.

## Semantics and boundaries

- Station filtering changes the browser/map, not the current comparison.
- Selected stations retain their assigned colors until removed.
- Legend visibility affects the displayed plots and their counts; it does not
  remove the station selection or its CSV observations.
- Date inputs, plot dragging and the navigator share one range. It filters both
  downstream charts and daily CSV rows. Aggregation changes reset that range.
- Monthly/seasonal means require 75% of actual calendar days, including leap
  years. November–February seasons start in November of the preceding year.
- Daily dates are calendar dates, plotted at UTC midnight to avoid time-zone
  shifts. Seasonal plots align month/day against the leap-year 2000 calendar.
- Zero is an observation; missing/nonfinite measurements remain missing. CSV
  includes blank missing values and the source snapshot date.
- Seasonality bands show observed minimum/maximum, not confidence intervals.
- Calendar zoom presets clamp month ends, including leap days.
- Scatter plots require paired air/water observations. Their minimum-air filter
  and zoom are local to that plot. Date-range changes still filter its inputs.

The dev page orchestrates state. `dev-water-temperature/data.ts` holds pure
calculations and `useWaterTemperature.ts` owns transport/cache/selection.
`Charts.tsx` is a domain adapter: it prepares UTC dates, calendar-year lines,
observed ranges and paired observations, then renders toolkit components.

Reusable charts live under `@pgmaps/geo-toolkit/visualizations/react`:
`TimeSeriesChart`, `LineBandChart`, `ScatterPlot`, `ChartViewport`, `XYPlot`
and canvas points. They accept numeric data, stable IDs/colors, axis formatters,
tooltip callbacks and controlled ranges. The toolkit's `/ui` exports
`DashboardToolbar`, `RangeControls`, `SeriesLegend`, `SelectedSeriesList`,
`FullscreenPanel`, `FullscreenButton` and `useElementFullscreen`.
The independent consumer's `/charts` page uses these same compiled exports with
synthetic energy data, numeric hour ranges and two independent workspaces.

The host supplies dates, presets, units, source data, filtering, aggregation,
export transport and layout. There is no water-temperature or station policy
inside the chart toolkit. The existing project-package schema is unchanged.

Basemap appearance is shared through `buildBasemapStyle` in the toolkit's
`/map/map-styles` export; both `/dev/design` and this dashboard use it. Source
tile fetching and named color presets remain host-owned. PGMaps draws its own BC Freshwater Atlas outline and filters station membership against that geometry.

Validate with the focused Vitest calculation tests, TypeScript and ESLint, and
`tests/e2e/water-temperature.spec.ts`. The browser tests stub station data and a
valid MapLibre style, test real marker selection and navigator movement, check
CSV contents and exercise mobile resizing, load retries, simultaneous desktop
graphs, calendar presets, legend visibility, pane collapse, every fullscreen
surface, and seasonal XY dragging.

## Chart interaction audit (2026-10-10)

Compared `TimeseriesChart.vue`, `SeasonalChart.vue`, `ScatterChart.vue` and
`pages/index.vue` at reference revision `ca382f9` against the host adapters and
shared toolkit. Fixed station labels disappearing from timeline tooltips; added
station-colored markers for monthly/seasonal points (including a lone seasonal
mean), period-specific tooltip headings with correct cross-year season dates,
and aggregation-specific axis units. Seasonality now emphasizes the inspected
line in both modes, dims unrelated bands and retains January/December ticks.
Mean & range remains the default. All three charts signal pending data loads,
even with the station pane hidden.

Each chart's three-dots popover has contextual help and PNG/JPEG/SVG/PDF downloads
of its current range/zoom, with title, units, period and station legend. SVG
retains vector lines/axes and embeds the scatter canvas as PNG. PDF embeds a
2× resolution chart image. Downloads are generated locally; no export service
receives the observations. Toolkit capture/options/loading behavior is generic;
PDF packaging, filenames and water-temperature text remain in the host.

The source uses per-chart legends; PGMaps intentionally retains its shared
station visibility control. Its UTC calendar dates, calendar-day coverage and
leap-year alignment also remain intentional corrections to the reference's
timezone/30-day aggregation/ordinal-day behavior. The reference's daily scatter
and its paired-point metadata are preserved without downsampling.

Browser checks verify aggregation markers and hover periods, nonempty rendered
chart pixels in downloaded PNGs (including canvas points), SVG axes/metadata,
PDF image content, fullscreen options/zoom preservation and collapsed-pane
loading. The independent energy consumer exercises the same export helpers and
options dialog through compiled toolkit exports.
