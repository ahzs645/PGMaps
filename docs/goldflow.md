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
  while it never moves again. The creek is cut into 20 equal zones.
- **Underground**: the [drillhole explorer](drillhole-explorer.md)'s 3D view, log
  and hole bar on the study's holes (`useHoleSet`), with a section along the creek.
- **Sensitivity**: the flow and roughness varied at random, and the flood run
  repeated under other seeds.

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
- Cracks in the rock are a what-if. Nobody has measured any.

## Compared with goldflow's published figures

Checked once by hand, against the numbers in its documents:

| Figure                                                 | goldflow   | Here       |
| ------------------------------------------------------ | ---------- | ---------- |
| Main creek length                                      | 2,881.26 m | 2,881.26 m |
| Spring 1939, not moved since day 2: day 35 (16 seeds)  | 1,228.1    | 1,220.8    |
| Spring 1939, not moved since day 2: day 105 (16 seeds) | 759.3      | 759.8      |

Its random numbers differ, so runs agree in their averages, not grain by grain.

goldflow now calls the study these figures come from archived (its 0.2). Its
current headline figures use grain paths over the 2D mesh, which cannot be
repeated here (below).

## Left out

The output of goldflow's 2D water model is not in its repository, so grain paths
over the 2D mesh and its flow survey map cannot be shown. Its reach-by-reach 2D
averages are there, and **Water** in the storage settings uses them.

It also has these, which this page does not (looked at again on 29 December 2026,
commit `883e539`; that commit adds a viewer for finished results and no new method):
comparing assumptions about the bed side by side, choosing where grains start and
from which day they are followed, real years one after another, movable zone edges,
its field readings on the map, water temperature, sections across the creek, one
grain's burial over time, and building a creek from terrain.
