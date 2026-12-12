# Choosing a tree inventory method in PGMaps

11 December 2026 · [Block scores](lidar-tree-results.json) · [CPU timings](lidar-crown-speed.json) · [Five sheets](lidar-crown-grids.json) · [Ground checks](lidar-flightline-results.json)

**Use FAIB-style peaks with the PGMaps watershed for regional inventories.** This is the default in `npm run lidar:regional`. FAIB specifies treetop locations. PGMaps adds experimental 2D crown regions around those locations. This combination scored within 0.002 of the best marked-interior score, kept 14 of 15 interiors separate, and avoided splitting any marked interior at the 20% threshold. It merged two neighbouring interiors. The case for it rests on the isolation test, the small runtime cost and the lower risk of counting parts of the same crown repeatedly.

**Use raw PGMaps peaks for a second look at close neighbours.** This variant had the highest interior overlap and the lowest median CPU time for whole-sheet segmentation. It also found 90 candidates where the regional method retained 37 on the test block. Inspect the extra detections before treating them as stems. Smoothed PGMaps peaks are the fast alternative closest to provincial positions without reusing the provincial-style seed list. ForestTools reference windows remain the viewer's initial method and the best of the original seven for this block's interior test. Use SegmentAnyTree when distinct 3D labels are needed.

A [follow-up comparison on eight held-out blocks](lidar-crown-refinement.md) tests two ways of splitting large footprints and measures changes in point assignment time.

## Speed and provincial agreement

| Method | 82 × 82 m CPU | Whole sheet CPU | Official matches within 2 m | Candidates ≥5 m | Position F1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| FAIB-style peak detection only | 0.38 ms | 201 ms | 140,866 | 141,126 | 99.84% |
| FAIB-style peaks + PGMaps watershed | 1.29 ms | 745 ms | 140,866 | 141,126 | 99.84% |
| PGMaps raw peaks + watershed | 1.18 ms | 707 ms | 139,362 | 292,713 | 64.25% |
| PGMaps smoothed peaks + watershed | 1.16 ms | 718 ms | 140,997 | 141,463 | 99.81% |
| PGMaps wide peaks + watershed | 1.15 ms | 758 ms | 103,131 | 103,364 | 84.38% |

Timings and position checks cover different inputs. [CPU trials](../../scripts/lidar/benchmark_crowns.py) used the same preloaded, clipped 1 m BC Albers terrain and canopy grids for 093G086444. The 82 m window is centred over core 7-25. One warmup and 101 window or seven sheet repetitions ran in shuffled order. The sheet is 1,701 × 1,468 cells. The time covers markers and, where specified, watershed. Excluded steps include LAZ processing, neighbouring sheet context, transmission-line removal, polygon conversion, point assignment and output. The timing ranges overlap substantially. A small speed lead may reverse on another machine. The clipped inputs have more edge peaks than the buffered products.

The [direct comparison](../../scripts/lidar/check_crown_grids.py) used buffered products and 141,070 official treetops at least 5 m tall on 093B096442, 093B096443 and 093B096444. We maximized the number of one-to-one matches within 2 m per sheet. Position F1 equals twice the match count divided by the two counts combined. The smoothed variant matched more reference peaks and produced more unmatched candidates. FAIB-style peaks achieved the highest F1. Agreement measures reproducibility of the [provincial specification](https://nrs.objectstore.gov.bc.ca/pfifor/Provincial_Lidar_Forest_Information_Product_Specifications.pdf?nochache=1). The provincial products share acquisition data and helped establish processing conventions. They cannot establish true stem counts.

## What separated adjacent trees on a real block

The [review](../../scripts/lidar/review_isolation.py) used a reproducible pseudo-random draw. Six of seven saved cores had at least 95% valid height cells and at least 30% of their area at 5 m or higher. Core 0-28 lacked coverage. Sort eligible IDs lexically, take the first 16 hexadecimal digits of the pinned LAZ SHA-256 as an integer and reduce modulo six. The result was **7-25**, a 50 × 50 m core at easting 511800, northing 5972250 in EPSG 3157. It has 113,727 returns, with 94.36% of grid cells reaching 5 m. The sampling frame was the existing benchmark cores, so this is a forest example within one acquisition.

Before inspecting model labels I marked 15 likely upper-crown interiors on the unlabeled points and a shaded upper envelope. These include close neighbours in the west. The fixed circles and minimum heights are in `INTERIORS`. Each method was scored on the same 5,722 marked returns. Each marked group can match only one predicted ID and vice versa. We maximize total intersection over union (IoU) on marked returns. Missing assignments lose credit. IoU ≥0.50 counts as isolated. A split requires at least two IDs each covering ≥20% of a group. A merge is an ID covering ≥20% of each of several groups. A miss means no ID reached 20%. These flags can overlap.

| Method | Candidates | Isolated / 15 | Mean IoU | Splits | Merges | Misses | Local F1 at 2 m | Six-core IoU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| PGMaps raw | 90 | 14 | .9060 | 2 | 0 | 0 | .551 | .968 |
| FAIB-style peaks + PGMaps | 37 | 14 | .9043 | 0 | 1 | 0 | Same seeds | .905 |
| ForestTools reference | 71 | 14 | .8995 | 3 | 1 | 0 | .648 | .966 |
| ForestTools fine | 87 | 14 | .8897 | 3 | 1 | 0 | .565 | .966 |
| PGMaps smoothed | 37 | 14 | .8530 | 2 | 2 | 0 | .865 | .849 |
| ForestTools coarse | 31 | 13 | .7872 | 2 | 3 | 0 | .765 | .836 |
| SegmentAnyTree | 128 | 12 | .7669 | 2 | 0 | 1 | .412 | .913 |
| PGMaps wide | 28 | 11 | .7237 | 1 | 2 | 0 | .831 | .779 |
| FORA fixed | 31 | 12 | .6966 | 1 | 3 | 0 | .706 | .746 |
| ForAINet | 75 | 8 | .4391 | 2 | 1 | 6 | .429 | .685 |
| FORA variable | 20 | 6 | .4373 | 0 | 2 | 0 | .456 | .624 |

**The top two are effectively tied.** Repeating the assignment with one interior omitted reversed their order in three of 15 runs. The score covers only marked points. It does not penalize extra predictions outside the circles or test whole crowns, understory, species or DBH. Raster crowns receive canopy columns at least 2 m high. FORA and the neural models receive their saved per-return labels. The evidence favours methods that capture the visible upper canopy. A 2D polygon cannot resolve overlapping crowns at different elevations.

The six-core check used a separate proxy on 606,829 returns. We located summits on a smoothed 25 cm upper envelope, with 1.5 m prominence, minimum 3 m spacing, 2 m edge clearance and height above 8 m. We checked 75 groups comprising 10,801 returns within 1.5 m of these centres and at most 4 m below the smoothed summit. Tests at 1, 2 and 3 m prominence are in the JSON. Rankings vary with prominence. This proxy is sensitive to canopy geometry and can favour methods based on local maxima.

There was no official product for 093G086444 in the pinned index. The local F1 column compares with the regional reproduction restricted to ≥5 m. The PGMaps variants here use the viewer's native EPSG 3157 height grid with 16 m context. The regional benchmark uses EPSG 3153 point-normalized heights. For 7-25 the native smoothed variant matched 32 of 37 reproduced positions, with 0.24 m mean absolute height difference. Across six cores it matched 169 of 185 with 199 candidates. These are distinct experiments. The interactive inventory's Methods table keeps the existing 5 m greedy matcher and its own review filters.

## Processing decisions

- The native CPU build already runs through `npm run lidar:process`. The [paired build](lidar-faib-regional.md) improved from 54.63 to 31.75 seconds for 84,608,005 returns. Selective full-inference shard preparation went from 17.22 to 12.40 seconds in a separate trial, with all 969 binary files unchanged.
- On 7-25, three original Rasterio point-sampling passes took 7.01, 6.91 and 5.90 seconds. The median of 31 vectorized lookups on an in-memory DEM was 5.16 ms, producing identical elevations. This excludes the initial grid read. Stable grouped indices cut the SegmentAnyTree grouping pass from 3.59 to 1.63 ms and ForAINet from 3.72 to 1.19 ms. FORA grouping changed by under 0.1 ms. The viewer caches point lists by model and uses latitude bands to prune distant pairs while preserving greedy tie order.
- Eleven timed FORA reruns after two warmups reproduced every saved point label. On 7-25 the fixed and variable methods took 117.6 and 113.7 ms respectively. The original saved ForestTools runs took 431–472 ms including other tasks. The [paired T4 test](lidar-faib-regional.md) on a different core took 111.81 seconds for SegmentAnyTree and 137.98 for ForAINet. These workloads include different work. Seven-method accuracy comparisons used saved labels and polygons. Only the raster variants have a common whole-sheet timing here.
- Use the buffered regional command for 1 km work units, 20 m context, 1 m products and 60 forestry bands at 20 m. CPU is the tested end-to-end backend. Automatic cover processing uses CUDA with CUDA-enabled Torch when available. The prior T4 trial timed one >2 m canopy pass including transfers at 15.27 ms versus 254.07 ms on CPU for two sheets. The new combined >2 m and >5 m path has no end-to-end T4 timing. Retain CPU species training. Browser WebGPU remains hardware-unverified.
- A [source-ID screen](../../scripts/lidar/flightline_review.py) compared class 2 heights corrected to 1 m cell centres on slopes ≤5°, requiring at least two observations per source and cell. Eleven source pairs shared 292,361 pair-cell observations. RMSE ranged from 1.01 to 3.04 cm, with maximum pairwise 95th percentile absolute difference of 6.71 cm. Some cells contribute to multiple pairs. Source IDs may be channels on the same flight. This cannot verify sidelap or absolute accuracy. The [density screen](lidar-faib-regional.md) found 7.565% below eight last returns/m² against a 5% criterion. Swath geometry, independent checkpoints, field plots, void review and provincial acceptance remain outstanding.

## Reproduce

Use the [regional environment and pinned inputs](lidar-faib-regional.md#reproduction). The CLI expects new output directories and local copies of the inputs. Set `native` to the existing native products directory. The regional command stages LAZ, builds the terrain and metrics, assembles outputs and validates the available provincial references.

```bash
python scripts/lidar/fetch_faib_sources.py --folder "$inputs"
npm run lidar:regional -- --source "$inputs" --output "$work/main" --inventory all
npm run lidar:regional -- --source "$inputs" --output "$work/south" --region south --inventory all
sheet="$work/main/archive/093G086444"
python scripts/lidar/check_crown_grids.py --archive "$work/main/archive" "$work/south/archive" --references "$inputs" --output "$work/checks.json"
python scripts/lidar/benchmark_crowns.py --sheet "$sheet" --output "$work/speed.json"
python scripts/lidar/review_isolation.py --native "$native" --sheet "$sheet" --output "$work/scores.json" --plot "$work/review.png" --html "$work/review.html"
python scripts/lidar/flightline_review.py --source "$LAZ" --dtm "$native/dtm-1m.tif" --output "$work/flightline.json"
```

For independent position and height validation, add `--field measurements.csv` to the review. Use one row per surveyed tree ≥5 m in fully surveyed eligible cores. The header is `tree_id,chunk,easting,northing,height_m`. Use EPSG 3157 metres. An incomplete survey would make false-positive estimates misleading. Paired canopy labels would be needed to evaluate crown segmentation against field truth.

The application-owned regional assets live in `src/pages/dev-lidar/regional/data`. Rebuild them with `python scripts/lidar/export_regional.py --sheet "$sheet"` and add `--export src/pages/dev-lidar/regional/data/crowns.grid` to the review command for experimental inventory polygons. Keep the original CI-generated snapshots unchanged. The extension records its own input hashes and versioned IDs. The seven saved methods and the new variants share the pinned LAZ, though the local native raster bytes differ from those recorded for the original inventory.

The raster output stores local integer labels. Zero is unassigned and −1 is missing. Join each GeoTIFF to its same-name CSV via `local_id` within one method and sheet. For totals use only rows with `apex_in_sheet=1`. Neighbour-owned crown fragments are included for display. Area is limited to the portion on that sheet. The regional FAIB-style layer starts at 4 m. Use 5 m for comparisons with the other detectors.
