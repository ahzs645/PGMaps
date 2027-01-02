# Voxel profiles

**Source voxels** shows the survey's published 0.5 m grid. Turn it on from **Raster** or in **Layers**. It is a layer of the 3D scene, so the returns, surface and raster sheets can be shown with it. The separate **Voxels** layer builds a grid from the filtered loaded returns. Each has its own filters.

## Published grids

PGMaps repacks the occupied voxel addresses and point counts supplied by 3Dtrees.earth for Liam A.K. Irwin's [Revelstoke surveys](https://doi.org/10.5281/zenodo.16413783) and [Nazko survey](https://doi.org/10.5281/zenodo.16413742) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Included points are the sum of all published counts after the survey's exclusions.

| Survey                                      | EPSG  | Grid           | Occupied cubes | Included points | Full count range | 1st–95th percentiles |
| ------------------------------------------- | ----- | -------------- | -------------: | --------------: | ---------------: | -------------------: |
| [3792](https://3dtrees.earth/datasets/3792) | 26911 | 159 × 159 × 61 |        538,823 |      23,999,010 |          1–2,834 |                1–168 |
| [3793](https://3dtrees.earth/datasets/3793) | 26911 | 159 × 159 × 55 |        284,843 |      35,839,882 |          1–4,587 |                1–537 |
| [3794](https://3dtrees.earth/datasets/3794) | 3005  | 201 × 201 × 40 |        233,002 |      19,873,539 |          1–3,162 |                1–359 |

Grid addresses increase by column, then by row from north to south, then by height band. The north-west corner and step come from the product transform. Each 0.5 m band includes its lower edge and excludes its upper edge. Heights are measured above the survey's digital terrain model (DTM).

PGMaps validates the transform, grid dimensions, address order, positive counts and totals before rendering. **Source accounting** reports the original survey totals, including points outside the domain and below the DTM. The occupied entries have no cell-by-cell validity mask. Gaps can reflect filters, exclusions or a lack of recorded points. Missing addresses remain unknown. Counts alone cannot determine occlusion or wood volume.

### Display and inspection

**Cubes** is the default. **Centres** draws one count-coloured point per voxel, which is lighter. Both keep every matching record and the same column profile. **Gaps between cubes** draws smaller cubes around the same centres, so returns inside them show. It is offered for up to 300,000 matching voxels. Above that, asking for gaps shows centres.

Building the cubes of a large survey takes a moment, so the centres appear first and the cubes replace them. Neighbouring cubes share no drawn faces, and the picture is the same as with them.

The published bands are measured above the 1 m terrain grid, while the scene's returns keep small residuals of that terrain. Each column is raised by the terrain value beneath it, so voxels and returns line up. This needs the survey's own terrain grid, with matching coordinate system, size, resolution and origin. Nazko's voxel grid begins 0.5 m east of its terrain grid. Without a matching grid the voxels stand at their own heights and the row says so. Counts, band heights and exports are never changed by this.

Select a voxel in the scene to see its count and the profile of matching height bands in its column. **Inspect peak** selects the voxel with the largest count within the filters. **Slice at this height** shows that band alone, and **Show all heights** brings the others back. The camera stays where it is. Choose **Top** in the view menu to look straight down on a slice. You can also set both **Band starts above DTM** limits to the same value. A selection is cleared when a filter hides it.

GeoToolkit computes percentiles over **all occupied source voxels** using linear interpolation between point counts. Colour limits control shading independently of the filters.

- 3792 uses linear shading from the 1st to 95th percentile. The external viewer showed an upper display limit of 300. The complete grid yields 168. Select **Custom** and enter 1 and 300 to match the observed limits.
- 3793 uses log₁₀ shading from the 5th to 95th percentile, or 2–537 points per voxel (log₁₀ 0.3–2.7).
- 3794 uses log₁₀ shading from the 5th to 95th percentile, or 1–359 points per voxel (log₁₀ 0.0–2.6).

Switching between linear and logarithmic shading preserves the selection and all counts. Equal steps along a log₁₀ ramp indicate equal ratios. The legend endpoints, custom limits and count filters use points per voxel.

### Returns with the voxels

Show the **Points** layer to see the loaded returns in place. They keep their own colours and filters, which do not change the published counts. The source grid holds aggregate counts without return IDs, so a return inside a voxel cannot be shown to have contributed to its count.

### Checking the counts

The following checks use the [prepared preview](../DATA.md) for Revelstoke 3792. The published totals were summed independently from the occupied addresses.

| Source filter                            | Occupied voxels | Published points |
| ---------------------------------------- | --------------: | ---------------: |
| All                                      |         538,823 |       23,999,010 |
| Band start 17.5 m                        |          17,212 |        1,180,345 |
| Same band, at least 100 points per voxel |           3,738 |          721,258 |

With the last filter, **Inspect peak** selects column 22, row 48, band 36, which contains 2,834 published points.

### Exporting and restoring a view

- **Counts CSV** includes every occupied source cell passing both filters, including cells hidden behind other geometry. Each row records the grid ID, projected centre, height interval and original count. Inspection numbers start at 1. CSV column, row and band indices start at 0. The display mode, palette and camera leave those rows unchanged.
- **PNG** in **Data & export** saves the scene. While the layer is shown, the picture also carries the source totals, filters, colour scale, coordinate system and attribution.
- **Share view** keeps the display mode, gaps, filters, active colour limits, shading, palette and its direction, and the selected voxel. Restoration checks that the voxel exists and passes the filters. The code contains no survey files. Older links and codes of the former Source page open the same voxels here.

## Explorer sample

**Sample grid** uses filtered loaded returns before the draw limit. In surface mode, the column includes finite negative residuals. In voxel mode, the profile reports how many fall below the zero grid origin and leaves them out. A grey bar is below the display minimum. Selecting it shows the band count without moving the picked voxel. Choose **Inspect a contributing return** to open one of the band's returns in **Points**. Gaps have no implied state.

Select a bar, use the lower and higher buttons, or focus the chart and press the arrow keys, Home or End. On extremely tall columns the chart resolves overlapping bars by the largest individual count in the pixel, while keyboard and button navigation retain every occupied band.
