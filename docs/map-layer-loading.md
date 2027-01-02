# Map layer loading

How anything a map loads because of where the camera is, or because a choice changed, gets on
screen: as the map moves, without disappearing, and without the map and the words beside it
disagreeing unsaid. This is the contract for a new layer and the checklist for an old one. The
process that applies it, with the measuring script, is the skill
`.agents/skills/pgmaps-map-layer-loading/SKILL.md`.

It was written in November 2026 after a trace of the road designer showed the canopy height layer
vanishing on every pan and returning 1.5 s after the pan stopped. The cause was a pattern, not a
bug: read one picture of the _settled_ view, and hide the old one while the map moves. Five layers
were moved off that pattern or its relatives; the figures are under [What was measured](#what-was-measured).

## The rule

1. **Nothing is removed because the camera moves.** What is drawn stays drawn, at its own place on
   the ground, until its replacement is ready. A layer is taken off only for a stated state the
   person can read: switched off, below its least zoom, a failed read.
2. **Loading starts while the map moves**, throttled, not after it stops. Waiting for the settled
   view is the exception and needs a reason (see [When the settled view is right](#when-the-settled-view-is-right)).
3. **A superseded read is aborted**, and a request that leaves the view is dropped. Loading during
   a move must not cost a public host more than the journey needs.
4. **A swap is one frame.** The outgoing picture and the incoming one are never both absent and
   never both drawn where either is translucent.
5. **When the map lags a choice, say so.** If the legend, a readout or the sidebar already names the
   new choice while the map still shows the old one, the map says it has not caught up
   (`MapHandoffNote`). A figure computed over more ground than the view states the area it covers.
6. **It is measured, not judged by eye.** A layer passes `scripts/map-loading/measure.mjs` before it
   ships, and the numbers go in its own guide.

## Choose the pattern

Work down the list and take the first that fits.

| What the layer is                                                                                                                               | Pattern                                                                                                                                             | Building block                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A raster that already is, or can be cut into, XYZ tiles: a tile server, a WMS, a Web Mercator COG whose internal blocks line up with map tiles  | **Tiles.** A MapLibre `raster` source. For a file with no tile server, an `addProtocol` handler that reads one block a tile                         | `MapRasterLayer`; the canopy layer's `chmTileProtocol.ts` is the worked example                                                             |
| The same tile layer, but its _source_ changes: a timeline release, a year, a scenario, a species                                                | **Hand-off.** The shown layer stays until the next has its tiles, then they swap in one frame                                                       | `useMapLayerHandoff`, `MapRasterHandoff`, `MapHandoffNote` (`@/components/ui/map-raster-handoff`, from the toolkit)                         |
| A tile layer that only changes _place_ in the stack (Map ↔ Satellite)                                                                           | **Change its `beforeId`.** `MapRasterLayer` and `MapTerrain` move the layer and keep its tiles; a remount asks the host for every tile again        | The layers' own `beforeId`; `useReliefPlace` (`@/components/ui/map-regional-relief`) keeps a place as the style changes round it            |
| One picture per view that cannot be tiled cheaply: another projection, a search or a rating over the window, pixels computed from several reads | **View window.** Read 1.5 × the view, keep it while the view stays inside, ask for the next during the move                                         | `useViewWindow` (`@/components/ui/map-view-window`, from the toolkit), with `MapImageLayer`'s `image` for the picture                       |
| Vector or gridded data cut into blocks on a pyramid                                                                                             | **Blocks in view during the gesture**, a bounded number of GPU uploads a frame, the prefetch ring after it                                          | `MapCategoricalRaster`, `ViewportBlockLoader` scope `'visible'`                                                                             |
| Features read by bounding box from a live service (WFS, ArcGIS)                                                                                 | **View window** over the read; keep the features drawn until the next answer; for more than one read a view, snap to a fixed grid and cache by cell | `useViewWindowRead` (`@/components/ui/map-view-read`), over `useViewWindow`; no shared grid reader exists yet (see [Not built](#not-built)) |
| Something drawn from a scene, a block or a click, not from the view                                                                             | None of this applies                                                                                                                                | —                                                                                                                                           |

### Tiles: what MapLibre does for nothing

Verified in the installed MapLibre 6.18 source. This is why tiles come first.

- Tiles are requested on every frame of a move. No code of ours decides when.
- While an ideal tile loads, MapLibre draws **already loaded** children (3 levels down) or parents
  (up to 10 levels up). It never fetches a parent as a stand-in, so a fast zoom-out shows new
  ground empty until its tiles arrive.
- A loading tile that leaves the view is aborted, and the abort controller reaches an
  `addProtocol` handler. Pass its signal to the read.
- An `addProtocol` handler for a raster source may return an `ImageBitmap`, used without decoding.
- A source `maxzoom` overzooms past it. `tileSize` 512 at map zoom _z_ draws tile zoom _z_.
- `raster-fade-duration` (300 ms unless set) cross-fades arrivals. Classes drawn nearest want it
  short (the canopy layer uses 150); `0` pops.
- Nothing prefetches a ring round the view, and nothing debounces. Bound concurrency to a public
  host yourself, in the handler.

What MapLibre does not do, the toolkit's layers do: `MapRasterLayer` follows a changed `beforeId`
with `moveLayer` and a changed `tiles` with `setTiles` (tile by tile, so two versions show side by
side meanwhile), and `MapTerrain` moves its hillshade. Never remount a tile layer with a `key`:
that is what blanks it. A source that must change as a whole uses the hand-off.

### A file as tiles (`addProtocol`)

Do this when a file's own layout matches the tile grid, as Meta's canopy COGs do: Web Mercator,
512 px blocks, one file a zoom-10 tile, so a 512 px map tile at zoom 10–16 is exactly one block of
one image and costs one byte range. Check the layout against a real file first, and find an
overview by its width, never its IFD number.

- The tile maths is DOM-free with `fetch` and the reader passed in (`chmTiles.ts`), and a unit test
  shows a tile holds exactly the cells the old window read held.
- The handler is registered once, reads with the tile's abort signal, caps reads at once
  (`CHM_TILE_MAX_REQUESTS`), shares one header cache, and asks for a missing file once.
- A tile with nothing in it returns no data, which MapLibre draws clear. A failed tile is counted
  for the layer's card; it never blanks its neighbours.
- Measure the decode on the page's thread. Under a few milliseconds a tile it needs no worker
  (the canopy's is 1.7 ms median).
- A file in another projection (Sentinel-2 is UTM) needs a warp a tile. Use a view window instead
  unless that cost is worth paying.

### Hand-off: a tile layer whose source changes

`docs/shared-ui.md`, **Swapping a tile layer without a blank**, is the full contract. In short:

```tsx
const handoff = useMapLayerHandoff('my-layer', value ? { key: value.id, value } : null)
// …inside the <Map>:
<MapRasterHandoff handoff={handoff} opacity={0.8} layer={(value) => ({ tiles: [value.tiles] })} />
<MapHandoffNote handoff={handoff}>Loading the new layer. The map still shows the previous one.</MapHandoffNote>
```

- The request must stay non-null across the change. A page that sets its overlay to `null` while it
  checks or fetches something for the next choice turns the hand-off off and blanks the map anyway:
  hold the last good value until the next is known (`usePublishedTiles`'s `shownTileId`). The
  measuring script caught exactly this on CCISS.
- Order and read only `handoff.shownLayerId`.
- Add `MapHandoffNote` wherever a legend, readout or sidebar follows the choice at once. It shows
  only after `HANDOFF_NOTE_DELAY_MS` (400 ms), so a quick swap says nothing.

### View window: one picture, or one read, a view

`docs/shared-ui.md`, **View windows**, is the full contract. The parts people get wrong:

- Never pass `visible: … && !moving` to the reader, and never return `null` while the next picture
  is read or prepared. Hand the map the picture and its corners as **one pair**.
- Give `MapImageLayer` the pixels (`image`, an `ImageBitmap` made with `createImageBitmap`), not a
  PNG behind an object URL: no encode, request or decode (`usePreparedImage`, Sentinel-2).
- Pick the resolution from the **view**, then read the larger window at it, or the picture gets
  coarser than it was.
- Keep what the window feeds apart from what the _choice_ feeds. A pan must not run a catalogue
  search, reset a selection or re-rate a list when the things already listed still cover the new
  window (`catalogueServes`, Sentinel-2).
- Figures read over the window cover more than the visible map. Print the area.
- An option left unset, or passed as `undefined`, keeps its default (`viewWindowRule`, toolkit
  8b16710). Before that fix an `undefined` replaced the default with an overscan of 1 and no
  throttle, which read a new window on every frame of a drag (62 reads in 3 s on the outdoors
  planner's cutblocks); `map-view-read.test.tsx` and the toolkit's `view-window.test.ts` pin it.
- For features read by box, `useViewWindowRead` keeps the last answer drawn while the next is read,
  keeps it after a failed read and reports the error, aborts the read a newer window supersedes, and
  takes the layer off only below its `minZoom`, which the caller states. A WFS layer read at full
  detail reuses its window at every zoom (`level` constant); an ArcGIS layer generalised to the zoom
  (`maxAllowableOffset`) reads again at each zoom level up to a cap.

### Blocks

`MapCategoricalRaster` loads the blocks the view shows on its throttled `move`, uploads at most
`GESTURE_BLOCK_UPLOADS_PER_FRAME` to the GPU a frame, leaves the prefetch ring for `moveend`, and
keeps the coarser level while a gesture zooms in. `loadWhileMoving={false}` and Save-Data give the
settled view. `docs/shared-ui.md` and `docs/cciss-site-suitability-integration.md` hold the limits.

## When the settled view is right

Loading during the move is the default, not a law. These load on the settled view on purpose, and
their tests pin it:

- **A scripted camera.** A story chapter flies to a view; what matters is the destination
  (`StoryClimateLayers`, `EditorialMap`, which keeps its previous features and bridges from a
  coarser cached view).
- **A read with a hard price a request**, where a pan would spend it on ground the person passes
  over: a paced public catalogue, a job on someone else's server. Keep the picture up; delay only
  the read.
- **A view-relative figure**, such as a table of what is in view. It follows the settled view
  through `useObserveMapViewport`. It still must not clear what it shows while waiting.

In each case rule 1 still holds: nothing disappears.

## Measure it

`scripts/map-loading/measure.mjs` drives a real Chrome on the real GPU through a 2 s drag, a zoom in
and a zoom out (the journey of the original trace), or through steps of your own, and samples every
rendered frame from inside the map's `render` event. It hides every other layer over magenta, so
"empty" is counted in pixels, not guessed.

```sh
npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
node scripts/map-loading/measure.mjs \
  --url 'http://127.0.0.1:42320/dev/forestry/road-design?interface=ribbon&example=training' \
  --map '[data-testid="road-plan-view"] .maplibregl-map' \
  --layer road-canopy-height --host source.coop \
  --setup scripts/map-loading/setups/road-canopy.mjs --center -122.6,54.0 --zoom 14 --label after
```

A setup file (`scripts/map-loading/setups/`) holds what only that page knows: the clicks that turn
the layer on, and any `actions` to measure as phases of their own (a period change, a release
step). The script's header lists every option.

If a panel overlaps the map, a MapLibre setup can also return `gestureBox(canvas)` alongside
`layers`. This function runs in the page after settling and returns the exposed rectangle
`{ x, y, width, height }` in viewport pixels. The [Ground setup](../scripts/map-loading/setups/corridor-twin.mjs)
excludes Details and the timeline so the drag starts on the map. For setups that supply this
rectangle, the script logs the map centre before and after a drag and fails if it stays put.
Other setups use the full canvas.

| Column                                    | Meaning                                                                       | Pass                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `framesWithoutLayer`                      | Frames where the layer or its source was not on the map                       | **0**, or the run fails                                                                           |
| `framesAllEmptyDuringGesture`             | Frames of the gesture with the whole view empty when it does not end that way | **0**, or the run fails                                                                           |
| `peakExtraEmptyShare`                     | The most of the view left empty that later filled                             | Small on a pan (the canopy: 0.014). A fast zoom-out is larger (0.23): MapLibre fetches no parents |
| `filledMsAfterGesture`                    | How long after the gesture the last of it filled                              | 0 on a pan                                                                                        |
| `requestsDuringGesture`, `firstRequestMs` | Whether loading started during the move                                       | Above 0 on a pan that exposes new ground; 0 is right when overscan covered it                     |
| `requests`                                | The cost to the host                                                          | Compare with the baseline; explain a rise                                                         |
| `longFrames`, `worstFrameMs`              | Frames over 50 ms                                                             | 0 from the layer's own work                                                                       |

Rules for a run:

- **Baseline first.** Run the untouched code in the same minutes: `https://pgmaps.ahmadjalil.com`
  runs main, or serve a detached worktree. Timings on this machine are upper bounds; other sessions
  share it.
- **The frozen server.** `vite.frozen.config.ts` does not watch or reload, so a run is not
  interrupted by another session's edit. It serves modules stale: restart it after every edit, and
  stop it by the PID listening on its port.
- **Look at the pictures.** The script saves one mid-drag and one after each phase. A number can be
  right while the picture is wrong (colours, alignment, a seam).
- **A zero is not proof by itself.** `framesWithoutLayer` is 0 for a layer that never appeared;
  check `finalEmptyShare` and the pictures show it drawn.
- deck.gl layers have generated ids: follow them with `--layer-prefix`, or pass `--no-isolate` and
  read presence, requests and long frames only.

## What was measured

### Resource road radio, 1 January 2027

On the new `/dev/forestry/road-radio` page, the planning label layer stayed present
across all 212 sampled frames in the initial implementation and all 204 after the
filter, notebook and label changes. Drag, zoom in and zoom out made no further
catalogue requests in either run. These are sparse dots. An empty area
between dots is expected, and the result says nothing about radio reception.

Use `--setup scripts/map-loading/setups/road-radio.mjs --center -122.68,54 --zoom 6 --host /src/pages/dev-road-radio/catalogue`
on the frozen dev server. The software Chromium run used the neutral fallback style
when the external basemap was unavailable. The local harness allowed a longer initial
navigation for a cold server. Use these results for layer presence and requests only.

### Drone forecast, 31 December 2026

On `/dev/drone`, switching from Street to Satellite used to remove the street tiles
immediately. With the satellite response delayed by 250 ms, two sampled frames were
entirely blank. With `MapRasterHandoff` the same switch had zero blank frames and
zero extra empty area. Both switches made 20 tile requests. The drag, zoom in and
zoom out had no missing layers or entirely blank frames in either run. They made
18, 20 and 37 requests after the change, compared with 18, 16 and 45 before it.
Newly exposed edges still filled during zoom out.

Use `--setup scripts/map-loading/setups/drone.mjs --layer-prefix drone-base --host services.arcgisonline.com`.
The setup uses contrasting solid tiles in software Chromium to measure coverage and
requests independently of network speed. The previous layer prefix was `raster-layer-`.

### Land history, 31 December 2026

On `/dev/sentinel`, use `scripts/map-loading/setups/sentinel.mjs` to follow the saved Prince George image at zoom 14. Compare `PGMAPS_SENTINEL_BASELINE=1` with the default **Fire area** selection. The local Chromium harness recorded 186 frames before selection and 190 after across drag and zoom. With `PGMAPS_SENTINEL_POLYGON=1`, the drawing itself stayed present over 237 frames at zoom 17.8. The peak additional empty share during zoom-out was 4.7%, filled by the end of the gesture. Across all three runs there were no missing layers, wholly blank frames or additional matching image, boundary or DataBC requests. These checks used local imagery and SwiftShader. They do not measure online tile latency.

### BC Power, 30 December 2026

On the new `/projects/bc-power` page at -122.727, 53.91 and zoom 12, follow
`--layer bc-gallery-power-lines --host /data/bc-power/ --no-isolate`. In Chromium
with SwiftShader at 1050 × 700, the line layer stayed present for 67/67 drag,
27/27 zoom-in and 36/36 zoom-out frames. There were zero additional power data
requests during these phases. This measures layer presence and requests only.
Software rendering is not a frame-rate benchmark. The road designer can exercise
the same reader via `scripts/map-loading/setups/road-gallery-power.mjs`.

### Otway Nordic trails, 29 December 2026

On `/dev/ski-hills/?hill=otway&view=2d`, isolate `ski-run` and `ski-run-closed` and count
`--host otway --host nordic-pulse.com`. For the [local report demo](ski-hills.md#try-the-dated-report),
add `--setup scripts/map-loading/setups/ski-nordic.mjs`. It collapses the legend so the drag
starts on the map, checks that the map receives the drag, then checks the same GeoJSON source
and the new paint for Trackset, Status, Difficulty and Groomed.

| Software Chromium, 1400 × 900 | Drag frames | Zoom in | Zoom out | Colour changes | Missing layer or source | Local Otway requests at startup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original OSM sections | 163 | 24 | 38 | — | 0 | 31 |
| Consolidated with the saved report | 154 | 23 | 37 | 16 | 0 | 32 |

The additional local request reads the private snapshot. Neither run requested Nordic Pulse
data or fetched another Otway file during movement or colour changes. Both drags took the
following zoom beyond the network. A second run over the trails with `--journey zoom-in,zoom-out`
kept the layers for all 28 and 34 frames and all 16 colour-change frames. The sparse lines
leave most pixels empty, so check the screenshots alongside the counts. These samples measure
layer presence and requests. Software rendering cannot establish device frame rates.

### Mission workbench KML

The same local polygon was opened with Add data in software-rendered Chromium
at 1400 × 900. The Earth run made zero HTTPS requests during the gestures.
Both runs ended every gesture with zero empty share. Software rendering tests
presence and requests. Frame counts here are sample sizes.

| Import path | Drag frames | Zoom in | Zoom out | Missing layer frames | Fully empty frames |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vector importer | 60 | 28 | 39 | 0 | 0 |
| Earth document | 131 | 28 | 38 | 0 | 0 |

Use `scripts/map-loading/setups/mmgis-kml.mjs` with `measure.mjs` at
`/dev/mmgis` and `--host https://`. The comparison covers polygon continuity.
The browser test in `tests/e2e/mmgis-earth.spec.ts` separately checks overlay
visibility, interaction, explicit network access and saving.

The linked imagery check uses `scripts/map-loading/setups/mmgis-linked-overlay.mjs`
with `--host example.invalid` and the same route. A mocked HTTPS link returns
a KMZ containing a regional child KML and a blue raster. The next response
is delayed by 350 ms and replaces the image with a green one. The previous
implementation removed the tracked image layer and added a different one.
The replacement now passes the decoded bitmap and corners to the same
`MapImageLayer`. The browser test also checks a failed refresh.

| Linked imagery | Drag frames | Zoom in | Zoom out | Refresh frames | Missing during refresh | Requests during gestures / refresh |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original layer | 169 | 34 | 46 | 6 | 6 | 0 / 1 |
| In-place image update | 161 | 34 | 50 | 5 | 0 | 0 / 1 |

The second run had zero fully empty frames in all four phases. The test
tracks the same feature path across responses. Frame times on this
software renderer do not predict device performance.

### Michael Simulator frame map, 29 December 2026

The frame map and the route map share a static
[OpenStreetMap road extract](../public/licenses/michael-roads/Field-references.md).
MapLibre indexes the GeoJSON in its worker. The source stays independent of frame selection
and playback. Major roads appear above zoom 7, dashed tracks above 9 and lighter roads
and streets above 10. The local file contains 33,675 polylines in three classes and is
800,130 bytes gzipped. The portable build embeds the same data.

Run `scripts/map-loading/measure.mjs` with
`--url 'http://127.0.0.1:42320/dev/michael-simulator?view=photos&t=1140'`,
`--map '.mf-geo .maplibregl-map' --setup scripts/map-loading/setups/michael-frames.mjs`,
`--layer roads-street --layer roads-track --layer roads-highway` and
`--host roads.geojson --host openstreetmap.org --host geofabrik.de --host glyphs`.
The setup uses public landmarks at Tonopah. It needs no footage or saved camera files.

Software Chromium at 1400 × 900 started at zoom 14.5 in Tonopah. Before the roads
were added it sampled 123, 24 and 35 frames of relief for the drag, zoom in and
zoom out. The same gestures sampled 123, 21 and 34 frames of the isolated roads.
Five more frames covered two changes of selection from the motel sign through
the lobby to the cemetery. The map reused its road source. No frame lost the layer
or went entirely blank, and the sampler recorded no tracked requests during these
phases. Blank pixels between roads are expected. A second check from the default
zoom of 12.8 also retained the road layers through all three gestures. These runs
check continuity and requests only.

A separate request trace recorded one local GeoJSON read on opening the map. Changing
from the motel to the mill reused that source. Returning a 404 for the GeoJSON still
left the relief, route and marker selection working. A standalone style check kept the
same road source through seven changes of place and zoom with all external requests
blocked.

Both maps keep the regional relief visible below the local `terrain-detail` raster.
It reads 17 USGS 3DEP windows from `ridges.png`, draws 256 px tiles at source zooms
10–14 and caches the most recent 24 tiles (6 MiB of RGBA). The edges fade into
the overview. In overlapping windows the more interior sample wins. Switching
from route stops to photo pins changes only the `markers` data.

With `--layer terrain --layer terrain-detail` at Tonopah, all 123 drag, 15 zoom-in,
32 zoom-out and nine adjacent-frame samples had continuous coverage. Another 54
samples covered Pine Nut, the Brunswick overlap, Potosi Pass and a zoom out to 8.
There were no blank pixels or extra monitored requests on those journeys. Isolating
the fine layer at snow camp showed the expected edge of the window on zoom out,
with up to 1.5% additional empty area while moving. The regional layer fills it.
A forced 404 for `ridges.png` left the overview, roads, route and markers available.

### Design Lab hillshade, 29 December 2026

Use `--setup scripts/map-loading/setups/design-lab.mjs --layer lab-shading --host elevation-tiles-prod --host cartocdn.com` on `/dev/design`. In software Chromium at 1400 × 900, the original editor sampled 130 drag, 26 zoom-in and 38 zoom-out frames. The MapLibre 6 build sampled 126, 27 and 40. Both kept the layer and its source on every frame, with no fully blank gesture frame. The first run made 91 elevation and 5 CARTO requests and the second made 115 and 6. These counts include startup. The runs used a built preview and a development server respectively, so they do not isolate the cost of the renderer change.

### Traffic surveys, 28 December 2026

At 122.77° W, 53.90° N and zoom 11.7, `setups/traffic.mjs` isolated the
survey circles on the intersections view and then on walking and cycling.
Software Chromium sampled 160, 22 and 30 frames for the original drag,
zoom in and zoom out, then 131, 25 and 34 frames in the walking view.
Neither run lost the layer, went entirely blank or made an additional
request to the local data host during a gesture. These samples check
presence and requests. They do not measure rendering speed.

### Tree change, 28 December 2026

434,000 tree dots from one PMTiles file on this site, drawn from zoom 14, over the North Nechako at zoom 15.5 in software
Chromium (`setups/tree-change.mjs`). The layer was there on all 305 frames of a drag, a zoom in and a zoom out, and all
16 requests were made during the moves. Empty ground was not measured, since the gaps between trees are rightly empty.

### IEA Data Centre Map, 28 December 2026

At 2° E, 49° N and zoom 6 in a 1050 × 760 software Chromium window,
`setups/iea-data-centres.mjs` waited for the hub and fibre sources and
isolated `explorer-lines-grid`. The earlier build sampled 1, 30 and 39 frames
during drag, zoom in and zoom out. The integrated explorer sampled 125, 24
and 31. Neither run lost the layer or went entirely blank. The earlier
production build recorded three initial snapshot requests. The development
server recorded six, two per file. Neither recorded new snapshot requests
during gestures. Page resource timing recorded no OpenInfraMap requests
during the gestures and can miss worker requests. A separate live check
confirmed grid features at world scale and at zoom 8. These runs check
coverage and cannot establish a frame rate or compare download speeds.

### Ski conditions, 27 December 2026

Revelstoke at zoom 12, 1200 × 780 in software Chromium. The existing `ski-run` baseline had 3, 27
and 30 sampled frames for drag, zoom in and zoom out. With `setups/ski-conditions.mjs`, the isolated
`ski-conditions` raster had 131, 1 and 1, plus 3 switching from an hour to the day's sun. Neither run
recorded a missing layer or an empty gesture frame. The drag and release pictures retained the runs
or raster. Requests to `api.open-meteo.com` and `api.weather.gc.ca` during each gesture were zero.
The initial warning request failed upstream. These are presence checks. The single-frame zoom
samples and software rendering say little about smoothness on a device.

### Ski trail sign, 29 December 2026

At Troll, the published tall poster and the new square sign both kept their raster layer and
its source throughout the gestures. The pictures taken mid-drag and after release retained
the drawing. The empty margins extend outside the sheet. None of the runs had a fully empty
gesture frame or recorded a terrain request in page resource timing during a gesture.

| Picture | Drag frames | Zoom in | Zoom out | Switch to poster | Missing layer | Fully empty |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Published poster | 123 | 25 | 30 | n/a | 0 | 0 |
| Sign in development | 123 | 26 | 35 | 20 | 0 | 0 |
| Production sign | 123 | 23 | 35 | 15 | 0 | 0 |

The worker makes its own requests, which page resource timing omits. Both sign tests also
counted them with Playwright. Each saw no Mapterhorn requests during the three gestures and
38 requests when changing sheets, including retries at coarser coverage. A request can hit
the browser cache. The weather alert request failed independently in all three runs.

Use `setups/ski-poster.mjs` with `--host tiles.mapterhorn.com` and
`/dev/ski-hills?hill=troll&show=trail&picture=sign`. The test follows the image layer's
generated ID. All three runs used 1400 × 900 software-rendered Chromium and measure coverage
only. On this renderer, clipping every tree against the mountain outline exceeded the 90 s
setup limit. Mask the finished painting once before adding the snowy rim.

### Sentinel-2 Lab

The [Lytton comparison](sentinel-lab.md) keeps a georeferenced photograph and its dim surroundings on each map. A change of method, metric or site keeps the previous comparison visible and named until the replacement is ready. The failure test in `tests/e2e/sentinel-lab.spec.ts` checks retry and prevents an export while the requested pair is unavailable.

The standalone GeoToolkit demo and the PGMaps page ran at 1400 × 900 in software-rendered Chromium. The drag used the initial divider position. For a separate zoom run from the starting view, the setup moved the divider off centre so that wheel events reached the map. The counts below cover the primary map's two image layers. The second map was checked visually. These runs measure presence and requests, with no inference about GPU frame rate.

| View | Drag frames | Zoom in | Zoom out | Frames missing a layer | Fully empty frames | Requests to 127.0.0.1 during gestures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Standalone GeoToolkit | 153 | 23 | 34 | 0 | 0 | 0 |
| PGMaps | 123 | 23 | 33 | 0 | 0 | 0 |

Both ended each gesture with zero empty share. All scene files are local. To repeat on the frozen server, run the command below with `--journey drag`, then `--journey zoom-in,zoom-out` and a distinct label.

```sh
node scripts/map-loading/measure.mjs --url http://127.0.0.1:42320/dev/sentinel-lab \
  --setup scripts/map-loading/setups/sentinel-lab.mjs --host 127.0.0.1 \
  --executable /usr/bin/chromium --label sentinel-lab --journey drag
```

### Prince George offline tree atlas

The [atlas](research/lidar-analysis-workflows.md#compile-the-offline-tree-atlas)
decodes the point grid and optional prediction columns once. Panning reads
the existing grid at overview scale or the visible point rows at detail scale.
Changing a filter builds the next overview before drawing it. To compare
the earlier height view and the scored build, use absolute paths with
`scripts/map-loading/measure.mjs`, `--url "file://$atlas"`,
`--setup scripts/map-loading/setups/pg-tree-atlas.mjs --host http` and
distinct `--label` values. Set `PG_ATLAS_MODE=predicted` for the second run.

On 20 December 2026, the Cranbrook Hill drag, zoom in and zoom out
sampled 380/245/272 frames before and 383/246/269 after. No sampled frame
lost the layer or went blank, and there were no HTTP requests. Two frames
on the second zoom out were long, at most 78 ms. The sampler detects
saturated pixels on the combined map canvas. The separate offline test
checks the actual counts, score filters, selection and exported rows.

### Geophysics under the drillholes

The [magnetic and gravity maps](geophysics-rasters.md) are read whole, once, as one
picture. A stretch over what is on screen is worked out again when the map stops, and
the last picture stays until then. Run with
`--setup scripts/map-loading/setups/drillhole-geophysics.mjs`, which needs a data
package in `DRILLHOLE_PACKAGE`.

On 24 December 2026 (software rendering) the drag, zoom in and zoom out sampled
222/43/55 frames, and two changes of source 4 each. No frame lacked the layer or went
blank. The gestures made no request; the first change to gravity made two.

### Cloudburst

The [rain map](cloudburst.md) draws a cutaway with Three.js. The test samples
alpha at the centre of its WebGL canvas when the indexed terrain is drawn.
The margins around the slab are transparent by design. Run with Vite on port
5173, substituting the local port as needed.

```sh
node scripts/map-loading/measure.mjs --url 'http://127.0.0.1:5173/dev/cloudburst#12.40/53.915039/-122.800525' \
  --setup scripts/map-loading/setups/cloudburst.mjs --journey none \
  --host tiles.openfreemap.org --host s3.amazonaws.com --width 920 --height 720
```

At the original neighbourhood view (`#16.09/53.915039/-122.800525`), each cold start read four elevation tiles,
four street tiles and one street manifest. The same 12-step pan and half-level
zoom changes stayed within those tiles. The table compares the initial
implementation with the cache of 24 decoded street tiles.

| Gesture | Additional requests before → after | Terrain draws before → after | Empty centre before → after |
| --- | ---: | ---: | ---: |
| Pan | 48 → 0 | 13 → 24 | 0 → 0 |
| Zoom in | 2 → 0 | 2 → 2 | 0 → 0 |
| Zoom out | 4 → 0 | 2 → 2 | 0 → 0 |

Both runs used `--executable /usr/bin/chromium` with SwiftShader. Draw counts
vary with scheduling. A repeat after adjusting label placement recorded 26,
2 and 2 draws respectively, again with zero empty centres or new requests.
Hardware frame rates remain unmeasured.

The command above compares the wider Prince George valley with and without
river animation at the same centre. The default view is just east of this
test point. The updated map reads OpenFreeMap one zoom level more closely
to pick up residential streets and river lines. Its cache holds 36 decoded
tiles. The elevation grid still uses the previous zoom. Including the first
load and retries during gestures, the runs requested 8 → 16 OpenFreeMap
resources (including the manifest) and 10 → 8 AWS elevation tiles.

| Gesture | Additional requests before → after | Terrain draws before → after | Empty centre before → after |
| --- | ---: | ---: | ---: |
| Pan | 9 → 10 | 21 → 49 | 0 → 0 |
| Zoom in | 0 → 0 | 2 → 15 | 0 → 0 |
| Zoom out | 0 → 0 | 2 → 21 | 0 → 0 |

The extra draws include the river animation between gestures. Check the
initial screenshot separately from the gesture counts. On a slow first
shader compile the labels could appear before the terrain, even after
submitting the first draw. Cloudburst now polls a WebGL fence on animation
frames during startup. The same cold-start screenshot showed both the
terrain and labels after that change.

For direct dragging, the same valley journey compares the original whole
slab translation with sliding the ground, lighting and map textures inside
the cutaway. Both measurements use Shift to keep the input identical.
`tests/e2e/cloudburst.spec.ts` also exercises an unmodified mouse drag and
a single touch over the middle of the ground.

| Gesture | Additional requests before → after | Terrain draws before → after | Empty centre before → after |
| --- | ---: | ---: | ---: |
| Pan | 7 → 0 | 53 → 47 | 0 → 0 |
| Zoom in | 0 → 0 | 19 → 16 | 0 → 0 |
| Zoom out | 0 → 0 | 20 → 18 | 0 → 0 |

Inspect the screenshots alongside the centre samples. In an earlier run
the mesh drew on every frame but the screenshot on release showed only
labels. Keeping the last WebGL frame available for compositing kept the
terrain visible in all seven screenshots on the repeat run. These counts
measure coverage in software Chromium. Device frame rates need a separate
hardware test.

The extra coverage moves work to the first load. OpenFreeMap requests
including the manifest rose from 10 to 17 on startup and AWS reads from
4 to 9. Including the pan and zooms, the totals were 13 → 17 for
OpenFreeMap and 8 → 9 for AWS. The margin fits within the previous
per-view tile limits. A read covering the new centre can finish and
serve that centre. A move outside it schedules a replacement.

### Stream explorer

On `/dev/cambio`, run `scripts/map-loading/measure.mjs` with `--setup scripts/map-loading/setups/cambio.mjs --host features.hillcrestgeo.ca --host services6.arcgis.com --host cartocdn.com --host amazonaws.com`. The target is the coloured stream stroke. At 1400 × 900 over Marguerite, compare the prototype's 250 ms delay after movement with the shared view window. Chromium used software rendering. These runs measure presence and requests. The frame counts cannot establish GPU performance.

| Read | Drag / zoom in / zoom out frames | Frames without strokes layer | Entirely empty during gestures | Stream requests in the three phases | Peak extra empty share during drag |
| --- | --- | --- | --- | --- | --- |
| Settled view | 156 / 29 / 40 | 0 | 0 | 1 / 1 / 1 | 3.8% |
| View window | 133 / 26 / 36 | 0 | 0 | 4 / 2 / 6 | 0.3% |

The mid-drag screenshots show the same tributaries and colours over the original area. The new window also fills the entering edge. Total Hillcrest requests including startup rose from 4 to 13. Both runs recorded 1 RFC request, 6 CARTO requests and 24 terrain requests. The camera never reloads gauges. See [the stream guide](cambio.md) for the request limits and the difference between an upstream area and a delineation.

On 20 December 2026 the same 1400 × 900 check compared the original whole-zoom reads with three reusable complete FWA windows, lighter relief and reduced scroll rates. Both retained the stroke layer and had zero fully empty gesture frames. The peak extra empty share during drag was 0.3% in both. During zoom-out it went from 3.1% to 2.8%. Full-journey counts include startup.

| Version | Drag / zoom in / zoom out frames | Hillcrest | AWS terrain | CARTO | RFC |
| --- | --- | ---: | ---: | ---: | ---: |
| Before | 158 / 31 / 38 | 12 | 24 | 6 | 1 |
| After | 156 / 24 / 31 | 8 | 12 | 6 | 1 |

Equal wheel input covers less ground now. A second check at 1250 × 960 held the camera stops fixed at Marguerite, zooms 11.9 → 13.9 → 11.9 → 9.5 → 11.9, using 700 ms native transitions and 2.5 seconds between stops. The full map requested 9 → 5 Hillcrest reads, 108 → 61 AWS terrain tiles, 44 → 45 CARTO requests and one RFC request both times. MapLibre stream source replacements after initial load fell from four to two. The basemap still loads its own tiles as the camera moves. A fast zoom-out can expose ground beyond the buffer before wider coverage arrives. Software rendering and varying network times limit these checks to layer presence and loading work.

### LiDAR survey layers

Use the frozen server and a local copy of the 093G086444 analysis. For
`/dev/lidar/buildings/` set `PGMAPS_LIDAR_LAYER` to `mesh`, `tiles`, `support`
or `confidence` and pass `--setup scripts/map-loading/setups/lidar-survey.mjs`.
Use `--no-isolate` for the sparse 3D layers and
`--center -122.8125,53.894 --zoom 17` for the two ground rasters. For
`/dev/lidar/data/`, pass `--setup scripts/map-loading/setups/lidar-regional.mjs`
and point `PGMAPS_COPC_FOLDER` to a sheet directory with its index and blocks.
It defaults to the two-block test folder. To count survey requests add
`--host /lidar-analysis/ --host tiles.invalid --host .copc.laz`.

In Chromium at 1400 × 900, every layer stayed attached throughout the drag,
zoom in and zoom out. These are frame counts on a software renderer.
They measure presence only. The baseline counted frames without a request filter.

| Layer | Before, by gesture | After, by gesture | Survey requests during gestures after |
| --- | --- | --- | --- |
| One selected mesh | 70 / 28 / 38 | 68 / 32 / 41 | 0 |
| 3D Tiles | New | 131 / 33 / 38 | 0 |
| Ground support distance | 162 / 20 / 28 | 167 / 22 / 33 | 0 |
| Terrain confidence | New | 164 / 23 / 31 | 0 |
| Regional index | New | 172 / 24 / 34 | 0 |

Check the screenshots during and after the drag. A model can stay attached
while the camera moves past it. The 3D Tiles pilot reads the local CityJSON
sequence on demand and resolves the GLBs in memory. Both ground rasters
remained visible with the base hidden. On the regular map keep CARTO labels
together above its fills so roads and buildings cannot hide the ground
under roofs. Click the map to inspect the original 1 m GeoTIFF cells.

The regional check used 14 blocks. At the initial fit, dragging and then
zooming could leave the survey entirely outside the viewport. The setup
zooms in two levels before moving. Check that the grid stays visible
within the survey and that choosing a cell does not read point data.
The browser tests cover the separate **Stream selected block** action.

### Local restoration ground classes

Use `--setup scripts/map-loading/setups/lidar-restoration.mjs` on
`/dev/forestry/road-restoration/` with `--host arcgisonline.com --host cartocdn.com`.
The setup supplies a style without labels and a plain imagery tile. It
checks that Satellite stays below the original result raster, even on the
second switch. For a real survey set `PGMAPS_RESTORATION_LAZ` to a local
LAS or LAZ file and pass `--center` and `--zoom` within its footprint.

On a 333,583-return campus crop at `--center -122.813231,53.892936 --zoom 18.5`,
the drag, zoom in and zoom out had no missing frames in either run (168 / 23 /
32 frames before and 132 / 23 / 30 after in software Chromium at 1400 × 900).
Switching to Satellite, back to Map and to Satellite again blanked 2 / 2 / 3
frames before, with imagery above the result on both Satellite views. With
the shared LiDAR anchors the same source stayed visible throughout, with zero
blank frames. Both runs made one style request and two imagery requests,
none during pan or zoom. Use these counts only to check layer presence.

### Local LiDAR inventory

For the [stem comparison](research/lidar-stem-comparison.md), use
`--journey zoom-in,zoom-out,drag` in the LiDAR production preview.
Check the saved inventory with `--layer comparison-output-fill --zoom 20 --host .grid`.
For Quesnel use the property setup below with `--zoom 19 --host .gz`, following
`comparison-output-fill` for cells and `comparison-output-tops` for stems.
The following Chromium software-rendered journeys used 1400 × 900 except
for the saved stem view, which used 1400 × 1150 to keep the drag start clear
of the expanded legend. Counts describe layer presence only.

| Route under `/dev/lidar/inventory/` | Frames with layer before | Frames with layer after | Matching requests during gestures |
| --- | ---: | ---: | ---: |
| Default crowns | 208/208 | 230/230 | 0 |
| `?property=1` | 206/206 | 226/226 | 0 |
| `?stems=1` | New view | 234/234 | 0 |
| `?property=1&stems=1` | New view | 231/231 | 0 |

Both panes use the existing comparison source and camera link. The saved
comparison starts without the point panel. **Check original returns** reads
seven point cores in the worker on demand. Switching colours, selection or
detector reuses the fits. The property comparison reuses the current run.

For tilt use the four-panel Omineca URL and map selector below. Replace the setup with `--setup scripts/map-loading/setups/inventory-tilt.mjs`, omit the zoom override and use `--journey none` to run the tilt action alone. The setup checks that all four canvases survive. The layer check isolates the D8 relief, so inspect the blue vector paths separately in the ordinary view.

| Tilt | Map canvases replaced | D8 relief | CARTO styles / tiles | Esri tiles | Inventory inputs |
| --- | --- | --- | --- | --- | --- |
| Before, browser recording | 4 | Absent in eight successive screenshots | 4 / 32 | 6 | 0 |
| Linked camera, Chromium software renderer at 1400 × 900 | 0 | Present in all four sampled frames | 0 / 0 | 10 | 0 |

The original local replay also failed the canvas identity check, which invalidates its render listener. The recording and the replay used different renderers, viewports and cache states. The counts establish continuity in the replay. They cannot predict frame rate or bandwidth on a device. Widening the view while tilting can still request tiles for newly visible ground.

For the drainage contrast check use the Omineca setup below at `--width 1100 --height 780 --zoom 19 --journey zoom-in,zoom-out,drag`. The terrain image was present in 205/205 frames before the change and 190/190 after it. Neither run requested another input or basemap tile during these phases. The image now carries relief and the selected basin. A separate vector layer follows the existing D8 links so their strokes survive downsampling.

Check the strokes and isolated low points separately. Replace `--layer comparison-image --zoom 19` with `--layer-prefix line-layer- --layer-prefix circle-layer- --center -124.6138471,55.4438051 --zoom 17`. The vector sources stayed present in 195/195 sampled frames with no new survey requests. The linked imagery map requested 13 Esri tiles. The centre is on a 198 m² flow cell. Zooming into the property centre instead can show no paths, since most cells have less than the displayed 100 m² of contributing area. Verify the isolated screenshots and the links against the terrain grid in `property.test.ts`. Presence alone cannot establish contrast or positional accuracy.

For the four Omineca panels use `/dev/lidar/forsite/?example=drainage&site=omineca` and `--setup scripts/map-loading/setups/forsite-drainage.mjs --map '[data-d8-pane]' --layer comparison-image --host .gz --host cartocdn.com --host arcgisonline.com --zoom 19 --journey drag,zoom-in,zoom-out`. The D8 layer was present in 180/180 sampled frames before and 180/180 after linking live movement. Neither run fetched another inventory input during movement. Basemap requests during the three measurement phases went from 0 to 36 in these runs. The centre and fraction of the survey in view differed, so these counts are observations, not a controlled bandwidth comparison. A long drag can cross a raster edge. Software Chromium measures presence here, not GPU frame rate.

Layer presence alone missed the interaction problem. In a separate 80 × 40 pixel drag at the fitted extent, peers waited for release and fell 89.4 screen pixels behind. With the shared link the three peers received all 12 moves. The centres agreed at each of four checks during the drag and while held. The paired drone views also followed all 12 moves. See `tests/e2e/lidar-forsite.spec.ts` for the held-drag check.

The additional crown search reuses the property runner’s GeoJSON points. In software Chromium at zoom 19 on Quesnel, the original stock dots were present for 214/214 frames. With `scripts/map-loading/setups/review-peaks.mjs` on `/dev/lidar/inventory/?property=1`, `comparison-output-tops` was present for 208/208 frames (25 zoom in, 35 zoom out, 148 drag). Neither run requested a .gz input during movement. The optional half-metre signal file is fetched on Run and an example link initiates that run.

On `/dev/lidar/forsite/?example=drone&site=quesnel` use `scripts/map-loading/setups/borfit.mjs` and `--layer comparison-image --host .webp --zoom 21 --journey zoom-in,zoom-out,drag`. The new visible-light layer was present for 190/190 frames (22, 30, 138) with no WebP requests during movement. The paired map followed the same centre. Dragging exposed a real image edge in the screenshots. Start within the 24 m display window.

Set `PGMAPS_HYBRID_INVENTORY` to the absolute path of the Quesnel
`PGMaps.inventory.json` example. Use the frozen server above and measure
`/dev/lidar/inventory/` with `--setup scripts/map-loading/setups/hybrid-inventory.mjs`,
`--layer comparison-output-fill --zoom 19 --journey zoom-in,zoom-out,drag`.
The original local importer showed the fill in 221 of 221 rendered frames and
the updated importer in 173 of 173. Both used Chromium with software WebGL at
1400 × 900. These measurements check continuity only. The survey is just 300 m
across. A drag at the initial fit can legitimately leave the whole survey outside
the viewport. Inspect the frame and bounds before treating this as a loading gap.

The [property runner](lidar-property-inventory.md) uses the same output layer.
Use the same flags with the path `/dev/lidar/inventory/?property=1` and
`--setup scripts/map-loading/setups/property-inventory.mjs`. The setup runs
the public Quesnel window. Asset and height reads are scoped to the run.
Dragging or changing themes must reuse the result without another analysis.
When adding the runner, the original file viewer retained the layer on
226/226 frames before and 200/200 afterwards. The new property path retained
it on 223/223 (21 in, 32 out, 170 drag). The two viewer gestures settled at
different zooms. Magenta beyond the finite survey edge on a drag is expected.
Use these software WebGL checks for layer continuity only.

For tree stocks use the same Quesnel setup, then choose **Tree carbon · kg C**
in **Map attribute**. Follow `comparison-output-tops` with the same zoom and
journey plus `--host .gz`. The original fixed-radius crown species dots were
present on 215/215 frames and carbon dots on 184/184 (20 in, 30 out, 134
drag). Neither journey requested any compressed model or surface assets
after Run. Sizing and switching between tree dots and hybrid cells use the
existing analysis. These numbers describe visibility, without a speed claim.

### UNBC campus

On 18 December 2026, Chrome with Metal at 1400 × 900 crossed from zoom 16.1
to 17.65 and back twice. Run `measure.mjs` on `/dev/indoor-maps` with
`--setup scripts/map-loading/setups/indoor-maps.mjs --journey none --layer unbc-building-187676 --layer-prefix unbc-floor-main- --host 127.0.0.1 --host https://`.
Use `--no-isolate` for the normal view and omit it for the pixel check.

| Normal map | Frames in / out / in / out | Frames over 50 ms | Local roof reads | External requests during the four phases |
| --- | --- | --- | --- | --- |
| LiDAR main building, layers removed and rebuilt | 44 / 51 / 45 / 51 | 2, worst 95 ms | 0 / 2 / 0 / 2 | 0 |
| Visitor shell, exterior and current floor retained per building | 58 / 54 / 57 / 53 | 0 | 0 / 0 / 0 / 0 | 0 |

The isolated runs sampled 161 and 150 frames. Neither run lost the layer or
showed an unexpected empty view. The original trace did show bare ground on
both zoom-outs while the two files loaded. Local responses came back in about
1 ms in the baseline. The original shell covered some open courtyards.
See [placement](indoor-maps.md#place-the-campus-on-the-map).
A separate wheel test with a mid-fade reversal on the development page recorded
182 renders with a main building or floor draw on every frame, the same layer
instances throughout and no further roof requests.

The 20 December 2026 isolated repeat before and after the 07 partition,
10 link and retained-roof changes recorded 38 / 37 / 39 / 37 and
37 / 37 / 39 / 37 frames. Both runs had zero missing layers, fully empty
gesture frames, frames over 50 ms or additional requests during the zooms.
Each floor still includes its own cutaway details. The two skylights and
glazed walk remain visible from Floor 2 and the 06 roof from Floor 4.

The terrain follow-up used the same zoom journey. The fixed-height model
drew 56 / 51 / 57 / 41 frames, with three long frames (worst 217 ms).
The model placed on Mapterhorn drew 58 / 53 / 55 / 51, with one long frame
(83 ms). Both isolated runs sampled 151 frames without a missing layer or
empty view. Neither run made any further local or external requests during
the four phases. With Mapterhorn held back until rooms opened, the buildings
and rooms stayed visible on flat ground and moved onto the loaded terrain
without another roof request.

The [courtyard cuts](indoor-maps.md#ground-and-slopes) ship with the web
map chunk. On the same journey the uncut shell drew 58 / 55 / 58 / 54 frames
and the cut shell drew 55 / 49 / 56 / 51. Neither made additional local or
external requests. The isolated checks sampled 152 and 151 frames respectively
without a missing layer or unexpected empty view. On the cut shell, reversing
the wheel mid-fade retained the same layers for all 183 renders.

The normal run recorded two long frames (100 and 101 ms) with the cuts and
none before. To check the timing, repeat the four phases three times in one
tab, taking the release screenshots only on the middle pass. All four long
frames on that pass began 97–99 ms after the zoom ended, during capture.
The eight zooms without release screenshots had one long frame (53 ms).

The LiDAR cuts also removed parts of 04 and Agora under walkable roofs.
Rebuilding the exterior with the public floors, both outside stairs and the
court frontage grew the bundled drawing from 42,071 to 99,545 bytes. Before and after this change,
the isolated check sampled 38 / 37 / 39 / 37 frames. Both runs had zero
missing layers, empty gestures, frames over 50 ms or additional requests to
either the local server or external hosts. A wheel reversal on the rebuilt
model kept the same layers and drew a building or floor on all 183 renders.
Returning from the Agora close-up at 18.6 to the campus at 15.88 kept the
exterior visible throughout. The map waits for a zoom change to prepare
floor buffers so the initial campus fit no longer requests Floor 1 twice.

The [Revit exterior](indoor-maps.md#rebuild-the-main-campus-exterior)
ships with the map chunk. Adding courtyard glazing, doors and railings
grew the compressed drawing from 141,145 to 167,751 bytes. The four zooms
sampled 38 / 37 / 40 / 37 frames before and 38 / 37 / 39 / 38 after. Both
runs had zero missing layers, unexpected empty gestures, frames over 50 ms
or additional local or external requests. Reversing the wheel during the
fade kept the same layers and drew a building or floor on all 181 renders.
In **Agora steps**, the same exterior drew on all 294 renders while zooming
between 17.23 and 19.98. Switching to satellite and back also succeeded.

The 3D floor cutaway retains lower surfaces in that same buffer. The
interior slabs and 03 facade brought the drawing to 192,284 bytes. The
four zooms sampled 38 / 37 / 39 / 37 frames, again with zero missing
layers, empty gestures, frames over 50 ms or additional requests. Wheel
reversals kept a visible building or floor on all 177 renders with no
repeat uploads of a megabyte or more. All 284 close-up renders retained
the exterior. The basemap round trip also passed.

An earlier fit of the glazed walk beside 04 to the LidarBC surface brought the
compressed drawing to 210,243 bytes. The four zooms sampled 38 / 36 / 39 / 37
frames with zero missing layers, empty gestures, frames over 50 ms or
additional requests. Wheel reversals kept a building or floor visible on
all 180 renders without repeating large uploads. The exterior remained
visible on all 278 close-up renders and the basemap round trip passed.

The main building now uses native Revit glazing and roof geometry beside
04 and the occupied plans at 08. The drawing is 202,180 bytes. Removing the
unused main roof planes reduced the separate laboratory download from
37,247 to 1,246 bytes. Toggling hillshade on floor changes triggered five
Mapterhorn tile requests per zoom out. Keeping shading in **Paths and slopes**
and terrain in both views brought further local and external requests back
to zero. The four zooms sampled 38 / 37 / 39 / 38 frames with no missing
layers, unexpected empty gestures or frames over 50 ms. The wheel reversal
kept a building or floor visible on all 179 renders, the basemap round trip
passed and all 281 close-up renders retained the building.

The Building 05 stair and railing brought the Revit exterior to 210,824
bytes. The L11 walking line shares a continuous strip across the ground
and the Floor 2 deck. Both use the same Mercator altitude scale as the
terrain. The four zooms sampled 38 / 37 / 39 / 37 frames with no missing
layers, unexpected empty gestures, frames over 50 ms or extra local or
external requests. Wheel reversals kept a building or floor visible on all
180 renders with no repeated large uploads. The basemap round trip passed
and the exterior remained on all 291 close-up renders.

Both ends of L18 now join L11 on the deck around 07. The ground approaches
draw before the exterior and the raised paths after it. The first four
zooms sampled 36 / 37 / 40 / 37 frames with one 84 ms frame. Two repeats
each sampled 38 / 37 / 39 / 37 frames with none over 50 ms. All three
runs had zero missing layers, unexpected empty gestures or additional
local or external requests. Wheel reversals retained a building or floor
on all 180 renders without repeating large uploads. All 282 close-up
renders retained the exterior and the basemap round trip passed.
After the diagonal join was included in the depth test, the four zooms
sampled 38 / 37 / 40 / 37 frames with no frames over 50 ms, blanks or
additional requests. All 178 wheel and 291 close-up renders retained
the building or floor.

With per-floor room outlines, glazing, rails and descending stairs,
the four campus zooms sampled 39 / 37 / 39 / 37 frames, compared with
38 / 37 / 39 / 37 before. Neither run had missing layers, fully empty
gesture frames, frames over 50 ms or additional requests during the zooms.
The floor and shell stayed mounted on all 178 wheel reversal renders,
with zero blank renders and no repeated uploads of 1 MB or more. Switching
to satellite and back retained the campus and the floor opened again.

The room-number check adds a 12,192-byte display file to the initial
directory read. The four campus zooms sampled 37 / 35 / 39 / 37 frames
before and 38 / 36 / 39 / 36 after. Both runs retained the layer, with
no fully empty gesture frames or additional requests during the zooms.
One frame took 63 ms before the change. None exceeded 50 ms afterwards.

Building 07's pickup walls, gallery and deck depth pass use the existing
floor detail downloads. The four campus zooms sampled 39 / 37 / 38 / 37
frames before and 39 / 37 / 39 / 37 after. Both runs kept the layer
visible with no fully empty gesture frames, frames over 50 ms or
additional requests during the zooms.

The all-floor wall repairs, Printing Office and theatre aisles add
97,394 bytes across the five compressed floor files. Each floor still
loads its own details. The four zooms sampled 39 / 37 / 39 / 37 frames
before and 39 / 37 / 38 / 37 after. Neither run lost a layer, showed
a fully empty gesture frame, exceeded 50 ms per frame or issued
additional requests during the zooms.

The Agora stair corner and Building 09 window wall add 309 bytes to
Floor 1 and 2,022 bytes to Floor 2 in the existing downloads. The four
campus zooms sampled 38 / 37 / 39 / 37 frames before and 39 / 37 / 38 / 37
after. Both runs kept the layer visible without fully empty gesture
frames, frames over 50 ms or additional requests during the zooms.

Simplifying the entrance posts removed 10,060 bytes from the five
compressed floor files. With software rendering, the isolated runs
sampled 8 / 6 / 8 / 6 frames both before and after the change. Both
kept the campus visible without additional requests during the zooms.
Use these samples to check coverage only.

The Library and Building 09 lower floors add 30,435 bytes to the
compressed basement file and 1,991 bytes to the existing number file.
The four campus zooms sampled 8 / 6 / 8 / 6 frames before and after.
Both software-rendered runs kept a layer on every frame with no fully
empty gesture frames and no additional requests.

The UNBC walking update adds one 157,741-byte file for estimated approaches
and minimum hallway distances at startup. The walking edits grew from
6,858 to 13,889 bytes. Both files load alongside the trail data. The four
main campus zooms sampled 8 / 6 / 8 / 6 frames before and 8 / 7 / 8 / 7
after with no requests during the gestures. Over the Sport Centre the
counts were 10 / 6 / 8 / 6 and 9 / 7 / 8 / 7. Both Sport Centre runs made
three requests during the first zoom and none during the remaining zooms.
All four runs kept a layer visible with no fully empty gesture frames.
Software rendering limits this check to coverage and requests.

Rounding the UNBC paths uses the same data already in memory. Before and
after the change, the main campus zooms sampled 8 / 7 / 8 / 7 frames with
no missing layer, fully empty gesture frame or request during the zooms.
The software-rendered close-up at 06-260 kept the fork visible and a tap
on its west bend selected Trail 07.

Joining the paths west of Building 06 and trimming Trail 19 grew the
walking edits to 13,997 bytes. The four main campus zooms sampled
8 / 7 / 8 / 7 frames before and 8 / 8 / 8 / 8 after, with no requests
during the gestures. The Sport Centre sampled 9 / 7 / 8 / 7 before
and 9 / 7 / 8 / 8 after, with three requests on the first zoom only
in each run. Neither view lost a layer or had a fully empty gesture frame.

The stair enclosures and dining hall spiral added 23,698 compressed bytes
across the four existing floor files. The raised Sport Centre rooms reuse
the loaded outlines. Repeating those zooms with the floor changes and the
narrow trail forks gave 8 / 7 / 8 / 7 frames on the main campus and
9 / 7 / 8 / 7 at the Sport Centre. Both kept their layers visible with
zero fully empty gesture frames. Requests stayed at zero on the main
campus and three on the first Sport Centre zoom only.

The vestibule, McCaffray and Rotunda corrections added 2,447 compressed
bytes to the four floor files. The main campus sampled 9 / 7 / 9 / 8
frames before and 9 / 7 / 9 / 7 after, with no requests during the zooms.
The Sport Centre sampled 11 / 7 / 9 / 7 both times, with three requests
on the first zoom only. Neither view lost its layer or showed a fully
empty gesture frame. Neither requested the 53,273-byte indoor path file.
The Developer browser test checks that enabling the overlay fetches it
once across floor changes and a second toggle.

After separating coplanar surfaces and adding the stair and entrance
repairs, the main campus still sampled 9 / 7 / 9 / 7 frames with zero
requests. The Sport Centre sampled 11 / 7 / 9 / 8 before and 11 / 8 / 9 / 8
after, with three requests on the first zoom only. Both kept their
layers visible with zero fully empty gesture frames. Neither zoom test
requested the 56,501-byte indoor path file. Switching among All, Main,
Doors and Entrances in Developer reused the first download.

After moving W11 to the east lobby and ordering overlapping floor
materials in the shader, the campus journey again sampled 9 / 7 / 9 / 7
frames before and after, with zero requests. The Sport Centre sampled
11 / 8 / 9 / 8 before and 11 / 7 / 9 / 8 after. Both Sport Centre runs
made three requests on the first zoom only. All four runs had zero
frames missing the layer, zero fully empty gesture frames and no
requests for `indoor-paths.bin`.

With the ring road approaches, exterior stairs, floor filters and the
Library, gallery and theatre repairs, the campus zooms sampled
9 / 7 / 9 / 7 frames both before and after, with zero requests.
The Sport Centre sampled 10 / 7 / 9 / 7 in both runs, with three
requests on the first zoom only.
All four runs kept the layer present with zero fully empty gesture
frames. None loaded `indoor-paths.bin`. The two updated floor drawings
added 44,508 compressed bytes.

With the opt-in Floor 5 comparison and the Teaching Laboratory,
McCaffray and lobby repairs, the main zooms sampled 9 / 7 / 10 / 7
frames before and 9 / 8 / 9 / 7 after, with zero requests during
the zooms. Both Sport Centre runs sampled 11 / 7 / 9 / 7 frames,
with three Mapterhorn requests on the first zoom only. All four
runs had zero missing layers and zero fully empty gesture frames.
None fetched the Floor 5 plan or stair payload. In the Developer
comparison, switching between 4 and 5 and toggling the reference
floor fetched each binary once (6,694 and 8,527 bytes respectively).

With the connected stair cutaways the main zooms sampled 9 / 7 / 9 / 7
frames before and after, with zero requests during the zooms. The
Sport Centre sampled 11 / 7 / 9 / 7 before and 12 / 7 / 9 / 8 after.
Both made three requests on the first zoom only. No sampled frame
lost its layer or went fully empty during a gesture. The two journeys
loaded no Floor 5 data. In Developer, switching between **4**, **Both**
and **5** kept the same camera position, zoom, pitch and bearing.
The plan (6,694 bytes) and complete stair drawing (31,770 bytes) each
loaded once.

With the wall returns and lift glazing, the main campus zooms sampled
9 / 7 / 9 / 7 frames before and after. Both runs had zero requests,
zero frames missing the layer and zero fully empty gesture frames.
The five floor detail files together grew by 684,991 compressed bytes.
They still load by floor. The separate Floor 5 drawings did not change.

With the native washroom bays, stair lining and Floor 1 lockers, the
main zooms sampled 9 / 8 / 9 / 8 frames before and 9 / 7 / 9 / 8
after. Both runs had zero requests, zero missing layers and zero
fully empty gesture frames. The four floor details grew by 7,172
compressed bytes in total. The 3,931-byte locker index ships with
the map module so a search can find a bank from another floor.
Searching for locker 701, switching to Floor 2 and then finding
locker 270 brought up the appropriate Floor 1 row in each building.

On 21 December 2026 the last floor began to fade after a floor change instead
of being removed. Comparing each frame with the one before, the frame that
dropped the old layer changed 7.1%, 4.9%, 2.4% and 7.1% of the map's pixels
on the way to Floors 2, 3, 1 and 2, and now changes none. The main zooms drew
38 / 28 / 38 / 28 frames, worst 60 ms, with other work running on the computer.
The isolated check and the Sport Centre's kept their layers on every frame,
with no fully empty gesture frame and no request during a gesture.

To check the two lift landings, start on
`/dev/indoor-maps/?from=10-2014&to=10-3012&instruction=2` with
`--setup scripts/map-loading/setups/indoor-transfer.mjs --journey none --layer-prefix unbc-floor-main- --host 127.0.0.1 --host https://`.
Step into Lift 10 West, go back, repeat the transfer and step out.
In software Chromium the four actions sampled 16 / 12 / 14 / 8 frames
on `3da1cce3e` and 14 / 12 / 15 / 8 with the landing controls and raised-floor camera.
Each run loaded the Floor 3 drawing and details once on the first crossing,
with three map tiles and one favicon. Only the favicon was requested on
each following action. Neither run had a missing layer or a fully empty
gesture frame. The campus zooms sampled 11 / 8 / 8 / 8 frames both times
with no request. The simulated building's five changes of floor, stacking,
mode and view sampled 5 / 5 / 4 / 2 / 5 both times, with only the favicon
on each action. These are visibility checks. Use a device for frame timing.
See the [visitor checks](indoor-journeys.md) for switching landings manually.

### Northern Sport Centre

For Building 14 on the UNBC map use the same zooms with
`--setup scripts/map-loading/setups/indoor-sport.mjs --journey none --layer unbc-sport-roof --layer-prefix unbc-floor-14- --host 127.0.0.1 --host https://`.
The [CAD exterior](indoor-maps.md#evidence-for-the-exterior) adds a 3,419-byte
compressed drawing to the map module and removes the 106,396-byte surface
JSON request. On 18 December 2026, the isolated runs sampled 40 / 37 / 40 / 37
frames before and 39 / 37 / 40 / 36 after. Neither run lost the layer,
produced a fully empty gesture frame, exceeded 50 ms per frame or made a
further request during the four phases. A tilted Main-level check also
showed the Lower floor meeting both end walls across the open halls.

On 20 December 2026, adding room outlines and court markings to the
three levels gave 38 / 37 / 39 / 37 frames before and 39 / 37 / 39 / 36
after. Both runs kept the layer throughout with no fully empty gesture
frames, frames over 50 ms or additional requests. Peak extra empty share
held at 0.144. The shared facility outline file grew from 16,667 to 54,874
bytes and the compressed exterior from 3,420 to 16,788 bytes.

### BCTS provincial sales schedule

On `/dev/forestry/bcts-sales`, `scripts/map-loading/setups/bcts-sales.mjs` followed the schedule's circle and polygon layers during a drag, zoom in and zoom out. The original page recorded 375 frames and the version using GeoToolkit zoom ranges recorded 276. Both runs had zero missing-layer frames, zero unexpected fully empty frames during gestures and zero further requests to `maps.gov.bc.ca` after the initial read. Chromium used software rendering, so these runs check layer presence and requests only. The dashboard browser test separately checks the block label and polygon click after zooming to a sale.

### B.C. air quality, 18 December 2026

On `/dev/gov/air?view=pm25`, `scripts/map-loading/setups/gov-air.mjs` followed the station circles through a drag, a zoom in and a zoom out, then through three view changes (PM2.5 24-hour, NO₂, all stations). Installed Chrome on the GPU (Apple Metal), live data read through the Province's CSV parser. Every phase had zero frames without the layer and zero fully empty frames during a gesture: drag 189 frames over 3,020 ms, zoom in 59 over 819 ms, zoom out 75 over 1,155 ms, and each view change 5 frames, idle within 10 ms, no long frames. The points are GeoJSON read once: a view or AQHI-period change repaints the same sources in place through `match` expressions on the record ID, so nothing is fetched or re-added and the camera never triggers a read. The page's browser test checks the class filter, forecast period and station history with stubbed feeds.

The PM2.5 forecast layer (`gov-air-smoke.mjs`, `--layer gov-air-smoke --layer gov-air-smoke-handoff --host geo.weather.gc.ca`), same browser and day: zero frames without the layer and zero fully empty frames in the drag (200 frames, 14 GeoMet requests, 2 during the gesture), zoom in (59, 12 requests, 8 during) and zoom out (95, 25 requests, 17 during, filled 154 ms after release), and in three hour steps (5 frames each, idle within 14 ms, no requests during the step: the hand-off showed the warmed hour). No long frames.

On 20 December 2026 the dashboard moved its legend and forecast controls into the map above the scale. Repeating both checks in Chrome before and after the change gave no missing layers, fully empty gesture frames or frames over 50 ms. The station check recorded 189 / 59 / 76 frames before and 184 / 59 / 76 after for drag, zoom in and zoom out. Both runs made two initial CSV parser requests and none during the gestures or the three view changes. The smoke check recorded 189 / 59 / 80 and 206 / 62 / 80 frames respectively. GeoMet received 86 and 80 requests across the six phases, including 12 after each hour step to warm the next hour.

The lag during a divider drag came from rebuilding the hourly chart. With 720 test readings and 18 pointer moves in Chrome using production React, the chart changed its SVG on all 18 moves before and none after. The longest gap between animation frames during the drag fell from 167 ms to 34 ms. The final layout still took 134 ms after release. A separate drag with live Quesnel data made no further CSV requests and left the chart mounted throughout.

On 21 December 2026 the TRS view gained a provincial overview. On `/dev/gov/air?view=trs` in Chrome, the station check recorded 190 / 59 / 77 frames before and 188 / 60 / 75 after for drag, zoom in and zoom out. Both runs made two initial requests to `csv-parser.api.gov.bc.ca`. The overview added one 31,293-byte local GeoJSON asset. There were no further reads during the gestures or three pollutant switches.

With `PGMAPS_GOV_AIR_BOUNDARY=1`, `gov-air.mjs` followed the fill and outline for 189 / 60 / 77 frames. The drag takes the map east of B.C., so a second run from the initial province view used `--journey zoom-in,zoom-out` to keep the layer in view for 60 / 75 frames. All runs had zero missing layers, unexpected fully empty gesture frames or frames over 50 ms. The setup waits for the generated layer IDs because the feed can finish before the map adds its layers.

### Library, 19 December 2026

On 27 December 2026, the same `library.mjs` check in headless Chromium with software rendering saw no missing layers or empty gestures in 522 sampled frames before the web Trails changes and 513 afterwards. The drag, both zooms and all three changes of selection kept the saved shapes and points mounted. These runs check visibility only.

On `/s` with a share link (the GPX walk from the library tests: a track and three waypoints), `scripts/map-loading/setups/library.mjs` saved the list and followed every layer of `MapLibraryLayer` (the shapes source and the clustered points source) through a drag, a zoom in and a zoom out, then through three choices of what to show (one item, the whole list, another item). Installed Chrome on the GPU (Apple Metal). Every phase had zero frames without the layer, zero fully empty frames during a gesture, no requests and no long frames: drag 190 frames over 2,976 ms, zoom in 60 over 826 ms, zoom out 95 over 1,339 ms, and each choice idle within 881 ms of the click (the camera fits the new items). The items are GeoJSON the page already holds: both sources stay mounted, a new choice repaints them with `setData`, so nothing is fetched or re-added.

On `/dev/ski-hills?hill=hart` (its Library section, 19 December 2026), `scripts/map-loading/setups/ski-library.mjs` saved the planner's route both ways, showed one and followed `MapLibraryLayer`'s shape layers over the 3D hill. Installed Chrome on the GPU (Apple Metal). Zero frames without the layer and zero fully empty frames: drag 199 frames over 3,173 ms, zoom in 75 over 971 ms, zoom out 111 over 1,345 ms; showing the other route and then the first again each repainted within 3 frames (one 58 ms frame on the first), with no requests. The ski map's camera does not move when an item is shown.

### City poster, 21 December 2026

On `/dev/poster` (Prince George), `scripts/map-loading/setups/poster.mjs --layer hydrology:water --no-isolate --host openfreemap.org --host elevation-tiles` followed the water layer through a drag, a zoom in and a zoom out, then two theme changes and a street detail change. Installed Chrome on the GPU (Apple Metal). Every phase had zero frames without the layer: drag 189 frames over 3,032 ms (11 requests, all during the gesture), zoom in 60 over 822 ms (none), zoom out 84 over 1,183 ms (5, all during), and the three changes 20 or 21 frames each, idle within 226 ms with no requests. The only frame over 50 ms was one of 67 ms on the detail change, which lays the map out at four times its width. The sources stay as the theme changes, so only the paint is replaced. The empty share was not measured.

### Timelines page, 22 December 2026

On `/dev/timelines?timeline=loaded-track` (downtown Prince George), `scripts/map-loading/setups/timelines.mjs --layer dev-timelines-imagery --layer dev-timelines-imagery-handoff --host wayback` followed the Esri Wayback release through the gestures, then two steps to earlier releases and one back. Software rendering in a Linux container (`--executable`), so presence and requests count and frame timings do not. Every phase had zero frames without the layer and zero fully empty frames: zoom in 35 frames (33 requests, 19 during), zoom out 50 (54, 32 during, filled 145 ms after release), and the three steps 8 or 9 frames with 16 requests each. The panel covers the middle of a 900 px window, where the drag starts, so the drag was measured with `--height 1400`: 156 frames, 38 requests, 24 during, none without the layer.

### LiDAR catalogue UAV orthophotos, 20 December 2026

**Setup.** On `/dev/lidar/catalogue/`, `scripts/map-loading/setups/lidar-catalogue-uav.mjs` waited for the UAV catalogue and followed `lidar-catalogue-uav` over the Chilako River flight (`--center -122.9697,53.8322 --zoom 16 --host imagery-uav-bc.s3.amazonaws.com`).

The layer is new, so there is no before run. Each orthophoto is a COG in the flights' S3 bucket. The layer reads it through `pgmaps-uav://` tiles: an `addProtocol` handler reads the tile's window from the COG in a worker and warps it onto Web Mercator (the Sentinel-2 warp).

The run used Chromium with SwiftShader (`--executable`) under heavy machine load, so the frame times mean little.

- **Default journey.** Every phase had zero frames without the layer and zero fully empty frames during a gesture:

  | Phase | Frames | Time |
  | --- | ---: | ---: |
  | Drag | 183 | 6,868 ms |
  | Zoom in | 36 | 1,295 ms |
  | Zoom out | 55 | 1,856 ms |

  The drag carries the view off the 400 m flight, so the phases after it read empty map tiles. Tiles outside every image answer empty without a read.
- **Zoom in and out over the flight** (`--journey zoom-in,zoom-out`, z16 to about z17.4 and back): zero frames without the layer.
  - Zoom in: during the gesture, up to 69 % of the view was empty, beyond what was empty at the start. The view was filled 1,245 ms after release, when 1 % was left empty (outside the image). At release, the overzoomed z16 tiles were still on screen.
  - Zoom out: 52 frames.

  The run counted no requests to the bucket. The script counts requests made by the page, and the range reads are made by the worker.

The reads were checked separately in a page: one z17 tile took two 206 range requests and 1.3 s.

### Trace collection map

The previous view showed two WebP sheets and 12 fixed markers. It made zero CARTO requests and had no MapLibre map to sample. The new view uses the shared PGMaps map. The collection points and connections are GeoJSON from the project already in memory.

Run `node scripts/map-loading/measure.mjs --url http://127.0.0.1:5174/dev/trace --setup scripts/map-loading/setups/trace.mjs --label trace-after --no-isolate --host cartocdn.com` against the dev server. Chromium with software rendering tracked the circle and line layers at 1400 × 900.

| Phase | Frames | Frames without layer | CARTO requests starting in the phase |
| --- | ---: | ---: | ---: |
| Drag | 105 | 0 | 0 |
| Zoom in | 65 | 0 | 1 |
| Zoom out | 75 | 0 | 0 |

The browser resource log recorded one request to `basemaps.cartocdn.com` and five to `tiles.basemaps.cartocdn.com` across the full run, including startup. The zoom request fetched glyphs after the gesture. The overlay data made no requests during camera movement. The mid-drag screenshot showed the stops and links moving with the street map. Browser tests also cover selection, filtering and switching to a plain background and back.

### Trace route replay

The collection overview provided the baseline for the shared point and line layers. The new Porto Alegre example has no earlier map at that location. Repeat the collection command with `--url http://127.0.0.1:5174/dev/trace?load=glass` to measure the circle layer and the solid and dashed line layers. The setup selects the GeoToolkit IDs by source.

| View | Drag frames | Zoom in frames | Zoom out frames | Missing layer frames | CARTO requests during gestures |
| --- | ---: | ---: | ---: | ---: | ---: |
| Collection baseline | 96 | 62 | 72 | 0 | 1 |
| Porto Alegre glass route | 131 | 51 | 69 | 0 | 0 |

Each full run recorded one request to `basemaps.cartocdn.com`. The baseline recorded five to `tiles.basemaps.cartocdn.com` and the glass route recorded four. Both used Chromium software rendering. The mid-drag capture showed the numbered stops aligned with the dashed line. The routes ship with the page. Playback moves a marker without fetching intermediate locations.

### Voyage replay

Pause the ship at 12.5 seconds to see both the travelled and remaining route. The local Scheldt image supplies the shoreline. The first version drew a new line up to the vessel as the video played. The current version loads the segments once and filters by time. The map leaves wheel scrolling to the page, so the setup uses the two zoom buttons.

```sh
node scripts/map-loading/measure.mjs --url http://127.0.0.1:42320/dev/voyage --layer banks --host scheldt.webp --setup scripts/map-loading/setups/voyage.mjs --label voyage --journey drag --no-isolate
```

| Version | Drag frames | Zoom in frames | Zoom out frames | Missing layer frames | Shoreline requests during gestures |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original replay | 69 | 7 | 6 | 0 | 0 |
| Filtered segments | 69 | 5 | 6 | 0 | 0 |

These are presence checks in software-rendered Chromium. The [replay tests](../tests/e2e/voyage.spec.ts) separately check that a click on the route seeks the video, moves the vessel and updates the clearance graph.

### PG Data transit

`scripts/map-loading/setups/pgdata-transit.mjs` zooms from 11.75 to 15.3 at Downtown, pans
along Patricia and zooms out. Chromium with SwiftShader checked MapLibre route layers on
`87d2271` and sampled the transparent route canvas on each render in the updated browser app.

| Browser view | Frames sampled | Missing layers | New transit reads during movement |
| --- | ---: | ---: | ---: |
| Previous, 1400 × 900 | 43 | 0 | 0 |
| Updated, 1400 × 900 | 58 | 0 | 0 |
| Updated, 390 × 844 | 192 | 0 | 0 |

The updated canvas stayed painted through all three gestures. Initial transit reads went from
three to four for the extra stop assignments. These measurements exclude native app rendering.

### Walking distance, 16 December 2026

Run the frozen `/dev/isochrone/` demo at 1400 × 900 with
`scripts/map-loading/setups/isochrone.mjs --no-isolate --host cartocdn`.
The 15-minute walk from the Presidio covers a finite area, so panning can move the
reachable streets out of view. The check tracks whether their layers stay on the map.

Before the rebase, the street layers stayed present for all 72 drag, 31 zoom-in and
42 zoom-out frames. After the rebase, they stayed present for all 71, 28 and 39 frames
respectively. Each run made one CARTO basemap request during the drag and none during
zoom. Both drags hit the 40-second idle timeout under SwiftShader. These measurements
establish layer continuity only.

### Ski hills, 16 December 2026

`/dev/ski-hills` (Revelstoke, 3D) with `scripts/map-loading/setups/ski-hills.mjs`: hillshade,
contours and runs were present on every frame of a drag, zoom in and zoom out (201 / 78 / 93
frames), with 31 / 41 / 27 requests to `tiles.mapterhorn.com`.

Again the same day with the woods, trees and groomed snow added (`ski-cover`, `ski-trees`, `ski-groomed`),
1400 × 900 in Chrome on an Apple GPU. No frame missed a layer.

| Hill | Frames (drag / zoom in / zoom out) | Worst frame (ms) | Mapterhorn requests |
| --- | --- | --- | --- |
| Hart | 202 / 72 / 111 | 67 / 100 / 67 | 8 / 2 / 5 |
| Revelstoke | 206 / 61 / 88 | 115 / none long / 83 | 32 / 44 / 25 |

### Moving lifts, 28 December 2026

`SkiMovingLifts` (`ski-carriers`: chairs, cabins and bars from one GeoJSON source written 20 times a second) on
`/dev/ski-hills?hill=revelstoke`, 1400 × 900 in Chrome on an Apple GPU, with
`scripts/map-loading/setups/ski-moving-lifts.mjs`; `MOVING=0` is the same page without them. No frame missed the layer, none
was long, and it makes no requests.

| Map | Frames with them (drag / zoom in / zoom out / 4 s at rest) | Without |
| --- | --- | --- |
| Ground, 3D | 633 / 266 / 282 / 277 | 3 / 77 / 95 / 1 |
| Trail map | 322 / 267 / 284 / 289 | 148 / 76 / 94 / 1 |

The frames at rest are its cost: MapLibre goes on drawing for its fade after each write, so the map redraws about 70 times a
second. The machine was busy (load 36), and the first drag without them recorded only 3 frames, so it is no baseline.
**Moving lifts** in the Layers panel turns them off. No phone's battery has been measured.

### Avalanche forecast, 18 December 2026

`SkiAvalancheLayer` (the ski map's Avalanche Canada forecast areas, coloured by danger, from one GeoJSON source) on
`/dev/ski-hills?hill=revelstoke`, zoom 12 flat, with `scripts/map-loading/setups/ski-avalanche.mjs` switching the
overlay on through the Layers panel and the legend collapsed. New layer, so no before run. No frame missed the layer,
none was empty, and none asked the network again; switching the overlay off and on keeps the same source and layers
(visibility only).

| Phase | Frames | Worst frame | Peak extra empty |
| --- | --- | --- | --- |
| drag | 203 | none over 50 ms | 0 |
| zoom in / out | 59 / 94 | none | 0 / 0 |

### Terrain analysis, 18 December 2026

`MapTerrainAnalysis` (toolkit `map/layers/terrain-analysis*`: slope, aspect, elevation band, flat,
custom and sun shading computed in a worker from Mapterhorn tiles behind `pgmaps-terrain-analysis://`) on
`/dev/ski-hills?hill=revelstoke`, zoom 13, flat camera, with `scripts/map-loading/setups/terrain-analysis.mjs`.
New layer, so no before run. No frame missed the layer and none was empty.

| Phase | Frames | Worst frame | Peak extra empty |
| --- | --- | --- | --- |
| drag | 202 | none over 50 ms | 0.074 |
| zoom in / out | 87 / 93 | none | 0.002 / 0.017 |
| kind → slope / elevation | 8 / 6 | none | 0 / 0.323 (the clear parts of the slope picture filling) |
| filter, opacity, kind → shade | 6 / 3 / 10 | none | 0 |

The kind and filter changes went through the hand-off and added 8 Mapterhorn requests (slope), the
rest from the worker's DEM cache. A 512 px tile takes 3–13 ms, shade with its sun-side padding 18–32 ms.

#### The sun's slider, 29 December 2026

A trace of the time slider dragged on `/dev/ski-hills` showed the last move at 1.06 s and its shading at
2.57 s. The network was not the cause. Of 32 tiles drawn, 18 were for times already passed; 42 elevation reads
were cancelled with their picture and asked for again by the next; and the whole padded picture was coloured to
keep its middle. Now the worker takes one tile's arithmetic at a time and skips a tile that was let go
(`createTileTurns`), an elevation read lingers 300 ms after its last reader so the next picture joins it, the
padding is read by the shadow step alone, and 80 unpacked elevation tiles are kept, not 40: a tilted view with a
low sun needs about 70, and with 40 each step pushed out what the next one needed.

| Thirteen quarter hours, a step a frame | Before | After |
| --- | --- | --- |
| Last step to its picture, the page as it opens (tilted; 4 drags) | 420–790 ms | 103–119 ms |
| Elevation requests a drag, the same page | 173–202, 113–140 of them cancelled | 0 |
| Last step to its picture, `terrain-analysis.mjs` (flat camera, `shade-drag`) | 203 ms | 102 ms |
| Frames without the layer, any phase of `terrain-analysis.mjs` | 0 | 0 |

A 512 px tile, the elevation already unpacked: shade 19.0 → 8.7 ms, elevation band 4.3 → 2.2, flat 7.9 → 5.8,
aspect 14.1 → 12.2, custom 11.0 → 9.2, slope 9.3 → 8.8. The pictures are the same: 104 tiles on real ground (every
kind but relief, eight sun times, 512 and 256 px) were compared byte for byte. Measured on a Mac with Chrome on
its GPU; not on a phone.

### Relief lens, 22 December 2026

`MapRelief` (toolkit `map/layers/relief.tsx`: fifteen views of bare ground computed in the terrain-analysis
worker from Mapterhorn tiles) over the whole map on `/dev/relief-lens` at Prince George, zoom 14.4, with
`scripts/map-loading/setups/relief-lens.mjs`. New layer, so no before run. Taken in a Linux container with
**software rendering**, so the frame times say little; presence is what counts. No frame missed the layer.

| Phase                       | Frames  | Without the layer | Worst frame |
| --------------------------- | ------- | ----------------- | ----------- |
| drag                        | 165     | 0                 | 55 ms       |
| zoom in / out               | 36 / 47 | 0 / 0             | 63 / 52 ms  |
| view → combined / hillshade | 22 / 25 | 0 / 0             | 70 / 83 ms  |
| light from the other side   | 17      | 0                 | 74 ms       |

The contrast was held (`hold:1`). With the automatic contrast a rest on much steeper or flatter ground also
recolours the tiles through the hand-off, without measuring them again.

### Field ski surroundings, 22 December 2026

`field-ski.mjs` with `SKI_3D=1` at 390 × 844 on `/explorer`, following the runs, lifts and
`ski-around-wood`. The same setup without the surroundings ran alternately on a busy machine.
Installed Chrome on the GPU (Apple Metal).

| Hill | Frames without | Frames with | Missing layer | Worst frame without / with |
| --- | --- | --- | ---: | --- |
| Hart | 243 | 244 | 0 | 60 / 52 ms |
| Revelstoke | 227, 228 | 238, 228 | 0 | 57, 59 / 51, 55 ms |

Each run had one frame over 50 ms, in the drag. The three gestures made at most one tile request.

On the iPhone 17 simulator a camera sweep had a median frame of 13 ms, with the 99th percentile at
36 to 38 ms with the surroundings and 29 ms without. One of three recordings had a 55 ms gap. Field's
memory footprint went from 506 to 630 MB after zooming in, against 511 to 543 MB with the earlier
elevation and no surroundings. With the tile address unreachable the hill, mountains, contours, signs
and names still drew. A physical iPhone and Android are unchecked.

### Field ski map memory, 21 December 2026

The 390 × 844 browser check used `field-ski.mjs` with `SKI_3D=1` after a
4.5 s wait for Explorer. It measures the shared tree and trail layers during
a drag and two zooms. Both runs had zero missing-layer frames, zero fully
empty gesture frames, zero long frames and zero requests to either
`tiles.mapterhorn.com` or `raw.githubusercontent.com` during the gestures.
The mid-drag images matched pixel for pixel on both hills.

| Hill | Frames before | Frames after | Trees with identical Metal upload bytes |
| --- | ---: | ---: | ---: |
| Hart | 373 | 368 | 24,800 |
| Revelstoke | 355 | 357 | 48,000 |

On the Mac mini's iPhone 17 simulator, Field Dev held two native MapLibre
views and two Metal layers on Revelstoke before releasing the covered map.
It then held one of each. During Free Ride, releasing the trail map took
the native map's texture count from 122 to zero in Field's process. The
ride runs separately in a web view. Returning restored a panned, rotated view.

In a whole-hill snapshot the terrain used 20 colour textures at 1024² and
20 at 512² with mipmaps. Closer in, it used 16 and 47 respectively. The
uncompressed RGBA data works out to about 133 and 148 MiB. These textures
were absent in 2D. The simulator reported zero allocated bytes for the
textures, so the size estimates cannot establish a physical iPhone peak.
The renderer's tile resolution, terrain settings and tree density are unchanged.

### Field native ski terrain and offline elevation, 20 December 2026

In Field Dev on the **iPhone 17 simulator**, both hills rendered local PMTiles
terrain, standing trees and the trail overlay on the same MapLibre Native view.
The camera follows the ground. Without this setting Hart went blank at close
zoom. An 85° turn with a half-level zoom over three seconds gave the following
results. A temporary probe combined the binding's partial and fully rendered
frame callbacks and measured intervals at receipt. It is removed from the app.

| Hill | Flat callbacks | Raised with trees | Largest gap in 3D |
| --- | ---: | ---: | ---: |
| Hart | 179 | 178 | 30 ms |
| Revelstoke | 180 | 178 | 38 ms |

This measures event delivery on one development simulator sweep. Check frame
pacing, memory, battery and sustained temperature on physical iPhones before
choosing a release renderer. On another offline Explorer area, the same bridge
raised the downloaded terrain. The edge of the limited hillshade coverage
was visible when tilting beyond the area.

Revelstoke's first planner run took 11.8 s from opening to route state on the
simulator. The game now looks up nearby traverse nodes in grid cells and finds
the boundary intersections once per grid row. A follow-up with assets cached
took 0.63 s. The two hill graphs matched in node and edge order for connection
distances of 0, 17, 45 and 80 m. Summit and base coordinates also matched.

**Browser comparison.** Generate Field's assets by starting Metro or running
an Expo export. Use the same 390 × 844 setup and layers as below. The current
`scripts/map-loading/setups/field-ski.mjs` serves the local elevation tiles
from the generated PMTiles files. Pass `SKI_HILL=hart` or `SKI_HILL=revelstoke`.
Add `SKI_3D=1` for the shared camera and GL JS trees. For imagery add
`SKI_SATELLITE=1 --layer ski-satellite --host services.arcgisonline.com`
with the environment variable before the measurement command.

Time to idle after drag, zoom in and zoom out, in milliseconds, in GL JS
on the MacBook. The baseline used the previous online DEM.

| Hill | Online flat | Bundled flat | Bundled 3D | 3D with satellite |
| --- | --- | --- | --- | --- |
| Hart | 65 / 112 / 197 | 33 / 153 / 127 | 261 / 376 / 307 | 168 / 379 / 315 |
| Revelstoke | 27 / 293 / 181 | 114 / 421 / 212 | 131 / 337 / 267 | 190 / 297 / 266 |

All runs retained a measured layer in every sampled frame with no page
errors. The mid-drag and zoom-out screenshots show the trails and the edge
of local relief when the camera moves outside the archive. No external DEM
or game package was requested during the new runs. Hart's satellite zoom-out
had one 87 ms long frame. Local coverage removes the network dependency for
elevation, though some gestures took longer to settle.

After making native 3D the iOS default, the same GL JS comparison kept the
measured layers visible in all 378 frames at Hart and 365 at Revelstoke.
Time to idle was 243 / 374 / 324 ms and 133 / 318 / 267 ms respectively.
Both runs made zero Mapterhorn requests during those gestures. These numbers
cover the shared style and assets. The iOS startup check separately requires
an elevation reading before tilting the camera, so an unreadable archive can
fall back to the local trail map.

### Field ski maps with online relief and names, 19 December 2026

Frozen Explorer in Chrome at 390 × 844, with the `field-ski.mjs` setup below.
For the new style also pass `--layer ski-hillshade --layer ski-names --layer ski-numbers --host tiles.openfreemap.org`.
Request counts in the last two columns include first load.

| Field style | Hill | Frames (drag / zoom in / zoom out) | Missing layer / all empty | Mapterhorn | OpenFreeMap |
| --- | --- | --- | --- | --- | --- |
| Local trails | Hart | 188 / 60 / 81 | 0 / 0 | 0 | 0 |
| With relief and names | Hart | 189 / 60 / 78 | 0 / 0 | 15 | 1 |
| Local trails | Revelstoke | 190 / 67 / 95 | 0 / 0 | 0 | 0 |
| With relief and names | Revelstoke | 188 / 76 / 79 | 0 / 0 | 23 | 1 |

During the three gestures Hart made 0 / 0 / 9 requests and Revelstoke made
5 / 7 / 6. Neither map requested ride files from GitHub. The mid-drag and
settled screenshots showed trails over relief. With both tile hosts blocked,
the local runs, lifts and selection remained visible through layer toggles
and camera moves. On the iPhone 17 simulator, checked switching hills, labels,
shading, selection, profiles and online and saved rides. The simulator also
opened the shared 3D map inside Field, returned a selected run to the native
map and reloaded Revelstoke after a simulated connection failure.

### Field ski maps, 17 December 2026

Field had no ski map before this change. The existing 3D website provides context
for the data requests. The two views use different scales and terrain.

| View | Hill | Frames (drag / zoom in / zoom out) | Frames missing a layer | Mapterhorn requests |
| --- | --- | --- | --- | --- |
| Web, 1400 × 900 | Hart | 214 / 75 / 109 | 0 | 8 / 2 / 5 |
| Web, 1400 × 900 | Revelstoke | 228 / 88 / 90 | 0 | 31 / 44 / 24 |
| Field style in Chrome, 390 × 844 | Hart | 187 / 59 / 75 | 0 | 0 / 0 / 0 |
| Field style in Chrome, 390 × 844 | Revelstoke | 191 / 59 / 80 | 0 | 0 / 0 / 0 |

Run the frozen Explorer with `SKI_HILL=hart` or `SKI_HILL=revelstoke` and
`--setup scripts/map-loading/setups/field-ski.mjs --width 390 --height 844 --layer ski-run --layer ski-lift --host tiles.mapterhorn.com --host raw.githubusercontent.com`.
The setup applies Field's local source, camera and paint to MapLibre GL JS.
Neither hill requested files from GitHub during the gestures. These measurements
cover the layer inputs in Chrome. Frame times on MapLibre Native need a device.

### Field online streets, 15 December 2026

Run the frozen Explorer with `scripts/map-loading/setups/field-streets.mjs` at
`-122.764593,53.909784`, zoom 12, 430 × 932, with `--host cartocdn --host openfreemap`.
The setup replaces the browser style with Field's online style and isolates road lines.
Set `FIELD_PREVIOUS=1` for the original web style or `FIELD_DARK=1` for dark streets.
Chromium with SwiftShader gave the following results for a drag, zoom in and zoom out.

| Style | Frames sampled | Frames missing the layer | Fully empty frames | Final empty share by gesture |
| --- | ---: | ---: | ---: | --- |
| CARTO light | 337 | 0 | 0 | 97.7%, 98.4%, 96.6% |
| OpenFreeMap Positron | 321 | 0 | 0 | 91.0%, 98.0%, 93.7% |
| OpenFreeMap Dark | 333 | 0 | 0 | 91.3%, 98.0%, 93.6% |

The high empty share reflects isolating thin lines. Resource timing showed 13 CARTO entries
on the original page. The replacements each started with seven CARTO entries from Explorer,
then added six OpenFreeMap entries in light and five in dark. No matching requests appeared
during the gestures. Browser resource timing can omit worker traffic. These checks cover
street visibility only. Verify labels, credits and controls on iOS independently.

### Mini map hiking loops, 15 December 2026

The BC Trailforks archive at Cranbrook Hill was measured in Chromium with
SwiftShader. A drag, zoom in and zoom out at zoom 14 before the preview
captured 240 / 64 / 82 frames. After planning a 3 km loop from the same
centre and fitting it, the three gestures captured 181 / 35 / 45 frames.
Both runs had zero missing-layer frames, zero entirely blank gesture frames
and zero CARTO requests during the gestures. These counts measure presence.
The cameras differ after fitting the loop, and software timings do not
represent device performance.

Run `measure.mjs` on `/mini-maps` with a local `PGMAPS_MINI_APP_ZIP`,
`--center -122.82108,53.88722 --zoom 14 --layer-prefix mini-app- --host cartocdn`.
Use `scripts/map-loading/setups/mini-apps.mjs` for the baseline and
`scripts/map-loading/setups/mini-loop.mjs` for the overlay.

Repeating the same 3 km preview before and after adding loop choices and
section exclusions recorded 236 / 44 / 64 and 164 / 24 / 36 frames for
drag, zoom in and zoom out. Both runs had zero missing-layer frames,
zero entirely empty gesture frames and zero CARTO requests during gestures.
The comparison bar changes the available map height. These SwiftShader
runs check rendering continuity only.

With the same 3 km target, the baseline recorded 200 / 49 / 76 frames
for drag, zoom in and zoom out. Requiring a stretch outside the first
suggestion with `PGMAPS_LOOP_VIA=-122.82962009310722,53.88391007948067`
recorded 235 / 50 / 71 frames, including the extra required-trail layer.
Both runs had zero missing-layer frames, zero entirely empty gesture
frames and zero CARTO requests during gestures.

Repeating the required-trail run with `PGMAPS_LOOP_ADJUST=1` changed the
target from 3 to 4 km. The setup checked that the route geometry changed
and the required stretch remained selected before measuring. Drag, zoom
in and zoom out recorded 206 / 46 / 64 frames, again with no missing
layers, entirely empty gesture frames or CARTO requests during gestures.

With the trail list folded into a single row, the same adjusted route
recorded 215 / 37 / 94 frames. Neither run lost a layer, showed an empty
gesture frame or requested CARTO during a gesture. On the iPhone 17
simulator a pan and pinch in Field carried back to Explore with the same
Trailforks loop. Switching to the OSM package also kept its zoom in Field.

One search returns at most three choices. The plan retains its local graph
so switching routes, editing sections and undoing edits need no new tile
or location reads. Taps select the nearest eligible section within
18 screen points, capped at 70 m. An orange line previews the stretch
between junctions or name changes. **Include trail** requires every edge
in that stretch before ranking routes and shows it in teal. **Exclude
section** blocks a stretch on the suggested route in both directions and
marks it with a dashed red line. A new start mode or set of hiking layers
resets the plan. Changing distance or time keeps the graph, initial
location and edit history. The prior preview remains visible until the
target settles for 220 ms. If nothing matches, the choices remain visible
and the next target change retries automatically. Undo changes trail
choices at the current target.

The button reads local vector tiles at zoom 13 clamped to the archive,
up to 5 × 5 tiles, 2 MiB per decoded tile and 8 MiB total, 12,000 features
and 60,000 vertices. The initial target's tiles load first, followed by
the rest of the window for the maximum target. If the outer tiles exceed
the budget the original window is used for this plan. The graph
considers up to 12 nearby starts within
250 m. Unclipped trail ends can join a line within 4 m. It limits endpoint
search work to 600,000 grid and candidate checks and route exploration to
48,000 visits and 100 edges per path. The first three suggestions come
from distinct circuits within 30% of the requested distance. A shared
approach can account for up to 30% of the total walk. Each preview uses
the same local path across pans, zooms and changes of rating palette.
The calculation uses the package snapshot. It cannot verify trail access,
determine whether a junction is grade-separated or guarantee that a
suitable circuit will be found.

### Mini map ZIPs, 14 December 2026

`/mini-maps` reads the vector tiles in a validated PGMaps ZIP from the local
file or browser copy. One MapLibre source serves all its layers. The legend
changes each layer's visibility and keeps the source in place. A map that
starts below the first tile zoom tells the reader to zoom in.

The browser checks each compressed and decoded tile or directory against
`MAX_BLOCK_BYTES` (16 MiB) and each directory against `MAX_DIRECTORY_ENTRIES`
(65,536) in `src/lib/mapApps/trailTiles.ts`. The 200 MiB ZIP limit
(`MAX_MINI_APP_BYTES`) applies to the download stream as well as a picked file.
The browser saves each ZIP and a short listing locally. Home and search
read those listings without opening the ZIPs. Streets and imagery still
use the online providers. Older `/mini-apps` links retain the package URL.

Indexed ZIPs pair the tiles with a feature list validated on open. The browser
materializes that list on the first search or table request and keeps it for
the session with that map. `miniMapIndex.ts` limits the list to 40 MiB
(`maxIndexBytes`), 250,000 features and 4,096 characters per row
(`maxIndexLine`). Only 60 matches (`pageSize`) appear at a time in the
search palette. A nonempty map search includes hidden layers. Choosing a
result reveals the layer, fits the stored bounds and highlights its tile ID.
Line labels share their source and colours with the lines. They start at zoom 12.5
for layers with hiking data or a difficulty palette, and 12 elsewhere.
The table and search do not require any feature to be on screen.

This page had no earlier tile layer. The baseline used the first working
viewer and the second run used the final legend, zoom notice and feature
details. Both used the BC Trails open package, 1,100 × 760, Chromium with
SwiftShader. Set `PGMAPS_MINI_APP_ZIP` to that file, then run the measurement
with `--setup scripts/map-loading/setups/mini-apps.mjs --layer-prefix mini-app-
--center -123.9,49.65 --zoom 9 --host cartocdn.com --host pgmini`.
Without that variable the setup opens the small test map near Prince George.

| Gesture | Frames before / after | Missing layer frames | Requests during isolated gestures | Peak extra empty share before / after |
| --- | --- | --- | --- | --- |
| Drag | 293 / 275 | 0 / 0 | 0 / 0 | 1.4% / 1.4% |
| Zoom in | 66 / 64 | 0 / 0 | 0 / 0 | 0% / 0% |
| Zoom out | 69 / 83 | 0 / 0 | 0 / 0 | 1.5% / 1.5% |

The captures show trail lines mid-drag and at every stop. Only 1–4% of
each settled view has linework, too little for the sampler's automatic
empty-frame test. Raster timing on SwiftShader does not predict phone speed.

The indexed runs also tracked `--layer-prefix mini-label-`. The setup
collapses the legend so longer layer lists do not intercept the drag.
The open ZIP used the same camera as above. The local review ZIP used
`--center -122.954,50.110 --zoom 13` to show labelled trails in Whistler.
Both runs recorded zero missing layer frames and zero requests to either
monitored host during isolated gestures.

| ZIP | Drag / zoom in / zoom out frames | Peak extra empty share in that order |
| --- | --- | --- |
| Indexed open | 164 / 28 / 38 | 1.5% / 0.1% / 1.5% |
| Indexed local review | 171 / 27 / 33 | 0% / 1.8% / 9.8% |

In the Whistler captures, coloured labels followed dashed and solid lines
mid-drag and after zooming in. The zoom out crossed below the label threshold
and reached settled coverage 362 ms after the gesture.

The local review ZIP with start checks and purple access roads used
`--center -117.879,49.181 --zoom 14` in a 1100 × 760 SwiftShader viewport.
The first two runs compare a shared highlight ID with a distinct ID per
source layer. Switching from a line to a point and back previously reused
incompatible paint bindings. The third run adds embedded trail details.
Every run kept the layer present in every frame and made zero requests to
the monitored hosts during isolated gestures. Weather loads on selection.

| Run | Drag / zoom in / zoom out frames | Peak extra empty share in that order |
| --- | --- | --- |
| Before | 311 / 88 / 102 | 0.2% / 0.7% / 0.7% |
| Per-layer highlights | 275 / 52 / 86 | 0.2% / 0.6% / 0.7% |
| With trail details | 300 / 86 / 109 | 0.3% / 0.6% / 0.7% |

The local review package at `--center -122.839,53.897 --zoom 13` (1100 × 760,
SwiftShader, `--layer-prefix mini-app-`) kept every layer present while panning
and zooming before and after adding hiking effort colours. The recorded
direction determines both line and label colour. The map applies new ratings
by tile feature ID without replacing the source. Both runs made zero requests
to the monitored hosts during isolated gestures. An elevation lookup runs only
on selecting a trail with missing data. It samples up to 100 points and rejects
fragments more than 5% off the stored length.

| Run | Drag / zoom in / zoom out frames | Peak extra empty share in that order |
| --- | --- | --- |
| Source colours | 268 / 69 / 80 | 5.1% / 1.7% / 12.3% |
| With hiking estimates | 207 / 42 / 76 | 5.2% / 1.7% / 12.9% |

The same route compared the local review ZIP with and without embedded
Copernicus profiles. Both kept the trail layer present on every frame.
The isolated gestures made zero requests to CARTO, the package host and
Open-Meteo. The terrain edition styles `hike_m2` from each local vector
tile, including at first paint. Both a direct tap and search opened the
same Trout profile with the browser offline. The build samples every 30 m
or closer and stores at most 101 heights per continuous line. See the
[builder guide](../scripts/mini-maps/BC-Trails.md) for sampling and limits.

| Local review ZIP | Drag / zoom in / zoom out frames | Peak extra empty share in that order |
| --- | --- | --- |
| On selection | 249 / 66 / 80 | 5.1% / 1.5% / 12.2% |
| Embedded terrain | 239 / 48 / 63 | 5.3% / 1.6% / 12.7% |

The private BC Offline Maps comparison used `--center -122.8314,53.8942
--zoom 13`, 1100 × 760, SwiftShader and `--layer-prefix mini-app-`.
Both ZIPs kept the layer present throughout, with no completely empty
gesture frame and no requests to the monitored `.pmtiles` host.
The new ZIP keeps close government alternatives in a separate layer.
The offline browser opened the Trout, Molli Malarkey and Connaught Hill
profiles using the local index and tiles.

| BC Trails ZIP | Drag / zoom in / zoom out frames | Peak extra empty share in that order |
| --- | --- | --- |
| Local review with terrain | 276 / 68 / 75 | 1.5% / 0% / 12.8% |
| Offline Maps | 197 / 53 / 66 | 2.0% / 0.4% / 12.5% |
| Trailforks only | 277 / 73 / 90 | 0% / 0% / 3.6% |
| OSM sample, paths and tracks | 297 / 70 / 86 | 1.1% / 0.1% / 6.8% |
| BC-wide OSM paths and bridleways | 326 / 77 / 98 | 0.2% / 0.1% / 4.4% |

The single-source packages used the same camera and gestures as Offline Maps.
All kept the layer present, with no empty gesture frames or requests to the
monitored PMTiles host. The BC-wide edition starts with cycleways hidden.
An offline switch between Trailforks and the BC-wide edition kept the centre
and zoom at Cranbrook Hill. Both opened local profiles without elevation requests.

The same Trailforks run compared the constant 2.5 px stroke with source ratings
and zoom-dependent styling. In drag, zoom in and zoom out order, the baseline
had 201 / 60 / 94 frames and the update had 202 / 59 / 66. Neither lost a layer
or had a wholly blank gesture frame. Both had zero isolated gesture requests to
CARTO, pgmini, PMTiles or Open-Meteo. Peak extra empty share was 0.1 / 0 / 3.7%
before and 0.1 / 0 / 2.5% after. These are sparse trails. The drag can end
between trails, so the zoom-in sample alone cannot establish coverage.

Rated and terrain strokes interpolate through 0.65, 0.9, 1.35, 1.9 and 2.3 px
at zooms 5, 9, 12, 15 and 18. Opacity rises from 65% at zoom 5 through 90%
at zoom 10 to full opacity at zoom 12. A black source line has a light edge.
The selection is 3 px wider than a trail. Choosing **Hiking estimates** from **Trail colours**
updates the paint and legend in place, keeping the same local vector source.

### Mini map selection and parking, 14 December 2026

BC Trails, Trailforks edition, zoom 13 at Cranbrook Hill. The isolated drag,
zoom in and zoom out captured 203 / 60 / 94 frames before and 189 / 76 / 78
with the parking symbols and new selection layers. Both runs kept the layer
on every frame, with zero entirely blank gesture frames and zero requests
during those gestures to CARTO, pgmini, PMTiles or Open-Meteo. Peak extra
empty share was 0.2 / 0 / 2.5% before and 0.1 / 0 / 2.7% after. These
software-rendered runs measure presence, not hardware frame rates.

The selection outlines use the existing source and feature ID. On selection,
`readTrailTrace` reads the original local tile and up to four parents, stopping
at the first usable path. `trailTrace` accepts a single continuous line with
2 to 100,000 vertices within 5% of mapped length. A missing trace leaves the
profile and line highlight available. Scrubbing changes only the marker by
interpolating cumulative distance. A touch drag across Bears made no network
requests. Parking symbols appear from zoom 10 and keep their own local image
when line labels are hidden.

Field builds an outline only for layers with a black rating. An absent
outline previously left a null item in the layer array. MapLibre Native’s
React wrapper tried to clone it and stopped rendering. A local component
check using the installed MapLibre 11.5.2 clone helper failed for all seven
BC packages before the fix and passed for all seven afterwards. That check
uses a stand-in for the native map view.

The separate browser check at the same centre and zoom captured 189 / 76 / 95
frames before and 203 / 74 / 95 after for drag, zoom in and zoom out.
Both runs had zero missing layers, entirely blank gesture frames or gesture
requests to CARTO, pgmini, PMTiles and Open-Meteo. Peak extra empty share
was 0.1 / 0 / 2.7% in both runs.

### Mini-app basemaps, 12 December 2026

Explorer at 390 × 844, Prince George, zoom 12, live imagery. The baseline used
the original satellite tile source directly. The second run selected Satellite
through the shared menu. Use `scripts/map-loading/setups/mini-basemap.mjs` with
`--layer mini-basemap --layer mini-basemap-handoff --host services.arcgisonline.com`
and set `PGMAPS_BASEMAP_BASELINE=1` only for the baseline.

| Interaction | Frames before / after | Requests before / after | Peak extra empty share before / after | Filled after gesture, ms before / after |
| --- | --- | --- | --- | --- |
| Drag | 188 / 186 | 7 / 7 | 2% / 2% | 0 / 0 |
| Zoom in | 60 / 60 | 13 / 15 | 0% / 0% | 0 / 0 |
| Zoom out | 95 / 94 | 15 / 15 | 8.2% / 8.2% | 37 / 52 |

Both runs had zero absent or wholly empty gesture frames, zero long frames and
zero final empty share. Mid-drag and settled captures showed continuous imagery.
The second run used two extra zoom-in requests and filled 15 ms later on zoom-out.
These are single browser runs. The simulator checks cover interaction and appearance.

### Trip planner (`/dev/trip-planner`), 23 December 2026

A new page, so there is no before. Chromium with software rendering (`--executable`: presence and
requests only, no frame timings) in a cloud container, over the finished trip at zoom 5.8, with
`scripts/map-loading/setups/trip-planner.mjs`. Burn scars are DataBC's WMS drawn in the page's own
style (`SLD_BODY`), where most of the view has no fire and is rightly empty; temperature is a MSC
GeoMet forecast. Both are `useMapLayerHandoff` with `MapRasterHandoff`, and the last row of each
changes the tile URL. No sampled frame lost the layer or went fully empty.

| Layer | Interaction | Frames | Requests (during) | Peak extra empty share | Filled after gesture, ms |
| --- | --- | --- | --- | --- | --- |
| Burn scars | Drag | 220 | 6 (6) | 0.7% | 0 |
| | Zoom in | 98 | 23 (19) | 3% | 0 |
| | Zoom out | 102 | 7 (7) | 4% | 0 |
| | Other years | 11 | 9 (9) | 3.1% | 409 |
| Temperature | Drag | 189 | 6 (6) | 4.5% | 0 |
| | Zoom in | 44 | 10 (10) | 0% | 0 |
| | Zoom out | 58 | 16 (16) | 29.3% | 836 |
| | Next hours | 20 | 27 (27) | 0% | 0 |

### Weather radar (`/dev/weather`), 14 December 2026

A new page, so there is no before. Chromium with software rendering (`--executable`: presence
and requests only, no frame timings) in a cloud container, live MSC GeoMet, BC at zoom 4.6. Use
`scripts/map-loading/setups/weather-radar.mjs` with
`--layer weather-radar --layer weather-radar-handoff --host geo.weather.gc.ca`. The radar is a
hand-off with a note (`MapRasterHandoff`): a time step or a change of colour table is a new tile
URL. A wxtools or uploaded palette is drawn through `pgmaps-wxradar://` (`addProtocol`), which
fetches the tile in a bin-encoded style (`SLD_BODY`) and recolours it on the page.

| Interaction | Frames | Requests | Peak extra empty share | Filled after gesture, ms |
| --- | --- | --- | --- | --- |
| Drag | 1 | 0 | 0% | 0 |
| Zoom in | 49 | 10 | 3.6% | 0 |
| Zoom out | 55 | 12 | 0.2% | 0 |
| Previous frame (×3) | 13–16 | 9 each | 0–0.2% | 0 |
| ECCC colours → Ben's BR | 15 | 9 | 0.6% | 0 |
| Ben's BR → AWIPS | 6 | 0 | 0% | 0 |

No frame was without the layer and no gesture frame was wholly empty. The first palette fetches
the bin-encoded tiles while GeoMet's own colours stay up; any later palette recolours the
decoded tiles it keeps (`RADAR_BINS_KEPT`: 64 then, 96 now) and asks GeoMet for nothing. The drag phase
ended before the page had finished settling, so it measured one frame. Frame timings wait for a
GPU run.

**The timeline's neighbouring frames, warmed** (the same day, same setup). Once the map is still,
the page loads the tiles of the frame after and the frame before for the view on show (the
toolkit's `useTilePrefetch`; the palette's own reader, `warmRadarTile`, for `pgmaps-wxradar://`).
The first build missed every time: it wrote `{bbox-epsg-3857}` to 3 decimals, MapLibre writes full
precision, so no prefetched URL was ever asked for again. `tileBbox3857` now matches MapLibre's
string exactly, and a test pins one read off a real request.

| Step | Map idle after the step, before | After |
| --- | --- | --- |
| Previous frame 1 | 525 ms | 42 ms |
| Previous frame 2 | 7,923 ms | 30 ms |
| Previous frame 3 (a wxtools palette) | 3,058 ms | 45 ms |

36 of the run's tile entries came from the cache (none before). The cost is about twice the GeoMet
tile requests (166 entries against 82): each still view also loads two frames it may not show.

**A NEXRAD site's scan** (`scripts/map-loading/setups/weather-nexrad.mjs` with
`--center -122.5,48.2 --zoom 6.3 --journey none --layer weather-nexrad --host unidata-nexrad-level3`).
One image (`MapImageLayer`), its codes decoded and gridded in a worker and coloured on the page.
Over three runs, a change of product (velocity, then CC), two timeline steps and a change of site
left no frame without the layer, at one or two bucket requests each (the day's listing and the
file). Changing to CC left 4.7% of the view newly empty for about 0.1 s: CC covers less ground than
velocity, so it is the picture changing, not a blank.

**Measured again when merged to main, 18 December 2026** (real Chrome, MapLibre 6, live hosts, the
same two setups). No frame was without the radar or the NEXRAD scan, and no gesture frame was wholly
empty. The map was idle 13–17 ms after each previous-frame step, so `tileBbox3857` still writes the
URL MapLibre 6 asks for. One long frame (172 ms) came with the first wxtools palette. CC's 5.3% of
newly empty view lasted 71 ms.

### Brazil's transmission lines (`/dev/brazil-infrastructure`), 23 December 2026

A new layer, so there is no before. Playwright's Chromium with software rendering, São Paulo at zoom 7, with
`scripts/map-loading/setups/brazil-infrastructure.mjs` and `--host /data/brazil-infrastructure/`: presence and
requests count, frame timings do not. The lines are one GeoJSON source of 2,370 lines. A half-hour changes only the
feature state of the lines whose flow changed, and flow or voltage only the paint. The dashes that travel along the
lines never let the map go idle, which the script waits for, so it was measured with reduced motion.

| Interaction | Frames | Frames without the lines | Requests | Peak extra empty share |
| --- | --- | --- | --- | --- |
| Drag | 169 | 0 | 0 | 0.2% |
| Zoom in | 31 | 0 | 0 | 0% |
| Zoom out | 47 | 0 | 0 | 2.4% |
| Next half-hour | 2 | 0 | 0 | 0% |
| Play (4 s) | 11 | 0 | 0 | 0% |
| Flow → voltage | 7 | 0 | 0 | 0% |

With the dashes running, a five-second move out from zoom 7 to 6 drew the lines at each of the 3 frames checked (13
drawn in software). Frame times on a real GPU are still to be measured.

### Brazil's day and night (`/dev/brazil-infrastructure?view=story`), 23 December 2026

A new layer, so there is no before. Software rendering again, with `scripts/map-loading/setups/brazil-story.mjs`:
presence and requests count, frame timings do not. The layer is one 70 × 70 canvas worked out in the browser and
repainted in place when the clock moves, so it asks for nothing. It covers South America and not the whole world, so
moving out shows its edge.

| Interaction | Frames | Frames without the layer | Requests |
| --- | --- | --- | --- |
| Drag | 184 | 0 | 0 |
| Zoom in | 31 | 0 | 0 |
| Zoom out | 44 | 0 | 0 |
| Next scene (camera and clock) | 12 | 0 | 0 |
| Last half-hour | 3 | 0 | 0 |

### Brazil's fires (`/dev/brazil-infrastructure`), 24 December 2026

A new layer, so there is no before. Software rendering, Maranhão at zoom 8.5, with
`scripts/map-loading/setups/brazil-fires.mjs`, `--host /data/brazil-infrastructure/` and reduced motion: presence and
requests count, frame timings do not. The fires are one file of 3,700 points, fetched once the map nears zoom 5; a
filter on zoom brings more of them on, so moving asks for nothing. The glow along the lines is worked out in the browser
from the lines already loaded. The setup folds the legend, which the drag would otherwise start on. The one request below is the distributors' circuits,
which load as the map nears zoom 10.

| Interaction | Frames | Frames without the fires | Requests | Peak extra empty share |
| --- | --- | --- | --- | --- |
| Drag | 225 | 0 | 0 | 0.4% |
| Zoom in | 36 | 0 | 1 | 0% |
| Zoom out | 57 | 0 | 0 | 0.1% |
| Previous half-hour | 2 | 0 | 0 | 0% |

### Weather forecast rasters (`/dev/weather`), 19 December 2026

A new layer, so there is no before. Real Chrome on the GPU, MapLibre 6, live MSC GeoMet, BC at zoom 4.6, with
`scripts/map-loading/setups/weather-forecast.mjs` and
`--layer weather-forecast --layer weather-forecast-handoff --host geo.weather.gc.ca`. The Forecast group's
field is one GeoMet model raster (`src/lib/weather/forecastLayers.ts`, `docs/weather-forecast-layers.md`) through
the shared hand-off (`MapRasterHandoff`, keyed by field, model and hour), with the next hour warmed by
`useTilePrefetch` once the map is still. A change of field or model keeps the last hour on show while the new
layer's hours are read from its capabilities, then hands off.

| Interaction | Frames | Requests (during) | Map idle after, ms | Peak extra empty share | Filled after gesture, ms |
| --- | --- | --- | --- | --- | --- |
| Drag | 1 | 0 | 4 | 0% | 0 |
| Zoom in | 75 | 28 (9) | 1,191 | 0.4% | 0 |
| Zoom out | 100 | 30 (11) | 783 | 16.8% | 770 |
| Next hour (×2) | 6 | 18 (9) each | 11, 13 | 0% | 0 |
| HRDPS → RDPS | 11 | 20 (2) | 1,356 | 14.9% | 1,460 |
| RDPS → GDPS | 13 | 16 (2) | 20 | 0% | 0 |
| Temperature → wind speed (GDPS) | 14 | 20 (2) | 5 | 0% | 0 |

No frame was without the layer and no gesture frame was wholly empty. Zooming out ends with 14.9% of
the view empty: the HRDPS grid's edge (2.5 km, continental domain), whose tiles are transparent beyond
it. The ground the zoom revealed inside the domain (up to 16.8% more) filled 770 ms after release. The
14.9% under the change to RDPS is the same edge, there until RDPS, whose domain covers the view, hands
off: the model's coverage, not a blank. Each hour step found its tiles warm (idle in 11–13 ms); its 18 requests are the hour after, warmed
in turn. Three frames of 51–55 ms, one in a step, one in a change of model and one in a change of
field. The drag phase measured one frame, as on the radar. A second run gave the same: no frame
without the layer, steps idle in 7–17 ms with no request during them, the change to RDPS filled in
1,544 ms.

### Earlier measurements

Real Chrome, Metal GPU, live hosts, 19 November 2026. Before is main at fc5abf3f.

| Layer                                                                                 | Pattern                                                                                                                                                                                                                                         | Before                                                                                                                                                             | After                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canopy height (road designer)                                                         | Tiles through `pgmaps-chm://`                                                                                                                                                                                                                   | Gone on 178 of 179 frames of a 2 s drag, back 1.5 s after                                                                                                          | Never gone; first read 0.5 s into the drag; 15 → about 55 requests for the journey, each one block                                                                                                                                                                                                                                                                                                                                                                                                             |
| Sentinel-2 (road designer)                                                            | View window                                                                                                                                                                                                                                     | Source missing on 2,595 of 3,189 frames; 3 searches                                                                                                                | 0 of 1,322; 1 search; 42 → 36 reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Wayback release change                                                                | Hand-off                                                                                                                                                                                                                                        | Imagery gone 270–360 ms over 6 changes, 3.2–3.8 s on a slow link                                                                                                   | Never gone, same requests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| NRCan and regional relief on Map ↔ Satellite                                          | `moveLayer`                                                                                                                                                                                                                                     | Nothing drawn 0.6 s; 16 tiles asked for again                                                                                                                      | Never gone; no requests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| CCISS / portal blocks                                                                 | Blocks during the gesture                                                                                                                                                                                                                       | 52% of new ground drawn at release                                                                                                                                 | 97–100%; no long frames; a fast zoom-out 14 → 28 requests                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| CCISS original tiles, period change                                                   | Hand-off + note                                                                                                                                                                                                                                 | Layer removed for the availability check and the reload                                                                                                            | 0 frames without it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Outdoors planner cutblocks, forest roads, sightlines (21 November)                    | View window over the read                                                                                                                                                                                                                       | First read 3.1 s into the drag, after it stopped; up to 18% (cutblocks) and 27% (sightlines) more of the view empty mid-drag                                       | First read 0.6 s into the drag; 2–6% more empty mid-drag; 4 reads a 3 s drag; never gone                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Outdoors planner rail, hunt zones, lake charts (21 November)                          | View window over the read                                                                                                                                                                                                                       | Not measured before (same reader as above)                                                                                                                         | Never gone; 4 reads a 3 s drag, none on a zoom-in inside the window                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Outdoors planner dated imagery, date change (21 November)                             | Hand-off + note, the shared imagery timeline                                                                                                                                                                                                    | Gone on every frame of each of 4 day changes (a remount per day)                                                                                                   | 0 frames without it, Wayback and NASA feeds; the road designer's Wayback on the same code 0 of 37                                                                                                                                                                                                                                                                                                                                                                                                              |
| Sentinel-2 scenes as tiles (21 November)                                              | Tiles through `pgmaps-s2` (`addProtocol`), read and warped in a worker                                                                                                                                                                          | Read on the page's thread: 7–11 long frames a date step, worst 311 ms                                                                                              | 0 of 106 frames without it; at most one long frame (68 ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Illustrated map live hatch (26 November)                                              | Tiles through `pgmaps-hatch` (`addProtocol`, the toolkit's `MapHatchLayer`), drawn in a worker                                                                                                                                                  | New layer (the fill-pattern tile it supersedes repeats one image)                                                                                                  | 0 frames without it over a drag, zoom in, zoom out and a style change; 0.9% of the view waiting mid-drag, 9.6% on a fast zoom-out (MapLibre fetches no parents), filled 0.4 s after; a style change is one 63 ms frame once the workshop stopped building its hidden SVG (2.6 s before). Software rendering in a Linux container (`--executable`)                                                                                                                                                              |
| Illustrated live map with its highways, places, names and illustrations (30 November) | Lines from the drawing's roads; the drawing's markup as markers scaled by CSS variables on zoom, taking no pointer                                                                                                                              | Main timed out finding the map on 4 of 5 cold starts in the container; in the run that finished the hatch had not drawn                                            | Hatch present on all 173 frames of the drag and on every frame of the zoom in, zoom out and style change, with the map filling the page as a map page (`MapSectionLayout`); worst frame 84 ms; opening the view blocks for at most 0.97 s (2.4 s before: the land's lake holes took 1.6 s to nest). Headless Chromium, software rendering, 1400 × 900                                                                                                                                                          |
| Illustrated live hatch past its field zoom (3 December)                               | Tiles past the last field zoom drawn at their own zoom (`fieldZoom`, raster `maxzoom` 20) instead of MapLibre stretching the zoom 13 tiles                                                                                                      | At zoom 12.5 by Fraser Canyon: on every frame; at most 1.6% of the view waiting mid-drag, 0.8% on the zoom-out and nothing on the style change, all filled at once | On every frame, no frame all empty. At zoom 6, unchanged (1.4% waiting on the zoom-out, filled at once). At zoom 12.5: 4.9% waiting mid-drag; the zoom-out left 19.6% waiting, filled 5.0 s after, and the patch style change 28.1%, filled 4.0 s after, because each zoom past 13 is drawn afresh (a patch tile about 0.3 s) where the stretched tiles were reused. The strokes are sharp at every zoom where they used to blur and show tile edges. Software rendering in a Linux container (`--executable`) |
| Illustrated live hatch, faster tiles (3 December)                                     | Patch tiles past the field zoom share their field-zoom tile's strokes (`fieldStrokesForTile`), up to three hatch workers (`hatchWorkerCount`), a per-segment stroke raster with the same pixels, and `patch-hatch-v2` (joins and touching ends) | At zoom 12.5: the zoom-out left 19.6% waiting, filled 5.0 s after; the patch style change 28.1%, filled 4.0 s after                                                | On every frame, no frame all empty. The zoom-out left 18.9% waiting, filled 1.1 s after; the style change 28.7%, filled 1.9 s after. A 1024-pixel patch tile: 0.69 s at zoom 13, 0.16 s at 15, 0.07 s at 17 (was 1.3, 0.62, 0.49 s). Software rendering in a Linux container (`--executable`)                                                                                                                                                                                                                  |
| Illustrated live map, ground under the hatch (3 December)                             | Terrarium hill shading through `MapTerrain reliefOnly`, registered in the map's layer order between the paper and the hatch, masked by two complement fills; an SDF grain as a `fill-pattern`                                                   | New layer                                                                                                                                                          | On every frame of a drag, a zoom in, a zoom out and a style change, no frame all empty; Terrarium requests start during each gesture (the first after 0.25–0.6 s). The hatch stays on every frame with the ground on. Software rendering in a Linux container (`--executable`)                                                                                                                                                                                                                                 |
| Illustrated live map, hatch and woods that grow (24 December)                         | Tiles of marks drawn on the GPU between two zooms (`MapGrowingInkLayer`), made in workers; a missing one stood in for by its ancestor or children                                                                                               | Tiles redrawn at each zoom, zoom 11.5: the zoom-out left 21.6% waiting, filled 1.2 s after; the style change 12.6%, 0.7 s                                          | On every frame, none all empty, nothing waiting when a gesture ended; at most 7.9% (zoom in) and 6.7% (zoom out) for a moment. `measure.mjs` now hides other custom WebGL layers too when it isolates one. Software rendering in a Linux container (`--executable`)                                                                                                                                                                                                                                            |
| Block planner old forest, year change (24 November)                                   | One source per drawing, kept up while the worker draws the next; legend note after `HANDOFF_NOTE_DELAY_MS`                                                                                                                                      | New layer                                                                                                                                                          | 0 frames without it over three year changes (8 frames each); stubbed DataBC, software rendering in a Linux container (`--executable`), so frame timings are not comparable                                                                                                                                                                                                                                                                                                                                     |
| Visual quality road view, Distant trees (26 November)                                 | Keep the core forest layers mounted while the optional 8 km band loads                                                                                                                                                                          | One frame without trees in each of two toggles, with trees returning 60–85 ms later                                                                                | Core trees present in all 10 sampled render frames on an Apple M4 Pro. The toggle made 9 elevation and 6 inventory requests. The immediate revisit used cached data.                                                                                                                                                                                                                                                                                                                                           |
| Worldgen and Nanite road views, 1 km drive (26 November)                              | Stream tree tiles over a retained coarse canopy                                                                                                                                                                                                 | The workers received a replacement scene after the camera moved 200 m                                                                                              | Both engines retained one terrain generation on each route with a tree message deliberately held. All 730 sampled frames retained visible content on the hill and across the valley. See the [tree streaming measurements](forestry-tree-streaming.md#results-on-the-apple-m4-pro).                                                                                                                                                                                                                            |
| SmartImposter road view, 1 km drive (4 December)                                      | Stream tree tiles over a retained coarse forest, denser along the route                                                                                                                                                                         | Worldgen retained one terrain generation and visible content in all 900 samples across the same drives                                                             | SmartImposter kept one terrain generation per route and visible content in all 896 samples. The roadside fallback drew while the tile was held. See the [SmartImposter measurements](forestry-tree-streaming.md#smartimposter-measurements-on-4-december-2026).                                                                                                                                                                                                                                                |
| Layer gallery, DataBC WMS on the road plan (7 December)                               | Tiles (`BBOX={bbox-epsg-3857}`), style change by hand-off (`GalleryMapLayers`)                                                                                                                                                                  | New layer                                                                                                                                                          | VRI at zoom 13: 0 frames without it over a drag, zoom in, zoom out and two style changes; first tile read 0.3–0.5 s into each gesture, 4 reads over a 8 s drag; no frame all empty, no extra empty share on a style change. BEC outlines → zones reads as 3 empty frames only because the outline style is transparent inside; the layer was never gone. Headless Chromium, software rendering (`--executable`). Measured again the same day with the style changed from the layer's row in the Layers list: 0 frames without it in all five phases, none all empty                                                                                                |
| Layer gallery, DataBC WMS on the visual quality plan (7 December)                      | The same `GalleryMapLayers` tiles and hand-off, under the plan's first label, added and styled from the plan's Layers pane (`scripts/map-loading/setups/visuals-gallery.mjs`) | New map | VRI at zoom 13: 0 frames without it over a drag, zoom in, zoom out and two style changes, none all empty; first tile read 0.2–0.5 s into each gesture (3.4 s into the drag, which begins in a view already read), 4 reads over a 6.4 s drag. The view reads empty after the zoom-out because VRI draws only from zoom 12, as on the road plan |
| Layer gallery, water rights licences on the road plan (7 December) | The same tiles and hand-off, read through the retry protocol (`pgmaps-wms-retry://`, `wmsRetry.ts`) because DataBC serves the layer from only some of its servers (`scripts/map-loading/setups/road-gallery-water.mjs`) | New layer | At zoom 13: 0 frames without it over a drag, zoom in, zoom out and two style changes (status, local waterworks), none all empty; first tile read 0.2–0.5 s into each gesture, 2 reads over a 4.6 s drag. The view reads nearly all empty because the layer is sparse points; the pictures show them drawn |
| Layer gallery, CCISS published suitability tiles on the road plan (7 December) | A `tiles` source from CCISS's own tile server, handed over when the species or the period changes (`TilesGalleryLayer`, `scripts/map-loading/setups/road-gallery-cciss.mjs`) | New layer | At zoom 9: 0 frames without it over a drag, zoom in, zoom out, a change of species and a change of period, none all empty; first tile read 0.2–0.5 s into each gesture, the view full again 49 ms after the zoom-out (peak extra empty share 0.19 at its edges while zooming out) and no extra empty share on either hand-off |
| Layer gallery on the block planner's map (7 December) | The same `GalleryMapLayers` tiles and hand-off, under the map's first label, added from the map's Layers pane (`scripts/map-loading/setups/planning-gallery.mjs`, which folds the legend so the drag starts on the map) | New map | VRI at zoom 13: 0 frames without it over a drag, zoom in, zoom out and two style changes, none all empty; first tile read 0.4–1 s into each gesture, 3 reads over a 4 s drag. The view reads empty after the zoom-out, and so through the two style changes that follow it, because VRI draws only from zoom 12 |
| Terrain rasters of your own on the road plan (10 December) | View window (`useRasterView`, `RasterViewLayer`): one picture of the file's own cells a window, coloured on the page's thread (`terrainRgba`, `bareEarthRgba`), from a bare earth picked on the computer (`scripts/map-loading/setups/road-terrain-data.mjs`, a 5 km, 1 m EPSG:3153 cut of an operating area's bare earth) | New layer. Coloured through the block sheet's `hillshadeRgba` and `slopeClassRgba`, a 6 million cell window took 1.6 s (relief), 1.4 s (hillshade), 0.8 s (slope), and the run's worst frames were 2.2–3.7 s | At zoom 15: 0 frames without it over a drag, zoom in, zoom out and three changes of look (slope, hillshade, relief), none all empty. Coloured in one pass (`bareEarthRgba`, pinned to the sheet's functions): 0.35 s, 0.20 s and 0.17 s for 6 million cells; worst frames 0.5–0.9 s. The zoom-out left 77% of the view waiting at its peak, filled 0.64 s after (the next window is read only past the last one's edge). Slope classes read 61% empty because ground under 20% is left clear. Headless Chromium, software rendering (`--executable`), so frame timings are rough |
| Explorer on mobile web (11 December) | Cluster layer with shared park and transit readers, Chromium at 390 × 844, drag then zoom in and out | 380 frames, none without the layer and none all empty. No data requests during gestures. | 378 frames (209, 77, 92), none without the layer and none all empty. Peak extra empty shares 0.004, 0 and 0.031. No new reads during gestures. Both runs loaded the restaurant file once, six ArcGIS requests and one BC data request. |
| Field census colours (11 December) | Browser proxy for the shared GeoJSON and fill expression on Explorer, Chromium at 390 × 844. Drag, zoom in and out, then switch measures five times. Use `scripts/map-loading/setups/mobile-area-colours.mjs` with `PGMAPS_AREA_BASELINE=1` for the original fixed paint. | 352 frames (186, 66, 94, 6), none without the layer or all empty. | 357 frames (188, 67, 89, 13), none without the layer or all empty. Peak extra empty shares were 0, 0.035, 0 and 0 in both runs. One initial census request per run, none during gestures or measure changes. The iOS simulator separately confirmed the visible change from residents to households. Browser frame counts do not measure native performance. |
| Field boundaries (13 December) | Chromium at 390 × 844 on Explorer. Repeat `mobile-area-colours.mjs` before and after sharing the measurement defaults. Exercise the new outline source separately with `mobile-boundaries.mjs`, layer `map-reference`, host `/census/`. | 341 frames over drag, zoom in, zoom out and five measure changes. No missing layer or all-empty frames. | 374 frames in the repeat and 331 in the outline run. No missing layer, all-empty frames or requests while panning or zooming. The explicit switch from dissemination areas to tracts made one request. The thin line leaves most pixels clear by design. Inspected mid-drag and settled images. These are browser proxies. |
| Field boundary order (13 December) | Repeat `mobile-boundaries.mjs` on Explorer in Chromium at 390 × 844. Insert points before the outlines and polygon to exercise late arrivals. | 351 frames over drag, zoom in, zoom out and the change to tracts. No missing or all-empty frames. | 346 frames. No missing or all-empty frames, one request for tracts and none during camera movement. The browser proxy checks the style order and isolates the line for measurement. Inspected mid-drag and settled images. On the iOS simulator, adding health authorities after the chapter loaded left the Prince George pin visible and tappable. |
| Field drought colours (12 December) | Chromium proxy on Explorer, 390 × 844, `scripts/map-loading/setups/mobile-drought.mjs`, local basin shapes and reports. Drag, zoom both ways and change the report five times on the same geometry. | 346 frames (188, 60, 84, 14) with the original palette and opacity. | 355 frames (185, 60, 95, 15) with the shared palette and opacity. Both runs had zero frames without the layer, zero fully empty frames and zero extra drought requests during those actions. This measures browser fill updates only. |
| Food Safety groups (12 December) | Chromium reference at 390 × 844, zoom 12, 457 records. Use `scripts/map-loading/setups/food-clusters.mjs` with `--no-isolate` because the web rings are SVG markers above the canvas. | 379 frames (207 drag, 77 zoom in, 95 zoom out). On the iOS simulator the rings disappeared on return from Field, leaving white circles with counts. | 369 frames (205, 70, 94). Both browser runs had zero frames missing the point layer and zero extra restaurant requests during gestures. Drag screenshots retained the SVG rings. Separately, switching between Field and Explore on iOS kept the coloured rings in both Violations and Hazard rating. |
| Food Safety in dark mode (12 December) | Same Chromium reference as above, with `PGMAPS_FOOD_DARK=1`. The web view is a control for the native styling change. SVG rings are checked in screenshots. | 390 frames (220, 77, 93). The phone rendered white centres on dark streets and the scale crossed a group near the legend. | 368 frames (204, 71, 93). Each run had zero frames missing the point layer and zero extra restaurant requests during gestures. On iOS, dark streets now have dark ring centres and light text. The scale sits beside the attribution button. Map content can still pass beneath these fixed controls when panning. |
| Field project chapters (11 December) | Chromium, 390 × 844, Explorer with `scripts/map-loading/setups/mobile-project-scene.mjs`. Drag, zoom in and out, then switch Northern B.C. chapter highlights five times. `PGMAPS_SCENE_BASELINE=1` uses the fixed layer paint. | 327 frames (187, 59, 75, 6), none missing or completely empty. Peak extra empty shares 0, 0.36, 0.018, 0. | 346 frames (187, 59, 77, 23), none missing or completely empty. Peak extra empty shares 0, 0.358, 0.021, 0. Each run fetched the package and the boundary once and made no requests during the gestures or switches. The iOS simulator separately showed chapter highlights, layer visibility and measure changes. Browser counts cover the shared styling only. |
| Field PDF (11 December) | Chromium at 390 × 844 with `scripts/map-loading/setups/field-sheet.mjs`. Compare a fixed image and the four-corner Field style using a synthetic grid. Drag, zoom in, zoom out. | 188, 60, 94 frames. Idle after 88, 136, 218 ms. | 187, 60, 76 frames. Idle after 125, 139, 136 ms. Both runs had zero missing or empty frames, extra empty area and gesture requests. The iOS simulator separately imported a registered map through Files, cropped the margins and displayed a simulated fix at the control point after restart. |
| Field project PDF (12 December) | Chromium at 390 × 844, synthetic grid in `field-sheet.mjs`. Compare the original image to `PGMAPS_SHEET_TILED=1` with four detail images over the overview. Drag, zoom in, zoom out. | 188, 60, 78 frames. Idle after 149, 137, 156 ms. | 188, 59, 76 frames. Idle after 155, 136, 142 ms. Both runs had zero missing or fully empty frames and zero extra empty area. All images are local. The iOS simulator opened and re-exported a 104 MiB test project with four tiled sheets and streets. |
| Field project GeoTIFF | Chromium at 1400 × 900. Synthetic overview in `field-sheet.mjs` before and after routing prepared GeoTIFF images through the same sheet style. Drag, zoom in, zoom out. | 187, 60, 76 frames. Idle after 81, 158, 138 ms. | 189, 59, 77 frames. Idle after 115, 124, 150 ms. No missing or completely empty frames, no additional empty area and zero requests on either run. Mid-drag and settled screenshots matched byte for byte. The Explorer browser test separately prepared, saved and reopened a small GeoTIFF. On an iPhone 17 simulator, a simulated fix at the centre of the test grid aligned with the crosshairs after importing greyscale EPSG 3005 and 4326 and RGB EPSG 3153 and 3857 images from Files. The WGS84 sheet reopened with the imported route after relaunch. |
| Large GeoTIFFs and elevation grids | Explorer with `field-sheet.mjs`, Chromium software rendering, 1400 × 900. Drag, zoom in, zoom out. | 244, 49, 64 frames. Idle after 46, 86, 83 ms. | 179, 46, 59 frames. Idle after 99, 27, 56 ms. Both runs had zero requests, missing frames, fully empty frames or extra empty area. Mid-drag screenshots matched, with slightly different final pan distances. Software timings do not measure device performance. The browser separately prepared a 2,560-square DEM, exported and reopened a project. See the [BC import checks](#field-raster-import-checks). |
| Field Index Lab (11 December) | Same viewport with `scripts/map-loading/setups/mobile-index.mjs`. Compare fixed paint and the score expression on the same census polygons, with five changes after the gestures. | 187, 60, 77, 6 frames. Peak extra empty shares 0, 0.112, 0.011, 0. | 189, 59, 94, 14 frames. Peak extra empty shares 0, 0.112, 0.009, 0. No missing or fully empty frames. Neither run requested data during gestures or weight changes. |
| Field Index Lab (20 December) | Repeated the 390 × 844 browser proxy with `mobile-index.mjs` passing colour values to the current score expression. Visually checked that weight edits repaint the polygons. | 185, 60, 76, 6 frames. Peak extra empty shares 0, 0.112, 0.011, 0. | 185, 59, 78, 13 frames. Peak extra empty shares 0, 0.112, 0.010, 0. Neither run had missing layers, fully empty frames or new requests during gestures and updates. |
| Prague chapter services (11 December) | Same viewport with `scripts/map-loading/setups/mobile-arcgis.mjs`. Shared adapter for a Prague raster service and a bounded building query. Compare fixed and original class colours. | 188, 60, 95 frames. Peak extra empty shares 0, 0.116, 0.175. Requests 6, 10, 27. | 188, 60, 93 frames. Peak extra empty shares 0, 0.119, 0.153. Requests 6, 17, 26. No missing or fully empty frames. Tile request counts vary with the host and cache. |
| Prague chapter gestures (20 December) | Repeated the 390 × 844 browser probe with the initial building query and then automatic refresh during pan and zoom. Both runs use original class colours. | Drag, zoom in and zoom out recorded 188, 59, 81 frames. Peak extra empty shares 0, 0.120, 0.175. Requests 6, 10, 26. | 190, 60, 96 frames. Peak extra empty shares 0.008, 0.119, 0.150. Requests 10, 16, 28. Nine feature requests including initial load, up from one. Neither run showed missing layers or fully empty frames. |

### Field raster import checks

On 21 December 2026, an iPhone 17 simulator running iOS 27.2 opened these real files through Files. The development build connected to Metro. The inputs were downloaded before import and the saved maps were local. This run did not emulate airplane mode. Rasterio/GDAL provided the reference values.

| Source | What Field saved | Checks |
| --- | --- | --- |
| [LidarBC 093B096](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093b/2024/dem/bc_093b096_xli1m_utm10_20240508_20240509.tif) · 397.8 MB, 13,553 × 11,243, 1 m Float32, EPSG 3157 | 2,248 × 1,865 grid at roughly 6.03 m and shaded image | The original has no overviews. All 121 cells checked on an 11 × 11 lattice matched the corresponding source cells. A tap at 52.955066, −122.893634 returned 859.34 m before and after relaunch. The gap at 52.988196, −122.946559 returned no data. |
| [Chilako orthophoto](https://imagery-uav-bc.s3.amazonaws.com/fraser/nechacko/2024/chilako_mud1/odm_orthophoto/odm_orthophoto.tif) · 189.2 MB, 7,868 × 8,539, RGBA, EPSG 32610 | 4.9 MB registered JPEG | Checked the fitted photo, the river and bridge after zooming and the grey border outside the flight footprint. |
| [LidarBC 093G027](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/dem/bc_093g027_3_3_4_xli1m_utm10_20240713_20240713.tif) · 6.6 MB, 1,700 × 1,426, EPSG 3157 | 1 m grid and shaded image | All 2,424,200 cells matched, including 14,879 holes. Explorer exported the same grid byte for byte. Opened the ZIP in Field with the saved camera outside the map. The map fitted automatically and a tap returned 800.37 m at 53.296336, −122.763059. |
| [Prince George 093G086](lidar-viewer.md#source-and-audit) · 4.2 MB, 1,648 × 1,396, EPSG 3157 | 1 m grid and shaded image | All 2,300,608 cells matched, including 20,728 holes. The simulated position appeared at the centre of the grid. Field displayed source units because this derived file did not specify a vertical unit. |

Cancelling another 093B096 import left the four images and three numeric grids intact. Readings on reduced grids use the nearest original cell to the saved cell centre. Comparisons use that source location, which can differ from the precise tap location. The 512 MiB input limit is a guardrail. The largest file exercised here was 397.8 MB.

## Not built

- Earth image refresh keeps a layer when its document path and drawing
  order stay stable. A server that rearranges its feature tree can still
  replace individual layers. Remote SuperOverlay requests follow explicit
  consent and a settled map view to limit requests to public servers.

Known gaps, so nobody assumes they are covered.

- Michael Simulator’s road extract covers just the trip corridor. Streets and tracks
  can end at a clip boundary and quiet stretches can have no roads in view.
  The map gives no directions or evidence of access. The continuity test covers an
  area of Tonopah with known road detail.

- Design Lab uses the map renderer's native elevation tiles. During a fast zoom out, the isolated hillshade test saw up to 83% additional uncovered pixels until the next tiles arrived. Unshaded areas also show the background. The measurement checks layer presence and does not establish complete coverage or GPU performance.

- Ski conditions use a hill's packaged terrain and a few weather samples. Turning or zooming the map
  cannot add forecast detail. The sun model ends at the edge of the terrain package.

- Cloudburst needs a connection for new areas. Its WebGL probe checks the
  centre of the relief. It cannot certify coverage along all four cut edges
  or how the scene performs inside a phone's web view.

- Field's saved ski ride includes simulator terrain. The trail map still needs
  connectivity for uncached hillshade and label fonts. Chrome measurements
  cover the shared style. Native frame times and cold offline launches on a
  physical phone remain unmeasured.

- The stream explorer reads a capped bounding box from Hillcrest. Fast jumps can outrun the buffer and dense windows can omit reaches. It warns about partial coverage and retains the last loaded network on errors. There is no complete province-wide stream cache.

- The linked comparisons move the cameras together. Each MapLibre pane renders its own frame and may request new basemap tiles. The link cannot extend the source raster or guarantee simultaneous tile arrival. Live hardware frame pacing remains unmeasured.

- The BC drone crops have limited coverage. Two display windows have no useful image and other windows can have gaps. Only the basemap shows through missing imagery. The continuity check uses a covered plot. It establishes neither co-registration accuracy nor the identity of an individual stem.

- Trace route replay uses saved demonstration paths. The gesture check tracks layer presence, while the browser test exercises playback, selecting a stop and switching routes. Neither test establishes the accuracy of a real trip.

- Trace measures the presence of sparse overlays. Most pixels between stops are intentionally empty, so the run skips the isolated pixel coverage metric. Browser resource timing can omit MapLibre worker requests. The counts above cover only the observed CARTO entries. Software rendering gives no device frame-rate guarantee.

- Mini map ZIP measurements start after opening the file. Download time,
  browser storage quotas and offline page startup are outside this check.

- Mini-app Satellite, Hybrid and Terrain need a connection. The imagery check above
  covers the main satellite surface. It does not time the extra Hybrid labels,
  provider outages or native frame delivery.

- Field browser measurements exercise the shared layers. Native device frame times, memory pressure during PDF rendering, and poor reception remain to be measured. Prague building windows update automatically within the service limits. ArcGIS raster tiles and remote vector archives still stream.

- **Slow tile hosts still leave edges empty.** NRCan's 1 m relief takes 0.5–1.7 s a tile; a pan
  shows 6–8% of the view empty for about a second and a zoom-out up to 62%. Not cancelling tiles
  while zooming, 1024 px tiles and a larger cache were measured and did not help; a coarse stand-in
  under a translucent layer double-draws. MapLibre has no ancestor preload.
- **GeoMet's failed tiles are not retried** (`/dev/weather`). A GetMap error comes back without
  CORS headers, so the browser reports it as a network failure, and MapLibre leaves that tile empty
  (seen on GOES-West tiles through the cloud container's proxy) until the time or the view changes.
  The radar's palette is a GET `SLD_BODY`: GeoMet refused URLs past about 8 KB (414) and has no POST,
  so a palette's bins stay at 76 of 1 dBZ.
- **ECCC's radar only as GeoMet's rate mosaic and Datamart's pictures** (`/dev/weather`). ECCC
  publishes no radial velocity or dual-polarisation product openly, and its per-site scans only as
  GIFs with their own base map, without CORS headers: the page shows them beside the map as
  `<img>`, not on it. Datamart also answers headless Chrome with 403, so the panel's images cannot
  be checked by the harness; `curl` and a normal browser get them. US sites are decoded from NEXRAD
  Level 3 instead; the scan is drawn on a flat ground range from the radar (no beam-height
  correction).
- **No shared grid reader for bounding-box vector reads.** The view window covers one read a view.
  Snapping to grid cells, caching by cell and aborting cells that leave the view (OpenLayers' tile
  loading strategy) would be the next building block; nothing in the app needs it yet.
- **Other layers that still remount on a change of data**, not of camera: `ScoreBuilderMap`'s image
  source (wants `updateImage`), `NativeSuitabilityLayer` (its image is deleted on unmount).
- **Layers that redraw on `moveend` only** and show empty edges until then: `StreetCanvas`
  (`/dev/flatten`), the census chunks in `/dev/boundaries`, the transit heat surface (which already
  carries its old frame across).
- **Terrain rasters are coloured on the page's thread.** A bare earth's look over a full window
  (up to `RASTER_VIEW_MAX_CELLS`) takes 0.2–0.35 s in one pass, a long frame each time the next
  window arrives or the look changes. A worker (as Sentinel-2's `pgmaps-s2`) would take it off the
  page; the canopy and forest data layers colour on the thread too (about 0.1 s).
- **Background replacement beyond the live road-view footprint.** The bundled forestry workers
  stream detail tiles over a resident coarse canopy inside a terrain scene. Very long routes can
  reach the edge of that scene and request another terrain background. The tile transfer and
  background limits are described in [Streaming trees in the road view](forestry-tree-streaming.md).

## Where this lives

The generic pieces are in the toolkit (`packages/geo-toolkit/src/map/`, documented in its
`API.md`), and PGMaps reaches them through compatibility entry points as it does the rest of the
toolkit (`docs/toolkit-extraction.md`):

| Piece                                                                 | Toolkit                                                                                                        | PGMaps entry point                   |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| View-window rule and hook                                             | `view-window.ts`, `use-view-window.ts`                                                                         | `@/components/ui/map-view-window`    |
| Hand-off rule, layers and note                                        | `map-layer-handoff.ts`, `map-raster-handoff.tsx`                                                               | `@/components/ui/map-raster-handoff` |
| Tile and hillshade layers that follow `beforeId` and `tiles`          | `layers/raster.tsx`, `layers/terrain.tsx`, `layers/place.ts`                                                   | `@/components/ui/map-layers`         |
| Image layer that takes pixels and a credit                            | `layers/canvas.tsx`, `layers/image-pixels.ts`                                                                  | `@/components/ui/map-layers`         |
| Generated hatch as tiles (worker, area mask, `pgmaps-hatch` protocol) | `layers/hatch.tsx`, `layers/hatch-tile-renderer.ts`, `layers/hatch-tiles.worker.ts`, `patterns/hatch-tiles.ts` | `@/components/ui/map-layers`         |
| `map.transform` for deck.gl on MapLibre 6                             | `map-transform.ts`, called by `useDeckOverlay`                                                                 | `@/components/ui/map-deck`           |
| The map's size and whether its ground changed, for code run each frame or `idle` | `map-size.ts`, `map-ground.ts`                                                                      | the toolkit's own paths              |

A change to any of these goes to the `ahzs645/geo-toolkit` repository first, through its CI, and
then the submodule pointer moves. The toolkit has no component tests, so the hand-off's is here
(`src/components/ui/map-raster-handoff.test.tsx`, mocking the toolkit modules it imports).

`ImageryTimeline` and its frame hand-offs (`src/components/ui/imagery-timeline.tsx`, over the feeds in
`src/lib/imageryFeeds/`; `docs/imagery-feeds.md`), `useViewWindowRead` (`src/components/ui/map-view-read.ts`,
the box read over the view window) and
`RegionalReliefLayer` (`src/components/ui/map-regional-relief.tsx`, with its DOM-free placement
rules in `src/lib/mapReliefPlace.ts`) are app code for now, shared by the road designer and the
outdoors planner; both could move to the toolkit with the rest.

`MapCategoricalRaster` and the canopy protocol stay in the app: they depend on PGMaps' data paths,
workers and a domain's files. So does the measuring script, which drives PGMaps' own pages.

## Sources

Read in November 2026; the behaviour named is in each project's own source.

- OpenLayers `ImageWMS` / `ImageLayer`: `ratio` 1.5, reuse while the view is inside the image, the
  old image kept until the new one loads. The model for the view window.
- Leaflet `GridLayer`: loads during a pan on a 200 ms `updateInterval`, `keepBuffer` 2.
- deck.gl `TileLayer`: `refinementStrategy: 'best-available'`, tiles out of view aborted;
  deck.gl-geotiff (MIT): 50 ms settle, range reads on the COG's own block grid.
- maplibre-cog-protocol (MIT): a COG as XYZ tiles through `addProtocol`; 256 px tiles, Web Mercator
  only, ignores the abort controller. Read for the idea; ours is written for one block a tile.
- Leaflet.NonTiledLayer (ISC): two images and a key, the stale reply dropped.
- Cesium `Globe`: `preloadAncestors`, what MapLibre lacks.
