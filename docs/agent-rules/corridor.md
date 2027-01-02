# Agent rules: Corridor

> Rules for agents working on `/dev/corridor` (`src/pages/dev-corridor`, `src/pages/DevCorridor.tsx`), its generators (`scripts/corridor`) and the live readings it shares. The guides explain each view: [replay](../corridor-twin.md), [Live city](../corridor-live-city.md), [mining, forests, energy, screening and tabletop](../corridor-views.md). AGENTS.md holds what applies to every task and says which rules file covers which area.

## Views

- `shell/views.ts` is the one list of views: ids (`?view=`), menu labels and page titles. Adding one there makes `src/pages/DevCorridor.tsx` ask for its page. Add it to `src/pages/dev-library/entries.ts` too.
- Every view sits in `CorridorWorkspace` and has a `CorridorHeader`; the menu of views is `CorridorViewMenu`. Never give a view a header, provider or view list of its own. The header ends with the light and dark button.
- A view with a picture and a side panel uses the `cv-body`, `cv-stage`, `cv-scene`, `cv-heading`, `cv-side` and `cv-scroll` classes of `shell/shell.css`, which also hold the phone layout. Its picture has the shared buttons, scale and credits (`MapControlStack`, `MapScaleBar` or `PictureScaleBar`, `PictureCredits`), never its own.
- `DevCorridor.tsx` already provides the page's atoms. Never put a second `ToolState` inside a view: its atoms would be a separate copy.

## Colours

- The page follows the site's light and dark scheme. Stylesheets use the site's tokens. `shell/shell.css` adds only `--cv-violet`, `--cv-pink` and `--cv-shade`, which have a value for each scheme. Never write a palette, `color-scheme` or `theme="dark"` in a view.
- A canvas, shader or map layer takes `light` from `usePictureLight()` (`src/lib/theme/picture.ts`) and repaints in place. In the city scene that flag is `paper`, because `light` there is daylight. A mark's colour in the page, such as a legend swatch, is `cssPictureColour(colour)`, so it matches the picture in both.
- Marks over satellite imagery keep one bright set in both schemes, because the photo is as dark on a light page. So does text straight on imagery: add its selector to the rule in `shell/shell.css`.
- A chart is `CorridorPlot`, not `SectionPlot`: it takes the page's ink and the light colours of layers, rules and readings. Give a layer a `print` colour for exports as before.
- Check a change in light, dark and at 390 px.

## Data

- The generated files (23 MB) are published by bcdatamapper's `datascrapers/corridor` as `/data/corridor/` ([data hosts](../data-hosts.md)). Load one with `corridorData(path)` when its view opens; a test reads it with `testing/corridorFile.ts`. Never commit one here. The small `*.json` files beside a reader (editions, labels, seasons) stay with it.
- Files of one edition only match each other, and the live app reads bcdatamapper's `main` at once. Publish a changed set under new names, bcdatamapper first.
- `city/parcel-years.json` stays empty until BC Assessment permits its improvement years to be published. A commit in either repository publishes them. `scripts/corridor/city.py --parcel-years` is for a private copy only.
- Never commit screenshots or files of other companies' products, such as the comparison report the views were designed from.

## Live readings

- Readers other pages can use live in `src/lib`: air quality (`airQuality`), wildfires, earthquakes and permits (`feeds`), Prince George's local time (`pgTime.ts`), the current model estimate (`weather/currentModel.ts`). Never import one page's reader from another page.
- Open-Meteo is called only when someone presses **Get a model estimate**, never on load or as a fallback: see [weather-studio.md](weather-studio.md), **Live data**.
- An atom that has not been asked for reads as loading. Show a spinner for `asked && loading`.

## 3D

- `src/lib/three/stage.ts` has what a drawn-on-request scene needs: `frameLoop`, `sizeRenderer`, `viewPoint`, `disposeParts`. Use it rather than another `requestAnimationFrame` and pixel ratio.
- A scene someone travels over (the mine models, Live City, the screening layers) moves like a map: a drag slides it, and Shift + drag or the right button turns it. Call `dragToMove(controls)` and use `DRAG_HELP` for the words. A single object, such as a tower or a turbine, turns on a drag.
- Machines are drawn once, in `vehicles.ts`, as toolkit solids: the replay's map and the mine models share them. The mines' haul trucks (`tabletop/haulRoutes.ts`, `haulFleet.ts`) are an illustration and the page says so. Never add them to an exported or AR model.
- The two downtown Prince George models stay separate. This page's (`city/`) draws 8 × 8 km with every main, tree and parcel, opened by a lens. Weather Studio's (`src/pages/dev-weather-studio/city`) draws the square its wind and rain are computed on, for Vancouver as well, and its walls have to match that grid. Both take their buildings from the City's open data layer. Share set-up between them, not geometry.
