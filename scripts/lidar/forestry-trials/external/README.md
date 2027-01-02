# Matching individual trees in BC drone LiDAR

## Decision for a planning pilot

**Update, January 2027:** add SegmentAnyTreeV2 to the ranker. With all eight PGMaps candidates and FIV2 it scored 73.09% here, up from 64.99%. It also beat FIV2 and FF3D on 18 plots from outside BC. See [SegmentAnyTreeV2 added](#segmentanytreev2-added-january-2027). The rest of this page describes the earlier, frozen comparison.

Use the PGMaps ranker with SCATR-ITS FOR-InstanceV2 (FIV2) proposals as the first research option. Keep ForestFormer3D (FF3D) as a second view when a forester needs to review adjacent trees. Show the competing IDs side by side. The winning combination on average can still miss the smaller tree that prompted the review.

These are exploratory CPU experiments on four northern BC sites. They cannot establish timber volume accuracy, FAIB compliance or performance on regional airborne LiDAR. The two stronger external model families include non-commercial code. Resolve licensing before operational use.

## Results from the first completed run on each plot

| Proposal sources                  | Predicted IDs | Matched / 504 |     F1 | IoU ≥90% | Clean pairs / 2,503 | Added model time |
| --------------------------------- | ------------: | ------------: | -----: | -------: | ------------------: | ---------------: |
| Existing PGMaps ranker            |           467 |           287 | 59.11% |      106 |                 140 |                — |
| PGMaps + FIV2                     |           414 |           296 | 64.49% |      127 |                 171 |             60 s |
| PGMaps + FIV2 + FF3D              |           413 |           298 | 64.99% |      134 |                 200 |            160 s |
| PGMaps + all five checkpoints     |           423 |           295 | 63.65% |      136 |                 202 |            559 s |
| SCATR-ITS FIV2                    |           284 |           223 | 56.60% |      109 |                 167 |             60 s |
| ForestFormer3D                    |           271 |           206 | 53.16% |       89 |                  95 |            100 s |
| SCATR-ITS ALS-XL-20-pts           |           230 |           135 | 36.78% |       51 |                  50 |            113 s |
| TreeLearn including smaller trees |           196 |            47 | 13.43% |        8 |                   6 |            146 s |
| TreeLearn 10 m                    |            90 |            17 |  5.72% |        1 |                   0 |            140 s |

The two-model addition gives 11 more matches and 65 fewer unmatched candidates than the earlier ranker. Adding the other three checkpoints buys just two more clean pairs and two more trees at 90% overlap in this run. The additional model time is about 399 seconds. FIV2 alone as an input to the ranker offers most of the gain with the smallest time cost.

**A caution about the pooled score.** After excluding EN22063_10, the plot used while developing the earlier fine search, the original ranker matched 250 of 449 trees and the two-model addition matched 252. Unmatched candidates fell from 173 to 112. The main benefit on those plots was fewer extra IDs. Across four sites, the two-model addition improved F1 at three. At EN22065 it dropped from 58.4% to 49.8%. Count error and the number of missed trees still matter. There are too few sites to establish a general ranking.

Timings sum the per-plot elapsed seconds recorded during local CPU execution. They include loading prepared coordinates, alignment checks, network passes, postprocessing and point transfer. They exclude initial imports, model construction, raw LAZ preparation, baseline proposal generation, ranking, evaluation and file export. Combined times add component measurements. Transformer runs used up to three CPU math threads and TreeLearn used one plus two threads for verticality. The shared host also ran other tasks. This is a comparison of tested settings, without an end-to-end cost estimate or any paid GPU jobs.

## SegmentAnyTreeV2 added, January 2027

`run_satv2.py` runs [3DTrees' copy of SegmentAnyTreeV2](https://github.com/3dTrees-earth/SegmentAnyTreeV2/tree/48f417500948f51852500465d5ba405fad4635fe) with its released v3 weights. Two ranker variants use it: `VARIANT=plusSAT` (FIV2 and SegmentAnyTreeV2) and `VARIANT=satOnly` (SegmentAnyTreeV2 without FIV2).

### BC, all eight PGMaps candidates

Same 13 plots, same frozen FIV2 and FF3D masks and same saved candidates as the first table. Rerunning `plusFI` and `pair` in this setup reproduced every saved point label, so these rows compare directly with the 64.99% above.

| Proposal sources | Predicted IDs | Matched / 504 | F1 | IoU ≥90% | Clean pairs / 2,503 |
| --- | ---: | ---: | ---: | ---: | ---: |
| PGMaps + FIV2 + SegmentAnyTreeV2 (`plusSAT`) | 451 | 349 | 73.09% | 173 | 352 |
| PGMaps + FIV2 + FF3D + ForestMamba 300 + SegmentAnyTreeV2 | 436 | 338 | 71.91% | 161 | 279 |
| SegmentAnyTreeV2 alone | 441 | 337 | 71.32% | 162 | 311 |
| PGMaps + SegmentAnyTreeV2 (`satOnly`) | 452 | 340 | 71.13% | 155 | 257 |
| PGMaps + FIV2 + FF3D (`pair`) | 413 | 298 | 64.99% | 134 | 200 |
| PGMaps + FIV2 (`plusFI`) | 414 | 296 | 64.49% | 127 | 171 |

- `plusSAT` is 8.1 points above `pair` (95% range over plots 4.7 to 12.5). It gains 62 trees and loses 11, and it is higher at all four sites.
- It is 1.8 points above SegmentAnyTreeV2 alone (−0.9 to 4.2) and 2.0 above `satOnly` (−0.2 to 3.7). Neither lead is settled by 13 plots.
- The later lower-crown archive in the private crown benchmark scores 72.05% (330 of 412) under the same matching rules. `plusSAT` is 1.0 point above it (−2.6 to 3.6), which is a tie. They find different trees: `plusSAT` gains 42 and loses 23. The archive's masks were not available here, so mixing the two is untested.
- Adding FF3D and ForestMamba on top lowered the score by 1.2 points (−2.6 to 0.7).

### BC and the north, four of the eight candidates

No saved Whitebox, grid or SAM candidates exist for the northern plots, so this table uses only `v6Path`, `v10Path`, `s11n6` and `s14n6` in both regions. Compare its rows with each other, not with the tables above.

| Proposal sources | BC: predicted | BC: matched / 504 | BC: F1 | North: predicted | North: matched / 507 | North: F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| PGMaps + FIV2 | 412 | 285 | 62.23% | 479 | 354 | 71.81% |
| PGMaps + FIV2 + FF3D | 413 | 286 | 62.38% | 465 | 353 | 72.63% |
| PGMaps + FIV2 + SegmentAnyTreeV2 (`plusSAT`) | 434 | 338 | 72.07% | 475 | 386 | 78.62% |
| PGMaps + SegmentAnyTreeV2 (`satOnly`) | 453 | 338 | 70.64% | 479 | 388 | 78.70% |
| PGMaps + FIV2 + FF3D + SegmentAnyTreeV2 | 440 | 340 | 72.03% | 477 | 387 | 78.66% |
| SegmentAnyTreeV2 alone | 441 | 337 | 71.32% | 476 | 385 | 78.33% |
| FIV2 alone | 274 | 219 | 56.30% | 281 | 208 | 52.79% |
| FF3D alone | 277 | 206 | 52.75% | 266 | 208 | 53.82% |

- **BC** is the 13 plots above, with the ranker fitted on the other sites. **North** is 18 plots in Yukon, the Northwest Territories and Alaska (`borfit-north.csv`), with the ranker fitted on the BC plots only. One plot per site was drawn at random before any model ran, from sites with a listed tree height of at least 6 m. Two of the 20 drawn plots were left out: one has no ground returns and one has no tree that meets the scoring minimum.
- Against PGMaps + FIV2 + FF3D with the same four candidates, `plusSAT` gained 9.7 points in BC (95% range over plots 4.9 to 15.8) and 6.0 in the north (3.6 to 9.2).
- Most of the gain is SegmentAnyTreeV2 itself. With four candidates the ranker adds 0.8 points to it in BC and 0.3 in the north. Both are within plot-to-plot noise, and so is the difference between `plusSAT` and `satOnly`. FF3D adds nothing once SegmentAnyTreeV2 is in.
- SegmentAnyTreeV2 is MIT, so `satOnly` needs no non-commercial model code. FIV2 and FF3D do.
- BorFIT is not in the [paper's list of training sources](https://arxiv.org/html/2606.08206v1). That list includes six unpublished boreal scenes.
- Windows are 8 m apart. Upstream uses 3 m, which needs four times as many windows and was only tried on the smallest plot. The 13 BC plots took about an hour of CPU in total, run several at a time. The seed is fixed per plot and separate runs of one plot matched exactly. Running another plot first changed 5 of 9,757 points on EN22065_1. A different seed changed about 40% of the labels on the smallest plot, EN22071_1.
- The four-candidate table comes from the test scripts that preceded `run_satv2.py`, with the same weights and spacing but other seeds. `hybrid.py` itself, given those masks and empty inputs for the four missing candidates, scored 71.95% (`plusSAT`) and 70.80% (`satOnly`) in BC. The eight-candidate table comes from `hybrid.py` and `score.py` unchanged, except the row with all four models, which used a scratch copy with one extra variant.
- These are dense drone scans. They say nothing about regional airborne LiDAR.

## What the forester should check

Open BC-model-review.html and start with Original four. Select tree 46 and Point errors. The upper portion is distinct but lower returns shift across the boundary with tree 58. The fine search retained all 756 labelled points and added 406 from tree 58. FIV2 retained 428, assigned 303 to the candidate for 58 and left 25 unassigned. The two-model ranker assigned all 756 to the candidate for 58. The FIV2 and fine-search results each qualify as a match at 50% IoU. Neither completely isolates this tree.

The original five views are reused from the earlier study. Each Best tab shows a deliberately strong example for the named method. We maximized the lower IoU of two matched trees with at least 300 returns each and upper crown centres within 3 m. Display coordinates are rounded to centimetres. Counts and scores use the full plot. The panels use a common camera. Shared IDs take the colour of the best matching selected tree. The controls expose overhead, full-depth profile, isolated IDs, nearby returns, true aspect ratio and point disagreements.

## Repeatability

A second three-thread pass of FIV2 still matched 43 of the 55 eligible trees on EN22063_10, but lost tree 51. Two single-thread passes produced identical assignment arrays on that plot, each matching three of the four illustrated trees. The comparison is invariant to ID renumbering. FF3D also changed from two to one match on a separate rerun of the sparse EN22071_1 plot. Treat the first completed predictions as frozen evidence. Further CPU repeats, vendor GPU parity checks and independent plots are warranted before committing to a model.

Repeating FIV2 on all 13 plots with a single math thread took 95.4 s compared with 60.4 s for the main run. We refitted both rankers from scratch using the new masks, leaving ForestFormer3D unchanged. The small difference between the two rankers reversed direction.

| Inputs to PGMaps | Initial F1 | Repeat F1 | Initial / repeat IoU ≥90% | Initial / repeat clean pairs |
| ---------------- | ---------: | --------: | ------------------------: | ---------------------------: |
| FIV2             |     64.49% |    64.86% |                 127 / 128 |                    171 / 204 |
| FIV2 + FF3D      |     64.99% |    64.81% |                 134 / 124 |                    200 / 193 |

This sensitivity check supports trialling FIV2 first. The added benefit of FF3D was unstable. Compare the visual alternatives on contested trees before using an individual-tree count. The second run is a sensitivity check on the same sites and gives no new field evidence.

## Data and scoring

The 13 [BorFIT plots](https://doi.org/10.1594/PANGAEA.980505) come from Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They contain 5,112,446 original returns. We verified all 13 LAZ hashes and matched 2,674,942 elevated coordinates and reference IDs point by point to the earlier evidence. The reference ground class supports height normalization. No tree identities or species were supplied to the pretrained networks. Only the training sites supplied manual overlap targets for the rankers. Independent re-scoring with the original PGMaps scorer checked 169 plot-method records and 6,552 tree-method records.

- Include returns at least 2 m high. Both reference and predicted IDs require at least 30 such returns and a top at least 5 m high. Retain unmatched predictions in F1. No field location or plot border exemptions.
- One-to-one maximum-cardinality matching at 50% intersection over union (IoU) precedes overlap tie-breaking. IoU is the fraction of the union of manual and predicted returns that they share. F1 is twice the matches divided by predicted plus eligible reference trees. The 90% column counts strict matches.
- A clean pair requires crown centres within 5 m, distinct matches, and at least 90% purity and 90% completeness on both trees. These pairs share trees. A proposed split or merge requires at least 20% of each relevant reference tree in the overlapping candidates. These are flags for review.
- Rankers keep the existing three seeds and geometric and inter-method agreement features. Each fold excludes all plots at the target site from fitting. A score of 0.30 and at least 60% unclaimed returns are required to accept a proposal. The combination experiments were chosen using these data. An unseen BC area is needed to test the choice.
- Baselines come from the saved separation replay, including the older SegmentAnyTree and ForAINet CPU predictions. SelectAnyTree and SegmentAnyTree are different projects.

## Release and adapter details

| Project                                                                                                          | Tested path and limitations                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [SCATR-ITS](https://github.com/ruoppa/scatr_its/tree/b58cd5264453ead87ef0508c98097e9b82939660)                   | Both released stages for ALS-XL-20-pts and FOR-InstanceV2. Upstream superpoint merging, query decoder, mask filtering and instance fusion. One cylinder covers each plot. The four EN22071 ALS runs use chunked score normalization and early rejection below the final score threshold to fit memory. The original attempt ran out of memory. Mixed MIT and CC BY-NC 4.0. |
| [TreeLearn](https://github.com/ecker-lab/TreeLearn/tree/fd240ce7caa4c444fe3418aca454dc578bc557d4)                | Both [December 2024 checkpoints](https://doi.org/10.25625/VPMPID). Whole normalized plot, 10 cm centroid grid, verticality and original network and clustering functions. Single pass without overlapping tile ensembling or external context. If no valid cluster exists the plot gets no tree IDs. Repository code is MIT. Check data and weight terms separately.       |
| [ForestFormer3D](https://github.com/SmartForest-no/ForestFormer3D/tree/6a75c3735e4a4108d02ee944a8b93177f2360a4f) | [Epoch 3000](https://zenodo.org/records/16742708), one centred 16 m cylinder, 300-query configuration, original decoder and instance filtering, KD-tree transfer and score-based merge. No overlapping cylinder ensemble or second pass on residual points. CC BY-NC 4.0.                                                                                                  |
| [SelectAnyTree](https://github.com/thanhhff/SelectAnyTree/tree/e8a9fed0912c05425b75f8ae7cdea5f3be165e2c)         | The checked tree contained only a README. No public code, weights or demo were supplied for the [interactive method](https://arxiv.org/abs/2606.27491). No score assigned. Test separately with fixed positive and negative click budgets when released.                                                                                                                   |

The adapters use strict weight loading on CPU, FP32 and the upstream sparse backbones. The transformers use direct sparse coordinate collation with mean feature aggregation in place of MinkowskiEngine, skip unused attention weights and discard training-only intermediate masks. The results describe these adaptations. GPU equivalence and native reference pipelines remain unverified. The data lack an outside buffer. Regional forestry data can differ sharply in point density, terrain quality and stand structure.

See [reproduction instructions](REPLAY.md) for the environment, masks and checks. No change to the production inventory or to deployed snapshots was made.
