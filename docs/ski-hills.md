# Ski hills (`/dev/ski-hills`)

A terrain map of a ski hill's runs, lifts, areas and boundary. Choosing anything turns the map to
face up it and fits it into the part of the screen no panel covers. The map includes Revelstoke
Mountain Resort, Hart Ski Hill, Troll Resort and Otway at Caledonia Nordic Ski Club.

## The camera

`src/lib/geo/terrainFraming.ts` works out the camera (no DOM, tested) and
`src/components/map/useTerrainFraming.ts` drives the map with it. Both are general: any terrain map
can use them.

- **Direction**: from the subject's lowest point to its highest, so uphill is at the top. The whole
  hill faces up its lifts, the longer climbs counting most (`hillView`).
- **Tilt**: from the subject's slope in `uphillView`, 2.5 degrees for each degree and at most 60. From a
  3° slope up it is at least 48° (`LEAST_FRAMING_PITCH`), so a gentle hill like Hart still reads as one;
  below 3° it falls to nothing, so level ground is seen from above. 0 in 2D.
- **Fit**: the line's own points are projected at the height they are drawn, then the camera moves
  until all of them are in the clear area. `fitBounds` is not used: it frames a flat box, and with
  raised heights the top of a run lands off the screen.
- **Clear area**: `watchVisibleMapArea` measures the sidebar, sheets and cards over the map; the
  docked table is the map's own padding. A card being dragged counts when the finger lifts. With
  less than 160 px clear (`LEAST_CLEAR_HEIGHT`) the map stays where it is.
- **Following**: the subject is framed again when the clear area changes or 2D/3D is switched, until
  the person moves the map.
- **Closing** goes back to the view from before the first choice, unless the person has moved the
  map since.
- **Corrections**: ground heights are known only once their tiles land, so the framing is checked up
  to twice more (`CORRECTIONS`).
- **2D/3D**: 2D lies flat before the terrain goes and cannot be tilted; 3D brings the terrain back
  first and allows 70° (`MAX_PITCH_3D`).
- **Pan limits** (`panLimits`): 2.5 hills each way, at least 4 km. MapLibre applies `maxBounds` as if
  the map were flat and faced north, so tighter limits push a framed run off centre on a phone.

## The map

Every hill is drawn by the same layers in the same colours; only what `hills.ts` lists for it differs. The reader
chooses the ground's colours (_Map looks_), for every hill at once.

- The winter base map recolours the basemap in `winterStyle.ts`: snow, pale green woods, grey-blue roads,
  warm grey houses. The basemap's own paths and pistes are hidden. In dark mode the ground uses Night.
  Satellite is the other choice, without the drawn woods, trees and groomed snow.
- Relief, contours and 3D come from Mapterhorn tiles. Each hill has its own `exaggeration` (Revelstoke
  1.5 times the height, Hart 2.5) and `shading`: a small hill needs more height, a mountain less shade.
  The legend gives the height drawn. Figures use true heights.
- The woods are a picture of tree cover laid on the ground (`ski-cover`), always there, so the cut runs show. Single
  trees stand on it (`ski-trees`, `treeLayer.ts`) where the reader asks for them: the tree button by 2D/3D, **off by
  default**, kept per browser as `pgmaps-ski-hills-trees`. The ground hides those behind it. All the file's trees are drawn close
  up and fewer further out (`shareShown`). They are ordered from far to near again as the map turns.
- The trees lie under the runs, lifts and boundary, so no tree hides a line, and over the groomed snow.
  `SKI_TREES_BELOW` names the place.
- Groomed snow is drawn in ground metres, with the width set by the run's rating: no source gives the real
  width, and the footnote says so. A glade has none. Arrows on a run point downhill. A lift is red with
  bars across it, filled where you board and open where you get off; the bars are not surveyed towers.
- The boundary is a dashed orange line with sign plates just outside it: four for the whole hill,
  eight, then sixteen closer in (`boundarySigns`). "Not patrolled" is only on Revelstoke's
  (`boundarySign` in `skiDestinations.ts`). A part that runs behind a bank is hidden in 3D, as at the foot of
  Hart's lower slope; 2D shows all of it.
- Purple is gladed terrain. Yellow is a slow zone: the runs the resort's printed trail map shades from
  end to end (`slow` in `build_hills.py`), drawn as a band along our own line. The short stretches and
  lift bases the map also shades are not drawn.
- A run the resort reports closed is dashed, with a red no-go ring on its badge.
- Lines keep nearly one width at every zoom (`RUN_WIDTH`). MapLibre measures dashes in line widths, so
  a line that widens with zoom stretches its dashes; at a steady width, zooming in shows more dashes of
  the same size.
- A run's name sits on its line from zoom 12.7 (`LABEL_ZOOM`), with its badge in front. A name the page
  made up for an unnamed run waits for zoom 15 (`NUMBER_ZOOM`). Each part of a
  run is named once, with the section where the resort's report splits it ("Snow Rodeo Mid"). The
  placement is `line-center`: `line` joins parts with one name into one label in the first part's
  colour. Further out the names are hidden, not transparent, as a transparent name still keeps
  no-go marks from being drawn.
- Lines are picked within 8 px of a mouse and 18 px of a finger, nearest first.
- A lift lists and highlights the runs that start within 250 m of its top.

### Map looks

The Layers panel has six looks for the winter map (`looks.ts`). These are Winter,
Evergreen, Golden hour, Glacier, Paper and Night, kept as `pgmaps-ski-hills-look`, and three strengths of **slope
shading** (`pgmaps-ski-hills-relief`), which multiply the hill's own `shading`.

- A look is a `WinterPalette` and a sky: the ground only. Runs, lifts, areas and the boundary keep their colours in every
  look, as they are signs. To add one, add it to `LOOK_IDS` and `LOOKS`; `looks.test.ts` checks its names can be read and
  its cuts show.
- **Follow theme** selects Winter in light mode and Night in dark mode. Selecting a look saves that choice
  across hills until the reader selects **Follow theme** again. The map repaints in place (`lookChanges`).
  Loading a new style would take the hill and
  its terrain off the map until both had loaded again. `SkiRelief.tsx` paints the basemap, relief and contours,
  `SkiForest.tsx` the woods and `SkiMapLayers.tsx` the groomed snow.
- Under imagery there is no look to choose. The palettes are PGMaps' own, never a reference's.

### Snow and weather

Open the cloud and sun button or visit `/dev/ski-hills?hill=troll&conditions=1`. The same controls work
on Revelstoke, Hart, Troll and Otway. The map uses Pacific time, centimetres, °C and km/h. The weather chosen
for a simulated ride is independent of this forecast.

| View | Source and interpretation |
| --- | --- |
| Map | Choose one layer. Sun, wind, powder and surface use the selected local hour. After sunset the first view opens at the next noon. **Now** returns to the current hour. Snow windows always start or end at the current hour. |
| Hourly | [ECCC GEM via Open-Meteo](https://open-meteo.com/en/docs/gem-api). The next 168 hours can span parts of eight dates. Choose a day and scrub the time or a chart. Each snowfall amount covers the hour ending at that time. |
| Report | The operator's dated readings and links appear separately from 30 days of modelled ground depth. Each day uses its last available clock hour. Lift and trail trends require at least two dated counts in the window. Missing days stay blank. |
| Compare | **24 h**, **48 h** and **72 h** sum model snowfall at each reference point. **Season** uses daily GEM totals from the [historical forecast archive](https://open-meteo.com/en/docs/historical-forecast-api), October 1 through May 31 or the last complete local day. Any missing value leaves the total blank. |
| Warnings | [Environment Canada weather alerts](https://api.weather.gc.ca/collections/weather-alerts) under the Open Government Licence – Canada. Every five minutes, check current alert polygons containing the hill centre. An unavailable or incomplete response shows a retry action. Conditions elsewhere on the hill can differ. |

**Reading the map.** The layers use true ground height. Hart uses LiDARBC,
Revelstoke uses NRCan HRDEM, Troll uses NRCan MRDEM and Otway uses Mapterhorn. The map clips a grid of up to 224 cells on its
longest side to the OpenStreetMap ski area. This outline does not indicate where patrol works.

- Sun follows the solar azimuth and elevation over local terrain, including higher ground outside the boundary.
  Four-hour and day views count lit samples at hourly intervals. Distant peaks, trees and clouds are excluded.
- Wind shows relative exposure from the slope facing the forecast wind. Powder marks possible wind loading
  on lee slopes when modelled 24-hour snowfall is positive and wind reaches 10 km/h. Neither layer gives a
  local wind measurement, a safe route or an avalanche assessment. Check [Avalanche Canada](https://avalanche.ca/map)
  and resort closures before going out.
- Snow colours come from the nearest returned GEM sample. One colour can cover the whole hill. Depth is
  snow on the ground. Accumulations cover the past 24, 48, 72 or 168 hours or next 24, 48 or 72 hours.
- Surface estimates use a temperature decrease of 6.5 °C per kilometre above the model point and a 2 °C
  allowance for direct sun. The bins change at −6, −1 and 2 °C. This heuristic needs modelled snow cover
  and cannot identify grooming, ice or actual snow quality.

**Operator coverage.** Keep the dated facts in `snowReports.ts` separate from the closure file. Update
by hand, at most one record per local date, and use `null` for anything unreported. Never infer operating
counts from the trail map or schedule resort reads without permission.

| Hill | Public sources | Available when checked on 27 December 2026 |
| --- | --- | --- |
| Revelstoke | [Snow](https://www.revelstokemountainresort.com/mountain/conditions/snow-report/), [lifts and grooming](https://www.revelstokemountainresort.com/mountain/conditions/lifts-grooming/), [winter totals](https://www.revelstokemountainresort.com/mountain/conditions/historical-snowfall-tracker/) | New snow, base, season, surface and three completed winters. Three chairs listed open, with no resort-wide totals confirmed. |
| Hart | [Hill](https://www.hartskihill.com/), [hours](https://www.hartskihill.com/hours.html) | Operating hours. No verified operator snow figures. |
| Troll | [Morning report](https://www.trollresort.com/) | New snow, base, season, surface and open lifts on 26 December. No trail count. |
| Otway | [Caledonia Nordic Ski Club](https://caledonianordic.com/trails-facilities/trails/winter-trails/), [Nordic Pulse](https://nordic-pulse.com/ski-areas/CA/BC/Caledonia-Nordic) | Club links to the grooming report. No verified snow or open trail totals. |

**Calling the sources.** `skiWeather(id, hill, Date.now())` in `src/pages/dev-ski-hills/skiWeather.ts`
returns the operator entry and separate `forecast` and `warnings` requests. Each request provides a URL
and validates a JSON response. The page uses `useFetchData` with the same decoder. For example,

```ts
const { forecast, warnings, operator } = skiWeather(hillId, hill, Date.now())
const points = forecast.read(await fetchJson(forecast.url))
```

The first point uses the centre recorded by `ski:generate`. The lowest and highest lift endpoints are
requested together with it when at least 1 km from an existing sample. The weather request rounds to
0.01° and never sends a visitor's position. `src/lib/weather/skiConditions.ts` also exposes
`snowForecast(centres, 3)` and `seasonSnow(centres, localDate, wintersAgo)` for comparisons.
Open-Meteo supplies [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) data. Its
[free endpoint](https://open-meteo.com/en/terms) is for non-commercial use.

Run `npx tsx scripts/ski-hills/check-weather.ts` from the repository root for an on-demand check of
all four hills, 30 days of depth, the leaderboard, four winters and official alerts. It does not
visit resort pages. The 27 December check returned 168 complete hours and 30 days at all eight
samples and all four winters at all four centres. The alerts host returned HTTP 503 on each query.
The browser suite in `tests/e2e/ski-conditions.spec.ts` exercises both themes with controlled responses.

### The trail map

**Trail map** (`show=trail`; in the sidebar's View, and the signpost button by 2D/3D) is the hill standing up on one page,
as a resort's painted map shows it: sky, snow, woods, roads and buildings from our own data, with the page's own runs,
lifts, names, signs and closures over them. It is not the resort's map and copies nothing from one.
Opening **Snow & weather** returns to the geographic map so the forecast stays aligned with the terrain.
Choosing **Trail map** closes the weather overlay.

- **The picture** is made by `uv run scripts/ski-hills/build_trail_map.py [hill …]` (`scripts/ski-hills/trail_map/`) from the
  hill's files and Mapterhorn's ground. A ride package adds roads and buildings from OpenStreetMap. The generator tries where to look
  from and keeps the view that shows the most run, best spread, with lifts going up the page; a low hill is drawn taller;
  the page gives more room where runs are crowded. So it is not to scale, and the legend says so and which way it looks.
  There are no settings for a hill. Run it after `build_hills.py`, `build_forest.py` or `build_land.py`, or when the ride package
  changes; `trailMap.test.ts` fails when the runs have changed and the picture has not.
- **A second picture**, "Closer look", is made only where the first hides runs or crowds them too closely to tell apart
  (including Revelstoke's north and Greely bowls and the close Nordic trail network at Otway). Choosing one of those
  trails opens it. Use the switch over the map to see the whole hill again.
- **The lines are the map's.** `<hill>-trail-map.json` holds where each line falls on the page and which stretches a ridge
  hides. `hillOnPicture` (`trailMap.ts`) gives `SkiMapLayers` the same hill in the picture's places, so ratings, closures,
  search, filters, the table, details, the profile's marker and a planned route all work there. A hidden stretch is dotted.
  A choice no part of which can be seen says so.
- A line lies on the painted ground, not at its own heights, which are true only at OpenStreetMap's points: between them it
  would sink under a rise and count as hidden. One that only grazes a crest (`GRAZE_PX`) stays in view. The trees keep clear
  of the lines in view, so the pictures and `<hill>-trail-map.json` are always built and committed together.
- The picture lies on a flat map round 0, 0 with no basemap, north up and untilted; `withinPicture` keeps it across the
  width. The camera is still `useTerrainFraming`'s. A phone opens on the middle of the hill, large enough to read.
- **Picture style** in the Layers panel, Painted or Simple, is kept as `pgmaps-ski-hills-trail-map`. Each style is a file of
  its own (0.2 to 1 MB), fetched when shown; the next picture is decoded before it and its lines replace the last.
- Areas are not filled, as the picture has its own woods; one chosen from the list is. Picking a route's start or finish
  shows the ground map until it is picked. The library, offline areas, sun and avalanche layers are the ground map's only.

#### The poster

**Poster** (`picture=poster`, beside Whole hill and Closer look) is a tall sheet laid out as resorts print theirs: names
along the runs with the rating at the start, heights in black boxes, a key, and an inset for the runs the hill hides. It is
painted in the reader's browser, by a worker (`src/pages/dev-ski-hills/poster/`), so it can look any way they choose and be
exported. Nothing in it is taken from a resort's map.

- `view.ts` picks where to look from as `build_trail_map.py` does, for a taller page; **Best view** can be changed to one of
  eight directions. `page.ts` says where each line falls and what is hidden, in the same form as `<hill>-trail-map.json`.
- `paint.ts` paints the ground, woods, roads and buildings from the page's own files, the ride package and Mapterhorn's tiles.
  `sheet.ts` draws the lines and names in the colours of `skiHill.ts`. `poster.worker.ts` puts the sheet together.
- **Export** is the printed map sheets' own form and writer (`MapSheetOutput`, `sheetFile` in `src/lib/mapSheet`): PDF, SVG or
  PNG at 24 by 27 inches (16 by 18 from a phone). `pen.ts` writes down everything it draws as the sheet's operations, so a
  PDF or SVG has the runs, lifts, names and key as lines and text, in named layers, over the painted ground as a picture.
  Its text is Helvetica, as on every sheet; the PNG is the painting itself, in Inter.
- Lines lie on the painted ground, not at their own heights, which are true only at their corners. One less than a tree's height
  under the crest in front of it is drawn along that crest. Land that stands above a
  low hill moves the hill down the page until the title has sky behind it.
- The inset is made only for runs that are hidden or too crowded to tell apart. Those runs are pressed and framed there.
- Black boxes are the named buildings OpenStreetMap has, or the top of the highest lift and the base. Summits and
  services are not marked: the page has no data for them.
- The names are in the picture, so the page puts only the chosen run, a planned route and the profile's marker over it
  (`PosterMarks`). A filter or a closure does not change it, and the sheet says it shows no closures. If a run has no room
  for its name, the page says which.
- It takes about 5 s for Hart and 10 s for Revelstoke on a laptop-sized machine without a graphics card, and needs
  Mapterhorn's tiles, so it is not there offline. The last one painted is kept until the page is closed.

### Sun

- **Sun today**, on a run's or lift's details (`SunToday.tsx`, `sunHours.ts`): a bar from 8:00 to 17:00 on the hill's
  clock, bright by the share of the line in the sun, and the hours at least half of it is. The ground's shadow only.
- It reads `<hill>-horizon.json`: for places along each line, how high the ground stands in 72 directions.
  `uv run scripts/ski-hills/build_horizon.py [hill …]` builds it from Mapterhorn near the hill and `<hill>-land.bin`
  further out; run it after `build_hills.py` or `build_land.py`. `sunHours.test.ts` fails when a run or lift has none.
- **The sun button** by 2D/3D turns _Sun and shade_ (below) on and off, with the hour in a bar on the map. After dark it
  opens on noon, not on a hill that is all shade.

### Terrain layers and options

The Layers button holds the basemap and the map's options (`MapOptionsPanel`, `docs/map-options.md`), kept in this
browser for each hill (`pgmaps-ski-hills-map-options-<hill>`): a hill's band means nothing on another.

- **Terrain**: the shared `MapTerrainAnalysis`, worked out in the browser from Mapterhorn's tiles, in a skier's
  words (`terrainOptions.ts`): _Slope angle (avalanche terrain)_ (27–30, 30–35, 35–40, 40–45 and 45°+), _Aspect_,
  _Elevation band (e.g. treeline)_, the custom filter named by its own values (_Steep N–E slopes_), _Low-angle
  terrain_ and _Sun and shade_ (now, or a time of day; the ground's shadows only). It lies over the glades and the
  groomed snow and under the slow zones, trees, lines and names (`SKI_TERRAIN_BELOW`), and is only mounted while a
  kind is chosen. Its key is in the legend with what it is not: not an avalanche forecast, and no substitute for
  avalanche training.
- **The elevation band** starts at the hill's own (`terrainBand` in `hills.ts`): Revelstoke about the alpine, 1,900
  to 2,350 m; Hart, 50 m high and far below any treeline, its whole height (700 to 775 m). Both are approximate,
  read from the hill's heights, not surveyed. The legend names the band while it is the hill's.
- **Contour lines** are shown and hidden in place (layout visibility), never added again; under imagery they are
  hidden.
- **Bearings**: true or magnetic, for the status bar's bearing (desktop only, where the status bar is). The page
  hands the choice to the map's own status bar through `essentials={{ bearingReference }}`.
- **Sharper trees** (off by default; kept per browser as `pgmaps-ski-hills-sharper-trees`): draws the winter map at two
  device pixels to a CSS pixel (`MapSharpness`), so the forest glitters less as the map turns: 3.1% of pixels down to
  under 0.1% (`scripts/forestry/shimmer`). Four times the pixels. Offered only while the single trees are shown, on a
  screen that has fewer than two.
- **Avalanche forecast** (off by default; kept per browser as `pgmaps-ski-hills-avalanche`): the Layers control's
  overlay switch adds `SkiAvalanche.tsx`. Areas and their danger ratings come from Avalanche Canada's public forecast
  API (`avcan-services-api.prod.avalanche.ca/forecasts/en/{areas,metadata}`), fetched when the overlay is first switched
  on; each area is filled with its day's highest danger (`DANGER_RATING_COLOURS`) under the hill's lines and outlined.
  The sidebar shows the forecast covering the hill (`products/point`, matched to its area name from the metadata;
  Hart's point is outside every forecast area today, so it says so). Clicking an area opens its product
  (`products/{id}`): danger by elevation band, highlights, avalanche problems, travel advice, confidence and
  summaries (as plain text), with a link to the full forecast on avalanche.ca. Runs, lifts, areas and boundary signs
  in front keep their clicks; Escape or a blank click closes the forecast. The legend carries Avalanche Canada's
  credit and the danger scale. The forecast is a day's outlook, not a substitute for avalanche training.

## The data

`python3 scripts/ski-hills/build_hills.py [hill …] [--refresh]` writes
`src/pages/dev-ski-hills/data/<hill>.json`. Shapes, names and ratings are OpenStreetMap's (ODbL,
credited on the map). Heights are sampled from the Mapterhorn tiles the page draws. Downhill ways with one
name are one run, joined across gaps of up to 80 m.

The download asks for relations as well as ways. Most of Revelstoke's large glades are multipolygons,
and asking for ways alone dropped ten of them without an error.

### Otway · Caledonia Nordic Ski Club

Open `/dev/ski-hills/?hill=otway&conditions=1` or search for Otway in Field. The club in Prince George
is an online cross-country map. Field offers the same snow, terrain and trail controls as the website.
The route planner, ride and bundled offline packages apply to the three downhill hills.

The [club location](https://www.openstreetmap.org/node/6036091883) supplies the forecast point.
The [winter sports boundary](https://www.openstreetmap.org/way/1133346229) clips the weather grid.
Some mapped Dogpatch sections extend past that outline. The 187 OpenStreetMap `piste:type=nordic`
sections in the 27 December 2026 extract keep their own direction and difficulty. Each profile covers
one mapped section. A way count cannot tell us how many complete loops are open or recently groomed.

The source is `scripts/ski-hills/nordic.json`. From the repository root, run these in order with the
Python dependencies described in each builder. The ground for weather uses [Mapterhorn](https://mapterhorn.com/attribution)
at 16 m spacing, stored in decimetres in `otway.json`. The map uses the same forest and horizon builders
as the downhill maps, taking tree positions directly from the HRDEM detector.

```sh
python3 scripts/ski-hills/build_hills.py otway --refresh
python3 scripts/ski-hills/build_land.py otway
uv run scripts/ski-hills/build_forest.py otway
uv run scripts/ski-hills/build_horizon.py otway
uv run scripts/ski-hills/build_trail_map.py otway
npm run ski:generate
```

### Troll Resort

Open `/dev/ski-hills/?hill=troll` or start on Troll’s Face with
`/dev/ski-hills/?hill=troll&item=trolls-face&show=ride`. The [OpenStreetMap site](https://www.openstreetmap.org/relation/5535543)
and nearby ways provide 39 segments grouped into 38 runs, including a terrain park.
[Troll lists four T-bars](https://www.trollresort.com/about). Both builders exclude the old Blue lift.
The Black T-Bar reaches Pinegrove Mountain. The current extract has no return run from its top.

OpenStreetMap has no ski-area polygon here. The game buffers the trail and lift lines to form
an approximate model extent. Both maps use that same outline and omit patrol signs. Summit and
Base in the planner use the highest unloading and lowest loading stations. The ground inside
the outline spans 1,009 to 1,525 m. Troll publishes 527 m of vertical drop.

Rebuild the game's `troll` package first, following its README. The ride uses
[NRCan MRDEM](https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da)
30 m terrain interpolated to a 4 m simulation grid. The tree detector uses
[Meta and WRI CHMv2](https://registry.opendata.aws/dataforgood-fb-forestsv2/) satellite canopy heights
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It estimates 167,016 treetops across
the wider scene. The trail map shows 48,000 of the 122,048 left after cropping and clearing.
Run `build_hills.py troll`, `build_forest.py troll` and `build_land.py troll` in that order,
then regenerate Field's images and package manifest as described below.

### Trees

`uv run scripts/ski-hills/build_forest.py [hill …] [--trees-only]`, after `build_hills.py`, writes
`data/<hill>-cover.webp` and `data/<hill>-trees.bin` (`--trees-only` the trees alone). Unless a package specifies
its own canopy, the builder subtracts NRCan's HRDEM 1 m ground from its 1 m surface
(Open Government Licence – Canada). Tree feet are sampled from the Mapterhorn tiles. `forest.ts` reads the files and the script's header gives
their format.

- **One detection.** The single trees are found by one detector, the ride's `scripts/treetops.py` in
  `vendor/hart-ski-hill`, which `build_forest.py` imports. For HRDEM it uses the original 1 m cells (2 m
  blocks of them for Revelstoke). Each hill takes the registered package’s `trees.bin` as it is, so the map
  and the ride draw the same trees at the same places and heights (`forest.test.ts`). Rebuild the package
  first, then run `build_forest.py <hill> --trees-only`.
- **What is known of a tree.** Its place and height come from the canopy data and its crown is a rule of its height
  (`crown_radius` in the detector). Its species, its age, whether it is alive and the day it was flown are not known.
  `treeSets.ts` reads the map's file and the ride's trees as the shared tree record, which says so
  (`docs/engine-live-scenes.md`, **Trees**). The ride sends its trees to the engine through that record, and picks a
  species for each only to draw it.
- Trees on lifts, ungladed runs and OpenStreetMap buildings are left out, as the survey can be older than
  a cut run, and a lift or roof looks like a tree to it. The ride clears its own near its runs and lifts.
- A file holds at most 48,000 trees. Hart's has all 24,800 of its package's trees in the box that are clear
  of those; Revelstoke's has 48,000 of the 268,498 of its package's trees there, and the list's footnote says
  about one in six. The order is random, so any first part is an even, thinner forest.
- The two detectors before this one (the map's and the ride's, with the same rules) warped the canopy
  first, and on Hart found a fifth fewer tops, 0.8 m lower, measured against LiDARBC's sharper 2024
  survey. HRDEM at Hart sits about 1.3 m north-west of LiDARBC's survey.
- **Wires.** Overhead wires along streets and lanes are ridges in HRDEM's canopy, and their tops made straight
  rows of "trees". The detector leaves out a top whose canopy 2 to 6 m round it lies along one axis, on both
  sides, and fills little of the ring (the game's README, _Building a hill package_, Wires): at Hart about half
  of the wire rows' tops go (330 of 2,841 tops in LiDARBC's area), and 6 tops with a LiDARBC tree within
  1.5 m; at Revelstoke 264 of 242,454, on street lines in the town. Wires that branch to the houses are
  still found as trees.

### Closed runs

`python3 scripts/ski-hills/read_report.py` reads the resort's public lifts and grooming page once and
writes `data/<hill>-report.json`; `runReport.ts` joins it to the runs by name. It is run by hand: the
marks are as old as the file, so the legend, the details and the list's footnote give the report's
date. Do not schedule it without the resort's agreement.

- Only the report's "Out of bounds" (a cross on its page) is closed. "Marginal" (a warning sign there)
  is printed in the details and not marked.
- The report lists long runs by section, so a run is cut at the height of the lift base between them.
  A run listed once as closed is closed throughout; any other state covers only its own section.
- A run or glade the report does not list is not marked, and a run's details say "Not listed".

### Registering and checking a hill

1. Build and publish the ride package in the game repository. Pin that commit here. The game config supplies the OSM boundary, exclusions, forest zone and default search box.
2. Add one keyed entry to [hills.json](../scripts/ski-hills/hills.json). Supply the package, map settings, forest margins and a named `sampleRun` away from a station for the offline test. Use `build.box` only for a wider search. Review `treesShown` against the forest builder's output.
3. From the repository root run the following, replacing `troll` with the new ID. The last two commands verify generated references and compare all hills.

```sh
python3 scripts/ski-hills/build_hills.py troll
uv run scripts/ski-hills/build_forest.py troll
python3 scripts/ski-hills/build_land.py troll
uv run scripts/ski-hills/build_horizon.py troll
uv run scripts/ski-hills/build_trail_map.py troll
node scripts/ski-hills/field-map-images.mjs --write
npm run ski:generate
npm run ski:check
```

The generator writes the typed destinations and Field's package pins. Vite matches map assets by ID. `npm run ski:field-files` builds the files Field downloads from the same catalogue. A report is optional and must be dated. Check in the generated files with the source entry. To verify an Expo export made in the same checkout, run `npm run ski:check -- --export apps/mobile/dist`.

The full unit suite and `check:changed` run the catalogue test when applicable. Unknown IDs, missing assets, inconsistent ratings, repeated choices, missing default trips, mismatched route results and changes in disconnected endpoints fail the check. Compare the OSM way IDs and direction to source geometry before updating `build.reviewedGaps`. Both newly missing and newly connected ways require review. `npm run ski:check -- --strict` returns 2 for any remaining gap, even one already reviewed.

Unnamed lines OpenStreetMap tags as backcountry and that lie past the boundary are left out (17 at
Revelstoke): they are not patrolled, and the resort's own maps do not show them.

Known gaps, all in OpenStreetMap, seen on 27 December 2026:

- Only one of Hart's runs has a name (Terrain Park) and none of its lifts. The page numbers the rest ("Easy run 4"); the
  poster leaves them unnamed. The club's site (hartskihill.com) publishes no run or lift names and no trail map.
- Terrain Park is mapped as an ordinary run (`piste:type=downhill`), so it is not coloured as a park.
- The club's site mentions a magic carpet; all three lifts are mapped as drag lifts.
- Hart's one advanced run averages 17% and its steepest 100 m is 19%, gentler than an intermediate run beside the longest
  lift (24% and 30%). One of the ratings may be wrong.

### Checked against the resort, 16 December 2026

Compared with the resort's grooming report, its 2026/27 printed map and the names shown in its
SteepDeep map:

- 34 of the 37 runs in the grooming report are here under the same name. Missing: Coursier Way and
  Pole Drop. Little Bit is here as a lift only.
- Every named area and run read from the SteepDeep map is here, and every glade on the printed map.
  Gunnarsen Trail, on the printed map, is missing.
- Ratings differ for Denver Dollars (black in the report and on the printed map, blue here) and
  Hickory Run (black in the report, blue on the printed map and here).
- The resort names long runs by section (Snow Rodeo Upper, Mid, Lower). The map labels the sections
  of the four runs its report splits: The Last Spike, Snow Rodeo, Pitch Black and Devil's Club. The
  list and details keep each as one run.

Correct a name, shape or rating in OpenStreetMap and rebuild; do not patch the file.

## The route planner and the ride

A hill whose entry in `hills.ts` names a ride package (`ride`) also has a route planner, on the map, and a ride on skis or a
snowboard, chosen at the top of the sidebar and held in the address as `show=ride`. Each hill has its
own package (the project's README).

- There was a separate drawn trail map of Hart (`show=trails`). Its look is now the map's, for every hill; an
  old link opens the map.
- Both come from `vendor/hart-ski-hill`, a project of its own linked as a submodule. PGMaps compiles its source:
  `@hart-ski-hill` (`src/index.ts`: the hill, the router and the drawn tree) and `@hart-ski-hill/ride` (the ride,
  apart because it brings three.js). The code and the hill's files load when first needed.
- `winterHill.ts` joins the page's list to the project's runs by OpenStreetMap way and gives both one set of
  names. Run and lift colours are the same in both, so the ride's minimap matches the map.
- The ride's own buttons and panels take PGMaps' colours, corners and font through the `--ride-*` names set in
  `SkiRide.tsx`. On a phone the ride covers the page's header; its map button, or M, goes back to the map.
- The route planner (`routePlan.ts`, `RoutePlanner.tsx`) starts at the highest lift station and ends at the lowest. An end is a place on the hill
  or a point picked on the map. The route is drawn in violet and framed by the same camera. _Ride this route_
  starts on the first run or lift. A hike is a planning step on foot. The ride does not simulate walking.
- Named runs offer one highest top and lowest bottom across sections. Each unnamed way stays separate. The router accepts lift transfers only at stations. Short straight transfers are labelled **Not on a mapped trail**.
- Revelstoke includes three OSM `piste:type=hike` paths from inside the boundary. The router omits backcountry hikes. It can reach 65 of 71 starts from base, and offers a separate lower entry on Unlimited Assets and Advanced run 4. Brake Check has no mapped trip to base in either direction. Four section ends have no return.
- At Troll the three glade starts above the lift network have descents with no mapped ascent. The planner warns before a trip up Black because its return is missing. No route result establishes safe access or current conditions.
- A route that climbs 20 m or more (`TOURING_LEAST_ASCENT_M`) also shows _On skins, without the lifts_: the Munter
  method's time over the route's own profile (`touringEstimate`, the shared route tools' `routeTravelTime(profile,
'ski-tour')`, `docs/route-tools.md`), every climb skinned at 4 units an hour, lift lines included, and every
  descent steeper than 5 % skied at 10. The planner routes by lift, so a route that only goes down shows the
  lift-served time alone. It counts no breaks, route finding or conditions, and a resort sets its own rules for
  going uphill. The profile chart is the route tools' `RouteProfileChart`.
- _Save to library_ keeps the planned route in the personal library (`routeLibrary.ts`,
  `docs/library-and-sharing.md`) as a route named for the hill and its two ends, tagged `ski` and the hill's id;
  saving it again finds the one already kept. The sidebar's **Library** section is the shared `LibraryPanel`, read
  only once opened; what it shows is drawn by `MapLibraryLayer`, which stays mounted from then on. Showing an item
  never moves the camera (The camera), so an item far from the hill is listed but out of view.
- `?show=ride&item=<run>` starts at the top of a run, of its highest part for a run mapped in several. Use **Share route** in the planner to copy a full trip. A shared link opens the matching hill on web and Field. Its original line can be previewed in the library if the current map produces a different route. See [library and sharing](library-and-sharing.md).
- The ride uses LiDARBC ground at Hart, NRCan HRDEM at Revelstoke and NRCan MRDEM at Troll.
  OpenStreetMap supplies runs, lifts, glades, roads and buildings. The game estimates widths, jumps and rails.
- A large hill rides as a small one does (the game's README, _A large hill_): its ground is drawn in tiles as
  fine as their distance needs, its groomed snow in a field round the rider made ready ahead, its far trees
  thinned. Revelstoke rides at 60 frames a second in the ride's own picture on this Mac (17 December 2026:
  median and 95th percentile 16.7 ms down Pitch Black).

### Into the ride

From zoom 16, where single trees stand apart, the map offers _Ride from here_ (`SkiDive.tsx`, `dive.ts`). It rides
from the middle of the map; turning the wheel four notches past the closest zoom rides from the pointer, and the
button fills as the wheel turns. A turn back out or a pause of 0.9 seconds starts the count again, so arriving at the
closest zoom never goes in by itself. Only a place inside the ski area boundary counts, and the offer is absent while
a route's end is being picked, inside PGMaps Field and on a hill with no ride.

The page's one camera (`useTerrainFraming`) goes down to the place, facing downhill as the rider will, while the
ride's files and engine start. The map's last picture stays behind the loader and fades into the ride's first. The
two pictures are not the same drawing: the map raises heights and draws its trees as symbols, the ride does neither.
Under reduced motion the camera jumps and nothing fades.

The place is in the address (`?show=ride&from=<longitude>,<latitude>`), so the link starts there; it wins over
`item`, and one off the hill is ignored. _Back to map_ drops it and opens the map on the hill or the chosen run.

### Starting a ride

A ride link starts the hill package, the game code and the engine together: the engine is told which trees
the hill grows (`rideForest.ts`), fetches their models and compiles its shaders while the hill is read
(`docs/engine-live-scenes.md`, **Starting early**). Field does the same beside its own hill files. A free ride skips building the route graph and
finding the summit. On a large hill the first scene starts at the rider’s chosen position. The loader shows
the current step and the number of forest files loaded when available. _Back to map_ works during loading.
The rider and timer wait for the first picture. Later changes of scenery leave the ride in progress.

To measure startup, open `?show=ride&hill=hart&measure` or `?show=ride&hill=revelstoke&measure` in a fresh
browser context. Time navigation to the worker’s first `pgmaps-engine-ready`. Count the requests for
`assets/*.bin.br`, including the plant catalogue. The progress display counts the files after that catalogue.
On this Mac on 17 December 2026, with the same page in local Chrome and 80 ms added to each model request,
changing the worker took Hart from 126 files (26.3 MB) and 8.6 seconds to 36 files (10.5 MB) and 2.7 seconds.
Revelstoke went from 126 files and 9.2 seconds to 48 files (14.0 MB) and 3.8 seconds. These single runs
exercise request latency. A different starting run, a warm cache or a different GPU can change the result.

A browser that has never compiled this engine's shaders is the slow case, and an ordinary browser profile on a Mac
hides it: macOS keeps compiled shaders by app, so use a browser copy with its own bundle identifier and clear only its
own cache. Measured that way on 22 December 2026 (Hart, from opening the page to the first picture, engine files at
50 Mbps and 40 ms, a busy M4 Pro, old and new engine alternating on the same page): in Chrome the first visit went from
9.5 and 9.8 seconds to 5.0 and 4.4; in WebKit, one run each, from 21.5 to 17.1. A repeat ride with files and shaders
kept was about the same, 2.9 seconds in Chrome and 4.2 in WebKit. No phone was timed.

Tap `Space` or _Jump_ for a hop. Hold until the ring fills (0.65 seconds) and release for more height, or hold
through a lip for an automatic takeoff. The push follows the slope and carries the rider’s speed through the
jump.

Press `G` or tap _Wing_ to launch or to open the canopy in midair. Bank with `A` and `D`, dive with `W`
and flare with `S` just before landing. On a touchscreen, steer with the stick, push up to dive and pull
down to flare. A steep bank costs height. A flare trades speed for lift, so pulling back too early leaves
less lift for landing. Landing, pressing `G` again or switching to the faster wingsuit (`F`) folds the
canopy and starts its ten-second cooldown.

The web ride and PGMaps Field mix [soft powder recordings](../vendor/hart-ski-hill/NOTICE.md)
through Cold Smoke’s mixer. The glide and scrape follow speed, edge angle, sideways slip and load.
The wind fades in between 25 and 50 km/h, eases back in turns and under braking, and swells in flight.
Harder landings give a louder, deeper crunch. Time in the air adds to the spray on touchdown.
A sideways landing softens the initial crunch and adds a slide that follows the speed and direction
across the edges just before contact. Replay keeps that sound even if the rider fell.
The sounds are bundled with the ride for offline use.

In **Ride settings** or the pause menu, turn **Wind sound** off to keep hearing the snow and landings.
On the web, tap the speaker, press `U` or use the pause menu to mute or unmute everything.
The browser remembers the two choices separately. Pausing fades the sound until play resumes.

Brushing branches and hitting a trunk sound different. The wooden knock comes from the side you hit and
gets sharper with speed into the trunk. The ride records the impact before the rebound so the replay keeps
its force and direction. Trees also catch a low-flying rider. You can fly over the tops.

### Ski Hills in PGMaps Field

**Maps → Ski Hills** opens a native trail map for Hart, Revelstoke or Troll. Field loads
a hill from the website when it is opened and keeps a copy only when the person chooses
**Save for offline**. See [Field's guide](../apps/mobile/README.md#ski-hills)
for choosing a launch hill, finding a run and managing saved hills.

| Feature                                                   | Website                                                                                     | PGMaps Field                                                                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Runs, lifts, slow zones, search, profiles and connections | Available on the hill map                                                                   | Loaded from the website, or from a saved copy                                                              |
| Map looks, single trees, sun today                        | Six looks and three strengths of shading; trees off until asked for; sun bar and sun button | Day and night colours only; trees off until asked for; no sun hours                                        |
| Terrain and names                                         | Relief, 3D terrain and labels                                                               | Online elevation, or the saved copy's own with mountains for about 50 km around. Lettering included        |
| Signs, difficulty badges, lift stations                   | Drawn on the map                                                                            | The same drawings, included as pictures                                                                    |
| Lakes, forest, roads and place names around the hill      | Basemap                                                                                     | Online, with **… → Lakes, forest and roads nearby**. A saved hill keeps its mountains without a connection |
| Ski or snowboard                                          | Start a free ride or choose a run                                                           | The same rides with touch controls, online or from a saved copy                                            |
| 3D terrain and trees                                      | GL JS and the game's standing trees                                                         | Native Metal by default on iOS. The in-app online map provides backup 3D                                   |
| Satellite imagery                                         | Esri World Imagery                                                                          | Native online raster layer using the same tile source, credit and maximum zoom                             |
| Contours and slope filters                                | Map layers, to the horizon                                                                  | **… → Terrain**, on the hill's own ground only. Contours start on                                          |
| Avalanche forecasts                                       | Map layer                                                                                   | **… → Avalanche forecasts**, online                                                                        |
| Snow and weather                                          | Cloud and sun button                                                                         | **Online alternatives → Snow and weather**, in the hosted map                                          |
| Connect runs and lifts, ride a route and save it          | Route planner and map library                                                               | **… → Plan a route** plans on the phone. **Save to Field** saves a copy after confirmation                 |
| Renderer, light and weather                               | Ride settings                                                                               | **… → Ride with advanced settings** opens the online game inside Field                                     |
| Revelstoke closure markings                               | Based on the dated resort report above                                                      | The same report, with its date in the legend and in a run's details. Neither map has live status           |

#### Native map and planner

Both clients start from `SKI_DEFAULTS` (`skiDefaults.ts`). A default that differs between them goes there
with its reason, never in a page or screen. The website remembers a choice in the browser and Field in its
state document (`apps/mobile/src/ski/choices.ts`).

The native map follows **Map appearance** (**System** follows the phone). `WINTER_NIGHT` in
`winterStyle.ts` holds the dark colours for every hill. Runs, lifts and the boundary keep their
colours, and the pale edge under each run keeps a black one readable. Only paint changes between the
two, so the camera, terrain and selection survive a switch. At night the trees use
`standing-trees-night.png`, the same picture multiplied by `NIGHT_TREES`. The round buttons are the
shared `RoundButton`, whose glass follows the map. `RideButton` follows the phone and is for the ride.
The website and **Full online map** follow their theme unless the reader selects a specific map look.

`mapSigns.ts` draws the boundary signs, difficulty badges and lift stations for both clients. Field
bundles the signs as pictures. Each hill's snow and woods by day and night are among its published files. Run
`node scripts/ski-hills/field-map-images.mjs` to compare the pictures with the website's code, and add
`--write` after changing the drawings or colours. Line widths, dashes and sizes shared by both are in
`trailPaint.ts`. MapLibre Native draws nothing for a size that is a `step` from 0, so use `sizeFrom` there.

`apps/mobile/src/ski/around.ts` draws the streamed surroundings from OpenFreeMap. A hill opened online
stands on Mapterhorn's tiles, as on the website. A saved hill brings its own mountains, so the ground keeps
its height with no signal. The lettering is packed in the app (`bundledGlyphs.ts`). Satellite hides the drawn surroundings.

Field keeps the trail GeoJSON mounted through camera and layer changes. Both
clients use `skiDestinations.ts`, `hillView`, `uphillView` and `frameOnTerrain`.
The iOS camera binding calculates altitude with the previous pitch. Set the
new tilt before applying the shared zoom. The native terrain module also sets
`isCenterClampedToGround` so Hart's close-up camera stays above the hill.
The shared forest decoder and instance layout feed a Metal layer and the GL JS
layer. Both use the game's standing-tree atlas. Run
`node scripts/ski-hills/field-tree-atlas.mjs` to compare Field's texture with
the game and add `--write` to regenerate it after an artwork change.
The tree layer is independent of SmartImposter and the playable ride.

Field keeps one native map visible at a time. Opening Ski Hills releases
Explorer's renderer and keeps its camera. Free Ride and the full online map
release the native trail map while their own renderer fills the screen.
Returning restores a manual camera after the style and terrain are ready.
An automatic view still follows the selected run, route or whole hill.
Opening a sheet or moving the camera keeps the map mounted.

Field serializes the trail source once per hill. Metal draws in file order,
so `readTreeInstances` decodes directly into the upload buffer. GL JS keeps
the individual tree attributes to sort each view. Both paths use the same
instance layout, scale and density. See the [simulator measurements](map-layer-loading.md#field-ski-map-memory-21-december-2026).

`plannerHill` reads the package metadata, elevation grid, runs, lifts and
boundary. It calls the game's `buildHill` and the web map's `joinWinterHill`.
React Native uses the same `useRoutePlan` hook, travel-time calculation and
library conversion. The sheet reuses Field's local profile chart. Choosing a
route to ride passes the two endpoints to the simulator.

All iOS variants request [MapLibre Native's terrain branch](https://github.com/maplibre/maplibre-native/tree/48d173f2f73c5247f4d6e4091082aa4a9694fd6a).
The revision in `apps/mobile/app.config.ts` is part of the native fingerprint.
At pod installation, `plugins/maplibre-ios.sh` builds and caches one Swift
package for the phone and Apple Silicon simulator. The binding and the
map-data module share that package. A builder that cannot prepare it logs a
warning and uses the standard SDK. For an explicit rollback, set
`PGMAPS_FIELD_STABLE_MAPLIBRE=1` in the build environment and do a clean
native rebuild. Android keeps its standard SDK.

Field attempts native 3D on entry and respects **2D map** across hill switches.
It waits up to five seconds for the bridge to attach and read elevation under the
centre of the map for a saved hill, and 20 seconds for one whose ground is streamed. A failure leaves the local
map flat. **3D online** opens the in-app viewer with the current hill and
selection. A failed explicit request for 3D goes there directly. A missing
forest leaves the terrain in place. Reopening the hill retries native 3D.

`useNativeTerrain` attaches to the existing map, keyed by source and style
revision. Explorer also exposes **3D
terrain** for an open area with a local elevation archive. Outdoors and forestry
can use that same Field map when viewing an area. Their web workspaces remain
separate. Test physical hardware, offline startup, gestures, memory and heat
and close the gap on the online-only layers before retiring the hosted viewer.

#### How Field shares the online tools

`OnlineSkiMap` hosts the existing Ski Hills page in a full-screen Expo web view
for the full online layers, advanced game and the 3D shortcut on builds without
native terrain. The local map stays mounted underneath. For a map request
Field waits for a visible MapLibre canvas. After 12 seconds it requests a
fresh copy of the page once, allowing another 18 seconds before offering
retry and return. The back button remains available throughout.

`fieldMap.ts` defines the URL and messages. Field supplies the hill, optional
selection and tool. The page only replaces site navigation with Field's header
when both the Field flag and the native message channel are present. Closing
the page returns the last hill and selection. The online map library and the
device library are separate. **Save to Field library** offers a copy of the
same route to the device. Field checks the document URL, hill, route geometry
and bounds, then asks before saving. The online page cannot read Field's library.
Ship the page with the app update for the planner shortcut, selection return
and native save prompt. Earlier pages can still display the map and ride.

Field's own ride uses PGMaps graphics. The online ride also offers SmartImposter
in **Ride settings → Ride drawn by**. Auto skips SmartImposter on touch devices.
A manual choice needs a worker with a WebGPU adapter and canvas support.
On adapters without BC texture compression the engine unpacks tree textures
into RGBA8 and RG8. The iPhone 17 simulator had no compatible adapter and continued
with PGMaps. A successful desktop test does not establish physical iPhone support.

#### Hill files and saved copies

`npm run ski:field-files` (`scripts/ski-hills/build-field-files.mjs`) writes each hill's files to
`public/data/ski-hills/`, about 56 MB for the three. It runs before `npm run dev` and `npm run build`, so
every deployment publishes them; the folder is ignored by git. `index.json` lists each hill's version and
files with their length and SHA-256. A file's name starts with its hash, so a new version never replaces
bytes an older app is reading. Raise `format` in the index when an older app could not read the new files.

The elevation archive (`elevation-archive.mjs`) resamples the game's elevation and surroundings grids into a
Terrarium PMTiles archive, using the same writer and source definition as Field's offline areas and the
package's own UTM projection. Outside that ground it holds `<hill>-land.bin`: 98 km of Mapterhorn elevation
at about 48 m, built by `scripts/ski-hills/build_land.py`. The archives are most of a hill's size (Hart
10.2 MB, Revelstoke 21.0, Troll 12.4) and are fetched only for a saved copy.

Until December 2026 the app carried every hill, about 55 MB, so that 3D and the ride worked offline. Now
`apps/mobile/src/ski/storage.ts` does this:

- **Open.** Uses the saved copy if there is one. Otherwise it reads the index, then the map's files, checks
  length and hash, and keeps them in the system cache, which iOS and Android may clear. Without the site it
  opens from that cache when every file is still there.
- **Save for offline.** Fetches what the cache lacks into a new folder in the app's documents and swaps it in
  when every file is there. Cancelling or failing leaves an existing copy as it was.
- **Update.** The hill list compares the copy's version with the index. A copy is never updated unasked.
- **Ride.** Reads the saved copy or the same published files. A failed start offers a retry.

Downloads of the ride alone, from before the hills were packed in the app, are removed the first time Ski
Hills opens.

The Expo DOM component bundles the game's WebGL renderer, controls and sound. It
reads verified files through a bridge restricted to the selected
hill's file names. It never contacts a rendering server. Both platforms use
`skiDestinations.ts` to match hill packages and `joinWinterHill.ts` to start the
rider on the selected run. The sun uses the hill's position and the device clock.

Field passes `mobile: true` to the shared ride so even a phone with a paired
pointer starts with the mobile graphics settings. The built-in renderer
adjusts resolution, tree distance, shadow detail and effects as frame times
change. It keeps the same canvas, terrain, tree index and rider. Loading,
pausing, taking photos and recording clips don't contribute timing samples.
The native buttons, readouts and minimap keep their screen resolution.
The game owns the settings in `src/game/rideQuality.ts`. A separate engine
that draws on its own canvas manages its own frame rate.

The ride fills the screen, including the space behind the home indicator.
Field passes the device’s safe area to the game so its readouts, minimap and
steering stick stay aligned with the native controls when the phone turns.
Field owns the ride toolbar. On iOS, `PGMapsRideButton` supplies UIKit buttons
and progress indicators. The game keeps steering, the minimap and the live timer
on its own surface. Its `command` method handles both web and native actions.
The host receives only changes to control state. Opening **…** suspends play
while the native options sheet is open. The trail map and simulator both show
the hill's original source names, licences and links there. The package script
takes these from the same pinned `hill.json` so they work before downloading.
The standalone website retains its own controls and credits.

From `apps/mobile`, run `npx expo export --platform ios --platform android`. From
the repository root, run `node scripts/ski-hills/test-field-ride.mjs apps/mobile/dist`.
The test opens the exported game in offline Chrome with a simulated native file
bridge, starts a named run on each hill, checks the toolbar clearance, switches,
hold and cancel events, wing and return to the map. It also checks the fallback
controls. The UIKit views themselves need an installed iOS build.
On a release device, save each hill, then open it in airplane mode. Plan and
ride a route, pause and resume, and return to the map.
The export test checks that neither platform's asset list holds a hill, serves the published files by hash
and exercises the game with HTTP disabled in Chromium. It cannot exercise
device graphics drivers, the native asset loader or the system keyboard.

### Who draws the ride

The ride is drawn by an engine first and by its own picture second (`docs/engine-live-scenes.md`). _Ride
drawn by_ chooses: automatically (SmartImposter, then PGMaps), SmartImposter, or PGMaps; changing it starts
the ride again. _Light_, _Weather_, _Clouds_ and _Visibility_ choose the light and weather and change the
picture as the rider goes, without starting anything again. A ride opens in _Now_: the real sun over that hill at
that minute, from the hill's coordinates and the instant (`src/lib/geo/solarPosition.ts`), moving as the ride goes
on (worked out again every minute); the line under the choices says the hill's clock and where the sun is. A time of
day (_Morning_, _Midday_, _Afternoon_) comes with a _Date_, today until one is chosen. The date moves the sun only:
the ride draws no season, so June has the same snow. After
dark that is the moonlit night below. The sky is clear unless a weather is chosen: it is not the hill's weather
now. The sun sets behind the hill's own ground in the ride's own picture only: the engine has no shadow of the
ground on itself. Both are in the sidebar and, during the ride,
behind the sliders button under the minimap; both are kept in this browser.

- **SmartImposter** (`engineRide.ts` over the shared engine host): the hill as a scene package
  (`rideScene.ts`: the hill's own ground near and the land round it beyond, the trees clear of the
  runs at the height and crown the survey found, each the species the game reads it as, the groomed
  snow), the game's houses, lifts, poles, rails, jumps and route as meshes, and each frame the camera,
  the rider's parts, the clothes and the wingsuit's cloth as they change shape, the snow in the air (mist,
  grains and crystals, as points: the game's `snowThrown.ts`), and the marks the board or skis press (a depth of 1 is the game's deepest, 124 of its units: powder at full
  lean). A clip (`Y`) records the engine's picture. If it stops answering for 5 s once it has
  drawn (a slow start, a hidden tab and a stalled page do not count), or reports a failure,
  the ride's own picture takes over where the rider is.
- **A window at a time.** Hart fits one window, as it always has. A larger hill's window is its own ground for
  800 m each way of a centre (`RIDE_WINDOW_HALF_M`), with its groomed snow every 2 m. Once the rider is part-way to the edge the next window, ahead along the rider's way, is made a step at a
  time (3 ms a frame), and it is sent when the rider leaves the safe middle (half-way to the edge). Everything
  heavy is one of those steps: sorting the trees, the snow, the ground, the scenery's meshes, and packing the
  scene for the engine (`session.prepareScene`), so little is left for the frame that changes windows. Measured
  down The Last Spike at 60 m/s under SmartImposter (21 December 2026, this Mac, busy with other work), before
  all of them were small steps and after: the change itself took 46 ms at the median, then 11; the worst frame
  spent preparing took 27 ms on the page, then 4.4; the worst gap between frames was 72 ms, then 36. A window is
  now ready after 27 to 35 frames (0.4 to 0.7 s) instead of 6 to 8. The old scene stays on screen until the
  engine has drawn the new one. The first window, at the ride's start, is made at once.
- **The forest to the horizon, in three rings.** Every surveyed tree stands in the window's fine ground. Past it
  one in four of the hill's own trees stands for the rest with a wider crown (`windowTrees`), so far slopes are
  wooded and the runs cut through them stay open. Past the square the trees were surveyed in, the engine grows its
  own distant forest to the tree cover the package measured there (`distantWoods`, from `surroundings.bin`), and
  none where the survey had no LiDAR, so a slope beyond it can look barer than it is.
- **PGMaps**: the ride's own three.js picture in `vendor/hart-ski-hill`. It draws every choice too: the
  sun where the light puts it (its long shadows baked again for each sun), its colour and the sky's,
  dusk and night dark, overcast soft and without hard shadows, falling snow or rain round the eye, and
  haze from the visibility. The ride's own sun, a clear sky and 12 km look as the ride always has.
- **Night is rideable in both.** As the sun goes down a moon takes over (`moonFor`: the same stated moon
  every night, opposite the sun and climbing as it sinks, about 44° up in the south at _Night_): a dim,
  cool light from its place, casting the live shadows and, in the ride's own picture, the long baked ones
  again. The snow reads a soft blue-grey, clearly lighter than the trees, with the rider, the poles and
  the next turns plain; the sky is dark with the moon in it. Under cloud the moon is hidden and dimmed:
  darker, shadowless, still rideable. Falling snow at night stays visible.
- **One light for both.** The choice is worked out once (`resolveLight`, `src/lib/engines/conditions.ts`)
  and handed to the picture drawing: the ride's own takes the sun's place and colours as they are; the
  engine is sent them in `pgmaps-environment`, with snow on its trees, the moon (`nightLight`) and the moment
  the light is of (until 22 December 2026 the message said 14:00 for every light; SmartImposter reads only the
  sun's place, so no picture changed).
- **By night.** The ride hands a renderer the headlamp with each view (`RideViewpoint.lamp`) and the stars with
  the light (`RideConditions.stars`, worked out from where the drawn sun stands, so a stated night has that
  day's midnight sky). `engineRide.ts` turns both into the engine's frame (`frame-lamps-v1`, `sky-stars-v1`).
- **Replay and photographs** are the game's (its README) and drive either picture through the same views: the lens
  of a view (`fovDegrees`) goes to the engine each frame, which follows it at no extra cost since December 2026.
  Best times stay in the browser (`hart-ski-times:<hill>`), apart for skis and board.
- **Far trees.** Past a window's fine ground one tree in `RIDE_FAR_TREES_EVERY` (4) is sent, its crown wider to
  cover for the rest. On 17 December 2026 at 1920 × 1080 the wooded views of Revelstoke took 11 to 14 ms a frame so;
  one in two took 13 to 24 ms and looked the same, all of them 53 to 88 ms.
- **What still differs, looked at side by side (16 December 2026).** The engine's sky is its own: a blue
  dome where the ride's is pink and gold under its morning sun, and a blue rather than violet dusk. Its
  crowns carry only a light frost of snow where the ride's own trees are white on every tier. Its trees
  are its own detailed models, the ride's its own stylised ones. By night both have the
  same navy sky, stars and headlamp; the engine's moon is not drawn in it, and its lamp casts no shadow.
- **The same trees in both.** Tree for tree, both pictures draw one species in one place: the game gives each tree
  its species when it reads the hill, from the zone the package names (its README, _Trees and species_). Its
  low-poly models stand in for two: Douglas-fir is drawn as its fir, western larch as its pine; and any young
  conifer is its narrow spire. Heights still differ: the engine draws a tree as tall as surveyed, the ride's own
  picture halves what is above 8 m, as at full height its few big boughs fill the view and shade whole runs. A
  rider in the air is stopped up to the top of whichever is drawn (`fullHeightTrees` in `engineRide.ts`): a 25 m
  tree to 25 m under the engine, to 16.5 m in the ride's own picture. On the snow a trunk is as wide in either, so
  times compare. Up to 22 December 2026 both pictures stopped the rider only to the lower height.
- **The fallback.** SmartImposter needs WebGPU. Automatic skips it on phones and tablets. If it is not built,
  does not answer, lacks what the ride needs, does not draw the hill within a minute or fails, the ride's
  own picture takes over where the rider is, and a line over the ride (and under the choice in the
  sidebar) says why.

### Making a hill rideable

A hill becomes rideable by data alone: its ride package, and one entry. Nothing on the page changes.

- **The package** is a folder under `vendor/hart-ski-hill/public/hills/<package>/`, in the game's format
  (its README, _Hill package format_): `hill.json` (the hill, its UTM grid and attribution), `terrain.bin`
  (the hill's ground, 2 m at Hart, 4 m at Revelstoke and Troll), `runs.geojson`, `lifts.geojson`, `boundary.geojson`,
  `forest.geojson`, `areas.geojson` (glades and parks, when there are any), and for the land round it
  `surroundings.bin`, `trees.bin` (every tree found in a square round the hill) and `neighbourhood.json`
  (houses and roads). `winterHill.ts` reads whichever package the hill names.
- **The entry** in `scripts/ski-hills/hills.json` gives the package name. The generator reads the forest zone from the same source as the package (`forest.zone` in its `hill.json`, `SBS` at Hart and Troll, `ICH` at Revelstoke). The package's is what
  its trees are; the entry's only tells an engine early which models to fetch, and `rideScene.test.ts` holds the
  two equal. A forest neither zone fits needs a row in the game's `src/hill/forestZones.ts`. The page's list joins the package's runs, in all their parts, and its lifts by OpenStreetMap
  way (`way` on each lift in the hill file). The same join gives the ride how each lift runs, which
  the package does not hold: `seats`, `perHour`, `rideMinutes` and `stations` (the outline at each end), read
  from OpenStreetMap by `build_hills.py`. Where OpenStreetMap gives two ride times, the script takes the one
  with a plausible rope speed.
- **The scripts** are the game's, and everything about one hill is in its config,
  `scripts/hills/<package>.json` there (its README, _Building a hill package_): names, region, the
  OpenStreetMap boundary way and box, the UTM zone, the DEM's tiles and box, the grid's spacing and margin,
  the size of the land and tree squares, the output folder and the attribution. `fetch_sources.py` fetches
  the two extracts it names, to a folder outside the repository; `build-hill.mjs` builds the hill and
  `build_surroundings.py` adds the land, trees, houses and roads from the configured sources. Hart's
  package, rebuilt from its config, is the committed one byte for byte. Its crown radii are a rule of
  height, not surveyed. Revelstoke's ground is HRDEM's (LiDARBC covers only two thirds of it), averaged to
  4 m. What a hill larger still would need is in that README's _A large hill_. After a package is built or
  rebuilt, run `build_forest.py <hill> --trees-only` here (_Trees_).

## Known rough edges

Left as they are on 17 December 2026. The first two are the game's (its README lists them too), the next two
SmartImposter's.

- Lift stations, huts, name boards and run signs are not lit at night, in either picture.
- The skis poke through a gondola cabin for a moment as the rider steps in.
- Distant lift ropes look slightly broken up under SmartImposter, which draws a thin line only where a pixel
  falls on it, and its headlamp casts no shadows.
- On a busy machine SmartImposter could drop to about 30 frames a second on 17 December, with about 8 ms of each
  frame on the processor choosing which trees to draw. Profiled again on 21 December at the pinned engine
  (`15e7e78`), that choice took about 2 ms a frame on The Last Spike and the ride held 60 on a busy machine, so
  moving it to the graphics card would save little.
- The phone layouts were checked on a simulated phone, upright and sideways, never on a real one.

## The reference

The behaviour was studied from a capture of SteepDeep's Revelstoke map, a commercial product with no
licence to reuse. Only the behaviour was taken. Never bring in its code, map style, icons, data or
keys. The capture held no run, lift or boundary shapes.

## Loading

Measured on 16 December 2026 with `scripts/map-loading/measure.mjs` and
`scripts/map-loading/setups/ski-hills.mjs`: the woods, trees, groomed snow, relief, contours and runs were
present on every frame of a drag, a zoom in and a zoom out, on both hills (figures in
`docs/map-layer-loading.md`). Turning the map, which orders the trees again, held 60 frames a second on an
Apple GPU at 1400 × 900, the worst frame 33 ms. No slower machine or real phone has been measured.
