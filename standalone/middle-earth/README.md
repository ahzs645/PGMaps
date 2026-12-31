# Middle-earth with GeoToolkit

This private experiment recreates the main interactions of [Josh Puckett’s map](https://joshpuckett.me/middle-earth). It uses the optional illustrated map APIs in [the pinned GeoToolkit submodule](../../packages/geo-toolkit). It runs as a separate Vite app and leaves the deployed PGMaps routes, data and automatic workflows unchanged.

For a small example that needs no captured data, start with [DrawingExperience.tsx](../../packages/geo-toolkit/examples/toolkit-consumer/src/DrawingExperience.tsx) in the toolkit consumer and [the API guide](../../packages/geo-toolkit/API.md#illustrated-maps-and-story-playback).

## Run locally

Use the Node version in [the repository’s .nvmrc](../../.nvmrc), the repository dependencies and a browser with WebGL 2, OffscreenCanvas, transferable image bitmaps and worker font loading. Start in the PGMaps root. For a fresh checkout, initialize the submodules and install dependencies first.

```sh
git submodule update --init packages/geo-toolkit vendor/json-url vendor/document-kit vendor/legalkit
npm ci --ignore-scripts
npm run toolkit:build
npx playwright install chromium
npm run middle-earth:prepare -- /path/to/joshpuckett.me.har
npm run middle-earth:dev
```

An existing Chromium installation can be used by setting `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` to its executable for both preparation and tests. The import accepts an optional second argument with the path to a saved copy of [ink.json](https://joshpuckett.me/middle-earth/ink.json). Otherwise it requests this one file from the original site. The supplied HAR lacked the binary engraving response. Rerun preparation for an older atlas. The viewer now requires `overview.png`, `detail.webp` and the survey metadata in `atlas.json`.

```sh
npm run middle-earth:test
npm run middle-earth:build
```

The manual Playwright suite starts its own server on port 4319. Run it separately from the build so Vite can keep the same page loaded through the reveal. The build typechecks the experiment and writes both a conventional site to `standalone/middle-earth/dist/` and a self-contained `Middle-earth.html` inside that directory. The standalone entry embeds MapLibre 6’s worker so journey lines also render offline. Serve the directory locally if the browser restricts local HTML files.

### Compare with the original

After building, run `npm run middle-earth:compare` to visit the public reference in Chromium and repeat the same actions against the self-contained build. This manual check writes `standalone/middle-earth/dist/Comparison.html` with 16 paired screenshots for desktop and phone. Drag the divider or use its arrow keys. Click either side’s button to view that capture in full. Rebuilding clears this report. No screenshot leaves the local browser and filesystem.

The first twelve pairs use reduced motion for consistent stopping points. The last four pairs use full motion to sample the title, the reveal, a close-up during chapter four of The Hobbit, and the return. The local captures wait for the terrain and label transitions to settle at each stationary view. The screenshots capture comparable stages of navigation. They are sensitive to processor load, network latency, and the reference’s randomized ink pattern. The browser tests check the intermediate mask and camera states directly. The reference site can change independently of the pinned HAR.

Use `DETAIL=1 npm run middle-earth:compare` for a separate dark-mode inspection of lettering and terrain. This writes 21 pairs to `dist/Details.html`. The first four views crop the 2093 × 1323 map at its original resolution. The rest follow wheel input at 1280 × 800, from the fitted map through nine Mirkwood zooms between 1.05× and 32×, back to the minimum, then to the Sea of Rhûn at 1.1× and 2.5×. The last five pairs show the Woodland Realm fading in, Loeg Ningloron, Dol Guldur, Eryn Vorn and Himling. The numbers describe the requested scale. Changes to the live camera or wheel handling can change the resulting crop.

The live chapter-four camera has no public zoom readout. At 1280 × 800, the pass fills the central area with dark mountain strokes. The comparison script looks for that change to time the capture. It waits for the real 40× camera state in GeoToolkit. The ink reveal can finish between screenshots, especially with software rendering. The gallery shows the frames the browser actually produced. It does not calculate a similarity score.

### Measure navigation

Run the manual benchmark on an idle machine after building. The optional argument is a saved single-file build from before the change.

```sh
npm run middle-earth:benchmark
npm run middle-earth:benchmark -- /path/to/previous/Middle-earth.html
LOCAL_ONLY=1 SOFTWARE_RENDERING=1 npm run middle-earth:benchmark -- /path/to/previous/Middle-earth.html
```

The default run visits the live map and opens the local HTML with external requests blocked. `LOCAL_ONLY=1` skips the live page. `SOFTWARE_RENDERING=1` forces SwiftShader and software canvas for headless machines. Compare results on the same machine with the same settings. A software renderer can be especially slow on the reference’s WebGL layers.

The benchmark uses Chromium, dark mode, a 1280 × 800 viewport and a device pixel ratio of 1. Three five-event bursts use the rounded input gaps from the first zoom in the supplied trace. Each wheel event uses an 80-pixel delta at (610, 336). Those two values are test inputs because the recording only gave event times. Reversing the gesture exercises the return to the overview. The script checks that the local scale increases and falls, and waits for the final terrain and lettering.

- `median` and `p95` are intervals between animation frame callbacks in milliseconds. `drawMedian` and `drawP95` are intervals between Chromium compositor `DrawFrame` events. A single callback’s execution time is a different measurement.
- `blocked` sums the portion of each main-thread long task above 50 ms during the wheel sequence. `elapsed` includes the scheduled input gaps, so it can grow when the main thread delays the next event.
- `ready` measures navigation start to the page’s controls appearing. It includes startup and the reveal. The live page can also incur network time. `peak` and `scale` report the local map’s maximum and final scales. The reference has no public camera readout.

For a longer local replay of the second recording, run the following command after building. The prior HTML argument is optional.

```sh
PAN_ZOOM=1 npm run middle-earth:benchmark -- /path/to/previous/Middle-earth.html
```

This mode compares local builds at 2093 × 1323 in dark mode. It starts near Sarn Ford at 8×, schedules five drags and 21 wheel events over 12.29 seconds and reports compositor intervals for the entire run and six movement phases. The input times come from the 08:48:18 trace, rounded to milliseconds. Its screenshots stop at 5.84 seconds. Pointer paths and 84-pixel wheel deltas are estimates. The last two drag distances are test inputs. Compare the reported camera samples because slow rendering can change where an interrupted zoom lands. These timings depend on the machine, display and browser. Run several passes on the same hardware.

### Open it in the illustrated map workshop

`npm run middle-earth:package` builds the viewer and packs it as `dist/Middle-earth.pgmaps-map.zip`. Import that in PGMaps' illustrated map workshop, under _Map packages_ ([how packages work](../../docs/illustrated-map-geographic.md#map-packages)). It stays in that browser. The reading position is not remembered there, since the frame has no storage.

### Data and attribution

Keep the HAR outside the repository. It can contain private browsing information. The importer reads successful responses from the original host and checks the SHA-256 digests of the release-specific JavaScript, page, credits and ink data. In an offline, empty Playwright context it runs the captured catalog and drawing initializers to export journey stops, chapter geometry, group names, illustrations and the glossary. Changes to those pinned inputs require a fresh review. The viewer uses local data and its own rendering code. Preparation also draws 27 peaks at four detail levels into `relief.png` and five forest styles at two scales with separate edge and inner crowns into `woods.png`. A WebGL 2 pass prepares the distant mountains and forests in `overview.png`. A second pass packs the Mountains of Mirkwood and the woodland and mountains by Rhûn into `detail.webp`. The remaining rows of `woods.png` hold the survey’s tree and marsh symbols, including 16 conifer and 12 reed variants. The importer uses reduced motion during export so each view contains one settled engraving style. These passes use the 23 mountain specimens from the pinned survey in area order. The coast, lakes, rivers, roads, 27 contour paths, labels and web positions stay separate. All execution of captured code is confined to preparation.

The typography, title plate, survey, illustration data, text and source thumbnails are third-party material. See [the original colophon](https://joshpuckett.me/middle-earth/colophon) for credits. Keep the generated `public/` and `dist/` folders and screenshots local. They are excluded from the PGMaps deliverable. Obtain rights before redistribution.

## Try the interactions

- Wait for the plate to fade and the ink to reveal the map. Reduced motion shortens this to a fade and skips camera flights and story playback.
- Drag, double-click, scroll or pinch to explore. Use the arrow keys to pan, plus and minus to zoom and **0** to reset. Click the ruler to switch between miles and leagues. Tap a translated place such as Rivendell to see its gloss.
- Choose **Journeys → There and Back Again**, then use the arrows to visit Bag End and the trolls. Escape first returns to the full route, then closes the journey.
- Choose **Follow along → The Hobbit**. Drag the chapter marks, or use Left and Right. With motion enabled, advance from chapter 3 into chapter 4 and wait for the camera to visit the stone giants and return. Use `?read=hobbit-3` on the local server for a shortcut.
- The app remembers the last chapter of each volume in local storage when available. The URL uses `?read=<book>-<chapter>` on the server and a hash for local files. Open **Colophon** for the gallery and reading list. Source links leave the local copy.

## How the toolkit and the atlas fit together

The four additions are opt-in exports from `@pgmaps/geo-toolkit/map`. Existing geographic maps use the same defaults as before. The consumer can use any of the four separately.

| Capability                    | GeoToolkit                                                                                                                                                                                                                     | Atlas inputs                                                                                                                                                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planar coordinates and layers | `createPlanarCoordinates` converts between sheet, screen and map coordinates. `MapDrawingLayer` sizes its canvas for the viewport and pixel ratio, paints on camera changes and manages animation frames and cleanup.          | `model.ts` specifies a 2,000 × 1,250 sheet in a 4,096-unit world. `AtlasMap.tsx` puts the terrain below MapLibre, `MapRoute` on the WebGL surface and the lettering and travelers above it.                                                                                                    |
| Label placement and picking   | `createLabelLayout` reserves space for controls, tries alternative positions, rejects collisions, applies zoom limits and tests taps against accepted boxes. `drawLabel` measures and paints grouped text.                     | `lettering.ts` specifies typography, zoom thresholds, alternate names and curved glyph positions. The story cast and selected events get first choice of space. A second layout tests taps against the visible positions during movement.                                                      |
| Loading and reveal            | `useMapAssets` coordinates the loader with the first canvas paint and exposes error and retry state. `MapReveal` runs a built-in or custom transition and handles reduced motion.                                              | `loadAtlas` waits for the paper, lettering, fonts, artwork and data. `Reveal.tsx` supplies the title and an ink mask. Interaction starts after the reveal.                                                                                                                                     |
| Story animation               | `storySequence` samples timed cues. `playMapStory` controls the camera and playback with pause, resume, seek, speed, cancellation and release on external navigation. `storyPath` measures traveler progress along a polyline. | The catalog supplies chapter legs, party membership and optional close-ups. `timing.ts` schedules the camera and the party. `AtlasMap.tsx` supplies framing and artwork. `Player.tsx` handles menus, reading position and keyboard gestures. Individual journey stops use `useFlyToSelection`. |

The sheet uses a flat, north-up view. Its padded extent is 2,060 × 1,430 sheet units. The fitted camera can slide along the axis with room to spare. At 1280 × 800 the center can move about 64 CSS pixels east or west, with no vertical movement. At 1024 × 900 it moves vertically. A 390 × 844 phone starts fitted to the height, then allows both axes when zoomed out to 0.34×. The atlas applies those bounds through MapLibre for drags, keyboard input and wheel gestures. The zoom limit follows detail in nearby survey cells, from 48× on open ground to 96× around landmarks. Run the preparation step again for older atlases to include illustration scale and visibility thresholds. The map handles pan, zoom, gestures and flight. The atlas supplies its own miles-to-leagues conversion. Camera and route coordinates only describe this illustration.

## Evidence and limits

The captured catalog contains 1,606 features, 64 landmark drawings, 16 journeys with 172 stops, and 81 chapters across four volumes. The test suite checks both 1280 × 800 and 390 × 844 frames, then steps through every stop and chapter in desktop Chromium with reduced motion. It queries the actual MapLibre layers and rendered route features, tests touch controls at phone size, and exercises the reveal, interruption and a chapter close-up separately with motion enabled.

### What changed during comparison

| Observed difference                                                            | Revision and verification                                                                                                                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The narrow toolbar clipped text and the first date collided with Rivendell.    | Adjusted spacing and placed the date on a separate line when space is tight. Rechecked the rendered 390-pixel view and touch menu.                                         |
| The coastline lost its offshore contours and roads dominated local views.      | Draw the survey contours in screen pixels. Check the Sea of Rhûn and the western coast against the live map. Split mixed travel modes at shared vertices.                  |
| At 40×, extra peaks filled the pass and the party appeared to split too early. | Kept summit spacing fixed in sheet units near the pass. Exported group membership between leg boundaries. Compared the chapter four close-up and tested the return flight. |
| Under load the test could miss the entire ink transition.                      | Bounded the progress made in a single delayed frame. Verified partial transparency on animation frames after deliberately holding the overview image.                      |

The toolkit integration includes these regression checks.

- Drag the fitted sheet vertically, horizontally and diagonally, zoom about the cursor and return to the minimum scale. Check the center against the live map’s measured limits, including the change of axis on resize and the separate phone home view.
- Compare visible stop projections to the real MapLibre viewport before and after zoom and resize. Both canvases use CSS pixels for interaction even on a phone with a 2× backing buffer.
- Tap the relocated Rivendell label in the Fellowship journey on a phone and desktop. Verify that its old printed position no longer opens the gloss.
- Measure the dark ink in the first line of Rivendell during a small zoom about its marker and a 31-pixel pan. The horizontal offset from the projected town must vary by less than one CSS pixel.
- Pan the town to the right edge, sample the name every 40 ms and check that the moving and reduced-motion layouts settle at the same destination. Tap the relocated name.
- Reset the map while chapter four pauses at 40×. Check the overview after the scheduled return would have finished. With reduced motion, skip the close-ups, including the chapter six scene that ends at 44×.
- Check both boats at Mithlond after jumping from Mirkwood. Return to the same camera and compare the letter and paper coverage.
- Check the Celduin lettering across three views of Dorwinion, alternate positions for the Misty Mountains, and the individual glyph centres in the Brown Lands.
- Exercise the field subdivisions, road dot positions and variable channel widths. Sample the Hoarwell mouth on the canvas and compare moving and reduced-motion frames.

### Rendering and timing

MapLibre draws the journey routes. During free navigation and chapter playback its transparent WebGL buffer uses one eighth of the viewport width and height. Selecting a journey restores the device pixel ratio for the route lines. Both drawing layers keep their own resolution throughout.

The terrain worker blends from the overview into individual marks and relief plates from 1.05× to 1.7×. Preparation exports the survey grid for pine woods and marshes through the maximum camera scale. Each record holds the appearance threshold, position, variant, size and distance to water. Sorting by threshold lets the worker skip all finer levels. New marks grow between existing ones. Near the shore they shrink, fade and are clipped at the water. Dense woodland uses the surveyed grid through 96×. Above the fourth detail level, the worker generates only the visible cells and keeps six recent areas with a 10% pan margin. It chooses different specimens at forest margins, in closed canopy and in the conifer patches. Some conifers belong to the mixed canopy. Drawing them in a separate pine layer would double their density.

The Brown Lands and nine other waste areas use a permanent grid of single dots. Each point has an appearance threshold and a size variant. Wet cells remain empty on the shore of Núrnen. Field parcels in the Shire and Dorwinion share corners and subdivide at higher zoom. The viewer blends field levels over the last 2% of the zoom interval. The reference uses a 280 ms timer.

The relief plates retain the paper inside the peaks so they cover trees beneath each ridge. Nearby levels crossfade around the geometric mean of their scales. The worker clears road and water corridors before painting the lines. Dots keep their phase from the start of the road across pans. At close zoom up to three more contours appear at nine-pixel intervals on the water side of the coast and lake boundaries.

River channels keep a width profile along the length of each reach. The worker draws the banks together and removes the connected interiors to open tributary mouths. The foreground draws moving streaks in visible channels once the opening reaches three CSS pixels. Reduced motion disables these streaks. Bridges and fords use the surveyed road crossing and the changing river width. On the Last Bridge the larger illustration starts at 10.8×. The two harbour symbols at Mithlond use a mast, sail and hull with paper cleared around them.

The gaps behind offshore labels remove only contour ink. During preparation each line of text qualifies when its centre and at least six of nine samples over its bounds are on water. This includes Himling even though it is a land feature. The survey adds a fifth of a capital height to each edge of the gap. Straight labels store scale intervals. Curved names such as the Sundering Seas have a measured box at each 1/32 octave. Overlapping gaps are combined at Rhûn so that the inner loop resumes only to the right of the name. The tests inspect the terrain and lettering independently.

The captured release has 16 names with qualifying boxes. Fourteen can clear contours within the 96× zoom limit. At Nenuial the number of qualifying lines changes from zero at 2.5× to one at 4× and three at 6×. The reference has a separate flag for removing marks from its printed artwork. It uses that flag in print mode. Himling has no print flag and still clears contours in the normal view.

The worker draws coastlines, water and their contour paths at the current scale throughout the blend. It keeps an oversized bitmap for short pans. `background.ts` limits it to one pending render at a time, skips intermediate views and requests a final repaint after 80 ms of small movements.

The lettering worker loads the three weights of both Wynn and Wynn Upright, measures the atlas text and makes two resolutions of a sprite sheet at startup. Each sprite holds a complete line or a single glyph for curved text. Initials in a region name pass a single viewport fit check. When their outlines touch, the layer draws all the letters in front of the outlines. The worker exits when the sheets are ready. Both bitmaps are released when the atlas closes.

The importer records each label’s family, weight, capital height, spacing, fade range and visibility at quarter-octave intervals. Alternate names have their own intervals. For example, the translation below Loeg Ningloron is suppressed in the captured layout. The unselected survey excludes journey events and paths from its collision decisions. GeoToolkit handles the selected journey separately. Text keeps its typeset case, line breaks and attached symbols. Six large names including both lines of the Brown Lands use individual letter centres. Curved text uses the visible part of the original centreline, smoothed for the current capital height. The first choice avoids junctions. On collision, the layout checks up to eight half-name shifts in each direction. The worker clears more space around lettering over dense woodland. Detail names begin fading in at 80% of their target scale and reach 94% opacity at the target.

On every camera frame, `lettering.ts` projects each visible name, computes continuous sizes in CSS pixels and uses GeoToolkit to reserve space for its destination. `letterMotion.ts` moves labels between collision anchors with a critically damped spring. Panning moves their world anchors immediately. New names wait 90 ms before a 200 ms fade, and disappearing names fade over 150 ms. Reduced motion skips the waits and easing. Taps use the visible boxes throughout the move. The map drives repaints during camera movement and the drawing layer finishes any remaining transitions after movement stops.

The reveal waits for the first terrain and lettering bitmaps. A 700 ms title fade leads into a 2.3 second ink spread and a 350 ms final fade. The mask reuses precomputed paths. Dark mode selects the palette at startup. The terrain worker grades the finished bitmap so a short pan can reuse it. Reload after changing the system colour scheme.

Journey flights use the distance, starting and ending scales, and whether the destination is offscreen. Durations range from 560 to 2,600 ms. Chapter flights range from 1.4 to 3.4 seconds. On a sequential chapter change, movement starts 55% through the flight. On a jump it starts 252 ms after arrival. The longest traveler path sets the walking time at 105 screen pixels per second, bounded to 4.2–10.5 seconds for chapters with movement. A returning close-up holds for 4.5 seconds. The wheel adapter accumulates the destination at the cursor and uses a 68 ms time constant for discrete wheel input.

The annotation layer draws a separate stencil for the lettering and landmark clearances. The terrain worker sends a blank paper bitmap at the same resolution and origin as each finished view. On a distant jump the layer reapplies the stencil when the new bitmap arrives. During animated zoom, the viewer draws paper-coloured outlines in a single pass and restores the aligned paper when the camera settles. Panning and reduced motion use the full stencil. The controls use the captured paper texture at a 900-pixel background size in both colour schemes.

The paper uses mirrored textures and seeded grain anchored to sheet coordinates. As the camera zooms in, the background blends to a softened texture and finer grain levels. The browser suite checks the zoom limits on the plain and at Cair Andros, samples unmarked paper at 96× in dark mode and compares the same patch after a 48-pixel pan and return.

While the camera is still and a river, the sea or a scene keeps moving, the annotation layer keeps one finished copy of the names and landmarks and paints only the moving marks around it. The copy is dropped as soon as the camera, the journey, the page's size or the paper changes. Reduced motion draws once and stops, as before.

The survey (`atlas.json`) is stored gzipped in the single file and inflated by the browser, and the pictures are decoded away from the main thread, all at once. Saved builds on one headless machine with SwiftShader, before and after: the first terrain in 2.7 to 2.9 s and 2.0 to 2.2 s (three loads each), main-thread long tasks while loading 0.92 to 1.02 s and 0.43 to 0.51 s, the single file 39.2 and 28.0 MB. With a river in view and the camera still, script took 548 and 26 ms of each second. The wheel replay's frame intervals barely changed. None of this was measured on a graphics card.

The terrain worker is bundled as a classic script. Keep function declarations out of blocks in anything it imports: a declaration in a block also declares a variable for the whole function, and minifying can give it the name of something else there. Until this was found, built copies (never the dev server, so never the suite) stopped drawing terrain at the first field past 6×. The benchmark's wait for the final terrain catches it.

### Remaining limits

Short-lived scaling can soften the terrain during motion. The atlas recomputes collisions at the current zoom, so names can change sides or appear at different scales from the reference. The sparse woodland grid outside the orchards stops gaining new marks at about 48×. Individual strokes, the shape and timing of transitions between relief levels, coastline strokes, fine label spacing, individual traveler positions and the colophon can still differ. The camera uses MapLibre and GeoToolkit interpolation, so matching the duration does not guarantee the same intermediate position. The comparisons cover selected views. Full motion for every chapter, every hidden scene, GPU performance on the recording device and other browsers remain unverified.
