# Running PGMaps' visual-quality simulation off the client

The question: "how can we possibly run the simulation off client if needed on a server". Short answer: the
assessment's numbers can run on any Node box today (built and verified, below); the pictures need headless Chromium
on a GPU host speaking the same messages the page already sends to its engine workers. Nothing in the page has to be
rewritten, because PGMaps already keeps the compute DOM-free and talks to engines through a message protocol.

Companion audit: `pgmaps.md`.

## 1. What is bound to what

| Piece | Code | Bound to | Server-ready? |
|---|---|---|---|
| Scene → run input | `buildSceneInput` | pure | yes (verified in Node) |
| Saved views / project / scene parsing | `parsePreview`, `openProjectArchive`, `parseScene` | pure (CompressionStream, Blob: Node 22 has both) | yes (verified) |
| DEM tiles | toolkit `loadElevationGrid` (browser: Cache Storage + canvas decode) | network; decoder injectable | yes: CLI loader (fast-png + disk cache); 30/30 tiles decode bit-identically to Chromium |
| VRI, FTEN/RESULTS, visual inventory, parcels, fires | `bcVegetationInventory.ts` etc. (`inventoryFetch`) | network (DataBC WFS), public | yes (`vegetationQueryUrl` + `parseVegetationStands` in Node, verified) |
| Sightline run | `runAnalysisJob` → `computeAnalysis` | pure CPU | **yes, built**: `npm run visuals:run-analysis` |
| Run archive + replay | `retainRun` / `replayRun` (`pgmaps-sightline-inputs-v1`: inputs.json + decoded DEM + SHA-256 manifest + expected figures) | pure | yes: the natural job/result bundle (verified both ways Node↔Chromium) |
| Figures and rows | `runFigures`, `runResultMetrics`, `viaReport`, `blockNote` | pure (jsPDF/exceljs passed in) | yes |
| Basemap water, road class | `basemapContext.ts` reads MapLibre's loaded vector tiles | the page's map | **no**: needs an explicit vector-tile read |
| Scene package | `buildScenePackage`, `packScene` | pure once water is given | yes (1.8 s in Node for a capture-sized package) |
| Final stand, capture request | `finalStand.ts`, `captureRequest`, `captureTerrain` | pure | yes |
| PGMaps' own figure + class pass | `captureFramed`, `captureClassPass` (`mapCapture.ts`) | MapLibre WebGL readback on the eye map | headless Chromium (GPU, or SwiftShader for small) running the page |
| Engine figures (worldgen, Nanite) | engine workers via `engineChannel.ts`, `pgmaps-capture` | WebGPU/WebGL2 on OffscreenCanvas | headless Chromium on a GPU host, same protocol |
| Live road view | MapLibre + `treeLayer.ts` | interactive | stays on the client (latency) |

## 2. Architecture

```
 browser (PGMaps page)                          server
 ─────────────────────                          ──────
 scene ──► local? ──yes──► worker: runAnalysisJob (today)
            │
            no ──► POST /jobs {kind:"analysis", scene | sightline archive}
                     │                         ┌──────────────────────────────────────────┐
                     │                         │ API (auth, quota, tenant)                │
                     │                         │   cache lookup: tenant + content key     │
                     │                         │   enqueue (Postgres/SQS/Redis queue)     │
                     │                         └──────────────┬───────────────────────────┘
                     │                ┌───────────────────────┴─────────────────────┐
                     │                ▼                                             ▼
                     │   CPU pool: Node workers                     GPU pool: Playwright + Chromium
                     │   runAnalysisJob (same code)                 --enable-unsafe-webgpu, Vulkan/ANGLE
                     │   DEM tile cache (shared disk/R2)            engine host page: startEngineWorker,
                     │   VRI read cache (bbox + read date)          post packScene(pkg), pgmaps-capture,
                     │   → result JSON + sightline archive          wait pgmaps-capture-progress/reply
                     │                                              (+ PGMaps map route for its own figure)
                     ▼                                              → images + class raster + depth
             GET /jobs/:id  ◄────────── object store (signed URLs, TTL) ◄──────────┘
             (poll or SSE)              result JSON: measurements + provenance
```

### 2.1 Analysis service (CPU; built as a CLI, needs a thin HTTP wrapper)
- Entry: `runAnalysisJob(input, { loadTerrain, readVegetation })`, exactly what the browser worker calls
  (`src/pages/dev-forestry/analysisJob.ts`). The CLI `scripts/forestry/run-analysis.ts` is the Node binding.
- Inputs it accepts: a scene (Saved views / project / scene JSON) — the server fetches DEM and VRI itself — or a
  **sightline archive**, which carries the decoded DEM tiles and the VRI-derived inputs with SHA-256s: the server needs
  no network and the run is reproducible from the archive alone. Prefer the archive when the client already ran or when
  the reviewer must show exactly what was used.
- Output: the `AnalysisResult` (typed arrays as binary), the rows the page prints, the archive (`--archive`), and
  provenance: commit, Node/V8 version, `sha256(canonicalInput(input))`, result digest, DEM URL template and zoom,
  tile/missing counts, VRI URL, bytes and `retrievedAt`.
- Scaling: one run is single-threaded CPU; measured 0.4–1.9 s for 6–11k sightlines on a loaded shared vCPU here.
  At the 250k-sightline cap: ESTIMATE 10–40 s per run (linear scaling of the measured 75–120 µs/sightline). Split by
  station range across worker_threads for more (pgmaps.md finding 9).

### 2.2 Capture service (GPU)
- Do **not** drive the UI (the library runner needed up to 15 attempts per case through clicks and text matching).
  Add a minimal **engine host page** to the app (e.g. `/dev/forestry/engine-host`, no React page state) that:
  `startEngineWorker(engineUrl, box)`, waits for the engine's hello, posts `packScene(pkg)` (or its key), posts the
  `EngineCaptureRequest` built by `captureRequest` (frozen `renderOptions`, `quality: 'final'`, `samples`, `stand`),
  relays `pgmaps-capture-progress`, and hands the `EngineCaptureReply` (image Blobs, class raster, depth, zones) back
  to Playwright via `page.exposeFunction`. `readCaptureReply` and `cameraMismatch` validate it exactly as the page does.
- PGMaps' own figure (MapLibre) needs the eye map: a second route that mounts only the eye map with the scene's
  layers and calls `captureFramed(map, plan, eye, layers)` for a given plan; or keep PGMaps' own figure on the client
  (it takes ~5 s there per results.md) and only move the engines, which take 46–161 s.
- The package is built where the data is: the client (it has the map's water) uploads `pkg` gzip-JSON (4.3 MB for a
  capture-sized Salisbury package, measured) once per content key (`packScene`'s key already excludes `createdAt`);
  later the server builds it itself once water comes from an explicit vector-tile read.
- Chromium flags on a GPU host: `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan` (Linux
  NVIDIA/AMD with the Vulkan ICD), `--ignore-gpu-blocklist`, headless=new; a persistent profile per worker so the
  engine bundles and DEM tiles stay in the HTTP cache. On CPU-only hosts SwiftShader works (this container) but is a
  correctness fallback, not a production path.
- One engine instance per Chromium page, one capture at a time per GPU (the engines size their buffers to the
  device); 1–2 pages per 16–24 GB GPU.

### 2.3 Queue, cache keys, idempotency
- Job: `{ kind: 'analysis' | 'engine-capture' | 'map-capture', tenant, inputs (blob refs), options (frozen),
  engineBuild }`. Postgres `SELECT … FOR UPDATE SKIP LOCKED`, SQS or BullMQ all fit; low volume, long jobs.
- Cache key (per tenant, never global — a global hash cache leaks the existence of someone else's proposal):
  - analysis: `sha256(canonicalInput(input))` + DEM source/zoom + VRI read date (or the archive's manifest checksums).
  - capture: `packScene(pkg).key` + `sha256(request minus id)` + engine build hash (the content hash of
    `public/engines/<id>/`) + Chromium major + GPU adapter class. The page already keys figures by
    `renderJobKey(viewId, engine, sceneKey, phase, optionsKey)`; the server key adds the build and hardware.
- Results are immutable per key; a re-run with the same key returns the stored result.

### 2.4 Local or server: how the client chooses
A pure function next to `renderEstimate.ts` (DOM-free; probe passed in):
```
chooseSite({ job, estimateMs, probe: { webgpuAdapter, adapterInfo, deviceMemory, cores, mobile, saveData },
             serverAvailable, policy: 'local-only' | 'auto' | 'server-preferred' })
```
- Analysis: local by default (it is seconds and the data stays put); server when the estimate passes ~60 s
  (corridors at the cap on a weak CPU), for batch runs (Reference runs, many views), or when policy says so.
- Engine finals: server when there is no WebGPU adapter (or only a fallback/software adapter), when the device is
  mobile or under ~8 GB, when `renderEstimate` says > 2 min, or for a whole report's batch; else local.
- Live road view: always local.
- The reviewer sees which ran where; every figure keeps its provenance line (renderer, where, build).

### 2.5 What comes back
The same structures the page already consumes, so sheet/PDF composition does not change:
- analysis: `AnalysisResult` (+ sightline archive), checked by `replayRun` on the client if wanted;
- captures: `EngineCaptureReply` (PNG/JPEG per frame, class raster, depth, zones, the engine's own report of what it
  did), plus provenance `{ engine, engineBuild, chromium, adapter: adapter.info, samples, renderOptions, packageKey,
  requestHash, timings by phase }`. The client stores it like a local background render (`engineFigures`), so
  `renderEstimate`'s history can learn server timings too.

## 3. Determinism (same numbers locally and on the server)

- **Analysis — MEASURED here.** Node 22 (V8 12.4) vs Chromium 158 on 8 runs (~77k sightlines): every visibility code,
  sample position and `anyVisible` identical; distances and percentages differ in the last bits (max 1.4e-10 pp).
  30/30 DEM tiles decode identically (fast-png vs canvas `createImageBitmap` with colour conversion off). The page's
  `replayRun` tolerance (`compareReplayFigures`) already absorbs that. Rule: compare by codes and figures, never by a
  byte digest of float arrays across JS engines; record `runCalcVersion`.
- Inputs move under you: VRI and RESULTS are live. Pin them by the archive (the server returns it) or by read date.
- Basemap water is "what the map loaded" — fix before claiming package determinism (pgmaps.md finding 5).
- **Engine pictures — ESTIMATE.** GPUs and drivers differ in rasterisation, float precision and texture filtering, so
  pictures will not be bit-identical between a laptop and a server GPU. Make what can be fixed fixed: same engine build
  (content-hashed), same package key, frozen render options, seeded jitter/dither sequences, wind off for finals, the
  sun from the package's frozen `environment` instant. Then accept a tolerance on what is measured: class-pass pixel
  percentages within ~0.1 pp (edge pixels), the picture by an image-difference threshold. Check once per engine build:
  capture a fixed set of library cases on the user's machine and on the server and store the diff.

## 4. Cost per capture (ESTIMATES, labelled)

- Analysis on CPU: ESTIMATE < US$0.001 per typical run (1–2 s of one vCPU; serverless CPU ~US$0.00002–0.00003 per
  vCPU-second as of 2025 list prices), ~US$0.001 at the 250k cap (~30 s). Basis: this container's measured times.
- Engine final capture on a cloud GPU: not measured here (no GPU). Basis: the user's Mac took 46–161 s per engine per
  case with 8 samples, including page switch, save and export (results.md). Assume 30–120 s on a T4/L4-class GPU.
  On-demand T4 (AWS g4dn.xlarge) ~US$0.53/h, L4 (g6.xlarge / GCP g2-standard-4) ~US$0.7–0.8/h (2025 list prices;
  check current): ~US$0.005–0.03 per capture; spot/preemptible about a third. The real cost is idle: an always-warm
  GPU is ~US$400–600/month; scale-to-zero adds a cold start of minutes (VM boot, Chromium, engine shader compile —
  the engines' own warm-up), fine for a background report queue, not for interactive use.
- Bytes: a capture-sized package is 4.3 MB gzipped up (MEASURED, one scene); pictures back ~2–6 MB per 2400 px
  multi-frame capture (ESTIMATE, PNG/JPEG).

## 5. Hosting options

1. **Analysis only (cheapest, now):** the CLI behind a small HTTP service on any container platform (Cloud Run, Fly,
   a VM). No GPU, scale to zero, Canadian region available. Good first step: batch Reference runs, weak clients.
2. **GPU capture pool:** one GPU VM (or a managed GPU container service) with Playwright + Chromium, pulling from the
   queue; engines served from the same build as the site (`public/engines/<id>/`). Start with one on-demand instance
   during working hours, scheduled off at night.
3. **The user's own machine as the "server":** the library runner already drives a desktop GPU from Node; a queue
   consumer on the office workstation gives the same API with no cloud GPU bill and no project data leaving the
   organisation. Worth considering first given the privacy constraints below.

## 6. Security and privacy of project data

- What is sensitive: proposed cutblocks before referral (commercially and politically sensitive), private land
  parcels, field photos with GPS and faces, reviewer names and signatures, historical VIA sheets (third parties' work;
  AGENTS.md keeps them out of the repo).
- Send the minimum: the analysis needs the run input (scene geometry and settings) or the sightline archive; captures
  need the scene package and the request. Never the project file, photos, branding, reviewer records. Block names can
  go as ids.
- Tenancy: per-organisation auth tokens; per-tenant cache keys and storage prefixes; signed short-lived URLs for
  results; encryption at rest; inputs deleted after a TTL (e.g. 7 days) and results when downloaded or after 30 days;
  no geometry in logs (log keys and sizes only).
- Region: keep storage and compute in Canada if the users are BC licensees or public bodies (data residency
  expectations; FOIPPA applies to public bodies) — a consideration to confirm with the user, not a legal finding.
- Supply chain: the server runs the same engine bundles the site serves (content-hashed); Chromium sandbox on; the
  GPU host has no other tenants' data mounted. Public data reads (AWS, DataBC) carry no project data except the bbox,
  which the browser already sends today.

## 7. What is needed first (in order)

1. HTTP wrapper around `runAnalysisJob` + archive output, per-tenant cache, auth. **M**. (CLI done in `29ea754`.)
2. Engine host page + Playwright driver speaking `pgmaps-scene` / `pgmaps-capture`, run against both engines on
   SwiftShader here for correctness, then on one GPU VM for time and cost. **M + M**.
3. Explicit basemap water read so the package is a function of the scene (and buildable server-side). **M**.
4. Client: `chooseSite` + a server option in *Figures drawn by another engine, in the background*, results stored as
   ordinary engine figures with provenance. **M**.
5. Golden check per engine build: library cases captured locally and on the server, diffs stored; tolerance for
   class-pass pixel %. **M**.
6. Storage, retention, region, tenancy hardening before any real project data goes up. **L**.

## 8. Prototype built here

`npm run visuals:run-analysis -- <file>` (`scripts/forestry/run-analysis.ts`, commit `29ea754`):
- runs the page's own `runAnalysisJob` in Node on a Saved views file, project, scene, or replays a sightline archive;
- prints the Results panel's rows (`runResultMetrics`) and provenance; `--json` for machines; `--archive` writes the
  page-replayable archive;
- verified: equal figures to the browser library's printed sightline % on four scenes (17.12, 13.33, 23.69, 11.81);
  identical visibility codes to the real worker run in Chromium on five scenes; archives replay in Chromium with
  `replayMatches: true`.

---

# Round 2: what was built and checked (30 November 2026)

## Built (PGMaps, pushed on `claude/zen-heisenberg-t8lazw`)

| Piece | Where | Checked here |
|---|---|---|
| Analysis job service | `npm run visuals:analysis-server` (`scripts/forestry/analysis-server.ts`, shares `analysis-runner/runner.ts` with the CLI) | Salisbury VP2: first POST done in 3.6 s. The same file posted while it ran joined the job, and posted again it came from the cache in ~0.1 s. The served archive (764 kB) replayed with `matchesRecorded: true` and the same digest as the CLI. |
| Headless engine runner | `npm run visuals:engine-runner` (`scripts/forestry/engine-runner.mjs`) | Against a recording stub: the whole flow to the reply. Against Nanite Forest's built worker on a Salisbury bundle (SwiftShader): hello 0.3 s, scene built and ready 64 s, then SwiftShader lost the device in the capture. A picture needs a GPU host. |
| Local-or-server chooser | `chooseRenderSite` (`src/pages/dev-forestry/renderSite.ts`) | Unit-tested, against `renderEstimate`'s new priors. |
| Deterministic package water | `sceneWater.ts` / `useSceneWater.ts` | Five scenes: two reads are byte-identical; a server can rebuild the water from FWA/TRIM by box. |
| Narrower posted arrays | `packScene(…, { narrow })`, `packed-arrays-v2` | 38.6 → 14.5 MB posted for a capture-sized package; engines must add the decoder. |
| Recorded real packages | `scratchpad/shared/packages/<case>/` | Live and capture packages plus requests as the page posts them: the exact input for a server capture job. |

## Engine runner protocol and flags

The runner loads `pgmaps-engine.js` from an engine's built folder. It serves the folder and the bundle on 127.0.0.1,
which is a secure context, so WebGPU is available. It drives the engine through the page's own messages:

1. `pgmaps-worker-init` with an OffscreenCanvas;
2. it waits for the hello and reads `accepts`;
3. `pgmaps-scene`, sent with its key when `scene-keys` is accepted, and whole when the engine answers
   `pgmaps-engine-scene-needed`;
4. `pgmaps-environment`;
5. it waits for `pgmaps-engine-ready`;
6. `pgmaps-environment`, then `pgmaps-capture` (with `timeLeftMs` when `capture-time-left-v1` is accepted);
7. the reply.

Watchdogs: hello (60 s), scene to ready (900 s), capture (1800 s), and a stall with no progress or trace message
(300 s). A failure prints the stage and how far it got, for example `hello 295 ms, ready 63857 ms`.

Launch flags:
- GPU host: `--gpu=hardware` gives `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan
  --ignore-gpu-blocklist`.
- No GPU: `--gpu=software` gives SwiftShader (`--use-vulkan=swiftshader --use-webgpu-adapter=swiftshader
  --disable-vulkan-surface`).

Outputs: `<i>-image.png|jpg`, `<i>-classes.bin`, `meta.json` (the reply's report, the stages, the browser) and
`trace.jsonl`.

## Measured input sizes for a server capture job

These are the real recorded capture bundles: the package plus the request with its final stand. Salisbury is 195 MB of
JSON, 44.7 MB gzipped (stand 1.41 M stems); Marblehead is 180 MB, 43.3 MB gzipped. A server that builds the package
itself (now possible for water) would need only the scene and the view, a few hundred kB. Building on the server avoids
uploading ~45 MB per capture. The page's package build (with VRI cover and skyline reads) is the remaining piece to
move off the page: it runs in the page today (`currentScenePackage` and the stand growth in `DevForestryVisuals.tsx`).

## Updated cost basis

`renderEstimate`'s priors now hold the library's measured engine times: about 50 s plus 5–12 s per frame on the
user's Mac, two jobs per GPU. The cloud estimate stays as in round 1 (US$0.005–0.03 per capture on a T4/L4, an
estimate), and nothing here measured a cloud GPU.
