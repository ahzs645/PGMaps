# Does better tree separation improve BC live net volume estimates?

PGMaps research trial, 14 December 2026. The estimator target is compiled live net m³/ha at 17.5 cm utilization. All percentage errors use the same field plots. The independent tree labels are from a separate drone study.

## Planning decision

Use the existing canopy and raw Whitebox scenarios for preliminary planning. Keep 75% Whitebox density plus 25% canopy as a low-cost comparison. Where field time is available, check the highest volume stands and suppressed stems before spending more on inference. Use SCATR FIV2 with PGMaps for reviewing crown boundaries. For the next volume trial, test 75% canopy plus 25% **standalone ForestFormer3D density** on new plots. Putting ForestFormer3D inside the combined tree ranker is a different experiment.

There is no measurable case here for a regional GPU purchase. The two most similar sheet errors differed by only 0.022 percentage points. Over the sampled 0.642 ha that is about 0.0145 m³ in summed absolute differences. Changing one plot's volume source reverses that small ordering. No new paid compute was used.

## Field results

Each predictor was fitted on other LiDAR sheets. Columns at right repeat the procedure holding out entire map regions or BEC zones. They reuse the same 12 plots and are sensitivity checks. Lower WAPE is better. Negative bias means underestimation.

| Predictor | Sheet WAPE | Net bias | Region WAPE | BEC zone WAPE |
| --- | ---: | ---: | ---: | ---: |
| P95 canopy height × cover | 40.26% | −1.57% | 37.98% | 36.85% |
| Raw 5 cm Whitebox density | 36.64% | −0.87% | 38.66% | 35.92% |
| 75% Whitebox density + 25% canopy | 36.52% | −1.05% | 38.16% | 35.31% |
| 75% canopy + 25% Whitebox density | 38.71% | −1.40% | 37.15% | 35.67% |
| 75% canopy + 25% ForestFormer3D density | 36.61% | −1.13% | 35.25% | 35.16% |
| ForestFormer3D density | 37.09% | +0.20% | 42.77% | 37.91% |
| ForestFormer3D footprint × height | 36.13% | −6.40% | 41.38% | 43.06% |
| SCATR FIV2 density | 45.43% | −5.09% | 52.15% | 46.13% |
| PGMaps three-grid density | 43.49% | −1.74% | 42.50% | 41.70% |
| PGMaps ranker density | 42.36% | −4.45% | 42.25% | 39.46% |
| PGMaps + FIV2 density | 44.33% | −7.06% | 42.85% | 41.91% |
| PGMaps + FIV2 + ForestFormer3D density | 42.91% | −4.54% | 42.26% | 40.86% |

**Why I would keep both CPU scenarios.** Against raw Whitebox density, the ForestFormer3D blend was better on six plots and worse on six. Three of six sheets improved. Resampling six sheets with replacement in all 46,656 ordered draws gave a positive improvement in 49.4% of draws. The middle 95% ranged from −14.36 to +12.02 percentage points. This measures variation in the fixed held-out errors, excluding refitting and model selection. There is little evidence for choosing between them. Against the same 75% canopy blend with Whitebox, replacing the density term saved 2.09 points on average but the range still crossed zero.

The footprint model had the lowest sheet WAPE but lost ground on both wider tests. It was added after seeing the count results to measure an effect of changing lower returns while tops stayed fixed. Treat it as exploratory. Plot 4047027 had 233 m³/ha against 116 from raw Whitebox and 114 from the ForestFormer3D blend. A small overall bias hides this kind of error. Summing the listed stem contributions changed the total from 65.076 to 64.935 m³, almost entirely at 4045252. On the listed-stem target Whitebox scored 36.41% and the ForestFormer3D blend 36.90%.

### What went into the volume estimate

- The 12 airborne plots cover 0.642058 ha in six sheets, three map prefixes and three BEC zones (SBS, ESSF and BWBS). A field tree's location and volume never select candidate boundaries. Plots contributed previously to model exploration. Withholding whole groups limits leakage but does not create a fresh validation sample.
- For canopy, count density, summed cubed height per hectare and footprint × height per hectare, fit one zero-intercept slope minimizing area-weighted squared errors on the training plots. Average the calibrated predictions for blends. Each footprint is the number of occupied 0.5 m plan cells times 0.25 m², including buffered branches. A 5 cm Whitebox setting describes the processing scale, not survey accuracy.
- WAPE is the sum of plot area times absolute m³/ha error, divided by total compiled volume. Bias preserves the signs. MAE is the unweighted mean absolute difference in m³/ha. The raw reference used the earlier 80 m context. Re-scoring its frozen labels on the same buffered return index and eligibility criteria gave the same 1,335 in-plot tops and count predictions. This check does not rerun Whitebox on a smaller tile.
- An alternative approach estimated contribution per detection in five height bins cut at 10, 15, 20 and 25 m. One-to-one training links supply compiled net volume and unmatched detections contribute zero. A second variant expands by training total divided by linked volume. The best sheet WAPEs for these two approaches were 52.65% (raw Whitebox) and 51.24% (ForestFormer3D), respectively. Neither supports summing individual tree estimates for operational volumes.
- On 1,120 listed stems, a one-to-one link requires ≤2 m in plan and height difference ≤max(3 m, 25% of field height). Of 252 stems at least 17.5 cm DBH, the ranker linked 145, adding FIV2 linked 115 and adding both linked 116. Whitebox linked 177 with many more detections. At all diameters, the FIV2 ranker linked 364 versus 322.3 on average after rotating detected locations about plot centre in 23 increments of 15°. Coincidences are common. The 28.73 m³ attached to its links is a diagnostic using known stems. It is not a predicted volume or confirmation of tree identities.

## Manual tree comparison

We rescored stored first and repeat masks on 13 BorFIT plots at four sites, 504 eligible manual IDs. Each PGMaps fold trains on the other three sites. A match needs ≥50% intersection over union (IoU) and each candidate can match only once. Both reference and predicted trees require ≥30 returns at or above 2 m and a top ≥5 m. F1 is twice the number matched divided by the sum of reference and predicted counts. A clean pair needs both trees ≥90% pure and complete with distinct matches.

| Selection | First F1 | Repeat F1 | First / repeat clean pairs of 2,503 | Lost / gained matches |
| --- | ---: | ---: | ---: | ---: |
| PGMaps ranker | 59.11% | Same masks | 140 | — |
| FIV2 alone | 56.60% | 56.11% | 167 / 170 | 15 / 10 |
| PGMaps with FIV2 | 64.49% | 64.86% | 171 / 204 | 9 / 12 |
| With ForestFormer3D as well | 64.99% | 64.81% | 200 / 193 | 11 / 16 |
| FIV2 ranker plus lower fill | 64.49% | 64.86% | 173 / 208 | 9 / 12 |
| Fill plus supported split | 64.42% | 64.94% | 173 / 211 | 8 / 12 |

The first-to-repeat comparison uses previously saved three-thread and single-thread FIV2 predictions, retraining the rankers and keeping ForestFormer3D fixed. It cannot attribute all change to thread count. For 361 of 504 manual trees, the best overlapping PGMaps + FIV2 candidate changed by at least one return. This comparison checks exact membership, ignoring ID renumbering. Only 21 changed match status. The viewer includes a successful repair and a counterexample, deliberately selected to show both outcomes. EN22063_10 informed the earlier smoothing choice.

### Lower returns and alternative boundaries

A supported proposal needs at least 30 returns overlapping the chosen ID, ≥60% of that proposal owned by the ID, and occupancy in six half-metre layers within 55 cm of the upper axis. At least one layer must reach below 65% of height. For the fill, require majority support for the parent and two assigned neighbours within 50 cm of a free lower return. No assigned point is overwritten. The optional split requires two supported groups with axis separation ≥90 cm, each with at least 10% of the parent. These are indications of vertical continuity. Branches can mimic stems and the 2 m cutoff removes the stem base.

For 492 manual trees with at least ten returns below 65% height, compare each full-height best candidate to the reference on that lower portion. Missing IDs score zero. Mean lower IoU rose from 53.23% to 53.35% on the first pass and from 52.70% to 52.89% on the repeat with filling. In EN22063_5 the split recovered tree 5 from 20.0% to 75.3% IoU. In EN22065_10 tree 51 still failed, and tree 52 deteriorated.

Across all buffered airborne crops the fill attached 879 points on the first training variant and 880 on the second. No supported split triggered. Peak counts and heights stayed fixed. Footprint-based sheet WAPE changed from 40.61% to 40.57% and from 40.68% to 40.55%. Keep these edits available for review only.

Of the 641 eligible in-plot FIV2 ranker candidates, 84 were flagged against the alternative training run and 142 against the two-model ranker. A flag means best ID overlap below 75% or two alternative IDs each holding ≥20% of a tree. These are review thresholds, not verified field mistakes. The archive preserves the original masks, source tags, alternatives and return-order fingerprints.

## Computing and limits

The new airborne inference used local CPU adapters on 563,987 normalized returns including ground and 362,778 elevated rows. Two fresh single-thread FIV2 passes at seed 33 took 138.85 and 131.81 seconds and assigned every elevated row identically. ForestFormer3D took 91.98 seconds on one pass. The prepared PGMaps ranking steps took 21.76 s alone, 22.82 s with FIV2 and 23.93 s with both. Timing excludes startup, fitting, existing Whitebox, SAM and grid caches, input preparation, and reporting. Some runs shared compute. This is not an end-to-end regional timing.

The neural runs used [SCATR-ITS](https://github.com/ruoppa/scatr_its) FIV2 with a 46 m superpoint radius and upstream overlapping 16 m segmentation windows. [ForestFormer3D](https://github.com/SmartForest-no/ForestFormer3D) used one 22 m window and a 0.5 m edge exclusion to cover the 4 m buffer around the largest field plot. This differs from the earlier 16 m drone window. Native GPU agreement and full-tile boundary continuity remain unverified. Review non-commercial terms before operational use. [SelectAnyTree](https://github.com/thanhhff/SelectAnyTree) still described code and weights as forthcoming when checked. It received no score.

The next decision test should freeze predictors before visiting new stands, stratify by BEC, high volume and layering, and reconcile a common footprint and utilization definition with independent cruise or scale records. None of these experiments measures actual 30 ha Gaffney harvest error, official FAIB Tier 2 performance or mill recovery. No production default, deployment or paid GPU job changed.

BorFIT by Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), [PANGAEA.980505](https://doi.org/10.1594/PANGAEA.980505), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped, normalized and recoloured with predicted IDs. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia.

See [REPLAY.md](REPLAY.md) for the code and evidence layout.
