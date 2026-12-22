# PGMaps visual-quality pipeline: client audit and the way off the client

Repo `/home/user/PGMaps`, branch `claude/zen-heisenberg-t8lazw`, two commits on top of `5a1621f`:
`a2d9b89` (screened runs 3.5–6× faster) and `29ea754` (one `runAnalysisJob` for the worker and a Node CLI). Not pushed.
The server design is in its own file: `server.md`.

Environment notes: `npm ci` plus submodules `packages/geo-toolkit`, `vendor/json-url`, `vendor/document-kit`,
`vendor/brandkit` initialised and `npm run ci:prepare` run. `vendor/bcdatamapper` (scraper data, large) was **not**
initialised, so `tsc -b` reports exactly 2 errors, both missing bcdatamapper JSON in `src/pages/dev-acknowledgement`
(unrelated; same before and after my changes). No GPU here: every timing below is CPU time (Node 22 or headless
Chromium 158), and the machine was shared with other agents (load average 14 on 4 vCPUs), so times are noisy;
I report best-of-3 where it matters.

Real inputs used: the four saved scenes in the Drive copy (`engine-boards/*.json`, type `pgmaps-driving-preview`:
Salisbury VP2, Salisbury VP2 "actual" (with masks), Marblehead VP2, Gun Lake VPT1, plus Gun Lake's "theirs-ften"
variant), with live AWS Terrarium tiles and live DataBC VRI. Copies and all scratch output live in
`/home/user/PGMaps/tmp/server-audit/` (git-ignored).

---

## 1. What the pipeline does today, and where the work goes

| Stage | Where | Bound to |
|---|---|---|
| Scene → run input | `buildSceneInput` (`sceneInput.ts:8`) | pure |
| Run: bounds, DEM tile range, VRI read, refusals | was inline in `analysis.worker.ts`; now `runAnalysisJob` (`analysisJob.ts:58`) | network passed in |
| DEM tiles | toolkit `loadElevationGrid` (Cache Storage, `createImageBitmap` decode) | browser (worker) |
| VRI rank-1 | `fetchVegetationStands` → `inventoryFetch` (kept copies) | browser fetch |
| Sightlines | `computeAnalysis` (`analysis.ts:311`), `testSightline` (`visibility.ts:70`): every station × sample walks the DEM at ~0.9 × DEM resolution, canopy read at every step when screening is on | pure |
| Ledger / figures | `analysis.ts:490` on, `runFigures`, `runResultMetrics` (`viewpointSummaryRows.ts:325`) | pure |
| Road view | MapLibre eye map + `src/lib/trees/treeLayer.ts` custom layer (instanced cards, coverage-preserving atlas mips `atlasMips.ts`), which the LiDAR change page draws with too | WebGL, main thread |
| Saved view / sheet picture | `captureFramed` (`mapCapture.ts:701`), `FRAMED_WIDTH = 2400`, `capturePixelRatio` (`mapCapture.ts:675`) | WebGL readback |
| Scene package | `buildScenePackage` (`scenePackage.ts:305`), `packScene` (`scenePosting.ts:104`) | pure, but water/road class come from the map's loaded vector tiles (`basemapContext.ts`, `querySourceFeatures`) |
| Engine capture | `captureRequest` / `captureTerrain` (`engineCapture.ts:220`, `:318`), workers on OffscreenCanvas (`engineChannel.ts:72`), `BackgroundRenders.tsx` queue | WebGPU/WebGL in a worker |
| Time estimate | `renderEstimate.ts` (`PRIOR_RATES` at `:69`) | pure |
| Sheet / PDF / report | `composeFigure.ts`, `viaReport/pdf.ts`, `blockNote.ts` (jsPDF passed in) | pure |

Measured split of one run (Node, cached tiles after the first fetch, before my changes; `tmp/server-audit/measure.ts`):

| scene | sightlines | DEM tiles (first fetch) | VRI read (live) | analysis, plain | analysis, screened |
|---|---|---|---|---|---|
| Salisbury VP2 | 10,836 | 8 (0.87 s) | 0.89 MB, 1.7 s | 0.72 s | 5.50 s |
| Salisbury VP2 actual (masks) | 10,836 | 8 | 0.89 MB | 0.87 s | 6.71 s |
| Marblehead VP2 | 10,822 | 6 (0.39 s) | 0.74 MB, 3.6 s | 0.39 s | 0.77 s |
| Gun Lake VPT1 | 6,286 | 16 (1.4 s) | 2.52 MB, **13.4 s** | 0.45 s | 4.45 s |

CPU profile (`node --cpu-prof`): with screening on, ~75–85% of the run was the canopy read the sightline walk makes
at every step (`heightAtMercator` closure: string-keyed eye-clearing hash, per-step mask filtering, `pointInPolygon`
over every cleared block). Plain runs are ~60% `ElevationGrid.elevationAtMercator` (bilinear DEM read; toolkit code,
already a flat mosaic) — the inherent cost of ~170 ns a step.

## 2. Findings, ranked by gain per effort

1. **Screened runs spent 3/4 of their time re-deciding canopy clearings per DEM step.** MEASURED (profile + timings
   above). efficiency. **Fixed** in `a2d9b89` (section 3).
2. **The run was not reusable outside the worker**; the only Node path was a hand-copied harness
   (`_compare/harness/run.ts`, absolute Mac paths, its own tile loader with a different `tileCount`). MEASURED (code).
   reliability / off-client. **Fixed** in `29ea754`: the worker's body is now `runAnalysisJob`, and
   `npm run visuals:run-analysis` runs it in Node.
3. **The VRI read is the largest wall-clock part of most runs** (0.6–13.4 s for 0.74–2.5 MB GeoJSON from DataBC, vs
   0.06–1.4 s of terrain and 0.4–1.7 s of analysis). MEASURED. efficiency. The worker caches only the last 3 bboxes in
   memory (`analysis.worker.ts`, `readVegetation`). A server-side cache keyed by the clamped bbox (with its read date,
   which the run already records in `context.vegetation.retrievedAt`) would remove it from repeat runs; on the client,
   *Keep inventory copies* already exists but is off by default by policy (AGENTS.md: inventory reads are live).
4. **Cross-engine determinism of the run: codes identical, floats not.** MEASURED. reliability. The bundled worker
   in Chromium 158 and Node 22 (V8 12.4) give the same visibility code for every one of ~77k sightlines on 8 runs, the
   same positions and `anyVisible`; `visibleDistances` and the percentages differ in the last bits (max 1.4e-10 pp).
   30/30 Terrarium tiles decode to identical Float32 bytes in Node (fast-png) and Chromium's canvas. So server and
   client agree to the replay tolerance, never by a byte digest of float arrays. Documented in the doc's new
   **Running a run off the page** section.
5. **The scene package's water and road class depend on which basemap tiles the map happened to load**
   (`basemapContext.ts`: "reads what is loaded"). MEASURED (code). reliability/determinism. The same view packaged
   twice can carry different water, so an engine picture is not a function of the scene alone; a server cannot
   reproduce it without fetching the same vector tiles. Fix: fetch the OpenMapTiles water layer for the package's
   extent explicitly (toolkit-level tile reader) and record the tile set in the package notes. ESTIMATE M.
6. **Capture-sized scene packages are ~26 MB JSON, 39 MB as transferred Float64Arrays, 4.3 MB gzipped.** MEASURED
   (`tmp/server-audit/package-size.ts`: Salisbury eye, terrain 12 km @ 30 m, far terrain 15 km @ 60 m, trees to 4 km,
   regional stand, 68k stems; build 1.8 s in Node, stringify 0.23 s, pack 0.30 s). Terrain grids are 17 MB of the JSON,
   and of that `cover` + `canopy` (category codes and 0–1 closure) are 9 MB; packed, every value is 8 bytes. For a
   browser→worker post this is a transfer (no copy); for a browser→server upload it matters: send gzip JSON (4.3 MB) or
   negotiate a lossless typed encoding for the integer layers (Uint8 `cover`, Int16 `burntYear`), which keeps the
   "never narrow or round" rule (`AGENTS.md`). ESTIMATE of saving ~25% of packed bytes for cover alone. efficiency.
7. **UI-driven batch capture is fragile.** MEASURED (results.md §4: PGMaps map "ok on attempt 9", worldgen 12,
   Nanite 15 for Gun Lake; two worldgen captures timed out at 180 s). The library run drives the whole page by clicks
   and text matching. A server must drive the engine protocol (`pgmaps-scene` / `pgmaps-capture`) on a minimal host
   page, not the UI. reliability. See server.md.
8. **`renderEstimate`'s priors predate the library's measured capture times.** ESTIMATE. The model's prior for a
   1-frame 2400 px, 8-sample render is ~15–17 s per engine (start 1 + scene 9 + frame 3–5 + compose 1.5 s + renders);
   the library measured 46–161 s per engine per case (incl. switch, save and export, 2 jobs in parallel on the
   user's Mac). Since the estimate is what the client would use to pick local vs server, feed it the library's
   `run-log.jsonl` timings (by phase) before relying on it. S.
9. **Plain (unscreened) analysis is bound by the DEM walk** (~60% in `elevationAtMercator`). MEASURED. A run is
   embarrassingly parallel by station × target; splitting a run across 2–4 workers would give the same codes
   (`computeAnalysis` is per-sample independent until the ledger) at ~2–3× on multi-core clients. ESTIMATE M; it needs a
   merge step that keeps `visibleByStation` ordering, and `runCalcVersion` untouched.
10. **Unit suite timeouts under load.** MEASURED: `vitest run src/pages/dev-forestry` (649 files, 485 s) had 3
    failures, all 5 s-default timeouts (`analysis.test.ts` planimetric denominators, `regression/core.test.mjs`
    "actual sightlines are bounded" at 9.7 s, `sceneModel.test.ts`), at load average 14; each passes alone, before and
    after my changes. reliability (CI on a busy runner). Give the heavy tests explicit timeouts. S.
11. Already fixed in the repo since the Drive study: the analysis sheet was an upscale of the road-view canvas
    (results.md); `captureFramed` now draws at the pixel ratio the 2400 px frame needs (`capturePixelRatio`, up to
    `MAX_CAPTURE_PIXEL_RATIO = 4`, since 24–25 Nov). Not re-measured here (needs the page and a GPU).

Cross-check that the Node path is the page's run: the Node CLI's diagnostic sightline percentages equal the
browser library run's printed sightline % (results.md §2) on all four scenes to two decimals: Salisbury VP2 17.12,
Salisbury actual 13.33, Marblehead 23.69, Gun Lake VPT1 (ften) 11.81.

## 3. What I changed (committed)

### `a2d9b89` — Answer a run's canopy reads with prepared tests: 3.5–6× faster screened runs
Files: `analysis.ts`, `assessmentMasks.ts`, new `screeningSamplers.test.ts`.
- The canopy closure reads the stand's own height first and returns 0 for bare ground before any clearing test
  (every test only clears to 0, so the answer is unchanged); the eye clearing answers points outside the stations'
  box + radius before building any key; cleared blocks and each mask go through `preparePolygons` (answers as
  `pointInPolygon`, pinned by `preparedPolygons.test.ts`); the mask sampler builds no list for points in no mask's box.
- Evidence (Node, analysis only, best of 3, `tmp/server-audit/bench-{before,after}.txt`):

  | scene | screened before | screened after | plain before → after |
  |---|---|---|---|
  | Salisbury VP2 | 5,501 ms | 1,301 ms (4.2×) | 719 → 764 (noise) |
  | Salisbury actual (masks) | 6,712 ms | 1,929 ms (3.5×) | 870 → 992 (noise) |
  | Gun Lake VPT1 | 4,448 ms | 727 ms (6.1×) | 451 → 451 |
  | Marblehead VP2 | 774 ms | 962 ms (noise; little timber in the way) | 394 → 439 |

- Identical output: every `visibleByStation` code, every distance and both figures compared byte for byte before and
  after on all 8 runs (`tmp/server-audit/*.result.json` vs `*.after.result.json`). New test pins the sampler to
  `maskAt` over holes/overlaps and the eye clearing to a brute-force distance test. 194 + 25 related tests pass; lint,
  prettier clean; `tsc -b` no new errors. On real hardware the same ratio should hold (pure JS); absolute ms will be
  lower on a desktop CPU. ESTIMATE for the client: a screened corridor run at the 250k-sightline cap drops from
  ~2 min to ~25–35 s of worker time (scaled from ~500 → ~120 µs per screened sightline here).

### `29ea754` — Run a visibility run off the page: one runAnalysisJob for the worker and Node
Files: new `analysisJob.ts` (240 lines, DOM/network-free), `analysis.worker.ts` (347 → 161 lines, binds the job to the
browser), new `analysisJob.test.ts`, `analysisReplay.ts` (exports `tileName`), new `scripts/forestry/run-analysis.ts`,
`package.json` (`visuals:run-analysis`), `docs/forestry-visual-quality.md` (**Running a run off the page**), `AGENTS.md`
(one sentence: change what a run reads in `runAnalysisJob`, keep it DOM-free).
- `npm run visuals:run-analysis -- <file> [--json] [--archive=<out.zip>] [--cache=<dir>] [--no-cache]` reads a Saved
  views file, a project (`.pgvq.zip` or JSON, via `openProjectArchive`), a bare scene, or a sightline archive
  (`pgmaps-sightline-inputs-v1`, replayed offline and checked against its recorded figures). It prints the Results
  panel's rows (`runResultMetrics`) through `runFigures`' readiness rule, timings, tile/VRI provenance, and SHA-256 of
  the canonical input and of the result. `--archive` writes an archive in exactly the format the page replays.
- Verification:
  - Node run → archive → Node replay: same result digest (`15ffb056…` Salisbury).
  - **Chromium vs Node**: the worker bundled as is (`esbuild src/pages/dev-forestry/analysis.worker.ts`), run in
    headless Chromium 158 on 5 scenes with its real tile/VRI fetches (served through Node because Chromium does not
    trust this container's proxy CA; TLS checks stay on): visibility codes identical to the Node CLI's on every
    target; figures within 6e-11 pp. Replaying all 8 Node archives in Chromium: `replayMatches: true`, codes identical.
    Scripts: `tmp/server-audit/browser/check-worker.cjs`, `check3.cjs`.
  - `analysisJob.test.ts` (3 tests): job equals a direct `computeAnalysis` with the same inputs (on a ridge + timber
    fixture producing codes 0/1/3), inventory failure → `unavailable` and the run goes on, >1/3 tiles missing → refused.
  - lint/prettier clean on `src`; `tsc -b` no new errors; the script type-checks under an ad-hoc config.
- Example output (Salisbury VP2):
  ```
  Lost Ledge (campground) (VP2): 2 station(s), 10,836 sightlines
    terrain 8 tiles (0 cached, 0 missing) 479 ms; VRI 0.89 MB 4010 ms; total 5208 ms
    run provisional: Existing disturbance coverage has not been confirmed: ...
    Landform alteration (perspective · the run): Withheld
    Block ground seen (whole road): 16.2 ha of 16.2 ha
    Landform seen (whole road): 563.8 ha (54%)
    Forested area (denudation base): 883.0 ha (85%)
    ...
  ```
  (The saved scenes leave *existing disturbance* unconfirmed, so the run is provisional exactly as the page would
  say; `--json` prints the diagnostic figures under their own key.)

## 4. Next, with sizes (project pace: S ≤2 h, M 3–4 h, L a day)

- **HTTP wrapper for the job** (`POST /runs` scene or archive → result JSON + archive), worker_threads pool,
  content-hash cache (`sha256(canonicalInput)` + VRI bbox/read date). M. No GPU needed.
- **Explicit basemap water read for the package** (finding 5) so a package is a function of the scene. M.
- **Split a run across workers** by station range (finding 9), same codes, ~2–3× on 4+ cores. M; verify identical
  `visibleByStation` and figures with the archive replay.
- **Lossless typed layers in the packed package** (`packed-arrays-v2` capability: Uint8 cover etc.), engine change
  in each engine repo first. M (×2 engines).
- **Recalibrate `renderEstimate` priors** from `run-log.jsonl` (finding 8). S.
- **Explicit timeouts on heavy tests** (finding 10). S.
- **Needs a real GPU to verify**: whether MapLibre (PGMaps' own figure) and both engines render final captures in
  headless Chromium on a cloud GPU (Vulkan/ANGLE), their time per capture, and whether engine pictures/class passes
  match a desktop capture within a pixel-% tolerance. SwiftShader here proves only that it runs, not cost.

## 5. Off-client / server angle (summary; full design in server.md)

- **Pure compute that already runs in Node (verified here):** `runAnalysisJob`/`computeAnalysis`, sightline
  archives and replay, scene parsing (saved views, projects), `runFigures`/`runResultMetrics`, `buildScenePackage` +
  `packScene` (1.8 s for a capture-sized package), and by AGENTS.md's DOM-free contracts the capture request builders,
  `renderEstimate`, `viewCapturePlan`, `composeFigure`, block note, VIA report PDF (jsPDF passed in).
- **Network, public:** AWS Terrarium tiles, DataBC WFS (VRI, visual inventory, FTEN, RESULTS), wildfire perimeters,
  ParcelMap; a server reads these as the browser does.
- **Bound to the page's map:** basemap water/road class (`querySourceFeatures`), the eye map pose, `captureFramed`
  (PGMaps' own figure and class pass: WebGL readback). Needs headless Chromium (GPU or SwiftShader) running the page or
  a dedicated capture route.
- **Bound to a GPU:** the engines' captures (WebGPU/WebGL2 in a worker). Headless Chromium on a GPU host speaking the
  same `pgmaps-scene` / `pgmaps-capture` messages the browser sends; results are the same `EngineCaptureReply`.
- **Blockers:** (1) no server entry point for captures yet (only the UI-driven library runner); (2) package water
  depends on loaded tiles; (3) GPU cost/time unmeasured on cloud GPUs; (4) privacy: proposed blocks and private land
  must stay within an agreed region/tenant (server.md §6).

---

# Round 2 (30 November 2026)

All commits are on `claude/zen-heisenberg-t8lazw`, each pushed after its typecheck, lint and tests. `tsc -b` still has
only the two `vendor/bcdatamapper` errors (that submodule is not initialised here). Times are CPU times in this
container (4 vCPU, load average 7–17 from other agents); there is no GPU here, so GPU times are not measured.

| # | Item | Result | Commit |
|---|---|---|---|
| 1 | Real scene packages | Done for 3 of 5 cases, see below | (scratchpad only) |
| 2 | Deterministic package water | Done | `4fe1f69a` |
| 3 | Package size: narrow typed arrays | Done (PGMaps side; engines must decode) | `11f271b9` |
| 4 | Capture idle time, VRI cache | VRI cache done; the "fixed 3 s" is not in the page | `4f686010` |
| 5 | renderEstimate starting figures | Done | `f5a5b5cf` |
| 6a | HTTP job wrapper around runAnalysisJob | Done, checked end to end | `8bbb3aec` |
| 6b | Headless engine runner | Done; Nanite gets to a built scene here, the capture needs a GPU | `ba95dd1a` |
| 6c | Local-or-server chooser | Done | `8bbb3aec` |
| 7 | Far forest too bright and grey | Calibrated. This is an estimate; it needs a capture on a GPU to confirm | `ac6d45e2` |
| 8 | With-trees figure ~0.16× printed | Investigated. Not a bug: the run's own screened model agrees | (write-up below) |
| 9 | Protocol notes | `capture-bearings-v1` sent; `packed-arrays-v2` note written for the engines | `8d2a97d6` |

## 1. Real scene packages (`scratchpad/shared/packages/<case>/`)

These were recorded from the real page: the vite dev server ran from a git worktree frozen at `4fe1f69a`, so later edits
could not reload it. The page ran in headless Chromium with SwiftShader WebGL, and a recording stub engine sat in the
worldgen slot (`public/engines/worldgen/pgmaps-engine.js`, git-ignored). Its hello lists the union of what the two
engines accept. The harness opens the case with *Open a project…*, opens the road view and waits for the forest. It then
switches the renderer to the stub and presses *Save viewpoint*. The stub writes every message the page posts, with typed
arrays as `{type, base64}`. Outside hosts go through Node's fetch, because Chromium does not trust this container's
proxy CA; TLS checks stay on. Scripts: `/home/user/PGMaps/tmp/server-audit/record-packages.cjs` and `package-readme.cjs`.

Each case folder holds:
- `live.json.gz`, the live package;
- `capture.json.gz`, the capture's package plus its `pgmaps-capture` request, in the Drive replay kit's layout
  `{scene, sceneKey, environment, request}`;
- `posted/`, every message as posted;
- `README.md`, giving the camera, frames, stand, notes and the case's reference band metrics and printed figures from
  results.md.

| case | live package | capture package + request | stand | frames |
|---|---|---|---|---|
| salisbury-vp2 | 7.4 MB JSON (0.3 MB gz) | 195 MB JSON, 44.7 MB gz | 1,408,801 stems to 6.8 km | 2 × 1200×582, pitch 7.9° |
| marblehead-vp2 | 7.4 MB | 180 MB, 43.3 MB gz | 1,399,927 stems to 5.3 km | 3 × 800×589 |
| gun-lake-vpt1 | 9.1 MB | 182 MB, 41.0 MB gz | 1,275,918 stems to 8.3 km | 2 × 1200×1175 (library fixed frame, 30.2° each) |
| ruby-lake-4-vp17 | – | 174 MB, 38.5 MB gz | 1,204,669 stems to 5.9 km | 3 × 800×710 (library fixed frame, 37.1° each) |

The first attempt ran two lanes at once. Gun Lake and Ruby Lake crashed the headless renderer (out of memory) while
the page grew the 1.4 M-stem final stand. Both were re-run one at a time, with the stub posting arrays as binary rather
than base64, and both are now complete (in the table above).

Captain Island VP02 has only `live.json.gz`. In two attempts the page posted the live package and then made no further
progress: no engine "ready", no tree tiles, and the capture was never reached. The project behind this case has 18
planned views and 12 blocks, and it stalls in headless SwiftShader. It is not tied to a commit here. The capture needs a
GPU browser, or to be cut down to the one view.

After removing the recording worktree, I checked the current branch head in a clean dev server: the page loads in 33 s
with no errors. I did not render a road view at the head to check item 7 by eye; time ran out.

## 2. Deterministic package water (`4fe1f69a`)

The basemap's water was "what the map loaded". `sceneWater.ts` (DOM-free, `fetch` passed in) now reads FWA lakes,
rivers and man-made waterbodies and the TRIM ocean over the scene's box, rounded out to 0.01°. It clips each polygon to
the box with a ring clip (TRIM's ocean comes as whole coastlines: `polygon-clipping` took 4.7 s on one), keeps each
feature once by its id and sorts by source and id. `useSceneWater` reads it once per box through `inventoryFetch` and
replaces the basemap's water at all 11 places the page used it. The basemap stands in only until the read answers or if
it fails, and the package notes say which.
- MEASURED on the five scenes: 81–136 polygons, 0.23–0.58 MB, 0.1–0.4 s per read, byte-identical on two reads.
- `sceneWater.test.ts` checks that the result does not depend on the order or duplication of features, checks the
  clip, and checks that two reads give the same package byte for byte.
- The recorded capture packages carry the new water note (e.g. Salisbury: 58 water polygons).

## 3. Package size (`11f271b9`)

`packScene(scene, { narrow })` sends an array in the smallest type that gives back exactly the same doubles
(`narrowNumbers`): codes and years as uint8/int16, k/10^d values as integers plus a divisor, float32 where exact. It
does this only for an engine that lists `packed-arrays-v2`. The content key is unchanged.
- MEASURED on the real recorded capture packages (`tmp/server-audit/narrow-real.ts`): Salisbury posted arrays
  51.8 → 17.5 MB, Gun Lake 50.5 → 17.4 MB. Gzipped, about 5.0 → 4.8 MB. The key is the same, and unpacking gives the
  package back exactly.
- A capture-sized package built in Node: 38.6 → 14.5 MB. The stems' data stays float64, because some fields are
  unrounded. The capture's final stand travels separately in the request and is already float32.
- Packing costs a few hundred ms more in Node. That figure is noisy here.
- The plain JSON export is unchanged.
- The engines must add the decoder: the note is in `shared/protocol-notes.md`. Until they do, nothing changes for them.
- Honest gain: the post is a transfer, not a copy. What this saves is memory on both sides (about 24 MB per package) and
  an uploaded package's raw size; gzip already removed most of that.

## 4. Capture idle time (`4f686010`)

- The "fixed 3 s settle" in the Drive's capture profiles is a step of the external harness
  (`documents/out/*/capture-profile.json`: "road view: fixed 3 s settle"). It is not a wait in the page. The page's own
  batch capture already waits on readiness (`waitReady`, map settle limits); its only fixed sleep is a 600 ms
  `FACING_SETTLE_MS` after turning to a second view. Nothing to remove.
- VRI cache: every run started a new analysis worker, so the worker's 3-entry vegetation cache (and its decoded tiles)
  never served a second run. Now a worker that has answered is kept; a busy one is replaced and a failed one dropped.
- MEASURED with the bundled worker in Chromium, two runs of one scene: VRI reads 2 → 1, and the second run
  3,116 → 1,048 ms (Salisbury) and 1,747 → 1,358 ms (Gun Lake).

## 5. renderEstimate (`f5a5b5cf`)

- The 40-case library (engine time per case, less PGMaps' own save and export) fits `a + b × frames`:
  - worldgen: 52.8 s + 11.9 s per frame;
  - Nanite: 51.1 s + 5.1 s per frame.
- Half of the cases fall within 0.54–1.54× (worldgen) and 0.72–1.34× (Nanite) of the fit.
- The new priors are that fit; the old ones read 15–22 s. A browser's own renders still take over after its first.
- Caveat in the source comment: the library ran two cases on one GPU at a time.

## 6. Server path

- (a) `npm run visuals:analysis-server` (`8bbb3aec`) puts the off-page runs behind POST/GET, using the archive as the
  job bundle. Checked here:
  - a first run in 3.6 s;
  - a second POST of the same file while it ran joined the same job;
  - the cached answer came back in about 0.1 s;
  - the served archive replayed with `matchesRecorded: true` and the same digest as the CLI.
- (b) `npm run visuals:engine-runner` (`ba95dd1a`): see server.md.
- (c) `chooseRenderSite` (`renderSite.ts`, tested).

## 7. Far forest brightness (`ac6d45e2`)

The cause is not the "No haze" setting. The tree layer's own aerial perspective (`withDistance`) took the sky colour
from the eye, at a 14 km reach, up to 65%. The library's band colours show its effect directly: band luminance against
the reference was 100 vs 56 at 3.5–6.5 km and 104 vs 68 at 6.5–10 km. A grid search maps each case's band colour back
through the old law and forward through a candidate. It chose: no air within 5 km, then the same 14 km law, capped at
35%.
- ESTIMATE: median band luminance error goes from +5 / +21 / +48 / +36 to −9 / −2 / +8 / 0 (at 1–2, 2–3.5, 3.5–6.5 and
  6.5–10 km).
- The 10–25 km band (2 cases) cannot be mapped this way.
- Colour only; `screenCoverage.test.ts` passes.
- Needs a real-GPU capture and `metrics.py` to confirm. The near band may now read about 9 levels dark: that gap is the
  base colour, not the haze.

## 8. Engines' with-trees figure at ~0.16× printed: not a bug

The engines' screened pass and the PGMaps sightline run's own timber screening (VRI heights, an independent model)
agree case by case:

| case | sightline bare → screened | engines' pixel ground → with trees |
|---|---|---|
| Salisbury VP2 | 17.12 → 11.76 (0.69) | 17.3 → 11.3 / 10.2 (0.65 / 0.59) |
| Salisbury actual | 13.33 → 7.56 (0.57) | 12.6 → 7.2 / 6.4 (0.57 / 0.50) |
| Marblehead VP2 | 23.69 → 18.66 (0.79) | 23.7 → 19.8 / 17.0 (0.84 / 0.72) |
| Captain Island VP02 | 0.38 → **0.00** | 0.58 → 0.05 / 0.03 |
| Ruby Lake 4 VP17 | 1.79 → **0.00** | 1.54 → 0.05 / 0.05 |

The median 0.16× comes from cases like the last two: low eyes (4.5 m above the sea) looking across forest at gentle
slopes. There, trees 30–40 m tall stand between the eye and every sample of the block, in both models.

The printed VIA figures (0.32 at both) sit between bare earth and fully screened. So the consultants' renders screen
less than a VRI-height stand does. Possible reasons:
- shorter or sparser trees;
- the canopy drawn on the DEM rather than above it;
- cut edges set back.

None of these is a defect in PGMaps or in the engines. The open question is which screening a figure should print,
which is a methodology choice.

The run's screened figure already carries the collapse guard (`MIN_SCREENED_LANDFORM_SHARE`). No code change.

## 9. Protocol notes

- `capture-bearings-v1` (from worldgen): every capture package now carries `captureBearings`
  (`finalStandBearings(frames, 0)`), stripped for engines without the capability.
- `capture-time-left-v1`: already sent.
- Nanite's notes: nothing for PGMaps to send.
- Written for the engines: `packed-arrays-v2`.


## Round 2: what needs a GPU, and loose ends

- Item 7 (far-forest air): confirm with a framed capture on a GPU and `metrics.py`.
- `packed-arrays-v2`: the engines must add the decoder (protocol note) before PGMaps narrows anything.
- An engine picture through `engine-runner.mjs`: Nanite reaches "ready" on SwiftShader (64 s), then loses the device in
  the capture.
- Captain Island capture package: record it on a GPU browser.
- Item 4: the VRI cache now lasts while one worker is kept. A cache per extent, across viewpoints, would need a
  superset read and local filtering: not done.

Scripts for round 2 (git-ignored, `/home/user/PGMaps/tmp/server-audit/`): `record-packages.cjs`, `package-readme.cjs`,
`stub-engine.js`, `narrow-real.ts`, `water-check.ts`, `browser/check-reuse.cjs`, `server-smoke.sh`.
