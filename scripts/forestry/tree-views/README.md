# Road view tree test views

## Compiled native trees

`npm run tree-lab:compile` bakes the native stopped-view meshes into colour and surface cards at eight bearings per variant. The usual dev and production builds run this step. The generated `src/pages/dev-forestry/treeCards.generated/index.json` records the species, drawing, variant, layout, triangle counts and SHA-256 digests. Keep the compiler and its source meshes together when comparing changes. Generated files stay out of Git. Restart Vite after regenerating them.

With the PGMaps dev server running, check the decoded bytes and the corrupt-download fallback in Chromium.

```sh
PGMAPS_TEST_URL=http://127.0.0.1:5173 node scripts/forestry/tree-views/compiled.mjs
```

Use the actual Vite origin and set `CHROMIUM_PATH` for a non-default Chrome installation. The test starts two simultaneous requests in a fresh page for each path and checks that they share one download and the same atlas. It reports local elapsed times including transfer and decompression. Network latency and cache state affect the result. This check exercises Vite source modules. Run the road views below as a separate end-to-end check.

## Pinned Forest Tree Lab inputs

PGMaps uses the [Forest Tree Lab v0.1.0 release](https://github.com/ahzs645/forest-tree-lab/releases/tag/v0.1.0) to check its generated stand and supply the shared SmartImposter models. From the repository root, run the following after installing the dependencies and initializing the renderer submodules.

```sh
npm run tree-lab:sync
npm run engines:build
```

The first command caches `Forest-Tree-Lab-viewer.zip` in `tmp/forest-tree-lab/v0.1.0`. This archive includes the normalized drawing bank, species and atlas IDs, and the base worker revisions. The larger pack of reference exports is unnecessary for the road view. To work offline, point `PGMAPS_TREE_LAB_ARCHIVE` at an existing copy. A SHA-256 mismatch fails before decompression. Replace a corrupt cache with a verified copy or remove it and sync again.

- Native PGMaps still generates its meshes and foliage in the browser. The build checks both variants of all 29 drawings, their species, crown proportions, indexed geometry, colours and the spray sheet against the release. The app downloads no new models.
- SmartImposter reads the 38 corresponding meshes and the spray sheet directly from the verified bank. The landscape models and four third variants still come from PGMaps. The complete baker input including slot order must match one of two pinned byte hashes. Node 22 and 24 differ in the last decimal places of five local plants. All 62 models match at float32 precision. The worker bundle must match the exact bytes produced for that build.
- Worldgen and Nanite keep their own geometry and consume the same species IDs and dimensions through the road scene. All three workers build from the PGMaps submodules. The check verifies the archive's original revisions and the compatible submodule commits separately in `forest-tree-lab.ts`. When updating a worker, check its model compatibility and update only its runtime revision. The archive digest and viewer revisions stay tied to that release. The viewer's experimental Worldgen changes and its single-specimen adapters stay out of the road view.

The Pages build requires the pinned bank. A development checkout without a cache or an explicit archive can still build entirely from the native generator. Local model overrides are excluded from required builds. To upgrade, review the release, update the tag and digest in `scripts/forestry/forest-tree-lab.ts` together, reconcile any reported drawing or worker differences and repeat the road checks.

## Repeatable road checks

Start a frozen Vite server so a file change cannot reload the page halfway through a drive.

```sh
npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
```

In another terminal, run the matrix sequentially. Set `CHROMIUM_PATH` for a Chromium executable outside Playwright's Chrome channel. WebGPU is needed for the three external workers.

```sh
set -e
export PGMAPS_TREE_FIXTURE=1
for engine in pgmaps smartimposter worldgen nanite; do
  for route in hill valley; do
    npm run tree-lab:road -- "$engine" "$route"
  done
done
```

For Chromium on a CPU-only Linux runner, use a browser build that supports SwiftShader and WebGPU. Keep the Vulkan surface enabled so worker pixels reach the screenshots. These settings are for local test pages only.

```sh
export CHROMIUM_PATH=/usr/bin/chromium
export PGMAPS_CHROME_ARGS='["--enable-unsafe-webgpu","--ignore-gpu-blocklist","--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-gpu-watchdog","--disable-dev-shm-usage","--enable-features=Vulkan","--use-vulkan=swiftshader"]'
```

This opens the actual visual quality page on the Tabor and Purden routes with synthetic Terrarium elevations, a pine and spruce inventory, and empty ancillary geographic services. It uses a small viewport and half-scale worker previews. Omit `PGMAPS_TREE_FIXTURE` to use the live services and normal preview quality. Set `PGMAPS_TREE_PROBE_OUT` to keep separate result directories for different builds.

Check the start and settled images in `tmp/tree-streaming/` with the matching JSON traces. Native measures forest coverage against the same camera with its forest layer hidden and records nine synchronized redraws at each end. Workers report timing before screen recording starts. SmartImposter reports frame duration through GPU completion. Worldgen and Nanite report GPU queue completion latency. These measure different things. Compare a renderer against its own previous run on the same hardware and settings.

The worker probe holds a detail batch through a kilometre of movement. It checks for a retained generation, acknowledgements, visible frames and flashes during the subsequent tile swap. A flash pixel is more than 32 levels on average outside the range between the held and settled colours. A frame with 10% or more of the road view flashing fails. The trace also gives the worst local cell in a 4 by 4 grid, plus sample gaps. A large gap can hide a brief flash. Review the image sequence alongside the metrics.

Use `PGMAPS_TREE_SLOW_TILES=1` on a worker drive to hold the first replacement batch until the 30 second warning appears. The drive then checks that the warning clears and a subsequent batch succeeds. Set `PGMAPS_TREE_DRIVE_MS=60000` to cover the kilometre at 60 km/h on slow devices. By default the drive is accelerated to 16 seconds with the fixture or 8 seconds with live services.

For a clear sky from Worldgen's first frame, start Vite with `VITE_FORESTRY_WORLDGEN_URL='/engines/worldgen/pgmaps-engine.js?embed&cloudCover=0'`. The default road scene already requests zero cloud cover. This option also applies it during startup, before the worker receives that scene.

The worker probe requires at least three timing samples before it records the drive. It waits for three more compositor samples on either side of the tile release. Worldgen and Nanite must also advance by three GPU completions after the first queue report following the latest camera change. A report describes a new submission while its completion counter describes earlier work. Sampling too soon can compare the previous camera position to the final position and misclassify camera movement as a tile flash.

Use `PGMAPS_TREE_DRIVE_MS=60000` for one kilometre at 60 km/h. On software adapters that take several seconds per frame, use a slower drive such as `PGMAPS_TREE_DRIVE_MS=150000` so the recorder can sample each third of the movement. The fixture allows 15 minutes for the first worker build. Set `PGMAPS_TREE_SLOW_GPU=1` with the fixture to allow up to 30 minutes for startup and eight minutes for GPU samples. This option preserves the requested drive duration, sample counts and visual limits.

## Checking the Tree Lab exposure preset

Set `PGMAPS_TEST_EXPOSURE=1` on the road checks above. On a worker, the probe holds the final camera still, selects **Tree Lab**, switches to **+1 stop**, then restores **0 stops**. It checks the exposure ratio reported by the worker against the requested stops, the sun angles, the camera and the scene and tile messages. It waits for fresh frames before saving `-tree-lab.png`, `-plus-one-stop.png` and `-neutral.png`. Compare those files with `-settled.png` at the same position. Use a fresh browser context for the neutral starting exposure.

The trace records the worker readings in `exposure` and the mean brightness of the four canvas images in `frameLuma`. The preset must change brightness in the expected direction by more than the difference between the two neutral frames. The manual +1 stop must produce the brightest image. This catches a frozen canvas even when worker messages look correct.

Native PGMaps is the unchanged reference. Its check captures the loaded forest at both stations. For the separate comparison at three times of day, see [Tree Lab lighting](../../../docs/forestry-tree-lighting.md).

## Interactive native measurements

Fixed cameras on the road view, each measured the same way, so a change to how the stand is drawn
can be compared with what was there before. For each view: the picture stopped and moving, the
share of the view the drawn stand covers in each, and the time a frame takes.

A tree's drawn shape is screening evidence, not styling (see `screenCoverage.test.ts`). Those unit
tests pin one tree side-on; these views show what the same change does to a whole stand from a road.

## Running them

1. Start the receiver, which also serves the measuring script to the page:

   ```sh
   node scripts/forestry/tree-views/receive.mjs tmp/tree-views
   ```

2. Open `/dev/forestry/visual-quality` in a visible tab, and in its console:

   ```js
   const views = await import('http://127.0.0.1:48731/views.js')
   await views.openSample('Hwy 16 · Purden Lake')
   // wait until the road view no longer says "Preparing forest" or "Preliminary forest"
   console.table(await views.measureViews('before', 'purden'))
   ```

   Each view writes `<tag>-<scene>-<view>-still.jpg`, `-moving.jpg` and `.json` into the folder.

3. Make the change, reload, and run it again under another tag.

## Reading the figures

- **coverStill, coverMoving**: the percentage of pixels the stand's layer changes, found by drawing
  the frame with and without it. Tree shadows are part of that layer, so switch *Tree shadows* off
  in *View options* for a figure that is trees alone.
- **stillMs, movingMs, bareMs**: the median time to draw one frame and read a pixel back, with the
  near trees in detail, as cards, and with no stand. They are this machine's, with whatever else it
  is doing: compare runs taken minutes apart, not days.
- The tab must be visible. A hidden one draws about one frame a second and the look never turns.

## 15 November 2026, Hwy 16 · Purden Lake, 0.45 km along

An 860 × 862 px view, shadows off. Cover as moving / stopped (%), frame as moving / stopped (ms).

| View | Before: cover | Before: frame | Default after: cover | Default after: frame | Baked: cover | Baked: frame |
|---|---|---|---|---|---|---|
| along the road | 13.7 / 13.9 | 11.5 / 18.7 | 13.7 / 13.6 | 10.9 / 12.3 | 14.2 / 13.8 | 8.5 / 12.6 |
| side-on to the stand | 64.4 / 63.5 | 8.0 / 23.5 | 70.5 / 69.9 | 7.1 / 10.3 | 70.2 / 69.9 | 7.0 / 10.4 |
| quartering | 57.6 / 56.9 | 9.3 / 26.7 | 59.5 / 58.1 | 8.8 / 11.9 | 58.8 / 58.1 | 9.1 / 11.6 |
| toward the block | 58.8 / 59.2 | 7.5 / 16.7 | 63.2 / 62.8 | 5.8 / 9.7 | 64.2 / 62.8 | 5.7 / 9.0 |
| 30° down at the road | 0 / 0 | 3.4 / 10.9 | 0 / 0 | 3.3 / 6.9 | 0 / 0 | 2.8 / 6.3 |

What they show:

- **The baked cards screen as the drawn ones do**: within a point and a half in every view, and
  within a point of the stopped trees.
- **Cover rose 2 to 6 points over what was there before, in both styles.** That is the new
  drawings, not the baking: mostly the tall shrub, which is leaves to the ground where a thicket
  was drawn as small aspens on bare stems, and the young conifers and hemlock.
- **A stopped frame takes about half the time**: a tree built of bough cards is 40 to 50% fewer
  triangles than one built of solid sprays.
- **Skipping stems outside the view would save little here.** The last row draws all 170,000 stems
  with none of them in view: about 3 ms a frame against a little over 2 ms for no stand at all.

## 16 November 2026, the far hillside: Purden Lake from 5 km along, facing the block

The block is 2 to 4 km off across the lake. This is the view the far forest was worked on
(`docs/forestry-visual-quality.md`, **The far forest**).

```js
await views.seek(5000)
await views.faceBlock()
// once the forest is ready; the region is the hillside between the lake and the skyline
console.table([await views.measure('far', 'purden-5km', [0.15, 0.39, 0.96, 0.585])])
```

Same camera and the same 168,904 stems in every column. *Far cover* is the stand's cover inside the
region; *cut ground shown* is, of the block's ground showing with the stand off, the share still
showing with it on.

| | Before (main) | Default now | Baked from 3D |
|---|---|---|---|
| Far cover | 53.6% | 61.1% | 60.3% |
| Cut ground shown | 76.4% | 76.9% | 75.6% |
| Frame, moving / stopped | 9.9 / 16.4 ms | 9.2 / 9.0 ms | 7.3 / 8.4 ms |

What they show:

- **The canopy tiles close the hillside and leave the block alone.** Cover on the hillside rose
  seven points; the cut ground showing moved by less than half a point in the default style.
- **The baked far cards hide about a point more of the block** than the drawn ones, along its lower
  edge.
- **The frame costs no more than it did.** The three columns were taken an hour or more apart on a
  machine doing other work, so read them as "no slower", not as a speed-up.


## Checking the forest materials

Start the frozen server as above. The control check uses the real browser menus and records the environment messages PGMaps sends to each worker. It checks the BC forest floor, canopy and ground controls separately, then restores all three defaults.

```sh
for engine in nanite worldgen smartimposter
do
  PGMAPS_TREE_FIXTURE=1 PGMAPS_TEST_MATERIALS=1 npm run tree-lab:road -- "$engine" hill
done
```

This mode stops at message delivery. Run the standard drive separately to check tile transitions. Use the [Tree Lab landscape probes](https://github.com/ahzs645/forest-tree-lab#comparing-forest-materials) to measure the rendered pixel response. See [the comparison](../../../docs/forestry-tree-lighting.md#bc-forest-floor-and-independent-lighting).
