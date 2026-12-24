# BC drillhole explorer

Open `/dev/drillholes` from the development library. It shows BC mineral
drillholes, assessment reports whose drilling is not digitized, and coal
boreholes, on a map with a table. A chosen hole opens beside them with every
hole of its report in 3D, and its geology log and assays by depth.

## The data is never in this repository

The provincial sources carry no licence that lets this public site republish
them. The page therefore opens a **data package**: one zip the person has. Never
commit a package, its tables or a fixture cut from them; `package.test.ts` uses
made-up rows. If the Province gives permission, record it here before changing
this.

The package is read on the device and kept in this browser
(`pgmaps-drillholes-v1`, listed in `STORE_CATALOGUE` as work, since the site
cannot fetch it again). **Remove** deletes it, **Open another** replaces it, and
a file that fails to read leaves the open one as it was.

## Package format, version 1

A zip with `manifest.json` (`format: "pgmaps-drillholes"`, `version: 1`, `made`
as an ISO date) and these CSV files, each with a heading row. Extra columns and
files are ignored.

| File                               | Columns read                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `collars.csv`                      | `id, ar, name, lon, lat, elev, az, dip, len, date, nl, na`, and `flags` if there (one row per hole) |
| `reports.csv`                      | `ar, year, lat, lon, work, holes, files, name` (one row per assessment report)                      |
| `coal.csv`                         | `year, lat, lon, name, prop, depth, rpt`                                                            |
| `logs-00.csv` to `logs-15.csv`     | `id, from, to, group, unit`                                                                         |
| `assays-00.csv` to `assays-15.csv` | `id, from, to, Au, Ag, Cu, Mo, Zn, Pb` (parts per million)                                          |

- `ar` is the report number. **A hole's log and assays are in part `ar` mod 16**,
  not its own `id` mod 16.
- Bit 1 of `work` means the report describes drilling; `holes` counts its
  digitized holes. _Not digitized yet_ is drilling with no digitized holes.
- `nl` and `na` count a hole's log and assay rows. Lengths, depths and elevations
  are metres; `dip` is negative down.
- `group` is an index into `GROUPS` (`src/lib/drillholes/sites.ts`).
- A record with no coordinates is left out.

- `flags` adds up 1 (no elevation recorded; `elev` is a stand-in and is not shown),
  2 (starts underground), 4 (the report measured the hole's direction at depth,
  and the database leaves that out) and 8 (azimuth from a local grid).
- **An assay of 0 means not detected**; an empty one means not assayed. Nearly
  every 0 is a result below the laboratory's limit. About 31, in the eight 1949
  holes of report 44, are zeros the report itself gives. Never label a 0 as a
  grade, or treat an empty result as 0.

## How the record is worked out

These rules are PGMaps' own. Do not port code from GPL drillhole tools
(Baselode is one): PGMaps is MIT.

- **Straight holes.** A hole is a straight line from its start direction, since
  the database has no downhole surveys.
- **Overlapping samples** (`withoutOverlaps`): the shortest sample speaks for its
  depth, and samples of the same length are averaged, so no metre counts twice.
- **Best intervals** (`bestIntervals`): samples at or above the cut-off, joined
  across up to 3 m of lower rock while the average still reaches the cut-off,
  and never across depth that was not assayed. They are listed by grade times
  length. Length is along the hole. True thickness needs the direction of the
  mineralized body, which the data does not have, so the page never states it.
- **Grade classes and cut-offs** (`grades.ts`) are for reading a picture. They
  are not economic cut-offs.
- **Warnings** (`checks.ts`): a warning is a fault in the record that can change
  what it says, such as overlapping rows or a missing elevation. A note is a
  limit of the drawing.
- **Slice** (`geometry.ts`): a vertical slab through a point, by bearing, offset
  and width. Holes outside it stay as faint lines and cannot be chosen.

- **Estimate between holes** (`estimate.ts`): one metal, worked out from distance
  alone. Samples are averaged into 2 m lengths, used where at least half the
  length was assayed; not detected counts as 0. The richest 2% are capped, so one
  sample cannot colour the ground round it. A cell averages the 12 nearest lengths
  by distance squared, at most 3 from one hole, and is empty unless two holes are
  in reach. **It must keep its check beside it**: each hole is hidden in turn and
  estimated from the others, and the page says how often the estimate was right.
  That is often poor. Call it an estimate between holes; never use the words
  resource, reserve, tonnage or value for it. It runs in a worker in the browser,
  phones included. Hiding each hole in turn on the real package, ordinary kriging,
  a flattened search and distance to the first or third power did no better, and
  the same loop compiled to WebAssembly was two to three times faster on work that
  already takes well under a second. So neither was added.
- **Charts** (`summary.ts`): grade by rock counts metres that are both assayed and
  logged, split evenly where rows overlap. Two metals are compared by rank, so one
  very rich sample does not decide it, and only where both were assayed.
- **Highest sample** colours the map from every assay in the package. It reads
  them all once, the first time a metal is chosen.

## Geophysics

The magnet button in the map's title bar draws a magnetic or gravity map under the
holes ([Geophysics rasters](geophysics-rasters.md)). Nothing is read until it is
switched on. Pointing at a hole then gives the reading there. These grids are public
and ship with the site; the holes still never leave the browser.

## Layouts

The page is a `DashboardWorkspace` (`docs/shared-ui.md`, _Chart dashboards_). Its
panes and presets are in `workspace.ts`. The 3D view, log and charts wait until a
hole is chosen; a layout that hides both the map and the table shows them until
then. On a phone the hole's panes come before the map and table. The filters and
the open hole share one bar; what colours the map is in the map's own title bar.

## Code

- `src/lib/drillholes/package.ts` reads and checks a package, `sites.ts` turns it
  into map records and logs (both free of DOM access), `packageStore.ts` keeps it.
- `src/lib/drillholes/intervals.ts`, `grades.ts`, `checks.ts`, `geometry.ts`,
  `estimate.ts` (run in `estimate.worker.ts`) and `summary.ts` hold the rules
  above, tested in `analysis.test.ts` and `summary.test.ts`.
- `src/pages/dev-drillholes/` holds the opening screen and the explorer:
  `HoleBar.tsx` and `Findings.tsx` (the open record and its warnings),
  `Underground.tsx`, `EstimateBar.tsx` and `holesScene.ts` (3D), `Geophysics.tsx`, `DepthLog.tsx` and
  `LogStrip.tsx` (best intervals and the log), and `ReportCharts.tsx`. The metal,
  colours and marked depth the panes share live in `useHoles.ts`. The table is
  `BcerTable`.
- URL: `view` (`reports` or `coal`; holes otherwise) and `hole`, the record's id.
