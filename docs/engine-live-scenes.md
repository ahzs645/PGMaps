# Live scenes on a road-view engine: protocol

The road view's engines (SmartImposter, Nanite Forest, threejs-worldgen) draw a still scene from a
camera the map moves. A **live scene** is one a page drives every frame: its own camera, its own
solid things, some of them moving. This page is the contract between a page and an engine for that:
what a live scene adds to the road view's `pgmaps-engine` protocol
(`src/pages/dev-forestry/externalRenderers.ts`, its header). Everything not named here is that
protocol unchanged: the worker start (`pgmaps-worker-init`, `pgmaps-worker-viewport`), the hello,
`pgmaps-environment`, `pgmaps-scene`, `pgmaps-render-options`, stats, errors and traces.

Nothing in it is about skiing. The ski ride (`/dev/ski-hills`, `show=ride`) is the first page to
use it and SmartImposter the first engine to offer it; a drive along a designed road, a walk through
a LiDAR stand or a flight over a project would send the same messages. An engine that lists none of
these in its hello is sent none of them and draws a road view exactly as before.

## Who does what

- The page owns what happens: where the camera is, what moves and where to, each frame. It hands the
  engine a scene package (ground, trees, water, snow), solid meshes, and then frames.
- PGMaps' shared engine host (`src/lib/engines/`) does this for any page and knows nothing of what
  the page shows: it chooses the engine (`chooseEngine.ts`, from the one catalogue, `catalogue.ts`),
  starts it or takes a channel already open (`engineSession.ts`), reads its hello, sends the light,
  the scene, the meshes and the frames in step, and says, in plain words, when the page must draw for
  itself instead. `liveScene.ts` builds the scene package from plain inputs and converts the page's
  own frame of reference to the package's.
- The engine draws: ground, snow, trees, sky, light, and the meshes and puffs it is handed.

For the ride, the game (`vendor/hart-ski-hill`) keeps the physics, the controls, the camera's path,
scoring, the minimap and its buttons, and draws through its `RideRenderer`
(`src/game/rideRenderer.ts` there), in plain numbers.

## First picture

A page can display progress from optional `pgmaps-engine-trace` messages. SmartImposter sends the stages
`prepare scene`, `model files` (with `detail.done` and `detail.total` for the files missing from the worker)
and `prepared scene`. Wait for `pgmaps-engine-ready` before starting the simulation. File counts exclude
the plant catalogue and do not measure shader compilation or drawing time.

For a fixed groomed snow scene the worker loads only the variants used by the scene, including distant trees.
It reuses those files across scene changes and fetches any missing ones before replacing the view. Streamed
tree tiles can bring in any species and retain the full catalogue. In live views the temporal filter estimates
coverage along plant edges where branches alternate with sky or snow between frames.

## Starting early

An engine has much to do before its first picture that does not need the scene: load its code, download
models and compile its shaders. A page that knows a live scene is coming starts it then, beside its own loading, with
`warmEngineWorker(url, label, scene)` (`engineChannel.ts`). The worker gets a canvas that is not on the page yet, and
`pgmaps-warm` straight after it, before any hello:

| Field | Meaning |
| --- | --- |
| `live` | the scene will be drawn from frames, so the engine compiles for that |
| `species`, `youngSpecies` | the package species its trees are drawn as, grown and young: models worth fetching now |

`startEngineSession` for the same address takes that worker over with everything it has said, places its canvas and
sends the box's size. A worker no page takes is stopped by the function `warmEngineWorker` returns, or after a minute.
All of `pgmaps-warm` is a hint: an engine that does not know it ignores it, and a wrong one costs time, never a
different picture. One that fails says nothing until the real start asks.

SmartImposter compiles its shaders without holding up the worker (`pipelines.mjs` in its repository), whether it was
started early or not. Chrome compiles them side by side. Safari, and so the phone app, compiles them one after another
and keeps them between launches: over ten seconds the first time an engine build runs, well under one after that.

## Frames of reference

A scene package is in local metres, **x east, y north, z up**, heights absolute, about `origin`
(longitude, latitude). The ride's hill is in local metres **x east, y up, z south** from the hill
grid's north-west corner; another page has its own. The page converts; an engine only ever sees the package's frame. A 4 × 4
transform is 16 numbers, column-major, in the package's frame, mapping a mesh's own coordinates to it.

## Trees

A page's trees reach `liveScene.ts` from the shared tree record, `src/lib/trees/treeRecord.ts`: place, foot, height,
crown, species, live or dead, tree or shrub, how the tree was found and the days it was surveyed. A record says what is
known, and null where nothing is. A crown or a death that a rule gave is marked as a rule's (`crownFrom`, `stateFrom`).
A `TreeSet` reads its source in place, in the source's order, so nothing is copied and no file changes.

`drawnTrees(set, drawAs)` (`drawnTrees.ts`) turns a set into the trees of a live scene as the builder reads them, using
one object for all. `drawAs` is the page's choice of species for the drawing. It is never written back to the record.
A crown of unknown width is drawn at the species' usual share of the height.

| Reader | Source | What it leaves unknown |
| --- | --- | --- |
| `rideTrees` (`src/pages/dev-ski-hills/treeSets.ts`) | the ride's trees | species, state, diameter, survey day; the crown is a rule of height |
| `mapTrees` (same file) | the ski map's tree file | the same |
| `placedTrees` (`src/pages/dev-forestry/treeSets.ts`) | the stems the road view places | state, unless a burnt stand marks it; a shrub's species |
| `listedTrees` (same file) | an imported tree list | state, foot, and every column the file leaves empty |
| `crownTrees` (`src/lib/forestry/crownRecords.ts`) | the crowns of one LiDAR survey | species and state |

The ride's trees and a LiDAR survey's crowns (`/dev/lidar/change`, `/dev/lidar/walk`) are drawn through `drawnTrees`. The others are read by
their tests until a page needs them.

A crown measured in its shape (`crownShape`) goes with its tree as 32 numbers in `trees.profiles`, in the order of the
trees: how far it reaches in eight directions from east, then its branches at three heights in each, lower to upper, all
relative to its width. A tree with no measured shape has zeros, and a scene with none has no `profiles`. The session
sends them only to an engine that lists `crown-profiles-v1`. A page showing measured crowns should ask first
(`accepts`), because an engine without it draws round ones.

A shape fitted with a tip of its own (`CrownProfile.tip`) sends 8 more numbers a tree in `trees.crownTips`: the branches
at 0.97 of the height, where the three rows sit at 3/8, 5/8 and 7/8. A crown without a tip repeats its upper row there,
which is also what an engine without `crown-tips-v1` draws.

A page may also name the drawing of a tree (`DrawnAs.drawing`), where an engine holds shapes no species is drawn as. The
names go in `trees.drawingIds`, and `trees.drawings` gives each tree its place among them from 1, or 0 for none. Only an
engine that lists `tree-drawings-v1` is sent them. Every tree still has its species, which is drawn wherever the name is
not known. A drawing's name is a shape and says nothing about the tree's species.

A dead tree goes into the package's optional `treated` stems as a `snag`, as the road view sends the snags of a
prescription, and not into `trees`: no engine reads a dead flag there, and all three draw a snag. Its length is the
tree's height. Its diameter is the measured one, or an 80th of the height when there is none, which is a drawing rule.
Dead shrubs are left out, because no engine has one to draw, and the package's notes give the number. A scene with no
dead trees has no `treated`. Do not mark trees dead over ground whose cover is already sent as burnt (cover 7):
the engine turns the stems there to snags itself.

## What an engine lists in its hello

| Capability | It takes |
| --- | --- |
| `live-frames-v1` | `pgmaps-frame`, and draws in step with it |
| `scene-meshes-v1` | `pgmaps-meshes`, and the `transforms` of a frame |
| `snow-runs-v1` | `snowRuns` in a scene package |
| `frame-points-v1` | the `points` of a frame |
| `ground-marks-v1` | the `marks` of a frame |
| `mesh-surfaces-v1` | `patterns` and `picture` of a mesh in `pgmaps-meshes` |
| `mesh-shapes-v1` | meshes that change shape: `reshaped` in `pgmaps-meshes`, the `shapes` of a frame |
| `canopy-snow-v1` | `canopySnow` in `pgmaps-environment` |
| `light-colour-v1` | `sunColour` and `skyColour` in `pgmaps-environment` |
| `auto-exposure-v1` | `exposure: 'auto'` in `pgmaps-environment` |
| `night-light-v1` | `nightLight` in `pgmaps-environment` |
| `sky-stars-v1` | `stars` in `pgmaps-environment` |
| `frame-lamps-v1` | the `lamps` of a frame |
| `camera-roll-v1` | `rollDegrees` in the `camera` of a frame |
| `bared-crowns-v1` | the `bared` of a frame |
| `crown-profiles-v1` | `trees.profiles` in a scene package |
| `crown-tips-v1` | `trees.crownTips` beside them |
| `tree-drawings-v1` | `trees.drawings` and `trees.drawingIds` in a scene package |
| `lidar-returns-v1` | `pgmaps-lidar`, a survey's measured returns (`docs/lidar-change.md`) |
| `ground-cover-v1` | `generatedGroundCover: false` in a scene package: no undergrowth of the engine's own |

No published engine lists the last three yet; `docs/lidar-change.md`, **Local worker**, has a build that does.

A page says which of these it cannot do without. The ride needs `live-frames-v1` and
`scene-meshes-v1`; without both it draws itself.

## `pgmaps-frame` (page → engine), `live-frames-v1`

One message for each picture, sent at most once an animation frame:

```ts
{
  type: 'pgmaps-frame'
  /** Counts up from 1 within a scene. */
  id: number
  /** As `pgmaps-camera`: the eye in the package's frame, bearing clockwise from north, pitch up from level. */
  camera: {
    position: [number, number, number]
    bearingDegrees: number
    pitchDegrees: number
    verticalFovDegrees: number
    /** Turned about the way it looks, clockwise as a head leaning right. Absent: level. `camera-roll-v1`. */
    rollDegrees?: number
  }
  /** Metres. What moves is often a few metres from the eye, so the near plane is close. */
  near: number
  /** 16 numbers for each moving part, in the order `pgmaps-meshes` declared them. Its buffer is handed over. */
  transforms?: Float32Array
  /** Soft puffs in the air (snow, dust): x, y, z, size in metres across, opacity 0 to 1, for each. Its buffer is handed over. `frame-points-v1`. */
  points?: Float32Array
  /**
   * Marks pressed into the ground since the last frame (a ski's line, a tyre's rut), six numbers each: where it
   * starts (east, north), where it ends (east, north), half its width in metres, and its depth 0 to 1. Its buffer
   * is handed over. `ground-marks-v1`.
   */
  marks?: Float32Array
  /** Forget every mark pressed so far, before pressing this frame's. `ground-marks-v1`. */
  clearMarks?: true
  /** New shapes for meshes declared `reshaped`. A shape stays until the next one for that mesh. `mesh-shapes-v1`. */
  shapes?: Array<{
    id: string
    /** As many vertices as the mesh was declared with, in the same coordinates. Its buffer is handed over. */
    positions: Float32Array
    /** Absent: the engine works flat ones out from the triangles. */
    normals?: Float32Array
  }>
  /**
   * Lamps burning in this frame (a headlamp), at most 4, twelve numbers each: where it is (x, y, z), the way it points
   * (a unit vector), its linear colour (red, green, blue), its strength, how far it reaches in metres, and half the
   * angle of its cone in degrees. Its buffer is handed over. A frame without it has none. `frame-lamps-v1`.
   */
  lamps?: Float32Array
  /**
   * Trees whose snow has come off, at most 32, five numbers each: where (east, north), how far around that it has
   * gone (metres), the height it has gone up to (the package's z, metres), and the share gone, 0 to 1. They replace
   * those of the last frame that gave any and stay until another does; an empty list ends them. Its buffer is handed
   * over. `bared-crowns-v1`.
   */
  bared?: Float32Array
}
```

- The camera, the moving parts and the puffs of one message are drawn in the same picture. Never draw
  a frame's camera with another frame's parts: what moves would slide over the ground.
- While frames arrive the engine draws each at its full size, not the half-size moving picture of the
  road view, and does not wait for the view to settle. It may skip to the newest frame when it falls
  behind. When none has come for 300 ms it may settle as it does for a road view.
- The engine answers each frame it has drawn with `{ type: 'pgmaps-engine-frame', id, ms }`, `ms` the
  time the picture took. A frame it skipped gets no answer of its own: the answer to frame N stands for
  every frame before it, so the page counts every id up to N as answered. The page keeps at most two
  frames unanswered, so a slow engine is sent fewer.
- A scene drawn before any frame arrives is drawn from the package's own `camera`.
- Marks are pressed from every frame message, in order, whether or not the engine draws that frame: a
  frame it skips still leaves its marks. A mark lies on the ground where it was pressed, follows the
  ground's shape, and shows as a groove the sun lights from the side: a depth of 1 is a scrape about
  6 cm deep, and a later mark over an earlier one deepens it. An engine keeps the marks within at
  least 20 m of the eye and may forget those farther. A new `pgmaps-scene` clears them.
- `bared` takes the snow off crowns only, never off the ground under them. An engine takes it from a frame it skips
  too, as it does marks. A new `pgmaps-scene` ends it: the page gives it again with the first frame after.
- A lamp lights what stands in its cone (ground, trees, meshes, and the puffs and falling snow in it), brightest
  in the middle and fading to nothing at its edge and its reach. Strength 1 lights snow about 10 m off to a
  readable brightness at night under `exposure: 'auto'`, and is lost in daylight. Lamps are not metered: the
  picture does not darken because one is lit, and its strength is for the screen, not beside the moon's. Shadows from
  a lamp are the engine's choice. (SmartImposter's casts none, levels off near the lamp, and comes in as the sun
  goes from +1° to −6°.)
- `near` is a wish: an engine may draw from a nearer plane than asked, never a farther one
  (SmartImposter draws from 0.1 m and honours only a nearer `near`).

## `pgmaps-meshes` (page → engine), `scene-meshes-v1`

Sent after a scene and replacing every mesh sent before. A new `pgmaps-scene` discards them, so the
page sends its meshes again after every scene. Meshes and frames that come before the first
`pgmaps-scene` are ignored: the page sends the scene, then the meshes, then frames.

```ts
{
  type: 'pgmaps-meshes'
  meshes: Array<{
    id: string
    /** x, y, z for each vertex. */
    positions: Float32Array
    normals: Float32Array
    /** Linear red, green, blue, 0 to 1, for each vertex. */
    colors: Float32Array
    indices: Uint32Array
    /**
     * Where it stands, 16 numbers each, for a mesh that never moves. Absent: once, where its
     * positions already are.
     */
    instances?: Float32Array
    /**
     * A moving part: it has no place of its own and takes one transform from each frame's
     * `transforms`. Moving parts are numbered in the order they appear in `meshes`. A part with no
     * transform yet, or one whose transform is all zeros, is not drawn.
     */
    moving?: true
    /**
     * Its vertices move: a frame's `shapes` may give it new positions (cloth, a flag). `mesh-shapes-v1`; an
     * engine without it draws the mesh as declared.
     */
    reshaped?: true
    /** Drawn in its own colour without light or shadow (the route line). */
    unlit?: true
    /** 0 to 1; 0.9 when absent. */
    roughness?: number
    /** What its faces are made of, over its colours. `mesh-surfaces-v1` (below). */
    patterns?: { places: Float32Array; table: Float32Array }
    /** In place of its colours, a picture that repeats over the ground. `mesh-surfaces-v1` (below). */
    picture?: { width: number; height: number; metres: number; data: Uint8Array }
  }>
}
```

- Meshes are solid, lit by the scene's sun and sky, hazed with distance like the ground, and hide and
  are hidden by the ground and the trees. They cast and take shadows where the engine has shadows near
  the eye.
- Lines are sent as thin solids; there is no line primitive.
- The ride sends a few hundred thousand vertices at most: houses, lifts, marker poles, rails, the
  shaped snow of jumps, the route, the rider in about forty moving parts, and the nearest lift chairs,
  cabins and bars, one moving part each.

### `patterns` and `picture`, `mesh-surfaces-v1`

A mesh may say what it is made of. An engine without the capability is sent neither (`engineSession.ts` leaves them
out) and draws the mesh in its vertices' colours.

- `patterns.places` has three numbers for each vertex: its metres along the face, its metres up it, and its row in
  `patterns.table`. `table` has four numbers a row: the pattern, the width and the height of one of its pieces in metres,
  and its strength. The patterns are those of `src/pages/dev-indoor-maps/materialPatterns.ts` by their `code`: 0 plain,
  1 blocks or bricks, 2 upright ribs, 3 level ribs, 4 panels, 5 boards, 6 upright boards, 7 seams, 8 stone, 9 gravel,
  10 concrete, 11 stucco, 12 panes, 13 carpet tiles, 14 planting. They lighten and darken the vertex colour as it is on a
  screen, and fade out as a piece gets as small as a pixel. The engine has its own copy of the shader
  (`live_surface.wgsl`): change both together. A row is the same for all three corners of a face.
- `picture.data` is RGBA as on a screen, row by row. It repeats every `metres` by the vertex's place, east across and
  south down, and from the side where the face is steep.

## `snowRuns` in a scene package, `snow-runs-v1`

Where the groomer has been. Used only when the environment's `ground` is `'snow'`.

```ts
snowRuns?: {
  west: number; south: number; spacing: number; columns: number; rows: number
  /** 0 off the runs to 1 on groomed snow, row by row from the south, west to east. */
  groomed: Float32Array
  /** The bearing across the run at each cell, degrees clockwise from north; NaN off the runs. */
  across?: Float32Array
}
```

On groomed snow the ground is snow whatever its slope or the canopy over it, smooth, with the
groomer's fine grooves running along the run (at right angles to `across`) where the engine can draw
them. Off the runs it is the engine's own snow. A scene with `snowRuns` under snow grows none of the
engine's own grass or understory.

## Light and weather

A live scene is lit by `pgmaps-environment`, the road view's own message, which a page may send again
at any time without sending the scene again. Everything a live scene adds (meshes, moving parts,
puffs, marks, groomed snow) is lit, shaded, hazed and weathered by it exactly as the ground and the
trees are, under every value it can hold:

- `sun` and `sunPosition` at any height, below the horizon included: dusk and night are dark, not
  day with the sun missing.
- `weather` `clear`, `overcast`, `rain` and `snow`, with `cloudCover`: under cloud nothing casts a
  hard shadow; rain wets what it falls on; falling snow and rain are the engine's own and are not
  sent as `points`. An engine draws them only while frames arrive: a settled picture has none.
- `visibilityKm`, `ground` `bare` and `snow`, `look` `via` and `photo`, `exposureStops`,
  `forestLight`.

`dateTime`, `utc` and `timeZone` name the moment the light is of, to the second. `sunPosition` is the light:
an engine lights the scene from it. What the engines read the moment for (22 December 2026): SmartImposter
nothing; Nanite Forest the year, to age burnt ground (its sun is `sunPosition`); threejs-worldgen the year, and
the clock of its own sky, which it moves by up to half an hour to bring its sun to `sunPosition`'s height. So the
page sends a moment whose sun stands near the light it asks for:

- _Now_: the instant itself. It is never a clock time read in a zone.
- A time on the clock: that time on the date chosen, else today there.
- A light that is a look, not a moment (the page's own light, dusk, night): the moment of today when the real
  sun is at that height, on that side of the sky. When today's sun never gets there, the closest it comes (solar
  noon or midnight). `momentOfSun` works it out.

Until 22 December 2026 a live scene always said 14:00, whatever its light.

More fields, each sent only to an engine that lists it:

```ts
/**
 * Snow lying on the trees' crowns, 0 none to 1 heavy: 0.3 to 0.5 is a dusting that leaves green between the tiers,
 * 1 loads every tier of branches. `canopy-snow-v1`. Absent: none, as a road view.
 */
canopySnow?: number
/** Linear red, green, blue the sun's light is multiplied by: [1, 1, 1] is the engine's own. `light-colour-v1`. */
sunColour?: [number, number, number]
/** The same for the sky's light. `light-colour-v1`. */
skyColour?: [number, number, number]
/**
 * `'auto'`: hold a daylit picture at a steady, readable exposure from a high sun down to the horizon, as a camera
 * would for snow (a view in the long shadows of a low sun is still shown in daylight), then let twilight (0° to
 * about −6°) and night (below about −12°) fall dark. `exposureStops` still adds to it. `auto-exposure-v1`. Absent:
 * the engine's own brightness for that sun, as a road view.
 */
exposure?: 'auto'
/**
 * The moon: a dim, cool light from a place in the sky that takes over as the sun goes down, casting the shadows
 * the sun would. `strength` 1 is a full moon on a clear night, 0 none. It lights nothing while the sun is above
 * the horizon; below it, what is seen falls smoothly from dusk to the moonlit night and never dips under it on the
 * way (an engine may bring the moon in at once and let the twilight sky outshine it). It is dimmed by `cloudCover`. With
 * `exposure: 'auto'` a night under it is dark but readable: the ground, the trees against it, and what moves on
 * it can be made out, as by an eye used to the dark. `night-light-v1`. Absent: night as before, lit by the sky alone.
 */
nightLight?: { elevationDegrees: number; azimuthDegrees: number; strength: number }
/**
 * The stars over the place, at most 2048, five numbers each: the way to it in the package's frame (a unit vector:
 * east, north, up), its brightness 0 to 1 (already eased for a screen: each magnitude fainter is 1.9 times less, not
 * 2.5), and its warmth, 0 blue-white to 1 orange. They come out as the sky darkens (none above a sun at about −4°, all by −12°), are hidden by
 * `cloudCover` and by what stands before them, and sit still in the sky as the camera turns. `sky-stars-v1`.
 * Absent: a sky without them.
 */
stars?: Float32Array
```

An environment without them draws exactly as before they existed.

## Choosing

A page lists the engines it would use, in order, and what it needs of them. The host asks the first
one this browser can run and falls back to the page's own picture when the browser has no WebGPU, on
a phone or tablet where automatic selection skips the engine (`desktopOnly` in the catalogue),
when the engine is not built, when it says no hello within 20 s, when its hello
lacks what the page needs, when it has not drawn the scene within the page's wait, or when it fails;
it gives the reason in plain words. The engine is always asked first and the page's own picture is
the fallback, never the other way round, and never without saying why.

The person can choose: automatically (the page's engines in order, then its own picture), one engine
(tried even on a phone), or the page's own picture. The shared control is `RendererChoiceField`
(`src/components/ui/renderer-choice.tsx`), the choice kept in this browser
(`useStoredEnginePreference`).

The ride asks for SmartImposter first, then draws itself (named PGMaps in the list: the three.js
picture in `vendor/hart-ski-hill`). Another engine joins the ride's list (`rideEngines.ts`) by
offering the capabilities above; nothing else on the page changes for it.
Campus on foot (`/dev/indoor-maps?view=walk`, `docs/indoor-maps.md`) does the same: its list is `walk/engines.ts`,
its adapter `walk/engineStage.ts`, and its own picture `walk/stage.ts`.

## Using it from a page

A page makes three calls, after reading the catalogue once:

1. **Choose**: `chooseEngine({ engines, preference, device, env: import.meta.env })` gives the engine
   to try and its address, or the reason the page draws itself.
2. **Start**: `startEngineSession(url, box, { label, needs, drawWaitMs })` over a box laid on the
   page's picture (or `createEngineSession(channel, …)` over a channel `EngineSurface` opened), then
   `setEnvironment`, `setScene(buildLiveScene(…))` and `setMeshes(…)`, in any order: the session
   holds them until the hello and sends them in the order the engine needs. A page that changes scene
   while it is being watched makes the next one ahead: `liveSceneSteps` and `session.prepareScene`
   do the work a small step at a time (`steps.ts`; the page takes as many as its frame has room for),
   and `setScene(scene, meshes)` takes the meshes placed in the new scene, so the last scene's are
   not sent again with it.
   When the page knows sooner that a scene is coming, `warmEngineWorker` starts the engine first
   (**Starting early**).
3. **Drive**: `frame({ camera, near, transforms, points, marks, clearMarks, shapes, lamps })` once an
   animation frame (or `setCamera` for a still view someone else moves). It returns false when the
   engine is behind; the page simply draws on. Each field goes only to an engine that lists its
   capability. Marks given to a frame that does not go are held and go, in order, with the next one,
   so every mark is pressed; only the newest shape of each reshaped mesh is held. `setMeshes` takes
   `reshaped` meshes; an engine without `mesh-shapes-v1` is sent them as declared.

`onFailure(reason)` is where the page switches to its own picture and shows the reason. A live page
gives `answerWaitMs` so that an engine which has drawn and then stops answering (a worker that died
without a word) ends the session too. Only the time the page spends asking for frames counts, at most
a second for each frame (`SILENCE_STEP_MS`), and never the time before the first picture: until 17
December 2026 the count began with the first frame sent, so an engine that took over 5 s to draw the
hill was called dead as soon as it had drawn it. While the engine builds a later scene it has
`drawWaitMs`, if that is longer.

**Light and weather.** A page keeps its choice as one plain value, `Conditions`
(`src/lib/engines/conditions.ts`): when (now, with the real sun over the place at that instant, the
page's own light, a time on the place's clock today or on a date, or a stated sun such as dusk or
night), the weather, the cloud in clear weather, the visibility and the ground. `resolveLight` is the
only place a choice becomes a light: the sun's place and its moment (`sunFor`), the colours of the
sun's and the sky's light, and the moon (`nightLight`, from `moonFor`: a stated moon, the same
every night, opposite the sun and climbing as the sun sinks, strength 0.85). Every page goes through
it, still scenes included, so the same place, date and time give the same sun in every tool
(`src/pages/sharedLight.test.ts`):

- **A live scene** (the ride): `conditionsEnvironment` makes the engine's `pgmaps-environment`, with
  `canopySnow`, `sunColour`, `skyColour`, `exposure` and `nightLight` for an engine that lists them
  (`setEnvironment` sends each only there). The moon's strength goes undimmed: the engine dims it by
  `cloudCover`, as the page's own picture does for itself. The page's own picture is lit from the
  same numbers, so both pictures show one light.
- **A still scene** (the road view): its View options' choice becomes `Conditions` (`roadConditions`,
  `src/pages/dev-forestry/roadLight.ts`), and `lightEnvironment` makes the plain message without the
  live fields. PGMaps' own trees take the same sun under _Tree light: Site date and time_. Their
  default stays the page's own fixed light, so a saved view keeps its picture; View options says where
  each light stands.

`ConditionsFields` (`src/components/ui/light-conditions.tsx`) is a live page's control, kept in this
browser with `useStoredConditions`. A time of day comes with a date, today until one is chosen; the date
moves the sun and claims nothing about snow or leaves. Given the page's `place`, the control says where
the sun stands there. A page showing _Now_ takes the moment from `useNow` and resolves the light again as
it changes, once a minute.

**Ground cover.** A page that knows what its near ground is may give `buildLiveScene` a `coverAt`: a number of
`terrain.cover` for each post, or null where unknown, by which an engine dresses the ground (grass, boulders, litter).
The package's notes stop saying cover is unknown. The LiDAR walk (`/dev/lidar/walk`, `docs/lidar-walk.md`) gives it from
its returns. Do not guess it: without `coverAt` a scene says nothing of its cover.

**Bare ground.** A page that lays its own paving or lawns over the ground gives `buildLiveScene` their places as
`bareGround`, rings that go into the package as `roadScars`, or an engine's grass would grow through them.

**Distant forest.** A page lists the trees it knows one by one and may give `buildLiveScene` the `woods` past them:
the share of ground under crowns and the stand there, at any point, written on the far ground as the road view's
`canopy` and `stand`. The engine grows its own trees to it, only outside the near ground. The page gives 0 wherever
its own trees stand, or the two are drawn on top of each other.

A place bigger than one engine grid is drawn a window at a time: `needsNewWindow` says when what the page follows has
left the window's safe middle, `windowCentre` where the next one goes, and the page sends a new scene
and its meshes again.

**A preview build.** For local work one engine id can be pointed at another build of it with
`VITE_ENGINE_PREVIEW=id=address` (several joined by commas; an address without a scheme or a leading
slash is read under the site's base), for example
`VITE_ENGINE_PREVIEW=smartimposter=engines/smartimposter-ride-preview/pgmaps-engine.js npm run dev`.
Every page that asks for that engine then gets the preview.
