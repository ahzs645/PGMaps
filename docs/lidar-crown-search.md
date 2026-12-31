# Searching for additional crowns in BC

[How the hybrid forest inventory works](lidar-hybrid-inventory.md) explains where the count limit comes from and how to interpret the additional dots.

[Open the Forsite gallery](/dev/lidar/forsite/) and pick Quesnel, Thompson or Omineca. The 21 examples run PGMaps workflows. The slide index covers all 66 pages and lists the 220 items in the workshop review, including material with only a source link. These BC examples illustrate the methods. Forsite’s proprietary equations, original sites, run times and historical outputs remain separate. See the [property crosswalk](lidar-property-inventory.md#workshop-crosswalk) for limitations.

## Read a map

- Open [Find missing trees](/dev/lidar/forsite/?example=search&site=quesnel) or choose **Find more trees** in a completed LiDAR property run. The three public examples load compact evidence derived offline from the provincial point clouds. An uploaded canopy raster or pair of surfaces supports the shoulder method only. The online satellite estimate cannot supply this evidence.
- Blue points show original crowns. Orange points mark peaks to review. Magenta points have a higher layer. Choose **New only**, **Imagery** for a visual check against the basemap, or **Compare** for the same view before and after. Imagery in this property view can be from a different year and does not drive peak detection.
- Select a dot to inspect its position, estimated height, supporting pixels and cell. Table and Download results include the selected search. Each archive contains one review set in `review.csv` and `review.geojson` and method metadata in `run.json` when a method is available. Use the method name and site with the ID. Alternative searches can use the same peak.
- The hybrid estimate already includes potential missed trees. Adding review points to that estimate would double-count. Review points never enter tree, species, mass, carbon, log or value totals. A peak could be a branch, another crown or a return from a lower layer. No precise stem position or survival status can be inferred from this test.

## How the search works

The [inventory](lidar-property-inventory.md) runs first. For each modelled cell the maximum number of additional dots is `max(0, floor(expected live stems over 10 m − original crowns))`. Ignore fractional remainders and cells without donor coverage. An unused allowance stays empty. There is no placement at centroids, random placement or use of reference tree coordinates.

For the public examples, clip a buffered 360 × 360 m tile around the 300 × 300 m square. Remove noise classes 7 and 18. Estimate ground from four nearest class 2 returns using inverse squared distance with a 0.1 m adjustment. Reject points with no ground within 10 m or relative heights outside −1 to 80 m. Use the highest point per half-metre pixel, retaining lower levels after gaps over 4 m. Look for tops over 10 m with no higher local top up to 4 m above within 1 m horizontally. Count support in that neighbourhood from the peak down 2 m, including the peak. A sample more than 4 m above flags a possible lower layer. The browser reads the coordinates and heights in centimetres plus support and higher-layer counts.

| Search | Evidence | Minimum spacing |
| --- | --- | ---: |
| Fine peaks | At least five supporting pixels, no higher layer | 2 m |
| Lower layers | At least five, higher layer present | 2 m |
| Fine and lower | Fine peaks first, then lower layers using the remaining allowance | 2 m |
| Wider search | At least three, either layer | 1.5 m |
| Canopy shoulders | On the 1 m grid, higher than six or more neighbours and at least 0.5 m above both ends of at least two opposing axes | 2 m |

Rank by support then height. Enforce separation from first-pass peaks and accepted candidates across cell edges. The property runner also checks peaks outside the clipped boundary, rejects areas without canopy data and skips holes. A count model can constrain a search, but a stem under an opaque canopy may have no recorded peak.

| 9 ha window | Buffered returns | Original | Hybrid estimate | Fine | Lower | Fine and lower | Wider | Shoulders |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Quesnel](/dev/lidar/forsite/?example=search&site=quesnel) | 6,003,704 | 1,821 | 4,508.5 | 1,025 | 382 | 1,167 | 1,754 | 1,439 |
| [Thompson](/dev/lidar/forsite/?example=search&site=thompson) | 6,405,277 | 3,842 | 8,571.7 | 924 | 62 | 971 | 2,564 | 2,108 |
| [Omineca](/dev/lidar/forsite/?example=search&site=omineca) | 4,720,770 | 4,658 | 8,281.0 | 934 | 53 | 973 | 2,615 | 1,893 |

Search columns count **additional** candidates. Original counts cover the entire square. Quesnel’s hybrid estimate covers 8.265 ha. These are examples of repeatability. No surveyed tree identities are available for these three windows.

## Field comparison

Use 43 circular BC plots with raw returns, at least 90% valid canopy pixels and at least 95% of eligible trees mapped. This is a selected subset of the 130-plot replay. Fit the count model without the plot’s geographic group. Use one allowance per circle and only compare points in it. This differs slightly from the browser’s hexagons and its across-boundary exclusion. No translation was fitted to field stems. For scoring, convert field bearings using grid convergence. Match the first pass one to one within 2 m horizontally and 3 m vertically, maximizing count then minimizing horizontal distance plus 0.08 times height difference. Lock those matches before scoring new positions.

There are 3,359 mapped, unit-weight live standing stems over 10 m with DBH at least 2 cm. The original 1,148 dots matched 665 stems. Precision, recall and F1 below include the first pass. Rotated matches are the average for the extra dots alone after 11 rotations in 30° steps around the plot centre. This comparison keeps heights and radial distances but changes the association with crowns. It is a diagnostic for coincidental proximity in dense forest. It cannot provide an exact false-match rate.

| Search | Extra dots | Extra matches | Of which suppressed | Rotated matches | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 0 | 0 | 0 | — | 57.9% | 19.8% | 29.5% |
| Shoulders | 642 | 249 | 10 | 216.5 | 51.1% | 27.2% | 35.5% |
| Fine | 777 | 364 | 10 | 295.1 | 53.5% | 30.6% | 38.9% |
| Lower | 197 | 33 | 8 | 25.5 | 51.9% | 20.8% | 29.7% |
| Fine and lower | 846 | 376 | 13 | 308.2 | 52.2% | 31.0% | 38.9% |
| Same without hybrid limit | 909 | 380 | 14 | 311.1 | 50.8% | 31.1% | 38.6% |
| Wider | 1,391 | 603 | 23 | 492.8 | 49.9% | 37.7% | 43.0% |

The hybrid limit removed 63 dots at a cost of four matches in the combined search. Fine peaks are the default because they produced the highest additional match share, 364/777. Wider search gave the highest overall F1 and a larger review workload. At 1 m horizontal tolerance, only 163 fine additions matched, against 128.7 rotated. Keeping only 3,113 intact field-measured heights at 2 m gave 349 matches against 276.5 rotated. Methods were compared on these plots. Independent, surveyed stem-to-crown links are still needed to check identity, including suppressed trees.

## Separate drone experiment

[Check with drone imagery](/dev/lidar/forsite/?example=drone&site=quesnel) links visible and false-colour near-infrared images for 13 northern BC plots. The reference consists of 504 labelled BorFIT crown apices above 5 m. The lower threshold is useful in these short stands. This experiment has no hybrid count limit. The property model targets taller trees. Two plots lack usable imagery in the display window. Gaps show the basemap. Compare methods on the same 13 plots including those gaps.

Derive a ground surface from local minima. Compare a 1 m canopy first pass with maxima on a 25 cm grid after Gaussian smoothing. RGB uses mean brightness. Infrared uses the NIR band and NDVI above 0.25. Reject invalid imagery and require local LiDAR height above the threshold. Enforce 1 m spacing and score at 1 m horizontal and 3 m vertical tolerance, locking the 128 initial matches from 152 dots. Locations come from the returns or image peaks before matching. The reference labels describe crowns, with no crosswalk to surveyed stem IDs.

| Additional search | Added | Added matches | Total matches | F1 |
| --- | ---: | ---: | ---: | ---: |
| None | 0 | 0 | 128 | 39.0% |
| Finer LiDAR | 217 | 129 | 257 | 58.9% |
| RGB | 314 | 99 | 227 | 46.8% |
| Infrared with vegetation mask | 303 | 95 | 223 | 46.5% |
| Finer LiDAR then infrared | 465 | 181 | 309 | 55.1% |

The combined search produced 52 more matches than finer LiDAR alone for 248 additional dots. The drone viewer displays combined assignments. False-colour images are stretched for display. The search uses the source bands.

## Reproduction

Install the dependencies in `scripts/lidar/hybrid/requirements.txt`. The public examples include processed signals. To regenerate them, download the matching [Quesnel LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093b/2024/pointcloud/bc_093b096_4_4_4_xyes_8_utm10_20240508_20240508.laz), [Thompson LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/092/092p/2024/pointcloud/bc_092p019_3_2_3_xyes_8_utm10_20240719_20250612.laz) and [Omineca LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093n/2025/pointcloud/bc_093n047_2_4_4_xyes_8_utm10_20250905_20250906.laz). Inputs are UTM 10N and centres are BC Albers. Run from the repository root.

```sh
hy=scripts/lidar/hybrid
out=src/pages/dev-lidar/inventory/property
python "$hy/return_peaks.py" quesnel.laz 26910 1213962 892019 "https://nrs.objectstore.gov.bc.ca/gdwuts/093/093b/2024/pointcloud/bc_093b096_4_4_4_xyes_8_utm10_20240508_20240508.laz" "$out/inputs/quesnel-returns.gz"
python "$hy/return_peaks.py" thompson.laz 26910 1395149 699692 "https://nrs.objectstore.gov.bc.ca/gdwuts/092/092p/2024/pointcloud/bc_092p019_3_2_3_xyes_8_utm10_20240719_20250612.laz" "$out/inputs/thompson-returns.gz"
python "$hy/return_peaks.py" omineca.laz 26910 1087575 1161622 "https://nrs.objectstore.gov.bc.ca/gdwuts/093/093n/2025/pointcloud/bc_093n047_2_4_4_xyes_8_utm10_20250905_20250906.laz" "$out/inputs/omineca-returns.gz"
node_modules/.bin/vitest run "$out/property.test.ts"
```

For the field comparison set `REPLAY` to the existing deidentified BC replay with pool.csv, trees.csv, hits.csv, map/donors.csv and points/*.npz. The field rows and raw clips stay outside the repository. For the public drone comparison prepare `DRONE` using the [expedition workflow](../scripts/lidar/hybrid/bc-expedition.md) including lidar, chips and results/crown_pixels.csv.

```sh
python "$hy/check_recovery.py" "$REPLAY" field.csv
python "$hy/check_imagery_peaks.py" "$DRONE" imagery
python "$hy/drone_views.py" "$DRONE" imagery "$out/drone"
```

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), including LidarBC, field inventory and VRI. The drone comparison uses the following [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) datasets. Imagery has been cropped, reprojected, resampled, stretched and compressed. Apex positions and match labels are derived.

Haupt, Sarah; Kruse, Stefan; Schild, Laura; Gloy, Josias; Ewald, Peter (2025): Forest inventory and tree genetic sampling across 75 sites in Northwestern Canada in summer 2022 (CA-Land_2022_NWCanada) [dataset]. PANGAEA, https://doi.org/10.1594/PANGAEA.982332

Kruse, Stefan; Schladebach, Jacob; Broers, Jakob; Hao, Kunyan; Tretton, James; Gorshunova, Anna (2026): Reference dataset of individual trees from the Tundra-Taiga-Ecotone and Northern boreal forests BorFIT [dataset]. PANGAEA, https://doi.org/10.1594/PANGAEA.980505

Kruse, Stefan; Gloy, Josias; Hao, Kunyan; Zens, Nelly; Heim, Birgit (2026): Orthomosaics of 27 northern boreal forest and tundra sites from UAV-based multispectral surveys in northwestern Canada in 2022 [dataset]. PANGAEA, https://doi.org/10.1594/PANGAEA.995738
