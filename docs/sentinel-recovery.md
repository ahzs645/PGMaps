# How much of the NBR drop has reversed?

Choose the least cloudy June–August tile covering the polygon in three distinct summers. Use the year before the fire or harvest started, the year after it ended and the latest complete summer. For each date, take the median normalized burn ratio (NBR) and vegetation index (NDVI) over the same clear 20 m cells. Each cell whose centre lies inside the polygon has equal weight. The comparison requires at least 10 jointly valid cells and 60% of the polygon’s cell centres.

**Share of drop regained** = 100 × (latest NBR − after NBR) / (before NBR − after NBR). We withhold this percentage when the drop is below 0.10. Negative values indicate further decline. Above 100% means the signal exceeded its earlier level. These cutoffs are experimental.

## Counterexample in Delta, B.C.

We assigned a hypothetical 2022 event to 73 [cropland samples](sentinel-soil-research.md) and replayed cached Sentinel-2 imagery through 2025. We used [the Delta reflectance corrections](sentinel-land-history.md) and calculated (B08 − B12) / (B08 + B12) after averaging B08 to 20 m. Twenty fields passed the drop threshold. Eight exceeded 100% and seven were negative.

For F02, NBR fell from 0.5676 on June 29, 2021 to 0.4011 on July 9, 2023. Changing just the last scene changed the sign, even with all 396 cells clear.

| Last scene                          |     NBR | Share regained |
| ----------------------------------- | ------: | -------------: |
| August 22, 2025 (lowest tile cloud) |  0.7989 |           239% |
| June 8, 2025 (sensitivity check)    | −0.0689 |          −282% |

Crop cycles, shrubs and moisture can change NBR independently of tree growth. [White et al. (2017)](https://doi.org/10.1016/j.rse.2017.03.035) used annual Landsat composites and measured years to 80% of pre-disturbance NBR, a different metric. For height or biomass, check repeat LiDAR or field surveys. [Pflugmacher et al. (2014)](https://doi.org/10.1016/j.rse.2013.05.033) combined Landsat history with LiDAR to map biomass dynamics.
