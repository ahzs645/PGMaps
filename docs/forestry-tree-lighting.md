# Tree Lab lighting in the road view

In **View options → Trees**, select an external renderer and choose **Exposure → Tree Lab**. The menu shows the adjustment in exposure stops (EV). Switching renderers keeps the preset selected and uses the new renderer’s value. The adjustment affects the entire lit image, including sky, ground and water. A numeric choice replaces it. Choose **0 stops** to return to the default.

The preset uses native PGMaps as the reference. It leaves native tree shading, tree placement, camera, sun direction and assessment calculations alone. A background figure keeps the lighting selected when queued. Its cache key includes the exposure for the engine drawing that figure.

## One pine stand at three times of day

Compare each pair with the native value in the same column. A value closer to the native reading indicates a closer match in that strip of canopy.

| Renderer | Tree Lab | 7 am | 1 pm | 8 pm |
| --- | ---: | ---: | ---: | ---: |
| Native PGMaps | Reference | 33 | 57 | 34 |
| Nanite Forest | +0.5 EV | 24 → 33 | 67 → 90 | 21 → 30 |
| SmartImposter | −0.5 EV | 41 → 32 | 62 → 54 | 45 → 33 |
| Worldgen | −0.1 EV | 34 → 32 | 52 → 50 | 38 → 35 |

![Native and external renderer canopy comparisons in morning, midday and evening light](assets/forestry-tree-lighting/PGMaps-daylight.png)

**When to use it.** The measurements support a trial in low sunlight. SmartImposter came closer at all three times. Nanite came closer at 7 am and 8 pm, but its midday reading rose from 67 to 90 against a reference of 57. Worldgen came closer at 8 pm, had the same absolute error at 7 am and moved two points farther away at 1 pm. For these midday views, use 0 stops in Nanite and Worldgen. These readings describe one stand and camera. Ground colour, sky gaps, tree shape and tone mapping can change the result elsewhere.

### Repeat the comparison

1. Build the PGMaps engines using the [pinned release instructions](../scripts/forestry/tree-views/README.md). Serve the [Forest Tree Lab v0.1.0 viewer](https://github.com/ahzs645/forest-tree-lab/releases/tag/v0.1.0) locally with the PGMaps build's `public/engines/` mounted at `/engines/`. Keep shared geometry and projected detail off to use each production worker’s own tree representation.
2. Select the far stand of 495 lodgepole pines at 280 m, variant 1, azimuth and elevation 0°. Use 21 June in Pacific time with clear skies. At 7 am, 1 pm and 8 pm, record the native eight-view cards. For each worker, hold the camera fixed and record 0 EV followed by the preset value in the table. Wait for the worker to report the new light and for the GPU to present fresh frames.
3. Use the lab’s canopy measurement on each 440 × 440 frame. It reports the 25th percentile of rounded display luma (0–255) in the same narrow strip through the crowns, from 28% to 72% across and 48.5% to 50.6% down. Compare the reference taken at that hour. The sheet above shows centre crops. These Chromium runs used SwiftShader, so timings do not predict hardware performance.
4. Run the [road exposure checks](../scripts/forestry/tree-views/README.md#checking-the-tree-lab-exposure-preset) to exercise the PGMaps controls with mixed pine and spruce.

## Mixed pine and spruce on the road

The Tabor Mountain test drives from 1.05 km to 2.05 km on simulated terrain. Each pair shows the same camera position after the forest finishes loading. The native views compare the previous release with this one. Each external renderer shows 0 stops on the left and Tree Lab on the right.

The test holds the sun at the scene's original location while the camera moves. After the drive it checks that changing exposure leaves the sun angles, scene and tree tiles alone. It then tries +1 stop and returns to 0 stops to check that the change is reversible.

![Matched road views at 2.05 km for native PGMaps, SmartImposter, Worldgen and Nanite Forest](assets/forestry-tree-lighting/PGMaps-road-lighting.png)

These readings average the whole frame on a 0–255 scale. Compare settings within a row. Differences in the amount of road, sky and ground make these averages unsuitable for matching canopy brightness across renderers.

| Renderer | Original | Tree Lab | Manual +1 stop | Reset |
| --- | ---: | ---: | ---: | ---: |
| SmartImposter | 101.26 | 86.67 | 135.17 | 101.26 |
| Worldgen | 88.06 | 83.96 | 132.97 | 88.02 |
| Nanite Forest | 90.42 | 106.13 | 123.83 | 89.06 |

Each worker applied 14 tile batches in one scene. All three restored the original exposure setting. The largest difference between the two neutral frames was 1.36 points in Nanite Forest. Both loaded native frames matched the previous release byte for byte.

## Earlier comparison screenshots

The [initial morning experiment](assets/forestry-tree-lighting/Tree-Lab-lighting.png) supplied the preset values. That experiment used the Worldgen projected-detail trial. The new comparison above uses the Worldgen build shipped with PGMaps.

[PR #179](https://github.com/ahzs645/PGMaps/pull/179) fixed loading and capture timing before this preset existed. The following screenshots compare that change at matching road positions on simulated terrain. The old Nanite screenshot shows the road pane after the software GPU ran out of memory. In the old SmartImposter replay, one third of the drive had too few samples for a motion comparison. Use the still frames to compare loading.

![Four renderer road views before and after the tile streaming changes](assets/forestry-tree-lighting/PGMaps-before-after.png)

![Native view just after moving the camera and after the forest has finished loading](assets/forestry-tree-lighting/PGMaps-native-timing.png)
