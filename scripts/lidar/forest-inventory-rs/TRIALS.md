# Gaffney inventory trials · 14 December 2026

See the [offline trial replay](../forestry-trials/README.md) for the inputs and analysis steps.

## Planning decision

Screen with canopy height and cover. Run the 75% canopy and 25% unfiltered Whitebox density scenario alongside it where the peak cache exists. The second method cuts the 30 ha Gaffney estimate by 181 m³. If the decision changes between 86.9 and 93.0 m³/ha, verify the tract in the field. Both models are uncertain even when the decision stays the same. Do not price a sale, commit deliveries, adjust VRI or claim provincial compliance from these trials.

| Predictor | Sheet WAPE | Region WAPE | Zone WAPE | Sheet bias | 30 ha, m³ |
| --- | ---: | ---: | ---: | ---: | ---: |
| P95 canopy height × cover | 40.26% | 37.98% | 36.85% | −1.57% | 2,789 |
| 75% canopy + 25% raw | 38.71% | 37.15% | 35.67% | −1.40% | 2,608 |
| 50% canopy + 50% raw | 37.15% | 37.65% | 35.09% | −1.22% | 2,427 |
| 25% canopy + 75% raw | 36.52% | 38.16% | 35.31% | −1.05% | 2,245 |
| Raw 5 cm density | 36.64% | 38.66% | 35.92% | −0.87% | 2,064 |
| Filtered 5 cm density | 39.39% | 38.10% | 36.72% | −1.48% | 2,050 |
| Canopy + three dates of Sentinel-2 | 41.62% | 42.70% | 37.41% | −0.32% | 2,779 |

Each density model uses detected tops per hectare. It estimates area-based volume without pretending each local maximum is a stem. The canopy and density slopes minimize area-weighted squared errors in live net m³/ha at 17.5 cm utilization, with zero intercept. Blends average the calibrated predictions. Sum the predictions of the thirty 1 ha cells. WAPE is 100 × sum of absolute plot errors in m³ divided by total observed m³. Bias uses signed errors. The plots cover 0.642 ha, with 12 plot observations, six map sheets, three prefixes (093N, 094A, 094J) and three BEC zones (SBS, BWBS, ESSF). Each fold leaves one whole group out of fitting. These are three partitions of the same small pilot. The block projections refit all plots.

The 25% raw blend reduced errors in eight plots and five sheets. Resampling six sheets with replacement in all 46,656 ordered combinations of the fixed held-out losses improved WAPE in 86.3% of draws. The middle 95% of improvements span −1.12 to +6.42 percentage points. This sensitivity check omits refitting and model selection uncertainty. The weight was chosen after inspection. Reserve new sites to test it against both the canopy and 50/50 versions. The nested selection of 19 other stand-structure predictors scored 49.9% sheet WAPE.

## Five research applications

These are local adaptations. They use different field designs and data from the cited papers.

| Research | Local experiment | Implication |
| --- | --- | --- |
| [Tompalski et al. · BC](https://doi.org/10.3390/f6082608) | Preserve canopy volume and assign positive-volume stems to three size classes split at 0.15 and 0.35 m³. Mean volume-share discrepancy was 33.4 points for equal allocation, 25.1 for height cubed and 23.3 for training quantiles. | Even the best allocation had 58.5% absolute error across bins. Use it to discuss size distributions only. |
| [White et al. · Alberta](https://doi.org/10.5558/tfc2014-072) | Two synthetic blocks offset +15 and −15 m³. The corrected Rust scale check detected 10% absolute error with zero bias. It rejects repeated footprints across block names, mismatched definitions and non-finite arithmetic before reporting. | A valid ID cannot verify actual geometry or source tickets. No matched harvested Gaffney records were available. |
| [Montzka et al. · Washington](https://doi.org/10.3390/rs17101761) | Weight VRI polygon intersections by area, normalizing minor circle-area differences. On the same 12 plots VRI had 69.8% WAPE and +44.0% bias. Canopy had 40.3% and −1.6%. | Check projection year, disturbance, mortality, density and height. Across Gaffney, VRI is 5,914 m³. Spruce polygons explain 2,759 m³ of the 3,125 m³ canopy discrepancy. |
| [Temesgen et al. · Oregon](https://doi.org/10.3389/ffgc.2021.745916) | Simulate 5,000 sector orientations per design on mapped stems. Sampling two opposite sectors covering 25% of a target plot gave 31.77% WAPE alone, 26.98% equally blended and 26.96% uncertainty-weighted. At 50%, these were 20.97%, 23.50% and 18.80%. | Treat the differences as sampling scenarios. Using a 50% correction from a different nearby plot increased error from 33.85% to 48.51% in the eligible 11 plots. |
| [Penner et al. · Canada](https://doi.org/10.1093/forestry/cpad033) | Split the height-cubed signal at 55%, 70% and 85% of P95. Absolute errors were 47.8%, 46.0% and 52.8% versus 48.7% pooled. | The layer split helps diagnose lower-canopy omissions. The canopy predictor had lower volume error. |

**Correction to the earlier simulation.** The original Bernoulli trial fitted the listed stem volume but scored against compiled volume through a captured Python default argument. Plot 4045252 differs by 0.1413 m³. Both simulations now explicitly score listed stems. At 30% inclusion the sample alone moves from 29.705% to 29.751%, the smoothed combination from 25.104% to 25.134% and canopy from 40.211% to 40.081%. The first table continues to use compiled plot volume. The original scores remain in previous-simulation.csv for audit.

The field weight is the canopy mean squared error divided by the sum of that error and the estimated sampling variance. Inner held-out sheets estimate canopy error. The prior method estimates the sum of squared stem volumes from other sheets, and the sector-adjusted method also estimates a multiplier from the other sheets. Random sectors are a stress test of partial field coverage, without field measurement error. They are unsuitable for prescribing cruise intensity.

## Satellite and species

We fetched nine Sentinel-2 L2A scenes via [Earth Search](https://earth-search.aws.element84.com/v1/) and [public COGs](https://registry.opendata.aws/sentinel-2-l2a-cogs/). Each region contributes June, August and September in its field year. The selection checks local scene classes 4 and 5, positive band values and at least 90% valid sampling. Intersect native 10–20 m pixels with plot and cell footprints by 1 m sampling. The downloaded reflectance values already have their baseline offset applied. A finer sampling grid adds no sensor detail. Test NDVI, NDRE, red-edge contrast and NDMI, plus raw band and temporal-change alternatives. The slope adjustments use training-only standardized ridge fits with fixed penalty. Shifting sampling locations 10 m in four directions yielded 40.74–42.00% sheet WAPE. BEC zone and variant adjustment yielded 43.35% and 41.93%.

Pine, spruce, fir and broadleaf group shares use listed DBH squared. The mean training mix got 0/12 leaders correct, canopy 1/12, seasonal imagery 3/12, and seasonal imagery plus canopy 3/12. Average percentage points of basal area needing reassignment fell from 48.79 to 48.22 between canopy and combined. This evidence supports testing higher-resolution imagery with field-linked crowns. It cannot establish individual species. See [Queinnec et al.](https://doi.org/10.1080/07038992.2022.2130742) and [Aranguren et al.](https://doi.org/10.3390/rs17122028).

## Tree identity and processing

13 BorFIT drone plots cover four sites, separate from the airborne volume plots. The earlier review describes the normalized returns and original candidates. Each evaluated ID requires 30 elevated returns, at least 2 m above ground, and a top at least 5 m. A one-to-one assignment maximizes the number of matches with intersection over union ≥0.50, then overlap. Each pair within 5 m counts as resolved when both trees match. Numeric IDs are local to each plot, method and run. The 217 obscured references have a neighbour over 2 m taller within 3 m. This is a geometric proxy for competition.

The new scorer uses 128 extremely randomized trees trained on the other three sites. It adds neighbour statistics and searches a 60 cm grid below 77% of candidate height for a dense column. Within 42 cm of its centre, contiguous 75 cm height bins need at least two returns each. With a qualifying taller neighbour and at least 3 m of occupied bins, accept a predicted overlap of 0.18 instead of 0.30. Every group must retain 60% of its returns after higher scores claim theirs. Vertical occupancy can include branches. It does not establish a measured trunk.

| Three-seed means | Matched of 504 | Obscured of 217 | Extra IDs | F1 |
| --- | ---: | ---: | ---: | ---: |
| Original fusion | 252.7 | 72.0 | 159.7 | 55.15% |
| Column filter | 269.7 | 88.0 | 196.7 | 55.58% |
| Column + SegmentAnyTree | 273.0 | 90.7 | 204.0 | 55.66% |
| Column + ForAINet | 270.7 | 90.3 | 210.3 | 54.96% |
| Column + both | 271.0 | 89.0 | 205.3 | 55.29% |
| Column + both shuffled within plots | 273.3 | 90.3 | 199.7 | 55.95% |

The checkpoints supplied overlap features for ranking existing proposals. Repeated seeds measure fit variability on the same examples. The shuffled control gives no convincing evidence that the added network features help. In the first seed, the column rule improved near-pair matches from 511 to 662 of 2,503, while split flags rose from 73 to 88 and merge flags from 125 to 126. In the original EN22063_10 group, 51 and 58 matched. Both 52 and 46 favour the same candidate as 58. The viewer also includes deliberately selected success and loss cases. Scores use all eligible points even where the viewer displays 24,000.

On the separate airborne plots we transferred the scorer trained on all four drone sites. One-to-one matches need ≤2 m horizontal distance and a height difference ≤max(3 m, 25% of listed height). The count rose from 434 to 443 of 1,120. Rotating detections by 15° steps around the plot produced means of 392 and 401. Ambiguous top positions and coincidental matches are substantial. Volume WAPE from calibrated count changed from 42.86% to 42.87%. Classify these extra crowns for review only. The six scoring variants together took about 6.1 CPU seconds from cached groups, excluding model training, initial segmentation, field matching and input reads. This is no estimate of operating-area runtime.

### Hugging Face check

[SegmentAnyTree](https://huggingface.co/torch-pointcloud/segment-any-tree.for-instance.nibio/tree/965d6be3b9aec87f594d61b540d003af7a498d88) and [ForAINet](https://huggingface.co/torch-pointcloud/forainet.for-instance.prs-eth/tree/ce1571ecd9442652ea3e6d325440d2a1cbb8c459) used the pinned weights from the prior pilot. Both checkpoint hashes were checked. The standard 13-plot masks were reused. Three small plots were decoded again under an alternative channel layout. On the same 45 references, SegmentAnyTree changed from 26 proposals and 11 matches to 15 and 13. ForAINet changed from 38 and 11 to 13 and 10. File-size selection and the small sample prevent ranking the layouts.

A four-input, eight-output basis probe found that CPU spconv 2.3.8 reads 1 × 1 weights as a flattened input-by-output matrix. The NumPy adapter assumes output-by-input. Using the saved weights without conversion changed 1,514 of 6,483 ForAINet semantic classes on EN22071_1. Aligning only this layout produced identical semantic choices for both networks and maximum absolute differences below 0.000007 across backbone, semantic, offset, embedding and one fixed proposal score per model. This checks consistency under a chosen convention. The trained convention, upstream proposal generation, native CUDA and final mask equivalence remain open. No new paid job ran.

For the next hardware comparison, pin the [upstream implementation](https://github.com/arthurdjn/pytorch-pointcloud/blob/6b4730b346f7313767ff4682eca39fee5464709f/src/torch_pointcloud/models/forainet.py), record versions and layout, check logits on the frozen first crop, then run native grouping and compare point IDs by overlap across all 13 plots. Record wall time, peak memory and total cost separately. A successful forward pass alone does not verify recovered trees.

## Diameter and recovery

The 512 intact candidate pairs include 162 merchantable stems and only ten at least 30 cm DBH. The BEC-specific curve gave 3.36 cm MAE. Combining crown shape with this curve reduced MAE to 3.33 cm but worsened gross bias from −0.94% to −26.13%. The BEC curve still underestimated large-stem gross volume by 42.7%. Species and field-list height were held fixed in the taper calculation. The pairs are proximity matches and exclude missed stems. Keep the unpaired stems in the inventory error budget.

A separate 20-scenario Rust trial used 243 intact stems, 30 cm stump, 10 cm trim, 10 or 15 cm tops and DBH minima 17.5 or 22.5 cm. A mixture of 3.7, 4.9 and 6.1 m pieces yielded 599 logs and 69.40 m³ at the lower thresholds. Fixed 4.9 m logs yielded 498 and 63.56 m³. Product weights are illustrative. These are gross cutting simulations. Net value needs observed defects, actual price schedules, processor data and mill recovery.

## Validation and sources

Prioritize diagnostic visits at F1 and F4, with a lower-disagreement comparison at A3. Freeze the predictor, utilization and failure criteria before separate random validation. Verify actual harvested boundaries, residual exclusions, dates, live/dead definitions, species, delivery tickets and scaling basis. The [BC LEFI specification](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/lidar_efi_product_delivery_specifications_june2025.pdf) describes calibration and independent validation. These 12 plots fall short of the 30-sample floor per defined calibration stratum. No official AVAST, FAIB Tier 2, cruise or harvest total was available for this tract.

[Earlier research](RESEARCH.md) describes the previous pilot and model settings. Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), [BorFIT](https://doi.org/10.1594/PANGAEA.980505), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The returns were normalized, filtered, voxelized, analysed and recoloured. Contains modified Copernicus Sentinel data 2024 and 2025 via AWS Earth Search. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia. The Rust adaptation retains the source license and [notice](NOTICE).
