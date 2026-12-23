---
name: pgmaps-tree-health
description: Find dead or dying trees and stands, and tell conifers from broadleaves or name species, round Prince George from the City's 7.5 cm photos, leaf-off LiDAR and Sentinel-2. Use when someone asks which trees are dead, beetle-killed or stressed, how dead a tree is, which species or tree types can be told apart, which model or satellite to try for either, or to score such a method against field plots or City trees.
---

# Dead trees and species round Prince George

Read [the decision record](../../../docs/research/prince-george-tree-health-and-species-2026-12-22.md) first: it has the current best option for each question, why, and what was already tried. The scripts, their order and their traps are in [the scripts README](../../../scripts/lidar/tree-health-species/README.md). For treetops, crowns and the citywide atlas use `pgmaps-lidar-trees`.

## Choose the method

| Asked for | Use | Say with the answer |
| --- | --- | --- |
| Stands with many dead trees | `city/find_dry_tiles.py`: Sentinel-2 summer NDMI under 0.35 | The cut-off was picked on 31 plots. It can't point at single trees |
| Single dead trees, inside the City | DTE-aerial on 2020, then 2023: `city/city_dead_trees.py`, then `city/city_dead_patches.py`. 54 tiles are done: ask for them before rerunning | By eye, 76% of 2020 patches and 89% of 2023 patches are mostly dead trees. It finds about half of the dead area. Not checked in the field |
| Single dead trees, outside the City | LiDAR brightness within one flight, as a hint | Near Prince George 31 of 40 matched dead trees were caught. On photo plots, mostly in Kispiox, only 4 of 16 |
| Conifer or broadleaf, inside the City | The citywide run on the October 2023 LiDAR: `city/city_crowns.py`, then `city/city_conifers.py`. Ask for the finished map before rerunning it | 90% on forest crowns judged from photos, 96% on park and street trees. Call 30-70% "unsure". Dead conifers and larch often read as broadleaf |
| Conifer or broadleaf, elsewhere | `plots/conifer_broadleaf.py`: LiDAR with Sentinel-2 | 96% on forest plots. Label anything under 70% confidence "unsure" |
| Exact species | Spruce, birch or aspen/poplar inside the City only | In forest plots it barely beats always saying spruce |
| Spruce or subalpine fir | Answer "spruce or fir" | Nothing tested separates them |
| How dead a tree is | Live, dead or unsure | No ready-made model grades it |

Prefer ready-made models. The owner doesn't want to train one unless nothing else will do, so say plainly when an option needs training.

## Order of work

1. Settle the area, and whether it is inside the City's tiles. `city/get_inventory.py` fetches the tile index.
2. Set `TREE_WORK` to a folder outside the checkout. The scripts refuse one inside it.
3. Start with one or two tiles. A tile's photo is about 350 MB zipped for each year.
4. Line the photos up with the LiDAR using `city/align_photos.py` before reading any crown. They can be 7 m apart.
5. Run the method, then look at the crowns it flagged. A believable percentage has come from a wrong setup before.
6. Score it as below, and report the count, the baseline and what was not measured.

## Traps

- **Season first.** Never look for dead trees on the May 2026 photos: bare broadleaves look dead. Never judge conifer or broadleaf by brightness on the September 2018 LiDAR: the leaves are on.
- **Match at 2 m on lined-up plots.** Always run the same score with the stem map turned to a wrong angle. At 3 m, chance alone matched 35% of trees.
- **Hold out whole places**: tiles in the City, 10 km areas for plots. Random splits scored 68% where held-out areas scored 48%.
- **Always give the baseline**: what always guessing the commonest answer would score.
- **Judge blind.** `city/make_blind_sheets.py` hides every score, and includes random crowns so that misses can be seen. Write the labels before scoring.
- **Compare brightness only within one flight**, and for a whole tile against its bare ground, not its typical tree.
- **Never quote street-tree accuracy for forest.** 97% on City trees was 84% on random forest crowns.
- **A crown called dead has no reliable type.** On dry tiles 47% of them read as broadleaf, some truly so. Say its conifer or broadleaf label is unknown.
- **Check outlines and points separately.** Points measure area and misses, and count the shadow just inside an outline as wrong. Whole patches, mixed with decoys, say whether a flag leads to a dead tree.
- **Less dead area in 2023 is not recovery.** Trees fall, and the model marks less on those photos.
- **A City download can be cut short at the source.** Two 2023 photo tiles are. Leave the year blank, never zero.
- **Citywide crowns are not trees.** Large trees split into pieces. Report crown area.
- **Inventory points often miss the crown**, and hold planted city trees. They say little about natural forest.
- **A provincial photo can be blank.** Look before scoring.

## Keep out of the repository

- Photos, point clouds, weights, plot records, tree tables and any per-tree result.
- `city-session.txt`, the City folder's session cookie. Never print it.
- Any map made from the City photos or LiDAR, until the City states a licence.

SCATR's weights are non-commercial, so use SegmentAnyTreeV2 where that matters. DTE-aerial needs attribution (CC BY 4.0). Never copy code from GPL tools such as lmfor: run them.

## When something new is learned

Update the decision table and its reason in the decision record, and this file's table if the choice changed. Record what failed too, with its numbers. If a figure turns out too high, correct it where it was first written.
