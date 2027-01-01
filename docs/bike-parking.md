# Bike parking

`/dev/bike-parking` suggests where secure bike parking would serve the most doors downtown, at UNBC, at CNC and
at the hospital, in three stages. Staging sites is [STAND's](https://www.betterplaces.auckland.ac.nz/) idea, by the
Better Places Lab. Its method could not be read, so the choosing is our own.

## How it is worked out

- **Doors.** Downtown, each licensed business counts once, home and mobile businesses left out. On a campus, each
  building over 300 m² counts by the ground it covers.
- **The walk.** A door within 100 m of a site is served in full, falling to nothing at 400 m. Downtown it is
  along the streets. On a campus it is the straight line and 30% more, because paths there are poorly mapped.
- **The stages.** The first three sites are the ones that together serve the most. Two more are added once those
  fill, and two later. A site that adds under 2% is left out.
- **Test runs.** The sites are chosen 200 more times with other walking distances and a quarter of the doors left
  out. A site is firm if one is within 100 m of it, by that stage, in at least 80% of them.
- **Who could ride there** is the number living within 20 and 40 minutes by [City access's](city-access.md)
  calm cycling.

## What it shows

| Centre   | First three serve | All serve | Within 20 minutes | Within 40 minutes |
| -------- | ----------------: | --------: | ----------------: | ----------------: |
| Downtown |               63% |       81% |            18,895 |            40,022 |
| UNBC     |               99% |       99% |                 0 |            14,576 |
| CNC      |               97% |      100% |            20,532 |            41,161 |
| Hospital |               99% |       99% |            22,015 |            40,434 |

Downtown the first three are Victoria Street at 7th and at 3rd Avenue, and Dominion Street at 4th. UNBC is on a
hill: the nearest homes are about half an hour away by calm streets, so parking there depends more on the bus,
electric bikes and people living on campus, whom the census blocks here do not show.

## Limits

- **There is no number of riders.** Nobody has counted bikes at these places, so the order is by doors, not use. A shop and
  a law office count the same. Count bikes before building the second stage.
- Not known: racks that are there now, who owns the land, power, lighting and cost.
- The building outlines are from 2014, so newer ones are missing.
- A point is a corner or building to look near, not an exact spot.

## In the labs

The [labs](area-measures.md) have the minutes by calm cycling to the first sites suggested at each centre, and to the nearest
of them all, by census block and dissemination area. Anywhere 90 minutes away or more counts as 90. None of the sites is built, so
it is the ride there would be, not parking there is.

## Rebuilding

```bash
npm run bike-parking:build -- prince-george
```

About a minute. `scripts/bike-parking/cities/` holds one file per city, and uses that city's City access file.
