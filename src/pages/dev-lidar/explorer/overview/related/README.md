# Comparing the Revelstoke flights

Open **Compare dates** from the collection in either survey when both records are available. The comparison always puts [3792](https://3dtrees.earth/datasets/3792) first and [3793](https://3dtrees.earth/datasets/3793) second. The [collection](https://3dtrees.earth/collections/210) covers the same stand before and after commercial thinning. The point times give 6 April 2024 and 10 May 2025 UTC. DataCite lists 8 May 2025 for the second acquisition.

While the current plot stays open, PGMaps remembers the comparison product, linked camera, display controls and grid selections. Choosing a comparison in **Find a visualization** opens that product even if another tab was active. A shared code identifies the product only. Other comparison settings stay in memory.

## Surveys

Both point scenes use the same camera, horizontal coordinate frame and height colour scale. The two overview samples contain different fractions of the source returns. Sampling and occlusion affect visible density. Selecting a height band filters both scenes. Bin percentages, median and P95 use all loaded heights for the corresponding date, including negative values. Each return ID and predicted tree label belongs to its own flight. Raw intensity ranges differ between flights, so this view offers height and RGB only.

## Tile metrics

Both structural products cover 16 cells of 20 × 20 m. The comparison checks the projected southwest corners for both models and every tile. A separation greater than 1 mm disables the comparison. This tolerance checks the table geometry only. Edge flags identify the 12 perimeter tiles. They give no measure of how fully a tile was scanned.

Choose a measurement or a row in the inspector to map it on both dates. Selecting a cell in either grid selects that cell in both. The first 16 measurements are shared by the two models. The 11 tree measurements depend on segmentation and screening. Counts use apex location. The tables come from full survey processing and cannot be reproduced by counting model labels in the previews.

| Accepted trees across 16 tiles | ForestMamba | SegmentAnyTree | FM − SAT |
| ------------------------------ | ----------: | -------------: | -------: |
| 2024                           |         804 |            665 |     +139 |
| 2025                           |         402 |            415 |      −13 |

**FM − SAT** subtracts SegmentAnyTree from ForestMamba within each survey. A positive count means ForestMamba accepted more segments. Neither model supplies a reference field inventory. **2025 − 2024** subtracts the earlier value from the later value for the selected measurement. In FM − SAT mode this compares the two model gaps. Percentage differences use percentage points. A missing observation on either date leaves the paired difference unavailable.

The voxel ceiling is 31 m for the earlier flight and 28 m for the later one. This affects the denominators for occupied share and vertical complexity. Tree voxel volume measures occupied space. It does not estimate wood volume.

## Raster grids

Each comparison requires both source rasters to have the same CRS, origin, cell size and dimensions. CHM and DSM have 159 × 159 half-metre pixels. DTM has 80 × 80 one-metre pixels. The maps preserve the native footprints and use north as the top row. Zoom crops the display only. Use the arrow keys to move the linked pixel, Home and End to reach the corners, and Escape to clear it.

CHM measures canopy height, DSM shows the normalized surface and DTM shows ground residuals near zero. The difference uses 2025 minus 2024 only where both values exist. Genuine zeros count. NoData stays missing. The source maps share a colour scale, and the difference scale is symmetric around zero. The mean and median describe paired pixels over the entire source grid, independent of zoom.

The agreement of grid coordinates cannot verify flight registration. These comparisons cannot establish tree identity, individual tree loss or a causal effect of thinning.

## Voxel profiles

The mirrored histogram uses the full [published count grids](../../columns/README.md). The 2024 profile extends left and 2025 extends right on the same scale. Heights increase upward in 0.5 m bands above the digital terrain model for each flight. A band includes its lower edge and excludes its upper edge. Choose a band by pointer or keyboard. Home and End select the lowest and highest visible bands.

**Occupied cubes** counts distinct addresses with recorded returns. **Returns** sums the stored counts. **Share of included returns** divides that sum by the flight's included total. Hiding the lowest band adjusts the chart scale and leaves the denominator unchanged.

| Survey | Bands | Occupied cubes | Returns read | Outside domain | Below terrain |   Included |
| ------ | ----: | -------------: | -----------: | -------------: | ------------: | ---------: |
| 2024   |    61 |        538,823 |   24,348,492 |        317,913 |        31,569 | 23,999,010 |
| 2025   |    55 |        284,843 |   36,579,544 |        420,038 |       319,624 | 35,839,882 |

Neither flight excluded returns for an invalid terrain value or nonfinite coordinates. The six upper bands from 27.5 m to 30.5 m have no matching 2025 band. Hatching marks that missing range and the difference stays unavailable. Zero within an existing band means no positive entries were recorded. The source has no per-cell coverage mask. Sampling density and occlusion differ between flights, so these counts cannot establish an absence of vegetation or a thinning effect.

## Credit

Liam Irwin, [UAV Laser Scanning – Managed Forest – Pre and Post Commercial Thinning](https://doi.org/10.5281/zenodo.16413783), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source records, processing products and model results are available through 3Dtrees. PGMaps computes the linked displays and paired summaries locally.
