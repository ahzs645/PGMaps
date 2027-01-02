# Find plots

`PlotFinder` is a dialog over the explorer's scene, which stays mounted behind it. It lists the published plots beside a map and shows a 3D preview of the selected one. On a phone it fills the screen, with a **Map | List** switch.

Ten plots are listed: seven LiDAR BC 093G086 inventory cores, the Nazko plot and the two Revelstoke flights. The cores open from files on this site. Nazko and Revelstoke need the PGMaps survey file (.pgmaps). Without it they stay on the map and in the list, marked **Needs a local file to open**.

## Any square of the survey

The outline on the map is LiDAR BC tile 093G086. A click in it that is not on a plot selects the 50 × 50 m square there. Squares continue the grid of the seven cores, so `20-10` is the 21st from the west and the 11th from the south, and `#plot=20-10` opens it. **Open square** reads 2–12 MB (usually about 5) of the [published point cloud](../../../DevLidar.tsx), the one that the LiDAR map draws. Nothing is read before that. No tree model was run there, so the explorer [finds the trees itself](../DATA.md#trees-found-in-the-browser). Squares are not in the list, except the open one. They need a connection, also in a saved copy of the explorer.

On two of the cores, 13-21 and 11-11, the square read this way had 99.97% and 99.99% of the core's returns, 2–3 mm apart on average. Its heights differ from the core's by 0.06–0.09 m (root mean square), because the ground is fitted in the browser. Return numbers above 7 and fractions of a degree in the scan angle are not in the published cloud. A return's ID is its place in that cloud, not its row in the original file.

## Map and privacy

- The map is the site's own MapLibre map. Opening the finder requests its online basemap, Map or Satellite, for the area on screen. The view starts on all published plots in British Columbia.
- Only published positions reach the map (`plotPlaces.ts`): the inventory's support polygons, and constants in the code for Nazko and Revelstoke. An opened file is listed as **Local file · not on the map**. `PlotMap` receives none of its name, position or points.
- If the basemap fails, a notice says so. Markers, footprints and the list use bundled data and keep working.
- Plots that are close on screen share a marker, which zooms in. The two Revelstoke flights cover the same stand, so they share one marker with a button per year at every zoom.
- **Map layers** has two optional layers from bundled data. _Canopy above 5 m_ is the share of eligible 1 m cells in each of 924 forestry squares. Roof candidates, buffers and unsupported cells are left out. _Candidate tree tops_ shows the SegmentAnyTree tops from zoom 14. Model labels and counts need field checks.

## List and card

Search by plot ID, survey, date, model or attribute, and filter by survey, model, date and source point count. Ranges include both ends. Count filters use the original return totals, even for sampled previews. **In map view** keeps the footprints that touch the visible map. Distances are great-circle estimates from the current plot's centre. The Revelstoke companion shows **Same stand** because the alignment between flights is unverified.

Hovering a row highlights its marker and footprint, and the other way round. Selecting either moves the map there and opens the card. Only then is the plot's overview read, by a worker that stops when the selection changes. The bundled thumbnail fills the space until the points are ready. The current plot reuses the loaded cloud. The preview samples up to 40,000 returns and can colour by height or by tree ID. **Open plot** loads it in the scene.

## Sources

- Prince George, 13 July 2024: NAD83(CSRS) / UTM zone 10N, EPSG:3157. The seven 50 m cores have 607,489 returns in total. Thumbnails show SegmentAnyTree candidate tops at least 5 m high, and a sparse core can have none.
- Nazko, 5 October 2024: NAD83 / BC Albers, EPSG:3005, 100 m square. The sample has 199,717 of 20,327,256 returns. With the plot loaded, its thumbnail shows the 90th percentile of vegetation height in 25 cells. See the [preview notes](../DATA.md).
- [Revelstoke 3792](https://3dtrees.earth/datasets/3792) and [3793](https://3dtrees.earth/datasets/3793): NAD83 / UTM zone 11N, EPSG:26911. Each footprint is that flight's viewer point envelope, about 79 m on a side. GPS times give 6 April 2024 and 10 May 2025. [DataCite](https://doi.org/10.5281/zenodo.16413783) lists 8 May for the second. The field survey is credited to Liam Irwin under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Location inset

The dataset overview uses the survey's native grid. Its colour scale shows the highest loaded Z in each occupied cell, independent of point filters. Empty cells remain transparent. The coordinate readout follows the crosshair. The arrow indicates grid north. **Fit site** returns to the full footprint, and **Zoom to tile** centres the highlighted Nazko detail.

When structural tables are loaded for a Revelstoke flight, the outline follows that flight's 4 × 4 grid of 20 m cells. This footprint is 80 m wide. The preview colours remain clipped to the smaller viewer point envelope. The grid, envelope and point storage frame each have their own origin.

The inset and structural tiles default to the offline grid. On a public plot, choosing **Map** requests the shared PGMaps basemap for the displayed area. **Satellite** adds Esri World Imagery and requests its source and date at the plot centre. Imagery dates may differ from the survey date. Changing the plot restores the offline grid. User-opened files only show the offline extent of the decoded points. For local metric files with no declared projection, the readout uses X and Y and the arrow follows positive Y.

## Verification

Run `npm exec -- vitest run src/pages/dev-lidar/explorer/catalog src/pages/dev-lidar/explorer/overview/location` from PGMaps. The unit tests cover filters, footprints, the file-only plots and that an opened file never reaches the map. `tests/e2e/lidar-catalog.spec.ts` runs the dialog with the basemap blocked.
