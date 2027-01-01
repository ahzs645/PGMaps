# GraphKit chart rendering

Use GraphKit for the chart itself. PGMaps supplies measurements, units, reference limits, time-zone formatting and selected IDs. Geo-toolkit measures the viewport and connects chart events to maps, cards, dialogs and other application controls. A report editor receives an isolated copy. A map, a CAD drawing and a scientific analysis each retain their own controls.

## Check the three example pages

These links point to production. For branch verification open the same paths on the development server. Inspect the plot root in the active tab. A report action or a single SVG mark cannot identify the full renderer.

| Page | GraphKit plot | What to check |
| --- | --- | --- |
| [BCER dashboard](https://pgmaps.ahmadjalil.com/dev/bcer/?view=dashboard) and well details | `CartesianPlot` through `CartesianChart` | Focus fiscal bars, press Home and Right. Pick a ranked area with Enter. On a well, hide Oil and right-click the chart for Report figure to check the visible series. |
| [Air quality, PM2.5 at E230557](https://pgmaps.ahmadjalil.com/dev/gov/air/?view=pm25-24hr&id=E230557) | `Timeline` through `TimeSeriesChart`. AQHI uses `TimelineColumnChart`. | If a station lacks the requested pollutant, check the notice and the displayed unit. [Smithers E315110](https://pgmaps.ahmadjalil.com/dev/gov/air/?view=pm25-24hr&id=E315110) is another PM2.5 check. Adjust the range and reopen the report. The objective is a reference. Missing AQHI bins must be distinct from low values. |
| [Water temperature, weather stations](https://pgmaps.ahmadjalil.com/dev/water-temperature/?view=weather) | `Timeline` for main observations and co-located comparisons. Right-click the main chart for **Time series figure**. | Change variable, quality filter and range. Compare timestamps, missing readings and units with the exported copy. |

## Rendering contract for phases 21–26

| Phase | Shared implementation | Application checks |
| --- | --- | --- |
| 21 | GraphKit `Timeline` and `Navigator` use ordered numeric positions. Supply a time axis for timestamps, preserve null samples, and pass the selected range and callback for a navigator. | For air, weather, streamflow and water comparisons, drag in either direction, pan, resize, reset and use the keyboard on both handles. Check time zones against the source. |
| 22 | `TimelineColumnChart` forwards one row per interval, a class colour function and a missing label. GraphKit draws columns and hatches missing bins. | Check AQHI 10+, missing hours and patch evolution in block planning. |
| 23 | `LineBands` draws a supplied lower and upper bound around the line, breaking at gaps. `Timeline` supports horizontal shaded bands, thresholds and gradient fills. | Check water seasonality, forecasts, stand trends, climate vulnerability, Sentinel imagery and AQMap. The host defines each interval and its meaning. |
| 24 | `XYFrame` and the indexed canvas use the same projection. `ScatterPlot` keeps the original observation for tooltip callbacks. | Check paired water and Nechako data, spatial patterns, AQMap validity classes, the identity line and zoom. |
| 25 | `TimelinePlot` accepts a right-axis series alongside the default left axis. Each side has an independent domain. Air history uses one axis per unit. If both units have objectives or more than two units are selected, it links separate plots to the same time window. The report groups readings and objectives by unit. | In Nechako monitoring, compare left and right units, UTC timestamps, gaps and extrema after changing between lines and columns. |
| 26 | GraphKit supplies the rendering code. Geo-toolkit compiles it into the independently installable package. | Run the dependency check below. Check a packed consumer and the standalone builds when changing package boundaries. |

Keep the GraphKit revision in `vendor/graph-kit` aligned with `packages/geo-toolkit/src/graph-kit`. Initialize recursively with `git submodule update --init --recursive`. Check GraphKit first, then Geo-toolkit independently. Once toolkit CI passes, update PGMaps, rebuild with `npm run toolkit:build` and verify the applications. The packed toolkit needs no Git checkout at runtime.

## Source inventory

Run these commands at the PGMaps root with the pinned toolkit checked out.

```sh
node scripts/graphkit/audit.mjs --check
node scripts/graphkit/audit.mjs --engines
node scripts/graphkit/audit.mjs --engines --json
node scripts/graphkit/audit.mjs --json
```

The check rejects Recharts runtime imports, package dependencies and lockfile installs in PGMaps and Geo-toolkit. The renderer reports list files, component names and statically reachable routes. The last command adds panel, popup, editor and drawing candidates. At this revision there are 67 content routes and 15 redirects. The scan follows literal imports and known JSX names. It can miss renamed components and runtime composition. Each file can supply multiple charts or serve several pages. A reachable file can be behind a tab, data requirement or dialog.

| Runtime files directly importing Recharts | Before the Cartesian migration | After the Cartesian migration | After phases 21–26 |
| --- | ---: | ---: | ---: |
| PGMaps web | 11 | 3 | 0 |
| Geo-toolkit | 5 | 5 | 0 |

### GraphKit now renders these charts

| PGMaps source under `src/pages` | Shared feature used | What stays in the page |
| --- | --- | --- |
| `dev-bcer/charts.tsx` | Columns, grouped bars, lines, rankings, controlled legend | Unit conversion, well and area IDs, visible-series report |
| `forestry-castor/ResultsPanel.tsx` | Harvest bars with target and optional dashed comparison, stock lines | Scenario alignment, baseline selection and timber calculations |
| `forestry-castor/DisturbancePanel.tsx` | Multiple percentage lines | Period aggregation and grouping |
| `forest-drought/PublishedExplorer.tsx` | Per-period colour and fixed ratio ticks | Published values, focus period and table |
| `forest-drought/CustomCalculator.tsx` | Scenario lines with point markers | Soil regime and simulation results |
| `dev-forestry-fresh/regional/Crews.tsx` | Signed stacked bars and pinned row | Day slider, assignment totals and all 130 numeric export positions |
| `dev-forestry-fresh/terrain/Terrain.tsx` | Numeric distances and fitted vertical extent | Terrain sampling, grade and movement replay |
| `dev-lidar/RoofInspectionPanel.tsx` | Two elevation profiles with missing samples | Selected roof patch and terrain data |

Use `src/components/CartesianChart.tsx` as the measured host. Give each series a stable ID and keep a position for each source row, including nulls. Use numeric x values for physical distances. Row selection returns a **source index** so two identically formatted dates can still select different observations. The report editor takes an isolated copy on opening. BCER sends visible series to that copy. Edits inside the copy leave live selections and calculations intact. Some print compositions differ from the interactive chart, including CASTOR's line-based harvest report.

## Other hosts

Aethmodular retains scientific fits, filters, excluded readings and overlays. BrandKit handles recipes and page placement. NALS Report owns laboratory qualifiers, financial units and document composition. These applications use the shared figure and editing APIs. Specialist drawing layers can coexist with GraphKit. PGMaps mobile keeps its editable-file sharing path. Touch testing on physical devices and direct mobile PDF generation are separate work.

When changing a chart, compare signs, source order, duplicate labels, gaps, selected IDs and report contents. Exercise narrow and wide cards, focus, pinned popups and reopening an edited copy. Browser suites remain manual.
