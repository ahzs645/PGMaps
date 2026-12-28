# BC drainage assessments and the Stuart–Nechako LiDAR screen

21 December 2026 · [PAVICS replay](../../scripts/lidar/pavics-pilot/ncd/README.md#provincial-retraining-and-permit-sensitivity) · [Output columns](../../scripts/lidar/pavics-pilot/ncd/BC-GUIDE.md) · [Original sites and benchmarks](stuart-nechako-drainage-2026-12-21.md)

Use the paired-bank rule to plan field visits. Leave the PGMaps register and any existing protections intact. The new survey model still missed 10 of 29 historical non-classified drainages (NCDs) and sent 22 of 34 historical streams for drainage review. No matched label supports an accuracy estimate for hydrologically connected non-classified drainages (HC-NCDs).

## Evidence and geography

- The 26 Stuart–Nechako samples are **52 paired 1 m bare-earth sheets**, with 6,226 existing lines at the 1 ha threshold. Three labelled S4 stations occur here. There are no verified NCD or HC-NCD examples in the pairs. Report line counts separately from accuracy.
- The regional comparison keeps the **same 63 historical station IDs** from eight areas, including those three S4 stations. Sixty observations are from 1998–2002 and three are undated. We score the terrain at each station. This cannot measure missed channels, current field accuracy or classification across all 26 sites.
- We queried province-wide [BC stream sample sites](https://delivery.maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_fish/MapServer/0), [PSCIS assessments and habitat confirmations](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/land-based-investment/forests-for-tomorrow/pscis-user-guide-v2.pdf) through BC OpenMaps. Of the records dated 2003 onward, 405 stream survey comments and 254 crossing comments mentioned an NCD or a spelling variant. Some referred to a different reach, used tentative language or mixed classes. A comment mentioning NCD is not necessarily a field classification.
- A separate connected-drainage search returned 94 stream site and four crossing narratives. One 2000 survey (FISS 64908) mentions a wetland transition and a permanent barrier. It does not establish a seasonal hydrologic link to downstream fish habitat at the measured station. No usable explicit HC-NCD label emerged. This is a search of public narrative fields, with incomplete coverage of reports, spellings and unpublished assessments.
- We selected 760 explicit site or channel nominations including stream controls. After 16 repeat or closely spaced exclusions, 744 remained. A 5 km guard applied to the original station and segment anchors, plus ID and available watershed-prefix checks. The closest retained external point was 23 km away. PSCIS lacks the watershed prefix used in the FISS comparison.
- Both [LiDARBC DEM indexes](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer) supplied native 1 m ground. The smaller sheets covered 100 nominations. Larger sheets intersected another 173. Of 744, 471 lacked an indexed match and 157 lacked usable ground at the point. Two of the remaining 116 were excluded for wetland ambiguity. The **114 external records** came from 89 usable sheets, with 77 NCDs and 37 streams. Eleven came from stream surveys and 103 from crossing assessments. Half had upstream edge influence.
- The new field sample spans **2007–2025**. Only two accepted records were from 2022 onward, PSCIS 198213 and 204380, both NCDs. The explicit 2024 NCD at crossing 203632 fell on missing ground. Removing the 2022 and 2025 examples left the pooled score at 31/63 and changed 128 line decisions. Many field visits predate the 2018–2025 terrain. Source type, terrain, reporting practice, and survey year are confounded with class.

## Fixed comparison

The same Rust routing and bank profiles ran on each external station's native ground grid. Large rasters use 2 km analysis cells with up to 1 km of surrounding support on each side. No interpolation fills an unsupported station. Each Extra Trees fit uses the original nine terrain predictors, 200 trees, minimum leaf size three, balanced weights, seed 47 and 0.50 vote cutoff. Test folds exclude the operating area, known related watershed prefixes and stations within 5 km. Coordinates, source class, year, IDs and fish records never enter the predictors. The external-only comparison uses no regional labels. The pooled comparison adds external examples to the allowed regional training folds.

| Method | NCDs found / 29 | Streams retained / 34 | Correct / 63 | Balanced accuracy | Map flags / 6,205 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Paired banks | 14 | 25 | 39 (61.9%) | 60.9% | 4,086 |
| Original Extra Trees | 10 | 11 | 21 (33.3%) | 33.4% | 4,995 |
| Add stream survey sites only | 13 | 11 | 24 (38.1%) | 38.6% | 4,629 |
| Add crossing assessments only | 17 | 14 | 31 (49.2%) | 49.9% | 4,123 |
| Add both (pooled) | 19 | 12 | 31 (49.2%) | 50.4% | 4,073 |
| External surveys alone | 23 | 12 | 35 (55.6%) | 57.3% | 5,232 |

The pooled result improves agreement by 15.9 percentage points over the original model. Against the bank rule it finds five more NCDs while incorrectly flagging 13 more streams. At the 24 stations without upstream edge influence, the bank rule got 14 right and the pooled model 11. The pooled model retained one of three S4 stations in the original pairs. The bank rule retained two. That sample cannot measure sensitivity to NCDs.

The similar total flag counts hide **2,333 disagreements**. The two methods flagged 2,913 lines together, including 90 whose original downstream trace approached a fish observation. Treat these as field leads. The 21 lines with fewer than eight usable profiles remain unscored. At a separate set of 31 survey points within 20 m of mapped lines, pooled decisions agreed with a channel-visibility indicator 28 times. Without Gold, that fell to 11 of 14. Visibility cannot determine NCD or HC-NCD status.

## Separate test using recent permit codes

[BC Energy Regulator stream permits](https://open.canada.ca/data/en/dataset/301f1f04-7ff8-4025-86fe-7981b0a614ea) locate approved works. The [application guidance](https://www.bc-er.ca/files/application-manuals/Energy-Resource-Activity-Application-Manual/ERAAM-Chapter-4.8.pdf#page=4) addresses NCDs under a different regulatory context. A coded approval is a **proxy label**. It gives neither the field survey date nor proof that crews applied the forestry field key. We never treated these records as independent validation or inferred HC-NCDs from them.

The OpenMaps snapshot had 4,297 approved S1–S6 or NCD points from 2024 onward, including 982 NCDs. We kept GPSD and GPSND source codes more than 5 km from the regional stations, original map anchors and accepted external surveys. Of 1,626 eligible points, 1,054 intersected the small-sheet index. We removed nearby conflicts, suppressed repeats within 50 m and paired each NCD with the nearest unused stream control of the same location source within 30 km, newest NCDs first.

| Training comparison | NCDs found / 29 | Streams retained / 34 | Correct / 63 | Balanced accuracy | Map flags / 6,205 |
| --- | ---: | ---: | ---: | ---: | ---: |
| First 60 permit pairs | 20 | 20 | 40 (63.5%) | 63.9% | 4,976 |
| First 60 plus pooled surveys | 19 | 17 | 36 (57.1%) | 57.8% | 4,528 |
| All 202 permit pairs | 24 | 20 | 44 (69.8%) | 70.8% | 4,683 |
| All 202 plus pooled surveys | 23 | 20 | 43 (68.3%) | 69.1% | 4,481 |

The two permit runs overlap. Expanding from three approval dates to 44 exposed two limitations.

- **Concentrated training data.** Of 404 permits, 370 were approved in 2026 and 165 on 17 December alone. Removing every pair touching that date left 106 pairs. The permit model then scored 41/63 (20 NCDs and 21 streams).
- **Concentrated test gains.** Compared with the rule, the full permit model corrected 11 decisions and lost six. It improved three areas, worsened two and tied three. Ta-Da-Chun alone contributed six net gains. Leaving those 12 test stations out yields 35/51 for the model versus 36/51 for the rule. All three original S4 stations at Crystal were retained by the full permit model. There is no positive NCD sample in those pairs.

The exploratory **7.9 percentage point** advantage over the rule comes with 14 streams flagged for review instead of nine. Testing several alternatives on the same 63 stations can overstate transfer. Use disagreement and potential fish connectivity to choose visits. Do not assign classes automatically.

## Runtime and next checks

All fits, predictions and terrain calculations ran on PAVICS with six allowed logical CPUs, three raster workers and single-thread numerical libraries. No GPU, new point clouds or CHM regeneration were needed. The existing network and Rust profiles supplied the 26-site inputs. Wall times exclude setup, initial survey search, reading notes and transferring results.

| Stage | Work | Seconds |
| --- | --- | ---: |
| External ground, small sheets | 86 sheets, 100 supported locations | 77.7 |
| External ground, large sheets | 22 sheets, 16 additional supported locations | 117.0 |
| Survey comparison | Six model variants, regional folds, 26 sites and export | 53.9 |
| Initial permit check | 55 sheets, 60 pairs and two variants | 70.0 |
| Expanded permit check | 217 sheets, 202 pairs and two variants | 180.4 |
| Omit the largest approval batch | Regional scoring only, cached terrain | 2.2 |

The pooled field model alone took 1.86 s for regional validation and 6.68 s for the map. The expanded permit-only model took 2.17 s and 7.44 s. Permit timings include overlapping sheet use. The expanded run reused the permit index. Compare timings within their stated scopes.

For each new catchment, retain complete BEM coverage, trace connections past tile edges, verify culverts and record the actual reach used for the decision. Collect independently classified examples of streams, NCDs, HC-NCDs, accessible non-stream habitat and uncertain cases. Record the field date, GPS precision, continuous length, fluvial features, seasonal connection, receiving water, fish access and permanent barriers. Preserve negatives and ordinary stream controls. Hold new catchments out of model development. The [BC handbook](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/visual-resource-mgmt/fish-handbook.pdf#page=37) and [FREP protocol](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/frep/protocol-documents/frep-riparianprotocol.pdf#page=23) explain why visibility, geometry and retained stream samples alone cannot settle these questions.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Independent analysis without agency endorsement.
