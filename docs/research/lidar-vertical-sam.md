# Tree separation with vertical SAM 2.1 masks

13 December 2026 • Experimental PGMaps plot study

Keep the three-of-four grid inventory as the default. For a disputed tree, show both vertical sections, the CPU assignment and a reversible SAM proposal. The vertical method often improved the outline of the shorter tree. Its case for replacing the grid across a whole area remains weak.

## How the test was separated

The first 26 labelled plots and eight BC field plots were already used for earlier methods. We fixed the vertical comparison before inference on another 14 point-labelled FOR-instanceV2 validation crops and four BC field plots. After inspecting those results we designed a height check and set aside a further 12 plots for that check. The three labelled groups must be read separately.

These are new plots for this comparison. There is no assurance they are absent from every model's pretraining or geographically independent of earlier plots. The last 12 come from the dataset's public training partition. No study model trained on them. All segmentation used local CPU inference, with no weight updates or paid GPU runs. No deployment, viewer setting or published inventory changed.

## Separating the same measured points

The [CPU and overhead method](lidar-selective-inventory.md) starts with peaks supported by at least three of four shifted 0.5 m grids. It flags competing proposals with overlapping IDs, a lower peak or a narrow column of returns. The vertical analysis uses exactly these candidates. No field coordinates or reference tree IDs guide the prompts. Where supplied, the ground class supports elevation normalization.

1. Find the line between the competing peak and the original peak. Render its vertical section and the perpendicular one through the competing peak. Each slice is 2.7–6.0 m deep, based on the proposal footprint, and includes neighbouring returns. Density at two smoothing scales and a depth-weighted channel form the image.
2. Place two 256 × 512 panels per candidate on a 1024 × 1024 sheet. Encode up to four candidates together with the unquantized SAM 2.1 Hiera Tiny ONNX encoder. Use projected 1st and 99th percentiles plus a four-pixel margin for the box. A second decoder pass adds a positive return and, when visible and sufficiently distant, a negative neighbour.
3. Project mask logits back onto the original returns. A two-view assignment requires positive logits in both views and visibility in both slices. A single-view assignment is restricted to the CPU footprint bounding box plus 0.5 m. These are different policies, so the difference does not isolate the effect of the second image alone.
4. Protect the original peaks and restrict candidate heights to 2 m through the proposed peak plus 0.5 m. Require 30 returns, a 5 m top and at least 0.50 point intersection over union (IoU) with the local CPU proposal. The accepting candidate with greatest proposal agreement wins contested points. This acceptance threshold differs from the evaluation against manual labels. The overhead implementation also requires the candidate peak to be inside its mask.
5. The vote takes any two of the two clicked side masks and the accepted overhead mask within the expanded footprint. The conservative version requires the two clicked views for column-supported proposals and otherwise the vote plus overhead support. All methods start from the same CPU IDs.

## 3D results

Each labelled plot uses a 30 m square. Score only points at least 2 m above ground. Both reference and predicted instances need at least 30 such points and a top of at least 5 m. The reference uses positive tree IDs. Match one-to-one at IoU ≥ 0.50, maximizing the number of matches, then total IoU. F1 = 2 × matches / (eligible reference + predicted IDs), pooled over plots. Unmatched IDs include fragments and poorly aligned crowns. A pair is resolved when both trees have separate matches and their upper-decile median centres lie within 5 m. Pairs share trees.

| Method                                   | Prior F1, 26 plots | New F1, 14 plots | Matched / 554 | Unmatched IDs | Resolved / 2,248 |
| ---------------------------------------- | -----------------: | ---------------: | ------------: | ------------: | ---------------: |
| CPU, three-of-four                       |             45.81% |           51.04% |           258 |           199 |              327 |
| CPU with extra peaks requiring columns   |             46.05% |           51.13% |           260 |           203 |              333 |
| CPU, accept all flags                    |             43.73% |           48.88% |           262 |           256 |              335 |
| Overhead SAM                             |             44.40% |           49.67% |           260 |           233 |              333 |
| One vertical box                         |             46.87% |           51.07% |           262 |           210 |              335 |
| Two vertical boxes                       |             47.14% |           51.07% |           262 |           210 |              335 |
| Two vertical boxes plus automatic clicks |             46.78% |           51.27% |           262 |           206 |              335 |
| Overhead and side vote                   |             46.00% |           50.73% |           262 |           217 |              335 |
| Conservative combination                 |             44.87% |           49.86% |           261 |           232 |              335 |

The two vertical boxes gained 21 matches and lost two on the earlier plots. On the new plots they gained four with no losses but added 11 unmatched IDs. F1 rose on four plots, tied on four and fell on six. The paired difference from CPU was +0.03 percentage points, with a 95% percentile range of −0.74 to +0.75 over 10,000 paired whole-plot resamples. Against overhead SAM it was +1.41 points (+0.83 to +2.27). Automatic clicks led the initial new comparison, +0.23 points versus CPU (−0.48 to +0.89). These are descriptive ranges from few plots with no adjustment for model selection.

A control used the two-view acceptance decisions but retained the corresponding CPU point boundaries. This also matched 262 trees at 50% overlap. At 75% overlap the grid matched 143 trees, overhead 139, the acceptance-only control 143 and two vertical boxes 145. The last two extra matches came with additional unmatched IDs. The F1 values at that threshold were 28.29% for the grid and 28.27% for two vertical boxes.

The 61 automatic proposals on the 14 new plots involved 50 original IDs. Of 172 predicted IDs that contained at least 20% of each of two or more reference trees, only 29 were flagged. Candidate generation is a larger obstacle than the choice of decoder prompt. Look for a second height layer below a dominant crown even when the canopy grid has no second peak. Test that change on untouched plots.

## What the cross-sections show

- Norwegian NIBIO2 plot 59 has trees 24 and 44 sharing CPU ID 20. The shorter tree's best overlap rises from 36.2% (no separate match) to 67.7% with overhead SAM and 94.7% with vertical boxes. All 3,138 returns assigned to vertical ID 65 belong to tree 44. The taller tree improves from 50.6% to 80.1%.
- NIBIO2 plot 54 shows the opposite risk. Of 4,584 returns in a new vertical ID, 4,545 belong to reference tree 3. Its original match falls from 87.5% to 69.0% overlap. These examples illustrate a success and a failure selected after scoring. The aggregate results include every eligible tree.

## Checking the height of a proposed split

The plot 54 failure inspired a diagnostic. After resolving point ownership, retain a new ID if it has the earlier column evidence or its 5th percentile height is at most half its 95th percentile height. Otherwise return each point to its own CPU ID. This measures vertical extent. A branch or understory could still pass and a real tree with sparse lower returns could fail.

On the 14 plots used to develop this rule it retained 262 matches while reducing unmatched IDs from 210 to 200, yielding 51.57% F1. Applying the same check directly to CPU proposals yielded 50.34%.

We held this rule fixed on 12 additional plots selected without reference to scores (Python seed 13122026). They comprised eight NIBIO2 plots (45, 22, 2, 25, 20, 42, 57 and 51), NIBIO plots 12 and 11, CULS plot 1 and SCION plot 87. They contain 590 eligible trees. We tested the screening rule on two box masks separately from the click variant.

| Method on 12 additional plots           |     F1 | Matched | Unmatched IDs | Matched at 75% | Pairs resolved / 2,412 |
| --------------------------------------- | -----: | ------: | ------------: | -------------: | ---------------------: |
| CPU, three-of-four                      | 43.92% |     224 |           206 |             96 |                    274 |
| CPU, height check on flagged splits     | 43.31% |     230 |           242 |             98 |                    296 |
| Overhead SAM                            | 43.42% |     231 |           243 |             96 |                    302 |
| One vertical box                        | 44.17% |     229 |           218 |             94 |                    295 |
| Two vertical boxes                      | 44.44% |     230 |           215 |             97 |                    298 |
| Two vertical boxes and height check     | 44.64% |     229 |           207 |             97 |                    295 |
| Two vertical boxes and automatic clicks | 44.81% |     231 |           210 |            100 |                    299 |

Compared with the unfiltered two-view boxes the height check removed eight unmatched IDs and lost one match. Automatic clicks gave the highest F1 in this group, gaining seven matches with four more unmatched IDs versus CPU. The paired F1 difference was +0.89 points (+0.18 to +1.79). Overhead SAM resolved three more pairs but left 33 more IDs unmatched than clicks. The paired ranges do not account for shared forest sites or multiple comparisons. Keep both views available for disputed trees and give priority to the clicked version for review.

On plot 20, overhead ID 54 included high branches of a neighbouring tree and reached 49.4% overlap with reference tree 60. Two unclicked boxes failed the proposal acceptance check. With automatically placed prompts the overlap reached 83.4%. In contrast, screening out an upper crown on plot 42 lost a valid tree. Treat the height check as a warning.

## British Columbia field plots

Four new circular plots fall on two additional LiDARBC tiles. Sites 4045275 and 4045276 use 093N039114 (ESSFmv, 2025). Sites 4051195 and 4051196 use 094J037344 (BWBSmk, 2024). LiDAR acquisition and surveys were in the same calendar year. Each input covers an 80 m square with a 21 m review radius. Only in-circle tops and eligible in-circle live stems at least 5 m high enter the field check. Of 279 eligible stems, 261 had field-measured heights. Others used the available height estimate.

| Horizontal distance | CPU | Overhead | One side | Two sides | Two sides with clicks |
| ------------------- | --: | -------: | -------: | --------: | --------------------: |
| 1 m                 |  48 |       48 |       48 |        48 |                    48 |
| 2 m                 | 107 |      107 |      108 |       107 |                   107 |
| 3 m                 | 154 |      154 |      155 |       154 |                   154 |

The assignment requires a height difference no greater than the larger of 3 m and 25% of stem height. At 2 m the one-view advantage depends on an edge case at plot 4051195. One top is 1.97 m from a 6.4 m stem. In two views the same proposed ID peaks 2.56 m away, just outside the plot. Across 55 rotations of predicted tops around each centre, the two-view average was 91.4 matches at 2 m versus 107 without rotation. This is a coincidence diagnostic. Stem proximity cannot validate 3D crown boundaries or establish FAIB compliance.

## Reproduction and cost

Run from the repository root with the Python dependencies of the [initial study](lidar-selective-inventory.md). Supply the unquantized [SAM 2.1 Hiera Tiny ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/tree/main/onnx) vision encoder and prompt encoder/mask decoder, including both companion data files. The input NPZ contains a finite N × 3 array named `xyz` in local metres with height above ground in column 3, and a scalar square side `L` in metres. Use the same input and point order in both passes. Choose fresh output names.

```sh
python scripts/lidar/selective_inventory.py plot.npz cpu.npz
python scripts/lidar/section_sam.py plot.npz cpu.npz vertical.npz --sam ./onnx-community --dual-only
python scripts/lidar/selective_inventory.py plot.npz plan.npz --sam ./onnx-community
python scripts/lidar/section_sam.py plot.npz plan.npz comparisons.npz --sam ./onnx-community
python -m unittest discover -s scripts/lidar -p 'test_section_sam.py'
```

The two-view command emits `dual` and `screened`. The full comparison adds `profile`, `clicks`, `fusion` and `checked`. Read `review` and `metrics` as JSON strings. Positive IDs are local to one plot. Keep the baseline for audit.

With one CPU worker, ONNX CPU execution and one inference thread, regenerating CPU proposals took 5.28 s on 19,954,795 points in 14 plots. The two-view stage added 113.19 s including projection and ID assignment. The faster command omitted the overhead pass, retained 20 vertical sheets, reduced the 244 vertical mask decoder calls to 122 and reproduced every two-view ID. These are single-run stage timings excluding model loading, input preparation and file I/O. Full-tile throughput and GPU speed were not measured.

## Sources

- [FOR-instance](https://doi.org/10.5281/zenodo.8287792), Puliti et al., CC BY 4.0. [FOR-instanceV2](https://huggingface.co/datasets/zhan994/FOR-instanceV2), Xiang et al., ForestFormer3D. Central crops, height normalization where needed and colours added for interpretation.
- [Permanent sample plots](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/psp/) and LiDARBC. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia.
