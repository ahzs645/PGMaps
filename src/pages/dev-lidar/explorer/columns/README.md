# Voxel profiles

In **Voxels**, choose **Source · 0.5 m** to inspect the published survey grid or **Loaded returns** to build a grid from the filtered sample. These views have independent filters. The optional sample overlay in Source leaves the published counts unchanged.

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

**Cubes** is the default. **Centres** draws one count-coloured point at each matching voxel centre to reduce drawing work. Both modes retain every matching record, the selected grid address and the same column profile. The scene uses the south-west corner as its local origin to preserve coordinate precision.

Select a cell to see its count and the profile of matching height bands in that XY column. **Inspect peak** selects the cell with the largest count within the current filters. **Slice at this height** switches to a top view of one band. You can also set both **Band starts above DTM** limits to the same value. Changing the count or height filters clears the selection.

GeoToolkit computes percentiles over **all occupied source voxels** using linear interpolation between point counts. Colour limits control shading independently of the filters.

- 3792 uses linear shading from the 1st to 95th percentile. The external viewer showed an upper display limit of 300. The complete grid yields 168. Select **Custom** and enter 1 and 300 to match the observed limits.
- 3793 uses log₁₀ shading from the 5th to 95th percentile, or 2–537 points per voxel (log₁₀ 0.3–2.7).
- 3794 uses log₁₀ shading from the 5th to 95th percentile, or 1–359 points per voxel (log₁₀ 0.0–2.6).

Switching between linear and logarithmic shading preserves the selection and all counts. Equal steps along a log₁₀ ramp indicate equal ratios. The legend endpoints, custom limits and count filters use points per voxel.

### Sample overlay

The overlay starts **Off**. **RGB** shows measured preview colours where available. **White** highlights the same sample positions. PGMaps checks the survey identity, coordinate system, grid dimensions, resolution and origin against the bundled 1 m terrain residual grid. It also requires full-precision local XY for every sample. Nazko's voxel grid begins 0.5 m east of its terrain grid.

For each preview position, PGMaps subtracts the signed residual of its containing terrain cell from the sampled Z. This correction applies only to the overlay. PGMaps skips missing terrain values, positions outside either grid, negative corrected heights and addresses absent from the filtered source grid. A sample dot selects the published cell at that location. The source grid contains aggregate counts without individual return IDs, so a spatial match cannot establish whether the sample contributed to the count.

The overlay count includes all matched sample positions before depth testing. Multiple samples can fall in one cell. In **Cubes**, a nonempty overlay reduces the drawn edge length to 60% around the original centre to expose more dots. In both modes, the sample dots retain their registered positions and nearer geometry can hide them.

### Checking the counts

The following checks use the [prepared preview](../DATA.md) for Revelstoke 3792. The published totals were summed independently from the occupied addresses. Each preview position was mapped to the grid using its terrain-corrected height.

| Source filter                            | Occupied voxels | Published points | Matched positions out of 162,146 |
| ---------------------------------------- | --------------: | ---------------: | -------------------------------: |
| All                                      |         538,823 |       23,999,010 |                          159,776 |
| Band start 17.5 m                        |          17,212 |        1,180,345 |                            5,121 |
| Same band, at least 100 points per voxel |           3,738 |          721,258 |                            1,349 |

With the last filter, **Inspect peak** selects column 22, row 48, band 36. That voxel contains 2,834 published points and no preview position maps to it. The source count stays at 2,834 with either overlay style.

### Exporting and restoring a view

- **Counts CSV** includes every occupied source cell passing both filters, including cells hidden behind other geometry. Each row records the grid ID, projected centre, height interval and original count. Inspection numbers start at 1. CSV column, row and band indices start at 0. Changing the overlay, rendering mode, palette or camera leaves those rows unchanged.
- **Scene PNG** captures the camera view with the rendering mode, source totals, filters, colour scale, coordinate system and attribution. When sample dots are present, the annotation identifies their style and matched count separately.
- **Share view** produces a portable view code. Open the same survey, attach its matching `.pgmaps` file if needed, then choose **Share view → Open a view code**. The code restores the rendering mode, overlay style, filters, active colour limits, shading, palette and its direction, camera and selected source grid ID. Restoration checks that the ID exists and passes the filters. The code contains no survey files.

Switching to **Points** and back to **Voxels → Source** on the same plot restores the most recent settings and selection. Exact camera values and inactive custom colour limits stay in the current plot session. Shared camera values use up to four decimal places.

## Explorer sample

**Sample grid** uses filtered loaded returns before the draw limit. In surface mode, the column includes finite negative residuals. In voxel mode, the profile reports how many fall below the zero grid origin and leaves them out. A grey bar is below the display minimum. Selecting it shows the band count without moving the picked voxel. Choose **Inspect a contributing return** to open one of the band's returns in **Points**. Gaps have no implied state.

Select a bar, use the lower and higher buttons, or focus the chart and press the arrow keys, Home or End. On extremely tall columns the chart resolves overlapping bars by the largest individual count in the pixel, while keyboard and button navigation retain every occupied band.
