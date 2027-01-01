# Sidewalks

`/dev/sidewalks` shows where Prince George's sidewalks and walkways are too steep or too narrow, for a manual
wheelchair, a power chair or scooter, and a stroller, walker or cane. It also lists main streets with no
sidewalk, bus stops without one, and what the city's 2017 survey found on foot. The idea is [MATE's](https://www.betterplaces.auckland.ac.nz/), by the Better
Places Lab; the work is our own.

## How it is worked out

- **Paths** are the city's sidewalks and walkways, with their recorded width and surface.
- **Slope** is measured: the ground from 51 LidarBC 2024 sheets, a metre apart along each path. A place
  is as steep as the steepest 12 m over it, so a short bump does not count.
- **Main streets with no sidewalk** are arterials and collectors with nothing alongside, where at least 100 people live
  within 400 m.
- **Curbs at crossings** are from OpenStreetMap, and from accepted visits.
- **The 2017 survey** is the city's own, described below.

| Traveller            | Harder from             | A barrier from        | Where the limits come from                                                                                     |
| -------------------- | ----------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Manual wheelchair    | 5%, or under 1.5 m wide | 8.33%, or under 1.2 m | [PROWAG](https://www.access-board.gov/prowag/technical.html), the US rules, for the first; MATE for the second |
| Power chair, scooter | 8.33%, under 1.5 m      | 12.5%, under 1.2 m    | Published widths; slopes assumed                                                                               |
| Stroller, walker, cane | 5%, under 1.2 m       | 12.5%, under 0.9 m    | Assumed                                                                                                        |

No Canadian figures were found to use in their place.

## What Prince George shows

Of 222.8 km of paths:

| Traveller            | Barrier       | Harder  | Not known | Clear    |
| -------------------- | ------------- | ------- | --------- | -------- |
| Manual wheelchair    | 12.8 km, 5.7% | 25.2 km | 4.1 km    | 180.7 km |
| Power chair, scooter | 9.3 km, 4.2%  | 7.5 km  | 4.2 km    | 201.9 km |
| Stroller, walker, cane | 1.4 km, 0.6% | 32.4 km | 5.1 km   | 184.0 km |

- **37.4 km of main streets have no sidewalk**, of 166.7 km where people live. The longest are North Nechako Road (4.0 km),
  Foothills Boulevard North (2.7 km) and Ridgeview Drive (1.8 km).
- **138 bus stops** have no sidewalk beside them.
- **Curbs today are almost unknown**: OpenStreetMap has them at 5 of 388 crossings.

## The city's 2017 survey

Consultants walked the city's paths in July and August 2017 for the
**City of Prince George Pedestrian Network Study** (Opus, March 2018). The map shows what they noted that matters to someone on wheels:

| Noted                          | Places | What it means in the study                                              |
| ------------------------------ | -----: | ----------------------------------------------------------------------- |
| No curb ramp                   |    238 | Not installed where a marked crossing needs one                         |
| Curb ramp below standard       |     50 | There, but not to the standard of the day, or broken                    |
| Over 5% slope across the path  |     26 | Curb ramps were not measured                                            |
| Pole, sign or hydrant in the way |  389 | Under 1.2 m left to pass, or under 2.4 m of headroom                    |
| Trip, gap or sudden slope      |    310 | Over 25 mm, or a change of grade over 13% within 0.6 m                  |
| Piece of sidewalk missing      |     46 | Not installed, torn up or ending                                        |

- **It is from 2017.** Some will have been fixed, and new ones will have appeared. So nothing here changes a verdict: a place is
  a reason to go and look.
- **It covers 1,413 of today's 1,916 paths**, 171.9 of 222.8 km. A path's card says "None of these noted" or "Not surveyed", which are
  different answers.
- **Places are good to a metre or two**: half are within 1.5 m of a path on today's map. 15 of the 1,059 are more than 10 m
  from any, and show as a point only.
- **Left out**: cracks, small trips, roughness and plants; 29 obstacles noted as out of the way; and 4 slopes
  across the path whose own note says under 5%.
- The study has repair costs per metre, for cracks, trips and replaced panels. It has none for a curb ramp or a cycle link.

The study's tables were read out of its PDF. Only the kind of thing, its place and the path's number are kept, in
`scripts/sidewalks/survey/`. `npm run sidewalks:survey` makes that file from the tables.

## Limits

- **"Clear" is slope and width only.** Curb ramps, steps, cracks, slope across the path, poles, snow and
  ice are not in it.
- **Steps are mostly not mapped.** The page can show the 12 flights on OpenStreetMap. They are not in the verdicts.
- **Slope across the path is known only where the 2017 survey noted it.** Working it out takes a height every few
  centimetres. The ground here is every metre, and the lines are a metre or two off.
- **The city's lines can be a metre or two off.** Moved 2 m to either side, 107 and 132 of the 152 paths steeper than
  8.33% still are, and 49 and 112 others become so. Visit a place before acting on it.
- **Not measured**: 2.8 km on bridges, 0.7 km where the ground has gaps, and 0.4 km steeper than 20%, which is likely
  steps or a bank beside the path.

## In the labs

The [labs](area-measures.md) have these figures by census block and dissemination area, for what is
[within 400 m of home](area-measures.md#near-home):

- the share of paths with a barrier, and the share that is hard or has one, for each way of travelling. Paths that could not be
  measured are left out of the share;
- the share of main streets with no sidewalk, and the kilometres of path;
- from the 2017 survey, curb ramps missing or poor and things in the way, for each kilometre surveyed.

There is no share with under 100 m of path or main street nearby, and no survey figure with under 500 m surveyed. The
recipe **Hard to get about in a wheelchair** uses two of them.

## Rebuilding

```bash
npm run sidewalks:build -- prince-george
```

About a minute, plus downloads the first time. `scripts/sidewalks/cities/` holds one file per city: another needs
its sidewalks with widths, its streets, and LidarBC ground. A survey is optional.

## Visits

The page offers a **Curb and sidewalk visit** form for PGMaps Field. To add what people bring back:

1. Export the notes from Field as GeoJSON.
2. On `/dev/visits`, open that file and the list so far, `scripts/sidewalks/visits/prince-george.json`.
3. Read each new visit on the map, accept or reject it, and say why. The page keeps nothing, so save the list when done.
4. Put the saved list back in its place and rebuild. Only accepted visits reach the map.

Nothing is taken off the list; a mistake is corrected by a later visit. Tree visits work the same way, with their own
list. `npm run visits:add` adds a file to a list without the page.
