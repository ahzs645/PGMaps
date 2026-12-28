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
| **TEAM**                    | What can people reach without a car, and who misses out? | [City access](city-access.md)                    | Jobs, fares, disability          |
| **SPAN**                    | Which cycling upgrades first?                            | Build order in City access                       | Costs, ridership, drawing a link |
| **ALTO**                    | Where is every tree, and is the canopy changing?         | [Tree change](tree-change.md), one neighbourhood | The rest of the city             |
| **KYTE**                    | Can people correct the tree map?                         | A tree visit form in Field, with review          | Anyone using it yet              |
| **MATE**                    | Is this footpath usable in a wheelchair or with a pram?  | [Sidewalks](sidewalks.md)                        | Kerbs, steps, poles, cross slope |
| **PULSE**                   | How is the city moving now?                              | Scheduled buses                                  | Any counter in Prince George     |
| **STAND**                   | Where should secure bike parking go?                     | [Bike parking](bike-parking.md), four centres    | Any count of riders              |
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

_Missing._ Jobs by area (business licences leave out the hospital, UNBC, CNC, the city and the
school district), fares, and households without a car, which the Canadian census does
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

_Ours._ [Tree change](tree-change.md) covers one neighbourhood, South Fort George, in 2019 and 2024: 863 trees gone and 762
new, each with a range, and canopy steady at about 36%. Trees keep their numbers when it is rebuilt, and visits are a
list that is only added to. Two things of theirs are not done: joining each tree to the city's own records, and
near-infrared photographs.

_Missing._ The rest of the city, about 250 sheets and 110 GB of downloads. Tops are found and not trunks: 551 of 1,480
city park trees have one within 2.5 m.

### KYTE: tree visits by phone

_Theirs._ A free phone app that works offline and needs no account. A visit adds a photo, a
measurement, or a tree that is missing or gone. Someone reviews it before it is published.

_Ours._ PGMaps Field works offline with maps, photos and notes, and now has a tree visit form that takes the tree's
number. A visit waits until someone accepts it. That is done in a file, not on a page.

### MATE: footpaths for everyone

_Theirs._ A proof of concept that judges each footpath for seven kinds of traveller. For a manual
wheelchair a barrier is a slope over 1:12 for more than 12 m, steps, a raised kerb or under 1.2 m of
width. What is not recorded shows as unknown, and the page says how much is recorded.

_Ours._ [Sidewalks](sidewalks.md) judges 222.8 km of sidewalks and walkways for three kinds of traveller, by
slope from LiDAR and recorded width. For a manual wheelchair 5.7% is a barrier. It adds what theirs does not:
main streets with no sidewalk, 37.4 km of them.

_Missing._ Kerbs, recorded at 5 of 388 crossings, and steps, poles and slope across the path. A Field form
collects them.

### PULSE: how the city moves

_Theirs._ Counters, timetables and live vehicles in one view. Every figure is labelled Counted,
Estimated, Live, Scheduled or Assumed. A zero from a counter is treated as missing, a sudden lasting
change as a new series, and estimates are tested against simply repeating last week.

_Ours._ Not possible yet: no cycling or walking counts were found for Prince George, only the places
where traffic is counted. The labels are used: the four tools here say what is Recorded, Measured, Estimated or
Assumed.

### STAND: secure bike parking

_Theirs._ Staged sites for bike docks in seven centres and on the university's campuses: three to
start, two when those are busy, others later.

_Ours._ [Bike parking](bike-parking.md) stages sites in the same way for downtown, UNBC, CNC and the hospital. Theirs
could not be read in detail, so how sites are chosen is our own: by the businesses or buildings within a walk.

_Missing._ Any number of riders. Nobody has counted bikes there.

## What they do that every tool of ours could

- **Say what kind of number it is**, beside the number.
- **Show what is not known** as its own colour, never as zero or as fine.
- **Give an estimate a range.**
- **Number the releases** and keep the old ones, with downloads.
- **A Limits section written for a reader**, on every tool.

The four tools here do all of these, each in its own way. Older releases are kept in the repository's
history and not yet offered on the page. City access gives a firmness to its build order and not a range to its shares.

## Suggested order

1. Check all four with people who know the city: the clinic list, the top ten links, a few steep sidewalks, the
   first three bike parking sites.
2. Collect kerbs with the Field form, starting around the hospital and downtown.
3. Ask the city for counter data. PULSE, ridership in the build order and the second stage of bike parking all
   wait on it.
4. Trees for the rest of the city, once the numbers from South Fort George have been checked on site.
5. A second city, once the timetable and cycling graph builders take a city as a setting.
