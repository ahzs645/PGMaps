# LiDAR plot catalogue

The explorer passes its registered plot IDs to `PlotCatalog`. The default catalogue contains seven local LiDAR BC 093G086 inventory cores. Optional previews can add Nazko and either or both Revelstoke flights. The catalogue uses local support data and the loaded cloud. It never scans personal libraries or contacts map services. Loading another cloud requires **Preview 3D** or **Open Points**.

## Explore a survey

Search by plot ID, survey, acquisition date, model or available attribute. Sort by name, most source points, newest survey or distance from the loaded plot centre. Distances are great-circle estimates between geographic centres. Each survey has a separate native grid. The two Revelstoke flights cover the same stand. Their alignment has yet to be verified, so the companion row shows **Same stand** in place of a distance.

Use **Source point count** to set the minimum and maximum number of returns in the original survey or inventory core. When multiple survey days are available, **Date and point count** also lets you select the first and last acquisition date. Both ranges include their endpoints. Count filters use original return totals even for sampled previews. Plots with unknown counts stay out of count-filtered results.

Hover or focus a core row to highlight its map footprint. Select a row or map label to inspect the plot. **Locate plot** centres the selection, and **Fit survey** restores the overview. Drag to pan. With the map focused, use arrow keys to pan, plus and minus to zoom and Home to fit. Use Enter or Space on a focused label to select it. **In map view** limits the list to footprints intersecting the viewport, including partial intersections. If the selected plot leaves the map while this filter is on, the first visible result becomes the preview target.

**Preview 3D** opens a point view you can rotate and inspect without leaving the catalogue. The preview reuses the current overview when available. For another plot or a Nazko detail crop, it loads the requested registered overview on demand. The display samples up to 40,000 returns. Closing the preview leaves the filters and selection in place. **Open Points** opens the inspected plot in the explorer.

## Reading the layers

- The 13 July 2024 Prince George survey uses NAD83(CSRS) / UTM zone 10N, EPSG:3157. Inventory support polygons define the 50 m squares. The seven cores have 607,489 returns in total. The small previews and zoomed-in dots are SegmentAnyTree candidate tops at least 5 m high, coloured by normalized height. A sparse core can have no qualifying candidates. Local model labels and counts require field verification.
- The background shows the share of eligible 1 m cells taller than 5 m in each of 924 forestry squares. Roof candidates, buffers and unsupported cells are excluded from this separate product. Coverage varies by square. The background loads only for the matching inventory source. The map remains usable when this optional layer is unavailable.
- The 5 October 2024 Nazko survey uses NAD83 / BC Albers, EPSG:3005. Its 100 m square is divided into 25 cells. With the plot loaded, colours represent the full-run 90th percentile of occupied vegetation voxel heights above terrain. Without the loaded grid, outlines show the layout only. The optional sample contains 199,717 of 20,327,256 returns. See the [preview notes](../DATA.md) for attribution and limitations.
- [Revelstoke pre-thinning 3792](https://3dtrees.earth/datasets/3792) and [post-thinning 3793](https://3dtrees.earth/datasets/3793) use NAD83 / UTM zone 11N, EPSG:26911. Each map outlines that flight's own viewer point envelope, about 79 m on a side. GPS times indicate 6 April 2024 and 10 May 2025, respectively. [DataCite](https://doi.org/10.5281/zenodo.16413783) lists 8 May for the second flight. Rows give the source return counts. The loaded flight also shows its preview count and a thumbnail of sampled heights. ForestMamba and SegmentAnyTree predictions belong to the viewer layer. The field survey is credited to Liam Irwin under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Dates refer to LiDAR acquisition. The catalogue uses no aerial imagery. The survey layers measure different quantities.

## Location inset

The dataset overview uses the same native grid as the Revelstoke map. Its colour scale shows the highest loaded Z in each occupied cell, independent of point filters. Empty cells remain transparent. The coordinate readout follows the crosshair. The arrow indicates grid north. **Fit site** returns to the full footprint, and **Zoom to tile** centres the highlighted Nazko detail.

When structural tables are loaded for a Revelstoke flight, the outline follows that flight's 4 × 4 grid of 20 m cells. This footprint is 80 m wide. The preview colours remain clipped to the smaller viewer point envelope. The grid, envelope and point storage frame each have their own origin.

The inset and structural tiles default to the offline grid. On a public plot, choosing **Map** requests the shared PGMaps basemap for the displayed area. **Satellite** adds Esri World Imagery and requests its source and date at the plot centre. Imagery dates may differ from the survey date. Changing the plot restores the offline grid. User-opened files only show the offline extent of the decoded points. For local metric files with no declared projection, the readout uses X and Y and the arrow follows positive Y.

## Verification

Run `npm exec -- vitest run src/pages/dev-lidar/explorer/catalog src/pages/dev-lidar/explorer/overview/location` from PGMaps. Tests cover inventory and canopy provenance, geographic centres, footprint intersections, model filters, survey dates, sample aggregation, optional registration and basemap privacy. In a browser, select a label with the keyboard, zoom to a plot, enable the extent filter, fit the survey, reset an empty search and open a different plot in Points.
