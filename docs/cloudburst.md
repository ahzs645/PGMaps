# Cloudburst

Open [/dev/cloudburst](https://pgmaps.ahmadjalil.com/dev/cloudburst/)
after deployment or choose **Cloudburst** in the dev library. The first view
shows the Nechako and Fraser rivers at Prince George. **Gallery → Bednesti Park**
returns to the [neighbourhood view](https://pgmaps.ahmadjalil.com/dev/cloudburst/#16.09/53.915039/-122.800525).
The link records the area as `#zoom/latitude/longitude` when the new terrain
has drawn. Choosing a new area clears the rain and retains display choices.
The interaction and destinations were inspired by [Tactile Earth](https://tactile.earth/cloudburst/).

| Control | Gesture |
| --- | --- |
| Burst | Tap for a small shower or hold still for up to 2.1 seconds to grow a cloud. Move the cloud once it appears. Release for 1.4 seconds of rain. |
| Pour | Hold still until rain starts, then drag to guide a narrow column of rain along a path. |
| Soak | Hold still to rain across the whole area. When the gauge appears, slide up to intensify and down to lighten. The range is 10% to 300%. |
| Drain | Remove added rain and pending showers. Mapped rivers keep flowing. |
| Animate water | In Settings, toggle moving reflections and waterfalls. The rain simulation continues either way. |
| Pan | Press and drag the terrain with the mouse or one finger. The map follows the drag in every rain mode. Two fingers, Shift-drag or a middle-button drag also pan. |
| Zoom, rotate | Pinch or scroll to zoom. Twist, right-drag or drag the compass to turn. Tap the compass to face north. |
| Keyboard | Focus the canvas. Use the arrow keys to pan, + and − to zoom, N for north and Space for rain. |

The gallery has 21 views. Filter them by name or region, enter a coordinate
pair such as `53.915, -122.80`, or paste a Cloudburst link. Search runs
locally. Choosing a result loads the area. Settings also control place,
peak and water labels, streets, land use and metres or feet. Volume uses
cubic metres with metric elevation and acre-feet with imperial elevation.
Green and amber land-use shading comes from mapped woodland and developed
areas. Streets and land use are visual references. Their visibility has no
effect on drainage.

## Comparing the rain modes

The [reference](https://tactile.earth/cloudburst/) presents Burst, Pour and
Soak inside Settings. PGMaps keeps all three within reach below the relief.
The [published rain image](https://tactile.earth/cloudburst/manoa-rain.jpg)
shows fine rain falling through mist. Use these visual checks on the web
and in Field.

| Mode | While holding | On release |
| --- | --- | --- |
| Burst | A bright cloud grows over a small ground marker and casts a broader shadow. The water meter stays unchanged on dry land. | The cloud softens, streaks descend across the footprint and small splashes trace the slopes. |
| Pour | A narrower stream follows the marker under a broad moving cloud. Move quickly to check for gaps. | The column disperses. Water already on the ground keeps moving. |
| Soak | A bank of cloud spans the upper edge. Rain reaches the entire terrain. The vertical gauge rises and falls as the user drags. | The gauge disappears and the rainfall fades. Water leaves through open edges and remains in depressions. |

Gallery search matches the listed places, coordinates and view links locally.
It does not query an address service.

## Reading the water

The cutaway shows [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
and [OpenFreeMap](https://openfreemap.org/) detail from OpenMapTiles and
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
It exaggerates height and stretches the colour scale over the displayed terrain.
Mapped water is visible before any rain. A shoreline mask constrains the
highlights. Nearby waterway lines give their local direction through bends.
Lakes and water without a nearby direction have a gentle shimmer. A falling
sheet appears where a current points out of the model or runoff reaches an
open edge. Direction depends on the ordering of mapped segments and can be
inconsistent where the source joins or simplifies them.

The same elevation samples feed the mesh and runoff. Every step moves up to
78% of each cell's rainwater towards lower water surfaces. The four cardinal
neighbours share the flow with GeoToolkit's preferred downhill neighbour,
which can be diagonal. A route through a depression is used only when the
actual ground and water levels allow it. Water can pool, spill and leave
through the perimeter. The shader uses the resulting local flow vectors.
A small uniform loss lets puddles recede. Rainwater volume is the sum of
remaining depth times cell area and excludes the mapped water.
The bar compares it with the largest volume since the last drain.

This is an illustration. Current speeds, rainfall, elapsed time and losses are uncalibrated.
The model omits buildings, pipes, soil conditions and exchanges with rivers.
At high zoom, one source pixel can span several surface cells. Use surveyed
data and a hydraulic model for flood or drainage decisions.

## Shared GeoToolkit connection

The shared Three.js view runs in the browser and in a bundled Expo DOM component.
Field supplies the screen, native controls, sheets and foreground position.
Both require WebGL 2. The simulation runs locally. Viewing a location requests
its tiles from the providers above. Field resolves the same package entries
through `apps/mobile/shared-paths.json` and `apps/mobile/tsconfig.json`.

| GeoToolkit entry | Shared use |
| --- | --- |
| `@pgmaps/geo-toolkit/terrain` | Projection, tile ranges, DEM reads, ground resolution and two passes of `shadeGrid` for soft relief lighting. Only the display elevations are smoothed. |
| `@pgmaps/geo-toolkit/hydrology-analysis` | `extractDrainage` computes the D8 downstream neighbour once per area. The portable runoff model uses that grid. |
| `@pgmaps/geo-toolkit/local-scene` | `createLocalMesh` builds cut faces along the exact terrain boundary. |

PGMaps supplies the map styling, water shaders and weather interactions.
The cloud renderer precomputes translucent layers from overlapping volumes,
then moves them independently. Each streak ends at its projected ground
height. Pour divides a frame's rainfall among samples along the last drag
segment so skipping a pointer event does not leave a dry gap. Dark blue
shows deeper ponding and pale streaks indicate moving runoff.
On dry terrain with mapped water, only the shader clock and WebGL draw
run, capped at 30 updates per second. Disabling motion stops that idle loop.

## Loading and checks

- `windowFor` reads up to nine elevation tiles one level below the displayed
  integer zoom and up to 16 vector tiles at the integer zoom to resolve
  streets and channels. Both zooms are capped at 14. The view zoom ranges from 4 to 18. The area
  stays within Web Mercator bounds. `size` sets a 193 × 193 grid.
- `travel` throttles requests to one per 280 ms and cancels superseded reads.
  A 16 second deadline bounds the wait. The last complete terrain stays on
  screen until replacement and survives an elevation failure. A new area
  starts dry. Optional map detail can fail separately. `tileLimit` keeps up to
  36 decoded vector tiles in memory. Elevation uses the toolkit's tile cache.
- A movement of at least 5 CSS pixels with a mouse or pen, or 9 with a finger,
  before the 260 ms hold starts a pan. The gesture keeps its role until release.
  During a drag, the visible grid slides over a 64-cell margin on each side.
  Cloudburst reads that margin where it fits the existing tile limits. The
  321 × 321 display grid and 2048 × 2048 street and water textures share a
  geographic offset with the labels and waterfalls. The elevation range and
  runoff calculations cover only the 193 × 193 study area. After moving through
  80% of the margin, a new grid can take over mid-drag. A smaller pan waits
  until release to rebuild the mesh and drainage. The URL changes only after
  the new area is drawn. A pending download that covers a new centre serves
  that centre without a restart. A fast drag can exhaust the margin before
  new tiles arrive. In that case, the preview stops at the margin and
  continues when the next area is ready.
- Run `npm test -- src/lib/cloudburst` and `npm run e2e -- tests/e2e/cloudburst.spec.ts`.
  The browser test uses controlled tiles. For live tiles use the
  [loading measurement](map-layer-loading.md#cloudburst).
- See [OpenPeach](../apps/mobile/scripts/openpeach/README.md#cloudburst) for
  the native screen check. On each device, open Maps, search for Cloudburst,
  try all three gestures, change units, use My location, rotate the phone,
  drain the water and return to Maps.
