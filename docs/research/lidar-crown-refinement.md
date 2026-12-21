# Testing additional peaks inside existing crowns

[Results by block and sheet](lidar-refinement-results.json) · [CPU trials](lidar-refinement-speed.json) · [Original comparison](lidar-tree-decision.md) · [Individual crown measurements](lidar-tree-assessments.md)

**Keep FAIB-style peaks with the PGMaps watershed as the regional baseline.** Use conservative splits to inspect likely merged neighbours. Use raw peaks for a broader search where omissions matter. The balanced option offers another view when inspecting a particular crown. Its promising development result did not carry over to the eight new blocks. None of these methods has established stem accuracy. Provincial agreement is a separate measure.

## Eight held-out forest blocks

I chose both split rules before inspecting predictions on these blocks. I drew two 50 × 50 m windows on each of four sheets outside the development sheet. A fixed grid starts 25 m inside the northwest corner, keeping at least 25 m from each edge. A window needs 95% valid 1 m cells and 55% at least 5 m high. Each draw used the first 16 hexadecimal digits of the sheet's source SHA-256 as a seed. This limits the results to the forest conditions sampled.

I marked [130 likely canopy interiors](lidar-holdout-interiors.json) from unlabeled point plots. Each entry gives east and north offsets from the southwest corner, radius and minimum height in metres. Of these, 129 had at least ten returns. The same 62,054 marked returns entered each test. I used the [original matching procedure](../../scripts/lidar/review_isolation.py) on labels from the regional BC Albers grids. Each prediction must have an apex in the core at least 5 m high. A one-to-one assignment maximizes intersection over union (IoU) within the marked returns. An interior is resolved at IoU ≥0.50. A split requires two labels each covering ≥20% of a marked interior. A merge is one label covering ≥20% of multiple interiors. The flags can overlap.

| Regional method                     | Candidates | Resolved of 129 | Splits | Merges | Mean IoU | Provincial position F1 |
| ----------------------------------- | ---------: | --------------: | -----: | -----: | -------: | ---------------------: |
| FAIB-style peaks + PGMaps watershed |        422 |             105 |      7 |     18 |   0.7764 |                 99.84% |
| Conservative splits                 |        466 |             106 |      7 |     16 |   0.7882 |                 95.30% |
| Balanced splits                     |        545 |             106 |     13 |     13 |   0.7963 |                 87.60% |
| PGMaps raw                          |        938 |             119 |     18 |      4 |   0.8738 |                 64.25% |
| PGMaps smoothed                     |        423 |             105 |      7 |     18 |   0.7763 |                 99.81% |
| PGMaps wide                         |        286 |              98 |      3 |     24 |   0.7130 |                 84.38% |

Raw peaks did best on the marked interiors. They also produced 516 additional candidates and 11 additional splits compared with the baseline. An extra detection outside all marked interiors incurs no penalty. Two blocks, 093B096442-0 and 093B096443-1, accounted for 12 of the 14 net additional resolved interiors. Conservative gained one resolved interior on one block. There is too little evidence here to automate a change to tree counts.

The last column uses a different test. It compares positions with 141,070 official treetops ≥5 m across 093B096442, 093B096443 and 093B096444. Matches are one-to-one within 2 m. F1 is twice the match count divided by the combined prediction and reference counts. FAIB-style refers to the peak procedure. PGMaps supplies the 2D boundaries. The comparison cannot establish FAIB compliance or identify the true number of trees. Complete independent crown labels, plot stems and flightline checks are still needed.

## Individual crown checks

The [cross-section guide](lidar-crown-sections.md) shows the actual cuts through the original, conservative and balanced groups and the corresponding neural labels. It includes the viewer controls and export conventions.

Open Tree inventory at `/dev/lidar/inventory/`, choose block **7-25** and **FAIB-style peaks + PGMaps watershed**, then use Browse to search for `#52`. In the Tree panel, **Compare crown splits** links to the parts and back to the original. Each method keeps its own review IDs. Use the full sheet when the viewer reports missing returns. Only groups with tops inside the selection are visible.

- **52** has 3,930 assigned returns. Conservative assigns 3,370 to the retained top and 560 to #36165. Of the returns inside the original footprint, all 188 from marked interior 5 go to #36165 and all 430 from interior 6 stay with #52. The main group's upper span remains 14.08 m. Balanced proposes four groups. Inspect the two-group version first.
- **39** has 7,780 assigned returns. Conservative keeps all 536 marked returns from interior 13 together. Balanced assigns 227 to one group and 309 to another. Its four candidate groups could inflate the tree count.
- **23** has 6,024 returns at the north edge. Conservative divides them into 2,675 and 3,349. Balanced has two visible groups and 893 returns assigned to two tops outside the core (472 and 421). This is an example of clipping.

Across 185 original candidates in six cores and two proposals, 12 comparisons had fewer visible returns. Six lost visible members to tops outside the core. In the other six, both proposals used the regional grid while the original viewer ran its watershed in a local 101 × 101 m window. In 1-19 the local footprints of #41, #69 and #82 include 144, 36 and 10 additional returns respectively. Neither proposal split these three crowns. The regional grid provided the baseline throughout the held-out comparison.

The 15 interiors in 7-25 and [66 more across five nearby blocks](lidar-crown-interiors.json) were used during development. On 7-25 conservative resolved 15 instead of 14, with no marked splits. On the five other development blocks the original, conservative and balanced methods resolved 55, 56 and 61 respectively. The seven saved methods, including the neural models, have labels only on the original cores in this comparison. Raw, smoothed and wide layers in the saved core viewer use native grids. Their counts can differ from the regional grids used here. For example raw has 90 candidates in the native viewer and 100 regionally on 7-25.

## Processing and speed

[The split procedure](../../scripts/lidar/refine_crowns.py) keeps each original apex, restricts re-segmentation to its parent region and uses the point-normalized 1 m canopy surface in EPSG 3153. Only sheet-owned footprints of at least 35 m² qualify. A new local maximum on a Gaussian-smoothed surface (σ 0.45 m) must reach 8 m on the original surface. At least four cells in its 3 × 3 neighbourhood, including itself, must reach within 1.5 m of its height or higher. Conservative requires a 0.4 m local drop tested with five reconstruction steps and 3.5 m spacing. Balanced skips the drop test and uses 3 m. Spacing is measured against existing tops and new siblings in the same parent. New peaks in adjacent parents may be closer. A local watershed with compactness 0.2 must cover the footprint and leave every part at least 6 m². Mapping all child labels back to their parent reproduces every baseline grid cell on the five sheets.

| Five-sheet inventory | Owned tops | Supported | Review | Insufficient |
| -------------------- | ---------: | --------: | -----: | -----------: |
| Original             |    208,858 |   157,774 | 42,886 |        8,198 |
| Conservative         |    228,317 |   176,618 | 43,493 |        8,206 |
| Balanced             |    276,194 |   223,847 | 44,127 |        8,220 |

These rows are alternative inventories. They retain original peaks from 4 m and assess assigned columns of points from 2 m. Join on sheet, method and local ID. The parent ID refers to the original regional grid. A supported cloud passes the structural screen. Even a small piece of a single tree can pass.

The [CPU benchmark](../../scripts/lidar/benchmark_refinement.py) compares full scans against a latitude-sorted point index and stable per-label lookups. Both apply the same polygon and height rules in source order. The new approach reproduced every point selection for 3,924 records across 607,489 returns in seven cores. After warming up, the median total across five alternating trials fell from 2,342 to 955 ms, including index construction. The smallest block with 660 returns was faster with the scan. This timing excludes decoding, structural assessment and export.

On the preloaded 093G086444 sheet, the conservative and balanced passes added 801 ms and 1,613 ms respectively. The base watershed alone took 573 ms using precomputed markers. The raw method including marker generation took 738 ms. See [the like-for-like segmentation timings](lidar-tree-decision.md) to compare complete peak and watershed methods. These are CPU tests.

## Reproduction

Use the [buffered regional products](lidar-faib-regional.md), the [matching canopy caches and native products](lidar-tree-assessments.md) and the three pinned provincial ZIPs. The main archive holds four sheet directories. The second archive holds 093B096442. Keep the original and proposed grids separate. Run from PGMaps with the LiDAR dependencies installed.

```sh
for id in 093G086444 093G086442 093B096444 093B096443 093B096442; do
  root="$archive"
  panel="$cache"
  if [ "$id" = 093B096442 ]; then
    root="$south_archive"
    panel="$south_cache"
  fi
  python scripts/lidar/refine_crowns.py --sheet "$root/$id" --output "$out"
  for method in pg-conservative pg-balanced; do
    python scripts/lidar/assess_trees.py --sheet "$out/$id" --cache "$panel" \
      --method "$method" --products "$products" --output "$out/metrics"
  done
done
python scripts/lidar/check_refinement.py --archive "$archive" "$south_archive" --output "$out" \
  --cache "$cache" --south-cache "$south_cache" --references "$references" \
  --dest "$out/results.json" --plots "$out/plots"
assets=src/pages/dev-lidar/regional/data
python scripts/lidar/export_refinement.py --sheet "$archive/093G086444" \
  --refined "$out/093G086444" --native "$products" --dest "$assets/refined.grid"
python scripts/lidar/assess_inventory.py --products "$products" --source "$laz" --output "$out/cores" \
  --refined "$assets/refined.grid" --asset "$assets/structure.grid" \
  --html "$out/crown-splits.html" --clouds "$out/clouds.zip"
python scripts/lidar/benchmark_refinement.py --sheet "$archive/093G086444" --output "$out/timings.json"
```

The optional plot files contain block-relative XYZ in metres with height above terrain, zero-based interior IDs and per-return method labels. A value of −1 indicates an unmarked return or an ineligible assignment in the respective column. Keep the app's CI-generated JSON files unchanged.
