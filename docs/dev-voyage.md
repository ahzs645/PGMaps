# Voyage replay

Open **Dev Library → Voyage replay** at `/dev/voyage`. The 25.8-second clip follows a ship up the Scheldt to Kallo Lock at the Port of Antwerp. It starts muted and loops. The page respects the browser’s reduced-motion preference by starting paused.

Pause and drag the timeline, click along the route or scrub the clearance chart. **Plan** shows the same depth model from above. Change the draught to compare the whole passage with another vessel loading. **Reset draught** restores 5.9 m.

## Map and graph controls

- The replay follows the PGMaps theme. Use the sun or moon in the navigation bar, or **Main menu → Light mode / Dark mode** on a phone. The map, instrument overlays, graph and cross-section update in place. The bathymetry colour scale stays fixed so a depth means the same thing in either theme.
- Zoom and pan the PGMaps route map to inspect a bend. **Fit full route** brings the whole passage back into view. Click near the track to jump to that part of the clip. A browser without WebGL shows a fixed overview that still supports seeking.
- Select **Clearance**, **Depth** or **Level** to hide or show each line. All three use metres. The horizontal axis shows seconds into the clip. Hover to inspect values, drag to seek, or focus the chart and use the arrow keys to step by a tenth of a second.
- Expand **Under-keel clearance** for a larger plot. Its three-dot menu exports the visible series and playhead as an SVG in the current theme. The CSV contains all three reconstructed readings at the selected draught, including hidden series.
- For a quick comparison, pause at 12.5 seconds and increase the draught to 17 m. The clearance drops below zero and the cross-section marks keel contact.

## What the view measures

The player uses elapsed time in the accelerated film. Speed and heading come from the instruments in the film. Distances divided by playback seconds would give the wrong speed.

`src/pages/dev-voyage/voyage.ts` stores approximate readings at half-second intervals with extra depth samples around rapid changes. Between observations it interpolates the readings linearly and the vessel position along a cubic curve. The position is a visual match to the inset route. The recording supplies neither a GPS track nor a hydrographic grid.

The clearance calculation uses positive charted depth below lowest astronomical tide (LAT), plus water level above LAT, minus vessel draught. At 12.5 seconds, 11.7 m + 4.6 m − 5.9 m gives 10.4 m. A draught of 17 m at the same point gives −0.7 m. The model omits squat, waves, heel and other dynamic effects. **Do not use it for navigation.**

## Sources and rendering

- `public/media/voyage/scheldt.webm` contains the bow view cropped from the supplied OptiRiver recording (528 × 242 at x = 96, y = 10). The source credits MDK Vlaamse Hydrografie via OptiRiver for depth. This crop retains the original frame rate and timing. The footage remains third-party material.
- `public/media/voyage/scheldt.webp` is a local illustration rendered from [OpenFreeMap](https://openfreemap.org/) zoom 11 tiles using the [OpenMapTiles](https://openmaptiles.org/) schema and [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). It covers 1120 × 640 map units at three pixels per unit. The point 4.275° E, 51.32° N is at (560, 310), with north up and approximately 29 metres per unit. The alpha channel marks water with zero opacity. Preserve it when replacing the illustration.
- `terrain.ts` uses the shoreline mask to taper the sampled channel depths towards the banks, adding illustrative relief away from the vessel. The colour scale shows metres below LAT. The camera exaggerates vertical relief and zooms in as the lock narrows. Unmodelled water stays grey-blue.
- The route uses the PGMaps MapLibre adapter and GeoToolkit route, marker and scale components. GeoToolkit also measures the chart with `ChartViewport` and `SizedChart`, provides `SeriesLegend` and captures the SVG export.
- GraphKit’s `Timeline` draws the axes, lines, playback cursor, hover marker and zero-clearance reference. The band below zero shows the range where the model predicts contact. The scale covers all three lines even when some are hidden. The cursor follows the nearest interpolated frame at 30 fps. Hover and keyboard seeks use tenths of a second. CSV exports preserve the original sample times.
- GraphKit’s `sectionFrame` and `SectionLayers` draw the water, surface, LAT and riverbed. The ship and dimension arrows use the same vertical scale, with zero at the surface. The width of the vessel is schematic.
- The camera, map, cross-section, terrain and profile share the video clock. All assets load locally with the page. Seeking the clip does not require a tile server.

## Development

Initialize the matching GraphKit revisions with `git submodule update --init --recursive vendor/graph-kit packages/geo-toolkit` on an existing checkout. A recursive clone already includes them. PGMaps imports the pinned TypeScript sources directly and supplies React and D3. The replay enables GeoToolkit’s `includeOverlays` option so the exported chart retains the controlled playback cursor.

See [Voyage replay layer measurements](map-layer-loading.md#voyage-replay) for the map drag and zoom check.

Run `npx vitest run src/pages/dev-voyage src/spaRoutes.test.ts` for calculation and route checks. Run `npx playwright test tests/e2e/voyage.spec.ts` for playback, map, canvas, draught, theme switching, graph interaction, exports and phone layout checks.
