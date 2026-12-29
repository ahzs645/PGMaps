# City access

`/dev/access` answers four questions about getting around a city without a car: what people can
reach, who misses out, what would help, and which proposed cycle links to build first. Jobs can be asked
about like a shop or a school, and a fifth view shows how many ride each bus route. Prince
George is the first city. [How it compares with the Better Places Lab's tools](better-places-lab-comparison.md),
which it follows, is a page of its own.

## The parts

| Part                                                                                   | Where                                                                                             |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A city: its input files, how its shops and clinics are found, standards, speeds, goals | `scripts/city-access/cities/<city>.json`                                                          |
| The builder                                                                            | `scripts/city-access/` (`npm run city-access:build -- prince-george`, about 12 minutes on 4 cores) |
| The arithmetic, with no DOM and nothing about any city                                 | `src/lib/cityAccess/`                                                                             |
| What is published                                                                      | `public/data/city-access/`: figures, block shapes, link lines, the calm cycling network           |
| The page                                                                               | `src/pages/DevCityAccess.tsx`, `src/pages/dev-city-access/`                                       |
| Its figures in the labs                                                                | `areaMeasureSet.ts` and `areaMeasures.ts` in `src/lib/cityAccess/`                                |

In the builder, `inputs.ts` reads the files, `streets.ts` knows the crossings and the ploughing,
`cycling.ts` the bikes and the proposed links, `workplaces.ts` where the jobs are, `model.ts` puts them together, and `workers.ts` spreads the
slow work over the cores. It does all the routing but for a link someone draws. The page otherwise only compares minutes with the standard, so switching the
bus or cycling off is immediate. The files in `public/data/city-access` belong to this repository, not a
scraper, and are listed in `scripts/sync-bcdatamapper-data.mjs` so a clean sync keeps them. Run the
builder again after the timetable, census or proposed links change.

**In the labs.** Minutes to each service, jobs within 30 and 45 minutes, and buses an hour can go in an equation, a map or a
comparison in the [labs](area-measures.md), by block or by dissemination area. Times and jobs come with and without cycling, on
clear streets and after snow; the bus always counts. An area's figure is the average of its blocks, counting the people the
service is for. Anywhere 90 minutes away or more counts as 90. The builder writes them to `<city>-areas.json`. After a change to
the measures alone, `npm run areas:build -- cityAccess` writes that file from the published one in a second. The other pages'
figures use the blocks and homes here, so run `npm run areas:build` after a rebuild. Bus riders are by route, not by
area, so they stay on the page.

## Method

**People and starting points.** Census blocks (2021) with anyone living in them: 813 in Prince
George, 76,708 people. Each block starts trips from up to five street points spread through it, and
its figure is the middle one. Ages, income and Indigenous identity are published by dissemination
area and shared among its blocks by population. Deprivation is Statistics Canada's index (CIMD),
with areas ranked inside the city and cut into fifths of its people. The index's own quintile is an
average of four and puts almost every area here in the middle.

**Walking** is 4.5 km/h along OpenStreetMap streets, the network of the [transit page](dev-transit.md).

**Crossing a busy street** costs a wait, on foot and by bike. Half is charged on each side of the
junction, so going across pays all of it, joining the street pays half and passing a side street pays
nothing. The crossings are the city's signals and OpenStreetMap's:

| Where                              |       Wait | From                                                                  |
| ---------------------------------- | ---------: | --------------------------------------------------------------------- |
| Signal                             |       27 s | a 90-second cycle with 20 seconds to walk                             |
| Marked crossing                    | up to 10 s | assumed; drivers have to stop                                         |
| Collector, nothing there           |       14 s | the usual wait for a gap in 400 vehicles an hour                      |
| Arterial or highway, nothing there |       60 s | the gap formula gives more; people walk to a better place before that |

The formulas are the US Highway Capacity Manual's (2000). The traffic is assumed: the city publishes where
it counts and not how many.

**After snow** is a second set of times, for a day when the city's first streets are ploughed and the
rest are not. The [city's rule](https://www.princegeorge.ca/node/66) is 48 hours for priorities 1 and 2
after 7.5 cm, then up to 72 more for the residential streets, so this can last three days. The province's
highways are taken as ploughed.

|                            | Walking | Cycling                   |
| -------------------------- | ------: | ------------------------- |
| Priority 1 and 2, highways |     90% | 80%                       |
| Everything else            |     75% | 60%; paths are not ridden |

These shares of the usual speed are assumptions. The nearest measurement is on an ice rink, where nine
people with grips on their shoes walked 0 to 13% slower than on concrete
([Larsson and others, 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6678553/)). Buses keep to the
timetable here, which they may not.

**Schools** go by catchment: a trip is to the school whose zone the block's middle is in, by
every way of travelling, and the build order for schools counts the ride there. Blocks in no zone go to the nearest.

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

**Standards** are TEAM's: 20 minutes for a supermarket, clinic, pharmacy or library, 15 for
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
so two links serving one ride are not both credited. Links that meet are also scored in twos and threes, and a group
is built together when it beats every single link by 5% for each link more: some are little use until all are there. A new
link waits for nobody along its street, and gets a signal where it crosses a busy one. Places more than a 30-minute ride away on any
street are left out of the score, not out of the shares.

**Jobs.** The number is the 2021 census's, by the tract people work in
([table 98-10-0504](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=9810050401)): everyone with a usual place of work. The
census gives nothing finer, so `workplaces.ts` estimates where the jobs are inside each tract:

1. Every licensed business gets the staff on its licence, and every school one for each ten places. Home businesses are left
   out, and so are tree planting, silviculture, traffic control and cleaning crews, who work somewhere else.
2. What the tract still has goes evenly to the large public employers in it, which publish no count: the hospital, UNBC, CNC,
   the city, the courthouse, the provincial offices, Northern Health, the RCMP, the school district, the jail and the airport.
3. A tract with none of those, or with more staff on its licences than the census found, is scaled to the census.

A job is in reach within 30 or 45 minutes, TEAM's limits, leaving from 7:00 to 9:00. By bus it counts when at least half of
the minutes to leave get there in time, and a block's figure is the middle of its starting points. Jobs have no standard to
fall short of, so **What helps** does not answer for them.

**Bus riders** are BC Transit's from the city's
[Transit Future Action Plan](https://www.princegeorge.ca/sites/default/files/2022-06/Prince%20George%20Transit%20Action%20Plan%20-%20Full%20Report.pdf),
copied by hand into `scripts/city-access/buses/`. Boardings a trip and a service hour are printed there. Boardings by route are
only drawn as bars, so they are measured off the chart, to about 5. The trips now are counted from the timetable; the trips in
2019 are boardings a day over boardings a trip.

**Test runs.** The order is worked out 200 more times, each with its own draw of riding speed (12–20
km/h), climbing (3–9 s a metre), how much stress counts as calm, crossing waits (none to double), how far
people will ride (20–45 minutes), how much each service counts (half to one and a half), each link's
cost a kilometre (a spread of about 30%), and which of the two clinic lists is used. A link is _firm_ if it is
among the first 20 in at least 80% of the runs, _likely_ in at least half, and otherwise its place
_depends on assumptions_. The runs do not cover a mistake in the street data or a different city plan.

**Ranges.** Each share is also worked out 16 more times, for clear streets and after snow, with walking at 3.6 to
5.2 km/h, the ranges above for riding, climbing, stress and waits, and speeds on snow 15% lower to 15% higher. The page
gives the least and the most beside the usual figure. A late or cancelled bus is not in them.

**Your own link.** On the build order, **Try your own link** scores a line you draw by the same rules, with as many of the
plan's links built as the slider says. The page does the routing, on the calm network in `<city>-rides.json` (0.9 MB,
read only then). Drawn along the plan's own links it gives their score to within 6%, most to 1%; the published
network is rounded. It does not know whether a path could go there: a line over the river counts as a bridge.

**An order by your own index.** Everyone counts the same in the usual order. An index made in the Index Lab can change
that: **Order cycle links by this index** there [opens this page with it](area-measures.md#using-an-index-on-a-page). Each person
then counts for their area's score out of 100, or for what it falls short of 100 when low scores are chosen, and nobody counts
where the index has no score. The goal stays, so an index of deprivation with **Schools** favours pupils in deprived areas. The page works
the whole order out again by the same rules, twos and threes included, in a second or two, and gives each link's usual
place beside it. With everyone counting the same it gives the published first 10 and first 20 links for all four goals, with
near-ties up to two places apart, since the network it reads is rounded. So a move of one or two places means little. The people and shares shown are still everyone's: the index changes only the order and the benefit. Such
an order has no test runs, so nothing in it is called firm. A link drawn by hand is scored by the index too.

An index already uses some of the same facts as the order. One made of minutes to a clinic, say, counts distance twice.

## What Prince George shows

Built 29 December 2026 with the timetable for 7 October 2026. Shares of people within the standard:

|                                                | Clear streets | Without cycling | After snow | After snow, without cycling |
| ---------------------------------------------- | ------------: | --------------: | ---------: | --------------------------: |
| Supermarket, open clinic and pharmacy together |           30% |             12% |        23% |                          9% |
| Supermarket                                    |           66% |             34% |        56% |                         28% |
| Clinic open to anyone                          |           31% |             14% |        23% |                         11% |
| Family doctor's clinic, the nearest            |           45% |             34% |        41% |                         28% |
| Pharmacy                                       |           69% |             50% |        66% |                         43% |
| Library                                        |           30% |             10% |        24% |                          7% |
| Elementary school (children 5–12)              |           72% |             43% |        65% |                         37% |
| Secondary school (13–17)                       |           75% |             58% |        67% |                         48% |
| UNBC or CNC                                    |           62% |             57% |        58% |                         50% |

- **The sizes are less sure than the order of things.** Over the test runs the everyday share is 25 to 41% on clear streets, 5
  to 20% without cycling, and 14 to 35% after snow.
- **The clinic decides the everyday figure.** Two places see anyone, one downtown and one on Ferry
  Avenue. Counting the nearest family doctor instead, 42% reach all three, but the clinics that publish
  whether they take patients say they do not.
- **Snow costs about a quarter of it**, 30% to 23%. With milder slowing (95% and 90% walking, 90% and 80%
  cycling) it is 26%, and with harsher (80% and 60%, 60% and 40%) 14%, so the direction is safe and the size is not.
- **Crossings matter as much.** With no waits at collectors, arterials and highways 36% reach all three, and with half as
  much traffic again and slower signals 26%.
- **Those furthest out are the least deprived.** Everyone in the least deprived fifth misses the everyday
  standard and 27% of the most deprived, because deprived areas here are central. Without cycling it is
  61% of the most deprived.
- **Without cycling, a more direct bus would help most.** 33% of people would need one, and for 16% the
  same bus coming more often would be enough.
- **A few links do most of the work.** For everyday trips the first ten, 6.7 km, bring 56% of the
  benefit of all 92 that help, and the first twenty, 11.3 km, bring 70%.
- **13 everyday links are firm**, among them Austin Road, Spruce Street, Ferry Avenue, Westwood Drive,
  1st Avenue and 2nd Avenue. Ferry Avenue, 1st Avenue and Westwood Drive south of Ferry Avenue are firm for all
  four goals, so they are the safest to start with.
- **No three links depend on each other.** Trying groups of three changed nothing in the order; two pairs are worth
  building together for everyday trips and five for school ones, and Austin Road West is the first of both.
- **Links shorten rides more than they bring places within reach.** Building everything takes calm
  everyday rides from 51% to 54% of trips.

**Jobs.** The average person's share of the city's 32,835 jobs, with the least and most over the test runs:

|                         |   30 minutes |   45 minutes | 45 minutes after snow |
| ----------------------- | -----------: | -----------: | --------------------: |
| Walking                 |  10% (6–14%) | 20% (14–26%) |           17% (9–26%) |
| Bus or walking          |  13% (9–17%) | 35% (28–40%) |          31% (22–40%) |
| Calm cycling or walking | 28% (23–37%) | 42% (37–50%) |          33% (25–43%) |
| Any of the three        | 28% (23–38%) | 44% (41–53%) |          36% (31–46%) |

- **Deprived areas are nearer the jobs.** By bus or on foot in 45 minutes the most deprived fifth reaches 59% of them and the
  least deprived 11%, because the jobs are central too.
- **The bus needs the longer limit.** It adds 3 points to walking in 30 minutes and 15 in 45: the walk and the wait use up
  most of a half hour.
- **Where jobs are placed inside a tract hardly matters.** Spread evenly over the addresses instead, no share moves by more than
  2.5 points.

**Buses.** Routes 15, 88 and 89 carried half of the riders in 2019. Routes 5, 55, 46 and 47 had 1.7 to 2.2 times
their target a trip, and run 1.5 to 2 times as often now. Of the ten busy stops that had no shelter or bench, the city's
2026 list gives four a bench and four none; two are not on it.

## Limits

- **Crossing waits and winter speeds are assumed**, not measured here. Darkness, cold, windrows left at the
  curb and late buses are not in them.
- **Clinics.** The two open ones are the Urgent and Primary Care Centre and the Salveo walk-in, from Northern
  Health's guides. Soonats'ooneh, on 4th Avenue, also sees people without a doctor, and is left out because it serves
  particular groups by appointment. Family doctors' clinics are addresses from the city's business
  licences, HealthLinkBC and a directory. Clinics open and close to new patients within months: check
  before using either list.
- **Supermarkets** are Save-On-Foods, Superstore and Buy-Low. Walmart and Costco are left out.
- **Schools** are the regular public one whose catchment, on the city's open map, a child lives in. That is not
  the nearest for a third of elementary children. The map has no elementary catchment for 13% of them, in West Bowl,
  Heritage, College Heights and the southwest, so they go to the nearest school. Check a catchment with School
  District 57 before relying on it. French immersion, choice and independent schools are not counted. The provincial file calls
  Duchess Park and Prince George Secondary elementary schools; they go by their names here.
- **Link names** are the commonest street name in OpenStreetMap along the line, so they can differ
  from the plan's. The plan does not say what kind of facility each link would be, or its cost.
- **Only the plan's proposed links are ordered.** Rebuilding a painted lane as a protected one is not among them.
- Crashes are shown beside each link and are not in the score.
- **Jobs** leave out people who work at home or have no fixed workplace. The count is from May 2021, in the pandemic. Jobs in
  the tracts around the city are left out. Where a job is inside its tract is an estimate, and splitting what is left evenly
  among the public employers is a guess: the hospital has more staff than city hall.
- **Bus riders** are from 2019 and early 2020, before the pandemic and before several routes changed. They are shown and not used
  in any score. Boardings are published for ten stops only.
- Fares, evening and weekend service, and capacity at any of the places are not counted.

## Adding a city

1. Make a timetable file for it with the [transit pipeline](transit-pipeline.md), and a cycling graph like
   `public/data/flatten-pg`. These are the work: both are built for Prince George today.
2. Fetch its census blocks and dissemination area variables with the census scraper, and its CIMD
   snapshot with `scripts/build-cimd-snapshot.mjs`.
3. Copy `cities/prince-george.json`, point `inputs` at the files and write the rules under
   `services`. `match` and `not` are patterns on a property of the source; `places` lists a place by hand;
   `names` gives a shop the name people know. Run the builder and read the places it found on the map
   before anything else.
4. Read its jobs with `python3 -I scripts/city-access/jobs/read-census.py <table zip> <census area code> <out>`, list its large
   public employers under `jobs`, and copy its riders by route into `scripts/city-access/buses/`.
5. A city with no proposed links, crash file, licences or riders needs `build.ts` to allow leaving them out.
6. The page shows one city (`CITY` in `DevCityAccess.tsx`). Give it a picker with the second.
