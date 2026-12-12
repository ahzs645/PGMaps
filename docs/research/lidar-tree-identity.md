# How PGMaps identifies a tree

A number such as **#52** names a candidate in one method and one processing block. Keep the full record ID with reviews, measurements and exported points. To compare the trees found by two methods, look at the original LiDAR returns they share. To confirm a physical tree, use a surveyed stem or independent crown reference.

[Audit and timings](lidar-tree-identity-results.json) · [Detection methods](lidar-tree-inventory.md) · [Isolation tests](lidar-crown-refinement.md) · [Cross-sections](lidar-crown-sections.md)

## Follow one candidate

In `/dev/lidar/inventory/`, open **Browse**. An exact ID such as `339279edbc1bb1ea:7448aa970f005feb:faib-watershed:7-25:52` or its local form `faib-watershed:7-25:52` finds a candidate in this inventory. Click the result or **Open** to switch to its method and area. A drawn polygon and the height and point filters still apply. A short search such as `#52` is limited to the active method and area. Several cores may be in scope.

Turn on **Points & profile**. **Compare by shared returns** shows the best positive overlap for each other available method in the same block. Selecting a peer opens its record. **Compare crown splits** follows the original and its proposed children. These are two different relationships. An overlap can be weak or asymmetric. A parent link records how the split was constructed.

For the FAIB-style candidate in 7-25, 3,930 canopy returns fall inside its footprint. The original regional sheet label is 5585. The following records illustrate why joining on the integer alone fails.

| Other candidate in 7-25   | Shared canopy returns | Intersection over union | Top separation |
| ------------------------- | --------------------: | ----------------------: | -------------: |
| ForestTools reference #52 |                     0 |                      0% |        26.93 m |
| ForestTools reference #82 |                 1,067 |                   27.1% |         0.81 m |
| SegmentAnyTree #100       |                   953 |                   24.2% |         0.59 m |
| ForAINet #71              |                   314 |                    8.0% |         4.07 m |
| PGMaps conservative #52   |                 3,370 |                   85.8% |            0 m |
| PGMaps balanced #52       |                 1,723 |                   43.8% |            0 m |

The reference ForestTools crown #82 has 1,076 returns. It shares almost all of its own points with the original but covers only 27% of the original's points. The conservative proposal puts the other 560 returns outside its retained #52 into #36165. The separate high groups make this a good candidate for a site check. One branching tree can also form multiple high groups.

![A 2 m strip through the original crown and two proposed partitions](lidar-crown-sections/52.png)

The illustrated 34.3° strip centred on 511809.30 E, 5972272.60 N in EPSG 3157 contains 930 of the original returns. Conservative assigns 603 to the retained candidate and 327 to the new one. The app's initial 2 m east–west cut through the top includes 605. Use the same centre, angle, width and offset when comparing cuts.

## Where the ID comes from

- **Point labels.** SegmentAnyTree and ForAINet predict instances in overlapping 3D windows. FORA provides labels for the two window settings. The viewer indexes their separate label columns. Zero is valid. Negative labels are unassigned. The polygon around a point-labelled tree only describes an envelope.
- **Crown columns.** ForestTools and the PGMaps variants start from a peak and a segmented canopy surface. Membership includes core returns at least 2 m above terrain inside the polygon, including its boundary and respecting holes. The FAIB-style variant uses provincial-style peak locations with a PGMaps watershed. A column can contain returns from a lower tree.
- **Run and revision.** The [inventory builder](../../scripts/lidar/build_tree_inventory.py) takes the first 16 hexadecimal digits of a SHA-256 digest of the source hash, snapshot timestamp, neural output hashes, ForestTools version, FORA revision and schema. The base ID has the form `run:method:core:label`. Additional layers insert their processing revision after the run. Changing the algorithm or joining tiles can renumber candidates. A sheet label needs its sheet, method and revision. Parent labels only refer to the original within the same core.
- **Return identity.** Use `source_sha256` with the zero-based `original_row` in the original LAZ. Point and section CSVs now also include `candidate_id`. The tree CSV includes the full and local IDs, core, label, parent fields and best neural peer labels. A peer label must be looked up in that neural method and core. The audit hashes the sorted little-endian unsigned 32-bit source row numbers without filtering below 2 m. This verifies membership for the same source. A new flight or a reordered LAZ needs a new spatial comparison.
- **Tile seams.** The [window stage](../../scripts/lidar/pointgroup_full_runtime.py) keeps the best previous instance above 0.30 overlap. The [tile stage](../../scripts/lidar/merge_full_pointgroup.py) compares source rows in buffered predictions, joining all qualifying earlier components transitively at a strict IoU greater than 0.30. Earlier halo assignments persist. Each return has a single owner core for final instance and semantic predictions. The final pass resolves components, masks non-tree classes and compacts the surviving numbers. Keep provisional reviews separate until a final crosswalk has been verified.

## What the audit found

The saved run `339279edbc1bb1ea` covers seven 50 m cores and 607,489 original rows on LiDARBC 093G086444. Six forest cores have all 13 methods. The sparse core 0-28 has only the base inventory. Across methods there are **3,924 candidate records** and **5,360,704 point assignments**. The same return can belong to candidates in multiple methods.

| Key in this run        | Distinct keys | Records sharing a key |
| ---------------------- | ------------: | --------------------: |
| Integer label          |           384 |                 3,780 |
| Core and label         |         1,239 |                 3,582 |
| Method and label       |         1,649 |                 3,323 |
| Core, method and label |         3,924 |                     0 |

Label 52 occurs 32 times. Of 7,073 unordered same-number pairs in the same core across methods, 5,931 (83.9%) share no canopy points. We checked all 3,924 LAZ files against the viewer by source-row hash. Every selection matched. Both browser implementations also preserved row order.

For each candidate and peer method with available candidates in its core, intersect the sets of original rows at least 2 m high and divide by the size of their union. Use the largest positive IoU, breaking exact ties toward the higher label as in the saved assessments. This yielded 45,195 positive matches in 46,992 directional comparisons. There were 13,585 unordered mutual best pairs. A missing peer stays blank. A single shared point can produce a positive match. Use coverage, mutuality and the number of groups each containing at least 20% of the selection when reviewing ambiguous cases. Never transfer reviews automatically on these scores.

## Performance on the saved data

| CPU operation                                             | Prior median | Revised median | Speedup |
| --------------------------------------------------------- | -----------: | -------------: | ------: |
| Chromium, all 2,507 polygon candidates                    |     5,520 ms |       2,029 ms |   2.72× |
| Independent repeat of the same browser workload           |     5,254 ms |       2,089 ms |   2.52× |
| Simulated overlap of half the rows by longitude, 14 joins |     171.5 ms |        31.4 ms |   5.46× |
| Deliberately different instance labels, 14 joins          |     312.1 ms |        45.9 ms |   6.80× |

The [browser test](../../scripts/lidar/benchmark_inventory_ids.mjs) took the median of five complete passes per run in Chromium 154, alternating order. Each indexed pass builds a 32 × 32 grid per core, tests candidate bins with the original polygon predicate and restores source order. This excludes loading, decompression and rendering. On 7-25 #52 a direct scan took 3.39 ms, a lookup building the index took 4.70 ms and a warm lookup took 2.67 ms. Looking for the best peer in all other methods took 105 ms with loaded points. These are medians of seven measurements. The main gain comes from looking up many crowns in a block. Tiny or single-use blocks may see no speedup.

The [CPU join test](../../scripts/lidar/benchmark_stitching.py) alternated seven passes using real SegmentAnyTree and ForAINet label arrays on the seven cores. It simulated a previous prediction west of the longitude midpoint and used the whole core as a new prediction. The stress test fed the other network's labels as previous IDs in each direction to exercise conflicts. Production stitches each network separately. The new implementation counts observed label intersections once, with bounded integer lookups for dense labels and a sparse fallback. Parent components, mappings, halo rows and owner predictions agreed with the reference for all 28 cases and 500 seeded random cases. These trials measure CPU postprocessing. They do not establish full-sheet GPU speed or accuracy across real seams.

## Choosing the detection method

Use smoothed peaks for a fast independent approximation of provincial peak locations (718 ms whole-sheet CPU segmentation, 99.81% position F1 at 2 m). Use FAIB-style seeds and the PGMaps watershed for the regional baseline, then inspect likely merged groups with conservative splits. Raw peaks were quickest among the timed full watershed methods (707 ms) and isolated the most marked interiors on eight held-out blocks (119 of 129). They also produced 18 marked splits versus seven for the baseline. The [original timing ranges overlap](lidar-tree-decision.md).

An area-based check on those eight quarter-hectare blocks used 713,734 cached canopy returns at least 2 m high. The 95th percentile of height ranged from 10.48 to 29.88 m by block. This return statistic is independent of the chosen tree IDs. Over the same 2 ha the regional baseline produced 211 candidates/ha, conservative 233 and raw 469. These counts use tops at least 5 m tall. The [per-block data](lidar-tree-identity-results.json) use the regional grids, separate from the viewer's local experiments. Without field measurements, these are sensitivity checks. They establish neither stocking nor FAIB compliance.

For the full-tile run, verify unique source-row ownership, compare matches within the boundary strips against interior groups, and check whether the same marked crowns survive joining. Retain source and final IDs in a crosswalk. Use independent stem positions to measure missed trees, false detections, splits and merges before promoting a model for counts.

## Reproduction

Run these from the repository root with the LiDAR Python environment, Node dependencies, Chromium and the [exported individual clouds](lidar-tree-assessments.md). The browser script uses the Playwright Chromium installation unless `CHROMIUM_PATH` points at a system binary.

```sh
mkdir -p /tmp/tree-ids
node scripts/lidar/benchmark_inventory_ids.mjs /tmp/tree-ids/hashes.json > /tmp/tree-ids/browser.json
python scripts/lidar/audit_inventory_ids.py --clouds /path/to/PGMaps-refined-clouds.zip --browser-hashes /tmp/tree-ids/hashes.json --output /tmp/tree-ids
python scripts/lidar/benchmark_stitching.py > /tmp/tree-ids/stitch.json
python -m unittest discover -s scripts/lidar -p test_full_pointgroup.py
npx vitest run src/pages/dev-lidar
```

The audit writes `register.csv`, `matches.csv` and `audit.json`. The register includes the original assessment, source, row digest, parent ID and LAZ path. Matches include positive peers and explicit empty results. `same_number_shared` is blank if the other method has no such label. Zero means that label exists and shares no canopy rows.
