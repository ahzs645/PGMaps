# Agent rules: Forestry volume

> Rules for agents working on `/dev/forestry/avast-volume` and `/dev/forestry/timber-volume`, moved word for word from the root `AGENTS.md` on 11 December 2026. The root `AGENTS.md` holds here too.

## AVAST volume

- `docs/forestry-avast-volume.md` is the contract for `/dev/forestry/avast-volume`, which runs the AVAST Volume Calculation procedure (Parts 1–3) and exports the planning workbook and a File Geodatabase.
- Volume is Σ(piece area × piece density) in BC Albers hectares — never a sum or mean of `CMM_m3ha`, never gross area × one density. The LiDAR factor scales AVAST volume only: never area, never a direct-LiDAR block, and a derived factor is total LiDAR ÷ total AVAST over the common footprint.
- The first three workbook sheets mirror `Dunkley_Volume_Summary_All_Blocks.xlsx` (sheet order, row 5 headers, `G`/`K` formulas, Management Summary `SUMIFS` on `K = "OK"`) so rows paste between them; change `workbookRows.ts` and `excel.ts` together.
- Every gdal3.js call goes through `gdal.ts` (`exclusive` queue, one WORKERFS mount for all inputs). Type geodatabase columns through `layerGeoJson`, not SQLite-dialect CASTs, which type computed columns from the first row.
- Keep `geometry.ts`, `slope.ts`, `overlay.ts`, `report.ts`, `run.ts`, `inputs.ts`, `workbookRows.ts`, `outputs.ts` and `projection.ts` free of DOM and network access.

## Timber volume

- `docs/forestry-timber-volume.md` is the contract for `/dev/forestry/timber-volume` (`src/pages/dev-forestry-volume/`, `public/timber-volume-layouts.json`, core in `src/lib/forestry/timberVolume/`). Every source gives a `VolumeEstimate` with its quantity, definition, evidence, supported, missing and excluded ground: never a bare number, never a sum or mean of different quantities, and missing ground is never zero.
- The best available figure comes only from `bestAvailable` (your layer, then VRI, then national, then the scenario, at least half the area covered) and always says why; comparisons only from `commonFootprint`, on ground both cover. A biomass or canopy-height source is a scenario or needs calibration, never labelled merchantable volume.
- The heat map is VRI m³/ha by stand over the view, never summed: a total always comes from an area. NTEMS and the BC object store send no CORS headers, so they are file imports, never live reads.
- The volume of a drawn shape on any map is `<MapVolumeTool />` (`src/components/forestry-volume/`), and every VRI volume read for an area goes through `useAreaVolume`: never a page's own copy. AVAST's derivation is `VRI_AVAST_RULES`; the AVAST tool, the LiDAR volume page and the timber volume core must agree on the same stands (`crossCheck.test.ts`).
- The best figure is only ever of the quantity Settings names (`bestAvailable(estimates, { target })`): never a scenario, never a file whose definition is unnamed, never another quantity, and every one set aside says why (`setAsideReason`). Don't reintroduce a fallback to whatever has a number.
- Tree volume is the FAIBBase port in `timberVolume/taper/` (Apache 2.0, `NOTICE.md`): never a second taper or volume equation. Change it only with `treeVolume.test.ts` still matching FAIBBase's own output; regenerate `kbec.json` with `scripts/timber-volume-validation/extract_kbec.py`, never by hand. Estimated heights are always counted and marked; a field estimate's interval always states the sampling design it assumes.
- Keep `src/lib/forestry/timberVolume/*` free of DOM and network access (`fetch` and raster windows passed in).
- Never import a large data file as a JSON module (`vri.generated.json`, fixtures of more than a few kilobytes): read it with `readFileSync` in tests and fetch it by `?url` in pages. A JSON module is typed literal by literal and bundled; the whole-repository `tsc -b` already peaks near 4.8 GB (`checks.yml` gives it 8 GB).
