# Stuart–Nechako drainage screening on PAVICS

21 December 2026 · [Reproduction scripts](../../scripts/lidar/pavics-pilot/ncd/) · [Original two-sheet experiment](bcts-road-water-forest-2026-12-20.md) · [PGMaps reach register](../forestry-road-design/stream-screening.md)

Use these outputs to choose field checks. Even the strongest screen missed 15 of 29 historical non-classified drainages (NCDs) and flagged 9 of 34 historical streams. No matched survey confirmed a hydrologically connected non-classified drainage (HC-NCD). The trial cannot estimate HC-NCD accuracy, justify removing a stream, or assign a riparian width.

## Three screens on the original 26 sites

The 52 core sheets are the same two survey-matched sheets per operating area as in the original pilot. These are full tile footprints, not complete operating areas. We kept all 6,226 original 1 ha segments, added up to a kilometre of neighbouring survey-matched bare-earth elevation (123 extra sheet uses), and rerouted drainage on the expanded grids. Assertions check the core against the original elevations and every line vertex against the observed core. The first alignment check exposed a 1 km origin error in the expanded grid. The figures below use the corrected run only.

| Method | Drainage review | Of these, check fish access | Stream-like | Insufficient profiles | Extra scoring time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Paired-bank rule | 4,086 | 115 | 2,119 | 21 | 0.37 ms |
| Bank continuity and valley shape | 4,022 | 126 | 2,183 | 21 | 0.79 ms |
| Extra Trees | 4,995 | 166 | 1,210 | 21 | 6.64 s |

Shared wall time was **45.71 s** for grid preparation, routing and survey indexing plus **9.14 s** for the line anchors, masks, profiles and downstream checks. The Rust kernel took 0.88 s summed across workers within the second stage. The first two scoring times are means of 50 repetitions on the ready features. Extra Trees includes fitting a separate model per area. Adding the shared stages once gives about **61.5 s** for the three screens on cached inputs. It excludes software setup, public data queries, the supplemental survey trial, export and the independent path replay. The initial 25 web requests took 7.31 s. Reading and routing the 50 supplemental sheets took 15.77 s, and historical model validation added 1.98 s.

All terrain calculations and model fits ran on PAVICS with three worker processes for raster work, one thread per numerical library and six allowed logical CPUs. No GPU or raw point cloud reprocessing was needed. The pilot used the existing 1 m BEM in EPSG 3153 and did not change the production queue, rasters or reviewed classes.

### How to interpret a line

1. Start at the existing vertex nearest half the line length. Search within 15 m for the nearest flow path with at least 1 ha of contributing area, falling back to the highest local accumulation. Follow the dominant upstream branch and downstream flow. Sample up to 21 perpendicular transects at 5 m intervals over a nominal 100 m window. A local window can extend past a confluence or stop early. It does not establish continuous bed length.
2. Measure relief on the original elevations. The rule calls a window stream-like when both banks rise at least 15 cm within 5 m of the centre on at least half the usable profiles. The second screen looks for 10 cm banks within 3 m on at least 40% of profiles, four consecutive such profiles and at least 15 cm mean valley relief at 10 m. It also accepts the stronger bank criterion on at least 75% of profiles. Both abstain below eight profiles. These numerical proxies are experimental. They cannot measure scour, alluvium or seasonal flow.
3. Extra Trees uses log upstream area, slope, the two bank fractions, longest run, two mean paired bank heights, valley relief and asymmetry. It uses 200 trees, balanced class weights, minimum leaf size three, seed 47 and a 0.50 vote cutoff. Votes are uncalibrated. The model receives no map IDs, survey attributes, class text, fish records or coordinates as predictors.
4. Apply the same downstream check to each result. Follow D8 for at most 2 km, stopping on a sink or missing route. Test for contact with 20 m buffers around fish observations, obstacles and assessed barriers or potential barriers. Test Freshwater Atlas stream-line contact within the core separately. Filled terrain can misroute through roads or wetlands. Of 6,226 anchors, 1,470 have upstream edge influence. A failed contact gives no evidence of fish absence.

### How to use the shortlist

All three screens requested drainage review on **3,587** lines. Across all lines, 225 paths approached fish observations, 146 met only an obstacle or crossing flag without reaching a fish record, 3,064 encountered only mapped stream evidence and 2,791 had no such evidence. No path met a recorded obstacle strictly before its first fish contact. Missing barriers and incomplete downstream coverage are plausible.

Of the 225 fish-linked paths, **92** also passed all three drainage screens. A second implementation traced all 225 and reproduced their first contact distances to the rounding precision of the output. The 92 lead to **six distinct first fish observation IDs**. Those observations date from 1976 to 2000. They do not represent 92 independent field confirmations. Of the 92, 85 have all 21 profiles and no upstream edge flag.

| Operating area | Shared fish-linked flags | Full profiles without upstream edge influence | Distinct first fish records |
| --- | ---: | ---: | ---: |
| Salmon | 43 | 40 | 3 |
| O'cock | 25 | 24 | 1 |
| Nahounli | 14 | 14 | 1 |
| Rainbow | 10 | 7 | 1 |

Start with `first_for_record=True` in `Drainage-field-review.csv`. The six rows cover the six records, preferring complete profiles and a shorter trace. Coordinates are WGS84 at the snapped terrain anchor. Pair `site` and `k` to find each original line in `screen.geojson`. Visit the route and the receiving water, including possible seasonal connections. Record flow, bed, banks, scour, deposits, continuous length, barrier type and permanence, evidence for fish access and an independent reach classification. For an accuracy study, also sample disagreements, stream-like reaches and missing links across new catchments. The shortlist alone would bias that study.

## Comparing with public field evidence

**Original pairs.** Within supported core terrain, 43 BC stream survey records included 42 with a yes/no visible-channel observation across seven areas. Three explicitly described S4 streams. There were no explicit NCD or HC-NCD labels inside these pairs. Of the 42, 31 lay within 20 m of an original line. Comparing nearby segment predictions with *no visible channel* gave 22/31, 23/31 and 26/31 agreements for the rule, shape and Extra Trees respectively. Gold alone contributed 17 of those 31. At the 20 m match distance, excluding Gold gave 8/14, 9/14 and 10/14. The field point may be far from the line midpoint. Visibility is a separate diagnostic and cannot validate drainage class.

**Supplemental regional comparison.** We searched historical notes in the [BC Stream Inventory Sample Sites layer](https://delivery.maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_fish/MapServer/0), PSCIS assessments and habitat confirmations. Of 1,040 stream survey comments returned by the broad regional text query, 75 had explicit code mentions on the footprints of 3,185 available sheet entries. Of these, 66 had observed ground at the point. We excluded ambiguous mentions of transitions, other reaches or width alone, leaving 63 usable labels from eight areas. Three S4 surveys also occur in the core set. Two PSCIS mentions were inconclusive. The wider search for connected drainage and barrier language found six stream survey comments and two crossing comments, with no confirmed HC-NCD at a pilot location.

This comparison measures agreement at the survey coordinates using individual sheets, not line detection across a landscape. The 60 dated labels span 1998–2002 and three are undated. The surveys predate the LiDAR and current handbook. Reaches can change and sites with explicit text can differ systematically from unlabelled sites.

| Method | NCDs found / 29 | Streams correctly retained / 34 | Agreement / 63 | Balanced accuracy |
| --- | ---: | ---: | ---: | ---: |
| Paired-bank rule | 14 | 25 | 39 (61.9%) | 60.9% |
| Continuity and shape | 12 | 24 | 36 (57.1%) | 56.0% |
| Extra Trees | 10 | 11 | 21 (33.3%) | 33.4% |

Always predicting stream would give 34/63 (54.0%) and 50% balanced accuracy. The two rules were fixed before scoring. For model validation, withhold the entire source operating area, any matching first three components of the surveyed watershed codes and training points within 5 km of a test station. There were 25 distinct watershed prefixes. They are a grouping proxy. Each map prediction also excludes training data from the mapped area, associated survey prefixes and points within 5 km of mapped anchors. Labels were geographically concentrated. Two folds had just five and four stream examples left for training. This limits transfer and is one plausible reason the model over-flagged streams.

Restricting to the 43 stations that reached 1 ha gave 28, 25 and 16 correct respectively. Restricting instead to the 24 stations with no upstream edge flag gave 14, 13 and 10. These are small, clustered samples. The rule is the most useful starting point here, and remains unsuitable for automatic reclassification.

## What other work contributes

- [B.C. Fish-stream Identification Handbook, sections 3.3 and 4.7](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/visual-resource-mgmt/fish-handbook.pdf) distinguishes low fluvial evidence with no connection from a connection to fish habitat that fish cannot ascend because of a permanent physical barrier. A fish-accessible feature may instead be a fisheries sensitive zone. The handbook also addresses short channels with field-confirmed destinations. We leave that route unresolved. Segment lengths between tributaries cannot settle the [FPPR stream definition](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004#section1).
- [B.C. FREP riparian protocol, 2025](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/frep/protocol-documents/frep-riparianprotocol.pdf#page=23) checks stream identity in the field and removes non-streams from the stream sample. Using retained streams alone as a validation set would lose important negative examples.
- [Hakai's Calvert and Hecate Island work](https://catalogue.cioospacific.ca/dataset/ca-cioos_0e4f324c-6498-4c89-9e19-f2f9f474a1df) discusses the errors a single initiation threshold can introduce across terrain and soils. [Metes and colleagues](https://www.usgs.gov/publications/ephemeral-stream-network-extraction-lidar-derived-elevation-and-topographic-attributes) recovered more ephemeral channels using openness and wetness, with additional false positives. Seep-fed channels remained hard to detect.
- [Québec headwater research](https://hess.copernicus.org/articles/28/1027/2024/index.html) combined incision and hydrologic evidence and compared results across soil conditions. The next useful test here would stratify by surficial material and infiltration, include surveyed channel absences, and withhold whole catchments. Improving downstream routing through culverts and beyond tile edges is a separate prerequisite for assessing HC-NCD.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

## Follow-up on soil, connectivity, openness and local thresholds

**Keep the original bank rule as a field screen.** None of the four experiments improved its 39/63 historical agreement. Rerouting improved upstream support in the aggregate, but changed some downstream destinations. Review changed paths before adopting them. No tested method has validated HC-NCD accuracy.

[Reproduce the comparison](../../scripts/lidar/pavics-pilot/ncd/README.md#four-follow-up-experiments) · [Read the map and CSV columns](../../scripts/lidar/pavics-pilot/ncd/GUIDE4.md)

All 26 original paired sites went through each experiment on PAVICS. The station comparison used the original 63 survey IDs and labels in eight areas. A separate check reproduced the original contributing area, upstream edge flag, bank fraction, fish distance and rule decision for every line. The comparison keeps the original geometry, anchors and 21 insufficient-profile cases. It does not measure network completeness or propose new linework.

| Screen | NCDs found / 29 | Streams kept / 34 | Correct / 63 | Agreement | Balanced accuracy |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original paired banks | 14 | 25 | 39 | 61.9% | 60.9% |
| Wider routing | 14 | 24 | 38 | 60.3% | 59.4% |
| Wider routing with culverts | 14 | 24 | 38 | 60.3% | 59.4% |
| Fixed 1 ha initiation threshold alone | 9 | 23 | 32 | 50.8% | 49.3% |
| Locally calibrated initiation threshold alone | 18 | 12 | 30 | 47.6% | 48.7% |
| Logistic control with channel measurements | 10 | 15 | 25 | 39.7% | 39.3% |
| Control plus soil and surficial material | 14 | 9 | 23 | 36.5% | 37.4% |
| Control plus openness and wetness | 9 | 13 | 22 | 34.9% | 34.6% |
| All four together | 15 | 6 | 21 | 33.3% | 34.7% |

Each addition needs its own control. Soil lost two correct decisions and openness lost three compared with the **same logistic model** using original terrain alone. Local thresholds lost two compared with a fixed 1 ha threshold. They recovered more historical NCDs at the cost of flagging 22 of 34 streams. Adding the culvert cuts changed no historical decision beyond the expanded window. The sole lost rule agreement was a historical stream in area 621 whose paired-bank fraction fell from 0.667 to 0.381 with additional terrain.

### What changed in the experiment

- **Soil.** Join the dominant mapped component from [BC SIFT](https://www.env.gov.bc.ca/esd/distdata/ecosystems/Soil_Data/SIFT/Documents/About_Sift.pdf) using drainage class, texture and mode of deposition as surficial material. Add the [Ross et al. hydrologic soil groups](https://doi.org/10.3334/ORNLDAAC/1566) from the [Natural Capital Alliance reclassification](https://data.naturalcapitalalliance.stanford.edu/dataset/sts-c248985b3821c0f91f458b3188b4ab1b92b3e95679ec6bd99565bab55fd8616e). These are proxies for runoff and infiltration. Hydraulic conductivity was not measured. Mapped drainage and deposits covered 3,053 anchors and 57 stations, hydrologic groups covered 5,660 and 62, and at least one soil attribute covered 5,670 and 63. Missing soil evidence falls back to the control in the soil-only addition.
- **Connectivity.** Extend the original two-sheet margin from 1,000 to 1,500 m, and the individual historical sheets from no margin to 1,000 m. Keep observed cores fixed and add available neighbours from the same acquisition. There were 196 additional sheet uses for the 26 pairs and 232 for 45 historical grids. Apply D8 routing before and after a separate, experimental road-fill adjustment. Use BC highway roadway culverts, active forest culverts and PSCIS closed-bottom structures. Across 31 mapped structure occurrences on supported core-run grids, 26 cuts passed the terrain checks. Test 16 orientations at radii of 9, 14 and 19 m. Require valid terrain, moderate approach grade and a raised centre. Lower only to an interpolated grade on a working copy. The estimated axis and invert need survey verification. No production BEM changed.
- **Openness and wetness.** Sample the original surface around each widened-grid anchor along eight azimuths, using ray offsets through 8 and 50 cells. Derive positive and negative openness from extreme elevation angles. Wetness uses `ln(specific contributing area / max(local slope tangent, 0.005))` on the 1 m grid. Complete inputs covered 5,924 anchors and 61 stations. Fall back to the control in the openness-only test where incomplete.
- **Local initiation.** Use only training stations to select an area cutoff from 0.125 to 64 ha by balanced accuracy. Separate absolute slopes below 3% from steeper slopes only when each class has at least three samples in that stratum. Otherwise use the pooled training cutoff. The chosen thresholds often reached the upper end of the range. This tests the threshold at known anchors, without regenerating a full network.
- **Fitting.** Hold out the full operating area, related three-part watershed prefixes and training stations within 5 km of test anchors. The logistic control uses the two bank fractions, longest run, valley relief, slope and log area. Fit scaling, median imputation and categorical indicators on each training fold. Use balanced weights, regularization C of 0.1 and a 0.5 decision threshold. The combined fit uses the conditioned profiles, local threshold-scaled area, soil and terrain variables. Its training area ratios are calibrated with each training area's labels withheld. This is a separate control from the original Extra Trees trial.

### Connectivity and uncertainty

Upstream edge influence changed from 1,470 to 1,426 with the wider grid and to 1,420 after the culvert adjustments. Overall, 65 cleared and 15 became edge-affected. The corresponding station count fell from 39 to 27. Culvert conditioning changed contributing area at 135 line anchors and changed nine of the paired-bank decisions. Only two experimental cuts were supported on the historical grids, and neither changed station accumulation. There is too little evidence to estimate culvert-specific accuracy.

Modelled fish contacts fell from 225 to 202. All 23 lost contacts were in O'cock, and all 23 had changed downstream trace lengths. The expanded reference query retained all 67 original fish record IDs. The changes occurred in the wider routing step before culvert adjustments. They do not establish a loss of fish habitat. No path encountered a documented obstacle before the first fish contact. Seasonal flow and permanent barriers still need field verification.

**Exploratory check after seeing the results.** Restrict each alternative to lines with 40–60% paired-bank support. This affected 952 potential decisions and only five historical stations. None of the alternatives corrected a missed station in that subset. Six of eight historical areas had examples of only one class. Two areas contained 25 of the 29 historical NCDs. The small, clustered sample calls for independent paired surveys of streams and drains in the same catchments. Prioritize changed downstream paths in O'cock and mapped crossings with verified inlets, outlets and fish access.

### Timing on PAVICS

| Stage | Elapsed time or scope |
| --- | ---: |
| BC WFS queries, all public context layers | 18.77 s |
| Soil join and hydrologic group window, lines and stations | 2.14 s |
| Wider routing, crossing tests and terrain features for 26 pairs | 89.00 s |
| Same processing for supplemental historical grids | 58.51 s |
| Openness and wetness within the pair run | 0.112 s summed worker time |
| Culvert adjustments and second routing within the pair run | 51.91 s summed worker time |
| Geographic splits for 26 areas | 0.067 s |
| Threshold calibration and scoring | 0.079 s |
| Logistic control, soil addition, openness addition | 0.19 s, 0.39 s, 0.18 s |
| Combined calibration and scoring | 0.96 s |

These are measured stages on cached BEMs with three raster workers and six allowed logical CPUs. Summed worker intervals overlap within the 89 s wall time. Do not add them to it. Results exclude setup, GIS export, the later audit and transfer. The additional GIS package contains the 6,226 lines, per-area counts, station errors, visible-channel diagnostic and timing summary. Generated observations, locations and predictions stay outside Git.
