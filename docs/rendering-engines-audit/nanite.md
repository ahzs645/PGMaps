# Nanite Forest as PGMaps' engine: where a capture's time, bytes and failures go

Commits on `claude/zen-heisenberg-t8lazw` (not pushed): `87fd6fc`, `eedde31`, `442a972`, `e4c96a7`.

Repo: /home/user/threejs-nanites, branch `claude/zen-heisenberg-t8lazw`. Scope: the PGMaps scene path
(`examples/pgmaps-scene.ts`, `examples/pgmaps/*`) and the library parts it uses. All measurements here were made in
this container (4 CPUs shared with other agents, no GPU, WebGPU through SwiftShader). **No GPU time below is a real-GPU
number**; where a GPU cost is discussed it is a pass/byte count or a labelled estimate.

Line numbers refer to the branch tip (`examples/pgmaps-scene.ts` after my commits).

## How I measured (and an environment note)

- A synthetic package generator and page runners in `tools/tmp/pgmaps/` (gitignored, not committed): `make-package.mjs`
  (terrain 6 km at 20 m + far terrain 30 km at 120 m, 1.5-12k near stems in 2-5 species, aggregate far stems out to
  3-6 km), `run.mjs` (build + `&captureTest`), `run2.mjs` (a second package posted during the first build),
  `run-final.mjs` (a `quality: 'final'` capture with `syntheticStand`, live GPU-texture bytes).
- **In this container the WebGPU canvas cannot present**: Chrome logs `Could not find SharedImageBackingFactory ...
  WebgpuSwapChainTexture` and two frames later every `onSubmittedWorkDone` rejects with "A valid external Instance
  reference no longer exists" (the page reports `GPU completion failed`, i.e. a PGMaps "engine reported error"). This is
  the container's SwiftShader/Vulkan setup, not the adapter; the runners replace the canvas context with an offscreen
  texture (`tools/tmp/pgmaps/offscreen-canvas.js`) so the live loop and captures run. Worth knowing for anyone else
  trying to drive the engine headless here.
- Counting hooks injected into the page: render/compute passes and submits (`GPUCommandEncoder.beginRenderPass` etc.),
  live texture bytes (`GPUDevice.createTexture` / `GPUTexture.destroy`, size x layers x samples x texel, mips counted).

## 1. What the renderer does today (pipeline and where time / bytes go)

A Save in PGMaps (`engineFigureCapture`, PGMaps `DevForestryVisuals.tsx:5138`) posts a *capture package* (terrain to
the skyline, the phase's stand) and then a capture request (2-4 frames splitting a 2400 px width, `quality: 'final'`,
8 samples in the library runs, 24 by default, with a real-density stand). The engine:

1. `show` (`pgmaps-scene.ts:251`): hashes the package (`sceneKey`, ~25-50 ms for a 2.8 MB package); a different key
   tears down the drawing **and its WebGPU device** (`:283`) and builds anew.
2. `build` (`:477`), stages as `window.pgmaps.timing.build` reports them (small synthetic package, SwiftShader):

   | stage | ms here | what | thread / kind |
   |---|---|---|---|
   | cover | 13-70 | thin stems by ground cover | CPU |
   | device | 4-116 | adapter + `renderer.init` | |
   | terrain | 160-290 | grids, meshes | CPU |
   | masks | 1,040-1,510 | openings/crowns drawn into 2D canvases with blur (`terrain.ts:123`) | CPU, the engine's thread |
   | floorAndStand | 4,650-7,740 cold, 108-223 warm | tree types grown + DAG built, 3 workers here (`trees.ts`, `tree-worker.ts`): **0.9-2.7 s per type**, 40-46k triangles a type | worker CPU |
   | impostorBake + Gpu | 0.3-1.7 s + 19-21 s | 4 elevations x types into an 8192-wide half-float 4x MSAA atlas | GPU (SwiftShader: meaningless) |
   | impostorCoverage | 190-575 | atlas read back + coverage worker | GPU + worker |
   | farForest | 8.6-14 s | stand patches baked (`stand-patches.ts`), canopy field, 721k patch slabs for a 6 km wedge | GPU + CPU |
   | firstFrame | 1.3-6 s | **every pipeline compiled on first draw** (no `compileAsync` warm-up in this path) | GPU process |

3. Capture (`captureOnce`, `:1253`): the final stand (`finalStandDrawing`, `:1198`: merge 17 ms, thin 6-8 ms,
   `buildStand` 1.1-1.7 s with the new rungs, a **second** Nanite renderer and a **second** impostor bake + coverage),
   class rasters 83-111 ms, stem classes 154-174 ms, then per frame `FINAL_WARM` (6) + samples renders, each followed by
   `await settle()` (`:1095`: `onSubmittedWorkDone`, or 2 s), then 2 screened + 1 ground (+1 zone) flat passes, read back,
   decoded on the CPU (`classPixels`, `linearDepth`) and the picture PNG-encoded.
4. After the reply PGMaps posts its live (tile-streamed) package again with a new `liveTreeTiles.generation`
   (`ExternalRoadRenderer.tsx` capture -> `sendScene()`), whose hash therefore always differs: a full rebuild of the live
   view follows every capture.

Where the 46-82 s per case in results.md go (ESTIMATE; the engine's "s" in `run-library.mjs` also includes PGMaps'
own work: the skyline terrain load, VRI cover fetch, final-stand growth on PGMaps' thread, the 4 s waits, the sheet's
PNG/PDF export, which PGMaps does in ~5 s for its own map):
- a full build of the capture package: tree growth cold in a fresh page (54 types live, 8 more final, per the code's
  own comments; at 0.9-2.7 s per type on up to 6 workers that is ~10-25 s of wall time without the tree cache, which
  is off unless `treecache=1`), masks ~1 s, two impostor bakes (1.1-1.2 s and 1.6-1.9 s GPU on the Hwy 31 scene, per
  the comments), the far-forest bake, then first-frame shader compiles (no precompile);
- the capture's accumulation: (6 + 8) renders x 2-4 frames, each serialised behind `onSubmittedWorkDone`;
- CPU decode of the flat passes (0.5 s before this work, see 3.1) and PNG encode.

## 2. Findings, ranked by expected gain per effort

| # | finding | tag | kind | evidence |
|---|---|---|---|---|
| F1 | **Bake-only GPU memory is held for the drawing's life.** Each impostor atlas is two 8192 x 3584-4096 half-float targets at 4 samples with depth: per atlas ~3.4-3.9 GB as described (resolved colour + mips ~0.6-0.7 GB, MSAA colour ~1.9-2.1 GB, MSAA depth ~0.9-1.1 GB). Only the resolved colour is ever sampled after the bake. A final capture holds the live and the final atlas at once (~7.4 GB described, ~1.3 GB needed). On a shared-memory iGPU this is the most plausible way a capture loses its device ("engine reported error", a killed tab). | MEASURED (bytes) + ESTIMATE (the failure link) | reliability, memory | Fixed (3.4). Synthetic: live texture bytes at ready 846 -> 411 MB; during/after the final capture 1,619 -> 680 MB. In this container the first final-capture run that kept the bake memory died mid-capture ("Target page ... closed") while the freeing variant completed; one crash is not proof, the bytes are. |
| F2 | **Rebuild churn in the capture protocol.** Every capture is a build of the capture package; after the reply PGMaps re-posts the live package with a new tile generation (hashed into the key), so the live view is rebuilt in full, device and all; in a batch, the next view's package then waited behind that whole live build. | MEASURED (engine side: 56.0 -> 42.1 s in 3.3) / ESTIMATE (PGMaps side) | efficiency | Fixed in part (3.3): a superseded build stops. The rest needs PGMaps and engine changes (section 4). |
| F3 | **Cold tree growth** is the biggest CPU block of a build: 0.9-2.7 s per type in a worker (measured here under load), ~60 types per capture. The IndexedDB cache exists but is off unless `treecache=1`; the library runner's fresh profiles never benefit. | MEASURED (per type) / ESTIMATE (per case) | efficiency | `pgmaps.residual.lines` in the runs. |
| F4 | **No shader precompile on this path**: the first frame compiles every render and compute pipeline one after another (the demo's `warmup.ts` cut its load 17 -> 6 s by `compileAsync` during loading). Each rebuild (F2) destroys the device and compiles everything again. | ESTIMATE (from the demo's measured history) | efficiency | `firstFrame` 1.3-6 s here (SwiftShader). |
| F5 | **Capture frames are serialised**: `await settle()` after every accumulation render (`:1126`, `:1095`) waits for the GPU to go idle before the CPU encodes the next frame; tools/AGENTS.md itself warns this adds latency per frame. Keeping <= 2 frames in flight (as the live loop does) would overlap CPU encode with GPU work. Also, the 2 s timeout in `settle` lets frames pile up without bound on a GPU slower than 2 s a frame. | ESTIMATE | efficiency, reliability | code reading |
| F6 | **Patch bake made a full mip chain per tile** and cleared depth in separate passes. | MEASURED (passes) | efficiency | Fixed (3.2): 1,101 -> 347 render passes, same bytes. |
| F7 | **Flat-pass decode** did `2 **` per channel per pixel. | MEASURED (CPU) | efficiency | Fixed (3.1): 88.5 -> 6.4 ms per 1200 x 690 pass. |
| F8 | `buildMasks` draws every crown into 2D canvases with a blur filter: 1.0-1.5 s of the engine's thread per build. | MEASURED | efficiency | could be cached per package key or done once per stand in a worker |
| F9 | Far-forest quality against the 3.5-6.5 km targets (results.md, Nanite, gun-lake): VER 0.82 (target >= 1.3), shadow 0.098 (in 0.04-0.10), saturation 0.338 (target <= 0.2), canopy 0.587. Since then: diffuse canopy light restored (48ef636), viewing-gap clipping (c514793), streamed tiles. Water F0 is already 0.02 with Cox-Munk roughness (`water.ts:122-171`). The look grade (`LOOK_GRADE.via` chroma 0.3, `far-forest.ts:282`) applies to patches, canopy surface and stand trees past 1.2 km, not to the floor visible between crowns; a far band that is ~40% ground pixels keeps the ground's saturation. | MEASURED (old metrics) / ESTIMATE (cause) | quality | needs fresh captures through metrics.py on a GPU |

## 3. What I changed and committed

All with `npm run typecheck`, `npm run test:pgmaps` (116 tests pass, one of them new), `npm run build:pgmaps` /
`build:pgmaps-worker`.

### 3.1 `87fd6fc` PGMaps capture: class pixels from a half-float table
`classPixels` (`examples/pgmaps/capture-math.ts`) now reads a 65,536-entry byte table made once instead of
`Math.round(halfToFloat(h) * 255)` per channel. A new test checks all 65,536 halfs against the old arithmetic
(including NaN, infinities, negatives, > 1). Node, one 1200 x 690 pass (one of two frames of PGMaps' 2400 px framed
width), median of 7: **88.5 ms -> 6.4 ms**, bytes identical. Two or three passes per frame, 2-4 frames per capture:
~0.5 s of the engine's thread per capture.

### 3.2 `eedde31` PGMaps far forest: the patch bake in lean-bake's passes
The impostor bake's `leanBake` (one mip chain at the end, depth cleared by the tile's own pass) moved to
`examples/pgmaps/lean-bake.ts` and now also wraps `bakePatches` (`stand-patches.ts`), whose 8-bit targets made the
whole atlas's mip chain after every tile render (2 x 75 tiles for five species). Two-species package, everything up
to the far forest: **1,101 -> 347 render passes**; the patch atlas's albedo and normals hash identically at mip
levels 0, 1, 4, 8 (`&atlasdigest` now covers the patch atlas), as do the impostor atlases. GPU time saved on real
hardware: not measured (SwiftShader's stage time barely moved: 10.2 s vs 9.6 s); by pass count it is the same kind
of saving the impostor bake's leanBake measured at 0.4-1 s on the Hwy 31 scene (ESTIMATE).

### 3.3 `442a972` PGMaps scene: a build gives way to a newer package of other content
`build` checks at three points (after trees + floor, after the impostor bake/coverage, after the far forest) whether a
package with a different key waits; if so it disposes its renderer/device and listeners and stops (no engine error;
a `superseded` trace line), and the waiting package is built. The same package posted again still finishes and is
reused (`again`). SwiftShader, two synthetic packages, the second posted 20 s into the first's build: **second ready
42.1 s after its post vs 56.0 s before** (its own build ~32 s both times); same-content repost: reused, not aborted.

### 3.4 `e4c96a7` PGMaps bakes: free the multisampled colour and depth once baked
`lean-bake.ts` gains `withBakeDepth` (an explicit depth texture on the bake targets) and `releaseBake` (after the
coverage read-back: destroys the targets' MSAA colour textures and disposes their depth), used for both stand atlases
(`pgmaps-scene.ts:730`) and the patch atlas (`stand-patches.ts`). `window.pgmaps.timing.*.bakeBytesFreed` reports it;
`&bakememory=keep` restores the old behaviour exactly.
- Synthetic package + final capture (SwiftShader; live GPU-texture bytes from the createTexture/destroy hook):
  **846 -> 411 MB at ready; 1,619 -> 680 MB after the final capture** (peak 1,622 -> 1,048 MB).
- Real-size atlases, from three.js's texture descriptors (not measured on a GPU): 8192 x 3584 live atlas 3,445 MB ->
  626 MB; 8192 x 4096 final atlas 3,937 -> 716 MB; both held during a final capture: ~7.4 GB -> ~1.3 GB.
- Images: the final capture's PNG after the change is **byte-identical** to the one before it, and two runs of the same
  variant are byte-identical (`nanite-img/final-capture-before.png`, `final-capture-after-release.png`).
- Two observations, not explained: (a) the first final-capture run that kept the bake memory ended with "Target page,
  context or browser has been closed" mid-capture while the freeing variant completed; later keep and old-code runs
  completed, so this is one data point, not a reproduction. (b) An intermediate variant that gave the targets an
  explicit depth texture but kept it (and the MSAA) alive changed 12,307 px (patch/far-forest region on the left,
  `nanite-img/final-capture-keep-explicit-depth-vs-release-diff.png`); freeing either atlas's depth, or not adding
  the explicit depth at all, gives the original image. I made `&bakememory=keep` skip the explicit depth so it is the
  old path exactly. Worth a look on a GPU (it suggests three.js treats a render target with an explicit, live
  `depthTexture` differently somewhere), but the shipped path is pixel-identical to before.

## 4. What I'd do next

Sizes at this project's pace (S <= 2 h, M 3-4 h, L ~1 day).

1. **Stop rebuilding the live view after every capture (M, engine + PGMaps).** Leave `liveTreeTiles.generation` out of
   `sceneKey` and let `again` take the new generation (reset `activeTiles`, answer `ready` with the new generation, which
   PGMaps checks). Then, either keep the previous drawing for one capture (memory: with 3.4 now that is ~1.3 GB of atlases
   rather than ~7 GB, so it becomes affordable) and swap back after the reply, or have PGMaps not re-post the live package
   between captures of a batch (BackgroundRenders). ESTIMATE: one full build (tree types warm: shader compiles, two bakes,
   far forest; several seconds on a desktop GPU, more on the AMD iGPU) per capture. Verify on a GPU with `timing.show`.
2. **Precompile the PGMaps path's pipelines during the build (M).** The demo's `warmup.ts` pattern (`compileAsync` per
   mesh once its material is final, `compileComputeAsync` for the culling/raster passes, a 1x1 copy of the scene target
   while compiles read it). The pgmaps build already has long CPU stages (tree growth, masks, far forest) to hide compiles
   behind. ESTIMATE from the demo: several seconds of the first frame; needs a real GPU to measure (`firstFrame`).
3. **Pipeline the capture's accumulation (S-M).** Replace `await settle()` after every render with a window of <= 2
   submitted frames (as `FramePacing` does live) and one wait before the read-back; drop the 2 s timeout's unbounded
   path (wait on the oldest frame instead). Images must stay byte-identical (TAA order is the queue's); verify with
   `&captureTest` PNG equality here, timings on a GPU. ESTIMATE: the CPU encode time of each of the 14-30 renders a
   frame, overlapped.
4. **Tree types: warm start for captures (S for the runner, M for a real fix).** Run the library with `treecache=1` in a
   persistent profile (per-type 0.9-2.7 s here, ~60 types: the biggest CPU block of a cold build). Longer term: ship the
   ladder's ~150 species x rung types prebuilt (meshopt-compressed like the `.nm` models; the DAGs are ~2.6 MB raw each,
   so this needs measuring for bytes) or grow fewer rungs (the clump rungs past RATIO_MAX are scaled across anyway).
5. **Masks once per stand (S).** `buildMasks` (1.0-1.5 s a build) depends only on the package's stems and openings: key
   it by content and keep it across the live/capture rebuilds, or move it to a worker with OffscreenCanvas.
6. **Far-forest saturation (M, needs GPU captures).** Apply the look grade to the floor's far colour (`cover-shading.ts`)
   past ~1.2 km as it is to the canopy, then rerun `metrics.py` on the 3.5-6.5 km band; target sat <= 0.2 without moving
   the 1-2 km band. VER (0.82 vs >= 1.3) is the patches' vertical filter footprint (`patchupdown`, `stand-patches.ts`)
   and the canopy surface's mottling; tune against the boards, not here.
7. **A capture-timing probe in the harness (S).** The runners in `tools/tmp/pgmaps/` (synthetic package, build/capture/
   final-stand stage timings, pass counts, live texture bytes, the offscreen-canvas shim this container needs) belong in
   `tools/harness/pgmaps.ts` per tools/AGENTS.md's "don't retype measurement code"; I left them uncommitted because the
   harness's PGMaps replay expects a real frozen package and its rules ask for a design pass.

What needs a real GPU: every GPU-time claim (bake savings in 3.2, precompile, capture pipelining, rebuild cost), whether
F1's memory explains the library's retries (watch the `pgmaps-engine-trace` `device-lost` lines on the AMD PC), and the
far-forest metrics.

## 5. Off-client / server angle

The engine is already host-agnostic: it runs as a page or as a worker on an OffscreenCanvas (`examples/pgmaps/host.ts`),
speaks a postMessage protocol, and its capture path renders offscreen and reads back (it never needs to present). So a
server version is a headless Chrome with a real GPU (or Dawn/wgpu-native under Node, a bigger port) that loads the
worker build (`npm run build:pgmaps-worker`), receives the package + capture request over a socket instead of
postMessage, and returns the PNG/class/depth buffers.

What blocks or matters:
- **A GPU in the box.** SwiftShader works for correctness (this container rendered captures) but a 960 x 540 final frame
  took 10-20 s here; the engine relies on compute (WebGPU only, no WebGL fallback for captures). A cloud GPU instance
  with Chrome's Vulkan/ANGLE backend is needed; the canvas swap-chain failure seen here (no shared-image backing for
  WebGPU on this Vulkan setup) shows the live loop must not depend on presenting: a server host should draw the live
  frames offscreen (or skip the live loop and only build + capture).
- **GPU memory per job**: before 3.4 a capture held ~7 GB of atlas textures; now ~1.3 GB plus the stand's buffers, which
  makes several concurrent jobs per 24 GB GPU plausible (ESTIMATE).
- **Warm state is the win on a server**: a long-lived engine keeps grown tree types (in-memory `grown` map and the
  IndexedDB cache), compiled pipelines (same device), and the last drawing; most of a capture's cost today is rebuilding
  those. A server process per region/scene with a pool of warm devices avoids F2-F4 almost entirely.
- **Package transfer**: packages are JSON with long number arrays (2.8 MB for the synthetic one; PGMaps' packed
  Float64Array path, `packed-arrays.ts`, already avoids JSON for postMessage). Over a network, the final stand (43 MB of
  Float32 per the code comments) should go as binary (or seed + rules, as the proposal suggests) and the class/depth
  buffers back as compressed binary.
- **Determinism**: two runs of the same final capture here produced byte-identical PNGs, which is what a server cache
  keyed by package hash + request would need.

---

# Round 2 (30 Nov 2026): working through the plan

All commits on `claude/zen-heisenberg-t8lazw`, pushed after each. Every run below is SwiftShader in this container
(no GPU): stage times are SwiftShader's and only compared within one setup; counts, bytes, images and worker CPU are
real. The measurement code now lives in the harness (item 6), so each number below has a command that reproduces it.

| # | item | status | commit |
|---|---|---|---|
| 1 | Keep the live view across a capture | done | `62dca4d`, `66f2c60` |
| 2 | Tree cache on by default | done | `a481fb0` |
| 3 | Precompile pipelines | done, **off by default** (needs a GPU to decide) | `a89fb2e` |
| 4 | At most 2 capture frames in flight | done | `c4ae639` |
| 5 | Per-stage watchdogs (+ caller's deadline) | done | `c4ae639` |
| 6 | Runners into the harness | done | `13ca2a9` |
| 6b | Bench reads recorded packages; `&watchdogscale=` | done | `e9bef23`, `928e234` |
| 7 | Far-forest tone (VIA lightening, far ground graded) | done in part | `a0c74ce` |
| 8 | Water into source (photo look) | done, with stated shortfalls | `bb0814e` |
| 9 | `packed-arrays-v2` decoder + hello | done | `0c62f58` |
| 10 | `capture-bearings-v1` (far forest within the frames' span) | done | `129007f` |

## R2.1 Keep the live view across a capture — done (`62dca4d`, `66f2c60`)

- `sceneKey` (`examples/pgmaps/content-hash.ts`) now leaves out `liveTreeTiles.generation` and the package's
  `environment`, as well as `createdAt`. The environment is applied without a rebuild, and `sameAs` still requires the
  same view year and look. **Evidence from a real recorded PGMaps run** (Salisbury VP2,
  `shared/packages/salisbury-vp2/posted/`): the live package posted before the capture (003) and the one after it (017)
  differed in exactly those three fields. They now share a key (`555bbabb…`); the capture's own package (012) does not.
- A live drawing is set aside, not torn down, while another package is built (`suspend`: no frames, no resizes, the
  canvas configuration saved). It is drawn again (`resume`) when its package comes back. Only one is kept;
  `&keeplive=0` restores the old behaviour.
- The resumed drawing takes the new tile generation: its `pgmaps-engine-ready` names it, and the old stream's tiles stay
  drawn until the new stream's first update replaces them, so no trees blink out.
- Measured with `--pgmapsbench=synthetic --pgmapsruns=relive` (SwiftShader): live package gen 1, then a capture
  package, then the live package gen 2. The live view drew again **20.3 s** after its post, against **128.5 s** when
  rebuilt (`keeplive=0`; the build alone was 99 s here). On a GPU the build is seconds, so the saving is **one full
  build per capture** (device, pipelines, two bakes, far forest), not these numbers.
- Memory cost: two drawings alive during a capture. After round 1's `e4c96a7` each holds ~1.3 GB of atlases at real size
  (texture descriptors), not ~7 GB.
- Not verified here: the worker host, where both drawings share PGMaps' one OffscreenCanvas. Its context is
  reconfigured with the kept device on resume; the page host was tested.

## R2.2 Tree cache on by default — done (`a481fb0`)

- `&treecache=0` turns it off and deletes what was kept. The cap is 400 MB, least recently used dropped. The key is
  unchanged: the build's version (with its commit) plus the locked ez-tree and meshoptimizer versions.
- A build of a committed tree (version `+<commit>`, not `-dirty`) now trusts its own entries and skips the two
  verification growths; edited or unversioned builds still check.
- `--pgmapsruns=cache` (one browser profile, two page loads; 5-species synthetic package, 20 types; worker CPU is real):

  | build | `floorAndStand` cold | warm |
  |---|---|---|
  | clean build | 17.4 s, 20 grown | **2.7 s**, 0 grown, 20 read |
  | dirty build (still checks) | 12.5 s | 3.9 s, 2 grown |

  The 20 types take 55 MB on disk. ESTIMATE for a real capture: ~60 types at 0.9–2.7 s each on up to 6 workers is about
  10–25 s of cold wall time, saved from the second visit on.

## R2.3 Precompile — done, but off by default (`a89fb2e`)

- `&precompile=1` runs src/warmup.ts's `Precompile` before the first frame: `compileAsync` on every visible mesh, plus
  the stand's compute passes through a dry run.
- Under SwiftShader it **made more pipelines** than the first frames use: 30 render + 37 compute against 24 + 30
  (pipeline counter in `gpu-counters.ts`). It also took 18.3 s plus a 2.3 s first frame, against a 10.8 s first frame
  without it. The captured image was byte-identical.
- The demo's precompile paid off on GPUs because Chrome compiles async pipelines in parallel, so the gain may still be
  there. That needs a GPU: `npm run remote -- --pgmapsbench=… --pgmapsruns=build` and again with
  `--query=precompile=1` on the AMD PC. **Needs GPU.**

## R2.4 / R2.5 Two frames in flight, stage watchdogs, the caller's deadline — done (`c4ae639`)

- `examples/pgmaps/capture-clock.ts` (with Node tests):
  - `FramesInFlight` holds at most 2 renders on the GPU; the third waits for the first. This replaces
    "`onSubmittedWorkDone` or 2 s" after every render.
  - Every GPU wait has a stage watchdog: finalStand 300 s, frame 60 s, read 60 s, encode 30 s. A stall fails the capture
    with "The capture's <stage> stage did not finish in N s." and a `pgmaps-engine-trace` watchdog line naming the stage.
  - The hello accepts `capture-time-left-v1`. PGMaps' existing `timeLeftMs` then shortens the stage limits and cuts each
    frame's samples to fit (never below one); `final.samples` reports the fewest taken.
- The same 960×540 capture is **byte-identical** before and after (`--pgmapsbench=synthetic --pgmapsruns=capture`).
- SwiftShader's time went 105 → 123 s. Its "GPU" runs on the same 4 CPUs that encode the frames, so this is no
  evidence either way; the overlap's gain on a GPU is an ESTIMATE (the encode time of each of the 14–30 renders a frame).
- `shared/protocol-notes.md` has what PGMaps can read (nothing new for it to send).

## R2.6 Runners into the harness — done (`13ca2a9`; documented in tools/AGENTS.md)

- **`--pgmapsbench=<package|synthetic[:near,km,species]>`** with **`--pgmapsruns=build,capture,final,relive,cache`**:
  - timings and counters: build stages, GPU passes, pipelines, live texture bytes;
  - captures: each frame's PNG, linear depth and screened class pass;
  - `--pgmapsrequest=` replays a frozen capture request, `--pgmapsscale=` scales its frames, and `--pgmapsvariants=`
    runs page code before each capture in one page.
- **`--swiftshader`**: SwiftShader flags plus the stand-in canvas. Without it this container's canvas dies after two
  frames with "A valid external Instance reference no longer exists". `HARNESS_CHROME=` names the browser to run.
- **`img.ts water`**: frames joined and Lanczos-resized as the water trial's Pillow did, then its boxes. Checked against
  Pillow on a capture: same means and row contrasts.
- **`img.ts bands`**: far-forest texture by distance band from a capture's own depth, with results.md's definitions.

## R2.9 `packed-arrays-v2` (add-on) — done (`0c62f58`)

- `unpackArrays` (`examples/pgmaps/packed-arrays.ts`) reads PGMaps' narrowed arrays,
  `{ $packed: 'uint8'|'int16'|'int32'|'float32', data, nullValue, divisor? }`. A value equal to `nullValue`, or NaN, reads
  back as null; otherwise the value is divided by `divisor`, as PGMaps' `readNarrow` does, so the same doubles come back.
- `ACCEPTS` advertises `packed-arrays-v2`.
- Tests:
  - every narrow kind, with nulls given both ways;
  - a **round trip through PGMaps' own encoder** (`packScene(…, { narrow: true })`, then `structuredClone` as a post,
    then the engine's decoder) on recorded real packages: Captain Island, Gun Lake and Salisbury live packages and the
    Salisbury capture package come back value for value, -0 read as 0. This test runs only when `PGMAPS_REPO` and
    `PGMAPS_PACKAGE` are set, and is skipped otherwise.

## R2.10 `capture-bearings-v1` (add-on) — done (`129007f`)

- On a capture's package the far forest's stand patches (one slab per 30 m cell, out to 15 km) are built only within
  `captureBearings` widened by 8° (worldgen's margin), plus everything within 500 m of the eye. The slabs kept are
  exactly the ones the full circle has there. Live packages are unchanged.
- Gun Lake's recorded capture package (frames 348°–48°): **672,214 → 136,017 slabs (20%)**. This is a Node count with
  the closure test only; on a GPU it means fewer instances culled and drawn in every capture render (ESTIMATE).

## R2.8 Water into source — done (`bb0814e`), photo look only

**Setup.** Captain Island p27 from the frozen trial inputs (`p27-inputs.zip`, typed arrays decoded): photo look,
2 m/s wind, no haze. Three frames at half size, with the trial's 900×268 boxes measured by `img.ts water`. **The
old shader reproduced the trial's own "Nanite original"**: central luma 240.1 against the trial's 240.2, RGB identical
[231, 242, 248]. So this setup measures the same thing the trial did.

**I did not port the v4 patch** (reflection ×0.015 plus a constant teal), which erased the island's reflection.
Instead the source now has:
- **Sky and shore in the mirror get separate gains.** The reflector renders depth, and each blur tap takes `skyGain`
  0.027 where it shows sky (cleared depth, or a bright blended edge texel) and `gain` 0.85 where it shows the shore.
  The physical reasoning: a rippled sea reflects higher, darker sky, while the island's image stays.
- An `offset` for the sea's own blue-green, a lower diffuse weight, scatter ×2.5, and the far water's ripple
  distortion (0.017, v4's value).
- Every value is a uniform (`PHOTO` in `water.ts`, `window.pgmaps.debug.water`). The VIA look is untouched.

| box (luma / row contrast) | VNS reference | before | v4 trial patch | **after** |
|---|---|---|---|---|
| central | 85.4 / 5.55, RGB [58,92,103] | 240.1 / 1.9, [231,242,248] | 89.2 / 7.47 | **81.9 / 3.7, [54,88,103]** |
| near | 81.5 / 3.06 | 228.0 / 3.2 | 71.3 / 5.74 | 64.7 / 2.3 |
| reflected shore | 95.0 / 13.5 | 75.4 / 5.3 | 90.8 / 2.7 (island gone) | 65.6 / 2.8 (island image kept) |
| central p99 (glints) | 134 | 248 | 119 | 107 |

- Images: `nanite-img/captain-water-before.png` and `captain-water-after.png`.
- `captain-water-pertap.png` shows the intermediate version, which gave each pixel one gain for all five taps: it drew
  a bright seam along the island's reflection, now fixed.
- **Still short:**
  - the near water is too dark;
  - the reflected shore lacks the reference's broken structure (row contrast 2.8 against 13.5);
  - glints are weak (p99 107 against 134).

  These need a ripple and glint model rather than gain tuning.

## R2.7 Far-forest tone — done in part (`a0c74ce`)

**Diagnosis (40-case medians, drive.md).** In the VIA renders the forest lightens with distance and desaturates:
luminance 57 → 69 → 110 and saturation 0.22 → 0.10 over the 3.5–6.5 / 6.5–10 / 10–25 km bands. Nanite stayed at
37–50. The cause in code: the library ran with "No haze", which meant no fog at all, even in the VIA look whose haze
starts at 8 km. Separately, the far ground between crowns was never graded, while the slabs and canopy drawn over it
were.

**Changes.**
- The VIA look now has its own lightening from 8 km: Koschmieder's law at an equivalent visibility of 120 km
  (`VIA_AERIAL_KM`, `&viaaerial=`). It applies whatever visibility PGMaps sends. The photo look still follows the
  visibility it is sent.
- The far ground takes the look's far grade over the stand trees' own span, 1.2–4 km (`&groundgrade=0` turns it off).

**Measured** on Gun Lake VPT1's recorded capture package: an active capture at quarter size, bands from the capture's
own depth (`img.ts bands`), compared with results.md's VNS row.

| band | luma: ref / before / after | saturation: ref / before / after |
|---|---|---|
| 2–3.5 km | 67 / 112 / 112 | 0.19 / 0.37 / **0.24** |
| 3.5–6.5 km | 82 / 130 / 130 | 0.13 / 0.30 / **0.17** |
| 6.5–10 km | 89 / 46 / **81** | 0.17 / 0.21 / 0.14 |
| 10–25 km | 106 / 44 / **129** | 0.11 / 0.19 / **0.12** |

- A 40 km equivalent visibility overshot (126 / 184 at the two far bands), so 120 km was chosen. That value comes from
  this one case, so treat it as provisional.
- Images: `nanite-img/gunlake-active-before.png`, `gunlake-active-aerial40.png` and `gunlake-active-after.png`.

**Not done.**
- The 2–6.5 km bands are too bright in this active capture: 112 / 130 against 67 / 82. A final capture draws them from
  the real-density stand (results.md's Nanite final read 76 / 100 there), so I did not darken them from active-capture
  evidence.
- A final capture with the recorded 1.28 M-stem stand under SwiftShader was beyond this session's time: one active
  capture of this package took ~35 min.
- Near saturation, 0.40 at 1–2 km against 0.36, is close in this capture; the reported 0.55 came from final captures.
- VER (shape) is not addressed.

Next: rerun the five recorded packages' final captures on a GPU (`npm run remote -- --pgmapsbench=<case>/capture.json.gz
--pgmapsruns=final --pgmapsrequest=<same>`, which the bench supports) and refit the mid-band tone there.

## Needs a GPU / what is left

- **GPU timings for every change:** the rebuild avoided per capture, the tree cache's warm build, precompile (keep it
  off until measured), frames in flight, and the slab count's effect.
- **The worker host's resume of a kept live view.** Both drawings share one OffscreenCanvas; this is reasoned through
  but not tested here.
- **Water:** near-water brightness, glints and the reflected shore's broken structure. These need a ripple and glint
  model, not more gain tuning.
- **Far forest:** mid-band brightness on final captures; VER.
