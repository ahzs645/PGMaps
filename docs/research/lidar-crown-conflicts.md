# Screening for split and merged trees

13 December 2026 · [Inventory workflow](lidar-workflows.md) · [Candidate IDs](lidar-tree-identity.md) · [Benchmark results by block and method](lidar-conflict-results.json)

## Review a flag

In `/dev/lidar/inventory/`, open **Browse**. **Possible merges** lists IDs that dominate several canopy peaks. **Possible splits** lists both partners when two IDs share one peak. Select a candidate, then use **Previous** and **Next** within the queue. **Exit queue** restores ordinary navigation. Area, method and height filters still apply. These suggestions leave assignments, reviewer decisions, stem counts and volumes unchanged.

| Look up in Browse | What triggered the check | What to inspect |
| --- | --- | --- |
| `faib-watershed:7-25:52` | One ID dominates two peaks 4.10 m apart. | Inspect the 3,930 returns in the polygon. Compare the conservative split proposal and check for separate crown outlines and stems. |
| `pg-balanced:7-25:39` | Of 491 upper returns at one peak, #39 owns 190 and #37101 owns 301. | Use **Inspect partner #37101**. Rotate the section across the proposed boundary. A continuous crown and two overlapping crowns can look similar from above. |

The saved seven-core inventory contains 3,924 candidate records across 13 methods. There was usable evidence for 2,262. The screen abstained on 1,662. It flagged 205 potential merges and 280 distinct split pairs involving 483 split candidates. Forty-nine candidates triggered both tests. This leaves 639 distinct candidate IDs to review. Repeated observations of a stand by different methods are correlated.

**Tree CSV** adds `dominant_peaks`, `peak_span_m` and `split_peer_labels` (pipe-delimited). Blank peak counts mean unavailable evidence. A zero means the label was tested and never dominated a peak. Join a partner by method, core and label within the same run. The GeoJSON assessment contains both shares and the denominator. The existing structural flags and visual actions remain separate.

## What is measured

1. Build a 0.25 m maximum height grid from normalized XYZ on each 50 m core. Apply a 3 × 3 maximum filter, smooth with a 0.5 m Gaussian standard deviation and extract maxima with 0.45 m prominence. Keep peaks at least 8 m high and 1 m from the core edge, taking higher peaks first with 3 m minimum spacing.
2. Assign each upper return to its nearest peak within 2.25 m if it is no more than 5 m below the smoothed peak height. Require 30 returns in the neighbourhood. The search index and neighbourhoods are shared across all segmentation methods in a core.
3. Count IDs against the same source rows. Use exact point assignments for 3D models and the existing canopy-column memberships for 2D methods. Label zero is valid. Unassigned returns and ambiguous overlapping polygons stay in the denominator without voting. An ID needs ten votes at a peak to participate.
4. A **merge** flag requires at least 60% at each of two or more peaks. Record the maximum horizontal separation. A **split** flag requires each partner to have at least 16% at one peak. If the pair repeats, keep the neighbourhood with the highest smaller share. Store reciprocal counts. The viewer checks IDs, returned counts and reciprocal links before displaying them.

Small trees, obscured tops, clipped crowns and sparse scans can go undetected. Multi-leader trees, structures, noise and overlapping branches can trigger alerts. The screen uses the stored heights, with the original noise, roof and edge checks available alongside it. There is no cross-core stitching or inference about which stem owns a branch.

## Evaluation

The [frozen refinement study](lidar-crown-refinement.md) supplies six development blocks with 81 marked interiors and eight held-out blocks from four other sheets with 129 usable interiors and 62,054 marked returns. The held-out cases contain six regional watershed variants. The two neural models only appear on development data. The benchmark uses the original block arrays. The viewer uses its saved core memberships and centimetre-rounded local coordinates. The samples and ID spaces differ.

An ID must own at least 20% of a marked interior to count there. A reference merge is one ID qualifying on multiple interiors. A reference split is an unordered pair qualifying on the same interior. An alert must hit the exact ID or pair. An unconfirmed alert has qualifying marks for every ID, but the event did not match. Outside coverage means at least one ID lacks a qualifying mark.

| Held-out test, pooled over six methods | Marked events caught | Recall | Unconfirmed | Outside coverage | Total alerts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standard merge | 36 / 93 | 38.7% | 107 | 176 | 319 |
| Strict merge | 17 / 93 | 18.3% | 44 | 30 | 91 |
| Standard split pair | 14 / 59 | 23.7% | 25 | 264 | 303 |
| Strict split pair | 3 / 59 | 5.1% | 4 | 32 | 39 |

The strict setting uses 0.6 m smoothing, 0.5 m prominence, 4 m spacing, a 1.75 m radius, 4 m depth, 10 m minimum height and 60 returns. It reduces the queue substantially and misses most marked events. Use the standard setting for inspection. A missing flag provides little assurance. Partial marks cannot establish precision, field accuracy or FAIB compliance.

On the FAIB-style watershed alone, the standard screen recovered 7 of 18 marked merges with 67 alerts. A comparison using the older upper-cluster rule recovered 5 with 50 alerts. Accepting either recovered 8 with 99 alerts. Requiring both recovered 4 with 18 alerts. This exploratory comparison uses block-origin voxel bins, so it can differ from the viewer's apex-relative cluster flag. Collect independent labelled crowns and stem positions before choosing any automatic correction.

## CPU measurements

Median of five alternating trials on an AMD EPYC 9V74 CPU, Python 3.12, one OpenBLAS thread. Source arrays and assignments were already in memory. Every trial compared all returned records for equality. These timings exclude segmentation, disk access, browser rendering and GPU inference.

| Workload | Recompute peaks per method | Reuse peaks per block | Speedup |
| --- | ---: | ---: | ---: |
| Six development blocks × 13 methods | 3,511.68 ms | 370.03 ms | 9.49× |
| Eight held-out blocks × six methods | 2,245.36 ms | 452.42 ms | 4.96× |

## Reproduce

With the LiDAR Python dependencies installed, rebuild the grouping evidence from the tracked inventory assets only. The command checks the source, revisions, IDs and membership counts. The full `assess_inventory.py` workflow also emits the fields during an ordinary assessment.

```sh
python scripts/lidar/screen_inventory.py /tmp/structure.grid --csv /tmp/candidates.csv
python -m pytest -q scripts/lidar/test_crown_conflicts.py
```

To rerun the benchmark, use the `--plots` output from [the refinement workflow](lidar-crown-refinement.md). The benchmark checks the saved method sets and marked scores before timing.

```sh
OPENBLAS_NUM_THREADS=1 python scripts/lidar/benchmark_conflicts.py "$out/plots" /tmp/conflict-results.json --repeats 5
```
