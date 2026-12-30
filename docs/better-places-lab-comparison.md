# The Better Places Lab's tools and ours

A review of [betterplaces.auckland.ac.nz](https://www.betterplaces.auckland.ac.nz/) (University of
Auckland) on 28 December 2026: what each tool does, how, what PGMaps has for Prince George, and what
is worth doing next. City access, Sidewalks, Tree change and Bike parking were built from it.

Read from the public pages, their method notes and the maps in use. SPAN's code was not read, so its
method is as its page describes it. Where a licence was not found the tool's code is treated as
all rights reserved: ideas and published formulas only.

## At a glance

| Tool                        | The question                                             | PGMaps today                                     | Gap                              |
| --------------------------- | -------------------------------------------------------- | ------------------------------------------------ | -------------------------------- |
| **TEAM**                    | What can people reach without a car, and who misses out? | [City access](city-access.md)                    | Fares, disability, cars owned    |
| **SPAN**                    | Which cycling upgrades first?                            | Build order in City access, and your own link    | Costs, counts of cyclists        |
| **ALTO**                    | Where is every tree, and is the canopy changing?         | [Tree change](tree-change.md), the whole city    | Single trees in deep woods       |
| **KYTE**                    | Can people correct the tree map?                         | A tree visit form in Field, with a review page   | Anyone using it yet              |
| **MATE**                    | Is this sidewalk usable in a wheelchair or with a stroller? | [Sidewalks](sidewalks.md)                     | Curbs and poles since 2017       |
| **PULSE**                   | How is the city moving now?                              | Scheduled buses, and surveys by the hour         | A counter that stays in place    |
| **STAND**                   | Where should secure bike parking go?                     | [Bike parking](bike-parking.md), four centres    | Any count of cyclists            |
| **SHADE**, **ALTO Effects** | Shaded routes; heat and runoff (both due 2027)           | Heat and shade layers, calm routes with grades   | Nothing to compare yet           |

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

[Jobs in 30 and 45 minutes](city-access.md#method) are counted too. The census gives them by tract, and where they are inside one
is estimated from business licences, schools and the large public employers.

_Missing, and why._ Households without a car: the Canadian census does
not ask. Fares: one flat fare covers the whole city, so they would not tell one neighbourhood from another.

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
in twos and threes, and no three turned out to depend on each other. Anyone can draw their own link and see what it would
do beside the plan's.

_Missing, and why._ Costs: the plan gives none, the city's 2017 study prices only sidewalk repairs, and a guess would
decide the order. How many ride each street: nobody has counted. The 2021 census has 285 people cycling to work in and around
the city, in the pandemic, too few to say which streets they use.

### ALTO: every tree

_Theirs._ 13.1 million trees across the Auckland Region: crowns of 3 m and over from 2024 LiDAR and
near-infrared photographs, joined to council records with "no crown" allowed as an answer. Permanent
tree numbers with a table of old ones, ranges beside every estimate, a corrections ledger that is only
added to, numbered releases, and change across surveys from 2013, 2016–18 and 2024.

_Ours._ [Tree change](tree-change.md) covers the whole city in 2019 and 2024. Canopy went from 52.5% to 53.8%. Of 434,000
numbered trees about 35,000 were gone and 27,500 new, each with a range. Trees keep their numbers when it is rebuilt,
and visits are a list that is only added to.

_Missing, and why._ Trees over 30 m from a street or building count as canopy only, because crowns run together in the
woods. Tops are found and not trunks: 2,685 of 5,438 city park trees have one within 2.5 m, too few to join every record
to a tree. Near-infrared photographs of the city were not looked for.

### KYTE: tree visits by phone

_Theirs._ A free phone app that works offline and needs no account. A visit adds a photo, a
measurement, or a tree that is missing or gone. Someone reviews it before it is published.

_Ours._ PGMaps Field works offline with maps, photos and notes, and now has a tree visit form that takes the tree's
number. A visit waits until someone reads it on the [visits page](sidewalks.md#visits) and accepts it.

### MATE: sidewalks for everyone

_Theirs._ A proof of concept that judges each sidewalk for seven kinds of traveller. For a manual
wheelchair a barrier is a slope over 1:12 for more than 12 m, steps, a raised curb or under 1.2 m of
width. What is not recorded shows as unknown, and the page says how much is recorded.

_Ours._ [Sidewalks](sidewalks.md) judges 222.8 km of sidewalks and walkways for three kinds of traveller, by
slope from LiDAR and recorded width. For a manual wheelchair 5.7% is a barrier. It adds what theirs does not:
main streets with no sidewalk, 37.4 km of them, and
[what the city's 2017 survey found on foot](sidewalks.md#the-citys-2017-survey): 288 curb ramps missing or below standard, 26 places with a steep
slope across the path, and 389 poles, signs and hydrants in the way.

_Missing, and why._ Anything newer than 2017 on those, so they are shown and not judged. OpenStreetMap has the curb at 5
of 388 crossings and 12 flights of steps. A Field form collects curbs, steps and widths.

### PULSE: how the city moves

_Theirs._ Counters, timetables and live vehicles in one view. Every figure is labelled Counted,
Estimated, Live, Scheduled or Assumed. A zero from a counter is treated as missing, a sudden lasting
change as a new series, and estimates are tested against simply repeating last week.

_Ours._ No permanent counter for walking or cycling was found in Prince George. The
[traffic explorer](traffic-data.md) has surveys of a few hours at single intersections, for walking and cycling, and
traffic by hour. Bus riders are published by route: City access shows [2019 boardings by route](city-access.md#method), the newest
published. BC Transit [told council in May 2025](https://www.myprincegeorgenow.com/228040/news/city-council-gives-first-three-readings-for-transit-annual-operating-agreement/)
that riders were rising and still below that. The labels are used: the four tools here say what is Recorded, Measured, Estimated or
Assumed.

### STAND: secure bike parking

_Theirs._ Staged sites for bike docks in seven centres and on the university's campuses: three to
start, two when those are busy, others later.

_Ours._ [Bike parking](bike-parking.md) stages sites in the same way for downtown, UNBC, CNC and the hospital. Theirs
could not be read in detail, so how sites are chosen is our own: by the businesses or buildings within a walk.

_Missing._ How many ride there. The four bike surveys in the [traffic data](traffic-data.md) counted 104 bikes in all, too few
to choose sites by.

## What they do that every tool of ours could

- **Say what kind of number it is**, beside the number.
- **Show what is not known** as its own colour, never as zero or as fine.
- **Give an estimate a range.**
- **Number the releases** and keep the old ones, with downloads.
- **A Limits section written for a reader**, on every tool.

The four tools here do all of these, each in its own way. Each page links to its earlier releases, which are kept in the
repository's history.

## Suggested order

1. Check all four with people who know the city: the clinic list, the top ten links, a few steep sidewalks, the
   first three bike parking sites.
2. Go back to the 288 curb ramps the 2017 survey noted with the Field form, starting around the hospital and downtown, or
   ask the city which it has fixed.
3. Ask the city for counter data. PULSE, cyclists in the build order and the second stage of bike parking all
   wait on it. Ask BC Transit for boardings by stop since 2022: the public ones stop at ten stops in 2019.
4. Check a few dozen trees called gone or new on site with the Field form. So far they have only been checked by eye on
   the height pictures.
5. A second city, once the timetable and cycling graph builders take a city as a setting.
