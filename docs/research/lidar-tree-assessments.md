# Assessing individual LiDAR crowns

The inventory viewer at `/dev/lidar/inventory/` adds point-cloud measurements to each saved candidate. Choose **7-25** and **FAIB-style peaks + PGMaps watershed** for the 37 visual reviews. Select **Point-cloud assessment** under Colour to map the automated checks. In Browse, search for `disagreement`, `peak`, `insufficient` or `check grouping`. Your own decisions and the original inventory heights are preserved. The automated status, suggested action and reviewer decision are separate fields.

The [crown split comparison](lidar-crown-refinement.md) adds 490 records to the original 3,434, with separate proposals for six forest cores and a test on eight additional blocks. The decisions below refer to the original labels.

## Decisions for the 50 m block

I examined the plan view, two side profiles and SegmentAnyTree memberships of each of the 37 crowns at least 5 m high. I compared competing labels from ForAINet and PGMaps and checked the 15 [previously marked canopy interiors](lidar-tree-decision.md). All 37 matched treetop coordinates on the buffered 093G086444 sheet in BC Albers. I rechecked the individual returns for every crown flagged at the block boundary using those larger footprints. The [visual notes](lidar-tree-notes.json) are keyed to the exact inventory IDs. The actions identify the first step for each candidate.

| First action                        | Count | Candidate labels                                       |
| ----------------------------------- | ----: | ------------------------------------------------------ |
| Keep the provisional top            |    10 | 34, 41, 48, 55, 58, 63, 66, 67, 72, 88                 |
| Prefer the buffered measurement     |     9 | 24, 38, 43, 49, 57, 79, 83, 89, 91                     |
| Use the filtered height             |     2 | 46, 47                                                 |
| Check for a merge or split          |    14 | 23, 28, 29, 36, 39, 42, 44, 52, 59, 64, 77, 82, 84, 92 |
| Hold out of the separate-tree count |     2 | 51, 78                                                 |

The 37 footprints contain 83,728 assigned canopy returns. Of these, 103 have LAS class 7 and 7,889 have class 12. The filtered core maximum changes for five candidates. On 46 and 47 only one point per crown exceeds 30 m. Both are class 7 noise, at zero-based source rows 67926352 and 24609321. The maxima fall from 39.14 and 34.06 m to 24.10 and 27.28 m in the core. The regional values are 24.11 and 27.28 m with separate terrain normalization. These are canopy maxima. The inventory peak height is measured at the seed location.

The original cloud screen reports 21 supported, 14 review and 2 insufficient. Seventeen also have competing labels, including six that passed the screen. Candidate 52 is 97.76% connected in the upper canopy, yet it contains 188 of 195 marked returns from interior 5 and all 430 from interior 6. Its 15.71 m span remains 15.56 m on the full sheet. It is a priority for re-segmentation. Conversely, the points added southwest of 91 resolve a clipped crown. Its span grows from 4.03 to 7.06 m. A connected canopy by itself cannot prove that there is one stem.

## How to interpret the measurements

- `assignment=point` uses the exact saved instance ID for SegmentAnyTree, ForAINet or FORA. `column` uses the original points ≥2 m inside each 2D crown. Overhanging branches, low vegetation or a second tree may share a column. Only points within the original 50 m core enter the model comparison. A repeated local label has meaning only within its method and block.
- `returns` counts all assigned rows. `canopy_n` counts those at least 2 m above terrain. Height percentiles use linear interpolation on that subset. `max_m` is its maximum. `screened_max_m` retains non-withheld classes 1, 3, 4 and 5. `excluded_n` counts excluded canopy returns. `noise_n` counts classes 7 and 18. Filtering is a second measurement. Raw assignments, checks and model overlaps remain available for audit.
- `upper_n` counts canopy returns at or above half the 99th percentile (P99). `main_pct` measures the share in the largest 26-connected group of occupied 0.5 × 0.5 × 1 m bins relative to the top in XY. Spans cover the central 90% along each of two principal axes of that upper cloud. The shift measures horizontal displacement of its centroid from the apex. The nearest top is restricted to the same method and core or owned sheet. A clipped cloud can bias all of these values.
- `Insufficient` takes priority for fewer than 50 canopy or 20 upper returns. `Review` flags edges, a nearby top within 2 m, mapped roof-like patches, a maximum over 2 m above P99, a difference over 2 m between maximum and inventory height, upper connectivity below 85%, or an upper span of at least 4 m with a P95–P05 range below 1 m. A `two_tops` flag needs two connected groups at least 2 m apart horizontally in the band starting 2 m below P99. Each group needs at least 10 returns and 15% of the band. `Supported` means the screen found no alert. Flags may overlap. These are review thresholds chosen for this analysis.
- `sat_iou` and `forainet_iou` measure the largest intersection divided by union of original canopy row IDs against a saved candidate in the same core. Group counts include labels covering ≥20% of the selected canopy. Two or more qualifying labels in either other model trigger the separate disagreement indicator. Blank means unavailable or self-comparison. Zero overlap means no shared points with an eligible candidate.
- Core XY is EPSG 3157. Sheet XY uses the EPSG column. Longitude and latitude are in degrees. Height and distance are metres, area is square metres and point counts are unweighted. The candidate location represents a canopy top. The screen cannot validate stem locations, tree count, health, safety, species, diameter, volume or compliance. Field measurements and independent crown labels remain necessary.

## Larger inventories

| Inventory                                           | Candidates | Supported | Review | Insufficient |
| --------------------------------------------------- | ---------: | --------: | -----: | -----------: |
| Five sheets, FAIB-style peaks with PGMaps watershed |    208,858 |   157,774 | 42,886 |        8,198 |
| Five sheets, PGMaps smoothed                        |    206,574 |   156,165 | 42,642 |        7,767 |
| Five sheets, PGMaps raw                             |    438,720 |   384,441 | 44,609 |        9,670 |
| Five sheets, PGMaps wide                            |    151,229 |   106,793 | 42,482 |        1,954 |
| Original native crowns on 093G086444                |     16,136 |    11,978 |  4,065 |           93 |

The regional method with FAIB-style peaks uses a 4 m threshold. The other regional methods use a 5 m threshold. The four regional inventories cover the same five mapsheets. The native inventory and cores also overlap them. Do not add these counts as distinct trees or rank detection accuracy by the percentage supported. Small pieces of a divided crown can pass the screen. The 23,251 regional FAIB-style candidates with two upper clusters are a review queue, not a count of missed trees. PGMaps supplies the crown segmentation.

The regional assessment uses the original stage class screen, point-normalized heights and one-metre BC Albers crown labels. The replay checked the archived heights and canopy surfaces across 401 terrain panels. Only crowns with a top owned by the sheet count. Footprints are clipped at sheet boundaries even when the segmentation uses a buffer. Join on sheet, method and local ID. The original native assessment uses the saved crown runs, native terrain and 2–80 m returns after screening ground, noise, withheld and overlap points. The roof screen is available on 093G086444 only. Zero roof flags on other sheets mean no test.

## Reproduction

Run from PGMaps with the original LAZ, the matching analysis products, the [regional outputs](lidar-faib-regional.md) and saved comparison assets. Use an unused directory for each point cache. The original CI snapshots stay unchanged.

```sh
python scripts/lidar/assess_inventory.py --products "$products" --source "$laz" --output "$out/cores" \
  --refined src/pages/dev-lidar/regional/data/refined.grid \
  --asset src/pages/dev-lidar/regional/data/structure.grid --html "$out/individual-trees.html" --clouds "$out/clouds.zip"
python scripts/lidar/assess_trees.py --products "$products" --source "$laz" --output "$out/sheets"
python scripts/lidar/canopy_points.py --work "$region" --output "$cache" --workers 3
python scripts/lidar/assess_trees.py --products "$products" --sheet "$sheet" --cache "$cache" \
  --method faib-watershed --output "$out/sheets"
```

Use the cache for the same region as the sheet. The four main sheets and the southern validation sheet use separate stages. Repeat the last command for the other methods `pg-raw`, `pg-mean` and `pg-wide`. The core sidecar checks source, run, experimental revision and point counts. A failed sidecar load leaves the original inventory available.
