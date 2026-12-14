# Streaming trees in the road view

PGMaps builds one background scene from the road view's existing terrain and inventory. The bundled Worldgen, Nanite and SmartImposter workers draw it when their ground and coarse forest are ready. The camera then gets detailed trees in geographic tiles as it moves along the road. Reports and exported scene packages use the full stand for their requested viewpoint and format.

## Tile selection and handoff

The host sets `more` when the current camera still needs another batch. Worldgen draws the first cold batch immediately. For subsequent batches it holds the resident stand through the burst, then updates the detailed tiles and their occupancy mask together. It publishes on the final message, on capture or at the first frame after 750 ms, whichever comes first. A host that omits the flag commits each message. A tile reply acknowledges receipt and can precede the next visible swap.

Native baked trees use the same species, two seeded meshes and eight bearings per mesh as the stopped view. The [build and browser test](../scripts/forestry/tree-views/README.md#compiled-native-trees) generate and verify a content-addressed atlas. The browser requests it only for the baked style. A missing, unverifiable or damaged download falls back to the same incremental rasterizer. The far clumps are assembled from that atlas. This leaves stand placement, crown widths and the pinned Forest Tree Lab inputs unchanged.

- A live preview uses a fixed local east and north coordinate frame for the route. For road bounds up to 18 km across, the terrain extends 3 km past the route's widest side. Its posts are at least 15 m apart, with a cap of about 641 posts per side. Longer roads use a 6 km terrain window around the starting eye and can require a fresh background farther along the route. Tree tiles use one 256 m grid within each background scene.
- PGMaps generates detailed trees from the native 4 m placement band and reuses its geographic patch seeds across tile boundaries. Each stem belongs to one tile. The placement inputs include vegetation inventory, harvest and retention, water and other clearings. Terrain seating in each worker uses the ground that worker draws.
- Within 220 m, the tile queue favors proximity in every direction so nearby trees and useful shadow casters arrive first. Beyond that it requests detail within the camera's view plus 20° to each side, up to 625 m from the nearest tile edge. An elevation sample probe lowers the priority of tiles behind an apparent ridge. It is a scheduling hint so uncertain or partly visible tiles eventually arrive. An open valley keeps its far canopy and preferentially fills in the nearer visible slope.
- The sender prepares up to two tiles per update at least 120 ms apart. One update can be in flight. The active list holds up to 48 tiles, and a loaded tile can stay to 850 m to reduce churn when the camera turns or backs up. These messages reuse the existing terrain and VRI reads. Each worker checks the background generation before applying changes.
- After 30 seconds waiting for a tile reply, the road view reports the delay and keeps both the coarse cover and the pending batch. A late acknowledgement for the current generation resumes streaming. Replacing the scene discards the pending batch. Two consecutive worker errors still pause detail.
- The coarse forest supplies a picture while tiles load. Worldgen and Nanite update an occupancy texture in the same frame that draws incoming detail. SmartImposter swaps the tile's coarse instances for detailed stems in its next forest update. Removing detailed trees restores coarse cover in those cells. The live viewing gap clips the coarse canopy, detailed trees and their shadows.
- Worldgen reuses its model and impostor cache across streamed tiles. Nanite grows a shared set of species and crown-width variants for the preview, then reuses the GPU instance buffers and draw pipelines. Nanite has a 100,000-stem budget for active detail. If a tile would exceed that budget, its coarse fallback stays visible. The report path still uses its own tree models, attributes and full-density stand.
- Nanite prepares four live crown widths per species. PGMaps lists the regional mix, every recorded species and mix entry, and any imported replacement stems in the empty preview background. This selection covers the full inventory for the generation, including trees outside the starting view. Each tile still carries the full PGMaps species table. The worker resolves its indices by name. A stand with all 17 species can still require the full atlas.
- SmartImposter takes the road alignment in local metres through `tree-tile-route-v1`. The alignment keeps the denser fallback fixed as the camera moves. The worker fills tiles within about 480 m of the road more closely than the rest of the terrain, allowing about 96,000 candidate positions for this band. Every coarse cell holds its inventory crown closure, in trees at their own crown width where the budget allows and wider crowns where it does not (`docs/smartimposter-integration.md`). SmartImposter keeps the terrain and atlases through each tile swap, caps the buffer at 1.3 million pixels and keeps its coarse trees if an update would exceed its 500,000-stem budget.

## Light and evidence

Under **View options → Trees → Exposure**, choose [Tree Lab](forestry-tree-lighting.md) for a renderer-specific correction measured in low sunlight, or choose a fixed value from −1 to +2 stops. The default is 0 stops. A stop doubles or halves the exposure of the lit image. The selected clock and sun direction still determine what casts shadows. The PGMaps assessment reads its own terrain, forms and sightlines.

Nanite's live preview restores diffuse sky light to the shaded foliage in its coarse canopy and stand impostors. The added light follows the environment's hemisphere light. At the same Purden Lake station, the far canopy crop went from mean luma 16 to 60 on a 255-point scale with the sun at 13.7° and default exposure. The sky crop stayed at 202. Worldgen's canopy at the same camera measured 70. Final capture class passes use their existing colours.

The coarse canopy is a lower-resolution interpretation of the inventory. Narrow cutlines and retention islands smaller than its ground sampling need careful inspection in preview and report images. The workers share tree placement inputs and use their own representations, lighting and shadow calculations. SmartImposter applies the clock, exposure, cloud cover, snow on the ground and visibility to the live view.

## Verification

Use Chrome with hardware acceleration. Run the same 1 km camera movement at Tabor Mountain and Purden Lake in each bundled engine. The probe holds a replacement tree message while the camera moves and records actual composited frames, package generations, tile acknowledgements and network requests. It writes the start, pending and settled images for looking at the canopy and shore.

```sh
npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
node scripts/forestry/tree-views/live-stream.mjs worldgen hill
node scripts/forestry/tree-views/live-stream.mjs worldgen valley
node scripts/forestry/tree-views/live-stream.mjs nanite hill
node scripts/forestry/tree-views/live-stream.mjs nanite valley
node scripts/forestry/tree-views/live-stream.mjs smartimposter hill
node scripts/forestry/tree-views/live-stream.mjs smartimposter valley
```

The probe outputs to `tmp/tree-streaming/`. It checks that the terrain generation holds while tile replies wait and that composited frames retain visible content. Inspect the saved images for continuity of the forest itself. Use worker completion telemetry separately for performance measurements, since screencast readback adds work.

The [road test guide](../scripts/forestry/tree-views/README.md) covers the pinned Forest Tree Lab bank, the native PGMaps coverage and redraw check, and a repeatable offline landscape for all four renderers. The worker checks reject blank images, large flashes, lost graphics contexts and WebGPU errors. Keep fixture and live-service measurements separate.

### Compiled atlas and handoff checks on 14 December 2026

Chromium on a four-core Linux runner used SwiftShader. The hill fixture moved from 1.05 km to 2.05 km. Both native screenshots matched the previous build byte for byte, including the views with 22,625 and 28,912 trees. All workers acknowledged 14 of 14 tile batches with one scene build. The drive recordings measure the handoff after holding back tree details. Hardware performance and frame pacing still need a GPU run.

| Worker | Drive duration | Composited frames | Worst flash share |
| --- | ---: | ---: | ---: |
| Worldgen | 60 s | 56 | 0.040% |
| Nanite | 150 s | 54 | 0.034% |
| SmartImposter | 150 s | 92 | 1.427% |

The first 60-second Worldgen measurement counted 10.12% against a frame from an earlier camera position. Its worst frame matched the held fallback of an earlier slow run to within 0.06 intensity levels on average. Waiting for three new GPU completions at the final camera position on each side of the handoff resolved the mismatch. The flash limit remained below 10%. The close fallback can still show coarse trunks before detailed tiles arrive.

Two builds produced the same 7,973,977-byte native atlas and source manifest. Across three fresh-page browser trials without other renderers running, the median local load and verification took 632 ms. Recovering from a damaged download and baking locally took 5,240 ms. Both paths produced identical colour and surface planes. A slower network can change the cost of the first load.

The [separate Tree Lab comparison](https://github.com/ahzs645/forest-tree-lab/blob/0d0d177bb250bc7e19b9597c968e5971a93dd860/docs/compiled-trees.md) covers the experimental TreeGen conifers. The road view still consumes the calibrated release.

### Results on the Apple M4 Pro

The hill drive ran from 1.05 to 2.05 km on the Tabor Mountain sample. The open-valley drive ran from 5.00 to 6.00 km along Hwy 16 at Purden Lake. Both paths cross the previous 200 m whole-package refresh boundary. With one tile update withheld for the drive, each renderer kept one background generation and still showed distant canopy in the sampled images. At Purden Lake the opening and shoreline stayed visible. On the hill the near fallback slabs looked blocky when the artificial delay exposed them. Incoming detailed tiles replace those slabs as their trees become drawable.

| Renderer and route | Nonblank composited samples | Tile messages during the move and release | Tree data transferred inside the browser |
| --- | ---: | ---: | ---: |
| Worldgen, Tabor Mountain | 42 of 42 | 3 | 0.81 MB |
| Worldgen, Purden Lake | 268 of 268 | 3 | 1.32 MB |
| Nanite, Tabor Mountain | 180 of 180 | 6 | 1.56 MB |
| Nanite, Purden Lake | 240 of 240 | 7 | 3.31 MB |

Both engines saved an analysis sheet from the regular Save viewpoint action. Changing exposure by one stop doubled the worker's reported exposure in both engines at Purden Lake. The camera, terrain generation and drawn solar elevation stayed fixed during that change.

The checks found two issues that an image-only smoke test would have missed. Starting Nanite with an empty detailed stand also left its GPU chunk-list storage and its compute dispatch guard sized for zero. The worker could acknowledge tile data without drawing detailed trees. Both now use the reserved capacity, and the browser probe requires both resident tiles and a positive count of drawn trees. At the same time, a replacement background made a weak test look successful if it checked the last screenshot only. The probe now tracks ready generations throughout the drive.

The drive's network activity went to the existing basemap and elevation tile hosts. Detailed tree transfers ran inside the browser with no new inventory request. Under concurrent local load, some screencast samples arrived seconds apart. Those captures show retained screen content and a steady terrain generation. Measure frame timing in a separate run with one renderer and no screencast readback.

### SmartImposter measurements on 4 December 2026

Chrome on the same Apple M4 Pro used the same two 1 km drives. The SmartImposter runs used the production build. Each run held a tile update during the drive and released it at the destination. The table counts tile messages and transfer bytes from the beginning of the move through the release.

| Renderer and route | Nonblank composited samples | Terrain generations | Tile messages | Tree data transferred |
| --- | ---: | ---: | ---: | ---: |
| Worldgen, Tabor Mountain | 442 of 442 | 1 | 4 | 1.09 MB |
| SmartImposter, Tabor Mountain | 440 of 440 | 1 | 6 | 1.56 MB |
| Worldgen, Purden Lake | 458 of 458 | 1 | 5 | 2.48 MB |
| SmartImposter, Purden Lake | 456 of 456 | 1 | 7 | 3.31 MB |

The screenshots kept the Tabor roadside trees and the Purden Lake shore and opening visible while detail was held. Tabor's coarse crowns are sparser in that frame. SmartImposter's reported exposure doubled with a one-stop increase on both routes. The finished stands contained about 75,000 and 109,000 coarse and detailed trees respectively. Mid- and far-band counters were active in the drive.

At Tabor, the Worldgen and SmartImposter runs each made 48 CARTO and 5 AWS elevation requests. At Purden Lake, Worldgen made 49 CARTO and 6 AWS requests, and SmartImposter made 50 CARTO and 5 AWS requests. Each SmartImposter run also recorded 4 requests to the existing DataBC host. The tile bytes in the table crossed from PGMaps to the worker locally. Composited sample counts indicate continuity during the probe. The probe adds screenshot readback to the frame workload.

## Next steps

1. **Measure frame pacing on the existing Mac.** Run one renderer at a time at 60 km/h over both reference routes, with the CPU test suite and screencast stopped. Record completed GPU frames and frame intervals through tile arrivals for cold and warm runs. Keep the delayed-tile probe as a separate visual continuity check.
2. **Improve the near fallback.** Replace the blocky close-range canopy slabs exposed by delayed tiles with a lower-detail representation of individual crowns. Compare matched views at the waterline, across the viewing gap and around narrow retention strips. Keep crown closure tied to the inventory and check that terrain seating and shadows agree as detailed tiles replace the fallback.
3. **Hold the background through long drives.** Prepare the next terrain and coarse canopy scene before the eye exits the current footprint. Keep drawing the current background while the replacement builds. Test a route beyond the 18 km buffered span with a deliberately late replacement and record the handoff frame by frame.
4. **Check a physical phone.** Repeat the hill and valley drives at phone resolution and record first draw, GPU frame timing and memory pressure. Exercise a longer drive and a saved-view capture. Treat the Mac's emulated phone layout as a layout check.

The repository's existing GitHub Actions handle the full app checks and Pages build, and the Chrome CLI probe runs locally against hardware. `PGMAPS_CHROME_ARGS` accepts a JSON array of host-specific arguments when another verified machine is available.
