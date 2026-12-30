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
| `terrain` | A creek drawn on the page from bare ground (below).                        |

A study of one's own uses goldflow's file names. Only `network.csv` is needed.
`study.json` may give `{ "name", "crs" }`; without a map projection the creek is
drawn on a plain sheet, with no basemap or terrain. `temperature.csv` (`date`, `mean_c`)
gives the water's temperature by day, and `elevation.tif` the bare ground.

### A creek from terrain

`DrawCreek` follows bare ground downhill (`terrain.ts`, on `src/lib/watershed/flow.ts`)
and makes a creek the rest of the page can run, or saves it as `network.csv`. It takes a
GeoTIFF of elevations in metres in a map projection, a made-up ground, or Wingdam's
LidarBC file. Work runs in `terrain.worker.ts`, which keeps the drainage, so a changed
setting only traces again.

- It goes up from the biggest stream leaving the terrain. A river that comes in over the
  edge needs its top chosen: the ground outside is not counted, and at Wingdam a gully
  inside looks like the bigger stream. Its button starts from the top in goldflow's
  `network.csv`; the same file opened by hand does not.
- Widths are one number, or read from the ground 0.35 m above its low line.
- A reach whose ground rises downstream is given the least fall, and the page counts them.
- Tables by reach picked beside the terrain are left out: they are about other reaches.

## Tabs

- **Steady flows**: the same grains in each flow, played on the map, with the bed
  level, depth and pull on the bed along the creek.
- **Floods and storage**: daily flows run one or more times over. Grains at rest
  after the days they are let go are followed; one counts as still there only
  while it never moves again. Grains start at the top, all along the creek or in a
  stretch of it, and can be followed from a later day. A study with several
  seasons can also run them one after another, with a table year by year. **One grain**
  (`story.ts`) shows the gravel over a single grain by day and each place it lay.
- **Across the creek**: the bare ground cut square across any reach (`section.ts`), with
  the level each flow would reach over that shape beside the model's plain box of a
  channel, and the two widths along the whole creek. Wingdam's ground is a 10 MB
  download, so it is asked for first.
- **Underground**: the [drillhole explorer](drillhole-explorer.md)'s 3D view, log
  and hole bar on the study's holes (`useHoleSet`), with a section along the creek.
- **Sensitivity**: the flow and roughness varied at random, the flood run
  repeated under other seeds, and the same runs over beds read in different ways or in
  water of other temperatures (`bedCases` and `temperatureCases` in `settings.ts`).

**Water temperature** (`temperature.ts`) changes how thick the water is, and so how fast fine
grains settle and what moves them. It is one number, or each day's own where a study has them.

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
- Wingdam's water temperatures were logged in 2018, 7.8 km downstream, and are laid on other years by the day.
- Airborne laser stops at the water. Where the creek ran when it was flown, a section shows the water's surface, and
  the bed is lower.
- A creek drawn from terrain is a reading of the ground's shape. Nobody has checked its route.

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

Water temperature, spring 1939 three times, 16 seeds, grains left when each day has its own temperature in
place of 20 °C. Both fall, by different amounts. goldflow's are from its runs over the 2D mesh, so these are not like
for like either:

| Zone | goldflow       | Here         |
| ---- | -------------- | ------------ |
| 8    | 50.50 to 49.63 | 79.4 to 72.6 |
| 18   | 43.25 to 39.94 | 56.3 to 53.8 |

A creek drawn from Wingdam's terrain with goldflow's top chosen lies a median 2.1 m from goldflow's route (at most
37 m) and falls 37.0 m, to its 36.8 m. The lowest ground at its 580 sections is within 0.1 m of the level in its table
at most of them.

Its random numbers differ, so runs agree in their averages, not grain by grain.

goldflow now calls the study the 1939 figures come from archived (its 0.2). Its
current headline figures use grain paths over the 2D mesh, which cannot be
repeated here (below).

## Left out

The output of goldflow's 2D water model is not in its repository, so grain paths
over the 2D mesh and its flow survey map cannot be shown. Its reach-by-reach 2D
averages are there, and **Water** in the storage settings uses them.

Everything else in it was here when last looked at, on 29 December 2026 (commit `883e539`; that commit adds a viewer
for finished results and no new method).
