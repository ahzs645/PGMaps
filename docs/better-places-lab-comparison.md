# The Better Places Lab's tools and ours

A review of [betterplaces.auckland.ac.nz](https://www.betterplaces.auckland.ac.nz/) (University of
Auckland) on 28 December 2026: what each tool does, how, what PGMaps has for Prince George, and what
is worth doing next. [City access](city-access.md) is what was built from it.

Read from the public pages, their method notes and the maps in use. SPAN's code was not read, so its
method is as its page describes it. Where a licence was not found the tool's code is treated as
all rights reserved: ideas and published formulas only.

## At a glance

| Tool                        | The question                                             | PGMaps today                                        | Gap                                       |
| --------------------------- | -------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------- |
| **TEAM**                    | What can people reach without a car, and who misses out? | [City access](city-access.md), new                  | Jobs, fares, school zones, disability     |
| **SPAN**                    | Which cycling upgrades first?                            | Build order in City access, new                     | Costs, ridership, drawing a link          |
| **ALTO**                    | Where is every tree, and is the canopy changing?         | LiDAR tree inventory methods; 5,438 city park trees | A citywide map, permanent numbers, change |
| **KYTE**                    | Can people correct the tree map?                         | PGMaps Field, notes                                 | Reviewed tree visits                      |
| **MATE**                    | Is this footpath usable in a wheelchair or with a pram?  | Sidewalk, crosswalk and grade data, never joined    | Kerbs, most widths, the map itself        |
| **PULSE**                   | How is the city moving now?                              | Scheduled buses                                     | Any counter in Prince George              |
| **STAND**                   | Where should secure bike parking go?                     | Nothing                                             | All of it                                 |
| **SHADE**, **ALTO Effects** | Shaded routes; heat and runoff (both due 2027)           | Heat and shade layers, calm routes with grades      | Nothing to compare yet                    |

## Tool by tool

### TEAM: transport equity and access

_Theirs._ 4.1 million people in 20 cities, on hexagons of about 0.1 km². The R5 engine routes on
OpenStreetMap and the timetables. The bus figure is the median over a window. Low-stress cycling
counts and hills slow it. Besides services: jobs in 30 and 45 minutes, fares, school zones, an
"errand round" on foot, and results by deprivation, car ownership, age, income, ethnicity and
disability.

_Ours._ The same questions, standards and measures, with census blocks instead of hexagons and our own
timetable router. It adds waits at busy crossings and a day after snow, which a winter city needs: with a
clinic that sees anyone, the share reaching all three everyday services falls from 30% to 23%, and to 9%
without cycling.

_Missing._ Jobs by area (business licences leave out the hospital, UNBC, CNC, the city and the
school district), fares, school catchments (the city publishes them), and households without a car, which the Canadian census does
not ask about.

Share who reach a supermarket, a doctor and a pharmacy without a car:

| Place                |     People |   Share |
| -------------------- | ---------: | ------: |
| Greater Christchurch |    516,000 |     87% |
| Invercargill         |     55,000 |     80% |
| Auckland             |  1,651,000 |     76% |
| Nelson               |     93,000 |     75% |
| Dunedin              |    126,000 |     69% |
| Rotorua              |     67,000 |     60% |
| New Plymouth         |     84,000 |     52% |
| **Prince George**    | **77,000** | **42%** |
| Whangārei            |     88,000 |     41% |

The New Zealand figures are TEAM's. Prince George's comes from our model with the same standards and, as
theirs, the nearest family doctor whether or not they take patients. Ours also waits at busy crossings, so
treat a gap of a few points as nothing: the street data, cycling rules, clinic lists and city limits
differ. Prince George sits with the more spread-out places because its clinics are all in the bowl.

### SPAN: which cycling upgrades first

_Theirs._ 12,580 candidate links, six goals, a budget up to $500M. The order re-runs
the model at each step with the earlier links in place. Costs are for 40 years, uptake follows
England's Propensity to Cycle Tool. 1,000 test runs give each benefit–cost ratio a range, and the page
says they do not test which links rank first. Groups of links that only work together are offered as packages. People can draw their own link and download results.

_Ours._ The same step-by-step order and the same measure of access gain (people × how much easier),
over the 112 cycle links in the city's own 2025 plan, by kilometre rather than dollar. Four goals. 200 test
runs do test the rank, and mark each link firm, likely or dependent on assumptions. Links that meet are also tried
in pairs.

_Missing._ Costs: the plan gives none, and a guess would decide the order. Ridership: 2021 commute
counts are too few and were taken in the pandemic. Packages of three links or more.

### ALTO: every tree

_Theirs._ 13.1 million trees across the Auckland Region: crowns of 3 m and over from 2024 LiDAR and
near-infrared photographs, joined to council records with "no crown" allowed as an answer. Permanent
tree numbers with a table of old ones, ranges beside every estimate, a corrections ledger that is only
added to, numbered releases, and change across surveys from 2013, 2016–18 and 2024.

_Ours._ The crown finding is comparable: 14 of 15 isolated in [our benchmark](research/lidar-tree-decision.md),
which is small. What is not there is everything around it: one citywide run, identity that survives a
rebuild, corrections and releases. [Our identity notes](research/lidar-tree-identity.md) reach much the
same design.

_Next._ The strongest candidate after this. Start with one neighbourhood in two surveys, and settle
the numbering before anything is published, because it cannot be changed afterwards.

### KYTE: tree visits by phone

_Theirs._ A free phone app that works offline and needs no account. A visit adds a photo, a
measurement, or a tree that is missing or gone. Someone reviews it before it is published.

_Ours._ PGMaps Field already works offline with maps, photos and notes. It has no tree visit form and no
review step. Worth adding only once there are permanent tree numbers to attach a visit to.

### MATE: footpaths for everyone

_Theirs._ A proof of concept that judges each footpath for seven kinds of traveller. For a manual
wheelchair a barrier is a slope over 1:12 for more than 12 m, steps, a raised kerb or under 1.2 m of
width. What is not recorded shows as unknown, and the page says how much is recorded.

_Ours._ The city's 1,701 sidewalks with width and surface, 215 walkways, a 145-crossing audit, and
grades from LiDAR. Kerb ramps are not recorded anywhere we have, and OpenStreetMap has next to nothing.

_Next._ The best small project: slope and width for each sidewalk now, kerbs as "unknown", and a Field
form to fill them in.

### PULSE: how the city moves

_Theirs._ Counters, timetables and live vehicles in one view. Every figure is labelled Counted,
Estimated, Live, Scheduled or Assumed. A zero from a counter is treated as missing, a sudden lasting
change as a new series, and estimates are tested against simply repeating last week.

_Ours._ Not possible yet: no cycling or walking counts were found for Prince George, only the places
where traffic is counted. The labels cost nothing and would suit every PGMaps figure.

### STAND: secure bike parking

_Theirs._ Staged sites for bike docks in seven centres and on the university's campuses: three to
start, two when those are busy, others later.

_Ours._ Nothing. Downtown, UNBC, CNC and the hospital would be a natural first run on the same
network as City access.

## What they do that every tool of ours could

- **Say what kind of number it is**, beside the number.
- **Show what is not known** as its own colour, never as zero or as fine.
- **Give an estimate a range.**
- **Number the releases** and keep the old ones, with downloads.
- **A Limits section written for a reader**, on every tool.

City access does the second, the last and, for the build order, the third. It has no releases or download
button beyond the table's own.

## Suggested order

1. Check City access with people who know the city: the clinic list, the standards, the top ten links.
2. MATE for Prince George, from data already here.
3. Trees: identity and two-survey change in one neighbourhood, then the city, then visits in Field.
4. Ask the city for counter data. PULSE and ridership in the build order both wait on it.
5. A second city, once the timetable and cycling graph builders take a city as a setting.
