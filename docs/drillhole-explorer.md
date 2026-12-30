# BC drillhole explorer

Open `/dev/drillholes` from the development library. It shows BC mineral
drillholes, assessment reports whose drilling is not digitized, and coal
boreholes, on a map with a table. A chosen hole opens beside them with every
hole of its report in 3D, and its geology log and assays by depth.

## The data is never in this repository

The provincial sources carry no licence that lets this public site republish
them. Open a **data package** from a local folder or zip file. Never
commit a package, its tables or a fixture cut from them; `package.test.ts` uses
made-up rows. If the Province gives permission, record it here before changing
this.

The package is read on the device and kept in this browser
(`pgmaps-drillholes-v1`, listed in `STORE_CATALOGUE` as work, since the site
cannot fetch it again). **Remove** deletes it, **Open another** replaces it, and
a file that fails to read leaves the open one as it was.

## Package format, version 1

A folder or zip with `manifest.json` (`format: "pgmaps-drillholes"`, `version: 1`, `made`
as an ISO date) and these CSV files, each with a heading row. Extra columns and
files are ignored.

| File                               | Columns read                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `collars.csv`                      | `id, ar, name, lon, lat, elev, az, dip, len, date, nl, na`, and `flags` if there (one row per hole) |
| `reports.csv`                      | `ar, year, lat, lon, work, holes, files, name` (one row per assessment report)                      |
| `coal.csv`                         | `year, lat, lon, name, prop, depth, rpt`                                                            |
| `logs-00.csv` to `logs-15.csv`     | `id, from, to, group, unit`                                                                         |
| `assays-00.csv` to `assays-15.csv` | `id, from, to, Au, Ag, Cu, Mo, Zn, Pb` (parts per million)                                          |
| `sections.csv` (may be left out)   | `ar, section, line, kind, name, lon, lat, elev` ([Cross sections](#cross-sections))                 |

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
- Drop rows with a missing, negative, equal or reversed depth interval. The map and
  the log both leave out negative or non-numeric grades (including a qualifier in
  a numeric column). Show the counts in the hole's warnings. The source stays intact.

## Building a drillhole report

Choose a mineral hole and **Build report**. The initial selection covers every hole
in its assessment. **Include** switches between this set and the open hole. Choose the
metal, then a part of the report to preview it. The checkboxes choose what goes in
the narrative. The overview stays in every report. Edits to the title, contents and
drawing options last for this dialog. The source package stays unchanged.

- GraphKit plots recorded coverage, rock and grade summaries, and, where the
  data support them, readings by depth and recovery. Use the figure controls
  to edit a separate chart or download it on its own.
- Document Kit builds the HTML and Word editions. The PDF uses the Word layout,
  with the physical page fragments retained on archive links. The narrative
  includes the selected drawing. Tables show up to 60 entries per table.
  The evidence CSV contains every accepted log and sample in the selection.
- **Map or section** lists the supplied sheets and the available calculated
  drawings. **Locate evidence** searches the links on the selected sheet. It
  briefly highlights one mark in the preview. The ring stays out of every file.
  Save a drawing as SVG, vector PDF, PNG or its JSON data. The separate atlas
  export includes all supplied sheets in file order, independent of the
  narrative checkboxes. A source sheet can link back to a related section or plan.
  The links in standalone vector files open the provincial evidence.
- **Angled logs · PDF** draws each usable hole in its own dip plane. A collar plan
  precedes the logs when at least one included position can be shown. These
  are separate profiles with independent origins, even when elevations or
  azimuths are unavailable. The menu gives the included count before saving.
  The renderer accepts lengths from 0.01 through 100,000 m and dips from
  −90° through +90°. Profiles show the same metal and label settings as the
  report. Positions marked disputed are omitted from the plan.
- **Plan and sections · PDF** saves a plan first, followed by the sections that
  explicitly reference it in the package. The plan page must identify a single
  drawing. A section retains its own endpoints when the plan gives different
  coordinates. The current drawing keeps the selected style and the other
  sheets keep their default style. Labels and grid apply across the set.
- Calculated plans use one recorded UTM zone and datum, or a local frame when
  the selection lacks a common grid. Cross sections use an axis through the
  open collar, with a bearing measured clockwise from north. Choose **Axis**
  on either calculated view to rotate the line marked X–X′. Its ends give the
  limits on both sheets. The axis runs from X towards X′ and positive lateral
  offsets are to the right when looking along it. The farthest
  offset gives the largest distance hidden by projection. The straight dip
  profile of a single hole can be drawn without an azimuth. The maps make no
  interpolated geological boundaries between holes.
- **Section through** moves the origin to another mapped collar. **Collar distance** limits projected traces to a perpendicular distance from either side of the plane. This applies at the collar. The whole trace is then projected. The plan retains the wider context, with grey symbols for holes outside the selection. Adjust the distance or the axis if no eligible trace remains. **Section offsets · CSV** lists signed offsets and inclusion decisions for the entire selection. Along-axis distances in that file start at the chosen collar. The drawing starts at X. Disputed positions have blank distances.

### Optional evidence columns

All v1 tables and their required columns stay in place. Add any of these columns
to attach evidence. URLs use the physical PDF page, e.g.
`https://apps.nrs.gov.bc.ca/pub/aris/Report/12345a.pdf/#page=12`.
The reader accepts only this ARIS host and the same numeric assessment number,
including volume suffixes. A link is only opened at the reader's request.

| Table                                  | Optional columns                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Collars                                | `source`, `position` (a caution), `easting`, `northing`, `zone`, `datum`, `spatial`                                       |
| Logs                                   | `source`                                                                                                                  |
| Assays                                 | `source`, `tag`, `certificate`, `certificateAu` through `certificatePb`, `limitAu` through `limitPb`, `check`, `recovery` |
| Components of a reported gold interval | Assay columns plus `intersection`, `components`, `reportedAu`, `reportedRecovery` and `summary`                           |

Use `spatial=exclude` to withhold a disputed position from calculated report
plans and sections. Keep the reason in `position`. Each certificate override
applies to its named metal. Limits are positive ppm values attached to a
non-detect. Recovery is a percentage and can exceed 100. The package's gold
check is one of `matched`, `different`, `provisional`, `missing` or `limit`.

For gold, repeat the printed summary and expected component count on every
component of an intersection. The calculation groups by hole and interval ID.
It requires unique tags and adjacent intervals with positive gold values.
It weights each component by length, keeping the printed values alongside the
result. A missing recovery only withholds the recovery calculation. Matching
laboratory evidence requires page links and a matching check for every tag.

### Optional drawings

An optional `figures-<report>.json` beside the manifest is an array of drawings.
The app reads it on demand. A malformed file leaves the calculated drawings
and the tables available. The file limit is 16 MiB, 48 drawings, 40,000 marks
and 240,000 vertices including interior rings. Store coordinates and text only.
See `src/lib/drillholes/sheets.ts` for the validated format. This fictitious
example shows the shape of a section and its independent plan measurements.

```json
[
  {
    "title": "Sample section",
    "kind": "section",
    "grid": "Local grid",
    "source": "https://apps.nrs.gov.bc.ca/pub/aris/Report/12345a.pdf/#page=12",
    "note": "Projected trace. The printed plan ends 8 m farther east.",
    "ends": [
      [0, 0],
      [100, 0]
    ],
    "letters": ["A", "A′"],
    "plan": {
      "ends": [
        [0, 0],
        [108, 0]
      ],
      "source": "https://apps.nrs.gov.bc.ca/pub/aris/Report/12345a.pdf/#page=11"
    },
    "denominator": 1000,
    "marks": [
      {
        "kind": "band",
        "points": [
          [20, 130],
          [70, 80]
        ],
        "color": "#acd6e8",
        "key": "Example unit",
        "source": "https://apps.nrs.gov.bc.ca/pub/aris/Report/12345a.pdf/#page=14"
      },
      { "kind": "collar", "points": [[20, 130]], "color": "#222222", "label": "Example hole" }
    ]
  }
]
```

- Maps use easting and northing in metres. Sections use distance from the first
  endpoint along the section and elevation. **Mine cross section** draws a
  north-up inset comparing plan and section endpoints when both are supplied.
  `ticks.x` and `ticks.y` can give the original increasing tick coordinates.
  `ticks.easting` labels the distance ticks by projected grid easting.
  Both axes keep the same scale. `denominator` requests a standalone print
  ratio. Print at actual size. Oversize sheets fall back to the scale bar.
- `profile` gives a straight, true-length axis from the collar at `[0,0]`.
  An angled log uses `unit` on each band and the sample `span` on each dot.
  The sample point lies halfway along the span. Column widths are symbolic.
- Map polygons may have interior `rings`. A dot's `hollow` marks a non-detect.
  Marks can carry a log or field `source` and a `certificate`. Where two
  marks coincide with different destinations, use the evidence selector.
  There is no single unambiguous click target for the pair.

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
  and range (120 m) are fixed. **Only recorded directions** leaves out uncertain
  paths for the calculation and its check. It keeps all traces in view. This does
  not verify the elevations or supply downhole surveys.
- **Checking the estimate** (`holdOut`): hide each whole hole before ranking the
  remaining lengths and locating the cut-offs on that curve. Fit the drawing to
  all eligible holes separately. A hidden length can be tested only with two
  other holes in reach. Keep coverage (tested / eligible), precision (correct /
  likely) and recall (correct / measured hits among tested lengths) together.
  Likely means a chance of at least half. The (i) gives counts, grid spacing
  and the statement that this is not a mineral resource estimate. The figures
  describe this report at the chosen cut-off. Nearby lengths are correlated.
- **Solid colour** (`isBorneOut`): require 50 tested lengths and 10 likely calls
  across at least two hidden holes, with half or more of those calls correct.
  These are display safeguards. Even a passing check may miss most hits. Open
  on the highest passing grade up to the middle one with enough cells, otherwise
  the lowest. Keep the others faint. Call it an estimate between holes. Never use
  resource, reserve, tonnage or value to describe it. It runs in a worker.
- **Interpolation checks** in the explorer header or the Dev Library
  (`/dev/drillholes?check=1`) runs `validation.ts` in a worker on the open package.
  Closing the dialog cancels a run. Completed results remain available until
  the package changes or the explorer closes. Choose the metal and cut-off to
  compare search distances. The **3D** button opens the report with the most
  tested intervals among those meeting the solid colour rule at that setting.
  If none qualify, it opens the most tested report with faint estimates. The 3D
  view checks that report alone and may use terrain corrections. The CSV contains
  aggregate results for all settings. Missing ratios are blank.
- **Run the same checks from the command line** with
  `npx tsx scripts/drillholes/check-estimates.ts /path/to/bc-drillholes-package.zip`.
  This writes aggregate JSON to stdout for every metal, cut-off (ppm) and reach
  (metres). It uses recorded heights with the flat fallback, no elevation tiles,
  all directions, and one model per report. Totals pool the lengths, so densely
  drilled reports count more. A ratio without a denominator is null. The same
  lengths appear in several settings. Never sum counts across settings.
- **Why rank kriging**: earlier comparisons on gold and copper found similar
  rankings with inverse distance and fitted kriging, but better probability
  estimates from kriging the ranks. Those historical checks used a shared rank
  transform. Re-run comparisons with the whole-hole exclusion above before
  choosing a new model. A wider reach changes which intervals can be checked.
- **Charts** (`summary.ts`): grade by rock counts metres that are both assayed and
  logged, split evenly where rows overlap. Two metals are compared by rank, so one
  very rich sample does not decide it, and only where both were assayed.
- **Highest sample** colours the map from every assay in the package. It reads
  them all once, the first time a metal is chosen.

## Layers between holes

`layers.ts` (its worker beside it, `spread.ts` for the interpolation) carries named layers from hole to hole: name the
bed in each log, then fill in between, with faults where they are mapped. The idea came from two videos on the _UK
Geological Model_, one person's own model built from British Geological Survey records. It is not the Survey's model.
The method here is ours and far plainer, and none of theirs was seen or copied.

- **A bed is a name met once per hole**, in the same order down most holes, in at least three holes and a tenth of
  them. In most reports the names are rock types that come again and again; those are never joined up, and only the
  loose ground is drawn.
- **Inverse squared distance** (Shepard 1968) from the nearest 12 holes, out to the chosen reach, where at least two
  speak, and only in the ground the holes surround. Loose ground goes by its **thickness below the ground**, rock beds by their **level**. Thickness was
  chosen in a trial that hid one hole at a time: at Cow Mountain (602 holes) it missed by a median 1.6 m against
  2.1 m for level, at Mink Creek by 2.4 against 20.4 m (41 holes) and 2.4 against 11.8 m (17 holes). The page's own
  figures run a little higher, because it hides the rest of the pad too.
- **Rock cannot start above loose ground** (`rockDepth`): a gap in the log, or a row that fits no kind of rock, is
  passed over when more loose ground comes right below it. A row sorted as rock ends it, so a driller's "clay and
  sandstone" still can.
- **A hole that stops short is a limit**, not a missing value: the bed must lie below its end. So is a bed worn away
  at the rock surface. Holes that pass through where a bed should be thin it out.
- **Rock beds step at mapped faults** (below); loose ground lies over them. The Province's faults and rock units
  (`mapped.ts`, on DataBC) are read only once layers are asked for. The request carries a box rounded out to 0.05°,
  never a hole's place.
- **Check it by hiding holes** (`LayerCheck`): each hole in turn with any within 10 m, so twins do not flatter it. The
  note gives each layer's median miss. A layer is drawn faint where fewer than five holes could be checked or one
  average for every hole did as well. Do not drop the figures: in folded ground a bed can be tens of metres out.
- After changing the rules, run `npx tsx scripts/drillholes/check-layers.ts /path/to/package.zip`. It prints totals by
  report, no holes.

### Matching logs to formations

**Matched formations** under the layers (`formations.ts`, `useStrata.ts`) names a log's rows by the units on the
Province's geological map, so that holes logged by different people share their beds.

- **Loose ground** is matched by what it is made of (till, gravel, lake clay and silt). Each hole keeps only the
  thickest stretch of each, or a name would come again and again.
- **Rock** is compared with the unit mapped at the hole and the older ones nearby. _Sure_: the log names the unit.
  _Likely_: the rock is one the mapped unit is described as having. _A guess_: only an older neighbour has it, or
  only the map speaks for it. Anything else is not matched, and its rows make no layer.
- The note gives the share of metres in each, and the log says each row's unit and why. Never show a match without
  its confidence.
- On eleven reports (December 2026) most reports were matched _likely_ for 75 to 99% of their metres and Cow Mountain
  was mostly guesses. Two did badly (59 and 95% not matched), where the hole sits on a unit the map does not describe.

### Faults

`faults.ts` gives a fault its name, kind and slope, and tilts the step in each bed with it.

- The Province's map (`GEOL_FAULT_LINE`) has **neither names nor slopes**. A slope comes from the fault's own record
  (`dip`, `dip_azimuth`) or from two or more cross sections. Failing those it is worked out from how the mapped
  line bends over the hills (`slopeOfTrace`, a plane fitted to the line on the ground read by `useFaultGround.ts`).
  It is given with its error, and only where it stands twice that clear of upright. The rest are upright.
- They are drawn as dark sheets, with a label for the longest that have something to say.

### Cross sections

`sections.ts` takes lines traced on a report's own sections as further evidence, from `sections.csv` in the package
or a CSV opened under View settings. Its columns are `ar, section, line, kind, name, lon, lat, elev`, one point in a
row, in order along the line. `kind` is `top`, where the named bed starts, or `fault`. In a file for one report `ar`
may be left out.

- The check hides a **whole section** at a time. In a trial on one report with eight sections 50 m apart, contacts
  were missed by 28 m where one average missed by 42 and 87.
- **There is no BC counterpart to a national set of cross sections.** None was found as data (December 2026); they are
  printed on maps and in reports, so they have to be traced.

### Deep layers

**Deep oil and gas wells** (`deepWells.ts`, `useDeepWells.ts`) draws formation tops from the BC Energy Regulator
down to about 4 km, in northeast BC only.

- **Never commit or serve the regulator's data**, or a fixture cut from it: it may not be passed on. The person
  downloads `drill_csv.zip` and opens it. A worker keeps the tops in this browser (`pgmaps-deep-wells-v1`).
- Only wells drilled straight down are used, the nearest 200. A formation missing from a well's list is unknown, not
  absent (`topsOnly`).
- Near Fort St John hidden wells were missed by 3 to 5 m, against 8 to 28 m for one average. In the foothills the beds
  are folded, most are missed by hundreds of metres, and they are drawn faint.

### Public water wells

**Public wells** (`AreaDialog.tsx`, `publicWells.ts`) opens any square of BC up to 10 km across as if it were a
package, from the drillers' logs on DataBC (Open Government Licence – British Columbia). The nearest 800 to the
middle are used. Depths there are in feet, and most wells have no elevation, so they start from the ground. Never ask
for an owner or an address. An area is not kept and never replaces the person's own package. It is one area at a
time, not a model of the province.

### Scanned logs

**Scanned log** (`ScanDialog.tsx`, `readScan.ts`, `scanned.ts`) reads a typed log into rows beside its page, to
correct and open.

- A PDF's own text is tried first; most ARIS files have it. If that gives no rows, or the file is a photo, the picture
  is read on the device with Tesseract (Apache-2.0) from this site's own files. **Always pass it our addresses**: by
  default it fetches from another company's server.
- The rock column is the first pair of depths with names beside them. Rows that do not follow on, or were hard to
  read, say so. Nothing is opened until the person adds the hole and its place.
- Checked against rows already digitized from the same pages (December 2026): the text of five files gave 942 of 1,080 beds, and 15 pages
  read from the picture alone 24 of 25. Some of the misses are end-of-hole marks. Handwriting and poor typescript
  cannot be read.

### Showing the layers

**Solid block** draws the layers as solid ground without the holes, the aerial photo (`usePhoto.ts`) can lie on the
ground or on the block, and the play button fills the layers in from the deepest (one by one, without growing, where
reduced motion is asked for). A layer its check does not bear out stays pale in the block. The dashed line on the log
is where rock starts (`rockDepth`).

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
- **Camera shortcuts** in View settings reset the view. Plan opens north up.
  Along opens the slice through the hole. Across cuts perpendicular to Along
  through the marked depth, or the midpoint. For near-vertical holes the
  reference is west to east. Plan and sections use parallel projection,
  including for picking. The vertical grid follows the slice. The chosen hole
  keeps a label, and the mark and pointer give downhole depth and the reading.
  Labels, collars and marks outside the slab stay hidden.
- **The estimate is drawn as smooth surfaces** (`shells.ts`) round chances of 30%,
  50% and 75%: a haze where the grade is possible round a body where it is likely.
  Smoothing may change how it looks, not where it is: a surface stays between the cell
  middles it parts, a thin layer at a slant is mended with cells that touch it (it
  would else be full of pinholes), and nothing is drawn above the ground, shown or
  hidden. Do not blur the chances to make it smoother. With a slice on, the surfaces
  give way to the cut itself, fading with the chance and at the edge of the estimate.
  Teal denotes the model. Warm bars keep their measured grades, with wider
  bars at and above the chosen cut-off. A surface may bridge a pinhole only
  using a cell with an estimate. Sections skip the 3D surface calculation.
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
  `estimate.ts`, `shells.ts`, `layers.ts` (each run in a worker beside it) and `summary.ts` hold the rules
  above, tested in `analysis.test.ts` and `summary.test.ts`.
- `src/pages/dev-drillholes/` holds the opening screen and the explorer:
  `HoleBar.tsx` and `Findings.tsx` (the open record and its warnings),
  `Underground.tsx`, `EstimateNote.tsx`, `LayersNote.tsx`, `ViewSettings.tsx`, `LayerSettings.tsx`, `ViewKey.tsx`, `paints.ts` (colours and the key) and `holesScene.ts` (3D), `Geophysics.tsx`, `DepthLog.tsx` and
  `LogStrip.tsx` (best intervals and the log), and `ReportCharts.tsx`. The metal,
  colours and marked depth the panes share live in `useHoles.ts`. The table is
  `BcerTable`.
- URL: `view` (`reports` or `coal`; holes otherwise) and `hole`, the record's id.

### Opt-in streamed catalog preview

The package gate also offers a **streamed catalog preview**. PGMaps ships no catalog URL or drillhole data: enter a manifest URL on an authorized HTTPS host (local HTTP loopback is allowed for development). It does not replace the existing ZIP package or its analysis tools. The preview opens the manifest and a checksum-verified collar marker file, then requests one checksum-verified detail shard when a collar is selected. Recent shards stay in a bounded session cache; immutable HTTP caching may also serve them offline. The preview retains source table IDs and row locators, not the full source evidence or calculated analyses.

For an authorized local projection directory with metadata, `markers.json` and `shards/000.json` through the occupied ID-modulo-256 shards, prepare a new **private** staging directory:

```sh
node scripts/drillholes/prepare-streamed-catalog.mjs /path/to/projection /path/to/new-private-staging
```

This creates a versioned `pgmaps-drillhole-stream-v1` manifest with the release ID, three source-table IDs, declared collar count and each file's byte count and SHA-256. Each marker is `[id, report, lon, lat, lengthM, type, assayCount, logCount, sourceRowid]`; each shard maps a collar ID to `{ c, a, g }` where `c` equals its marker, `a` contains `[fromM,toM,Au,Ag,Cu,Mo,Zn,Pb,sourceRowid]`, and `g` contains `[fromM,toM,group,unit,sourceRowid]`. Nulls are retained, and source numerical values are not normalized by the preview. Original tabular/geometry data remains authoritative.

For the small JSON assets, a static host can return complete files; no metered data API or byte-range serving is necessary. Larger PMTiles/COGs require a separate range-capable origin with explicit access and cost controls. Do not publish source data or derived projections until the right to redistribute is verified. The preview does not deploy any hosting or Cloudflare budget controls.

### Native depth-track preview (opt-in)

The package gate also has a separate native depth preview. It reads an explicitly approved, direct, no-login HTTPS `native-manifest.json` (local HTTP loopback allowed for development) and then only selected ranges of `payloads/<sha256>.f32`. It is not a hosted dataset or a replacement for the ZIP. It refuses redirects, credentials/query tokens, ambiguous orientation, unsupported grids, oversized responses, ignored Range requests and block integrity failures. Open a manifest to choose a channel; load up to 256 samples at a time. The chart increases in depth down the page and does not connect across source missing or flagged samples. The tabular view preserves 99999 as a flagged source value and distinguishes missing/nonfinite values. A provisional candidate gamma remains labeled provisional. Depth reference and unknown units are explicit.

Build an authorized private staging directory using `node scripts/drillholes/prepare-native-tracks.mjs descriptor.json inputDir emptyOutputDir`. The descriptor must come from independent per-track orientation review, comparing the actual array with a source-qualified reference depth axis. Identical payloads share storage but can have different grids/metadata; do not infer direction from a different channel. If forward and reverse both match (constant, symmetric or all-missing), hold the track until its order is independently resolved. The preparation script checks the recorded comparison outcomes, input bytes and immutable hashes, but does not itself establish scientific validity or verify the comparison beyond that recorded evidence. It writes no remote data.

The prototype reads 256-value (1 KiB) aligned blocks, checks each SHA-256, reverses raw indexes when evidenced, and bounds window reads to 1,024 samples. An approved range-capable host must return HTTP 206 and Content-Range and support the app's origin; public data access/rights and deployed budget controls are separate gates. Browser cache in an open tab is not proof of offline relaunch on iPhone; use the existing ZIP for intentional offline operation until actual device acceptance.

### Native depth preview: resumable offline download and protected serving (prototype)

For a previously qualified F32 native manifest, the Dev preview supports on-demand range reads, saving one selected track, and saving all tracks currently listed in that manifest. It does not imply the entire registered native archive is qualified. A save groups adjacent 256-sample checksum blocks into at most 64 KiB range requests; identical payload hashes are counted once. Completed groups are verified before being written to OPFS. Restarting a save checks local groups and fetches only missing or corrupt groups; a 429 or network failure stops immediately with no automatic retry. The user can pause and resume. A saved catalog can be reopened by its immutable manifest URL without requesting the manifest or any native payload online. Browser quota and persistence are checked before a save; eviction is still possible, and the existing portable ZIP remains the offline fallback. It is not a whole-archive/native iOS download system yet.

The reference mining gateway in `scripts/drillholes/protected-gateway` is deliberately disabled/unconfigured and is not part of deployment. A private R2 origin, explicit public-rights-reviewed allowlist, exact immutable asset identifiers, 2 GB unique serving inventory cap, 1 MiB maximum single range, and the deployed Phase 2 shared 1,000,000-read budget (500k and 800k warnings; resets on the 18th UTC), and fail-closed mining-specific atomic limits (40,000/day, 50 GB/cycle, separate bulk allowance of 100,000 reads/15 GB) apply equally to interactive and download reads. No direct R2 URL, credential forwarding, unrestricted CORS, query-selected keys or automatic retry is required. Mining release URLs are versioned under the established data host; do not modify existing live data routes. Do not publish private source archives, originals or links from a development fixture. The gateway still requires actual Cloudflare account/Worker/DO plan and concurrent-runtime validation, abuse protections, explicit rights review and a real-device iOS offline relaunch and quota/eviction check before any production use.

Local regression checkpoints: native preview, offline store, streamed catalog tests; protected-gateway synthetic tests; Chromium desktop-width and narrow-width synthetic range/OPFS reload checks (not real iOS, hosted R2 or whole archive).
