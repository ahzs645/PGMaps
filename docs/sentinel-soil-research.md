# What Sentinel-2 can tell us about soil cover

A calendar of clear observations can show when a field greens up, loses foliage or looks like exposed soil. Straw, mulch and dormant vegetation can protect the surface while looking brown. Repeated autumn or spring greening is a reason to check crop records. Winter cereals, pasture, volunteer plants and a deliberately planted cover crop can all produce that signal.

## Delta, B.C. field study

This research used 73 hand-traced samples. The public Soil map reports only a separate 1 km grid with mixed land cover. Its [reproducible grid measurements](sentinel-land-history.md) will differ from the field results below.

We sampled one Sentinel-2 scene per month from 2021 through 2025 across 73 hand-traced field interiors. **2,907 of 4,380 field-months were usable (66.4%).** For each field and scene, at least 60% of the 20 m cells had to pass the scene and reflectance checks. The median field returned 40 of 60 observations.

Each usable field-month counts once below, regardless of area. We applied each rule to the median indices for that field-month. NBR2 compares the two shortwave infrared bands and helps screen out residue.

| Signal                | Rule                             | Field-months | Share of usable observations |
| --------------------- | -------------------------------- | -----------: | ---------------------------: |
| Green                 | NDVI ≥ 0.50                      |        1,384 |                        47.6% |
| Possible exposed soil | 0 ≤ NDVI ≤ 0.30 and NBR2 ≤ 0.175 |          812 |                        27.9% |
| Uncertain cover       | Neither rule                     |          711 |                        24.5% |

**Seasonal gaps change the result.** Only 485 of 1,095 winter observations (December–February) passed the checks, compared with 920 of 1,095 in summer (June–August). If we calculate the green share for each calendar month across all five years and average those 12 shares equally, it falls from 47.6% to 43.8%. Neither calculation measures days of cover.

**Coverage by year.** The map requires six usable months per year on average. Three fields fell below six in 2021, 16 in 2022 and none in 2023–2025. All 73 passed the five-year minimum of 30 months.

**Threshold sensitivity.** The table counts possible bare-soil observations among all 2,907 usable field-months. Each rule keeps NDVI ≥ 0 and applies the indicated upper limits.

| NDVI ceiling | NBR2 ≤ 0.10 |    NBR2 ≤ 0.175 | NBR2 ≤ 0.20 |
| ------------ | ----------: | --------------: | ----------: |
| 0.25         | 482 (16.6%) |     714 (24.6%) | 740 (25.5%) |
| 0.30         | 512 (17.6%) | **812 (27.9%)** | 876 (30.1%) |
| 0.35         | 530 (18.2%) |     892 (30.7%) | 995 (34.2%) |

The count more than doubles across these settings. Without field observations, we cannot tell which threshold pair works best in Delta. Changing the green threshold to 0.45 or 0.55 yields 53.1% or 41.9% green respectively.

For comparison, we repeated the area calculation in [Nowak et al. (2022)](https://doi.org/10.1016/j.dib.2022.108544). They used peak December–January NDVI as a proxy for more than 50% green cover before spring sowing in France. Across their [188,363 crop and municipality records for 2018–2019](https://raw.githubusercontent.com/BjnNowak/WinterSoilCover/v0.2/dataset/dataset_winter_soil_cover.csv), changing the threshold from 0.45 to 0.59 shifted the estimated share of area from 44.5% to 33.1%. To reproduce, divide the sums of `COVERED_AREA_MAX` and `COVERED_AREA_MIN` by the sum of `TOTAL_AREA`. The denominator counts each year's crop area separately.

### What one image can miss

We checked all six July 2024 Sentinel-2 L2A acquisitions on tile 10UDV at one test point. At that point, the signal changed from possible bare soil on July 8 to green on July 18. The monthly selection used July 18, when the field median NDVI also met the green threshold (0.520). Assigning 31 green days to July would miss the earlier observations.

| July date | Point NDVI | Point NBR2 | Interpretation     |
| --------- | ---------: | ---------: | ------------------ |
| 3         |          — |          — | Cloud shadow       |
| 8         |      0.264 |      0.059 | Possible bare soil |
| 13        |      0.394 |      0.060 | Uncertain cover    |
| 18        |      0.558 |      0.132 | Green              |
| 23        |      0.704 |      0.191 | Green              |
| 28        |      0.690 |      0.284 | Green              |

The [Planetary Computer point API](https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a) returned raw digital numbers. For these six scenes, we subtracted 1,000 from each reflectance band before taking ratios. These values describe a single location.

## How to interpret a field history

- **Screen for possible exposed soil.** [Urbina-Salazar et al. (2023)](https://doi.org/10.3390/rs15092410) selected agricultural pixels in France with NDVI from 0 to 0.30 and NBR2 at most 0.175 after filtering wet conditions. NDVI uses (B08 − B04) / (B08 + B04). NBR2 uses (B11 − B12) / (B11 + B12). The latter adds evidence about dry residue at 20 m. Moisture and mixed pixels confound both. These were soil carbon mapping criteria. [Delaney et al. (2025)](https://doi.org/10.3390/rs17040630) document wide variation in thresholds and limited independent validation.
- **Separate snow from farm management.** [Scene classes 4 and 5](https://custom-scripts.sentinel-hub.com/custom-scripts/sentinel-2/scene-classification/) distinguish vegetation and non-vegetated land. Class 5 includes roads. Restrict interpretation to agricultural interiors. Clouds, shadow and snow hide the ground. Report usable dates by season and leave gaps visible. One clear scene can miss an entire tillage interval.
- **Estimate duration explicitly.** [Feng et al. (2025)](https://doi.org/10.1038/s41467-025-59544-1) summed modelled daily bare fractions using Sentinel-2 and MODIS, counting snow and water as zero physical exposure. Their [500 m maps](https://lwfeng.users.earthengine.app/view/cropland-soil-exposure-explorer) give a Canadian cropland mean of 97 equivalent days per year over 2001–2022. A monthly green fraction cannot be converted to this measure by multiplying by 365.
- **Check practice claims against records.** [Vanongeval et al. (2026)](https://doi.org/10.1016/j.compag.2025.111254) found fitted growth curves captured sowing differences missed by monthly composites. [Zhou et al. (2025)](https://doi.org/10.1016/j.rse.2025.114858) combined optical images with radar, precipitation, crop rotations and field management records to classify conservation agriculture.

## A B.C. validation test

Compare monthly sampling with all clear acquisitions on the same fields. Match dated field photographs and management logs to the satellite dates, separating green plants, residue, exposed soil and snow. Hold back entire farms and seasons. Report precision and recall for exposed soil, error in days against logged intervals, and the fraction of each season left unresolved. Include wet fields, small parcels and years with prolonged snow.

For larger areas, process each scene once and cache field summaries. [Hively et al. (2025)](https://doi.org/10.1002/jeq2.70082) describe operational assessment of over 28,000 fields per year using locally calibrated [Harmonized Landsat and Sentinel-2 data](https://hls.gsfc.nasa.gov/data-access/). This 30 m alternative needs Earthdata access. Storage, computation and mixed pixels in small fields remain constraints.
