# Separating overlapping crowns in BorFIT

Use the 3D view to inspect proposed splits, and the three-seed ranker as the main automatic experimental comparison. A visually plausible separation can still misplace hundreds of points. These runs are separate from the production inventory and from the field-volume estimates.

## Reading the examples

In Tree-separation.html, pick Original four, Strong four, Close pair, Failure case or Another plot. Change either method, drag to rotate, switch to the overhead view and select a tree number to isolate its best candidate. Use Point errors to highlight missing or foreign returns and Every fragment to colour the different candidate IDs in the selected reference group. With one tree selected the isolation control takes priority. Neighbours adds background. Profile width is enlarged 2.1× for inspection. Select True aspect ratio for equal scales.

All selected manual returns are present. The viewer uses coordinates rounded to centimetres and a crop with 55 cm surrounding context and up to 65 cm above the highest selected return. The table includes returns in a matched group outside the crop. Fitting and scoring use unrounded full-plot coordinates. Scores never change when rotating. Numeric IDs are local to the method and plot. For two manual trees sharing a candidate, the display assigns the colour of the highest IoU among the active trees. Each point has one model label or no ID. Overlap in a projection alone does not establish an error.

- **EN22063_10.** The old column rule matched 51 and 58. The new 14 cm search matched 51, 52, 58 and 46 at 99.7%, 68.6%, 83.9% and 65.1% intersection over union (IoU). Tree 46 kept all 756 of its own points and drew in 406 from tree 58. Tree 52 retained 384 of 393 and included 166 points from tree 58 and one from tree 51. These are actual boundary errors.
- **EN22063_0.** Out of groups with at least 300 returns per tree and all four upper crown centres within 4 m of one another, IDs 41, 44, 89 and 90 maximize the lowest IoU for the 14 cm search. The minimum is 92.8%. The old column method merged 89 and 90. This is a deliberately selected success.
- **EN22071_5.** For pairs with at least 300 returns per tree, centre spacing up to 2.5 m and height difference ≥2 m, the strongest minimum IoU for the 14 cm search occurs at 27 and 28. A single return from 28 went to 27. Scores were 99.93% and 99.83%.
- **EN22071_10.** Trees 9 and 22 demonstrate a failure, falling from 87.6% and 81.0% to 39.7% and 9.9%. This is a high-loss example. The last scene shows an existing four-tree success on EN22063_5.

## Results

There are 13 normalized BC drone plots at four sites with 2,674,942 elevated returns and 504 eligible reference IDs. The example EN22063_10 informed exploration of the 11 and 14 cm smoothing settings. The primary table excludes that entire plot. The other 12 plots are a sensitivity check on the same pilot. Models are not independently validated on operational airborne data. An eligible ID has at least 30 returns at ≥2 m height and a top ≥5 m. Matching maximizes the number of one-to-one assignments at IoU ≥0.50, then their summed IoU. F1 is twice that count divided by the total reference and candidate counts. Precision of a point set is the share from its manual target. Completeness is the fraction of the manual tree retained. For a clean pair, both must be at least 90% for each of two trees with upper centres within 5 m. These 2,270 pairs share trees. They are not independent observations.

| 12 plots · 449 reference trees | Matched | Extra | ≥90% IoU | Clean pairs |     F1 |
| ------------------------------ | ------: | ----: | -------: | ----------: | -----: |
| Previous column                |     238 |   189 |       68 |          72 | 54.34% |
| Ranked candidates              |     250 |   173 |       83 |          97 | 57.34% |
| Fine 3D search                 |     246 |   535 |       71 |         111 | 40.00% |
| Ranked + split                 |     254 |   247 |       86 |         103 | 53.47% |
| Raw Whitebox 5 cm              |     250 |   788 |       73 |          75 | 33.62% |
| Two-view SAM                   |     164 |   228 |       40 |          32 | 39.00% |

The ranker gave 59.11% F1 on all 13 plots, compared with 55.97% for the old column rule. The separate seed fits achieved 55.90–57.50% on the 12 plots. The extra complexity of the ensemble is a robustness choice. A single seed narrowly won on this dataset. The fine search achieved just 9.6% F1 at site EN22069. Keep it as a suggested split. An unmatched candidate can indicate fragmentation, an unlabelled tree or a spurious object. No gain in volume accuracy has been demonstrated.

## Methods

1. Collapse occupied 10 cm horizontal cells within each 50 cm vertical band. Smooth the summed occupancy with a horizontal Gaussian and find local peaks. For the fine search, sigma is 14 cm, with 11 cm and 17 cm alternatives. These are smoothing distances. They do not specify instrument accuracy. Keep peaks with 12 points within 27 cm and six occupied bands. Follow the local centre downward in 1 m layers, with at most 16 cm lateral drift per axis per step.
2. Make a graph of occupied 13 cm voxels and their 12 nearest neighbours, scaling vertical separation by 0.85. Use edge costs proportional to distance raised to 2.6. Multi-source Dijkstra grows one label per axis from points near that axis. The initial graph alternatives use other parameter sets in bench.py. Reference tips are a separate assisted control with the exact number of trees and their highest points supplied. It is ineligible for automatic ranking.
3. Rank the raw 5 and 25 cm Whitebox groups, PGMaps grid and SAM candidates alongside deterministic 11, 14 and 17 cm graph variants. Fit ExtraTrees on geometric structure, local surroundings and agreement between proposals, with maximum manual IoU as the response. Each of four training folds excludes the entire test site. The mean of seeds 17, 23 and 42 orders proposals, stopping below 0.30 and retaining candidates that have at least 60% of their returns available. This reuse of the manual data as training targets limits generalization. Only held-out predictions are scored.
4. For the optional split, require two or more candidate groups that agree between scales, together cover at least 80% of the parent, and meet minimum point, height and column tests. The original group can be recovered this way while causing extra splits elsewhere. Split and merge flags use a 20% reference-share threshold. All counts and diagnostics are in comparison.csv, including individual sites, 48 settings and controls.
5. verify.py compares the 12 displayed methods against the original PGMaps scorer on every plot and checks the displayed candidate points against the entire plot. It also permutes the reference labels for the original crop to confirm that the response changes and candidate predictors stay the same. Reports include saved CPU-adapter outputs from SegmentAnyTree and ForAINet. Those scores are specific to this adapter. No new CUDA inference was run.

## External model follow-up

- [SCATR-ITS](https://github.com/ruoppa/scatr_its/tree/b58cd5264453ead87ef0508c98097e9b82939660) provides pretrained point grouping and segmentation weights for both FOR-InstanceV2 and ALS-XL-20-pts. Prioritize FOR-InstanceV2 for the drone comparison and ALS-XL-20-pts on regional airborne acquisitions of comparable density. Its [paper](https://arxiv.org/abs/2611.26715) covers large-area inference. The repository includes CC BY-NC 4.0 components, which require a licensing review before commercial use.
- [TreeLearn](https://github.com/ecker-lab/TreeLearn/blob/main/docs/segmentation_pipeline.md) provides weights covering smaller trees. Run on dense raw clouds with terrain and low vegetation retained plus a buffer. These cropped returns omit that context.
- [SelectAnyTree](https://github.com/thanhhff/SelectAnyTree) targets interactive 3D corrections. Its public repository listed the weights and code as forthcoming when checked. Its [paper](https://arxiv.org/abs/2606.27491) describes a prompted task. Measure clicks, correction time and point overlap separately from automatic detection.

The [external comparison](../external/README.md) subsequently tested both SCATR-ITS and TreeLearn variants, ForestFormer3D and three combinations with the PGMaps ranker. SelectAnyTree still lacked public inference files at the pinned revision. See the follow-up for the site-level results, speed and repeatability limits.

## Replay

Use Python 3.12 with the scientific packages in the earlier Gaffney inventory trials requirements.txt. Extract Gaffney-trials-evidence.zip. Copy this directory to a clean working location. It writes local predictions and CSVs. Point the paths below to the evidence and result subdirectories of the extracted package. Set REPORT to a separate folder for the HTML if desired.

```sh
export EVIDENCE=/absolute/path/to/extracted/evidence
export PREVIOUS=/absolute/path/to/extracted/result
bash compare.sh
```

The ZIP of separation results contains generated mask arrays, plot and tree tables, scripts and the offline gallery. The underlying BorFIT inputs remain in the earlier study. To replay from saved masks, work in the results folder with the two variables set and add the extracted evidence directory to PYTHONPATH. Run python audit.py, python verify.py and python render.py. Optional browser.py tests the interactions with headless Chromium and Playwright. sheet.py uses Pillow, ReportLab and Liberation fonts to create the PDF.

Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), [BorFIT](https://doi.org/10.1594/PANGAEA.980505), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The plots were filtered, normalized, converted to voxels, evaluated and recoloured. See the earlier [inventory trials](../../forest-inventory-rs/TRIALS.md) for original model provenance and BC context.
