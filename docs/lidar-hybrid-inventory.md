# How the hybrid forest inventory works

[Open the guide in PGMaps](https://pgmaps.ahmadjalil.com/dev/lidar/forsite/?guide=hybrid) · [Inspect Quesnel crowns](https://pgmaps.ahmadjalil.com/dev/lidar/forsite/?example=search&site=quesnel) · [Compare biomass and carbon](https://pgmaps.ahmadjalil.com/dev/lidar/forsite/?example=carbon&site=quesnel)

## Why count trees two ways?

A LiDAR flight sees a forest from above. One large spruce can hide smaller trees. A forked crown can generate several high points. Either effect can make a count of peaks misleading. Those same peaks are useful when a forester needs to check a particular location.

PGMaps combines two descriptions of the same patch of forest. Field plots supply the relationship between those descriptions and the stems measured on the ground. The result is a provisional area inventory with a separate map of places to inspect.

| Question | Evidence to use | What it cannot establish |
| --- | --- | --- |
| Where can I see a possible crown? | Individual tree crown detection (ITC). Each dot has a measured canopy peak and a position. | Whether the peak is a separate tree, its stem position, or its live status. |
| How tall and dense is the canopy? | The area-based approach (ABA). Canopy cover and heights describe the whole patch. | Which peaks belong together or where a hidden stem stands. |
| How much forest stock is likely here? | The hybrid model uses both sets of measurements and similar BC field plots. | A surveyed tree list, exact local species, or the value a mill will recover. |

Two patches with similar canopy cover can contain very different forests. One might have a few large, broad crowns and the other many narrow ones. Crown count and area help distinguish them. Conversely, two patches with the same number of visible tops can have different canopy height distributions. The area measurements retain that information. This is why the model uses both sets of inputs.

## A worked example from Quesnel

Open [RP2007 on the Quesnel map](https://pgmaps.ahmadjalil.com/dev/lidar/forsite/?example=search&site=quesnel&peak=RP2007). You can also choose **Find missing trees** and **Fine peaks · 2 m**, then select the dot at 52.992694° N, 122.806769° W. The following values apply to cell H024 with the default settings.

| Quantity | Value | Interpretation |
| --- | ---: | --- |
| Original crowns | 19 | Peaks assigned to the clipped cell on the first pass |
| Hybrid stems | 27.8745 | Expected number of live standing trees over 10 m, displayed as 27.9 |
| Difference | 8.8745 | Room for additional stems under this estimate |
| Search limit | 8 | Whole stems only, using the unrounded difference |
| Review points found | 8 | Eight peaks passed the evidence and spacing rules |

The number 27.9 comes from averaging field inventories and scaling them to the observed area. It does not mean a fraction of a tree was observed. The search would leave space unused if only three peaks passed. If a cell already had as many original crowns as estimated stems, PGMaps would add zero points and retain the original crowns.

RP2007 is a 20.1 m peak. Thirteen half-metre pixels supported it. The search found no detached higher layer within its local neighbourhood. The location belongs to a LiDAR return. A field visit is still needed to determine whether it represents a separate living tree.

**Use the 27.9 estimate once.** The 19 original dots and eight review dots show evidence that can overlap that estimate. Adding them to 27.9 would count the same population twice. Changing the review method leaves inventory, biomass, carbon and timber totals unchanged.

## From LiDAR to inventory

1. **Measure the patch.** Use a 400 m² grid in BC Albers. A complete cell is 0.04 ha. The default shape is a hexagon. Full cells supply context at property edges, while only observed hectares inside the boundary contribute to totals. A cell needs at least 95% valid coverage in both the full and clipped areas and some full-cell canopy above 10 m for a hybrid prediction.
2. **Describe the canopy.** The five area inputs are the fractions of heights above 3 m and 10 m, the 95th percentile height, mean height and height standard deviation.
3. **Describe the crowns.** Smooth the 1 m canopy grid, find local tops and divide the canopy into crown regions by watershed. The four crown inputs are peaks per hectare, mean peak height, variation in peak height and mean crown area.
4. **Choose field evidence.** PGMaps trained 160 randomized decision trees (ExtraTrees) on 130 BC plots. Each decision tree sends the nine measurements through a series of splits. The field plots that reach the same final group share that decision tree’s vote equally. Averaging all votes produces a weight for each field plot. A plot with more weight contributes more of its measured forest structure.
5. **Scale the field measurements.** For each plot, divide its stem count by its area in hectares. Multiply that density by its weight and sum across plots. Multiply the resulting stems per hectare by the cell’s modelled hectares. The same weights carry information about diameter, height, species composition, basal area and volume. The target population is live standing stems over 10 m with diameter at breast height of at least 2 cm in the eligible field records. This excludes small regeneration.
6. **Calculate stocks.** Estimate the dry aboveground mass of each supported field stem using its species, diameter and height. Weight these masses by the plot contributions and area. The default carbon fraction is 0.47, so 100 dry tonnes correspond to an estimated 47 tonnes of carbon. Roots, soil and dead wood are excluded. The separate VRI comparison uses provincial polygon attributes. VRI does not supply the hybrid stem count.
7. **Search for overlooked crowns.** The limit is `max(0, floor(hybrid stems − original crowns))` per cell. The model supplies a count limit. The second pass supplies all coordinates from peak evidence and enforces spacing across cell edges. The public BC windows include fine and lower-layer signals extracted from point returns. Local canopy rasters support the shoulder search. See [the search and field checks](lidar-crown-search.md).

This is a PGMaps implementation of a hybrid inventory. It illustrates the approach in the [Forsite workshop, pages 34–41](https://www.cif-ifc.org/wp-content/uploads/2021/11/Craig-Robinson-LiDARForestOpertations-FPICIF-2019_v22-compressed.pdf#page=34). The proprietary Forsite model and its original outputs have not been reproduced.

## What improved in BC?

The [biomass comparison](lidar-property-inventory.md#comparing-the-three-estimates-on-bc-plots) held out each geographic group in turn across 130 plots in 78 groups. All methods were compared with biomass calculated from field tree lists using the same mass equations.

| Method | Mean absolute error in dry aboveground biomass |
| --- | ---: |
| Sum of original crown estimates | 71.85 t/ha |
| Area measurements alone, four weighted neighbouring plots | 47.02 t/ha |
| Hybrid model | 42.61 t/ha |

The hybrid estimate was closer than the crown sum on 90 of 130 plots. Its mean absolute error was 29.24 t/ha lower than the crown sum and 4.41 t/ha lower than the area-only estimate. The area-only and hybrid models also use different fitting methods. This comparison measures the complete workflows and cannot isolate the contribution of the four crown inputs.

**There is still uncertainty about suppressed trees.** In the [101-plot check outside the pilot regions](../scripts/lidar/hybrid/README.md#research-checks), a simpler canopy model had lower error for suppressed-stem density than the hybrid (48.46 versus 57.51 stems/ha). In the separate 43-plot search, 364 of 777 new fine peaks matched a remaining field stem within 2 m horizontally and 3 m vertically. Rotating the new dots around the plot centres still produced about 295 matches. Only ten of the 364 matched trees were classified as suppressed.

Use the hybrid estimate for provisional stocking, comparing stands and planning field visits. Check modelled hectares, dates, local species, calibration coverage and unverified peaks before making a decision. The research plots informed development. A local cruise and surveyed stem-to-crown links remain necessary for independent validation.
