# Agent rules: relief lens

> Rules for `/dev/relief-lens` (`src/pages/dev-relief-lens`), its features (`src/features/relief-lens`), the relief tiles and lens in the toolkit, and Field's relief views. The root `AGENTS.md` holds here too.

- What we took from LiDAR Lens and what we left out is in [the comparison](../relief-lens/feature-comparison.md). It is MIT: a module adapted from it names it in its header, and the toolkit's `NOTICE-LIDAR-LENS.md` lists it.
- The maths is in the toolkit, without DOM: `terrain/relief`, `skyline`, `landform`, `water-level`, `ground-block`, `anaglyph`, `calculations/ancient-sky`. Change it there. `/dev/relief-lens` and Field both draw from it, so a view must not be worked out a second time in the page or the app.
- **Archaeological sites:** British Columbia restricts their locations. Never add them as a layer, never look one up, and never word a result as "nothing recorded here". The landform card says what was measured, never what a feature might be.
- Never show relief finer than the heights. Mapterhorn reaches zoom 15 around Prince George (about 1.4 m) and only zoom 12 elsewhere, with heights rounded to 1/16 m; `fullPrecisionZoom` on the DEM turns on `softenRounding`. The page says so when the map is closer than the data.
- Everything a relief tile shows is in its URL. A change of view, light or contrast is a new source through `MapRasterHandoff`; the measured values stay in the worker, so contrast, ramp and water level only recolour. The automatic contrast holds its range while the ground on show is close to it (`steadyRange`), or panning would reload every tile. Measure with `relief-lens.mjs`; figures under **Relief lens** in `docs/map-layer-loading.md`.
- The lens' map is as large as the circle and follows the base map in the same frame (`redraw`). Never lay a second full-size map under a clip: it would load a screen of tiles nobody sees.
- "Ground below a level" is not a flood model and must not be named one.
- A skyline is of bare ground. A summit is "visible" when some of it shows; keep the tolerance for coarse far cells (`peakVisibility`), or real peaks are called hidden by their own shoulders.
- Its tools (measure, cross-section, skyline) are `MapToolCard`s: panels on a desktop, sheets on a phone, never a floating card over a phone's map. `useClearOfSheets` keeps the lens above whichever sheet is up. A tool that draws on the map draws in the lens too (`SectionLayers inLens`), because the lens' map covers the one under it.
