# Tree change

`/dev/tree-change` shows how much of Prince George was under trees in the LiDAR surveys of summer 2019 and July 2024, and
which trees near streets and buildings were gone, new or still standing. The idea is
[ALTO's](https://www.betterplaces.auckland.ac.nz/), by the Better Places Lab; the work is our own. For comparing survey
points in 3D, see [repeat LiDAR surveys](lidar-change.md).

## How it is worked out

1. Heights above bare ground, on a 1 m grid, for both surveys of the 175 LidarBC sheets the city touches.
2. Buildings, street lights, bridges and railways are masked with the city's open maps. Roofs, trailers and rail cars that
   are left are dropped because the laser rarely splits there. Power lines are found as long, narrow, level things
   standing clear of what is under them.
3. Each top 3 m or higher gets a crown grown out from it. Crowns under 4 m² are dropped.
4. Canopy is added up by hectare. A hectare belongs to the neighbourhood its middle is in.
5. Trees within 30 m of a street, a building or a tree on the city's list are paired between surveys, one to one, and
   numbered. In deep woods crowns run together, so there only canopy is counted. A tree is **gone** or **new** only where
   most of its crown is missing from the other survey. Where canopy still stands and no pair can be made it is
   **cannot tell**.

## What it shows

|                        | Usual settings |   Least |    Most |
| ---------------------- | -------------: | ------: | ------: |
| Standing in both       |        273,000 | 215,084 | 335,556 |
| Gone                   |         34,993 |  28,217 |  44,514 |
| New, or grown past 3 m |         27,498 |  17,425 |  39,404 |
| Cannot tell            |         98,504 |  81,783 | 138,603 |

Canopy went from 52.5% to 53.8% of 30,453 ha: 1,332 ha lost and 1,731 ha gained. It is the steadier figure, because it
does not depend on telling one tree from the next. Least and most come from 10 runs with one setting changed.

It fell most in Chief Lake (61.3% to 57.9%) and Blackburn (43.0% to 40.8%), and rose most in Southwest (60.6% to 64.3%).
The large losses on the map have the straight edges of cleared blocks. Much of the gain is young growth passing 3 m.

## How good it is

- **By eye**, on height pictures of 40 picked at random: of those gone 36 were plainly right and none wrong, and of those
  new 24 and 3. The rest could not be told. The three wrong were two wires and a parked truck. Nobody has checked on site.
- **"New" is the weaker one.** It takes in brush that was there in 2019 and has since passed 3 m or closed over.
- **Against the city's park trees**, 2,685 of 5,438 have a top within 2.5 m. Small, young and crowded trees are missed
  most, and a top is not always over its trunk.
- **Real trees dropped as roofs**: about 1 in 140, going by the same list.
- **The ground agrees** between surveys to 0.3 cm in the middle, and within 22.1 cm for 90% of it.
- Why a tree went, and its species, are not known.

## Tree numbers

Each tree keeps its number when the map is rebuilt. `scripts/trees/numbers/prince-george/` is the list, one file for
each 4 km square: a rebuild matches each tree to it by place and only adds to it. **Do not edit or delete it**, or
visits will point at the wrong trees. Matching this release to its own list changes none of the 433,995. Of the 14,185
given out in the first release, for South Fort George alone, 1,012 were not found again: by eye mostly power lines, sheds and trailers, and about 3 in 40 were trees.

The page offers a **Tree visit** form for PGMaps Field. Visits are read on `/dev/visits`, as [sidewalk ones
are](sidewalks.md#visits), and kept in `scripts/trees/visits/prince-george.json`. An accepted one shows on its tree.

## In the labs

The [labs](area-measures.md) have canopy in 2024 and 2019, the change, and the share of land that lost and gained trees, for the
hectares [within 400 m of home](area-measures.md#near-home), by census block and dissemination area. Single trees are left out:
their count depends on telling one crown from the next, and canopy does not. The change is in points of canopy, so
−2% means 2 hectares in 100 lost their trees, on balance. The recipe **Few trees, and losing them** uses two of them. `npm run
areas:build -- trees` writes these from the published squares, with no survey to read.

## Rebuilding

Needs Python with numpy, scipy, laspy[lazrs] and rasterio; `PYTHON` can point to it.

```bash
npm run trees:gather -- prince-george
npm run trees:build -- prince-george
```

The first downloads 175 LidarBC sheets twice over, about 115 GB in an hour on 4 processors. It deletes each file once
it is read and goes on where it was if stopped. The second takes about 20 minutes. A city is one file in
`scripts/trees/cities/`. After a change to the method, judge it by eye again with `scripts/trees/sample.py`.
