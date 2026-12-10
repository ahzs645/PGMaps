# Visual tools trial — bench

Scripts behind `docs/forestry-visual-tools-trial-2026-11-12.md`. They are
standalone (not part of the PGMaps build) and each folder installs its own
packages, because Giro3D needs three 0.180 and the MapLibre add-ons need 0.186.

Screenshots and readings come from headless Chromium driven by Playwright
(`shoot2.cjs <url> <out-prefix> [timeout-ms]`), which waits for
`window.__results.done` and saves every data URL in `window.__shots`.

## maplibre/ — EZ-Tree, maplibre-landmarks, maplibre-gl-three

```bash
cd docs/forestry-visual-tools-trial/bench/maplibre && npm install && ./make-pgtree.sh && npm run dev
```

- `eztree.html` — preset stats, then one stand drawn three ways (PGMaps mesh,
  EZ-Tree width-constrained, EZ-Tree raw) with colour and coverage-mask renders.
- `landmarks.html?mode=default|strict[&only=eye]` — TreesLayer on a 240 ha
  polygon with terrain; `getStats()` per view.
- `three.html` — EZ-Tree pines on terrain through maplibre-gl-three, eye-level
  camera.

`make-pgtree.sh` writes `pgTree.js`, a plain-JS copy of
`src/pages/dev-forestry/treeGeometry.ts`.

## smartimposter-ez-tree/ — an ez-tree pine as a SmartImposter model

`make-model.mjs` grows an ez-tree tree from `lodgepole.json`, writes it in
SmartImposter's model format with PGMaps' own needle spray, and prints its
projected area against PGMaps' pine. Steps and findings:
`../smartimposter-ez-tree-pine.md`.

## test-scenes.json — road view sites outside Prince George

Four highway sites for looking at a renderer away from the bundled samples, all
of which are near Prince George. Each has a `road` (longitude, latitude), a test
`block` and a test `landform`; the block and landform were drawn for testing and
are no one's plan.

- `cameron` — Hwy 4 at Cameron Lake: a forested hill across open water, where the
  far forest's crown closure shows (the 10 December closure fix was checked here).
- `cranbrook` — Hwy 3 east of Cranbrook: dry Interior ground, where the dry grass
  and Interior plants show.
- `kennedy` — Hwy 4 at Kennedy Lake: wet west-coast forest.
- `malahat` — Hwy 1 on the Malahat: south-coast forest on a steep slope.

The page has no way to open them. On 10 December a throwaway Vite config swapped
one in for the Purden Lake sample (`createPurdenLakeScene` returning a scene whose
viewpoint is the road in corridor mode and whose targets are the block and the
landform); making them sample sites is a feature still to build.

## giro3d/ — LidarBC DEM and DSM

Download tile `093g097_1_2_1` (2024) DEM and DSM into `public/data/dem.tif` and
`public/data/dsm.tif` (URLs from the LidarBC index, layers 5 and 1). The
originals do not load in Giro3D (see the trial note); write uncompressed
copies to `public/dem-plain.tif` / `public/dsm-plain.tif` (or convert to COG
with GDAL), then open `/?surface=dem&plain=1` and `/?surface=dsm&plain=1`.
`chm.mjs` prints canopy height statistics from the two rasters.

## browser/ — hosted demos

- `demos.cjs [name]` — loads each public demo, records load time, requests,
  console errors and a screenshot.
- `fora2.cjs <file.laz>` — loads a LAZ into the hosted FORA app, runs
  segmentation and saves the tree CSV; `fora_stats.py` summarises it.
- `chmpg.cjs` — screenshots a local copy of the OpenForest4D viewer serving a
  PG CHM tile on port 5201.
