# Michael Simulator

Open [/dev/michael-simulator](/dev/michael-simulator) from the PGMaps dev library. The red riding mower starts at a trailer yard in Carson City. Get both machines through the snowy crossing, return for the solo ride from Beatty and make it to the Las Vegas sign.

The film provides the order of events and the visual reference. The game gives you 17 chapters with 65 stops, ten nights in camp, 17 repair encounters and optional parts to collect. Steering, remaining daylight, fuel, water, energy, weather and the condition of the equipment matter at different stops. The distances on the 3D road are compressed. On the geographic map, about **498 miles** of riding can be drawn from these anchors. The film calls the trip about **700 miles**. The missing mileage is unresolved. The inferred lines and camp markers are unsuitable for navigation, access decisions or finding an overnight site.

## Start playing

1. Use **Start engine** or E, then follow the prompts. Hold W or ↑ to move, A and D or the left and right arrows to steer, S or ↓ to brake. F holds the throttle until the next task. The phone controls support simultaneous steering and throttle.
2. Aim for yellow markers, steer around obstacles and select low gear with G on steep or loose ground. Missing a part leaves you other ways to solve the problem at a stop. B opens the inventory. R recentres and resupplies the mower with a 20-second penalty.
3. At a stop, select an action or its number. Some encounters ask you to pick parts, engage a chain, line up a pulley, tension a winch, pack a damaged rack or stake a tent. The peg order depends on wind direction. Decisions affect the run. Improvised repairs in the film are game references only.
4. Use C for Chase, Driver, Drone or Side. Drag to look around. Double-click to centre. Escape pauses and H opens the controls. Open **Settings** to change renderer, motion, sound and scenery. **Practice** makes a temporary run and leaves the trip checkpoint alone. To try the windy tent, open [/dev/michael-simulator?practice=epoxy&task=1](/dev/michael-simulator?practice=epoxy&task=1).

The drive checkpoint lives in the browser when storage is available. The simulation works without a movie. A separate single-file version uses the PGMaps WebGL view and embeds its own maps, vegetation and workers.

## Follow the edit

Use V to switch between **Drive** and **Replay**, M for the route map and P for **Frames**. In Replay press Space or K to play or pause, J and L to step five seconds and Shift with a step key for 30 seconds. The chapter marks and elevation profile are seekable. Select a map stop to inspect its evidence, jump to a linked frame or practice the leg.

**Link video** opens a local file in the browser. Use the supplied 41:05.75 cut of _Very Normal Video_ (video ID `Dcfc4CezDy0`). The film time drives the map and replay together. Select **Follow** to centre the map on the estimated ride. A duration fit can compensate for a different playback rate. It cannot compensate for different edits. Relink the file after leaving the page. The linked media stays on the device.

If no movie is linked, Replay can show the closest available matched still from a local ZIP or a private copy with pictures included. Read the picture's own time below it. Selecting that picture opens its marks in Frames. If the nearest picture is more than 18 seconds away, only its time appears. The map and 3D view remember their own picture sizes. On small maps the picture opens collapsed to leave the stops visible.

Route order and film order are separate. The map shows a dashed transfer or cuts directly between scenes when the intervening ride is missing. The late overlook, escort, Strip montage and garage cutaways use local sets. A replay marker held at a known place does not locate the camera. The sequence at 39:55.6 revisits the Luxor. The final desert outtake has no location fix.

## Match one frame or a whole place

- Open [the tailings and far playa at 17:18](/dev/michael-simulator?view=photos&t=1038&feature=ref-1038-playa). The numbered points match subjects on the image and map. The arrow shows the estimated route position. The kept camera has its own direction marker. A picture of a mountain can be many kilometres from the summit.
- The PGMaps source includes the reference list and instructions for 139 marks on 130 stills. Open **Frames → Open stills ZIP** for a supplied matched set, or choose the movie to read specific times. For local ZIP imports, use the Store method (no compression), up to 96 MB per archive. Each JPEG must be 2 MB or smaller, named `frames/<film second>.jpg` at a listed second. Only available stills are offered. No footage, private links or personal marks ship in the repository.
- Search by place, repair, camp or timestamp. Select a number again to zoom. **By place** groups marks with identical subject coordinates, including repeated visits and your own marks. Click the map to order available places by distance from that click. Select a crop to open the indicated detail. [Luxor](/dev/michael-simulator?view=photos&t=2317&feature=ref-2317-luxor) links the original pass to the flashback. The broader topic buttons still follow the story across places. **Map or caption** isolates locations for which the reference set has only a graphic. An estimated area can represent several different shooting positions.
- Use **Add mark** to choose the picture detail and its location. Choose a known subject, place a new one on the map or enter coordinates as latitude then longitude. GeoJSON uses longitude first. Give the detail a name and record the evidence. Save with **Keep link**. An area mark stays out of the camera fit. A control point contributes to it. A check point tests it independently.
- **Match terrain** opens the shared photo controls. Compare the skyline and your point pairs, adjust the camera and inspect the individual residuals. Check the landscape with more than one feature. A low pixel error on a smooth horizon can fit several directions. Keep the camera only as an estimate. The comparison sheet exports the scene and the observed frame.
- **Save links** writes the full GeoJSON with built-in and personal marks. **Save cameras** writes separate camera estimates. Open these files again in the frame and matching panels. Save before closing the page. The local camera format and comparison controls are shared with Visual Quality. Reopening estimates never moves the story pins or edits a later replay.

## How to read the camps

Times below are review cues. A map pin at a named landmark identifies the landmark itself. There is no GPS track in the source material and no tent position has been surveyed. A road, town or feature in the last column provides geographic context only. The full list is in [placeSources.ts](../src/pages/dev-michael-simulator/core/placeSources.ts). [observations.ts](../src/pages/dev-michael-simulator/core/observations.ts) records the detail, uncertainty and percentage coordinates of each reference.

| First cue | What the film supports                                                                                                        | Area to check                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 04:06     | Michael says the cameras missed this night. The sketch at 04:24 shows the first canyon.                                       | [Brunswick Canyon](https://www.openstreetmap.org/way/14401812)            |
| 06:18     | Mud, dinner and junipers at the following cold start constrain the landscape.                                                 | [Pinenut Creek Road](https://www.openstreetmap.org/way/14289613)          |
| 10:26     | The descent reaches trees below the windy crest. The aerial shows patchy snow.                                                | [Track below the summit](https://www.openstreetmap.org/way/805561081)     |
| 14:17     | The stone rim and the 15:30 paper map identify a pool by the East Walker River. The sleeping area is unknown.                 | [Walker River Hot Spring](https://www.openstreetmap.org/node/12793322718) |
| 16:36     | Two tents, a low ridge and the cut to the mining towns leave several valleys possible.                                        | [West of Hawthorne](https://www.openstreetmap.org/way/827161474)          |
| 20:25     | A dry lake at dawn is consistent with the flats north of Beatty. The tailings in the preceding cut could be a different site. | [Sarcobatus Flat](https://www.openstreetmap.org/way/99263722)             |
| 23:25     | The first solo night comes soon after Beatty. Rice, donkeys and high wind identify the scene.                                 | [South of Beatty](https://www.openstreetmap.org/way/1328035774)           |
| 28:40     | The pulley repair needs to cure. Gusts catch the orange tent on the exposed ground.                                           | [Near Crystal](https://www.openstreetmap.org/way/415309946)               |
| 33:34     | The stove, chili and edited flames precede the long climb. No open fire here in play.                                         | [Tecopa Road corridor](https://www.openstreetmap.org/way/14309271)        |
| 36:24     | The repaired mower, frost and diffuse glow come after the pass. The ridge conceals the city.                                  | [Mt Potosi Canyon Road](https://www.openstreetmap.org/way/828557549)      |

The mapped [cow at Longstreet](https://www.openstreetmap.org/node/11668407084) and [Potosi Mountain](https://www.openstreetmap.org/node/301946299) illustrate the difference between a subject and an observer. At 26:30 the pond has its own point. At 34:42 the mountain is a backdrop. The mill area is based on machinery, tailings and [Bonnie Claire's history](https://edits.nationalmap.gov/apps/gaz-domestic/public/search/names/863886). The highway and city sightline are estimates along the [SR 160 corridor](https://www.openstreetmap.org/way/895075059). The later escort briefly uses a paved set while the geographic marker stays at the overlook.

## Graphics and source projects

The route map uses a local [Nevada OpenStreetMap extract](../public/licenses/michael-roads/Field-references.md), distributed separately under ODbL. Streets and dirt tracks end at the cut boundary. [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) supplies the relief. Rebuild `nevada.png` with `python3 scripts/michael-simulator/terrain.py ../tiles`. The 54 one-degree source tiles are reduced to 224 samples per degree, about 400–500 metres on the ground. The driving surface, near banks, weather and city spacing are staged. The comparison tool can use the broad relief to test a skyline. It cannot resolve individual tents or a bend in a track.

The simulator and Ski Hills share [the mesh playback contract](../src/lib/engines/meshPlayback.ts). Both request scene meshes and live frames. Visual Quality uses the same renderer catalogue, scene coordinates, tree records, environment and worker lifecycle. A supported SmartImposter worker can render the ride. PGMaps WebGL carries the full local lighting, weather and leaf cutouts and runs without a worker. The worker uses opaque vegetation and regional models for some distant stems. The page reports any fallback in Settings.

- [Forest Tree Lab](https://github.com/ahzs645/forest-tree-lab) supplies the existing calibrated drawing bank, checked by [the importer](../scripts/forestry/forest-tree-lab.ts). Its single-specimen viewer adapters would replace the species mix on a ride. Keep the inventory drawings and the separate illustrative dryland pack distinct.
- [ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree/tree/ffd1b960b3c9f81afe7bac006042e3b5f5ddf658) 2.24.0 matches the catalogue already in PGMaps. With a clean checkout at this revision, run `TREEGEN_DIR=../ProcThreeTree node --import tsx scripts/michael-simulator/dryland.mjs`. The pack includes 32 models, 65 seeded variants and 37 cutout sheets. The two Beavertail Cactus variants change in 2.31.0. The [native comparison](michael-native.md) explains why to match names across versions.
- [DemoForest1](michael-patches.md) supplies patch and variation methods. [ForestRules](michael-forest-survey.md) checks repetition, ground contact and renderer placement. Inspect each seed in Visual Quality or in **Roadside scenery**. Choose local brush or a named shrub, set density and regeneration, turn trees, ground cover and debris on and off, and compare Near, Far and Live mesh.
- The [mowers](../public/licenses/michael-vehicle/Field-references.md) and riders follow the supplied film and dimensional references. Exact vehicle models, dimensions, gestures and the timing of some actions are estimated. The [truck and pickup](../public/licenses/michael-transfer/Field-references.md) share CC0 wheel geometry. See [camp assets and rebuild instructions](../scripts/michael-simulator/camp/README.md) for the selected CC0 gear. Tent panels and transitions use the same rig for replay and play. The display face is [Barlow Condensed](../src/pages/dev-michael-simulator/fonts/Barlow-OFL.txt).

## Run locally

Follow [PGMaps setup](../README.md#local-setup), then start the dev server. The working tree requires no film, external vegetation checkout, elevation download or API key to play. To create a standalone page that can open a movie or stills ZIP, run `node scripts/michael-simulator/build.mjs ../Michael-Simulator.html`.

```sh
npm run typecheck:core
npx vitest run src/pages/dev-michael-simulator src/pages/sharedMeshPlayback.test.ts src/lib/trees/dryland.test.ts src/lib/trees/patches.test.ts
npx playwright test tests/e2e/michael-simulator.spec.ts
```

The [loading report](map-layer-loading.md) describes the separate road layer test. The [engine protocol](engine-live-scenes.md) describes how to stage supported renderers.
