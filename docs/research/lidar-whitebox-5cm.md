# Whitebox at 5 cm and 25 cm

Follow-up to the [voxel comparison](lidar-voxel-inventory.md)

Use 25 cm as the starting resolution for Whitebox review. A 5 cm voxel is the input bin width in X, Y and height above ground. It does not imply a 5 cm stem measurement. The PGMaps filter keeps a Whitebox cluster if it contains at least one treetop accepted by three of four shifted canopy grids. All other clusters lose their tree IDs. The 47.6% F1 and 54.5% coverage in the original comparison belonged to the 25 cm run.

## Matched BC plots

We replayed the same 13 [BorFIT](https://doi.org/10.1594/PANGAEA.980505) drone plots at four BC sites. They contain 5,112,446 returns, 504 eligible manually labelled trees and 2,503 close pairs. Each positive tree ID needs at least 30 returns at or above 2 m and a top at least 5 m high. Match reference and predicted trees one-to-one at 50% point intersection over union (IoU). Pooled F1 is twice the matches divided by the sum of predicted and reference trees. A pair is resolved when both members match distinct IDs and their upper-crown centres are at most 5 m apart. Pairs share trees. Coverage counts all elevated returns with positive IDs, including small segments.

| Filtered input |     F1 | Matches | Extra IDs | Pairs | Coverage | CPU total |
| -------------- | -----: | ------: | --------: | ----: | -------: | --------: |
| 5 cm           | 45.77% |     203 |       180 |   349 |   53.95% |   11.18 s |
| 10 cm          | 46.05% |     204 |       178 |   328 |   53.97% |    9.22 s |
| 15 cm          | 46.01% |     202 |       172 |   319 |   54.22% |    6.33 s |
| 20 cm          | 46.52% |     204 |       169 |   332 |   53.58% |    5.18 s |
| 25 cm          | 47.61% |     209 |       165 |   332 |   54.51% |    4.40 s |

The 5 and 25 cm timings are medians of three paired passes in randomized order. All three runs produced identical per-point IDs at each size. Intermediate sizes ran once. Timing includes grid seeding, compression, temporary LAS exchange, Whitebox, label expansion, alignment checks and filtering. It excludes loading, normalization, scoring and final exports. The CPU host has four vCPUs. Whitebox Workflows 2.0.6 used four threads, fixed 1–4 m bandwidth, 0.5 m internal acceleration grid, ten iterations and 30 minimum cluster representatives. Empty space is omitted. Each occupied voxel contributes one centroid. This changes the effective density threshold. At 5 cm there were 2,400,161 occupied cells versus 449,272 at 25 cm.

Compared with 25 cm, 5 cm gained 13 matches and lost 19. It resolved 58 additional pairs but lost 41 others. It won three plots, tied three and lost seven. The pooled F1 difference was −1.84 percentage points. The 95% paired bootstrap range across 10,000 plot resamples was −6.47 to +1.99 points. The small sample does not establish a universal winner.

## Where the trees went

The unfiltered 5 cm pass matched 288 trees and generated 833 extra IDs. The PGMaps filter removed 653 extra IDs and 85 valid matches. It left 41 reference trees with zero assigned elevated returns and 187 with less than half assigned. Filling gaps from the PGMaps grid raised coverage to 99.45% and lowered F1 to 43.24%.

For an exploratory recovery pass, keep the 25 cm filtered output and restore a rejected 25 cm cluster only when a rejected 5 cm cluster agrees at 75% point IoU or more. The comparison operates on original returns. Human IDs are used only for scoring. The recovery pass retained 250 matches, 218 extra IDs and 502 resolved pairs, reaching 51.44% F1 and 65.05% coverage. It improved F1 on nine plots, tied two and lost two. This is a candidate layer. It still leaves about a third of elevated returns unassigned and requires both segmentations. Recovery using 10 cm and 25 cm reached 52.74% F1 in a subsequent BC-only sweep. That alternative has no external check here.

The example sections deliberately illustrate opposing outcomes. At EN22063_0, IDs 115 and 117 both matched at 5 cm. At EN22069_10, only 25 cm among the two filtered methods matched both 24 and 25. At EN22063_10, recovery restored both 51 and 58. Each section displays only the two reference trees. Matching uses the complete plot.

## Additional checks

- On 14 previously studied [FOR-instanceV2](https://huggingface.co/datasets/zhan994/FOR-instanceV2) plots with 554 eligible trees, 5 cm filtered scored 35.29%, 25 cm filtered 43.55% and combined recovery 46.61%. Recovery won seven plots and lost seven. Filling 25 cm gaps with the PGMaps grid scored 56.83% here and 43.85% in BC. Two memory-intensive 5 cm runs used separate native processes. Row indices and XYZ positions were verified. Their combined runtime fields are blank.
- On 12 buffered Gaffney hectares, the filtered methods both matched 2,684 of 2,724 published FAIB treetops within 2 m. At 5 cm there were 7,832 candidates in 21.91 s versus 7,726 in 19.81 s at 25 cm, one pass each. Treetop agreement differs from point ownership.
- Eight field plots with FAIB coverage contained 611 mapped stems. Under the earlier height and 2 m distance limits, 5 cm matched 208 and 25 cm matched 211. Rotating the tops gave means of 186.5 and 187.6 matches. The corresponding 12-plot totals were 349 and 353 of 1,120 stems. High coincidence limits interpretation.

The 25 cm control reproduced the earlier per-plot scores across BC, the external set and Gaffney. These experiments used CPU only. The viewer, production inventory, CI products and snapshots are unchanged.

Data include BorFIT, Kruse et al. (2026), and [FOR-instance](https://doi.org/10.5281/zenodo.8287792), Puliti et al., CC BY 4.0, FOR-instanceV2 by Xiang et al., and LiDARBC and FAIB data under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia.
