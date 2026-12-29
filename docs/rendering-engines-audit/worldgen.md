# threejs-worldgen as the PGMaps VIA renderer: audit (30 Nov 2026)

Repo `/home/user/threejs-worldgen`, branch `claude/zen-heisenberg-t8lazw`, four commits on top of `7ec05d5`
(not pushed). Everything measured here ran on a 4-CPU container with **no GPU** (WebGL2 through ANGLE/SwiftShader in
headless Chromium; WebGPU through SwiftShader lost its device after ~190 s of startup, so all browser runs used
`&webgl`). GPU wall-clock times below are SwiftShader's and say nothing about real hardware; what is real here: JS CPU
time (CDP profiles), work counts (renderer.info draws/triangles), bytes (renderer.info.memory), and pure-function
timings in Node.

No real PGMaps scene package was available (none in either repo or the Drive copy), so I wrote a generator that
shapes a package as `engineCapture.ts`/`scenePackage.ts` do (terrain at max(15, R/400) m, `farTerrain` to 15 km at
60 m, `skylineTerrain` to 25 km, stems in PGMaps' `forestBands` 4/9/24/80 m spacings, cover/canopy per post, a lake,
two openings): `scratchpad/wg/mkpkg.mjs`.
- `small.json`: 5.9 MB JSON, 22,127 stems to 1.2 km, terrain 401² + farTerrain 501².
- `big.json`: 13.7 MB, 46,474 stems to 4.5 km, terrain 669² + farTerrain 501² + skylineTerrain 501² (to 25 km).
Harness: `scratchpad/wg/run.cjs` (loads the page from a production build, optional CDP profile, posts a
`pgmaps-capture` like PGMaps does, counts every `renderer.render` with own/nested draw calls and triangles, dumps
`renderer.info.memory`), `prof.mjs` / `prof2.mjs` (profile summaries).

## 1. What the renderer does today

Build (`example/pgmaps-scene.ts` `build`, :331-):
1. `buildGround` (:346; `pgmaps-ground.ts`): terrain meshes for the three grids + apron, cover/canopy/burn shading,
   class rasters, water (`WaterPrepass` + planar `reflector()`, `pgmaps-ground.ts:1516-1523`).
2. `standLayers` (:370; `pgmaps-trees.ts`): stems within 600 m go to the scatter; each species × height class
   (`TREE_HEIGHT_LADDER`) is grown by space colonisation (`createVegetationLayers`, then a second
   `generateTreeLevels` for the coarse mesh, `pgmaps-trees.ts:280`) and baked to a 7×7×128 px impostor
   (`impostor: { size: 896, frames: 7, mipmaps: 'coverage' }`, :275): 2 passes × 49 views, `compileAsync` per pass,
   GPU read-back, CPU coverage mips. Cached per page (not across pages/workers).
3. `buildFarForest` (:395; `pgmaps-far-forest.ts`): CPU-generated card and patch atlases (once per page), stand
   patches on a 30 m grid out to `SLAB_MAX` 12 km (the loop at :997 visits 800 × 800 cells), the card band (real-density
   single trees to 2.5 km, capped at 450k), the canopy surface mesh.
4. First frames: every pipeline compiles (scatter drawn uncull'd for 3 frames), `pgmaps-engine-ready` after
   >2 frames with every stem streamed (or 120 frames).

Capture (`example/pgmaps-capture.ts`): settle (wait for build) → code stem classes into yaws, rasterise class layers →
per frame: `scatter.update(Infinity)` (:946), `compileAsync` (final, :949), 3-4 warm-up renders, N jittered samples
summed on the GPU (:971), three flat passes (ground class, screened, zones), one async read-back per target (:1068),
PNG encode (:1128). Every picture render is: water prepass (whole opaque scene again) + sun shadow map + planar
reflector (whole scene again) + main pass + bloom chain.

Measured on the synthetic packages (this container):
- Far forest built: 220,847 stand patches to 12 km, 419,317 single stems, canopy 453,704 triangles (small) /
  632,456 (big). Near stand: 18,923 stems, 15 grown classes (5 species × 3 heights).
- GPU memory after build (renderer.info.memory, small): textures 549 MB before my fix (453 MB after), vertex
  attributes 217 MB, index 22 MB; 105 programs. JS heap 322 MB.
- JS CPU of the build (big package, CDP profile, synchronous parts): `build()` 5.8 s, of it `buildFarForest` 3.4 s
  (canopyGeometry 1.0 s, patch atlas 0.58 s, card atlas 0.39 s, the slab loop and card band most of the rest),
  `buildGround` 2.1 s, `createVegetationLayers` 1.8 s (tree growth 1.6 s), `coverageMips` 1.6 s. First frames after
  the build: three's NodeBuilder (TSL → GLSL) 7.0 s of JS, buffer uploads 15.7 s and program links 12.3 s (the last two
  are SwiftShader/ANGLE cost, not representative).
- Tree growth alone (Node, 24 classes of 6 species at 11-31 m): 260 ms for full + simplified meshes; the separate
  coarse-mesh call regrows the same skeleton: +115 ms.
- One `active` capture, 1 frame 320×180, small package: 310 s wall, of which 135 s "passes" (waiting on the GPU
  read-back) and < 0.3 s of the capture's own CPU stages (classes 114 ms, compile 64, settle 58, figures 38, png 7).
- **Work per picture render** (renderer.info around every `renderer.render`, own vs nested draws; the capture's
  384×180 guarded picture): water prepass 98 draws / 15.94M triangles (half resolution, whole opaque scene), sun
  shadow map 12 / 7.36M, **the shadow map again inside the planar reflector** 12 / 7.36M, reflector 98 / 15.94M, main
  pass 99 / 16.05M, then bloom. The main pass is 26% of the triangles. Of each scene pass's ~16M triangles, the near
  trees' full and simplified meshes are most (a Douglas-fir's full mesh ≈ 29k triangles, bark and leaves; ~250 full-detail trees in view); the far
  forest's 640k quads, the canopy (0.45M) and terrain grids (~1M) are the rest. The flat passes: ground class 5 draws /
  1.06M, screened 93 / 15.97M.

Where a real capture's 48-71 s (and the two 180 s timeouts) go, by these counts (ESTIMATE, from the code path and
the work counts, not timed on a GPU): the capture's CPU stages are well under a second; the build's JS is a few
seconds; the rest is GPU work: ~20 impostor bakes, shader compiles of ~100 programs, and per picture render several
whole-scene passes over 640k far-forest instances, times (warm-up + samples) × frames. With `final` and 8-24 samples
on 2-3 frames that is 30-90 picture renders, each 4 scene passes.

## 2. Findings, ranked by expected gain per effort

1. **Reliability: the capture's 120 s sample budget ignored PGMaps' clock** (MEASURED in code; reliability).
   PGMaps' road-view bridge (`ExternalRoadRenderer.tsx`, `CAPTURE_TIMEOUT_MS = 180_000`) starts its timer when it
   *posts the scene*: build + first frame + capture all count. The engine's budget (`CAPTURE_BUDGET_MS`) started when
   the scene was settled and its 170 s watchdog when the capture message arrived (after the build). Any build over ~50
   s therefore let the samples run past PGMaps' deadline: the reply came after PGMaps had given up, which is exactly
   "did not finish the capture in 180 s" (egmont-point-vp01, marblehead-vp7-lardeau-flats; captain-island took 161 s).
   **Fixed** (engine side, commit `867a2e1`): requests may carry `timeLeftMs`; PGMaps must send it (below).
2. **Per picture render the whole scene is drawn 3 times and the shadow map twice** (MEASURED counts; efficiency):
   water prepass, planar reflector, main pass (16M triangles each here), and the sun's shadow map once for the main
   camera and again for the reflector's camera (three updates a shadow per camera per frame). **The duplicate shadow is
   fixed** (commit `182d6e5`): 62.7M → 55.3M triangles per picture render. In `final` the reflector runs at full
   resolution for every jittered sample. Rendering the reflection (and the prepass) once per
   frame and reusing it for that frame's samples would cut roughly a third to a half of the per-sample GPU work
   (ESTIMATE: from the pass counts; the reflection is blurred anyway, a sub-pixel jitter in it is invisible). Needs a
   GPU to time and an image diff to accept. Size M.
3. **Impostor bakes and tree growth are redone in every new page/worker** (ESTIMATE; efficiency). The class cache is
   module-level, so the library run (a page per case) and any fresh PGMaps worker grow and bake every class again
   (~20 bakes, each 98 views + 2 compiles + a read-back). The bakes are deterministic (seeded recipes, fixed ladder):
   cache the coarse/simplified/full geometry and the read-back atlas (with its mips) in IndexedDB/OPFS keyed by
   recipe + seed + package version. Saves the whole `growing …` phase on the second capture of any species mix (in
   the SwiftShader run 50 s of 130 s build; on a real GPU, a few seconds). Size M.
4. **Coverage mips cost ~1.6 s of build CPU** (MEASURED; efficiency). **Fixed** (commit `1f1915a`), 6.3× faster,
   byte-identical.
5. **Unused impostor render targets held for the page's life** (MEASURED; memory). **Fixed** (commit `02fee2b`):
   -96 MB of GPU textures for 15 classes.
6. **Far forest is built to 12 km whatever the frames see** (MEASURED counts; efficiency/memory). 220k patches and
   419k cards are built and uploaded for a full circle (the slab loop visits 640k cells, :997) although a capture's
   frames see 40-140° of it, and the live view the 600 m stand. The vertex attributes are 217 MB. Building the slabs
   and card band only inside the request's bearings (+ margin) when the package is a capture's (it carries its own
   frames' bearings in the camera) would cut both by ~2-4× (ESTIMATE from the angular share). Size M; needs a rule for
   the live view's turns.
7. **Shader compiles: ~7 s of NodeBuilder JS on first frames** (MEASURED here, CPU; efficiency). Each class's
   `createVegetationLayers` makes fresh bark/leaf/fruit materials plus albedo/normal bake copies; buildBin then throws
   the live ones away for the species' first set. Passing the species' shared materials into the bake (and reusing bake
   materials per species) would cut node builds per class from ~9 to ~0. Size S-M.
8. **The coarse mesh regrows each class's skeleton** (MEASURED: +115 ms per 24 classes; efficiency). Ask
   `generateTreeLevels` for all three details at once (an option on `createVegetationLayers`). Size S; small gain.
9. **Water prepass draws cards and slabs as full quads** (code reading; quality). The prepass's override material
   carries `alphaTest` but its opacity is 1, so far-forest cards and slabs write rectangle depths: water absorption and
   the screen-space reflection behind trees near a shore see boxes. Needs a GPU image to judge; Size S.
10. **Memory: the package is held as plain JS arrays** (`unpackArrays` turns PGMaps' Float64Arrays back into
    number|null arrays; ~2.3M elements for `big.json`, 2-3× the bytes of typed arrays) and kept on `current.pkg` for
    the scene's life (needed for the key and the capture). ESTIMATE, Size M (every reader takes `ArrayLike`).
11. Quality items from the 13 Nov diagnosis — already done before this audit (git log): coverage-preserving mips on
    every impostor and far atlas (`d93c372`), water F0 0.02 and Cox-Munk roughness (`pgmaps-ground.ts:1543`), stand
    impostors + canopy surface past a VNS-style dissolve, grey-green far palettes, real crown widths (`f7685ad`),
    streamed live tree tiles (`7ec05d5`). Not re-measured against the 3.5-6.5 km targets: that needs a real package
    and the reference crops; software rendering would give the right image, only slowly.

12. Observation, not explained: in each captured frame the first of the 3 warm-up `pipeline.render()` calls drew only
    the output quad (no scene render nested in it); the scene was drawn by the 2nd and 3rd. Worth a look before trimming
    warm-up renders (a cheap win if the first is always empty, a bug if it should not be).

Reliability notes: a capture can still hang only where the GPU never completes a read-back (`readRenderTargetPixelsAsync`
has no timeout); the watchdog now answers before PGMaps' deadline when `timeLeftMs` is sent. `settled()` polls every
50 ms for the build (fine). A WebGPU device loss during a capture surfaces through the pacer.

## 3. What I changed (branch `claude/zen-heisenberg-t8lazw`)

- `867a2e1` **PGMaps capture: stop the samples in time for the caller's own deadline.** New
  `example/pgmaps-capture-clock.ts` (pure, tested): `replyDeadline(arrivedAt, timeLeftMs)`,
  `sampleDeadline(settledAt, budget, replyBy, frames)` (keeps 5 s + 3 s/frame for the flat passes, read-backs, PNG and
  the next frames' warm-up; never before the first sample), `watchdogDelay`. The scene passes the request's arrival
  time and `timeLeftMs` to the capturer; the hello advertises `capture-time-left-v1`; the sheet's note says when the
  caller's time, not the budget, cut the samples. Without `timeLeftMs` nothing changes (BackgroundRenders waits 15 min
  and should keep its samples). Tests: `example/pgmaps-capture-clock.test.ts` (3).
  **PGMaps side still to do** (2 lines in `ExternalRoadRenderer.tsx`, not committed: out of my repo): record
  `startedAt` when `capture()` is called, and before `post(request, …)` set
  `request.timeLeftMs = CAPTURE_TIMEOUT_MS - (performance.now() - startedAt)` when the engine accepts
  `capture-time-left-v1`.
- `1f1915a` **scatter: coverage mips 6× faster, byte for byte the same.** Unrolled 2×2 box filter (it allocated five
  arrays per texel) and 256-bin alpha histograms for the per-cell coverage bisection. Impostor-sized atlas (7×7 × 128
  px tree sprites, Node 22, best of 20): 84.3 → 13.4 ms; SHA-256 of all levels identical before/after (impostor atlas,
  and a 64×128 card atlas at alpha tests 0.5 and 0.3). New test: byte path == texel path for coverageScale.
- `02fee2b` **scatter: free an impostor's baked colour target once its read-back replaces it.** Small package, WebGL2
  build, `renderer.info.memory` after build: render targets 55 → 40, textures 136 → 106, texturesSize 549.2 → 452.8 MB
  (-96.3 MB = 15 × 896² × 4 B × colour+depth). Test with a stand-in renderer (fails on the old code).
- `182d6e5` **PGMaps scene: draw the sun's shadow map once per picture, not again for the lake's mirror.**
  `prepareFrame` marks the sun's and moon's shadow for one update (autoUpdate off, needsUpdate on); the picture's own
  render draws it and the reflector reuses it. Counted on one 320×180 capture: shadow renders per picture 2 → 1,
  triangles per picture render 62.7M → 55.3M (-12%), the capture's draws 763 → 739, triangles 142.4M → 127.6M. Image:
  mean colour moved 0.06/255 (two runs of the old code differ by 2.4/255 mean absolute from wind and sky time), the
  shadowed ground's luma identical (89.39): `worldgen-img/capture-shadow-once-before-after.png`. On a GPU this is
  ~one shadow pass of near-tree geometry less per picture (ESTIMATE: 7.4M triangles of ~55M; its time share depends on
  the GPU).
- All: `npm run typecheck` clean, `npm test` 528/528 (after each commit), `biome check` on touched files: no new warnings/errors.

Images: `worldgen-img/synthetic-capture-320x180-swiftshader.png` (the synthetic package's capture before the
fixes); `capture-before-after-impostor-dispose.png` (old build vs build with the impostor-target fix: same picture
but wind); `capture-shadow-once-before-after.png`; the per-render counts `cnt-renders.json` (before) and
`shadow-renders.json` (after). Note the pale trunks mid-distance are the synthetic package's aspens (a large share by
construction), not evidence for or against the "white specks" item.

## 4. Next, with sizes, and what needs a real GPU

- PGMaps: send `timeLeftMs` (S). Then re-run egmont-point-vp01 and marblehead-vp7 on the library harness; expect a
  reply with fewer samples instead of a timeout. Also log `lastSummary.timings` per case in `run-log.jsonl` so the
  next comparison has a per-stage split from real hardware (the engine already computes it).
- Reflection/prepass once per frame in `final` (M; GPU timing + image diff needed).
- Persistent bake cache (IndexedDB/OPFS) for grown classes and atlases (M; measurable here as skipped work).
- Bearing-limited far forest for capture packages (M; counts measurable here; check seams on a GPU).
- Shared materials for bakes (S-M; NodeBuilder JS measurable here).
- Water prepass alpha (S; image on a GPU or a long SwiftShader run).
- Far-forest metrics vs the 3.5-6.5 km targets with a real package (needs the package; SwiftShader can render it at
  ~10 min per small frame).

## 5. Off-client / server angle

The engine already runs as a worker on an OffscreenCanvas speaking postMessage (`pgmaps-worker.ts`,
`npm run build:pgmaps-worker`), and a page build drives the same protocol: a headless Chromium driven by Playwright
(as my harness does) is a working server host today. What blocks a useful server:
- **A GPU.** SwiftShader renders correct images but is unusable for production: here startup took ~150 s (sky LUTs),
  build 130-300 s, and one 320×180 `active` frame 310 s. A Linux box with an NVIDIA/AMD GPU and Chrome's Vulkan
  backend (`--enable-unsafe-webgpu --enable-features=Vulkan`, headless=new) is needed; worth testing that WebGPU (not
  only WebGL2) runs headless there, since WebGPU died under SwiftShader here.
- **Package transfer:** capture packages are 6-14 MB as JSON for my synthetic cases (real ones with `stand` grids and a
  final real-density stand are larger); PGMaps already has a packed-array path (`pgmaps-packed.ts`).
- **Determinism and caching:** everything is seeded, so a server could keep the grown classes and atlases warm across
  jobs (finding 3), which a browser tab cannot.
- **Throughput:** one capture holds the GPU for ~1 min; a queue per GPU, with the build cached per package key
  (`scenePackageKey` already exists) for repeated captures of one view.

---

# Round 2 (30 Nov 2026): working through the plan

Branch `claude/zen-heisenberg-t8lazw`, each commit pushed. Same container (4 CPUs shared with other agents' browsers:
load average 12-26 during these runs, so SwiftShader wall times are even less meaningful than in round 1). Harness:
`scratchpad/wg/cap.cjs` (production build of the page, optional frozen `performance.now()` during a capture so wind
and sky time are the same for A/B captures, per-render draw/triangle counts, every three.js node build with its
material and time, repeated visits in one browser context for cache tests, real packages from `{type, base64}` inputs).
Noise floor of a frozen A/B: the same request twice in one page (`every` vs `every2`) differs by mean 0.010/255,
max 1/255, 1,001 of 32,400 pixels.

| # | item | status | commit |
|---|---|---|---|
| 5 | first warm-up drew no scene | done | `8305a01` |
| 1 | mirror + prepass reused across samples | done | `68ad31d` |
| 6 | per-stage watchdogs | done | `34c3ff1`, fix `45cbc2d` (+ `d1ca669`) |
| 2 | IndexedDB cache of grown trees and atlases | done | `1e3fee8` |
| 3 | far forest only in the frames' bearings | done (engine side; PGMaps 8d2a97d6 sends it) | `28409dd` |
| 4 | share materials/programs between bakes | measured, not changed (needs a scatter change) | – |
| 8 | water trial settings into source (photo look only) | done | `54c4419` |
| 7 | tone calibration | not done (see below) | – |
| add-on | `packed-arrays-v2` decoder | done | `de552e1` |

## 5. The first warm-up render drew no scene — done (`8305a01`)

Cause (read in three r186): a pass node (`PassNode`, the pipeline's scene pass) redraws once per node frame, and the
node frame only advances with the animation loop. A capture's first warm-up render came in the same node frame as the
live view's last render, so it only re-composited the live picture. The same applied to the WebGL fallback's samples
(read back one by one): a sample drawn before the display's next frame was the previous sample's picture with its jitter
lost. Fix: every capture render starts a node frame (the `newFrame` the GPU-summed samples already used).
Evidence: per-render counts of one final frame (4 warm-ups + 8 samples): before, the first warm-up was a "Render
Pipeline" with no scene render under it (1 draw); after, all 12 pictures draw the main scene (99 draws, 16M triangles
each). Sequence: `| P S R M | P S R M | …` 12 times.

## 1. Lake mirror + water prepass once per few samples — done (`68ad31d`)

A final frame's samples move the camera by under a pixel and the planar mirror is sampled at each water pixel's own
screen position, so the mirror and the depth/normal prepass drawn for one sample hold for its neighbours to that
fraction. They are now redrawn on `WATER_REDRAWS` = 4 of a frame's samples (spread evenly; three's reflector update set
to `none`, the prepass skipped) and kept for the others; `waterRedraws` on the request overrides (0 = every sample).
- Counts (240×135, 8 samples, one frame, synthetic package with a lake): prepass renders 12 → 8, mirror renders 12 → 8,
  capture triangles 704M → 584M (−17%), draws 3,952 → 3,180. With the default 24 samples: 28 → 8 mirror renders and
  28 → 8 prepass renders per frame (ESTIMATE from the same per-render counts: −0.5 of the capture's triangles).
- Image: every-sample vs 4-redraw capture in one page with frozen time: mean 0.006/255, max 1/255, 605 pixels by one
  level — inside the noise floor above (`worldgen-img/r2-water-every-sample.png`, `r2-water-4-redraws.png`).
- GPU time on real hardware: needs a GPU (ESTIMATE: the mirror and prepass are each about as many triangles as the
  picture, so roughly a third to a half of a sample's geometry work).

## 6. Per-stage watchdogs — done (`34c3ff1`, `d1ca669`)

- **Mistake, fixed in `45cbc2d`:** I committed `34c3ff1` on unit tests alone. Its default timers called `setTimeout`
  as another object's method, which Node accepts and browsers reject ("Illegal invocation"): every build failed at
  "building the ground" in the browser for about an hour on the branch, until the headless smoke run showed it. The
  fix wraps them, with a test that runs them under a browser-like `setTimeout`. Browser-check before committing
  anything that runs in the page.
- `pgmaps-stage.ts`: `within(work, ms, stage)` and a stage tracker. Capture: each GPU wait (compile, sample read-back,
  queue finishing, pass read-backs, PNG) 120 s or what is left of the caller's `timeLeftMs`; waiting for a build in
  progress, the caller's time or 170 s. Build: each class's grow-and-bake 120 s, the ground 180 s. A limit that runs out
  fails with the stage named ("The capture stopped at frame 2 of 3: reading back the picture and its passes", "The
  scene's build stopped at growing and baking spruce (22 m)"); this also frees the capture queue, which a hung capture
  used to block for every later capture. The watchdog's message names the stage too. Tests: `pgmaps-stage.test.ts`.
- `d1ca669` (found while testing): with `timeLeftMs` the watchdog was still capped at 170 s, so a caller that waits
  longer (PGMaps' background renders: 15 min; a slow GPU's final render) got an error while the capture was on its
  way (here: a 277 s SwiftShader capture). It now follows the caller's deadline.
- Not limited: `captureOptions`' wait for the frames in flight to drain (a timeout there would leave the live loop
  held; left as is). A hung WebGPU queue already surfaces through the pacer.

## 4. Shader generation — measured; the fix is a scatter change, not bake materials

Every node build three.js made in one page (cold build + three final captures), by material:

| material | builds | distinct materials | ms (this container) |
|---|---|---|---|
| bark | 225 | 34 | 7,225 |
| leaves | 225 | 34 | 6,276 |
| MeshStandardNodeMaterial (impostors, bake copies) | 117 | 16 | 3,164 |
| water prepass (override) | 152 | 1 | 1,197 |
| water (waves) | 3 | 1 | 804 |
| shadow | 36 | 1 | 519 |
| everything else | 83 | – | ~1,100 |
| **total** | **841** | | **20,298** (138 programs, 504 builder states) |

The bakes are not the cost (their materials are plain meshes and share builder states). The cost is that three keys a
node build by the object's uuid for every `InstancedMesh` (`RenderObject.getCacheKey`: "TODO" in three), and the
scatter draws each class × level × material part as its own `InstancedMesh` pool (54 here): each pool builds its bark
and leaf shaders again in every render context (picture, shadow, prepass override, mirror, capture sizes): 34 materials
→ 450 builds, 13.5 s of JavaScript here. The far forest and impostors avoid it by drawing `Mesh` + instanced attributes.
Fix (not done, size L): draw the scatter's mesh levels the same way (the instance transform read from an instanced
attribute in the tree materials' position and normal nodes), so a material builds once per render context instead of
once per pool: 450 bark/leaf builds would become ~4 materials × contexts (ESTIMATE from these counts: about −10 s of
build JavaScript here, a few seconds on a desktop). It touches the tree materials' wind and position nodes, shadows and
the impostor cross-fade, so it needs a GPU check; worth its own change.

## 2. IndexedDB cache of grown trees and impostor atlases — done (`1e3fee8`)

- threejs-scatter: `bakeImpostor(…, { keepAtlas: true })` also reads the surface atlas back and returns both atlases as
  bytes; `impostorFromAtlas(atlas, options)` rebuilds the same impostor without drawing.
- threejs-trees: `createVegetationLayers({ cache, cacheVersion })` reads a variant (both mesh levels with bounds, the
  impostor atlases) from any `{ get, put }` store, keyed by params, seed, detail, impostor options, three's revision
  and a version.
- PGMaps scene: `pgmaps-tree-cache.ts`, IndexedDB (pages and workers), keyed by the scene's build version, at most 96
  entries (LRU), the coarse level too, `?treecache=0` off, `pgmaps.treeCache` counters.
- Evidence (two visits in one browser context, frozen clock): cold 30 misses / 30 writes, warm 30 hits; "growing" to
  far forest 53.5 s → 4.0 s here (SwiftShader on a loaded CPU, so the bake share is exaggerated; on a GPU the saving is
  the class growth (~0.3-1 s of JS for 20 classes, round 1) plus the bakes' compiles and read-backs: ESTIMATE a few
  seconds). Warm capture vs cold capture: 1 pixel of 32,400 by one level (`worldgen-img/r2-cache-cold.png`,
  `r2-cache-warm.png`). Bark/leaf node builds 225 → 180 (no bake copies). Storage: ~8-10 MB a class (two mesh levels,
  4.3 MB colour atlas with mips, 3.2 MB surface atlas).

## 3. Far forest only toward the frames — done (`28409dd`; PGMaps sends `captureBearings` since 8d2a97d6)

With `captureBearings` on a capture's package (`capture-bearings-v1`) the stand patches, the 2.5 km card band and the
package's far cards are built only in the frames' span plus 8° each side. Each patch and card-band cell now draws from
its own generator so any part of the circle is exactly the full circle's forest there (a one-time reshuffle of the
random layout, same statistics; unit-tested). buildFarForest CPU time, Node, stand-in ground, real capture packages with
their frames' bearings:

| package | full circle | toward frames | patches | cards |
|---|---|---|---|---|
| Salisbury VP2 (79°) | 3,088 ms | 1,761 ms | 326,811 → 65,255 | 258,897 → 2,928 |
| Marblehead VP2 (119°) | 2,801 ms | 1,911 ms | 312,162 → 157,993 | 406,323 → 193,156 |
| Gun Lake VPT1 (60°) | 3,818 ms | 1,994 ms | 245,652 → 28,920 | 277,247 → 26,832 |

GPU instances and buffer bytes fall in the same proportion (patches 48 B, cards 28 B + 4 B each). The canopy surface
(0.45-0.72M triangles, still the full circle) is most of the remaining time: next step. Image: a capture toward the span
vs the full circle (frozen clock): 9 of 32,400 pixels by ≤ 2 levels (`worldgen-img/r2-span-capture.png`).

## Add-on: `packed-arrays-v2` — done (`de552e1`)

`unpackArrays` reads PGMaps' narrowed arrays (`{ $packed, data, nullValue, divisor? }`) and the hello lists the
capability. Round trip with PGMaps' own `narrowNumbers` on the real Salisbury VP2 and Gun Lake VPT1 capture packages:
16/16 arrays back value for value; posted arrays 51.8 → 17.5 MB and 50.5 → 17.4 MB.

## 8. Water trial settings in source — done (`54c4419`), photo look only

`PHOTO_WATER` in `pgmaps-ground.ts` holds the trial's v6 values; the four material changes the trial patched for every
look are uniforms in `packages/water` whose defaults reproduce the old maths exactly (×1, +0, floor 0), and the planar
blur's 15 taps keep the old Gaussian spread (σ = half the blur; with blur 0, the VIA mirror, every tap is one point).
The VIA look sets its old values, so VIA and other water users are unchanged by construction (not re-rendered).
Captain Island's frozen trial inputs (1.47M-stem stand, 2 m/s, clear air), 3 frames at 0.3 scale, 2 samples, the
trial's boxes on the 900×268 panorama:

| box | page 27 | trial before | **ours before** | trial v6 | **ours after** |
|---|---|---|---|---|---|
| central luma / RGB | 85.4 / [58,92,103] | 123.5 / [93,129,156] | **124.7 / [94,130,157]** | 86.4 / [58,93,106] | **88.3 / [59,95,108]** |
| near luma | 81.5 | 96.0 | 94.9 | 76.0 | **76.0** |
| right luma | 88.3 | 111.7 | 111.2 | 80.1 | **80.2** |
| reflected shore luma / rc | 95.0 / 13.5 | 113.5 / 4.9 | 115.8 / 5.6 | 92.0 / 2.9 | **93.3 / 2.8** |

Ours reproduces the trial's numbers before and after (row contrasts are lower at 0.3 scale for both). Images:
`worldgen-img/r2-p27-water-before-after.png`. Not met, as in the trial: glints (p99 102 vs 134) and the reflected
shore's broken structure (rc 2.8 vs 13.5); the coordinator's targets (ripple ~5.5, shore rc ~13) need more than these
settings: a wave normal that breaks the mirror image into streaks rather than darkening it (next step, M).

## 7. Tone calibration — not done; measured, and a decision is needed first

- Real packages render here only at small scale and ~40 min a case on this loaded CPU, and metrics.py's distance bands
  need its DEM depth tool (`tools/depth.ts` at the Mac's paths), so a per-band calibration loop over several cases was
  not possible in this session.
- What I measured on Captain Island (the trial's photo look, the current build, a crude forest mask above the
  waterline): worldgen forest RGB [35,40,37], luma 39, saturation 0.35; page 27's VNS render [33,46,33], luma 42,
  saturation 0.49. The "near-black" of the 17 Nov library run (bands #121a18-#1c281f against the reference
  #2d3f46-#37454a) is not what the current build draws here: brightness is now close; the gap is hue and saturation
  (ours grey-green, VNS green).
- The conflict: the 13 Nov proposal set the far-forest target at saturation ≤ 0.2 (photos, Board render) and the
  photo palette was desaturated for it (`SPECIES_PHOTO`); the VNS references measure 0.31-0.49 (results.md §3,
  Captain Island and Salisbury). Which reference each look matches is the user's call: VIA look → VNS (saturated,
  `SPECIES_VIA`), photo look → photographs? With that decided, the calibration is: render the four real packages per
  look at a common scale, compute metrics.py bands with depth from the capture reply's own `depth` (the engine returns
  it per pixel, so no DEM tool is needed), and fit the palette and `CANOPY_TONE` per band. Size M, best on a GPU host.

## Round 2: what's next and what needs a GPU

- Needs a GPU to time: the mirror/prepass reuse (counts say −17% of a final capture's triangles at 8 samples, about
  half at 24), the far forest toward the frames (fewer instances and bytes; CPU measured), the cache's warm build on a
  real GPU (bakes are emulated here).
- Next, by gain per effort: the canopy surface toward the frames too (most of the far forest's remaining build time,
  S); scatter mesh levels as `Mesh` + instanced attributes to stop per-pool shader builds (L, ~10 s of JS here);
  tone calibration once the user picks the reference per look (M); water streaks that break the reflected shore (M).
- Protocol (scratchpad/shared/protocol-notes.md): `capture-bearings-v1` and `packed-arrays-v2` are both accepted now;
  `waterRedraws` is an optional request field.
- Harness: `scratchpad/wg/cap.cjs` (`--freezeall` makes captures reproducible across page loads: two full-circle
  pages differ by 1 pixel of 32,400), `bench/far.ts` (buildFarForest CPU on real packages), `v2/roundtrip.ts`
  (packed-arrays-v2 against PGMaps' encoder), `watermetrics.py` (the trial's water boxes).
