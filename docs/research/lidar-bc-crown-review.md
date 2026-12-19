# Finding hidden trees in British Columbia LiDAR

13 December 2026 • PGMaps plot-scale research

Keep the [three-of-four CPU grid](lidar-selective-inventory.md) as the primary inventory. Run a second CPU pass for likely hidden trees. On disputed crowns, compare these proposed splits with [two vertical SAM views](lidar-vertical-sam.md) and the original points before accepting a new ID. A narrow branch can still look like a separate tree. This command leaves the published inventory, UI defaults, CI products and snapshots untouched.

See the [operating area timing study](lidar-operating-area-timing.md) for a complete airborne LiDAR run at Wansa H and three additional Gaffney blocks.

## Independent BC point labels

We downloaded all 13 files listed in British Columbia in [BorFIT, Kruse et al. (2026)](https://doi.org/10.1594/PANGAEA.980505), CC BY 4.0. The four northern boreal sites contain 5,112,446 returns. Reviewers segmented individual trees in CloudCompare and checked them from several angles. The [product guide, page 4](https://download.pangaea.de/reference/133868/attachments/Product%20Guide.pdf) defines the full Tree field. ID 1 means unclassified, 2 means ground, and 3 and above are manual tree IDs. The predicted species and probabilities were ignored. The ordinary LAS Classification field truncates large IDs in these files. Codes 7 and 18 can represent real trees here.

The downloader checks SHA-256 digests in borfit.csv. We centred each cloud on a local metric grid, retained all returns and normalized elevations using the provided ground flag only. The terrain surface uses 0.5 m cell minima, nearest filling, Gaussian smoothing and bilinear sampling. The inference file contains XYZ and the grid side. A separate file contains the tree IDs for evaluation. These are dense drone surveys with external tree annotations. They do not establish species accuracy, FAIB compliance, or transfer to lower-density airborne acquisitions.

## Results on 504 eligible BC trees

| Method                            | Matched | Unmatched IDs |     F1 | Matched at 75% | Resolved pairs / 2,503 |
| --------------------------------- | ------: | ------------: | -----: | -------------: | ---------------------: |
| Primary CPU grid                  |     166 |           237 | 36.60% |             80 |                    199 |
| Previous overhead SAM             |     175 |           250 | 37.67% |             89 |                    227 |
| Previous two-view SAM with clicks |     174 |           245 | 37.70% |             89 |                    225 |
| CPU review of the new shortlist   |     187 |           256 | 39.49% |             95 |                    253 |
| New two-view SAM review           |     189 |           246 | 40.26% |            101 |                    260 |

The CPU shortlist accounts for most of the gain. SAM added two net matches and removed ten unmatched predictions relative to that shortlist. Compared with primary CPU, the complete review gained 24 matches and lost one, with nine more unmatched IDs. Eight plots improved in F1, three tied and two declined. The net difference was +3.65 percentage points. Paired whole-plot resampling (10,000 draws, seed 411) gave a descriptive 95% range of +1.24 to +6.19 points. Four sites and unequal numbers of plots limit inference. Plots from a site may be correlated.

| Site    | Plots | Eligible trees | CPU F1 | SAM review F1 |
| ------- | ----: | -------------: | -----: | ------------: |
| EN22063 |     4 |            222 | 42.22% |        46.24% |
| EN22065 |     4 |            150 | 28.02% |        31.97% |
| EN22069 |     1 |             60 | 44.23% |        42.99% |
| EN22071 |     4 |             72 | 33.33% |        38.74% |

Points below 2 m are excluded from scoring. An eligible instance needs at least 30 remaining returns and a peak at least 5 m high. Assignment maximizes one-to-one matches at point intersection over union (IoU) of at least 0.50, then total IoU. Unclassified and ineligible points still count against a predicted ID that claims them. F1 is twice the total matched count divided by the total eligible reference plus predicted count. A close pair has upper-decile median centres within 5 m. Both must match separate IDs. Pairs can share trees.

A reference merge is a predicted ID containing at least 20% of each of two or more reference trees. The inverse test counts split reference trees. The old detector flagged 25 of 154 merged CPU IDs. The new detector flagged 69 of 154 among 82 flagged IDs, raising coverage from 16.2% to 44.8%. At most four proposals per plot went to SAM. This narrowed 125 proposals to 40, involving 36 original IDs, of which 32 were reference merges. There were 32 accepted masks. Count those separately from corrections. The resulting inventory had 147 merge flags and 111 split flags, versus 154 and 110 originally.

On the 14 previously studied FOR-instanceV2 validation plots, merge detection rose from 29 to 99 of 172. F1 rose from 51.04% to 53.23%, with 280 of 554 matched instead of 258. The earlier clicked method scored 51.27%. These plots are a comparison with earlier work, separate from the BC evaluation.

## How the review works

1. Keep stable CPU IDs. Reuse the grid and spatial index for proposal selection and SAM. Retain all original competing peaks.
2. Search the lowest twelve one-metre layers on a 25 cm horizontal grid for narrow, vertically persistent concentrations of returns. Require low support. Look below a vertical gap, or for a top at least 1.5 m below the competing peak. Protect the original peaks and existing proposal regions.
3. Measure the longest run of occupied one-metre bands, occupancy, local density contrast, fitted horizontal lean per metre and residual spread. Four consecutive bands and low returns are necessary for a new lower-layer proposal. Estimate branch continuity from the fraction of half-metre steps occupied along a route to the rival peak in an upper band. This is a structural cue. Overlapping crowns can produce similar measurements. Vetoing every branch warning reduced the BC match count to 187, so the warning affects priority only.
4. Rank by stem support, prior column evidence, overlap, absence of a branch warning and relative height drop. The CPU review layer adopts the highest-ranked proposals. The SAM option uses the same proposals with automatically placed positive and, where visible, negative clicks in two perpendicular vertical sections. Each proposal requires exactly two decoder calls. Accept only returns supported in both views, protect original seeds and apply the 0.50 local proposal agreement test.
5. Preserve all variants separately. IDs are local to the plot. The review budget is a computational choice, not a calibrated biological threshold. This work does not solve cross-tile ownership or edge continuity.

EN22063 plot 05 shows the value of vertical evidence. Six consecutive bands exposed tree 14. Overlap rose from 57.1% on the CPU proposal to 97.4% after SAM. EN22065 plot 00 shows the risk. IDs 77 and 78 took 2,144 returns from tree 40. Its overlap fell from 54.9% to 44.0%, losing one match.

## Run locally

Use Python 3.12 with NumPy, SciPy, scikit-image, laspy with lazrs, and Pillow. ONNX Runtime is needed only for model inference. The measured CPU version was 1.32.0. Put the unquantized [SAM 2.1 Hiera Tiny ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/tree/main/onnx) vision encoder and prompt encoder/mask decoder, each with its .onnx_data file, under onnx-community. From scripts/lidar or the code archive root, choose fresh output names.

```sh
python borfit_reference.py bc
python selective_crown_review.py bc/EN22063_5.npz cpu.npz
python selective_crown_review.py bc/EN22063_5.npz review.npz --sam onnx-community --budget 4
python score_crown_review.py bc/EN22063_5.npz bc/EN22063_5-truth.npz review.npz
python benchmark_borfit.py bc scores.csv --sam onnx-community
python -m unittest test_selective_crown_review test_selective_inventory test_section_sam
```

The first command downloads the 13 public LAZ files. For another plot provide a finite N × 3 array named xyz with local X, Y and height above ground in metres, plus a scalar side L. X and Y must be within the half-open square from 0 to L. The maximum supported side is 256 m. The output NPZ stores primary, proposals, cpu_review and optional suggested arrays aligned to every input return. Its alerts, decisions and metrics keys contain JSON strings. Positive integers are local tree IDs. Negative values are unassigned. Omitting --sam from benchmark_borfit.py runs only the two CPU comparisons.

## Timing and GPU test

A CPU replay over 13 BC plots took 1.28 s for the grid and original proposals, 9.46 s for the additional search and 54.95 s for ten SAM sheets and 80 decoder calls. Times exclude loading, terrain normalization, scoring and file I/O. They are plot-stage observations on a shared host. No extrapolation to full tiles or BCTS operating areas is justified.

The sheet benchmark fixes four CPU proposals and eight prompts on [FOR-instanceV2](https://huggingface.co/datasets/zhan994/FOR-instanceV2) NIBIO2 validation plot 59 (312,595 points). One, two and four candidates per shared image averaged 19.83, 10.40 and 5.44 seconds respectively over two CPU runs after warm-up. The latter two changed 1,013 point IDs relative to one per image. Model context and placement matter. The BC comparison above used four candidates per image. In a separate single-run test, batching two independent images took 19.88 s versus 20.92 s with single images and reproduced all point IDs. These timings do not measure a GPU speedup.

The CUDA startup check failed on this host because CUDAExecutionProvider was unavailable. Use a CUDA-compatible ONNX Runtime GPU environment and a matching CUDA/cuDNN installation. The device option checks initialization and the benchmark verifies actual kernel execution on both graphs. Use the same file, weights and packing on both devices. Compare the output label hashes as well as timings. The following commands use a BC plot with at least four original proposals, so times will differ from plot 59.

```sh
python benchmark_crown_sheets.py bc/EN22065_10.npz --sam onnx-community --device cpu
python benchmark_crown_sheets.py bc/EN22065_10.npz --sam onnx-community --device cuda
python benchmark_crown_sheets.py bc/EN22065_10.npz --sam onnx-community --device cuda --tensor-batch 2
```

For a one-plot review with separate images, use --pack-size 1 --tensor-batch 2. This consumes more memory than the default shared image. GPU throughput and CPU/GPU point agreement remain unmeasured.

## Sources

- Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), [BorFIT](https://doi.org/10.1594/PANGAEA.980505), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Height-normalized, subset and recoloured for this comparison.
- Puliti et al., [FOR-instance](https://doi.org/10.5281/zenodo.8287792), CC BY 4.0, and Xiang et al., ForestFormer3D, [FOR-instanceV2](https://huggingface.co/datasets/zhan994/FOR-instanceV2).
