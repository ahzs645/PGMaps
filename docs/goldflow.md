# Creek gold model

Open `/dev/goldflow` from the development library. It lets modelled gold grains
go in a creek and shows where the water leaves them: in steady flows, through a
season of floods, and beside what drilling found under the bed.

It covers what [goldflow](https://github.com/amirrad98/goldflow) by amirrad98
does (read at commit `1f0953f`), on PGMaps' own panes.

## Its code and data are not in this repository

goldflow has **no licence**. Nothing in `src/lib/goldflow` is copied or
translated from it. The code was written from goldflow's method documents and
the papers they cite, without opening its source. Keep it that way: do not open
its Python or JavaScript to settle a question here.

Its Wingdam study holds logs, collars and magnetics taken from ARIS assessment
reports, which the Province has not said may be republished. Never commit those
files or a fixture cut from them. Tests use made-up rows. The browser reads the
study from goldflow's repository at the commit in `studyFiles.ts`.

## Studies

| `?study=` | What it is                                                                 |
| --------- | -------------------------------------------------------------------------- |
| (none)    | A made-up creek, holes, survey and flows (`creek.ts`). Works offline.      |
| `wingdam` | Lightning Creek at Wingdam, read from GitHub when chosen.                  |
| `own`     | A folder, zip or loose files a person opens. Read on the device, not kept. |

A study of one's own uses goldflow's file names. Only `network.csv` is needed.
`study.json` may give `{ "name", "crs" }`; without a map projection the creek is
drawn on a plain sheet, with no basemap or terrain.

## Tabs

- **Steady flows**: the same grains in each flow, played on the map, with the bed
  level, depth and pull on the bed along the creek.
- **Floods and storage**: daily flows run one or more times over. Grains at rest
  after the days they are let go are followed; one counts as still there only
  while it never moves again. Grains start at the top, all along the creek or in a
  stretch of it, and can be followed from a later day. A study with several
  seasons can also run them one after another, with a table year by year.
- **Underground**: the [drillhole explorer](drillhole-explorer.md)'s 3D view, log
  and hole bar on the study's holes (`useHoleSet`), with a section along the creek.
- **Sensitivity**: the flow and roughness varied at random, the flood run
  repeated under other seeds, and the same runs over beds read in different ways
  (`bedCases` in `settings.ts`).

**Zones** cuts the creek, 20 equal parts to begin with, and lets each edge be moved,
split or joined. Moving an edge only counts the finished runs again (`zones.ts`), so
no grain takes another path because of it.

**Seen at the creek** (`evidence.ts`) marks stones people described and flows read
with a meter, on both maps.

`view`, `flow` and `hole` are in the address. Runs go to `runs.worker.ts`.

## What it must keep saying

- The grains are made up by the model. No result is a grade, a resource or a
  place to dig.
- Nothing is calibrated against tracer grains.
- **Rock at** is the depth the study reports. WD14-RC01 logs phyllite, but its
  authors gave no contact, so the page says none is given. Only a study with no
  `collars.csv` takes the first logged rock instead.
- The rock line in the section is an estimate between holes, not a mapped surface. It carries the depth to rock
  (`rockLevelAt`, on the drillhole explorer's `spread.ts`) and takes it off the creek bed. The pane's help says how far
  out it was with each hole hidden in turn.
- Water speed, depth and pull on the bed are each reach's own steady values. The water is not animated: the moving
  dots are grains.
- The study's faults step the beds in 3D (_Layers between holes_, `docs/drillhole-explorer.md`).
- The beds side by side are what-ifs too. Nobody has measured how open this gravel is.
- The 2D water has no run for most days of 1940. Those days are worked out from the flows it has (`flowBetween`), and
  the page and report say how many.
- The months between the years in order are left out: the bed stays as it was.
- A mark whose place is a guess is hollow, and its card says why. The 1995 card appears at both places it might be.
- Cracks in the rock are a what-if. Nobody has measured any.

## Compared with goldflow's published figures

Checked once by hand, against the numbers in its documents:

| Figure                                                 | goldflow   | Here       |
| ------------------------------------------------------ | ---------- | ---------- |
| Main creek length                                      | 2,881.26 m | 2,881.26 m |
| Spring 1939, not moved since day 2: day 35 (16 seeds)  | 1,228.1    | 1,220.8    |
| Spring 1939, not moved since day 2: day 105 (16 seeds) | 759.3      | 759.8      |

Zone 8 (1,008 to 1,153 m), 16 seeds, share of grains never moved and its place among 20:

| Run                                       | goldflow   | Here       |
| ----------------------------------------- | ---------- | ---------- |
| Spring 1939 three times, let go at top    | 73.3%, 1st | 75.7%, 1st |
| The same, let go all along the creek      | 66.3%, 9th | 69.0%, 9th |
| The same, sand and silt in the bed's size | 3.6%, 15th | 3.9%, 15th |
| 1938 to 1940 in order, stones only        | 80.5%, 3rd | 84.7%, 3rd |
| In order, sand blocks gaps                | 80.4%      | 84.2%      |
| In order, sand also loosens it            | 42.6%      | 43.6%      |

The years in order are not like for like: goldflow's follow grains over the 2D mesh,
these follow them reach by reach.

Its random numbers differ, so runs agree in their averages, not grain by grain.

goldflow now calls the study the 1939 figures come from archived (its 0.2). Its
current headline figures use grain paths over the 2D mesh, which cannot be
repeated here (below).

## Left out

The output of goldflow's 2D water model is not in its repository, so grain paths
over the 2D mesh and its flow survey map cannot be shown. Its reach-by-reach 2D
averages are there, and **Water** in the storage settings uses them.

It also has these, which this page does not (looked at again on 29 December 2026,
commit `883e539`; that commit adds a viewer for finished results and no new method):
water temperature, sections across the creek, one grain's burial over time, and
building a creek from terrain.
