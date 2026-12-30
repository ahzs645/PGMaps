# Dead trees and species round Prince George

Scripts from the December 2026 tests of live or dead trees and tree species, using only free data and ready-made
models. Nothing here is installed with the app, and none of the results are shown in it.

[Which option to use, why, and everything tried](../../../docs/research/prince-george-tree-health-and-species-2026-12-22.md) · [Agent skill](../../../.agents/skills/pgmaps-tree-health/SKILL.md)

**What held up**

| Question | Use | Result |
|---|---|---|
| Which stands have many dead trees? | Sentinel-2 shortwave infrared (NDMI), `find_dry_tiles.py` | Under 0.35 flagged 13 of 31 field plots; 11 of them had at least 25% dead wood, of 12 such plots. The cut-off was picked on those plots. |
| Which single trees are dead? | DTE-aerial on the City's 2020 or 2023 photos, `city_dead_trees.py` | On 54 whole tiles, 76% of the 2020 patches it marks are mostly dead trees and 89% of the 2023 ones. It finds about half of the dead area (54%, 95% range 37% to 83%). Judged from the photos, not in the field. |
| Conifer or broadleaf? | City LiDAR flown leaf-off, 28 October 2023, `species_score.py` | Run over the whole city with `city_conifers.py`: 90% right on random forest crowns judged from photos, 96% on park and street trees. In a smaller test on street trees, leaf-off got 97% and summer LiDAR 91%. |

**What didn't:** the May 2026 photos for dead trees (bare broadleaves look dead: 12 of 25 flagged crowns were), a published
green-share colour rule, DeepForest's alive/dead model on 15 cm photos, NISAR radar for dead trees, and spruce versus
subalpine fir with anything tried.

## Setup

Use a work folder outside the checkout. The scripts stop if it is inside.

```bash
python -m pip install -r scripts/lidar/tree-health-species/requirements.txt
export TREE_WORK=/path/to/work
cd scripts/lidar/tree-health-species/city
```

Everything runs on a CPU. Model weights are downloaded once and checked against the version tested here.

## City: dead trees

```bash
python get_inventory.py                                  # tile index and tree inventory
python find_dry_tiles.py CA_Forest_Tree_Species_2022.tif # optional: which forest tiles look dry
python get_forest_windows.py 506759729 510559886         # middle 300 m of each tile, 2 photo and 2 LiDAR years
python outline_crowns.py 506759729 510559886
python align_photos.py 506759729 510559886
python crown_brightness.py 506759729 510559886
python find_dead_trees.py 506759729 2020                 # several minutes and ~5 GB of memory a year; one at a time
python make_blind_sheets.py 506759729 --photos 2020      # then judge by eye, and
python score_blind_labels.py
```

Whole tiles rather than the middle 300 m. Run on the 47 driest forest tiles and 7 others; needs the citywide crowns below:

```bash
python city_dead_trees.py 506759729      # both years, about 3-4 minutes and ~8 GB of memory a tile; restart it freely
python city_dead_patches.py              # dead patches, with the conifer score of the crown under each
python city_dead_check.py sheets         # random points to judge by eye, then: city_dead_check.py score
python city_dead_check.py outlines       # whole patches and decoys, then: city_dead_check.py score-outlines
```

## City: species

```bash
python get_labelled_trees.py 517259729 516559736 517259736   # all 7 dates; ten tiles are ~4 GB
python species_features.py 517259729 516559736 517259736
python species_score.py
```

The tests used tiles 517259729, 516559736, 517259736, 515059706, 515759714, 515759706, 518059736, 513559744 and 514259744.

## City: conifer or broadleaf, every tree

```bash
python get_inventory.py
python city_crowns.py all          # 138 GB downloaded a tile at a time, 1,074 tiles, about 3 hours on 4 cores
python city_crowns.py seams        # crowns across tile edges; run once every tile is there
python make_map_check_sheets.py TILE...   # optional: judge random crowns by eye, then write mapcheck/labels.txt
python city_conifers.py score      # held-out accuracy only
python city_conifers.py map        # citywide/map: a score for every crown, and two 10 m rasters
```

`all` picks up where it stopped and retries tiles that failed. Allow 3 GB of memory for each of the 4 workers and 13 GB of
disk for the crowns and edge strips; the LiDAR itself isn't kept. Only crowns at least 6 m tall are included, and large trees split
into several, so report crown area rather than counts.

## Field plots and satellites (`plots/`)

These start from the folder [`tree-benchmark`](../tree-benchmark/README.md)'s `gt_prepare.py` makes, with `field/` and
`plots/`. Add `labels/SITE.npz` (`labels`: one SCATR tree number per point) and, for `line_up_plots.py`, `tops/SITE.csv` (`x,y,h`
from any simple treetop detector, to compare with). Set `TREE_WORK` to that folder.

| Script | Does |
|---|---|
| `plot_visits.py FILE` | Each plot's stems, dead ones included, from FAIB's `faib_tree_detail.csv` |
| `line_up_plots.py` | Shifts stem maps on to the canopy, confirms them against 11 wrong angles, rescores tree finding, writes the species rows |
| `dead_trees_in_lidar.py`, `dead_brightness_rule.py` | Live or dead from LiDAR brightness, with a wrong-angle control |
| `sentinel_chips.py`, `stand_dead_v_wavelength.py` | Seasonal Sentinel-2 at each plot; each band against the dead share |
| `vri_at_plots.py`, `conifer_broadleaf.py`, `conifer_broadleaf_report.py` | Conifer or broadleaf and six-species tests, 10 km areas held out |
| `plot_photos.py` | Provincial 15 cm photo round each plot |
| `nisar_windows.py` | Small windows of NISAR L-band radar without downloading the files (needs a NASA Earthdata login) |

`matching.py`, `tree_features.py`, `stand_table.py`, `tree_table.py` and `satellite_features.py` are shared parts.

## Things that cost time

- **Match at 2 m, on lined-up plots, with a wrong-angle control.** In these dense stands a stem map turned to a wrong
  angle still "matched" 35% of trees at 3 m, against 40% in its true position.
- **Hold out whole places.** Random splits of the same species data scored 68%; held-out areas, 48%.
- **City photos sit up to 7 m off the LiDAR**, differently in each part of a tile. Inventory points often miss the crown.
- **Season decides.** LiDAR dates are 6 Sep 2018 (leaf-on), 28 Oct 2023 and 5-6 May 2026 (leaf-off). The 2020 photos are
  summer, 2018 autumn colour, 2023 still green (date unknown), 2026 before leaf-out.
- **LiDAR brightness only compares within one flight.** Use it relative to the plot's typical tree or,
  for a whole City tile, its bare ground: the typical tree misleads where every tree is a conifer.
- **Street trees flatter a forest map.** Trained and scored on the City inventory alone, conifer or broadleaf looked 97% right;
  on random forest crowns the same method got 84%. Judge forest crowns before trusting a forest figure.
- **Power lines pass for trees.** 30-50% of their points are unclassified in the City's files, against under 5% for trees.
- **Provincial photo index:** it lists some plots whose picture is blank. Look before scoring.

## City files

The photos and LiDAR are in the City's public folder. Opening the share link sets a cookie the file addresses need; there is
no login. `common.py` does this and keeps the cookie in the work folder: don't commit it.

- Photos, 7.5 cm, red, green, blue and near infrared: 2018, 2020, 2023, 2026. LiDAR: 2018, 2023, 2026.
- 1,074 tiles of 750 m, EPSG:26910, in LZMA zips that Info-ZIP's `unzip` refuses. All the LiDAR is 192, 138 and 156 GB.
- The tile index is under the City's open government licence. The photo and LiDAR folder states no licence: ask the City before
  publishing anything made from it.

## Models and licences

| Model | Licence |
|---|---|
| [DTE-aerial](https://huggingface.co/ayushi3536/DTE-aerial-model) | CC BY 4.0 |
| [TreeMortNet](https://github.com/mickeycampbell/TreeMortNet) | MIT |
| SCATR, used for the plots' `labels/` | Weights non-commercial |

No weights, photos, point clouds, field data or results belong in this folder.
