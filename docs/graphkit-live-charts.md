# GraphKit on the dev pages

Open the **Report figure** action beside a chart, then **Edit report figure**. Tight spaces such as station panels and pinned condition cards use a chart icon with an accessible name. In the weather station view, choose a station and use **Time series figure** directly below the observations.

The editor takes a snapshot when opened. Editing labels, grid, series visibility, line styles, points or guides changes the copy. The underlying station, map selection and scientific inputs stay linked to the live view. Close the dialog and reopen it after changing the selection. An edited chart can be saved as JSON and reopened. Hiding a panel series affects SVG and PDF. The complete source readings are still present in JSON and CSV.

## Where to check

| View | What to try |
| --- | --- |
| BCER dashboard and well detail | Inspect the monthly line and fiscal bars, open a copy and add a guide. Select a ranked bar to navigate. |
| Government air quality, PM2.5 station E230557 | Inspect the history chart. The objective is a guide and stays out of the observations. |
| Water temperature | Scrub the timeline, select years, zoom the paired scatter plot and open each chart's action. |
| Water temperature, Weather stations | Select the measurement, filter quality flags and zoom. The figure uses the original observation times and the displayed time zone. A matching water station is optional. |
| Corridor watch | Pin a reading, then open the chart icon on the card. The pinned reading survives closing the editor. |
| LiDAR change | Open the grouped height histogram and compare the two survey series. |
| Trace | Select a material slice or its legend entry. Inspect the declared and measured weights by grouping. |
| Viewshed and legal review | Compare the terrain skyline with the sun. Filter legal cases and export the visible findings by case. |
| Block planning, visual quality and road design | Inspect patch trends, visible ground by zone, profiles, grade histograms, haul cost and earthwork. The application keeps the engineering annotations and calculations. |

## Rendering and ownership

See the [renderer inventory](graphkit-standardization.md) for the shared plot types, integration checks and dependency audit.

- BCER, FRESH, CASTOR, forest drought and the LiDAR roof profile use GraphKit's `CartesianPlot` through the measured `CartesianChart` host. Arrow keys inspect readings. Enter selects an interactive row. BCER multi-series legends control which series enter a new report copy.

- Air, water, forecasts, block planning, climate, AQMap and Nechako use the toolkit's measured chart hosts. GraphKit supplies scales, axes, date navigation, uncertainty bands, hit testing, dual axes and indexed canvas points. The toolkit passes zoom and selection changes to the owning workspace.
- Use the same chart hosts inside dialogs and portals. For bespoke layers, import drawing functions from `src/lib/chartMarks.ts`. Pass projected coordinates to them and unprojected measurements to the report builder. Preserve missing values, selection keys and sample order.
- Keep map content, scientific overlays, engineering drawings, CAD manipulation and non-chart indicators with their host. A figure can coexist with these layers. The shared renderer does not replace the entire interactive interface. Field's DOM charts retain their existing renderer when the web-only projection callback is absent.
- Use `AnalysisFigureButton` for a lazily built figure or `ReportFigureFiles` for one already available. Place actions outside other buttons and outside clipped chart viewports. The editor and PDF writer load on demand.
- Every chart carries a figure action, a hand-drawn one too. A narrow gutter or a panel header takes the `compact` icon. Keep it out of a legend or readout that folds away.
- No chart draws a focus ring or outline. `src/index.css` clears it for everything GraphKit draws; a hand-drawn chart takes `outline-none`. Keep it focusable, and let its cursor and readout show the keyboard position. A mark that is a button inside a chart shows focus by its own stroke, opacity or background.

## Repeat the inventory

From the repository root run `node scripts/graphkit/audit.mjs` for the route table or add `--json` for component paths, import edges and UI names. The script follows value imports and literal dynamic imports from the dev routes and reports redirects and common shell components separately. A module can be shared by many routes. A nonzero count means a module is reachable in the source. It can be behind a tab, dialog, data requirement or another exported function in the same file. Zero means the scan found no matching component. Inline SVGs and canvases are candidates for review, including map graphics and icons.

At review time the router contained 67 dev route entries and 15 redirects. The scan found shared drawing code reachable from 45 entries and figure controls from 46. The forestry landing page reaches a planning report with a figure through its report dialog. The inventory includes 271 files hosting panels or other UI surfaces, of which 139 use dialog, drawer, sheet, modal, popup or popover components. These are source counts. They do not measure unique charts or opened dialogs.

The focused browser cases live in `tests/e2e/graphkit.spec.ts`, `corridor.spec.ts`, `gov-air.spec.ts` and `water-temperature.spec.ts`. Use the normal Playwright setup with a built toolkit and the pinned submodules. Browser suites remain manual.
