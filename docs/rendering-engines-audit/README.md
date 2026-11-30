# Rendering engines: audit, changes made, and plan (30 Nov 2026)

Detailed reports in this folder: `pgmaps.md`, `server.md`, `nanite.md`,
`worldgen.md`. All measurements were made in a container without a GPU (SwiftShader); GPU-time claims are estimates.

## Committed and pushed (branch `claude/zen-heisenberg-t8lazw` in each repo)

| Repo | Commit | Change | Evidence |
|---|---|---|---|
| PGMaps | a2d9b89 | Screened sightline runs 3.5–6× faster | 5.5→1.3 s, 6.7→1.9 s, 4.4→0.7 s; every code/figure byte-identical on 8 runs |
| PGMaps | 29ea754 | `runAnalysisJob`: one run for worker and Node; `npm run visuals:run-analysis` | Reproduces printed 17.12 / 13.33 / 23.69 / 11.81 %; matches the browser worker on 5 scenes |
| PGMaps | 816e5af | Capture requests carry `timeLeftMs` (`capture-time-left-v1`) | Unit tests; fixes the cause of worldgen's 180 s timeouts together with worldgen 867a2e1 |
| Nanite | 87fd6fc | Class pixels via half-float table | 88.5→6.4 ms per pass, same bytes |
| Nanite | eedde31 | Patch bake uses lean passes | 1,101→347 render passes, atlas bytes identical |
| Nanite | 442a972 | Newer package aborts a stale build | ready 42 s vs 56 s after posting |
| Nanite | e4c96a7 | Free MSAA bake targets | live textures 846→411 MB (ready), 1,619→680 MB (final); PNG identical |
| Worldgen | 867a2e1 | Samples/watchdog honour caller's deadline | tested clock module |
| Worldgen | 1f1915a | Coverage mips 6× faster | 84.3→13.4 ms, bytes identical |
| Worldgen | 02fee2b | Free impostor bake targets | 549→453 MB textures |
| Worldgen | 182d6e5 | Shadow map once per picture (not again for the lake mirror) | 62.7M→55.3M triangles per picture render |

## Next, ranked by gain per effort

### Speed and reliability of captures (biggest user-visible win: 46–161 s per engine per case today)
1. **Stop rebuilding the live view after every capture** (Nanite; likely worldgen): leave the tile generation out of
   the content hash, keep the drawing across captures. (S–M)
2. **Tree cache on by default / prebuilt tree types** (Nanite: 0.9–2.7 s × ~60 types cold; worldgen: IndexedDB cache
   of grown trees and impostor atlases). (M)
3. **Precompile pipelines during the build** (Nanite PGMaps path compiles everything on first frame). (M)
4. **Lake reflection + water prepass once per frame in final mode, reused across samples** (worldgen: those passes
   are ~2/3 of each picture's triangles). Needs a real GPU to confirm the saving. (M)
5. **Up to 2 capture frames in flight** instead of waiting for each (Nanite), with a bound (the 2 s fallback can
   pile up frames). (S)
6. **PGMaps' own capture idles ~57%**: fixed 3 s pause per view and live DataBC reads (0.6–13.4 s) — wait on
   "settled" signals and cache VRI per project. (S–M)
7. **Per-stage watchdogs** everywhere (a Nanite final render hung 15 min); drive batch captures through the host
   protocol, not the UI (up to 15 attempts per case in the library run). (M)
8. **Fix `renderEstimate`**: its starting figures are ~3× below measured capture times. (S)

### Quality (against the consultants' renders; targets in the 3.5–6.5 km band)
1. **Colour calibration first** — the largest measured gaps are tone, not shape: Nanite far forest too dark and
   saturated and never lightening with distance; PGMaps map too bright/grey at 3.5–10 km; worldgen undersaturated near
   and near-black on sea views. Calibrate each engine's far forest to the reference bands with `metrics.py`. (M)
2. **Move the water trial settings into source** (they exist only as patches on built files). (S)
3. **Far-forest shape**: vertical-edge ratio still 0.8 vs ≥ 1.3, saturation 0.34 vs ≤ 0.2 (Nanite); check the grade is
   applied to ground between crowns. (M–L)
4. **Make the scene package deterministic**: water comes from whichever basemap tiles the map had loaded — the same
   view can package differently, and a server can't rebuild it. Use FWA/vector water. (M)
5. **Explain the with-trees figure**: engines' "with trees" % is ~0.16× the printed value; the research leaves this
   open. (M, investigation)

### Off-client (server) path — see `server.md`
- **Now:** the analysis runs in Node (`npm run visuals:run-analysis`); wrap it in an HTTP job with a cache keyed by
  content hash; the run archive is already a self-checking job bundle. CPU only, < $0.001 per run (estimate).
- **Engines:** headless Chromium on a GPU host (L4/T4) loading the engine host page and sending the same
  `pgmaps-scene` / `pgmaps-capture` messages PGMaps sends its workers. Est. $0.005–0.03 per capture; ~$400–600/month
  for an always-on GPU, or the user's own workstation (the AMD PC is already reachable for `npm run remote`).
- **Blockers:** packages must be self-contained and deterministic (water, above); package size (26 MB JSON, 39 MB
  posted; 9 MB of it is codes stored as float64 → typed arrays); Mac-only launch flags in the replay kit; no
  per-stage watchdog; a local-vs-server chooser next to `renderEstimate.ts`.

## Round 2 (all pushed; typecheck and tests pass in each repo)

| Plan item | PGMaps | Nanite | Worldgen |
|---|---|---|---|
| Keep live view across a capture | — | done (62dca4d, 66f2c60): redraw 20 s vs 128 s rebuild | n/a |
| Tree cache | — | on by default (a481fb0): growth 17.4 → 2.7 s | IndexedDB (1e3fee8): 53.5 → 4.0 s |
| Precompile pipelines | — | behind `&precompile=1`, off until measured on a GPU | not done: 450 shader rebuilds (~13.5 s JS), size L |
| Mirror/prepass reuse | — | — | 4 of 8 samples (68ad31d): −17% triangles |
| Frames in flight / watchdogs | — | ≤2 frames, per-stage watchdog (c4ae639) | stage limits (34c3ff1, 45cbc2d) |
| PGMaps capture idle / VRI cache | worker keeps VRI (4f686010): 3.1 → 1.0 s | | |
| renderEstimate | refit to 40 cases (f5a5b5cf) | | |
| Deterministic water | FWA/TRIM (4fe1f69a) | | |
| Package size | packed-arrays-v2 (11f271b9): 51.8 → 17.5 MB | decoder (0c62f58) | decoder (de552e1) |
| Far forest only toward frames | captureBearings (8d2a97d6) | 672k → 136k slabs (129007f) | −35–48% CPU (28409dd) |
| Water in source | | bb0814e: central 240 → 81.9 (ref 85.4) | 54c4419: 124.7 → 88.3 (ref 85.4) |
| Far-forest tone | haze from 5 km, ≤35% (ac6d45e2; estimate) | a0c74ce: 6.5–25 km fixed; 2–6.5 km still too bright | saturation 0.35 vs ref; reference choice open |
| Server path | HTTP analysis server + chooser (8bbb3aec), headless engine runner (ba95dd1a) | `--pgmapsbench` harness | |

Open: which reference the photo look matches (13 Nov ≤0.2 saturation vs the VNS pages); glints and reflected-shore
contrast in both engines' water; worldgen shader rebuilds; every GPU-time saving still needs a real-GPU run.

## Needs a real GPU to verify
Real frame/capture times of every change above, the device-lost theory for Nanite's "engine reported error" retries
(check its trace lines on the AMD PC), and the reflection/prepass saving.
