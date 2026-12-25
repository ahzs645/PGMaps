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
- **What is known of a direction** (`directionOf` in `checks.ts`): _recorded_ when
  the start direction is there and nothing says more was left out; _partly an
  estimate_ with no direction, no compass direction, one from a local grid, or
  readings at depth that the database leaves out (about half the holes). The bar
  says which beside the direction, and 3D draws the estimates broken. No other
  viewer looked at draws this; they warn in a table.
- **The ground** (`ground.ts`, `useGround.ts`): Mapterhorn's elevation tiles, which
  the app's other 3D maps use, over at most 4 km either side of the holes' middle.
  Only tile squares are asked for, never a hole's position. The elevation map is
  moved up or down by the middle difference to meet the recorded elevations, and
  **the recorded elevations are never changed**. Every hole with one was compared
  (December 2026: 6,384 holes in 462 reports, tiles of zoom 12): half were within
  4.5 m of the map as recorded, 90% within 19 m and 6% over 30 m off. Moved to meet
  its report, half were within 2.5 m and 4% over 30 m off. A hole with no elevation
  starts on the ground (617 holes). Four warnings (`checks.ts`): a hole over 30 m
  from the moved ground; a report whose ground had to be moved over 30 m, which
  would else hide its error; elevations that look like metres converted from feet by
  mistake (`elevationFactor`: at least 3 holes, all off as recorded and all meeting
  the ground with that undone; two reports); and one elevation for every hole over
  ground that varies by more than 30 m (four reports). With no tiles the holes hang
  from a flat grid.
- **Use ground height** (`placeHoles`, `isDoubtful`) starts a report's holes from the
  ground in place of their recorded elevations, in the drawing only. It is offered
  where one of those warnings applies and a hole would move 5 m or more, and is on
  from the start only for the unit mistake, the one case where the elevations are
  known to be what is wrong. Elsewhere the hole's place may be, and the ground there
  no better. While on, the grid's label says the holes were moved and the warnings say
  so too: never move them without both. Underground holes keep their distance from the
  middle of the others.
- **Overlapping samples** (`withoutOverlaps`): the shortest sample speaks for its
  depth, and samples of the same length are averaged, so no metre counts twice.
- **Best intervals** (`bestIntervals`): samples at or above the cut-off, joined
  across up to 3 m of lower rock while the average still reaches the cut-off,
  and never across depth that was not assayed. They are listed by grade times
  length. Length is along the hole. True thickness needs the direction of the
  mineralized body, which the data does not have, so the page never states it.
  `usefulCutoffs` offers only the cut-offs a sample in this hole reaches and that
  give a different answer; with none, there is no box.
- **Grade classes and cut-offs** (`grades.ts`) are for reading a picture. They
  are not economic cut-offs.
- **Warnings** (`checks.ts`): a warning is a fault in the record that can change
  what it says, such as overlapping rows or a missing elevation. A note is a
  limit of the drawing.
- **Slice** (`geometry.ts`): a vertical slab through a point, by bearing, offset
  and width. Holes outside it stay as faint lines and cannot be chosen.

- **Estimate between holes** (`estimate.ts`): the chance that one metal reaches the
  chosen grade, not a grade. Samples are averaged into 2 m lengths, used where at
  least half the length was assayed; not detected counts as 0. The lengths are ranked
  and the ranks placed on a bell curve, so a few rich samples weigh no more than they
  should, and each cell is worked out by simple kriging from the 24 nearest lengths,
  at most 4 from one hole. It is empty unless two holes are in reach. The nugget (0.4)
  and range (120 m) are fixed. **It must keep its check beside it**: each hole is
  hidden in turn, and the page says how often what the others called likely (a chance
  of a half or more) was right, in one line. The counts, and that it is no mineral
  resource estimate, are behind the (i) on that line: never drop either. **Only an
  estimate its check bears out (`isBorneOut`: right at least half the time) is drawn
  solid**; the rest stays faint. It opens on the highest grade, up to the middle one,
  that passes. Call it an estimate between holes; never use the words resource,
  reserve, tonnage or value for it. It runs in a worker, phones included.
- **Why chances** (December 2026, hiding each hole on the real package, gold and
  copper): no method was much better at telling rich ground from poor. Inverse
  distance to the first, second or third power, on grades or their logarithms;
  kriging fitted to each report; a search flattened or stretched along the best
  direction: all ranked the hidden lengths about alike. Kriging of the ranks was
  better at saying how sure it is, which is what is drawn: over every report, likely
  was right for 69% of gold lengths at 0.1 ppm and 81% of copper at 200 ppm, and
  0.5 ppm gold for 54%. It is still wrong more often than right in about one report
  and grade in six. Fitting the nugget and range to a report, or to its own check, did
  no better, so neither was added.
- **Charts** (`summary.ts`): grade by rock counts metres that are both assayed and
  logged, split evenly where rows overlap. Two metals are compared by rank, so one
  very rich sample does not decide it, and only where both were assayed.
- **Highest sample** colours the map from every assay in the package. It reads
  them all once, the first time a metal is chosen.

## Reading the 3D view and the log

- **The key lists only what the holes shown have**, and names a direction only when
  one is partly estimated. Closed, it is the colours and the range of grades; open,
  it stays clear of the ground's credit. Pressing a rock's colour there changes it on
  the whole page (`useRockColors.ts`, kept in this browser). Grade colours are a scale
  and are not changed.
- **Rock and a metal together**: rock is the colour, grade the thickness
  (`withGrades`). In the log they are always side by side.
- **Rock patterns** (`patterns.ts`) are drawn over the colours in the log and the key,
  after the signs geologists use, in black or white by the colour under them. The
  button under the log turns them off (kept in this browser). The 3D bars are about
  12 pixels wide, too thin for a pattern to read, so they have none.
- **One button holds the 3D view's settings** (`ViewSettings.tsx`): the estimate and
  its limits, the slice, ground height, heights and ground. It counts those in force. The pane keeps
  only what is read or dragged while looking: the colour dropdown, how far to trust
  the estimate, and a slice's place. The key is one strip in the corner
  (`ViewKey.tsx`), pressed for every colour by name. Do not add rows above or below
  the view.
- **The estimate is drawn as smooth surfaces** (`shells.ts`) round chances of 30%,
  50% and 75%: a haze where the grade is possible round a body where it is likely.
  Smoothing may change how it looks, not where it is: a surface stays between the cell
  middles it parts, a thin layer at a slant is mended with cells that touch it (it
  would else be full of pinholes), and nothing is drawn above the ground, shown or
  hidden. Do not blur the chances to make it smoother. With a slice on, the surfaces
  give way to the cut itself, fading with the chance and at the edge of the estimate.
  Holes are drawn at half their width while the estimate is on, or many would hide it.
- **Heights and ground** stretch every height 2, 3 or 5 times and
  set how solid the ground is, down to hidden. Stretching is a matter of drawing only
  (`stretched` in `geometry.ts`): picking, slices and depths stay in true metres, and
  the grid's label says so while it is on, since a stretched hole looks steeper than
  it is.
- **The depth under the pointer shows in both** the log and the 3D view, whichever it
  is in (`pointing.ts`, outside React so a moving mouse redraws only those two).
- Bars keep about the same width on screen as the camera moves, no thicker than 8% of
  their hole, and each hole's start is a dot of fixed size: holes of 30 m spread over
  kilometres were discs nobody could read. The camera opens on the chosen hole and
  what lies within six of its lengths, or on every hole where that is little further
  away; the corner button shows every hole.
- **The log opens on what was read** (`depthView.ts`): the whole hole, or down to the
  last reading where that is under 85% of it. It zooms from 5 m to the whole hole by
  wheel, pinch, buttons or `+`, `-` and `0`, and is drawn at most 16 pixels a metre,
  so a short hole is a short log.
- **Pointing at or marking a depth must never move the log.** What is there is said in
  the head, which keeps its height; nothing is added under the log.
- _All metals_ is for seeing which metals rise together; a metal's name opens it alone.
- Explanations go behind a pane's options button or an (i), not on the page. On a
  phone the open hole's facts stand without their names, and its warnings are a count.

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
- `src/lib/drillholes/intervals.ts`, `grades.ts`, `checks.ts`, `geometry.ts`, `ground.ts`, `depthView.ts`,
  `estimate.ts`, `shells.ts` (each run in a worker beside it) and `summary.ts` hold the rules
  above, tested in `analysis.test.ts` and `summary.test.ts`.
- `src/pages/dev-drillholes/` holds the opening screen and the explorer:
  `HoleBar.tsx` and `Findings.tsx` (the open record and its warnings),
  `Underground.tsx`, `EstimateNote.tsx`, `ViewSettings.tsx`, `ViewKey.tsx`, `paints.ts` (colours and the key) and `holesScene.ts` (3D), `Geophysics.tsx`, `DepthLog.tsx` and
  `LogStrip.tsx` (best intervals and the log), and `ReportCharts.tsx`. The metal,
  colours and marked depth the panes share live in `useHoles.ts`. The table is
  `BcerTable`.
- URL: `view` (`reports` or `coal`; holes otherwise) and `hole`, the record's id.
