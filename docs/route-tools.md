# Route tools

Shared route tools for every map: an elevation profile with travel time, a route editor with undo and trail snapping, and a fly-along camera. `/dev/outdoors` uses them first. The ski page, PGMaps Field and other maps are meant to import the same code instead of writing their own.

- `src/lib/routeTools/` holds the arithmetic. It is pure: no DOM, no global `fetch`, no React. It is on the core type check (`scripts/core-typecheck/files.txt`), so it is safe to run on a phone's Hermes. Import it from `@/lib/routeTools`, or file by file.
- `src/lib/routeTools/web/` holds the browser adapters: the elevation samplers wired to this site's tile loader and `fetch`, and the MapLibre fly-along driver.
- `src/components/route-tools/` holds the web interface: `useRouteEditor`, `RouteToolsPanel`, `RouteEditBar`, `RouteEditLayers`, `useRouteProfile` and the route cursor store. `RouteProfileChart` is the panel's profile on its own, for a page that keeps its own stats (the ski page).

A route is a `LngLat[]` (`[longitude, latitude]`). Every editing operation returns a new array. When nothing changes, it returns the same array, so `Object.is` tells a caller whether to record an undo step.

## Decisions

- **No least-cost routing over terrain.** The owner decided this for safety. A route follows mapped lines only, or it is a straight line the user drew, labelled `Not on a mapped trail` (`STRAIGHT_LEG_LABEL`). A path the program found across open ground would look like a trail and is not one.
- **Junctions only where lines meet.** Lines join where they share a vertex, or where a line's end lies within 4 m of another line (`JOIN_TOLERANCE_METRES`); that end is moved onto the line, never joined by an added connector. A line end that a tile clipped joins nothing. Two lines that cross with no shared vertex do not join: a road over a trail on a bridge is not a junction. The rule comes from the loop planner: `buildLineNetwork` was taken out of `trailLoopGraph.ts` unchanged, and the loop planner now calls it.
- **Gain and loss ignore rises under 3 m** (`ELEVATION_HYSTERESIS_METRES`). A rise or fall counts once the height has moved 3 m from the last turning point. The figure is about a DEM's noise between samples 30 m apart. Without the threshold, the noise on flat ground adds tens of metres of false climb over a few kilometres. It is also the toolkit's `profileTravelTime` default, so the ski page keeps its numbers when it moves to these tools. Travel time uses the same threshold, so the time and the gain shown beside it never disagree.
- **Grades are judged over 150 m.** Each sample is classed by the grade over a 150 m window centred on it (`gradeSegments`). Grades between neighbouring 30 m samples are mostly noise, and a single noisy pair would set "the steepest stretch". The breaks are 5 % (`level` below it) and 15 % (`steep`).
- **Travel time is Munter's**, from the toolkit's `travel-time.ts`: hike 4, ski tour 4 (10 on descents steeper than 5 %, `TOURING_DESCENT_GRADIENT`), snowshoe 4. There is no bike activity because the toolkit has no rate for one. Personal rates use `travel-time.ts`'s own terms (`PersonalRates`, its `rate` option): one number for every activity, or one per activity. The estimate leaves out breaks, route finding and conditions, and the panel says so.
- **Out and back is explicit.** `outAndBack(A B C)` gives `A B C B A`. A route is out and back only when its second half mirrors its first exactly (`outAndBackTurnaround`); no stored flag says so. `editKeepingOutAndBack` edits the outbound half and rebuilds the return, so an out-and-back route stays one after an edit.
- **Routes are capped at 400 points** (`DEFAULT_VERTEX_BUDGET`). A longer route is simplified with Douglas–Peucker to the budget (`simplifyToBudget`), and the editor shows a notice when it does.
- **Snapping tolerance is in pixels.** 14 px (`SNAP_TOLERANCE_PX`) is turned into metres at the current zoom (`metresPerPixel`), so snapping feels the same at every zoom. A leg along the network may be at most 4 times the straight distance plus 500 m (`planLeg`'s `detourFactor`). Without that limit, a snapped click could send the route around a whole valley.
- **Reduced motion gives a still overview.** When reduced motion is asked for, or the route is under 20 m, `planFlyAlong` returns a static plan, and the driver fits the route once with no animation.

## API

### Geometry (`geometry.ts`)

- `segmentMetres(a, b)`
- `cumulativeMetres(line)`
- `lineMetres(line)`
- `pointAtMetres(line, cumulative, m)`
- `pointAtFraction(line, f)`
- `sampleAlong(line, spacing, maxSamples = 500)`: returns `{ points, distances }` (`LineSamples`).
- `bearingDegrees(a, b)`
- `localFrame(origin)`: `toXY` and `toLngLat` in metres.
- `lineBounds(line)`
- `metresPerPixel(latitude, zoom, tileSize = 512)`
- `samePoint(a, b)`

### Elevation (`elevation.ts`, `openMeteo.ts`)

Each backend is an `ElevationSampler`: `{ backend, credit, creditUrl?, resolutionMetres?, sample(points, signal?) }`.

- `sample` gives a height for each point, or `NaN` where the source has none.
- It rejects only on abort or a total failure.
- Show `credit`, with its link, under any chart drawn from it.

There are three backends:

- **`demTileSampler({ loadGrid, zoom = 13, maxTiles = 64 })`** reads Terrarium DEM tiles.
  - The caller supplies `loadGrid(range, signal)`, which returns anything with `elevationAt(lng, lat)` (the toolkit's `ElevationGrid`).
  - `demRangeFor` chooses the finest zoom whose tile range fits `maxTiles`.
  - A route too long even at the coarsest zoom rejects with a message suggesting Open-Meteo.
  - On the web, `webElevationSampler('dem-tiles')` passes `@/lib/forestry/terrain/demLoader`'s `loadElevationGrid`, so the tiles come through the site's tile store.
- **`openMeteoSampler({ fetch })`** calls Open-Meteo's elevation API (Copernicus 90 m DEM), 100 points per call, one call at a time.
  - The caller passes in `fetch`; the browser's and React Native's both fit `FetchLike`.
  - The owner cleared non-commercial use. Credit it as `OPEN_METEO_CREDIT` (CC BY 4.0, linked).
  - `trailTerrain.ts` builds its URL and reads its answers through the same `openMeteoElevationUrl` and `openMeteoElevations`, so the request exists once.
- **`gridSampler(source, { credit, creditUrl, resolutionMetres })`** reads a grid already in memory: an offline pack's terrain, or an `ElevationGrid` loaded for something else. It makes no network call.

`sampleLineElevation(line, sampler, { spacingMetres = 30, maxSamples = 400, signal })` samples a route evenly and returns a `SampledLine`.

### Profile and travel time (`profile.ts`)

- `buildProfile(sampled, { hysteresisMetres, gradeWindowMetres })` returns a `RouteProfile` with:
  - `points`, `distances`, `elevations` and `lengthMetres`;
  - `gain`, `loss`, `min`, `max` and `missing` (how many heights are unknown);
  - `segments` (`GradeSegment` runs of one `GradeClass`) and `steepestGrade`;
  - `credit` and `creditUrl`.
- `evenElevations(profile, count = 80)` resamples the heights at equal spacing for the shared `TrailProfile` chart. It returns null with fewer than two known heights.
- `filledElevations(distances, elevations)` interpolates over the gaps.
- `routeTravelTime(profile, activity, { rate })` returns a `RouteTravelTime`: the toolkit's `ProfileTravelTime`, plus `activity` and `personal`.
- `ROUTE_ACTIVITIES` lists the activities with a label and description for a picker. `touringActivity(gradient)` decides when a ski tour counts as a descent.
- Also exported: `elevationChange`, `gradeSegments`, `gradeClass`, `GRADE_BREAKS` and `GRADE_CLASS_LABELS`.

### Editing (`edit.ts`, `history.ts`)

- Vertex operations: `insertVertex`, `moveVertex`, `deleteVertex`, `appendVertex(line, p, { atStart })` and `appendPath`.
- Whole-line operations:
  - `reverseLine`;
  - `splitLine` (null at either end) and `joinLines` (reverses the second line if its far end is nearer);
  - `closeLoop` and `isClosed`.
- Out and back: `outAndBack`, `outAndBackTurnaround`, `outboundOf` and `editKeepingOutAndBack`.
- `nearestSegment(line, p)` returns `{ insertAt, point, metres, t }`, for inserting a vertex where the user clicks the line.
- `simplifyToBudget(line, budget = 400)`.
- `validateRoute(line, { budget })` returns `RouteProblem[]`, of kinds `too-few`, `over-budget`, `not-finite` and `off-globe`.
- History: `RouteHistory<T>` is `{ past, present, future }`, the same shape as `src/lib/state/undo.ts`. The functions are `startHistory`, `recordStep(h, next, { limit = 100, replace })`, `undoStep`, `redoStep`, `canUndo` and `canRedo`.

### Snapping (`snapping.ts`, `lineNetwork.ts`)

- `buildSnapNetwork(lines: NetworkLine[])` builds the network once per set of lines. Each line is `{ path, name, direction, tag? }`. The network has a 100 m grid index.
- `snapToNetwork(net, p, toleranceMetres)` returns a `Snap` or null. A vertex within half the tolerance of the nearest point wins, so clicks land on junctions.
- `routeBetween(net, from, to, { maxMetres, cost })` finds the shortest path along the network (Dijkstra). It honours one-way lines. `cost(edge)` weighs an edge by something other than its length (climb, a penalty); `metres` stays the walked length. The result's `steps` name the directed edges walked, each with where it is entered and left.
- `planLeg(net | null, from, to, toleranceMetres)` returns a `RouteLeg`: along the network, or straight and labelled.
- `networkCoverage(net, line)` gives each segment and whether it is on the network, with on and off metres. The editor uses it to draw the straight stretches dashed.
- `buildLineNetwork(lines, origin, options)` is the shared junction graph that the loop planner also uses.

### Alternatives and forks (`alternatives.ts`, `forks.ts`)

- `joiningSnaps(net, from, to, tolerance)` pairs the trails near two places that are connected, nearest first, so a stub beside the start does not hide the trail that goes there.
- `alternativeRoutes(net, from, to, { climbOf, count, detour, overlap })` lists distinctly different ways: the shortest, a few that weigh climb more and more, and a few that avoid what is already listed. A route over `detour` (2.5) times the shortest, or sharing over `overlap` (80 %) with one listed, is left out. It is a set of good options, not every path.
- `forksAlong(geometry, path)` lists the junctions a walk passes where another way really leaves, with the turn (`left`, `right`, `straight`) and the name walked next. Stubs under 25 m, a second copy of the same trail (within 25° over 18 m) and name changes without a choice are not forks.

The Mini maps route search (`src/lib/mapApps/trailRoutes.ts`) runs these over a package's trails. Climb comes from the package's own trail profiles (`trailHeights.ts`), read along each stretch and summed with the 3 m hysteresis below; it is shown only when at least 90 % of the route has heights, and never fetched. Against the BC Trails package, rebuilding whole trails from their stretches gave the packaged climb with a median error of 0 m (95 % within 7 m, five areas).

### Fly along (`flyAlong.ts`, `web/flyAlongDriver.ts`)

- `planFlyAlong(line, options)` returns a `FlyAlongPlan`: `{ lengthMetres, durationSeconds, static, overview, poseAt(seconds, from?) }`. It is built on the toolkit's `route-camera.ts`.
  - The camera looks 150 m ahead, and its heading eases through bends over 120 m, including bends across north.
  - Pitch 60 and zoom 14.5 are the defaults.
  - With `elevations` given, the camera tilts up for rising ground ahead (`terrainPitch`).
  - The speed is 120 m/s, clamped to 12–90 s.
  - `FLY_ALONG_DEFAULTS` lists every default.
- `playFlyAlong(map, plan, { onFrame, onEnd, padding })` is the web driver. It returns `stop`.
  - It calls only `jumpTo`, once per animation frame.
  - It stops when the user presses, scrolls or types on the map.
  - A static plan fits the overview once instead.
  - A phone drives `poseAt` with its own camera call.

## Using it on another map (web)

`useRouteEditor({ route, onChange, mapRef, snapSources, round, budget, color, layerOrder })` gives:

- `panel`: the props for `RouteToolsPanel`.
- `layers`: the props for `RouteEditLayers`.
- `capturing`: true while map clicks belong to the editor.
- `onMapClick`, and `draftPoint` for a new route's clicks.
- `snap`, `toggleSnap` and `snapReach`.

`snapSources` lists `{ noun, lines }` for the lines the map shows. The panel turns it into one sentence saying exactly what the route snaps to. Pass only lines the user can see.

Render `RouteEditBar` while editing. It floats above a phone's bottom sheet, using `--map-mobile-sheet-visible-height`.

The chart's scrub writes only to the route cursor store (`useRouteCursorStore`), which only `RouteCursorMarker` reads. Moving along the chart re-renders that marker and nothing else.

## What each backend needs

| Backend       | Needs                                                                                                              | Credit                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Terrain tiles | A `loadGrid` for a `DemTileRange` (web: `demLoader`, the site's tile store). Up to 64 tiles at zoom 13 or coarser. | Terrarium terrain tiles (Mapzen, AWS Open Data), linked to the registry |
| Open-Meteo    | A `fetch`, a network connection, and fewer than 10,000 calls a day (non-commercial terms)                          | Open-Meteo, CC BY 4.0, linked                                           |
| Grid          | A grid in memory: an offline pack's DEM, or an `ElevationGrid` already loaded                                      | Whatever the pack credits                                               |

An offline pack that wants profiles without a network connection should store a DEM grid that `gridSampler` can read. That is a Terrarium tile range decoded to an `ElevationGrid`, or anything with `elevationAt(lng, lat)`.

## The ski page

The ski page's route planner (`src/pages/dev-ski-hills`) uses these tools since 19 December 2026:

- Its chart is `RouteProfileChart` (`src/components/route-tools/RouteProfileChart.tsx`), the profile piece of `RouteToolsPanel`: `evenElevations` into the shared `TrailProfile`. Its `evenHeights` is gone.
- Its time on skins is `routeTravelTime(profile, 'ski-tour')` with the shared `touringActivity` (`touringEstimate` in `routePlan.ts` keeps only the page's own rule: nothing under 20 m of climb). `routeToolsProfile` turns the router's profile into the route tools' terms. Its own `touringActivity` and `TOURING_DESCENT_GRADIENT` are gone; `profile.test.ts` checks `routeTravelTime` against the toolkit's `profileTravelTime` with `touringActivity`, as the page counted before.
- Its stat tiles stay its own: the lift-served time, length, down and up come from the router, not from a profile, and are worded for a ski hill.
- It has no camera along a route of its own (the ride is separate, and the ski page's camera goes only through `useTerrainFraming`, `docs/agent-rules/ski-hills.md`), so it does not use `planFlyAlong`.
