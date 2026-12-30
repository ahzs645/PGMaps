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

### Summer

**Winter | Summer** in the sidebar (`season=summer`; winter without it) shows the same hill with the snow gone, on the ground map
and the trail map. Walking and bike trails take the place of the ski runs. A summer hill is a `SkiHill` like any other
(`summerHill`, `summer.ts`), so the list, search, details, table, profile, tours and both maps' layers are the winter ones.

- **The trails** are OpenStreetMap's paths, footways, cycleways, bridleways and tracks on the hill and up to about 600 m past its
  boundary, and any mountain coaster. `scripts/ski-hills/build_summer.py` keeps every named one and unnamed paths of 150 m or
  more, and leaves out private ways, pavements, crossings and roads that are part of a ski run. Parts of one trail are joined,
  the lower end first; a trail mapped as one way keeps its direction, and only it has arrows.
- A rating is the trail's own mountain bike sign (`mtb:scale:imba`), which has the ski signs' shapes. A trail with none is
  "Not rated", however steep. **Kind** says who a trail is for only as far as its tags do; otherwise it is only a trail. Nothing
  says that a trail is open, dry or fit to use.
- In the 29 December 2026 extract Revelstoke had 26 trails (17 named) and Otway 37. Hart and Troll had none, and the page says so.
- **Lifts.** All of them are drawn, as they stand there all year. Which run in summer comes only from the resort's own page
  (`summer` in `hills.json`, with the year, the source and the day it was read): at Revelstoke the gondola's two halves, for the
  [2026 season](https://www.revelstokemountainresort.com/whats-happening/events/summer-opening-day). Only those move. For any
  other lift the details say **Not known to run**.
- **Looks.** Summer, Golden hour and Night (`SUMMER_LOOKS`), one for each light. The chosen look is one setting for both seasons:
  Golden and Night stay chosen, and any other shows as Summer. The single trees are the winter ones multiplied by a green
  (`SUMMER_TREES`), which turns the snow on their boughs into sunlit needles.
- **The painted map** has summer pages in the same styles and lights, `<hill>-trail-map-summer….webp` with their own `.json`, made by
  `build_trail_map.py --summer`. The view is chosen by the ski runs and the trails together. The ski runs stay open grass; above
  the woods the ground turns to rock, and only the highest ground, far off, keeps its snow. The treeline is the hill's own where
  its woods end on it, otherwise 1,750 m, a painter's figure and not a survey.
- **Winter only:** the ride and route planner, the ski day, snow and weather, avalanche forecasts, falling snow, skiers, floodlights,
  the closures report, sun hours, boundary signs and the poster. The address `show=ride` is always winter.
- The switch keeps the camera and a chosen lift. The trail map holds the old picture until the new one is decoded.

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
- **Day, sunset and night.** Each picture is painted three times, by day, at sunset and after dark, and the map's look says
  which is shown (_Map looks_, `pictureLight`): a dark look shows the night one and Golden the sunset. **Light** in the Layers
  panel is that same setting as **Auto** (follow the theme), **Day**, **Sunset** or **Night**, so the two maps never disagree. At night windows are lit, and warm light lies along the
  trails OpenStreetMap marks as lit (`lit=yes`, the `lit` of a run's part). On 28 December 2026 that was 90 of Otway's 187
  sections and nothing at Hart, Revelstoke or Troll. A trail without the mark is not known to be dark, so nothing says it
  is. A run's details say **Lit after dark** where it is marked. Runs, lifts and signs keep their colours. The poster is a
  sheet to print and is always by day.
- The generator does not pin numpy or Pillow. On another machine the same script stacks some trees in another order and
  changes nothing else, so the day pictures committed before the others were kept.
- **Picture style** in the Layers panel, Painted or Simple, is kept as `pgmaps-ski-hills-trail-map`. Each style is a file of
  its own (0.2 to 1 MB), fetched when shown; the next picture is decoded before it and its lines replace the last.
- Areas are not filled, as the picture has its own woods; one chosen from the list is. Picking a route's start or finish
  shows the ground map until it is picked. The library, offline areas, sun and avalanche layers are the ground map's only.

#### The poster

Choose **Export trail map** in the winter sidebar or map menu to open the square **Sign**. On **Trail map** the picture
switch offers both **Sign** and the tall **Poster**. For example, the address for Troll's sign is
[`/dev/ski-hills?hill=troll&show=trail&picture=sign`](/dev/ski-hills?hill=troll&show=trail&picture=sign).
Both sheets have names along the runs, difficulty symbols, heights, a key and an inset where needed. A worker paints
them in the browser from the hill's own data (`src/pages/dev-ski-hills/poster/`). No resort artwork ships with the site.

| Picture                   | Printed size                                | PNG                                              |
| ------------------------- | ------------------------------------------- | ------------------------------------------------ |
| Sign (`picture=sign`)     | 36 × 36 inches (3 × 3 feet) on every screen | Web at 2700 × 2700 px or Print at 5400 × 5400 px |
| Poster (`picture=poster`) | 24 × 27 inches, or 16 × 18 on a phone       | 3600 × 4050 px, or 2400 × 2700 on a phone        |

1. Pick **Best view** or a compass direction. The sign fits the outline and draws its frame, snowy edge, trees and
   mountain title procedurally. A dashed **Approximate model extent** marks the footprint of the data where no ski area
   boundary is mapped. The soft edge around the woods is decoration.
2. **Edit sign** accepts your own logo (PNG, JPEG or SVG up to 2 MB). Use **Place** to add text or facility symbols.
   For a building with several services, choose **Callout**, enter its name, select the services and click
   the building followed by the position for its label. **Add callout** draws an arrow, the name and its
   symbols. The legend includes each symbol once. Use **Trail** to draw a line point by point, then **Finish trail**.
   A proposed line is labelled and dashed. Zoom in before placing small details. Choose **Edit** beside an addition
   to move or rename a place, undo points or extend a trail. **Apply changes** updates the sheet. Cancelling leaves
   the previous version intact.
3. **Export** writes the entire sheet, independent of screen zoom, filters or the selected run. Choose PDF for a print
   at actual size, SVG to edit the layers, or PNG for a single image. The print PNG redraws the lettering and paths at
   150 dpi over the same painted terrain. Use PDF on devices without room for a large canvas.

The additions are positions on one sign in one direction. Choose **Download draft** in the editor before leaving the
trail map, then **Open draft** to resume on the same hill and view. The JSON holds only the additions, logo and
alignment information. Check placement if the drawing has changed. Otherwise the edits last only while this hill's
trail map is open. They never enter the URL, the shared painting cache, the hill's files, the route planner or the
ride. The sign labels personal additions as an unverified draft. It shows no live closures. Check missing runs,
facilities, boundaries and conditions with the resort before using the drawing for publication.

- `signDraft.ts` allows 200 additions (`MAX_MARKS`), 256 points per trail (`MAX_POINTS`) and 48 characters per
  name (`MAX_LABEL`). `SignEditor.tsx` reads drafts up to 4 MB. The logo limit is `MAX_UPLOADED_LOGO_BYTES`.
- `usePoster.ts` stops a worker when its sheet or direction is superseded. `TrailMapView.tsx` keeps the last
  drawing and its layers together until the next one is ready. Only the requested sheet with its current edits
  can be exported. Changing details or zooming needs no new terrain tiles.
- `view.ts` scores how much of the hill can be seen and how far apart its runs are. The sign looks down more steeply.
  `layout.ts` finds room for the title and key. `page.ts` says where each line falls and what is hidden, in the same
  form as `<hill>-trail-map.json`.
- `paint.ts` paints the ground, woods, roads and buildings from the page's own files, the ride package and Mapterhorn's tiles.
  `sheet.ts` draws the lines and names in the colours of `skiHill.ts`. `poster.worker.ts` puts the sheet together.
- **Export** uses the printed map sheets' own form and writer (`MapSheetOutput` and `sheetFile`). `pen.ts` records paths
  and text for PDF and SVG, with named SVG layers. The terrain and any supplied logo are embedded pictures. The sign's
  PDF embeds Inter SemiBold when available. The web PNG uses the preview's lettering. The print PNG uses the SVG's lettering.
- Lines lie on the painted ground, not at their own heights, which are true only at their corners. One less than a tree's height
  under the crest in front of it is drawn along that crest. Land that stands above a
  low hill moves the hill down the page until the title has sky behind it.
- The inset is made only for runs that are hidden or too crowded to tell apart. Those runs are pressed and framed there.
- Heights mark named buildings, the top of the highest lift and the base. The sign also names other visible lift tops
  and access roads where there is space. The painter assigns no services to an unnamed building.
- The names are in the picture, so the page puts only the chosen run, a planned route and the profile's marker over it
  (`PosterMarks`). A filter or a closure does not change it, and the sheet says it shows no closures. If a run has no room
  for its name, the page says which.
- The tall poster takes about 5 s for Hart and 10 s for Revelstoke on a laptop-sized machine without a graphics card.
  Painting either sheet needs Mapterhorn's tiles and an internet connection. The page keeps the last unedited painting.

### Moving lifts

Chairs, cabins and bars go round on the lifts, on the ground map and the trail map (`liftCarriers.ts`, `SkiMovingLifts.tsx`).
**Moving lifts** in the Layers panel turns them off (`pgmaps-ski-hills-moving-lifts`; on by default in `SKI_DEFAULTS`).

- They are for show. Nothing says a lift is open, and the switch says so.
- How many there are, how fast they go and where each is come from the ride's own `LiftLine`, fed the same seats, people an
  hour and minutes. The map gives it a straight line on an even slope, so a chair is not at the same place as in a ride.
- They go up on the right-hand side of the line, facing uphill. They are thinned where they would crowd, left out over the
  lift's name and on a lift too short to see. From far off the clock runs up to eight times faster, or nothing would seem to move.
- A magic carpet has nothing hanging from it and stays a line.
- They stand still while the camera moves and until the map has finished loading, because `useTerrainFraming` waits for an
  idle map to settle a framing. They never move for a reader who asks for less motion.
- They keep the map drawing: about 70 frames a second at rest instead of none (`docs/map-layer-loading.md`).

### Other skiers

Skiers come down the runs on the ground map in 3D (`mapSkiers.ts`, `SkiMapSkiers.tsx`), as small figures in red, blue or gold
jackets, and other people ski and ride lifts in the ride (`world/others.ts` in the game). They are made up. Nobody was counted,
and the switch and the setting both say so.

- The owner wants none on a flat map: the ground map in **2D** and the painted trail map have neither the skiers nor their switch.
- On the map in 3D, **Skiers** in the Layers panel turns them on (`pgmaps-ski-hills-skiers`; off by default, the owner's choice). They keep off what
  the resort's report says is closed. There is at most one to 60 m of run and one to 120 pixels of it on the screen, so from
  farther off fewer are drawn, always the same ones. They share the moving lifts' clock and their pauses (`useMovingMarks.ts`).
- In the ride, **Other skiers** in Ride settings is A few, A busy day or None. They carve down every run but the glades, go up on
  T-bars, chairs and carpets, and wait at the foot of a lift. A gondola's cabins show nobody. They step aside from the rider and
  cannot be run into. The ride does not know the resort's report, so they are on closed runs there too, as the rider can be.
- Where each of them is depends only on the ride's clock, so both pictures of the ride agree. They are the rider's own figure in
  six other outfits, made simpler (`figure/otherFigures.ts`): the nearest 48 within reach are drawn, 18 on a phone, and up to four
  of each outfit by SmartImposter.

### Peaks and places

`build_hills.py` keeps the named peaks and settlements OpenStreetMap has within 6 km of the hill (`places` in the hill's file;
`--places-only` renews nothing else). `SkiPlaces.tsx` names them, with a peak's height where the map has one. The ground map
shows peaks only, as its basemap names the towns; the trail map shows both, where its picture has them in view. The names of
runs and lifts come first where there is no room. **Peaks and places** in the Layers panel turns them off
(`pgmaps-ski-hills-places`). Bus stops are left out.

### Falling snow

**Falling snow** in the Layers panel (`SkiSnowfall.tsx`, off until asked for, `pgmaps-ski-hills-snowfall`) is a canvas over the
map, for show: it says nothing of the weather, and the switch says so. The map does not draw for it. It hangs still for a
reader who asks for less motion.

### Tours

**Guided tour** in the "…" menu goes round the hill, on either map (`tours.ts`, `SkiTourBar.tsx`).

- There are three: the hill in short, every lift from the base up (at most 12), and the longest run of each rating. All are
  made from the hill's file; one with nothing to show is left out. Never write one for a named hill.
- A stop is shown as a choice is, and the camera is still `useTerrainFraming`'s, but it is not the reader's choice: the
  address keeps no `item`. Choosing something, riding or opening the weather ends the tour.
- A stop lasts 8 seconds. Moving the map by hand pauses it. For a reader who asks for less motion it starts paused.

### A day replayed

**Your ski day** in the sidebar opens a GPX track from a watch or phone and replays it in 90 seconds on either map
(`skiDay.ts`, `SkiDaySection.tsx`, `SkiDayReplay.tsx`). The file is read in the browser and neither uploaded nor kept.

- **Which lifts and runs.** A lift was ridden when the track follows 60% of it upwards from its lower third, within 40 m and no
  faster than 7.5 m/s. Between lifts, each stretch goes to the nearest run within 45 m, and scraps are dropped. Two runs side
  by side can be mistaken for each other, and the list says so.
- Descent, distance, top speed and time moving are the shared activity figures (`src/lib/activity`).
- A track broken by more than 250 m is not joined by a line. On the trail map a point off every run and lift is nowhere.
- A track that is not on this hill, or has no times, says so. It was tested on made-up tracks with a phone's error, never on
  a real day's.
- Planning a day ahead is the route planner's.

### A picture, and the map alone

Both are in the "…" menu on either map.

- **Save a picture** saves the map as it is, falling snow included, as a PNG with the hill's name and the map's credits under
  it (`savePicture.ts`). It is left out in Field's web view, which cannot save a file. The poster is the sheet to print.
- **Hide the buttons** leaves only the map, over the whole window. Any movement, tap or key shows **Show the buttons** for a
  moment, and Escape brings everything back. The map stays the same one, so the camera does not move. The credits stay.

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
  kind is chosen. Its key is in the legend, without a note under it (the owner's choice, 29 December 2026).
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

### Fall lines

Choose **Explore fall lines** on a downhill hill in winter, or **Explore fall line** on a
run. [007 at Revelstoke](/dev/ski-hills/?hill=revelstoke&show=fall-line&item=007) is an
example. A link keeps the hill, the run's usual `item` and, when a section is picked, its
OpenStreetMap `way`. **Back to map** keeps the selected run. **Ride this run** uses the
existing ride start for the run. A ride can start higher up than the section being inspected.

The fall line points in the direction of steepest descent. The purple and orange band
shows how steeply the surface tilts across the run. Left and right are the skier's, facing
downhill. The strip below the model straightens out the selected section, from start to
end, with skier's left along its upper edge. Drag it or use the arrow keys to inspect any
point. The reading shows the pitch along the run and the pull across it in degrees.
A negative pitch marks a local climb in the direction of travel.
The summary above the shape buttons shows how much of the selected centre line pulls to
each side. Tilts under 4° count as mild. Open **Details** on a phone for these numbers.
**Whole hill** shows every centre line. Select one to examine it. The four percentages
also open rankings by shape on that hill, including short and unnamed runs.

The page loads `fallLine/` on demand. The model, strip, rankings, ball paths and snow
scenario all run in the browser using the hill files that already supply the planner and
ride. There is no analysis service, terrain tile provider, API key or per-run data build.
Opening a new hill needs its static files. Once a hill is loaded, exploring it works
offline without downloading more data. The model uses a metre grid separate from the geographic
map. Three.js draws the relief. A browser without WebGL gets a plan view with the same
measurements. Single trees follow the map's setting.

#### Measurements and limits

- `prepareRuns` joins each mapped section to the hill package by way ID and orients it
  downhill. It samples at intervals of at most 5 horizontal metres. Each section keeps
  its own profile and ball paths, even when it touches another one. Shape shares weight
  every section by distance. Branches count separately, so their combined length can
  exceed that of a single descent. Missing sections are flagged.
- In the grid, east is positive x and south is positive z. The skier's right is the unit
  tangent rotated clockwise. The negative elevation gradient projected on these two
  directions gives the along-run and cross-run slopes. Their arctangents are the angles.
  The colours reach full strength at 25° of cross slope. The gradient spans 10 m or the
  source spacing if larger, shortened at a grid edge. The ground is sampled at 2 m at
  Hart and 4 m at Revelstoke. Troll's 4 m simulation grid comes from 30 m MRDEM. Its
  fine-scale changes and the positions of narrow ridges and troughs are especially uncertain.
- A mapped width takes precedence. Elsewhere, pairs of nearby tree crowns within 32 m
  of the centre can suggest an edge. The intervening widths are smoothed along the run.
  Glades and gaps use the map's assumed groomed width for the rating. Dashes mark those
  estimates. Sampling stops at the edge of the elevation grid. A minimum display width
  helps at a distance and has no effect on the numbers.
- A sample is **sideways** when the fall line is at least 20° off course and the middle
  tilts sideways by at least 4° and at least half the absolute difference between the
  two signed edge tilts. Otherwise, both edges leaning inward by at least 5° make a
  **trough**, both leaning outward by at least 5° make a **ridge**, and the rest is
  **straight**. These thresholds are conventions for exploration.
- **Drop balls** releases rows of five about 30 m apart, up to 40 rows. They follow the
  steepest descent for up to 100 horizontal metres or to the end, stopping at flat ground
  or the grid boundary. A ball leaves the run if its distance to the nearest point on
  the section exceeds the width on that side. At the outside of a bend, distance is
  measured from the shared corner. The count depends on the estimated edges. Balls
  have no steering or momentum. **Follow run** uses the shared flight plan and the section's height
  profile to tilt the camera down on steeper ground. On slower devices the model can
  draw fewer trees and a lighter mesh during movement while retaining every measurement.
- **Snow** starts with an illustrative metre of cover. The depth selector offers
  0.5, 1, 2 and 3 m. Where the latest saved report in `snowReports.ts` has a positive
  base depth, that dated value is also available. It is a starting depth for the model.
  The model adjusts it by up to 75% more in hollows and 75% less over local highs,
  then recomputes slopes, shapes and traces. It has no live measurements along a run.
  Wind, grooming, surface hazards and current closures cannot be inferred from it.

Register another downhill package as described below. `register.mjs` derives the ground
spacing from the source and grid. The registry-driven tests in `fallLine/analysis.test.ts`
exercise both surfaces and the ball paths on every section. Run
`npx vitest run src/pages/dev-ski-hills/fallLine` and
`npx playwright test tests/e2e/ski-fall-line.spec.ts` to check the calculations and the controls.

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
sections in the 29 December 2026 extract keep their own direction and difficulty. Each profile covers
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
python3 scripts/ski-hills/build_summer.py otway --refresh
uv run scripts/ski-hills/build_trail_map.py otway --summer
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
3. Add the hill's report and operations links under the same ID in [snowReports.ts](../src/pages/dev-ski-hills/snowReports.ts). Use `reports: []` until a dated observation is available. The explorer offers simulated depths even without a report.
4. From the repository root run the following, replacing `troll` with the new ID. The last two commands verify generated references and compare all hills.

```sh
python3 scripts/ski-hills/build_hills.py troll
uv run scripts/ski-hills/build_forest.py troll
python3 scripts/ski-hills/build_land.py troll
uv run scripts/ski-hills/build_horizon.py troll
uv run scripts/ski-hills/build_trail_map.py troll
python3 scripts/ski-hills/build_summer.py troll
uv run scripts/ski-hills/build_trail_map.py troll --summer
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

A chosen run starts at its top. A chosen lift starts at its bottom, waiting for the next chair, cabin or bar: **Ride up** in
its details, or `?show=ride&item=<lift>` (`rideStart`, `rideFromLift` in the game). At the top the rider carries on as usual.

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

### Lights and cabins

After dark the ride lights the hill (`rideDress.ts`, `RideDressFields.tsx`; `world/nightPlan.ts` in the game). Stations and houses
are always lit. Lamp posts stand along lit runs, with their light on the snow; the choices are kept for every hill
(`pgmaps-ski-ride-dress`).

- **Floodlights after dark: As far as known** draws a hill's own lamp posts where we have them (_Lamp posts_, below), which is
  Hart, and none that are made up. Elsewhere it lights the runs OpenStreetMap marks as lit. Where there are neither and the hill's
  own site says it opens after dark, every groomed run is lit, and the note under the choice says that which runs are lit is not
  published. No hill needs that now. Hart is open weekdays to 9 pm from 4 January 2027, from
  [its hours page](https://www.hartskihill.com/hours.html), read 28 December 2026 (`nightSkiing` in `hills.json`, with its
  source and date). **Every groomed run** and **Off** hold on any hill.
- **Every groomed run** adds made-up posts between the real ones: every 44 m, from side to side, clear of runs, ropes, trees and
  walls. Glades are never lit.
- A real post is turned to the nearest run and is 11 m high, with two lamp heads. All of that is assumed. One that falls inside a tree or a wall of the game's
  own steps out of it, by 6 m at the most.
- The light is drawn after the reference's night runs (_The reference_): cream, wide enough that one lamp's pool runs into the
  next, with a bright head and a soft halo round each lamp that stays in sight from far down the hill, over deep blue snow and sky.
- The ride's own picture lights the snow under every lamp. An engine frame takes only four lamps, the headlamp and the three
  nearest posts, so SmartImposter lights the snow round the rider and shows lamps farther off as points of light over dark snow.
- **Lamp posts** were read by hand on 28 December 2026 off the City of Prince George's orthophoto of 5 May 2026 (0.075 m, from Esri
  World Imagery) and are kept in `scripts/ski-hills/floodlights.json`: 15 at Hart, 4 of them only probably lights, and 67 at Otway,
  15 of them only probable. A post counts as clear where lamp heads show on it or in its shadow. They are within about 2 m. Lift
  towers are left out: Hart's upper lift has three with box-shaped tops that look like lamps. A photo by day cannot say that a
  lamp works, and posts under trees can be missing, most likely on Otway's older loops by the stadium.
  `build_hills.py <hill> --lights-only` puts the list in the hill's file, then `build_trail_map.py <hill> --lines-only` puts it
  on the trail map without painting again.
- **Floodlights** in the Layers panel shows them on both maps (`SkiFloodlights.tsx`), as yellow dots by day and cream lamplight on the snow after
  dark, the probable ones fainter. It is the only place for Otway's, which has no ride.
- Revelstoke has three posts by the base gondola that may be lights, not read in yet. Troll's photo (2013, 0.5 m) is too coarse.
- **Still to settle:** Esri lets people trace features from World Imagery, but what its terms say of publishing them was read only
  second-hand, on OpenStreetMap's wiki, and the City's licence page does not name its orthophotos. Ask before the list is reused elsewhere.
- **Gondola cabins** (Classic or Panorama) and **Cabin colour** show only on a hill with a gondola. OpenStreetMap gives a
  lift's seats and times, never its cabin, so these are the reader's choice and not the resort's. There are no bubble
  chairs: none of our lifts is mapped with one, and SmartImposter cannot draw what is seen through.
- Field's own ride uses the defaults, with no choices, and has a few other skiers in it.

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
| Moving lifts, riding up from a lift's details              | On both maps, with a switch; **Ride up** in a lift's details                                | Lines and stations only. A ride starts from a run; inside it any lift can be boarded                       |
| Painted trail map, by day, sunset and night               | Trail map                                                                                   | In the hosted map                                                                                          |
| Summer: walking and bike trails, green ground             | **Winter / Summer**, on both maps                                                           | In the hosted map                                                                                          |
| Tours, falling snow, the map without its buttons          | On both maps                                                                                | In the hosted map                                                                                          |
| Named peaks; a day's track replayed; saving a picture     | On both maps                                                                                | Named peaks in the hosted map only; no replay or picture                                                   |
| Lights after dark and cabins in the ride                  | Ride settings                                                                               | The same lights, with the usual cabins. No choices                                                         |
| Floodlights on the map                                   | **Layers → Floodlights**, on both maps                                                      | In the ride only                                                                                          |
| Other skiers, made up                                     | **Layers → Skiers** on the map in 3D; **Other skiers** in ride settings                     | A few, in the ride only                                                                                    |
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
for the full online layers, fall lines, advanced game and the 3D shortcut on builds without
native terrain. The local map stays mounted underneath. **Map options → Explore fall lines**
and the same action on a downhill run open the hosted view with the current selection.
Saving a hill for offline use does not install the online viewer. For a map request
Field waits for a visible MapLibre canvas or the fall-line view. After 12 seconds it requests a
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

- Name boards and run signs are not lit at night, in either picture. Stations, huts and lit runs are (_Lights and cabins_).
- The skis poke through a gondola cabin for a moment as the rider steps in.
- Distant lift ropes look slightly broken up under SmartImposter, which draws a thin line only where a pixel
  falls on it, and its headlamp casts no shadows.
- On a busy machine SmartImposter could drop to about 30 frames a second on 17 December, with about 8 ms of each
  frame on the processor choosing which trees to draw. Profiled again on 21 December at the pinned engine
  (`15e7e78`), that choice took about 2 ms a frame on The Last Spike and the ride held 60 on a busy machine, so
  moving it to the graphics card would save little.
- The phone layouts were checked on a simulated phone, upright and sideways, never on a real one.

## The reference

The fall-line explorer follows the published measurement approach in Brian Busch's
[Utah Ski Runs in 3D](https://buschbrian.github.io/projects/utah-ski-runs-3d/).
PGMaps uses its own hill packages and analyses every mapped section on the device.
The example's Utah measurements, imagery, snow records and source code are not bundled.

Related projects reviewed for the explorer

| Example | What to look for | Code or method |
| --- | --- | --- |
| [OpenPiste3D](https://alexeymtv.github.io/openpiste3d/viewer/) | Terrain-following run surfaces and the sources of width estimates | [GitHub](https://github.com/alexeymtv/openpiste3d) |
| [Obertauern Atlas](https://obertauern-atlas.pages.dev/?area=resort) | A profile linked to terrain and a flight down a run | [GitHub](https://github.com/zigaplahutar/obertauern-atlas) |
| [Swiss Slopes and Trails](https://dtenwolde.github.io/ski-slope-visualizer/) | Comparing gradient, aspect and sun using queries in the browser | [GitHub](https://github.com/Dtenwolde/ski-slope-visualizer) |
| [Piste3D](https://www.piste3d.com/) | Select runs and lifts on forested 3D terrain to see their length, drop and steepness | [Terrain sources](https://www.piste3d.com/about) |
| [whiteworlds](https://whiteworlds.app/) | Switch between posted grades and measured gradients, or compare the steepest 100 m of each run | [Measurements](https://whiteworlds.app/about/) |
| [Piste off](https://pisteoff.app/) | Explore modelled downhill lines in a chosen area and see how pitch, aspect and snowline affect the result | [Data and limits](https://pisteoff.app/sources.html) |
| [OpenSkiMap](https://openskimap.org/) | Worldwide coverage of mapped runs and lifts | [GitHub](https://github.com/russellporter/openskimap.org) |
| [OpenSkiStats](https://openskistats.org/) | Orientation statistics by ski area | [GitHub](https://github.com/dhimmel/openskistats) |

The behaviour was studied from a capture of SteepDeep's Revelstoke map, a commercial product with no
licence to reuse. Only the behaviour was taken. Never bring in its code, map style, icons, data or
keys. The capture held no run, lift or boundary shapes.

The day and night trail map, the moving lifts and the ride up from a lift's details were prompted by a capture of an
Oberjoch ski map (Max Pfeiffer, munadi-ai.com), read on 28 December 2026. It has no licence to reuse either: behaviour only.
So were the tours, the replayed day, the sunset pictures, falling snow, the names of peaks and places, the saved picture and
the map without its buttons, and the summer map. It also names bus stops, which this page does not. The look of the lights after dark was matched
by eye to its public page; the light itself is our own.

## Loading

Measured on 16 December 2026 with `scripts/map-loading/measure.mjs` and
`scripts/map-loading/setups/ski-hills.mjs`: the woods, trees, groomed snow, relief, contours and runs were
present on every frame of a drag, a zoom in and a zoom out, on both hills (figures in
`docs/map-layer-loading.md`). Turning the map, which orders the trees again, held 60 frames a second on an
Apple GPU at 1400 × 900, the worst frame 33 ms. No slower machine or real phone has been measured.
