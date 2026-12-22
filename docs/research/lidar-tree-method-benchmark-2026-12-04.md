# Individual-tree methods on one LidarBC tile, timed and set beside FAIB's enhanced inventory and VRI

4 December 2026. Fourteen individual-tree methods ran on the same eight plots of one LidarBC tile on a Colab L4 runtime. Each was timed from outside and its trees set beside FAIB's enhanced inventory (eVRI Tier 1: treetops, 1 m CHM, 20 m metrics) and the VRI polygon each plot sits in. It answers two open questions of the LiDAR inventory assessment of 4 December: how fast each candidate runs, and what it gives against the enhanced inventory.

**None of this is accuracy.** The accuracy check came later, on FAIB's own field plots elsewhere in the province (**Against FAIB's field plots**, below): it is what decides between the methods. There is no field or hand-labelled tree reference for these eight plots. FAIB's treetops are a CHM product: they cannot see a tree under another's crown, so a method that finds understory trees is counted against here. VRI is a photo-interpreted polygon projected to 2025, not a measurement of the plot. The figures say how the methods agree with each other and with the two inventories, and what they cost.

## What was run

- **Tile:** LidarBC map sheet `093B097`, tile 4.3.3 (flown 22 October 2023, UTM 10), 772 MB, 126.6 M returns, about 49 pts/m². FAIB's distribution for the same tile: `bem_chm` (1 m BEM and CHM), the 60-band 20 m `csm` metrics, and 38,637 treetops.
- **Plots:** eight 60 m cores (3 × 3 of FAIB's 20 m cells) inside 100 m processing squares (20 m buffer each side), on FAIB's EPSG:3153 grid. Each core lies at least 90% inside one treed rank-1 VRI polygon (`BCLCS_LEVEL_2 = 'T'`, read live from DataBC's WFS with the box in `CQL_FILTER`). They are stratified by leading-species group and FAIB's `chm_p95` height class (below 12, 12–22, above 22 m) and at least 150 m apart, chosen from 2,269 candidate windows. No spruce-fir polygon passed the purity test on this tile, so there are deciduous (3), Douglas-fir (2) and pine (3) plots. 44–71 returns per m².
- **Hardware:** Colab, NVIDIA L4 (24 GB), 12 vCPU, 52 GB RAM. One job at a time with nothing else running; each job measured by `measure.py`: wall time, peak RSS of the whole process tree, peak GPU memory above idle (NVML, polled every 0.2 s).
- **Methods:**
  - *FAIB rule on FAIB's CHM* (control): 3 × 3 mean of FAIB's own CHM, 3 × 3 local maxima at or above 5 m, the raw CHM height reported. Also without the mean.
  - *FAIB-style local maxima on our CHM*: the same rule on a 1 m `p2r` CHM from lidR's TIN-normalised heights.
  - lidR 4.3.3 Dalponte 2016 and Silva 2016 (seeds from the rule above), Li 2012 (`dt1 1.5, dt2 2, R 2, Zu 15, hmin 2, speed_up 10`); one lidR thread.
  - ForestTools 1.0.3 `vwf` + `mcws` with the inventory page's three window functions (0.04x, 0.06x, 0.10x + 0.5).
  - Treeiso (`artemis_treeiso` `dcf4a74`, PythonCpp, cut-pursuit) with its default, TLS-tuned parameters on non-ground returns. **Untuned.**
  - SCATR-ITS (`b58cd52`) with its ALS-XL-20 weights and superpoint generator, the README's unlabelled inference.
  - SegmentAnyTreeV2 (`40f82a8`) with its v3 and v2 weights.
  - ForestFormer3D (`6a75c37`) with the released `clean_forestformer` epoch-3000 checkpoint (Zenodo 16742708), the README's "Test your own test files" route.
- **Scoring** (`score.py`): every method's labels are joined back to the plot's own returns (all joins 100%). A tree is an instance whose highest return in the core stands at least 5 m above FAIB's BEM. Crowns use returns at or above 2 m, as a convex hull. Agreement with FAIB's treetops is a one-to-one Hungarian match within 3 m. Stand figures are stems/ha, top height (mean of the 100 tallest per ha), and merchantable and total volume from Jucker crown-to-DBH and Nigh's interior equations with the polygon's leading species, as the inventory page computes them (`src/pages/dev-lidar/inventory/allometry.ts`).

The scripts are in `scripts/lidar/tree-benchmark/` (README there). The plot crops, labels, measured jobs and `results.json` are on the owner's Drive under `pgmaps-tree-benchmark/`, with the built environments. Nothing from the tile is in the repository.

## Findings

1. **FAIB's treetops are exactly a 3 × 3 mean then 3 × 3 maxima of their own CHM, at least 5 m, reported at the raw CHM height.** That rule on FAIB's CHM gives 531 of their 540 treetops in the cores, with no false tops and no height difference (F1 0.99). The same rule on a CHM made here from the same returns agrees at F1 0.89 (height bias −0.01 m, MAE 0.28 m). So the remaining gap is the CHM: FAIB's normalisation and pit handling differ from lidR's TIN + `p2r`. A PGMaps treetop layer that must match FAIB should read FAIB's CHM, or reproduce how it is made, rather than retune the rule.
2. **The CHM methods are fast; the cost is start-up, not the algorithm.**
   - Dalponte, Silva and ForestTools take about 8–9 s per hectare from outside. The algorithm itself takes 1–2.5 s, the rest being R start-up and reading the file.
   - Scaled from wall time, that is about half an hour for the whole tile in one process, and much less with the start-up paid once.
   - Li 2012 (points) takes about 90 s/ha (about 5 h a tile).
3. **Of the 3D models, SCATR-ITS is the fastest and the only one under a minute a hectare.**
   - SCATR-ITS: 55 s/ha, 4.4 GB GPU memory at most, about 3.3 h for the tile.
   - SegmentAnyTreeV2: about 225 s/ha with either weights, about 13 h a tile. The GPU sat near 26% busy, so its time is mostly CPU preparation.
   - Treeiso: 106 s/ha, up to 8.5 GB of RAM, CPU only.
   - ForestFormer3D: 500 s/ha, up to 8.7 GB of GPU memory, about 30 h a tile. **It returned no trees on any plot.** Its best instance score in each 16 m cylinder was 0.27–0.49 against its 0.4 threshold, and the few above the threshold reached the cylinder's edge and were dropped by its own edge rule. A later trial of its filters and of scaled coordinates (**Why ForestFormer3D found no trees**, below) shows the filters are not the cause: every candidate mask fills its cylinder, so the released checkpoint does not separate trees on this ALS at all.
4. **The 3D models find 2–4 times as many stems as FAIB's treetops, and those extra stems are what lowers their agreement.**
   - SCATR finds 1,930 trees over the eight cores and SATv2 v3 finds 1,862, against FAIB's 540. Both match 99% of FAIB's tops (recall 0.99) with near-zero height bias, but precision against FAIB is 0.28–0.38.
   - Their stem counts (about 280–1,060/ha) are of the same order as VRI's live stems (281–595/ha on the plots whose polygon fits them). The CHM methods (130–300/ha) follow FAIB's treetops.
   - Which is closer to the ground cannot be said without a field plot: the extra instances may be understory trees or crown fragments.
   - Per tree, the 3D models' crowns are smaller, so the inventory page's crown-to-DBH volume comes out lower for them (for example 165–172 against 189–214 m³/ha at p3). Counting more trees does not add volume here.
5. **On several plots the VRI polygon does not describe the plot the LiDAR sees.**
   - p7 and p8 lie in polygons recorded as pine harvested in 2000, 23 years old, 8.8 m and 3 m³/ha. FAIB's `chm_p95` there is 17.0 and 24.5 m, and the methods find 124–205 m³/ha merchantable at p8.
   - At p1 VRI gives aspen at 27 m and 232 m³/ha; the LiDAR's top height is 14 m, and the methods give 11–28 m³/ha merchantable.
   - p2 and p3 share one polygon (29 m) while their LiDAR top heights are 22 and 25 m.
   - Every core is at least 90% inside its polygon, so this is within-polygon variation (retention patches, uncut edges, or an attribution older than the stand) that a polygon attribute cannot carry. A 20 m eVRI cell or a tree list can.
6. **Treeiso's TLS defaults under-segment airborne data.** It finds 75–206 stems/ha, often fewer than FAIB's treetops, and matches 58% of them. It would need its parameters set for ALS before it means anything here.
7. **ForestTools' window width barely matters at this density.** The three window functions find 922–1,135 trees in the cores (F1 0.63–0.68 against FAIB) and almost the same volume. Dalponte and Silva sit closest to FAIB's treetops (F1 0.79 and 0.76), as expected of methods seeded by the same local maxima.

## Caveats

- Times are one run per plot; their spread across plots is in the per-plot logs on Drive (for example SCATR 51–58 s, SATv2 v3 198–249 s, Treeiso 72–134 s). Tile figures are straight scaling and leave out tiling overlap and any parallel processing.
- The LiDAR is from October 2023 and the VRI is projected to 2025 from reference years 2013–2015; growth since does not explain the differences above.
- Volume uses the inventory page's crown-to-DBH and interior equations with the polygon's leading species for every tree; it is the page's figure, not a measured one.
- Licences: SCATR-ITS mixes MIT and CC BY-NC 4.0. ForestFormer3D is CC BY-NC on GitHub and GPL-3.0 on Zenodo. SegmentAnyTreeV2 and Treeiso are MIT. The non-commercial and GPL code was run as tools on Colab and nothing of it is copied into PGMaps.
- The `093G086` tile the inventory page uses has no FAIB product, so this comparison could not be made there; `093B097` was chosen because it has one.

## Against FAIB's field plots

> **Correction, 22 December 2026.** The 3 m match used here gives credit for chance. On 123 further plots, a stem map turned to a wrong angle still matched 35% of trees for SCATR-ITS, against 40% as recorded. With plots shifted on to the canopy and a 2 m match, SCATR-ITS scores F1 0.48 (0.34 at a wrong angle) and the simple treetop detector 0.36 (0.28). SCATR-ITS still leads that detector. The other methods haven't been rescored. See [the later tests](prince-george-tree-health-and-species-2026-12-22.md).

5 December 2026. The comparison above has no ground truth, so the methods were run again on FAIB's permanent sample plots (PSPs). On these plots a crew mapped every live tree by azimuth and distance from the plot centre, and measured them within a year of a LidarBC flight. The data are FAIB's ground plot compilations, version 3 (PSP), under the Open Government Licence – British Columbia.

**How the plots were chosen** (`gt_select.py`):
- A site's coordinates are DGPS or PPP, and it has a visit from 2015 on.
- A LidarBC flight over it is within a year of the visit used; that is the visit nearest a flight.
- At least 95% of the visit's live standing trees are mapped.

That gives 208 plot visits on 183 tiles. Of these, 36 had no LiDAR over the plot. LidarBC's tile index lists each map sheet whole, but a flight often holds points over only part of the sheet, so `gt_prepare.py` reads each tile's header first. That leaves 172 plots. The seven square plots record no orientation, so they are left out. **165 circular plots** remain.

**The plots** span seven BEC zones: BWBS 56, CWH 41, SBS 30, IDF 19, ESSF 13, SBPS 4 and ICH 2.
- They were measured from 2016 to 2025, mostly 2023–2025.
- Radii are 11.3–18 m.
- Point densities are 2–68 first returns per m² (median 23).
- Stems of 5 m and up run 440–2,700/ha (10th to 90th percentile).
- In all, 14,426 field trees of 5 m or more: 509 dominant, 6,360 codominant, 4,552 intermediate and 3,005 suppressed.

**Scoring** (`gt_score.py`):
- Heights come from a TIN of each crop's ground returns.
- A method's trees are its treetops, or, for the 3D models, each instance's highest return.
- Each field tree is placed from the plot centre by its azimuth and horizontal distance.
- Matching is one-to-one (Hungarian), within 3 m in plan, with heights within the larger of 3 m and 25%.
- Recall is over the field trees of 5 m and up inside the plot radius. Precision is over the method's trees of 5 m and up inside the radius.

The field map is used as recorded. A trial that also searched a rotation of up to ±30° found no shift toward the magnetic declination (median +1°). A shift of up to 3 m per plot, fitted to the canopy height, raises every method by 0.02–0.04 F1 and changes no ranking. So the figures below are as recorded.

| Method | Recall | Precision | F1 | Median plot F1 | Dominant | Codominant | Intermediate | Suppressed | Trees found per field tree |
|---|---|---|---|---|---|---|---|---|---|
| **SCATR-ITS** (ALS-XL-20) | **0.45** | 0.74 | **0.56** | **0.59** | 0.61 | 0.59 | 0.38 | 0.22 | 0.52 |
| **SegmentAnyTreeV2** (v3 weights) | 0.44 | 0.74 | 0.55 | 0.56 | 0.60 | 0.59 | 0.38 | 0.20 | 0.52 |
| ForestTools, small window (0.04x) | 0.30 | 0.76 | 0.43 | 0.44 | 0.58 | 0.49 | 0.18 | 0.04 | 0.34 |
| Li 2012 (points) | 0.29 | 0.78 | 0.42 | 0.42 | 0.53 | 0.46 | 0.18 | 0.04 | 0.32 |
| ForestTools, reference window (0.06x) | 0.29 | 0.77 | 0.42 | 0.42 | 0.54 | 0.47 | 0.17 | 0.03 | 0.32 |
| ForestTools, large window (0.10x) | 0.21 | 0.78 | 0.33 | 0.32 | 0.42 | 0.34 | 0.13 | 0.03 | 0.23 |
| Dalponte 2016, Silva 2016 | 0.17 | 0.78 | 0.27 | 0.29 | 0.37 | 0.27 | 0.10 | 0.02 | 0.18 |
| FAIB-style local maxima | 0.16 | 0.78 | 0.27 | 0.28 | 0.41 | 0.27 | 0.08 | 0.01 | 0.18 |

(The CHM methods are the Rust ports, `rs_trees`, which give R's treetops. Dalponte and Silva share their seeds, so they find the same trees.)

1. **The two 3D models, SCATR-ITS and SegmentAnyTreeV2, are the most accurate, and level with each other.**
   - Their pooled F1 differs by −0.011 to +0.019 (95% bootstrap interval over plots). SCATR-ITS scores higher on 95 of the 165 plots, SegmentAnyTreeV2 on 68, and two tie.
   - Which is ahead depends on the forest. SegmentAnyTreeV2 leads in BWBS (F1 0.63 against 0.60) and SBS (0.53 against 0.52); SCATR-ITS leads in CWH (0.64 against 0.60), IDF (0.39 against 0.32) and at 5–15 first returns per m² (0.48 against 0.41). The 69 plots SegmentAnyTreeV2 finished first were mostly CWH and IDF, where it scored 0.48 against SCATR-ITS's 0.53; on the remaining plots it scored 0.60 against 0.58.
   - Both beat every CHM method by a wide margin. SCATR-ITS scores higher than ForestTools' small window on 147 of the 165 plots and higher than Li 2012 on 149; SegmentAnyTreeV2 on 134 and 136. Their pooled F1 is 0.10–0.16 above ForestTools' (95% intervals).
   - They lead in every BEC zone except ICH (2 plots) and every stem density class: F1 0.60–0.63 against 0.43 in BWBS, and 0.54 against 0.38 above 1,600 stems/ha.
   - The gain is mostly the trees below the canopy: both find twice as many intermediate trees (0.38 against 0.18) and five times as many suppressed trees, at nearly the same precision.
   - Their matched heights are the least biased (median plot bias −0.1 m for both, against +0.2–0.3 m for the CHM methods).
2. **Of the CHM methods, ForestTools' small window and Li 2012 are best, and level with each other.**
   - Their difference in F1 is −0.001 to +0.017 (95% interval). They find about a third of the field stems, and half the dominant and codominant trees.
   - ForestTools is far cheaper: 0.7 s a plot in Rust, against 90 s/ha for Li 2012 in R.
3. **FAIB's rule, and Dalponte and Silva seeded by it, find the fewest trees.** They find about one field tree in six (F1 0.27). The 3 × 3 smoothing merges neighbouring crowns. That suits FAIB's 20 m stand metrics, but undercounts stems wherever crowns touch.
4. **No method sees most of the understory.** Even the 3D models find a fifth of the suppressed trees, and every method finds fewer trees than the crew counted (0.18–0.52 per field tree). A stems/ha from any of them is a count of the trees the LiDAR can separate, not of the stand.
5. **Precision is about 0.75–0.78 for every method.** The unmatched detections are mostly trees the field map places more than 3 m away. They are not phantom trees: with a 5 m match radius and no height test, ForestTools' small window rises to an F1 of 0.65 and SCATR-ITS to 0.81. At 2 m they fall, to 0.31 and 0.41. The ranking held at every match distance and height tolerance tried.

![Field trees found by crown class, and each method's precision and F1](lidar-tree-method-benchmark/fig13_field_recall_by_crown.png)

![Plot F1 of SCATR-ITS against ForestTools' small window](lidar-tree-method-benchmark/fig14_field_scatr_als20_vs_rs_ft_small.png)

![Plot F1 of SegmentAnyTreeV2 against SCATR-ITS](lidar-tree-method-benchmark/fig14_field_satv2_v3_vs_scatr_als20.png)

**What this decides:**
- **Stems and an individual-tree list:** a 3D model on a GPU. SCATR-ITS and SegmentAnyTreeV2 are equally accurate on BC's own plots and far ahead of every CHM method. They differ in cost and licence:
  - SegmentAnyTreeV2 is MIT, so it is the one PGMaps could build on. It is about four times slower (225 s/ha, about 13 h a tile on one L4), mostly in CPU preparation.
  - SCATR-ITS is the fastest of the 3D models (about 55 s/ha, 3.3 h a tile), but its weights are CC BY-NC, so it stays a tool run outside PGMaps.
- **Without a GPU, or in the browser:** ForestTools' variable window with the small window (0.04x), from the Rust port. It is as accurate as Li 2012, fast enough for a whole tile in minutes, and compiles to WebAssembly.
- **FAIB's rule:** keep it only where PGMaps must reproduce FAIB's treetops (Finding 1). It is not the rule to count trees with.

**Caveats for this check:**
- PSPs are not a random sample of the forest. They favour managed and measurable stands, and BWBS and CWH make up 59% of these plots. That matters for the choice between the two 3D models, which lead in different zones.
- The point clouds are LidarBC's as published, flown 2016–2025, mostly at 20–35 first returns per m². The three plots under 5 per m² are too few to judge low density.
- A plot centre carries GNSS error, and a stem's base is not its treetop. The 3 m match radius absorbs part of both; a larger radius raises every method's figures, but none changes rank.
- SCATR-ITS is MIT and CC BY-NC 4.0 (its weights are non-commercial). It was run as a tool on Colab, and nothing of it is in PGMaps. Using it in PGMaps itself would need its licence settled first. SegmentAnyTreeV2's repository is MIT; it too was run only on Colab.

## How far the methods' trees and crowns overlap

`compare_methods.py` sets each method's trees and crowns beside every other method's and beside FAIB's tops, on the same cores. `compare_figures.py` draws the figures. Heights here are above a TIN of each plot's own class-2 returns, not FAIB's BEM, so tree counts differ from the tables above by a few trees.

- **Same tree.** Tops are matched one to one within 3 m, and the agreement is the pair's F1. The methods fall into two families that agree within themselves:
  - FAIB's rule, Dalponte and Silva agree at 0.76–0.99;
  - ForestTools, Li 2012, SCATR and SegmentAnyTreeV2 agree at 0.64–0.92 among themselves, but only 0.43–0.68 against FAIB.

  Treeiso stands apart from both. Of FAIB's 540 tops, 250 are found by all 12 methods that returned trees, 390 by at least 11, and only 12 by six or fewer.
- **Same crown.** Two crowns are the same when they share at least half their union (IoU ≥ 0.5). This is counted on core returns at least 2 m up, for crowns of at least 20 returns. On that measure:
  - Dalponte and Silva draw the same crown 91% of the time;
  - SCATR and SegmentAnyTreeV2 v3, 77%;
  - pairs across the two families, 14–49%.

  The adjusted Rand index on the returns both methods put in a tree stays 0.5–0.7 across families. Most returns still sit with the same neighbours; the crowns differ by being cut into more pieces.
- **Split and joined.** ForestTools and Li 2012 cut 270–340 of Dalponte's 661 crowns into two or more trees, each part holding at least 20% of the crown's returns. The deep-learning models' high count of "joined" crowns is mostly a small tree under the edge of two Dalponte crowns, as the side views show, not two crowns merged.
- **Where the extra trees are.** Each tree that does not match a FAIB top is called *under the canopy* when its top is at least 3 m below the 3 × 3 maximum of a 1 m CHM of the plot. Otherwise it is an extra tree in the canopy. Counts by method:
  - SCATR, SegmentAnyTreeV2 v3 and v2: 516, 487 and 321 under the canopy;
  - the CHM methods: 13–23;
  - Li 2012 and Treeiso: 42 and 64.

  The extra trees are short. FAIB's tops have a median height of 15.2 m, with 27% under 10 m. For SCATR it is 9.2 m and 59%; for SegmentAnyTreeV2 v3, 9.6 m and 54%.
- What this says: the methods agree on the canopy's large trees. Their difference is almost entirely the understory and how a multi-leader crown is cut. Which count is right needs a field plot.

`compare_methods.py DATA RESULTS OUT` writes the figures and `overlap.json`, which holds every number above.

## Why ForestFormer3D found no trees

`ff3d_patch.py` adds three switches to ForestFormer3D's prediction step (`oneformer3d/oneformer3d.py`), each read from an environment variable and inert when unset:

- a score cut-off (`FF3D_SCORE_TH`);
- an edge rule that drops a candidate only when more than a share of it lies in the edge ring (`FF3D_EDGE_SHARE`), in place of "any voxel";
- a dump of every candidate scoring above 0.1 (`FF3D_DEBUG`), with its voxel count, radius and share at the edge.

`run_ff3d.sh` can also scale the coordinates before inference (`FF3D_SCALE`). `ff3d_sweep.sh` runs the settings.

| Setting (plot) | Cut-off | Edge rule | Instances | Trees in the core | Same as a FAIB top |
|---|---|---|---|---|---|
| As released (p4) | 0.4 | any voxel at the edge | 0 | 0 | 0 of 54 |
| Lower cut-off (p4) | 0.2 | any voxel at the edge | 0 | 0 | 0 of 54 |
| Edge rule relaxed (p4) | 0.4 | more than 5% at the edge | 12 | 2 | 2 of 54 |
| Both relaxed (p4) | 0.2 | more than 5% at the edge | 22 | 5 | 5 of 54 |
| Both off (p4) | 0.1 | off | 32 | 7 | 6 of 54 |
| Both off (p2, aspen) | 0.1 | off | 40 | 13 | 8 of 72 |
| Both off (p7, pine) | 0.1 | off | 28 | 5 | 2 of 64 |

With both filters off, p4 has 37,856 candidates scoring above 0.1. The radius holding 95% of a candidate's returns has a median of 14.4 m, and 95% of candidates are wider than 10 m. Each mask fills most of its 16 m cylinder, so about 5% of it always lies in the outer 0.5 m ring, and the released "any voxel at the edge" rule drops every one. Lowering the cut-off alone therefore changes nothing. Removing both filters keeps blobs 20–30 m across, each covering several crowns, which find a few of FAIB's tops by chance. The model is not finding trees and then losing them to a filter; it does not separate trees on this data. Its training data (FOR-instance and its own sets) is ULS and TLS at far higher density. Making it work would mean fine-tuning on labelled ALS trees, which no public BC set provides.

Scaling the coordinates down before inference (`FF3D_SCALE`) was tried on p4, so that trees look smaller and the returns denser, nearer the scans it was trained on. It does not help: the candidates fill the cylinder at every scale. Their median 95% radius is 14.4 m at full scale, 11.0 units at half scale and 10.4 at quarter scale. The model proposes cylinder-sized masks whatever the size of the trees in them.

| Scale (p4, cut-off 0.2, more than 5% at the edge) | Candidates over 0.1 | Highest score | Instances | Trees in the core | Same as a FAIB top |
|---|---|---|---|---|---|
| 1 | – | – | 22 | 5 | 5 of 54 |
| 0.5 | 4,252 | 0.45 | 10 | 2 | 2 of 54 |
| 0.25 | 1,831 | 0.36 | 3 | 0 | 0 of 54 |

At half scale with the released cut-off and edge rule it found no trees either.

## Can R be dropped?

Every R step of `lidr_one.R` has a non-GPL route in Python or Rust. The CHM methods were written twice from their papers, never from lidR's or ForestTools' GPL-3 code:
- `py_trees.py`, in Python: scipy, scikit-image and laspy;
- `rs_trees/`, in Rust: the las crate with laz, spade for the TIN, rstar for nearest tops; all MIT or Apache-2.0.

`lang_bench.sh` ran R, Python and Rust on all eight plots, twice each, on one Colab VM pinned to the same four cores: 288 runs, none failed. `compare_ports.py` (with the prefixes `r_`, `py_` and `rs_`) sets each against R. Medians over the plots; times include start-up and file reading:

| Method | Python: same tops (1 m) | Python: same crowns | Rust: same tops (1 m) | Rust: same crowns | R, s/plot | Python, s/plot | Rust, s/plot |
|---|---|---|---|---|---|---|---|
| FAIB-style local maxima | 0.99 | – | 1.00 | – | 7.4 | 2.7 | 0.68 |
| Dalponte 2016 | 0.99 | 0.96 | 1.00 | 0.96 | 7.9 | 2.8 | 0.68 |
| Silva 2016 | 0.99 | 0.98 | 1.00 | 0.99 | 7.8 | 2.7 | 0.69 |
| ForestTools vwf + mcws, 0.04x | 0.98 | 0.81 | 0.99 | 0.82 | 8.6 | 2.9 | 0.68 |
| ForestTools vwf + mcws, 0.06x | 0.95 | 0.82 | 0.96 | 0.83 | 8.5 | 2.9 | 0.70 |
| ForestTools vwf + mcws, 0.10x | 0.95 | 0.80 | 0.96 | 0.81 | 8.7 | 3.0 | 0.69 |

- **Rust reproduces R exactly where the method is settled.** For FAIB's rule, Dalponte and Silva it finds the same 528 tops on the eight plots, all within 1 m and at the same heights. Python is two tops off: scipy's TIN treats ground returns sharing an x and y differently from lidR's. Rust and Python agree with each other at 0.98–1.00 on tops and 0.99 on crowns, so what remains against R is the method's details, not the language.
- **Whole tile.** 093B097 is about 258 ha. On one core, R takes about 34 minutes, Python 12 and Rust 3. Rust is also the route into the browser, compiled to WebAssembly as `crates/cable-layout` and `crates/heic-decode` are.

- **Height above ground.** lidR's `tin()` is a Delaunay TIN of the ground returns, linear inside it and nearest ground outside. That is scipy's `LinearNDInterpolator` plus a KD-tree; in Rust, `spade` or `delaunator`. PDAL's `filters.hag_delaunay` and WhiteboxTools' height above ground interpolate from nearby ground returns instead, so they are close to `tin()` but not the same.
- **CHM and smoothing.** `p2r` is the highest return per 1 m cell with empty cells 0, and terra's focal mean is a 3 × 3 sum over the cells present. Both are numpy and scipy, and both are exact.
- **Local maxima, Dalponte, Silva.** They are exact to within a cell's tie, so all three are settled.
- **ForestTools.** The variable window must always hold the eight neighbours (ForestTools' documented `minWinNeib = "queen"`); without that it found ten times the tops. A ForestTools crown is 81% the same in Python. The rest is how a flat-topped crown or a watershed tie is broken, which the papers do not specify and only ForestTools' code settles. scikit-image's watershed with 8-connectivity was worse (0.76).
- **Li 2012.** PDAL's BSD-3 `filters.litree` implements it but has no equivalent of lidR's `speed_up`. One 1 ha plot ran for 20 minutes without finishing, where lidR takes 86 s, so it was stopped. A Li 2012 for PGMaps would need its own neighbour search.
- **Not used.** pylasr (lidR's author's port) and PyCrown are GPL-3, and PyCrown has been archived since 2020, so route A leaves both out. rpy2 only calls R. WhiteboxTools' `individual_tree_detection` and `individual_tree_segmentation` (MIT or Apache-2.0, already in the road designer's `whitebox-wasm`) are different methods, not ports.
- **Speed.** On Colab the work after start-up (the ground TIN, the CHM and the method) takes about 1–2.5 s in R and about 2 s in Python; R's other 5–6 s is starting up and loading its packages. Rust does everything, file included, in 0.7 s. No published benchmark of a Python or Rust port against lidR on the same data was found.

## How big the models are

8 December 2026, `model_sizes.sh` on a CPU VM: the released weights each 3D model ran with, opened in
PyTorch. *Parameters* are the learned weights (batch-norm running statistics left out); *weights* is their
size in 32-bit floats. The SCATR-ITS and ForestFormer3D checkpoints also carry the optimizer's state from
training, which inference never reads, so their files are about three times their weights.

| Model | Network | Parameters | Weights | File |
|---|---|---:|---:|---:|
| SCATR-ITS, ALS-XL-20 | superpoint generator (sparse 3D U-Net) | 11.0 M | 44 MB | 136 MB |
| | instance model (sparse 3D U-Net and decoder) | 17.5 M | 70 MB | 253 MB |
| | both | 28.5 M | 114 MB | 389 MB |
| SegmentAnyTreeV2, v2 or v3 | point transformer backbone and heads | 103.2 M | 413 MB | 413 MB |
| ForestFormer3D, epoch 3000 | sparse 3D U-Net and decoder | 17.5 M | 70 MB | 230 MB |

- SegmentAnyTreeV2's v2 and v3 weights are the same network (808 tensors, 103,194,635 parameters); they
  differ only in their values. Its largest tensors are 384 × 384 × 3 × 3 × 3 convolutions in the
  backbone's deepest stage.
- ForestFormer3D and SCATR-ITS's instance model are the same size to within 0.1 % and share their
  largest layers, the same sparse U-Net by its layer names and shapes.
- Size does not set the memory a run needs: SegmentAnyTreeV2, six times the parameters, peaked at
  2.5–3.1 GB of GPU memory against 4.4 GB for SCATR-ITS and 8.7 GB for ForestFormer3D (**Run time and
  memory**). Activations over the points, not weights, fill the GPU.
- The other methods have no trained weights: the CHM, the bare earth, FAIB's rule, ForestTools, lidR's
  methods and Treeiso are algorithms set by a few numbers (a window of 0.04 × height, a 5 m floor).

## Run time and memory

One job per plot (1 ha processing square), measured from outside: wall time includes start-up, file reading and the model's own preparation. *Method's own s* is the time the script measured round the method itself (ground normalisation and CHM included for the R methods; data preparation and inference for the models), without interpreter start-up and file reading. *Tile* scales the wall time per million returns to the whole tile, single process, no tiling overhead. Medians over the plots that finished.

| Method | Plots ok | Wall s per plot (1 ha) | Method's own s | s / M returns | Peak RAM MB | Peak GPU MB | Tile (h) |
|---|---|---|---|---|---|---|---|
| FAIB rule on FAIB's CHM (control) | 8/8 | 0.7 | 0.1 | 1.2 | 114 | – | 0.0 |
| FAIB rule on FAIB's CHM, no smoothing | 8/8 | 0.7 | 0.1 | 1.2 | 114 | – | 0.0 |
| FAIB-style local maxima (our CHM) | 8/8 | 7.6 | 0.9 | 12.6 | 446 | – | 0.4 |
| lidR Dalponte 2016 | 8/8 | 8.1 | 1.5 | 13.5 | 503 | – | 0.5 |
| lidR Silva 2016 | 8/8 | 8.0 | 1.4 | 13.4 | 479 | – | 0.5 |
| lidR Li 2012 (points) | 8/8 | 93.0 | 86.4 | 154.7 | 476 | – | 5.4 |
| ForestTools vwf+mcws, 0.04x+0.5 | 8/8 | 8.9 | 2.3 | 15.0 | 614 | – | 0.5 |
| ForestTools vwf+mcws, 0.06x+0.5 | 8/8 | 8.8 | 2.1 | 14.6 | 602 | – | 0.5 |
| ForestTools vwf+mcws, 0.10x+0.5 | 8/8 | 8.9 | 2.4 | 15.2 | 618 | – | 0.5 |
| Treeiso (cut-pursuit, TLS defaults) | 8/8 | 106.2 | 103.9 | 175.4 | 8,485 | – | 6.2 |
| SCATR-ITS, ALS-XL-20 weights | 8/8 | 55.3 | 50.8 | 92.7 | 3,911 | 4,378 | 3.3 |
| SegmentAnyTreeV2, v3 weights | 8/8 | 226.9 | 224.6 | 380.0 | 2,557 | 2,466 | 13.4 |
| SegmentAnyTreeV2, v2 weights | 8/8 | 222.3 | 220.1 | 372.4 | 2,634 | 3,056 | 13.1 |
| ForestFormer3D, released weights | 8/8 | 503.4 | 492.2 | 841.8 | 4,464 | 8,750 | 29.6 |

## Agreement with FAIB's treetops

One-to-one matches within 3 m between each method's trees (top at or above 5 m in the core) and FAIB's eVRI treetops. This is agreement with FAIB's CHM product, not accuracy: FAIB's treetops cannot see trees under the canopy, so a method that finds them is counted as wrong here. Pooled over all plots.

| Method | FAIB tops | Method trees | Matched | Precision | Recall | F1 | Height bias m | Height MAE m |
|---|---|---|---|---|---|---|---|---|
| FAIB rule on FAIB's CHM (control) | 540 | 531 | 531 | 1.00 | 0.98 | 0.99 | 0.00 | 0.00 |
| FAIB rule on FAIB's CHM, no smoothing | 540 | 1141 | 530 | 0.46 | 0.98 | 0.63 | 0.34 | 0.34 |
| FAIB-style local maxima (our CHM) | 540 | 528 | 475 | 0.90 | 0.88 | 0.89 | -0.01 | 0.28 |
| lidR Dalponte 2016 | 540 | 520 | 419 | 0.81 | 0.78 | 0.79 | 0.36 | 0.43 |
| lidR Silva 2016 | 540 | 525 | 403 | 0.77 | 0.75 | 0.76 | 0.36 | 0.43 |
| lidR Li 2012 (points) | 540 | 1190 | 521 | 0.44 | 0.96 | 0.60 | 0.36 | 0.39 |
| ForestTools vwf+mcws, 0.04x+0.5 | 540 | 1135 | 529 | 0.47 | 0.98 | 0.63 | 0.37 | 0.38 |
| ForestTools vwf+mcws, 0.06x+0.5 | 540 | 1050 | 520 | 0.50 | 0.96 | 0.65 | 0.37 | 0.39 |
| ForestTools vwf+mcws, 0.10x+0.5 | 540 | 922 | 500 | 0.54 | 0.93 | 0.68 | 0.39 | 0.40 |
| Treeiso (cut-pursuit, TLS defaults) | 540 | 468 | 313 | 0.67 | 0.58 | 0.62 | -0.10 | 0.81 |
| SCATR-ITS, ALS-XL-20 weights | 540 | 1930 | 535 | 0.28 | 0.99 | 0.43 | -0.07 | 0.75 |
| SegmentAnyTreeV2, v3 weights | 540 | 1862 | 533 | 0.29 | 0.99 | 0.44 | -0.02 | 0.72 |
| SegmentAnyTreeV2, v2 weights | 540 | 1403 | 533 | 0.38 | 0.99 | 0.55 | 0.04 | 0.70 |
| ForestFormer3D, released weights | 540 | 0 | 0 | 0.00 | 0.00 | 0.00 | – | – |

## Stand figures beside VRI and FAIB's enhanced inventory

Per plot core (0.36 ha). VRI is the rank-1 polygon holding the core, projected to 2025; FAIB eVRI is the 20 m metrics (chm_p95, treetops per ha from TTall) over the core's nine cells. Methods' volume uses Jucker crown-to-DBH and Nigh's interior equations with the polygon's leading species, as the inventory page does. Stems are trees with tops at or above 5 m.

### p1: deciduous, low (p95 10.7 m)

VRI: AT 80%, SX 20%, age 122, height 27 m, 595 stems/ha, 232 m³/ha (12.5 cm+), crown closure 65%, reference year 2013.  
FAIB eVRI: p95 10.7 m, 144 treetops/ha (TTall), 50 treetops in the core (139/ha), top height 13.7 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 595 | 27.0 | 232 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 139 | 13.7 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 131 | 13.7 | – | – | 0.97 |
| FAIB rule on FAIB's CHM, no smoothing | 278 | 15.3 | – | – | 0.65 |
| FAIB-style local maxima (our CHM) | 136 | 13.9 | – | – | 0.87 |
| lidR Dalponte 2016 | 133 | 14.3 | 21 | 24 | 0.86 |
| lidR Silva 2016 | 136 | 14.6 | 26 | 30 | 0.81 |
| lidR Li 2012 (points) | 311 | 15.2 | 28 | 34 | 0.62 |
| ForestTools vwf+mcws, 0.04x+0.5 | 278 | 15.3 | 22 | 27 | 0.67 |
| ForestTools vwf+mcws, 0.06x+0.5 | 275 | 15.1 | 22 | 28 | 0.67 |
| ForestTools vwf+mcws, 0.10x+0.5 | 258 | 14.6 | 20 | 25 | 0.70 |
| Treeiso (cut-pursuit, TLS defaults) | 167 | 13.8 | 23 | 27 | 0.84 |
| SCATR-ITS, ALS-XL-20 weights | 433 | 15.3 | 12 | 19 | 0.48 |
| SegmentAnyTreeV2, v3 weights | 403 | 15.2 | 11 | 18 | 0.51 |
| SegmentAnyTreeV2, v2 weights | 281 | 15.0 | 15 | 20 | 0.66 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p2: deciduous, mid (p95 19.7 m)

VRI: AT 70%, FDI 20%, age 122, height 29 m, 465 stems/ha, 216 m³/ha (12.5 cm+), crown closure 55%, reference year 2013.  
FAIB eVRI: p95 19.7 m, 200 treetops/ha (TTall), 72 treetops in the core (200/ha), top height 21.7 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 465 | 29.0 | 216 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 200 | 21.7 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 200 | 21.7 | – | – | 1.00 |
| FAIB rule on FAIB's CHM, no smoothing | 383 | 22.4 | – | – | 0.68 |
| FAIB-style local maxima (our CHM) | 203 | 21.7 | – | – | 0.87 |
| lidR Dalponte 2016 | 194 | 22.2 | 116 | 123 | 0.72 |
| lidR Silva 2016 | 200 | 22.3 | 123 | 131 | 0.69 |
| lidR Li 2012 (points) | 353 | 22.3 | 151 | 164 | 0.69 |
| ForestTools vwf+mcws, 0.04x+0.5 | 408 | 22.9 | 123 | 134 | 0.65 |
| ForestTools vwf+mcws, 0.06x+0.5 | 350 | 22.6 | 119 | 129 | 0.68 |
| ForestTools vwf+mcws, 0.10x+0.5 | 281 | 22.0 | 120 | 128 | 0.74 |
| Treeiso (cut-pursuit, TLS defaults) | 111 | 18.6 | 95 | 101 | 0.50 |
| SCATR-ITS, ALS-XL-20 weights | 656 | 22.3 | 88 | 101 | 0.46 |
| SegmentAnyTreeV2, v3 weights | 725 | 22.3 | 83 | 99 | 0.43 |
| SegmentAnyTreeV2, v2 weights | 592 | 22.3 | 87 | 101 | 0.49 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p3: deciduous, tall (p95 22.6 m)

VRI: AT 70%, FDI 20%, age 122, height 29 m, 465 stems/ha, 216 m³/ha (12.5 cm+), crown closure 55%, reference year 2013.  
FAIB eVRI: p95 22.6 m, 197 treetops/ha (TTall), 71 treetops in the core (197/ha), top height 25.3 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 465 | 29.0 | 216 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 197 | 25.3 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 197 | 25.3 | – | – | 1.00 |
| FAIB rule on FAIB's CHM, no smoothing | 383 | 26.1 | – | – | 0.64 |
| FAIB-style local maxima (our CHM) | 186 | 25.3 | – | – | 0.96 |
| lidR Dalponte 2016 | 183 | 25.5 | 189 | 197 | 0.83 |
| lidR Silva 2016 | 183 | 25.5 | 196 | 205 | 0.83 |
| lidR Li 2012 (points) | 325 | 26.0 | 258 | 271 | 0.68 |
| ForestTools vwf+mcws, 0.04x+0.5 | 372 | 25.9 | 214 | 225 | 0.64 |
| ForestTools vwf+mcws, 0.06x+0.5 | 308 | 25.8 | 211 | 221 | 0.71 |
| ForestTools vwf+mcws, 0.10x+0.5 | 225 | 25.1 | 205 | 214 | 0.75 |
| Treeiso (cut-pursuit, TLS defaults) | 172 | 25.0 | 196 | 206 | 0.65 |
| SCATR-ITS, ALS-XL-20 weights | 633 | 26.0 | 172 | 184 | 0.46 |
| SegmentAnyTreeV2, v3 weights | 631 | 26.1 | 165 | 178 | 0.46 |
| SegmentAnyTreeV2, v2 weights | 539 | 26.1 | 171 | 184 | 0.53 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p4: douglas-fir, mid (p95 21.0 m)

VRI: FDI 75%, AT 20%, age 102, height 30.2 m, 281 stems/ha, 180 m³/ha (12.5 cm+), crown closure 25%, reference year 2013.  
FAIB eVRI: p95 21.0 m, 150 treetops/ha (TTall), 54 treetops in the core (150/ha), top height 20.6 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 281 | 30.2 | 180 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 150 | 20.6 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 139 | 20.6 | – | – | 0.96 |
| FAIB rule on FAIB's CHM, no smoothing | 311 | 24.6 | – | – | 0.63 |
| FAIB-style local maxima (our CHM) | 144 | 21.4 | – | – | 0.89 |
| lidR Dalponte 2016 | 136 | 20.9 | 95 | 99 | 0.72 |
| lidR Silva 2016 | 142 | 21.7 | 106 | 110 | 0.67 |
| lidR Li 2012 (points) | 322 | 23.6 | 146 | 154 | 0.61 |
| ForestTools vwf+mcws, 0.04x+0.5 | 306 | 24.7 | 110 | 117 | 0.63 |
| ForestTools vwf+mcws, 0.06x+0.5 | 281 | 23.7 | 108 | 114 | 0.67 |
| ForestTools vwf+mcws, 0.10x+0.5 | 236 | 21.3 | 108 | 114 | 0.75 |
| Treeiso (cut-pursuit, TLS defaults) | 75 | 20.5 | 132 | 136 | 0.49 |
| SCATR-ITS, ALS-XL-20 weights | 486 | 24.1 | 92 | 102 | 0.46 |
| SegmentAnyTreeV2, v3 weights | 450 | 24.0 | 86 | 95 | 0.49 |
| SegmentAnyTreeV2, v2 weights | 353 | 24.0 | 91 | 98 | 0.59 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p5: douglas-fir, tall (p95 22.4 m)

VRI: FDI 60%, PLI 20%, age 136, height 22 m, 565 stems/ha, 122 m³/ha (12.5 cm+), crown closure 20%, reference year 2014.  
FAIB eVRI: p95 22.4 m, 139 treetops/ha (TTall), 50 treetops in the core (139/ha), top height 23.2 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 565 | 22.0 | 122 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 139 | 23.2 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 139 | 23.2 | – | – | 1.00 |
| FAIB rule on FAIB's CHM, no smoothing | 292 | 25.3 | – | – | 0.65 |
| FAIB-style local maxima (our CHM) | 147 | 23.0 | – | – | 0.89 |
| lidR Dalponte 2016 | 147 | 23.5 | 99 | 104 | 0.80 |
| lidR Silva 2016 | 147 | 24.1 | 110 | 115 | 0.78 |
| lidR Li 2012 (points) | 264 | 24.3 | 136 | 143 | 0.68 |
| ForestTools vwf+mcws, 0.04x+0.5 | 300 | 24.8 | 119 | 126 | 0.63 |
| ForestTools vwf+mcws, 0.06x+0.5 | 247 | 23.9 | 104 | 110 | 0.68 |
| ForestTools vwf+mcws, 0.10x+0.5 | 214 | 22.5 | 124 | 130 | 0.69 |
| Treeiso (cut-pursuit, TLS defaults) | 181 | 22.6 | 103 | 108 | 0.71 |
| SCATR-ITS, ALS-XL-20 weights | 386 | 24.6 | 90 | 96 | 0.53 |
| SegmentAnyTreeV2, v3 weights | 422 | 25.1 | 89 | 96 | 0.49 |
| SegmentAnyTreeV2, v2 weights | 325 | 24.9 | 90 | 97 | 0.60 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p6: pine, low (p95 9.8 m)

VRI: PLI 40%, SX 20%, age 23, height 8.8 m, 513 stems/ha, 3 m³/ha (12.5 cm+), crown closure 65%, reference year 2015.  
FAIB eVRI: p95 9.8 m, 311 treetops/ha (TTall), 112 treetops in the core (311/ha), top height 11.9 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 513 | 8.8 | 3 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 311 | 11.9 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 311 | 11.9 | – | – | 1.00 |
| FAIB rule on FAIB's CHM, no smoothing | 658 | 12.4 | – | – | 0.64 |
| FAIB-style local maxima (our CHM) | 283 | 11.8 | – | – | 0.88 |
| lidR Dalponte 2016 | 292 | 12.2 | 39 | 42 | 0.86 |
| lidR Silva 2016 | 294 | 12.5 | 40 | 44 | 0.83 |
| lidR Li 2012 (points) | 822 | 12.5 | 29 | 50 | 0.55 |
| ForestTools vwf+mcws, 0.04x+0.5 | 683 | 12.5 | 23 | 44 | 0.63 |
| ForestTools vwf+mcws, 0.06x+0.5 | 683 | 12.5 | 23 | 44 | 0.63 |
| ForestTools vwf+mcws, 0.10x+0.5 | 644 | 12.4 | 25 | 43 | 0.65 |
| Treeiso (cut-pursuit, TLS defaults) | 186 | 12.0 | 46 | 49 | 0.64 |
| SCATR-ITS, ALS-XL-20 weights | 1,056 | 12.5 | 9 | 36 | 0.46 |
| SegmentAnyTreeV2, v3 weights | 861 | 12.5 | 10 | 34 | 0.52 |
| SegmentAnyTreeV2, v2 weights | 661 | 12.5 | 19 | 36 | 0.63 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p7: pine, mid (p95 17.0 m)

VRI: PLI 40%, SX 20%, age 23, height 8.8 m, 513 stems/ha, 3 m³/ha (12.5 cm+), crown closure 65%, reference year 2015.  
FAIB eVRI: p95 17.0 m, 181 treetops/ha (TTall), 64 treetops in the core (178/ha), top height 19.2 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 513 | 8.8 | 3 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 178 | 19.2 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 178 | 19.2 | – | – | 1.00 |
| FAIB rule on FAIB's CHM, no smoothing | 422 | 19.9 | – | – | 0.58 |
| FAIB-style local maxima (our CHM) | 186 | 19.5 | – | – | 0.93 |
| lidR Dalponte 2016 | 178 | 19.3 | 82 | 87 | 0.78 |
| lidR Silva 2016 | 175 | 19.3 | 90 | 95 | 0.76 |
| lidR Li 2012 (points) | 450 | 19.5 | 122 | 134 | 0.53 |
| ForestTools vwf+mcws, 0.04x+0.5 | 400 | 19.8 | 90 | 99 | 0.59 |
| ForestTools vwf+mcws, 0.06x+0.5 | 369 | 19.4 | 89 | 98 | 0.61 |
| ForestTools vwf+mcws, 0.10x+0.5 | 350 | 19.4 | 91 | 100 | 0.63 |
| Treeiso (cut-pursuit, TLS defaults) | 203 | 17.2 | 83 | 88 | 0.57 |
| SCATR-ITS, ALS-XL-20 weights | 839 | 19.4 | 57 | 71 | 0.34 |
| SegmentAnyTreeV2, v3 weights | 867 | 19.5 | 53 | 68 | 0.34 |
| SegmentAnyTreeV2, v2 weights | 611 | 19.5 | 58 | 71 | 0.44 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

### p8: pine, tall (p95 24.5 m)

VRI: PLI 40%, SX 20%, age 23, height 8.8 m, 513 stems/ha, 3 m³/ha (12.5 cm+), crown closure 65%, reference year 2015.  
FAIB eVRI: p95 24.5 m, 186 treetops/ha (TTall), 67 treetops in the core (186/ha), top height 23.4 m.

| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |
|---|---|---|---|---|---|
| VRI | 513 | 8.8 | 3 (12.5 cm+) | – | – |
| FAIB eVRI treetops | 186 | 23.4 | – | – | – |
| FAIB rule on FAIB's CHM (control) | 181 | 23.4 | – | – | 0.98 |
| FAIB rule on FAIB's CHM, no smoothing | 442 | 28.1 | – | – | 0.59 |
| FAIB-style local maxima (our CHM) | 181 | 23.6 | – | – | 0.83 |
| lidR Dalponte 2016 | 181 | 23.5 | 161 | 168 | 0.73 |
| lidR Silva 2016 | 181 | 25.9 | 188 | 196 | 0.65 |
| lidR Li 2012 (points) | 458 | 27.3 | 205 | 221 | 0.56 |
| ForestTools vwf+mcws, 0.04x+0.5 | 406 | 27.2 | 156 | 170 | 0.63 |
| ForestTools vwf+mcws, 0.06x+0.5 | 403 | 27.2 | 158 | 172 | 0.63 |
| ForestTools vwf+mcws, 0.10x+0.5 | 353 | 23.0 | 138 | 151 | 0.63 |
| Treeiso (cut-pursuit, TLS defaults) | 206 | 25.1 | 156 | 164 | 0.55 |
| SCATR-ITS, ALS-XL-20 weights | 875 | 27.2 | 124 | 143 | 0.35 |
| SegmentAnyTreeV2, v3 weights | 811 | 27.7 | 125 | 142 | 0.37 |
| SegmentAnyTreeV2, v2 weights | 536 | 27.7 | 131 | 145 | 0.51 |
| ForestFormer3D, released weights | 0 | – | – | – | 0.00 |

