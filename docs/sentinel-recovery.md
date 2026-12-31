# How much of the NBR drop has reversed?

Choose the least cloudy June–August tile covering the polygon in three distinct summers. Use the year before the fire or harvest started, the year after it ended and the latest complete summer. For each date, take the median normalized burn ratio (NBR) and vegetation index (NDVI) over the same clear 20 m cells. Each cell whose centre lies inside the polygon has equal weight. The comparison requires at least 10 jointly valid cells and 60% of the polygon’s cell centres.

**Share of drop regained** = 100 × (latest NBR − after NBR) / (before NBR − after NBR). We withhold this percentage when the drop is below 0.10. Negative values indicate further decline. Above 100% means the signal exceeded its earlier level. These cutoffs are experimental.

## Prince George fire example on the live page

On 31 December 2026, we opened [Land history](https://pgmaps.ahmadjalil.com/dev/sentinel/), chose **Fire area**, **Check B.C. records** and **Measure recovery**. Fire G12186 covered the full 29.44 ha sample. A cutblock completed in 2023 overlapped 29.41 ha. The fire comparison used 726 shared 20 m cells. The three scenes below each returned usable data for every cell.

| Sentinel-2 scene |    NBR |  NDVI |
| ---------------- | -----: | ----: |
| 8 Aug 2022       |  0.373 | 0.712 |
| 8 Jul 2024       | −0.245 | 0.250 |
| 25 Aug 2026      |  0.170 | 0.524 |

The satellite signal regained **67% of the observed NBR drop**. The baseline fell during the [multi-year harvest period](sentinel-forest-research.md), so this comparison cannot separate the effects of logging and fire. The inventory classified 6.83 ha as treed but its reference year was 2023, the year of the fire. The tool correctly withheld a post-fire height or age. The latest summer changes each September.

## Okanagan harvest example

In a second live check, a 37.82 ha drawing in the Okanagan intersected six harvest records covering 33.63 ha together (88.9%). The latest harvest was in 2005, so the archive lacks a pre-harvest Sentinel-2 baseline. There was no matching historical fire perimeter.

For the selected 4.65 ha overlap with cutblock 337842, **Check vegetation** reported an inventory projection of 5.4 m height and 21.4 years age over 4.64 ha in 2025. The remaining sliver lacked an eligible survey. The 4 August 2026 image gave NBR 0.660 and NDVI 0.833. These estimates apply to that overlap only. They cannot tell us what fraction of the original forest has returned.

## Counterexample in Delta, B.C.

We assigned a hypothetical 2022 event to 73 [cropland samples](sentinel-soil-research.md) and replayed cached Sentinel-2 imagery through 2025. We used [the Delta reflectance corrections](sentinel-land-history.md) and calculated (B08 − B12) / (B08 + B12) after averaging B08 to 20 m. Twenty fields passed the drop threshold. Eight exceeded 100% and seven were negative.

For F02, NBR fell from 0.5676 on June 29, 2021 to 0.4011 on July 9, 2023. Changing just the last scene changed the sign, even with all 396 cells clear.

| Last scene                          |     NBR | Share regained |
| ----------------------------------- | ------: | -------------: |
| August 22, 2025 (lowest tile cloud) |  0.7989 |           239% |
| June 8, 2025 (sensitivity check)    | −0.0689 |          −282% |

Crop cycles, shrubs and moisture can change NBR independently of tree growth. [White et al. (2017)](https://doi.org/10.1016/j.rse.2017.03.035) used annual Landsat composites and measured years to 80% of pre-disturbance NBR, a different metric. For height or biomass, check repeat LiDAR or field surveys. [Pflugmacher et al. (2014)](https://doi.org/10.1016/j.rse.2013.05.033) combined Landsat history with LiDAR to map biomass dynamics.
