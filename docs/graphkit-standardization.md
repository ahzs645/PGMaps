# One chart renderer across the applications

GraphKit should own chart scales, axes, label layout, drawing, hit testing, keyboard navigation, legends and portable figures. PGMaps supplies observations, units and selected IDs. Geo-toolkit can keep the map, viewport, card stack, dialogs and linked application events. Give embedded charts the same renderer as full pages through the existing provider boundary. A map, a CAD drawing and a scientific analysis each still need their own controls.

## Status of the three example pages

| Open this view | Renderer on PGMaps main at `38e48119` | Change in this migration | How to check |
| --- | --- | --- | --- |
| [BCER dashboard](https://pgmaps.ahmadjalil.com/dev/bcer/?view=dashboard) and well details | GraphKit marks inside Recharts | GraphKit now supplies the complete chart, including scales, keys, readout and selection | Focus fiscal bars, press Home and Right. Pick a ranked area with Enter. On a well, hide Oil and open Report figure to check the visible series. |
| [Air quality, PM2.5 at E230557](https://pgmaps.ahmadjalil.com/dev/gov/air/?view=pm25-24hr&id=E230557) | `History.tsx` uses Geo-toolkit time series with a Recharts navigator and GraphKit marks | Remains mixed. The adjacent AQHI view uses hourly columns. | Select 30-day history, zoom the time window, switch metrics and reopen the figure. The objective is a reference, never a reading. |
| [Water temperature, weather stations](https://pgmaps.ahmadjalil.com/dev/water-temperature/?view=weather) | `WeatherStations.tsx` → `Charts.tsx` → toolkit time series | Remains mixed. The main observations already have a **Time series figure** action. A co-located water station is optional. | Change variable, quality filter and range. Compare timestamps, missing readings and units with the exported copy. |

The URLs point to deployment targets. To verify a migration, use the branch under test. An SVG child marked `data-graphkit="line"` proves who drew that line. The new plot has a `data-graphkit="cartesian"` root and no Recharts wrapper inside that chart. A report button alone says nothing about the live engine.

## Source inventory

Run these commands at the PGMaps root with the pinned toolkit checked out.

```sh
node scripts/graphkit/audit.mjs --engines
node scripts/graphkit/audit.mjs --engines --json
node scripts/graphkit/audit.mjs --json
```

The first two list files, dependencies or component names and statically reachable routes. The third adds panel, popup, editor and other drawing candidates. At this revision there are 67 content routes, 15 redirects and 266 files hosting UI surfaces. 142 of those files use dialog, drawer, sheet, modal, popup or popover components. A route may load a shared file without showing every component in it. The scan follows literal imports and known JSX names. It can miss renamed components, runtime composition and other engines. A blank route can mean a package boundary or a consumer outside the dev router. Popup states and runtime coverage require separate browser tests.

| Runtime files with a direct Recharts import | Before | After this change |
| --- | ---: | ---: |
| PGMaps web | 11 | 3 |
| Geo-toolkit | 5 | 5 |
| Combined | 16 | 8 |

These are unique source files. One file can expose several charts. There are also 13 application files referencing the four toolkit chart components, including wrappers. Avoid adding those to the direct import count.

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

## Remaining work in dependency order

The next change should target PM2.5 and weather together. They use the same time-series contract. Prove that contract before replacing the other interaction types.

| Stage and files still importing Recharts | Feature to implement in GraphKit | Acceptance test |
| --- | --- | --- |
| 1. Geo-toolkit `TimeSeriesChart.tsx` and common `axes.tsx` | Controlled numeric domain, date ticks in the caller's time zone, reference guides, quality markers, nearest-sample hover, draggable navigator and keyboard-adjustable handles. Keep the domain in source units. | At E230557 and in weather, drag both ways, reset, resize and change data. Compare the hovered row, visible time range, units, gaps and exported timestamps. Include streamflow and measured comparison. |
| 2. Geo-toolkit `TimelineColumnChart.tsx` | Reuse that navigator for binned and stacked columns, interval labels, per-bin colours and empty bins. | AQHI keeps its 10+ class and empty hours. Block-planning patch evolution retains its selected window. |
| 3. Geo-toolkit `LineBandChart.tsx` and PGMaps `maps/aqmap/components/MonitorPlotChart.tsx` | Uncertainty ribbons, shaded intervals, gradients, reference areas and zoomable x/y domains. | Check seasonal water bands, point forecast, stand trends, climate vulnerability, Sentinel imagery and AQMap thresholds. No ribbon crosses a gap. |
| 4. Geo-toolkit `ScatterPlot.tsx` and PGMaps `maps/aqmap/components/MonitorScatterChart.tsx` | A common coordinate transform for SVG guides and high-density canvas points, indexed hover, zoom, fit guides and paired selections. | Compare point counts and selected IDs at two pixel ratios in water comparisons, Nechako forms, spatial patterns and AQMap. Measure pan and hover against the existing canvas implementation. |
| 5. PGMaps `maps/nechako/PortalMonitoring.tsx` | Independent left and right value scales, irregular timestamps and aligned columns or lines. | Compare both units, extrema, missing intervals and timestamps on a long series. Confirm axes cannot be confused or silently rescaled together. |
| 6. Package cleanup | Remove unused Recharts axes, fallback paths and dependencies after the last consumer migrates. | Scan both source trees, inspect production bundles, test the packed toolkit in its independent consumer, build PGMaps and verify standalone exports. |

Add the shared implementation in GraphKit first. Expose it through an optional toolkit renderer contract without importing PGMaps, its data or its aliases. Run Geo-toolkit CI before changing the PGMaps pin. Preserve a working independent toolkit consumer. Replace selectors tied to Recharts internals in `gov-air.spec.ts` and `water-temperature.spec.ts` with checks of visible readings, domain changes, handles and selection. Keep browser suites manually dispatched.

### Across the other applications

The merged web sources reviewed below had no direct Recharts import. That only answers the dependency question. Each has its own interaction and document model.

| Application and revision | Integration point | Next reusable step |
| --- | --- | --- |
| Aethmodular `4f8c52d` | `gallery/app/src/components` includes shared axes, hit layers, spectra, matrix components and `ReportFigureEditor.tsx` | Reuse the common axes and gestures where they match. Keep scientific fits, filters and overlays as typed layers receiving the same projection. Preserve excluded readings and the frozen report selection. |
| BrandKit `dc2cab1` | `src/app/views/DocumentChart.jsx` and `src/recipes/graph.js` | Use shared display settings from the figure, then round-trip chart JSON through document insert and re-edit. Preserve the recipe and page layout. |
| NALS Report `f2e2f60` | `src/components/builder/data/ChartEditorModal.tsx`, finance reports and `src/lib/lab-figures.ts` | Verify common fields in basic and advanced editing. Keep financial units, lab qualifiers and detection limits in the source model. |
| PGMaps mobile | Portable figures and mobile chart hosts | Keep editable-file sharing. Verify touch, accessible selection and local PDF support on devices before declaring device parity. |

For each migration compare values, signs, source order, duplicate labels, gaps, selected IDs and report contents. Exercise narrow and wide cards, light and dark themes, focus, touch, pinned popups, reopening an edited copy and vector PDF output. Record load time, hover latency and export time on identical datasets. Move one family per review so a failing chart can stay on its current adapter while the shared gap is fixed.
