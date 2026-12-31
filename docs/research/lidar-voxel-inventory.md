# Voxel trees, the PGMaps grid and FAIB treetops

14 December 2026 • CPU research • [Voxel implementation](../../scripts/lidar/voxel_inventory.py)

Keep the 1 m FAIB-style raster workflow for a treetop layer aligned with provincial data. Keep three-of-four PGMaps grid IDs for routine 3D inventory. Test a **25 cm top-down voxel alternative with 1.5 m apex spacing** on disputed crowns. Preserve both ID assignments for review. The production defaults and published snapshots are unchanged.

## Tree separation

We evaluated the original returns with manual tree IDs in 13 northern BC drone plots at four sites from [BorFIT, Kruse et al. (2026)](https://doi.org/10.1594/PANGAEA.980505), CC BY 4.0. Only the ground flag was used in height normalization. The 5,112,446 returns included 2,674,942 at least 2 m high. Of these, 2,461,296 had manual tree IDs. These plots were used in earlier PGMaps experiments. The new variants are exploratory and selection is informed by these results.

| Method                                   | Matched / 504 | Extra IDs |     F1 | Pairs / 2,503 | Assigned | Other plots F1 |
| ---------------------------------------- | ------------: | --------: | -----: | ------------: | -------: | -------------: |
| PGMaps grid                              |           166 |       237 | 36.60% |           199 |    99.4% |         51.04% |
| CPU review                               |           187 |       256 | 39.49% |           253 |    99.4% |         51.73% |
| Selective two-view SAM 2.1               |           189 |       246 | 40.26% |           260 |    99.4% |         53.23% |
| 25 cm top-down                           |           213 |       242 | 44.42% |           316 |    98.5% |         52.17% |
| 50 cm top-down                           |           218 |       275 | 43.73% |           346 |    97.9% |         48.17% |
| 1 m top-down                             |           238 |       345 | 43.79% |           418 |    97.5% |         39.63% |
| 25 cm graph with grid peaks              |           172 |       234 | 37.80% |           237 |    96.5% |         40.55% |
| Whitebox 1–4 m                           |           297 |       764 | 37.96% |           896 |   100.0% |              — |
| Whitebox 1–4 m with grid filter          |           208 |       170 | 47.17% |           376 |    54.3% |              — |
| 25 cm Whitebox with grid filter          |           209 |       165 | 47.61% |           332 |    54.5% |         43.55% |
| Same with unassigned gaps filled by grid |           196 |       194 | 43.85% |           285 |    99.4% |              — |

The other 14 [FOR-instanceV2](https://huggingface.co/datasets/zhan994/FOR-instanceV2) validation crops contain 19,954,795 returns and 554 eligible trees. They were used in earlier studies. No evaluation IDs guided segmentation or prompts. The 25 cm method improved over the grid on 11 BC plots, tied one and lost one. On the other 14 it won six and lost eight. The pooled F1 gains were 7.82 and 1.13 percentage points. The respective 95% paired plot bootstrap ranges were +5.47 to +10.27 and −2.60 to +5.14 points, with 10,000 draws. These are descriptive ranges. Plots can share sites and the results are subject to model selection.

A tree must have 30 returns at least 2 m high and a top at least 5 m high. A match needs at least 50% intersection over union of the point sets and is one-to-one, maximizing match count first. F1 is twice the number matched divided by reference plus predicted trees, pooled by cohort. Extra IDs include fragments, unmatched nearby trees and crowns with poor overlap. A pair counts when both trees have different matches and their upper-decile median XY positions are within 5 m. Pairs share trees. Assigned is the share of elevated returns with a positive label, including small segments. F1 does not penalize every unassigned point individually.

- Compared with the grid, 25 cm top-down reduced split flags from 110 to 84 and merge flags from 154 to 142. A split flag requires two predicted IDs each containing at least 20% of one reference tree. A merge requires one ID to hold that share of at least two trees.
- Of 167 trees at least 3 m shorter than a neighbour within 3 m, the grid matched 17, SAM 35, 25 cm top-down 38, 1 m top-down 53 and unfiltered Whitebox 86. Height and proximity indicate possible suppression. They cannot prove occlusion.
- Tree-separation.png shows the same two sets of manual returns across columns. In EN22063_10, trees 43 and 48 are 1.77 m apart. The voxel method separated both. In EN22063_0, it merged 49 and 51, 1.95 m apart. These contrasting examples were selected after scoring. Matching includes points outside the displayed pair.
- The grid-filtered 25 cm Whitebox run left 44.0% of manually labelled elevated tree returns unassigned. It took 4.34 s vs 10.89 s for full Whitebox plus the same filter across BC, including LAS interchange and CPU seeds. The 0.44 point F1 gain had a paired range of −3.28 to +4.71 points. The unfiltered standard run found more trees and more fragments.

## What we tested

The [Finnish inventory study, section 3.4](https://www.mdpi.com/2220-9964/13/12/424) motivates high-to-low region growing. Our implementation is an independent variant. It compresses occupied cubic cells to centroids, preserving an index for every original return. A descending sweep links each layer to nearby assigned centroids up to 2 m above, weighting vertical differences by 0.35 and allowing 1.15 m in that distance. Unconnected centroids at least 5 m high can start a tree outside existing apex exclusion discs. Remaining free centroids can attach to an apex inside the spacing radius. Unassigned returns retain −1.

An alternative graph uses up to 12 nearby centroids and multi-source shortest paths with an upward penalty. We tested independent and PGMaps seed sets. A third family runs Whitebox Workflows 2.0.6 individual tree segmentation on full XYZ or voxel centroids. Fixed 1–4 m bandwidth, 0.5 m acceleration grid, ten iterations, four threads, 30 minimum cluster points. Compact uses 0.5–2 m and a 0.25 m grid. Compression changes the effective point threshold. The grid filter retains clusters containing a PGMaps seed. Filling remaps to the highest such seed and uses the grid elsewhere.

The BC summary has 35 configurations. SAM rows reuse previously generated masks after checking original point order through the primary ID array. CPU variants were recomputed. Full Whitebox exceeded available memory on large external crops even after an isolated retry. Partial full-resolution scores are excluded from the 14-plot comparison. All 13 BC plots completed. The fill experiment ran on BC only. No new GPU or paid runs were made. ForestSeg3D, SegmentAnyTree and ForAINet were outside this same-plot test. This work does not reproduce their neural networks.

## Published FAIB comparison

[FAIB's program](https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/forest-cover-inventories/light-detection-and-ranging) links [product specification v4.0, section 5.2](https://nrs.objectstore.gov.bc.ca/pfifor/Provincial_Lidar_Forest_Information_Product_Specifications.pdf?nochache=1), dated 14 August 2026. The individual tree database gives treetop locations, canopy height, ground elevation and surface elevation. It uses a 3 × 3 maximum on a smoothed 1 m canopy height model, unsmoothed heights of at least 4 m, and exclusions for steep ground above 70° with a 4 m buffer and mapped transmission lines within 20 m. Some available archives predate v4.0. Their exact production version is unconfirmed. No official point-level crown IDs are supplied.

Our local peak rule uses a 3 × 3 mean and a strict maximum with slope screening. Transmission lines were unavailable. On five complete official canopy and bare-earth rasters, 235,167 of 235,888 published peaks were in identical cells. The local rule produced 236,953 peaks, for 99.47% exact-cell F1. On the drone and field plots a local flat-ground approximation is used for peak screening. Watershed expansion is a PGMaps extension. Its crown score cannot be attributed to FAIB.

For [Gaffney 093N040223](https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/bc_093N040223_xli_bcalb_20250515_20250622_FAIB.zip), the [raw LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093n/2025/pointcloud/bc_093n040_2_2_3_xyes_8_utm10_20250515_20250622.laz) has 74,004,191 returns. Pick 12 of 173 valid interior hectare squares without replacement, seed 20261214. Remove noise and withheld returns, transform EPSG 3157 to 3153, normalize with local 0.5 m class-2 ground minima, nearest fill, Gaussian smoothing and bilinear sampling. There are 3,419,324 core returns and 6,828,629 including repeated 20 m margins. Score only core tops. Compare raster centres, native seed locations or highest assigned returns to published tops using one-to-one XY matching. The 5 m sensitivity check applies the same height filter on both sides.

| Method                       |  Tops | Matched at 2 m | Agreement F1 | 12 ha CPU | 1,000 ha estimate |
| ---------------------------- | ----: | -------------: | -----------: | --------: | ----------------: |
| Local FAIB-style + watershed | 2,735 |          2,701 |       98.96% |    0.29 s |           0.4 min |
| PGMaps grid                  | 8,450 |          2,695 |       48.24% |    1.54 s |           2.1 min |
| 25 cm top-down               | 8,326 |          2,693 |       48.74% |    8.70 s |          12.1 min |
| 50 cm top-down               | 8,787 |          2,693 |       46.79% |    3.78 s |           5.3 min |
| 1 m top-down                 | 9,675 |          2,694 |       43.46% |    1.48 s |           2.1 min |

Against 2,724 official tops, 25 cm top-down generated 5,633 extra candidates. Widening spacing from 1.5 to 3 m improved agreement to 71.72%, but reduced correctly resolved BC pairs from 316 to 65. Agreement and isolation answer different questions. The CPU times are medians of three randomized passes on an AMD EPYC 9V74 host with four vCPUs. The 1,000 ha estimate scales only the in-memory segmentation time. It excludes acquisition, normalization, writing, joining across boundaries, review and SAM. Running the grid everywhere plus revisiting 10% of equivalent windows at 25 cm would take about 3.35 minutes per 1,000 ha for these stages. The selection rate is illustrative and the combined method's accuracy is unknown.

## Independent stem check

We checked 12 existing [FAIB permanent sample plots](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/psp/) against corresponding airborne LiDAR. Eight had published treetops in the available index, covering 611 live standing stems. The remaining four add 509 stems. Use unshifted circular plots, heights of at least 5 m, one-to-one matching within 2 m and a height tolerance of 3 m or 25% of stem height, whichever is larger. Some heights are estimates. Terrain uses a ground-return TIN. The field SAM comparison uses the earlier two-view click cache. The control rotates tops from 45° through 315° in 5° steps.

| Eight paired plots  | Predicted | Matched | Mean after rotation | Stem F1 |
| ------------------- | --------: | ------: | ------------------: | ------: |
| Published FAIB ITD  |       132 |      60 |                57.7 |   16.2% |
| PGMaps grid         |       476 |     221 |               199.4 |   40.7% |
| 25 cm top-down      |       440 |     212 |               189.1 |   40.3% |
| 1 m top-down        |       539 |     249 |               229.7 |   43.3% |
| Whitebox unfiltered |       814 |     323 |               277.1 |   45.3% |

The field denominator includes understory stems even when the provincial canopy method cannot see them. Crown lean, plot registration, survey dates and stem density can affect matching. High rotation counts show how easily unrelated tops coincide. These are proximity diagnostics. They establish neither return ownership nor compliance. Next, review a geographically separate airborne BC sample with independently labelled crowns, test real adjacent tile seams and measure the effect of routing flagged windows to the 25 cm method.

## Run the experimental command

From PGMaps, install the existing scripts/lidar/requirements.txt dependencies. Supply a bounded local NPZ with an N × 3 array named xyz in metres, last column height above ground. The output path must be new.

```sh
python scripts/lidar/voxel_inventory.py plot.npz candidates.npz --size 0.25 --spacing 1.5
cd scripts/lidar
python -m unittest test_voxel_inventory test_selective_crown_review test_selective_inventory test_section_sam
```

The output contains labels in original order and metadata. IDs are plot-local. Trim buffered overlaps before any regional count. The research kit contains the analysis scripts and per-plot tables. It excludes raw clouds, per-return arrays and model weights.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia. Also uses [FOR-instance, Puliti et al.](https://doi.org/10.5281/zenodo.8287792), CC BY 4.0, and FOR-instanceV2, Xiang et al. Derived measurements and illustrative sections were generated by PGMaps.
