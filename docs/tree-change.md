# Tree change

`/dev/tree-change` shows which trees in South Fort George were gone, new or still standing between the LiDAR surveys of
summer 2019 and July 2024. The idea is [ALTO's](https://www.betterplaces.auckland.ac.nz/), by the Better Places Lab;
the work is our own. For comparing survey points in 3D, see [repeat LiDAR surveys](lidar-change.md).

## How it is worked out

1. Heights above the 2024 bare ground, on a 1 m grid, for both surveys of LidarBC sheet 093g097_1_2_1.
2. Buildings, street lights and bridges are masked with the city's open maps. Roofs it lacks are dropped because
   the laser rarely splits there, and power lines because few returns come from their height.
3. Each top 3 m or higher gets a crown grown out from it. Crowns under 4 m² are dropped.
4. Trees are paired between surveys, one to one. A tree is **gone** or **new** only where most of its crown is missing
   from the other survey. Where canopy still stands and no pair can be made it is **cannot tell**.

## What it shows

|                        | Usual settings | Least |   Most |
| ---------------------- | -------------: | ----: | -----: |
| Standing in both       |          9,099 | 7,136 | 11,292 |
| Gone                   |            863 |   664 |  1,100 |
| New, or grown past 3 m |            762 |   474 |  1,056 |
| Cannot tell            |          3,461 | 2,776 |  4,940 |

Canopy went from 35.5% to 36.3% of 190 ha: 6.4 ha lost and 8.0 ha gained. It is the steadier figure, because it does
not depend on telling one tree from the next. Least and most come from 10 runs with one setting changed.

## How good it is

- **By eye**, on height pictures of 40 picked at random: of those gone 33 were plainly right and 4 wrong, and of those new
  31 and 4. The rest could not be told. Nobody has checked on site.
- **Against the city's park trees**, 551 of 1,480 have a top within 2.5 m. Small, young and crowded trees are missed
  most, and a top is not always over its trunk.
- **The ground agrees** between surveys to 1.2 cm in the middle, and within 12.4 cm for 90% of it.
- Why a tree went, and its species, are not known.

## Tree numbers

Each tree keeps its number when the map is rebuilt. `scripts/trees/numbers/prince-george.json` is the list:
a rebuild matches each tree to it by place and only adds to it. **Do not edit or delete it**, or
visits will point at the wrong trees. Rebuilding this release gives the same 14,185 numbers.

The page offers a **Tree visit** form for PGMaps Field. Visits are added and read as [sidewalk ones
are](sidewalks.md#visits), into `scripts/trees/visits/prince-george.json`, and an accepted one shows on its tree.

## Rebuilding, and the rest of the city

Needs Python with numpy, scipy, laspy[lazrs] and rasterio; `PYTHON` can point to it.

```bash
npm run trees:build -- south-fort-george
```

An area is one file in `scripts/trees/areas/`. This one is a single LidarBC sheet. The whole city is roughly 250 sheets
and 110 GB of downloads, and has to be matched across sheet edges, so it is not built here.
