# Ski hills (`/dev/ski-hills`)

A terrain map of a ski hill's runs, lifts, areas and boundary. Choosing anything turns the map to
face up it and fits it into the part of the screen no panel covers. Revelstoke Mountain Resort and
Hart Ski Hill are on it today.

## The camera

`src/lib/geo/terrainFraming.ts` works out the camera (no DOM, tested) and
`src/components/map/useTerrainFraming.ts` drives the map with it. Both are general: any terrain map
can use them.

- **Direction**: from the subject's lowest point to its highest, so uphill is at the top. The whole
  hill faces up its lifts, the longer climbs counting most (`hillView`).
- **Tilt**: from the subject's slope in `uphillView`; 0 in 2D.
- **Fit**: the line's own points are projected at the height they are drawn, then the camera moves
  until all of them are in the clear area. `fitBounds` is not used: it frames a flat box, and at 1.5
  times the height the top of a run lands off the screen.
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

- The winter base map recolours the basemap in `winterStyle.ts`: white ground, pale blue woods, blue
  water; the basemap's own paths and pistes are hidden. It stays light in the dark theme. Satellite
  is the other choice.
- Relief, contours and 3D come from Mapterhorn tiles, drawn 1.5 times the height (`EXAGGERATION`);
  the legend says so. Figures use true heights.
- The boundary is a dashed orange line with sign plates just outside it: four for the whole hill,
  eight, then sixteen closer in (`boundarySigns`). "Not patrolled" is only on Revelstoke's
  (`boundarySign` in `hills.ts`). A part that runs behind a bank is hidden in 3D, as at the foot of
  Hart's lower slope; 2D shows all of it.
- Purple is gladed terrain. Yellow is a slow zone: the runs the resort's printed trail map shades from
  end to end (`slow` in `build_hills.py`), drawn as a band along our own line. The short stretches and
  lift bases the map also shades are not drawn.
- A run the resort reports closed is dashed, with a red no-go ring on its badge.
- Lines keep nearly one width at every zoom (`RUN_WIDTH`). MapLibre measures dashes in line widths, so
  a line that widens with zoom stretches its dashes; at a steady width, zooming in shows more dashes of
  the same size.
- A run's name sits on its line from zoom 12.7 (`LABEL_ZOOM`), with its badge in front. Each part of a
  run is named once, with the section where the resort's report splits it ("Snow Rodeo Mid"). The
  placement is `line-center`: `line` joins parts with one name into one label in the first part's
  colour. Further out the names are hidden, not transparent, as a transparent name still keeps
  no-go marks from being drawn.
- Lines are picked within 8 px of a mouse and 18 px of a finger, nearest first.
- A lift lists and highlights the runs that start within 250 m of its top.

## The data

`python3 scripts/ski-hills/build_hills.py [hill …] [--refresh]` writes
`src/pages/dev-ski-hills/data/<hill>.json`. Shapes, names and ratings are OpenStreetMap's (ODbL,
credited on the map); heights are sampled from the Mapterhorn tiles the page draws. Ways with one
name are one run, joined across gaps of up to 80 m.

The download asks for relations as well as ways. Most of Revelstoke's large glades are multipolygons,
and asking for ways alone dropped ten of them without an error.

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

To add a hill, add its box and boundary way to `HILLS` in the script, run it, and list the file in
`src/pages/dev-ski-hills/hills.ts`. `skiHill.test.ts` then frames every item on it at desktop and
phone sizes, in 3D and flat.

Unnamed lines OpenStreetMap tags as backcountry and that lie past the boundary are left out (17 at
Revelstoke): they are not patrolled, and the resort's own maps do not show them.

Known gaps: OpenStreetMap names only one of Hart's runs (the terrain park).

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

## The trail map and the ride

A hill with `drawn: true` in `hills.ts` has two more views, chosen at the top of the sidebar and held in the
address as `show`: `trails` is a winter map drawn from LiDAR, with a route planner, and `ride` is the hill on
skis or a snowboard. Only Hart has them: each hill needs its own LiDAR package (the project's README).

- Both come from `vendor/hart-ski-hill`, a project of its own linked as a submodule. PGMaps compiles its source:
  `@hart-ski-hill` (`src/index.ts`: the hill, router and trail map) and `@hart-ski-hill/ride` (the ride, apart
  because it brings three.js). The code and the hill's files load when a view first needs them.
- The page keeps its own list, search, rating chips, details, legend and buttons in every view. `winterHill.ts`
  joins the list to the drawn lines by OpenStreetMap way and gives both one set of names. What the chips or the
  search leave out is drawn faint.
- The map's drawing and the ride's scene are the project's own and do not change with the theme. The legend
  therefore uses the colours the map is drawn in, which differ a little from the terrain map's.
- The ride's own buttons and panels take PGMaps' colours, corners and font through the `--ride-*` names set in
  `SkiRide.tsx`. On a phone the ride covers the page's header; its map button, or M, goes back to the trail map.
- The route planner (`routePlan.ts`, `RoutePlanner.tsx`) starts as summit to base. An end is a place on the hill
  or a point picked on the map; *Ride this route* starts there with the route drawn on the snow.
- `?show=ride&item=<run>` starts at the top of a run. A planned route is not in the address.
- Its ground and trees are LiDARBC's, its wider ground NRCan's, its runs, lifts, roads and houses
  OpenStreetMap's. The run widths, jumps and rails are the game's, not surveyed.

## The reference

The behaviour was studied from a capture of SteepDeep's Revelstoke map, a commercial product with no
licence to reuse. Only the behaviour was taken. Never bring in its code, map style, icons, data or
keys. The capture held no run, lift or boundary shapes.

## Loading

Measured on 16 December 2026 with `scripts/map-loading/measure.mjs` and
`scripts/map-loading/setups/ski-hills.mjs`: the relief, contours and runs were present on every frame
of a drag (201), a zoom in (78) and a zoom out (93), with 31, 41 and 27 requests to Mapterhorn.
