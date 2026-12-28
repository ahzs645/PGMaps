# City access

`/dev/access` answers four questions about getting around a city without a car: what people can
reach, who misses out, what would help, and which proposed cycle links to build first. Prince
George is the first city. [How it compares with the Better Places Lab's tools](better-places-lab-comparison.md),
which it follows, is a page of its own.

## The parts

| Part                                                                                   | Where                                                                                     |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A city: its input files, how its shops and clinics are found, standards, speeds, goals | `scripts/city-access/cities/<city>.json`                                                  |
| The builder                                                                            | `scripts/city-access/build.ts` (`npm run city-access:build -- prince-george`, about 45 s) |
| The arithmetic, with no DOM and nothing about any city                                 | `src/lib/cityAccess/`                                                                     |
| What is published                                                                      | `public/data/city-access/`: figures, block shapes, link lines                             |
| The page                                                                               | `src/pages/DevCityAccess.tsx`, `src/pages/dev-city-access/`                               |

The builder does all the routing. The page only compares minutes with the standard, so switching the
bus or cycling off is immediate. The files in `public/data/city-access` belong to this repository, not a
scraper, and are listed in `scripts/sync-bcdatamapper-data.mjs` so a clean sync keeps them. Run the
builder again after the timetable, census or proposed links change.

## Method

**People and starting points.** Census blocks (2021) with anyone living in them: 813 in Prince
George, 76,708 people. Each block starts trips from up to five street points spread through it, and
its figure is the middle one. Ages, income and Indigenous identity are published by dissemination
area and shared among its blocks by population. Deprivation is Statistics Canada's index (CIMD),
with areas ranked inside the city and cut into fifths of its people. The index's own quintile is an
average of four and puts almost every area here in the middle.

**Walking** is 4.5 km/h along OpenStreetMap streets, the network of the [transit page](dev-transit.md).

**The bus** runs the whole timetable for one weekday, leaving every minute of the window: 10:00 to
14:00, or 7:00 to 9:00 for schools and campuses. The figure is the middle time, so it includes the
usual wait, and walking all the way when that is quicker. The best minute is kept too: it separates
a bus that is rare from one that is slow. The rules are the transit page's, and
`busTimes.test.ts` holds the two routers to the same answers in made-up towns. Compared on real trips
from 14 blocks, the middle gap was 0.9 minutes; the starting points differ slightly.

**Cycling** is 15 km/h plus 6 seconds for each metre climbed. _Calm_ cycling rides paths, separated
tracks, residential and service streets, and collectors with a painted lane, and walks the bike
along everything else. It follows the idea of level of traffic stress 2 (Mekuria, Furth and Nixon, 2012) with the tags OpenStreetMap has here; speed and traffic volume are not recorded for most
streets.

**Standards** are TEAM's: 20 minutes for a supermarket, family doctor, pharmacy or library, 15 for
an elementary school, 30 for a secondary, 45 for a campus. They are choices, not Prince George policy.

**Who misses out** counts people beyond the standard and by how much (Foster, Greer and Thorbecke,
1984), and whether that piles up in deprived areas (the concentration index of Kakwani, Wagstaff and
van Doorslaer, 1997).

**What would help** takes the first of these that is true where a block misses the standard:

| Reason               | Test                                                           |
| -------------------- | -------------------------------------------------------------- |
| A more direct walk   | 1.3 × the straight line, walked, is within the standard        |
| A calm cycling route | riding any street is within it, riding calm ones is not        |
| A more frequent bus  | the bus at its best minute is within it, the middle one is not |
| A more direct bus    | a direct bus at 12 km/h, door to door, would be within it      |
| Something nearer     | none of these                                                  |

It is a first look. It does not weigh cost or check that a path or a bus could go there.

**The build order** takes each proposed cycle link as a calm street from end to end, joined to the
network wherever it passes within 25 m of a junction. A link scores the people counted times the
share by which their calm ride gets shorter: 100 people whose ride is a tenth shorter score 10. The
best score a kilometre is built first, then every remaining link is scored again with it in place,
so two links serving one ride are not both credited. Places more than a 30-minute ride away on any
street are left out of the score, not out of the shares.

## What Prince George shows

Built 28 December 2026 with the timetable for 7 October 2026.

| Within the standard                              | With cycling | Bus and walking only |
| ------------------------------------------------ | -----------: | -------------------: |
| Supermarket, family doctor and pharmacy together |          46% |                  19% |
| Supermarket                                      |          69% |                  38% |
| Family doctor                                    |          46% |                  22% |
| Pharmacy                                         |          71% |                  54% |
| Library                                          |          33% |                  11% |
| Elementary school (children 5–12)                |          77% |                  51% |
| Secondary school (13–17)                         |          77% |                  65% |
| UNBC or CNC                                      |          65% |                  58% |

- **The family doctor decides the everyday figure.** Every clinic found is in the bowl; none is in
  College Heights or the Hart. HealthLinkBC's listings agree.
- **Those furthest out are the least deprived.** 98% of the least deprived fifth miss the everyday
  standard and 16% of the most deprived, because deprived areas here are central. The people most
  likely to need the bus are not visible in that: the census does not ask about car ownership.
- **Without cycling, the wait is half of the bus problem.** 17% of people would reach all three
  if the bus came more often and 22% need a more direct one.
- **A few links do most of the work.** For everyday trips the first ten, 6.6 km, bring 56% of the
  benefit of all 94 that help, and the first twenty, 13.4 km, bring 74%. Austin Road West, across the
  highway in the Hart, is first, and Westwood Drive is near the top for every goal.
- **Links shorten rides more than they bring places within reach.** Building everything takes calm
  everyday rides from 57% to 60% of trips.

## Limits

- **Cycling is fair-weather.** Snow, ice, darkness and the crossing of busy roads are not modelled.
  Look at the figures without cycling for winter.
- **Clinics are addresses** in the city's business licences plus one HealthLinkBC lists. Nothing here
  says whether they take patients.
- **Supermarkets** are Save-On-Foods, Superstore and Buy-Low. Walmart and Costco are left out.
- **Schools** are the nearest regular public one in School District 57. Catchments, French immersion,
  choice and independent schools are not counted. The provincial file calls Duchess Park and Prince
  George Secondary elementary schools; they go by their names here.
- **Link names** are the commonest street name in OpenStreetMap along the line, so they can differ
  from the plan's. The plan does not say what kind of facility each link would be, or its cost.
- **The order has not been tested** against other speeds, standards or data. Read it as groups, not
  ranks. Crashes are shown beside each link and are not in the score.
- Jobs, fares, evening and weekend service, and capacity at any of the places are not counted.

## Adding a city

1. Make a timetable file for it with the [transit pipeline](transit-pipeline.md), and a cycling graph like
   `public/data/flatten-pg`. These are the work: both are built for Prince George today.
2. Fetch its census blocks and dissemination area variables with the census scraper, and its CIMD
   snapshot with `scripts/build-cimd-snapshot.mjs`.
3. Copy `cities/prince-george.json`, point `inputs` at the files and write the rules under
   `services`. `match` and `not` are patterns on a property of the source; `places` lists a place by hand;
   `names` gives a shop the name people know. Run the builder and read the places it found on the map
   before anything else.
4. A city with no proposed links or crash file needs `build.ts` to allow leaving them out.
5. The page shows one city (`CITY` in `DevCityAccess.tsx`). Give it a picker with the second.
