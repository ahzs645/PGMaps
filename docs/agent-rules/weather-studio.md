# Agent rules: Weather Studio

> Rules for agents working on `/dev/weather-studio` (`src/pages/dev-weather-studio`), its replay files and the weather sources it shares with `/dev/weather` and PGMaps Field (`src/lib/weather`). [The guide](../weather-studio.md) explains the scenes, sources and rebuild scripts. The root `AGENTS.md` holds here too.

## Shared sources

- `src/lib/weather` is the one place for a service both weather pages read: GeoMet layers, styles and units (`forecastLayers.ts`, `geomet.ts`), radar sites (`nexradSites.ts`, `ecccSites.ts`), the NEXRAD bucket and mosaics (`nexrad.ts`), station reports, city forecasts and alerts. The studio began as a copy of these and had started to drift. Its own files keep what only it needs: labels, saved-scene ids, the Esri relay, the 3D volumes. `sharedSources.test.ts` fails when a studio file names one of those services itself.
- Keep the ids in `imagery/catalogue.ts` and the scene names: saved and exported scenes hold them. Rename a layer's label or its GeoMet name, never its id.
- Level III products are decoded by the toolkit's `readLevel3`. Only product 56 (storm-relative velocity, packet AF1F) is decoded in `radar-volume/level3.ts`, because the toolkit does not read it. Level II is the studio's own reader.
- `readObservations` with an `hour` reads that hour only and drops a station without a value. The point inspector needs it: a reading shown alone must not mix hours.

## Live data

- Open-Meteo's free API is for non-commercial use and counts requests per network address, by day as well as by minute. A map forecast of 63 points costs far more than one call (`mapForecastCredits`). Never request one on page load, on a camera move or on a playback step: only when the reader asks, with the run cached. A commercial deployment needs their paid plan first.
- On HTTP 429 say that the provider is limiting requests and offer the bundled replay. Never retry by itself, and never fill in with another model or an older run.
- A replay never calls a live provider. The studio's Playwright test (`tests/e2e/weather-studio.spec.ts`) checks this for the bundled scenes.

## Colours

- The header, tool rail, panels, timeline and dialogs follow the site's theme and Appearance settings. `--ws-*` in `studio.css` are names for the site's tokens there. Never put `dark` on the studio's root, give a dialog `theme="dark"` or write a hex colour for text in a panel.
- The picture follows the scheme too. CSS can't colour a canvas, a shader or a map layer, so each one calls `usePictureLight()` (`src/lib/theme/picture.ts`) and passes `light` to what it draws, exports included. Never read the class on `<html>` instead: the provider sets it after a child's effects have run. Keep both sets of colours beside each other (`pictureInk`, `stormInk`, `groundInk`, `DARK_ATLAS` and `LIGHT_ATLAS`).
- Changing the scheme repaints the map in place (`applyMapScheme`). A new map style would drop the weather layers and reload them.
- A colour scale keeps its thresholds in both schemes. One that opens in navy, which reads as calm only on a dark map, starts pale on a light one (`paleStart`). Night in the 3D city is dark in both.
- A scale on the page is a `MapLegendPanel` holding `ScaleRamp` (`fields/ScaleRamp.tsx`), in the map, the 3D storm and the 3D city alike. The storm's wording, ramp and wind key come from `stormLegend` (`storm/legend.ts`), which the page's legend and the scale drawn into exports, the clean output and presenting share. The picture on the page leaves the scale out and keeps its labels and flight readout clear of the legend (`setCard`), so an export draws the storm through `drawForExport`, never by copying the canvas.
- A warning is `text-warning` or `InlineAlert`. A pair of series, and the velocity key, use `--ws-cyan`, `--ws-amber` and `--ws-violet`, which darken on a light panel. Check a change in light, dark and at 390 px: the studio hides the navbar, so its header holds the colour scheme button.

## Replay files

- The replay archives (16 files, 13 MB) are published by bcdatamapper's `datascrapers/weather-replays` as `/data/weather-replays/` ([data hosts](../data-hosts.md)). Load one with `replayUrl` when its scene or layer opens; a test reads it with `testing/replayPath.ts` from the submodule. Never commit an archive here: `sharedSources.test.ts` stops what the studio keeps (the base map, the city models and one terrain picture) at 4 MB.
- `scripts/weather-studio` writes the archives into `vendor/bcdatamapper` and the small `*.json` manifests beside their readers here. A manifest and its archive must match, and the live app reads the archive from bcdatamapper's `main` at once: give a changed archive a new name, merge it there first, then move the submodule pointer here with the new manifest and name.
