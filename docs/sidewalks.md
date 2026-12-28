# Sidewalks

`/dev/sidewalks` shows where Prince George's sidewalks and walkways are too steep or too narrow, for a manual
wheelchair, a power chair or scooter, and a pram, walker or cane. It also lists main streets with no
sidewalk, and bus stops without one. The idea is [MATE's](https://www.betterplaces.auckland.ac.nz/), by the Better
Places Lab; the work is our own.

## How it is worked out

- **Paths** are the city's sidewalks and walkways, with their recorded width and surface.
- **Slope** is measured: the ground from 51 LidarBC 2024 sheets, a metre apart along each path. A place
  is as steep as the steepest 12 m over it, so a short bump does not count.
- **Main streets with no sidewalk** are arterials and collectors with nothing alongside, where at least 100 people live
  within 400 m.
- **Kerbs** are from OpenStreetMap, and from accepted visits.

| Traveller            | Harder from             | A barrier from        | Where the limits come from                                                                                     |
| -------------------- | ----------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Manual wheelchair    | 5%, or under 1.5 m wide | 8.33%, or under 1.2 m | [PROWAG](https://www.access-board.gov/prowag/technical.html), the US rules, for the first; MATE for the second |
| Power chair, scooter | 8.33%, under 1.5 m      | 12.5%, under 1.2 m    | Published widths; slopes assumed                                                                               |
| Pram, walker, cane   | 5%, under 1.2 m         | 12.5%, under 0.9 m    | Assumed                                                                                                        |

No Canadian figures were found to use in their place.

## What Prince George shows

Of 222.8 km of paths:

| Traveller            | Barrier       | Harder  | Not known | Clear    |
| -------------------- | ------------- | ------- | --------- | -------- |
| Manual wheelchair    | 12.8 km, 5.7% | 25.2 km | 4.1 km    | 180.7 km |
| Power chair, scooter | 9.3 km, 4.2%  | 7.5 km  | 4.2 km    | 201.9 km |
| Pram, walker, cane   | 1.4 km, 0.6%  | 32.4 km | 5.1 km    | 184.0 km |

- **37.4 km of main streets have no sidewalk**, of 166.7 km where people live. The longest are North Nechako Road (4.0 km),
  Foothills Boulevard North (2.7 km) and Ridgeview Drive (1.8 km).
- **138 bus stops** have no sidewalk beside them.
- **Kerbs are almost unknown**: recorded at 5 of 388 crossings.

## Limits

- **"Clear" is slope and width only.** Kerb ramps, steps, cracks, slope across the path, poles, snow and
  ice are not in it.
- **Steps are mostly not mapped.** The page can show the 12 flights on OpenStreetMap. They are not in the verdicts.
- **Slope across the path is not worked out.** It takes a height every few centimetres. The ground here is every metre,
  and the lines are a metre or two off.
- **The city's lines can be a metre or two off.** Moved 2 m to either side, 107 and 132 of the 152 paths steeper than
  8.33% still are, and 49 and 112 others become so. Visit a place before acting on it.
- **Not measured**: 2.8 km on bridges, 0.7 km where the ground has gaps, and 0.4 km steeper than 20%, which is likely
  steps or a bank beside the path.

## Rebuilding

```bash
npm run sidewalks:build -- prince-george
```

About a minute, plus downloads the first time. `scripts/sidewalks/cities/` holds one file per city: another needs
its sidewalks with widths, its streets, and LidarBC ground.

## Visits

The page offers a **Kerb and sidewalk visit** form for PGMaps Field. To add what people bring back:

1. Export the notes from Field as GeoJSON.
2. On `/dev/visits`, open that file and the list so far, `scripts/sidewalks/visits/prince-george.json`.
3. Read each new visit on the map, accept or reject it, and say why. The page keeps nothing, so save the list when done.
4. Put the saved list back in its place and rebuild. Only accepted visits reach the map.

Nothing is taken off the list; a mistake is corrected by a later visit. Tree visits work the same way, with their own
list. `npm run visits:add` adds a file to a list without the page.
