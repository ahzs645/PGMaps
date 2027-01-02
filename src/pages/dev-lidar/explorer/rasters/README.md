# Raster layers

In the [LiDAR explorer](../DATA.md), choose a grid from **Raster**, or turn on **Raster layers** in **Layers**. On a phone, tap the layers button on the scene. The grids are stacked below the points, voxels and surface of the same scene. To compare ground and canopy, pick a cell and read every sheet there. Use **Options → Show only this raster** when one sheet obscures another.

## Choose a plot

| Data available                       | How to open it                                                                                                            | What the stack contains                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| BC inventory                         | Select one of the seven cores in the ordinary PGMaps app.                                                                 | Terrain, surface and canopy estimates computed from the core returns.                                                                        |
| Revelstoke 3792 and 3793, Nazko 3794 | Use a private review build with the surveys included, or choose **Open survey file…** and select `Forest-surveys.pgmaps`. | The native grids included in the survey, one-metre grids derived from the loaded sample and the paired structural tables.                    |
| Nazko only                           | Choose **Open survey file…** and select `Nazko.pgmaps`.                                                                   | The products in that package. Older archive-based files can contain a separate terrain grid and lack the published surface and canopy grids. |
| Local LAS, LAZ or Potree 2           | Open the file or folder and choose **Surface**.                                                                           | Use Surface to grid local point clouds. The raster stack is available on plot overviews.                                                     |

The ordinary app excludes the private survey products. A successful **Open survey file…** replaces the current survey list with the verified file’s surveys. The seven inventory cores remain available. A cancelled or failed check leaves the active plot in place. In a private review build, attaching a file specifically for finer Nazko detail keeps the embedded overviews and adds the detail tiles. Return to the plot overview to inspect the full raster stack. **Close attached survey** releases the attachment and selects BC core 1-19.

## Read the stack

- **Layer order** runs from top to bottom. Use a row's options to reorder it or to show it alone, the eye to toggle it, and the row itself to edit its style. The group's eye hides every sheet, or shows the ones a plot starts with. Points, voxels and the surface have their own rows above.
- **Flat sheets** displays flat cells in the selected colours. **Lit relief** raises metre-valued cells from each layer’s own minimum, applies the relief scale and shades slopes with northwest light at 45°. Structural tiles and colour-only imports stay flat. Layer spacing separates the sheets for display. Use the numerical readout for measurements because vertical gaps and baselines differ.
- The stack sits below the other layers with the same gap as between its sheets. Returns keep their own colours, filters and size. Filters leave these grids unchanged, because each grid describes the whole plot. Sheets are hidden while the camera is level with or below them, unless nothing else is shown.
- Adjust **Colour limits** to clip the palette. **Mask outside colour limits** hides out-of-range cells. **Mark NoData in grey** makes missing cells visible and pickable. Zero and negative heights remain valid. The viewer leaves gaps unfilled.

Drag to orbit, Shift-drag to pan, and scroll or pinch to zoom. With the scene focused, the arrow keys orbit, Shift and arrows pan, + and − zoom, Home resets the camera, Enter picks the centre and Escape clears the pick. A lighter preview may appear during navigation.

A pick compares every sheet at one projected location, including hidden and masked layers. A selected return, voxel or surface cell lists the visible sheets at its own position. A structural tile supplies its centre and a raster pick uses the displayed column centre. The readout gives the native row and column for the active raster. **Outside grid** means the location lies beyond that layer’s footprint. **NoData** means the cell lies inside the footprint but has no measurement. The return count is the number of loaded returns in the containing **1 m²** cell.

## Native grids and vertical references

The [3Dtrees survey products](../../../../../docs/research/lidar-3dtrees-reference.md) use ground-normalized heights. The digital terrain model (DTM) describes small ground residuals around zero. The digital surface model (DSM) uses the survey’s normalized reference. The canopy height model (CHM) gives source canopy heights. None of the three supplies an absolute elevation datum.

| Survey                                                              | Projected CRS | DTM at 1 m | DSM and CHM at 0.5 m | Footprint relative to the DTM                                                                                                              |
| ------------------------------------------------------------------- | ------------- | ---------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [Revelstoke 3792 and 3793](https://doi.org/10.5281/zenodo.16413783) | EPSG:26911    | 80 × 80    | 159 × 159 each       | The grids share a northwest corner. The finer grids stop 0.5 m short of the east and south edges.                                          |
| [Nazko 3794](https://doi.org/10.5281/zenodo.16413742)               | EPSG:3005     | 101 × 101  | 201 × 201 each       | The finer grids start 0.5 m east of the DTM and stop 0.5 m short of its south edge. The 100 m plot starts at fractional metre coordinates. |

The viewer checks the dataset, CRS, registration, dimensions and NoData encoding per grid. A valid embedded Nazko DTM takes precedence over the separate terrain resource. PGMaps shows the terrain layer once. A missing or rejected grid leaves the other products available. The two Revelstoke surveys share a coordinate frame. Precise alignment between flights still needs independent verification before interpreting change.

Raster rows run south and columns east from the northwest corner. Cells include their north and west edges. When grids differ in resolution, the display represents a one-metre cell with four identical half-metre columns. Shading and exports use native cell spacing. The four columns represent a single measurement.

### Grids computed from returns

- **Survey overviews** use the loaded sample. **Height · maximum** uses the highest normalized Z in each one-metre cell across all classes. **CHM · canopy proxy** uses the highest return classified as wood or leaf by ForestMamba, or vegetation by SegmentAnyTree. Changing canopy classification updates the proxy alone. Sampled maxima can miss higher returns or include understory. These estimates retain source Z without subtracting the DTM again.
- **BC inventory cores** use all loaded core returns in a 50 × 50 grid of one-metre cells in EPSG:3157. The DSM uses the maximum source elevation. The DTM averages elevation minus normalized height within each cell. Both use CGVD2013 metres. The canopy proxy uses normalized heights classified as tree by SegmentAnyTree or stem or branch by ForAINet. Source coordinate rounding can move returns across cell edges. The sidebar counts returns outside the frame and excludes them from grid calculations.

### Structural metrics

**Tiles · 20 m** starts hidden when the paired model tables are available. Select the row to choose a metric. The 4 × 4 Revelstoke and 5 × 5 Nazko tables describe the full processing run. Each tile uses its published southwest corner and includes its west and south edges. Tile boundaries can differ from the raster lattice.

Sixteen of the 27 metrics are shared. The other eleven support ForestMamba (FM), SegmentAnyTree (SAT) and **FM − SAT**. The default difference scale is symmetric around zero. A missing input leaves the difference unknown. The layer readout and CSV express occupied share and canopy gaps as percentages.

Pick a tile in the scene, or choose it in the row, to see both models' values and their difference. From there, **Show only its returns** filters the points to the tile, **Open detailed sample** opens Nazko's finer returns, and the ranking lists the tiles by the chosen metric. **All metrics** lists the full table for the tile and **Both models · CSV** saves the table for every tile. Filters on the returns never change these values. Accepted trees are model estimates, and a difference between models does not show which is right.

## Add a local GeoTIFF

Choose **Add a local GeoTIFF**, select the value reference and click **Choose GeoTIFF**. Use normalized height or elevation for values in metres. Elevation retains the file’s vertical datum. Choose **Other values (colour only)** for a flat scalar layer. For an RGB or RGBA orthophoto use **Layers → Open orthophoto**.

- Supply a single-band, north-up, pixel-is-area `.tif` or `.tiff`, optionally gzip-compressed. The embedded EPSG code must match the plot.
- Use square 1 m or 0.5 m cells with edges aligned to the plot’s northwest frame at that spacing. At least one valid cell must overlap the plot. PGMaps copies the overlapping native pixels without reprojection, interpolation or vertical datum conversion.
- The reader accepts up to 71 MiB per file, 96 MiB after gzip expansion and 16 million cells before cropping. The stack supports ten sheets including built-in and hidden sheets. Select **Remove local layer** to make room.

## Keep, share or export a view

| Action                          | What it preserves                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open another view and come back | The current plot keeps its full stack, local layers and inspection in memory. Changing plots, opening another view code or reloading starts a new session.                                                                                                                                                                                                                                     |
| **Share view**                  | A code saves native sheet order, visibility, active native layer, spacing, relief, NoData display, palettes, masks, model choices, structural metric, selected tile, the layers above and the camera. Links made before the scene was shared still open, and so do links to the former **Tiles** view. Imported GeoTIFFs, their names and styles, and other raster picks stay out of the code. |
| **PNG**                         | The rendered scene includes every visible layer, local ones too. The controls and text readout sit outside the image.                                                                                                                                                                                                                                                                          |
| **Cells · CSV**                 | One row per native cell of the active layer, including masked values and empty NoData values. Rows include projected centre coordinates, cell size, source, model where applicable, units, reference and status. Tile exports add the tile ID and metric. Local exports include the file name and source fingerprint.                                                                          |

For a survey, attach the matching `.pgmaps` file if needed, select the plot, then choose **Share view → Open a view code**. Clear any local boundary before sharing or opening a code. Hosted inventory cores can also offer a link. The code may include the underlying Points filters and selected return ID. It carries no survey file or cell values. If an imported layer was the only visible sheet when you saved, turn on a native layer or reattach the GeoTIFF to see data.
