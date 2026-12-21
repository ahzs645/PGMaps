# Middle-earth with GeoToolkit

This private experiment recreates the main interactions of [Josh Puckett’s map](https://joshpuckett.me/middle-earth). It uses the optional illustrated map APIs in [GeoToolkit at 83e19c5](https://github.com/ahzs645/geo-toolkit/tree/83e19c5385fa9e4c36ac60ff3450c80fde0e39d0). It runs as a separate Vite app and leaves the deployed PGMaps routes, data and automatic workflows unchanged.

For a small example that needs no captured data, start with [DrawingExperience.tsx](../../packages/geo-toolkit/examples/toolkit-consumer/src/DrawingExperience.tsx) in the toolkit consumer and [the API guide](../../packages/geo-toolkit/API.md#illustrated-maps-and-story-playback).

## Run locally

Use Node 24, the repository dependencies and a WebGL 2 browser. Start in the PGMaps root. For a fresh checkout, initialize the submodules and install dependencies first.

```sh
git submodule update --init packages/geo-toolkit vendor/json-url
npm ci
npm run toolkit:build
npx playwright install chromium
npm run middle-earth:prepare -- /path/to/joshpuckett.me.har
npm run middle-earth:dev
```

An existing Chromium installation can be used by setting `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` to its executable for both preparation and tests. The import accepts an optional second argument with the path to a saved copy of [ink.json](https://joshpuckett.me/middle-earth/ink.json). Otherwise it requests this one file from the original site. The supplied HAR lacked the binary engraving response.

```sh
npm run middle-earth:test
npm run middle-earth:build
```

The manual Playwright suite starts its own server on port 4319. Run it separately from the build so Vite can keep the same page loaded through the reveal. The build typechecks the experiment and writes both a conventional site to `standalone/middle-earth/dist/` and a self-contained `Middle-earth.html` inside that directory. Serve the directory locally if the browser restricts local HTML files.

### Compare with the original

After building, run `npm run middle-earth:compare` to visit the public reference in Chromium and repeat the same actions against the self-contained build. This manual check writes `standalone/middle-earth/dist/Comparison.html` with 16 paired screenshots for desktop and phone. Drag the divider or use its arrow keys. Click either side’s button to view that capture in full. Rebuilding clears this report. No screenshot leaves the local browser and filesystem.

The first twelve pairs use reduced motion for consistent stopping points. The last four pairs use full motion to sample the title, the reveal, a close-up during chapter four of The Hobbit, and the return. The screenshots capture comparable stages of navigation. They are sensitive to processor load, network latency, and randomized ink patterns. The browser tests check the intermediate mask and camera states directly. The reference site can change independently of the pinned HAR.

The live chapter-four camera has no public zoom readout. At 1280 × 800, the pass fills the central area with dark mountain strokes. The comparison script looks for that change to time the capture. It waits for the real 40× camera state in GeoToolkit. The ink reveal can finish between screenshots, especially with software rendering. The gallery shows the frames the browser actually produced. It does not calculate a similarity score.

### Data and attribution

Keep the HAR outside the repository. It can contain private browsing information. The importer reads successful responses from the original host and checks the SHA-256 digests of the release-specific JavaScript, page, credits and ink data. In an offline, empty Playwright context it runs the captured catalog initializers to export journey stops, chapter geometry, group names, illustrations and the glossary. Changes to those pinned inputs require a fresh review. The viewer uses local data and its own rendering code. All execution of the captured catalog code is confined to preparation.

The typography, title plate, survey, illustration data, text and source thumbnails are third-party material. See [the original colophon](https://joshpuckett.me/middle-earth/colophon) for credits. Keep the generated `public/` and `dist/` folders and screenshots local. They are excluded from the PGMaps deliverable. Obtain rights before redistribution.

## Try the interactions

- Wait for the plate to fade and the ink to reveal the map. Reduced motion shortens this to a fade and skips camera flights and story playback.
- Drag, double-click, scroll or pinch to explore. Use the arrow keys to pan, plus and minus to zoom and **0** to reset. Click the ruler to switch between miles and leagues. Tap a translated place such as Rivendell to see its gloss.
- Choose **Journeys → There and Back Again**, then use the arrows to visit Bag End and the trolls. Escape first returns to the full route, then closes the journey.
- Choose **Follow along → The Hobbit**. Drag the chapter marks, or use Left and Right. With motion enabled, advance from chapter 3 into chapter 4 and wait for the camera to visit the stone giants and return. Use `?read=hobbit-3` on the local server for a shortcut.
- The app remembers the last chapter of each volume in local storage when available. The URL uses `?read=<book>-<chapter>` on the server and a hash for local files. Open **Colophon** for the gallery and reading list. Source links leave the local copy.

## How the toolkit and the atlas fit together

The four additions are opt-in exports from `@pgmaps/geo-toolkit/map`. Existing geographic maps use the same defaults as before. The consumer can use any of the four separately.

| Capability                    | GeoToolkit                                                                                                                                                                                                                     | Atlas inputs                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Planar coordinates and layers | `createPlanarCoordinates` converts between sheet, screen and map coordinates. `MapDrawingLayer` sizes its canvas for the viewport and pixel ratio, paints on camera changes and manages animation frames and cleanup.          | `model.ts` specifies a 2,000 × 1,250 sheet in a 4,096-unit world. `AtlasMap.tsx` puts the terrain below MapLibre, `MapRoute` on the WebGL surface and the lettering and travelers above it.                                                            |
| Label placement and picking   | `createLabelLayout` reserves space for controls, tries alternative positions, rejects collisions, applies zoom limits and tests taps against accepted boxes. `drawLabel` measures and paints grouped text.                     | `art.ts` specifies typography, zoom thresholds, alternate names and curved glyph positions. The story cast and selected events get first choice of space. The same layout returns a glossary entry on click or tap.                                    |
| Loading and reveal            | `useMapAssets` coordinates the loader with the first canvas paint and exposes error and retry state. `MapReveal` runs a built-in or custom transition and handles reduced motion.                                              | `loadAtlas` waits for the paper, lettering, fonts, artwork and data. `Reveal.tsx` supplies the title and an ink mask. Interaction starts after the reveal.                                                                                             |
| Story animation               | `storySequence` samples timed cues. `playMapStory` controls the camera and playback with pause, resume, seek, speed, cancellation and release on external navigation. `storyPath` measures traveler progress along a polyline. | The catalog supplies chapter legs, party membership and optional close-ups. `AtlasMap.tsx` supplies timing, framing and artwork. `Player.tsx` handles menus, reading position and keyboard gestures. Individual journey stops use `useFlyToSelection`. |

The sheet uses a flat, north-up view. The map handles pan, zoom, gestures and flight. The atlas supplies its own miles-to-leagues conversion. Camera and route coordinates only describe this illustration.

## Evidence and limits

The captured catalog contains 1,606 features, 64 landmark drawings, 16 journeys with 172 stops, and 81 chapters across four volumes. The test suite checks both 1280 × 800 and 390 × 844 frames, then steps through every stop and chapter in desktop Chromium with reduced motion. It queries the actual MapLibre layers and rendered route features, tests touch controls at phone size, and exercises the reveal, interruption and a chapter close-up separately with motion enabled.

### What changed during comparison

| Observed difference                                                            | Revision and verification                                                                                                                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The narrow toolbar clipped text and the first date collided with Rivendell.    | Adjusted spacing and placed the date on a separate line when space is tight. Rechecked the rendered 390-pixel view and touch menu.                                         |
| The coastline lost its offshore contours and roads dominated local views.      | Added a cached coastal stroke layer, adjusted stroke widths and split mixed travel modes at shared vertices. Checked the overview and both of the first two stops.         |
| At 40×, extra peaks filled the pass and the party appeared to split too early. | Kept summit spacing fixed in sheet units near the pass. Exported group membership between leg boundaries. Compared the chapter four close-up and tested the return flight. |
| Under load the test could miss the entire ink transition.                      | Bounded the progress made in a single delayed frame. Verified partial transparency on animation frames after deliberately holding the ink response.                        |

The toolkit integration adds three regression checks to the comparison.

- Compare visible stop projections to the real MapLibre viewport before and after zoom and resize. Both canvases use CSS pixels for interaction even on a phone with a 2× backing buffer.
- Tap the relocated Rivendell label in the Fellowship journey on a phone and desktop. Verify that its old printed position no longer opens the gloss.
- Reset the map while chapter four pauses at 40×. Check the overview after the scheduled return would have finished. With reduced motion, skip the close-ups, including the chapter six scene that ends at 44×.

The viewer uses a 700 ms title fade period, a 2.3 second ink reveal and a 350 ms final fade. Normal selection flights take 1.5 seconds. A close-up can interrupt the route for a flight and a 4.5 second hold. These are implementation timings, chosen by visual comparison. Network time, worker startup and hardware affect the live experience.

The live comparison covers selected matching views. The camera positions, book and journey controls, and title plate are close. Coastline offsets, terrain strokes, forest density, some label placements, marker shapes and the colophon still differ. The playback timing, traveler grouping during complex legs and illustrated surprises are approximations. The prototype paints on the main thread and does not reproduce the original worker renderer. Dark mode uses a filter. Full motion on every path, every hidden scene, device performance and Safari or Firefox parity remain unverified.
