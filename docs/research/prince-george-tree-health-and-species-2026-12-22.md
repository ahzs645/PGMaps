# Prince George dead trees and species: best options and why

22 December 2026, dead-tree run added 23 December · [Scripts](../../scripts/lidar/tree-health-species/README.md) · [Skill](../../.agents/skills/pgmaps-tree-health/SKILL.md) · [Citywide species run](prince-george-species-2026-12-20.md) · [Treetop trials](prince-george-treetops-2026-12-20.md) · [Method benchmark](lidar-tree-method-benchmark-2026-12-04.md)

This records what was tried for finding trees, telling live from dead and naming species near Prince George, with free data and, where they exist, ready-made models. It says which option to use now, why, and what would change that. Result tables stay outside Git, with the owner's research files.

## Decision

| Question | Use now | Why this one | Main limit |
| --- | --- | --- | --- |
| Where is each tree, over the whole city? | The existing [3 m variable-radius peaks](prince-george-treetops-2026-12-20.md) | Already run for all 4.87 million peaks, on a CPU, in minutes | A peak can be a branch. Trees under others are missed |
| Where is each tree, on a plot or block? | SegmentAnyTreeV2 where the work may be commercial, SCATR otherwise | Level with each other, and well ahead of every canopy-height method | Both find under half of field trees. SCATR's weights are non-commercial |
| Conifer or broadleaf, inside the City? | The City's LiDAR of 28 October 2023 | [Run citywide](#the-citywide-run). 96% right on park and street trees, 90% on random forest crowns | Forest accuracy was judged from photos. Dead conifers and larch often read as broadleaf |
| Conifer or broadleaf, outside the City? | LiDAR with Sentinel-2 | 96.2% right on forest plots, 93.6% from LiDAR alone | Broadleaves found 78% of the time |
| Which stands have many dead trees? | Sentinel-2 summer NDMI under 0.35 | The strongest of the bands tried, and free | The cut-off was picked on the same 31 plots |
| Which single trees are dead, inside the City? | DTE-aerial on the 2020 photos, then 2023 | [Run on 54 tiles](#the-dead-tree-run). By eye, 76% of 2020 patches and 89% of 2023 patches are mostly dead trees, with no training | Finds about half of the dead area. Judged from photos |
| Which single trees are dead, outside the City? | Nothing dependable. LiDAR brightness as a hint | Caught 31 of 40 matched dead trees near Prince George | Only 4 of 16 on photo plots, mostly in Kispiox |
| Species of a single tree? | Only spruce, birch or aspen/poplar, inside the City | 88% right among those and Douglas-fir | In forest plots the best was 58%, against 49% for always saying spruce |
| Spruce or subalpine fir? | Leave as "spruce or fir" | Nothing tested or found separates them | Needs local labels |

**The best next step** is a field visit to tiles 506759706 and 506759729, to flagged and unflagged places alike: every dead-tree figure here rests on photos. The atlas has its own conifer score for every peak, but it comes from a summer canopy surface and recognised only 335 of 533 held-out conifers (63%).

## Why leaf-off LiDAR

The same 1,128 City trees, features and held-out tiles, changing only the flight:

| Flight | Leaves | All LiDAR measures | Shape only |
| --- | --- | ---: | ---: |
| 6 September 2018 | On | 91.2% | 88.9% |
| 28 October 2023 | Off | **97.1%** | 94.7% |
| 5-6 May 2026 | Off | 96.9% | 93.8% |

Always guessing broadleaf gets 72%. Leaf-off gained 5.9 points (95% range 2.9 to 8.1, resampling whole tiles), although the 2018 flight had nearly twice the first returns per square metre. Bare broadleaves let the laser through and reflect less. One cut-off on the share of single returns finds 95% of conifers and 92% of broadleaves.

The citywide run scored 88.1% from canopy height alone, close to the 88.9% here for summer shape. The trees and holdouts differ, so read that as consistent, not as a direct comparison. Larch is left out here: it drops its needles.

## The citywide run

`city_crowns.py` and `city_conifers.py` scored every crown at least 6 m tall in all 1,074 tiles of the October 2023 flight: 59% of crown area is conifer, and 14% of crowns score between 30% and 70% and count as unsure. The map is private until the City states a licence.

| Checked on, whole tiles held out | Crowns | Right | Always guessing the commonest |
| --- | ---: | ---: | ---: |
| City inventory, park and street trees | 1,935 | 96.3% | 75% |
| Forest crowns drawn at random, judged from photos | 128 | **89.8%** (95% range 84.7% to 94.3%, resampling tiles) | 60% |
| The same, at 70% confidence or more (85% of them) | 109 | 93.6% | |

- **The 97.1% above does not carry over to forest.** The same method, trained on City trees alone, scored 84% on the random forest crowns. Measuring brightness against the tile's bare ground instead of its typical tree gave 88%, and adding judged forest crowns from other tiles 90%.
- **The forest check:** 240 crowns from 24 random tiles were judged before scoring. 130 were clearly conifer or broadleaf, of which two had too few returns to score; 88 were unclear, 19 were not trees and 3 were dead. The figure covers crowns a person can tell apart.
- **Independent check:** the conifer share of 50 m squares over half covered by crowns follows spring NDVI from Sentinel-2 (rank correlation 0.83), which the classifier never sees.
- **Dead crowns:** of 59 judged dead, 17 were called conifer, 19 broadleaf and 23 unsure.
- **Power lines** passed for trees. Dropping crowns with 15% or more unclassified points removed 18 of the 19 non-trees and no judged tree. The other was a roof; a flat-top rule didn't catch it and was dropped.
- **It is not a tree count.** 13.7 million crowns came out, against 4.87 million peaks, because the 0.5 m surface splits large trees. Use crown area.
- **Tried and dropped:** Sentinel-2 as an extra measure (no gain), and stands picked by satellite as extra examples (broadleaves fell from 86% to 76-78%).

## Why DTE-aerial

We scored 4,669 crowns at least 10 m tall in two 300 m forest windows: tile 506759729, which looked dry to Sentinel-2, and 510559886, which looked healthy. Then we judged 200 crowns by eye without seeing any score: 58 dead, 72 live conifer, 21 broadleaf and 49 unclear.

| Photos | Model | Flagged, dry window | Flagged, healthy window | Clearly judged flags that were dead |
| --- | --- | ---: | ---: | ---: |
| 2020, summer | **DTE-aerial** | 8.5% | 1.8% | **44 of 45** |
| 2020, summer | TreeMortNet as supplied | 7.6% | 0.04% | 26 of 31 |
| 2020, summer | TreeMortNet, brightness matched | 8.1% | 6.0% | 40 of 51 |
| 2023, leaves on | DTE-aerial | 4.4% | 0.6% | 21 of 21 |
| May 2026, leaves off | DTE-aerial | 16.4% | 4.0% | 12 of 25 |
| May 2026, leaves off | TreeMortNet as supplied | 25.8% | 10.6% | 34 of 50 |

- All 26 clearly judged crowns that DTE-aerial flagged in 2020 and that were also dim in the 2018 LiDAR were dead.
- The May 2026 photos fail because bare broadleaves look dead: DTE-aerial called 57% of them dead, TreeMortNet 76%.
- The published green-share rule from California flagged 81% of the dry window and 27.5% of the healthy one.
- TreeMortNet was set up correctly: on 3,000 of its authors' validation crowns it found 59% of the dead and wrongly flagged 4.7% of the live.
- These are crowns that were clear to judge in two small windows. Whole tiles came out lower: see below.

## The dead-tree run

`city_dead_trees.py` ran DTE-aerial on whole tiles: the 47 driest forest tiles (by the share of canopy with NDMI under 0.35) and 7 comparison tiles. A dead patch is at least 3 m² of touching dead pixels, with canopy at least 10 m tall in the October 2023 LiDAR within 2 m. The map is private until the City states a licence.

| Dead patch area, share of tall crown area | 47 driest | 7 comparison |
| --- | ---: | ---: |
| 2020 photos | 6.9% | 3.0% |
| 2023 photos | 3.6% (45 tiles) | 2.2% |

On the same 45 tiles, 2020 is 6.6%. The driest tiles run from 1.7% to 18%, highest in the south-west. Dryness follows dead share with a rank correlation of 0.64 in 2020 and 0.49 in 2023.

| Judged by eye, weighted to the whole run | 2020 | 2023 |
| --- | ---: | ---: |
| Patches that are mostly dead trees | **76%** (66% to 84%) | **89%** (79% to 97%) |
| Patches at least partly a dead tree | 91% (84% to 97%) | 93% (86% to 99%) |
| Mapped dead area that is dead tree | 62% (52% to 71%) | 66% (52% to 79%) |
| Dead tree area that is mapped | 54% (37% to 83%) | not measured |

- **Two checks.** 310 random points came first. Many of the wrong ones lay on shadow just inside a correct outline, so 180 random outlined patches were added, mixed with 30 decoys. None of the decoys was called mostly dead, one partly. The second check was designed after seeing the first.
- **Not a position error.** Moving the map against the points never improved it on any of 16 tile-years.
- **The miss rate is weak:** it rests on seven missed points.
- **False alarms** are fallen logs in openings and live trees with bare branches showing.
- **Dead crowns by type.** Of 22,566 crowns called dead in 2020 on the driest tiles, the conifer map calls 47% broadleaf, 38% unsure and 15% conifer. That is 5.5% of its broadleaf crowns there, against 1.5% in the comparison tiles. Only 7 of 15 checked 2020 patches under broadleaf crowns were mostly dead trees, against 25 of 29 under conifer crowns, so some are live broadleaves. How many are dead conifers was not measured.
- **No crown underneath** is common (about 40% of 2020 patches) and no worse: 45 of 56 checked were mostly dead trees.
- **Two 2023 photo tiles,** 508259699 and 508259721, are cut short at the source, so they have no 2023 result.

## Why Sentinel-2 for stands

Rank correlation with the share of canopy-size trees that are dead, at 31 Prince George plots and 99 plots elsewhere in BC (within ecological zone):

| Measure | Prince George | Rest of BC |
| --- | ---: | ---: |
| NDMI (shortwave infrared) | -0.78 | -0.45 |
| NBR (shortwave infrared) | -0.77 | -0.46 |
| Red edge | -0.40 | -0.19 |
| NDVI | -0.35 | -0.25 |
| Red over green | 0.36 | 0.35 |
| NISAR L-band radar | about 0 | not tested |

NDMI under 0.35 flagged 13 plots, 11 of them among the 12 with at least 25% dead. The link held after allowing for height, stem count and broadleaf share. NISAR followed tree height (0.52 for HV) and broadleaf share (-0.64 for HH), not dead trees. A 20 m pixel holds many trees.

## Correction to the tree-finding scores

The 4 December benchmark matched trees within 3 m. In stands this dense that gives credit for chance. On 123 further plots, SCATR matched 40% of field trees at 3 m, and a stem map turned to a wrong angle still matched 35%. Plots are now shifted on to the canopy and matched at 2 m:

| Method, 123 plots, 2 m | F1 | F1 at a wrong angle | Recall | Precision |
| --- | ---: | ---: | ---: | ---: |
| SCATR | 0.48 | 0.34 | 0.35 | 0.79 |
| Simple treetop detector | 0.36 | 0.28 | 0.24 | 0.77 |

SCATR still leads, by less. SegmentAnyTreeV2 has not been rescored this way. Joining SCATR and the simple detector added 0.02 at most across BC and nothing near Prince George.

## Species in more detail

**City trees, whole tiles held out.** Of 5,502 inventory points, 1,141 sit on a crown and stood in every year.

| Question | Trees | Commonest answer | LiDAR 2023 | Photos, 4 years | Everything |
| --- | ---: | ---: | ---: | ---: | ---: |
| Conifer or broadleaf | 1,128 | 72% | 97.1% | 92.2% | 97.8% |
| Spruce, birch, aspen/poplar or Douglas-fir | 579 | 50% | 85.8% | 79.4% | 87.9% |
| White or blue spruce | 289 | 52% | 82.4% | 55.4% | 76.1% |
| Seven common groups | 1,099 | 26% | 60.6% | 65.2% | 77.0% |

Of the four groups, spruce was found 94% of the time, birch 91%, aspen/poplar 74% and Douglas-fir 2 of 17. Only one usable fir is in the inventory, so spruce or fir can't be tested there.

**Forest plots, 10 km areas held out.** On 1,117 trees at 25 lined-up plots, conifer or broadleaf scored 93.6% from LiDAR and 96.2% with Sentinel-2, against 87% for always saying conifer. At 90% confidence or more, 99.8% of 625 trees were right. Six local groups scored 56%, or 58% with Sentinel-2. Of 299 firs, 166 were called spruce.

**Existing maps** name the right group for 49% (federal 2022), 44% (VRI) and 38% (BC 2015) of the Prince George plot trees. On spruce or fir they are right 52-58% of the time within 100 km.

## Also tried

| Tried | Result |
| --- | --- |
| LiDAR brightness for dead trees, under 0.8 of the plot's typical tree | Prince George: 31 of 40 matched dead trees caught, 3.5% of live trees flagged, 57% of flags right. The signal vanished at a wrong angle. SCATR matched only 26% of standing dead trees |
| DeepForest alive/dead on provincial 15 cm photos | Called about half of all crowns dead. An 8 m box cut false alarms from 42% to 7%, but that was found on the same photos |
| DTE-aerial on provincial 15 cm photos, 19 plots | Flagged 38 of about 2,800 crowns. 24 were also dim in LiDAR, where about 5 were expected by chance. Field records couldn't settle accuracy |
| Training only on Prince George plots | 53% for six groups, worse than training across BC |
| 124 satellite measures in place of 10 | Lower species accuracy |

## What the research agents found

Six agents searched papers, repositories and catalogues between 21 and 22 December. They ran no models. Several figures come from abstracts, so check a source before relying on it.

**Finding trees.** Nothing downloadable has evidence of beating SCATR or SegmentAnyTreeV2 on ordinary airborne LiDAR. Finding 40-45% of field trees is normal: a [study of Idaho mixed conifer](https://www.mdpi.com/1999-4907/13/1/3) had a mean of 45%.

- [Hidden-stem correction](https://search.r-project.org/CRAN/refmans/lmfor/html/HTest.html) (`HTest` in lmfor, GPL-2: run it, never copy it) cut stem-count error from 49% to 24% on 111 Finnish plots. It corrects the count, not positions. Untested here.
- [ForPT](https://huggingface.co/prs-eth/ForPT) weights are out, with no licence stated. Its cylinder and cut-off match ForestFormer3D's, which found nothing here.
- BC's own treetops are unpublished for sheets 093G and 093J, and use the rule that found 16% of field trees in the December benchmark.
- Training SegmentAnyTreeV2 on our plots is possible, but no study has done it from stem positions alone. It is the last resort.

**Species.** [ForPT](https://huggingface.co/prs-eth/ForPT), [DetailView](https://freidata.uni-freiburg.de/records/xw42t-6mt03) and [NormalView](https://zenodo.org/records/21039101) come ready-made, but none covers all local groups or is proven on LiDAR like ours. A [leaf-off two-cluster split](https://doi.org/10.1080/01431160701736448) reported 96% leaf-off and 85% leaf-on in Bavaria, in line with our result. The [NEON crown model](https://huggingface.co/weecology/cropmodel-tree-species) gets 39% on its own test.

**Dead trees.** No downloadable LiDAR model exists, and nothing grades how dead a tree is. Red (recent) or grey (old) can be told from photo colour. [TreeMort-3T-UNet](https://huggingface.co/aniskhan25/TreeMort-3T-UNet) (MIT, Finland, precision 0.64) and [Cheng 2024](https://doi.org/10.6084/m9.figshare.23723388) (California, no licence stated) are the untested alternatives.

**Other sensors.**

| Source | Finding |
| --- | --- |
| [CanLaD](https://open.canada.ca/data/en/dataset/902801fd-4d9d-4df4-9e95-319e429545cc) insect damage | Free, 30 m, by year. Misses 41% of medium and severe damage. Good for history |
| Pléiades Neo, WorldView | Paid, from about $22.50/km². Dead crowns standing clear of others. Worth it only outside the City |
| [EnMAP](https://geoservice.dlr.de/eoc/ogc/stac/v1/collections/ENMAP_HSI_L2A) hyperspectral | Free, 30 m. 17 scenes nearby, best 21 June 2025. Needs training |
| [Multi-wavelength LiDAR](https://doi.org/10.3390/rs11222614) | 82% against 74.5% for one wavelength in Bavaria. Needs a new flight |
| EMIT, GEDI | No data this far north |
| Sentinel-1, ICESat-2, BIOMASS, PlanetScope, thermal | Too coarse, too sparse or no useful evidence |

No satellite reliably shows beetle attack while needles are green.

## What would change the decision

- A field visit to flagged and unflagged places in tiles 506759706 and 506759729. That gives the first real accuracy and miss rate for dead trees.
- The other 220 forested tiles run for dead trees, about 13 hours on 4 cores.
- A field check of the citywide conifer map in forest. Its 90% rests on photos.
- Mapped spruce and subalpine fir inside the City's photo coverage. That makes the question testable.
- SegmentAnyTreeV2 rescored at 2 m with the wrong-angle control, and joined with SCATR.
- `HTest` on the lined-up plots, for stem counts.
- A stated licence for the City's photo and LiDAR folder. Until then, ask the City before publishing anything made from it.
