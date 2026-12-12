# Cross-sections through LiDAR crowns

12 December 2026 · [Viewer](../lidar-viewer.md) · [Individual assessments](lidar-tree-assessments.md) · [Crown splits](lidar-crown-refinement.md) · [Scores](lidar-refinement-results.json)

Start with **block 7-25, crown #52**. Two distinct concentrations of high returns are visible in a 2 m wide diagonal cut. The conservative split separates the two marked interiors and leaves a large group that still needs review. Use this cut to decide where to look more closely. Branches, forked tops and occluded stems can produce similar patterns.

![Plan and 2 m diagonal cross-section of crown 52. The original has one group, conservative has two, and balanced has three groups within this cut.](lidar-crown-sections/52.png)

## Reading a cut

The plan shows a 50 × 50 m block with north up. The band from A to B locates the cut. White circles show the horizontal limits of the marked upper interiors. Each also has a minimum height. The profiles share the same measured returns, a common height limit and equal horizontal and vertical metres. Height is relative to the local terrain. The vertical gap below 2 m in the atlas comes from the inclusion rule.

Grey points are neighbours outside the selected original footprint. Pink points inside the selection have no eligible assignment by the displayed method. Colours can repeat and group numbers are local to a method and location. One predicted group can contain several trees. Agreement with the Forest Analysis and Inventory Branch (FAIB) measures treetop locations, while the interior test measures the separation of marked returns. Neither test determines how many stems are present.

### In PGMaps

1. Open `/dev/lidar/inventory/`. Choose **FAIB-style peaks + PGMaps watershed** and core **7-25**. In **Browse**, enter `#52` and select the result.
2. Open **Points & profile** if hidden. Select **Cross-section**. The upper map switches to plan view, the highlighted strip marks the cut, and the lower chart shows the measured points in that strip. Select **Cross-section** again for the original 3D view and whole profile.
3. **Rotate** starts at 0° towards grid east. At 90° it points north. **Width** is the total thickness. Positive **Offset** moves the line left of its direction of travel. The initial centre is the selected treetop. A 2 m east–west cut through #52 includes 605 returns. At 10 m it includes 2,784. These counts differ from the diagonal atlas cut.
4. **Section CSV** saves the points in the strip with the original source row, elevation, height, along-line and cross-line distances and settings. The along-line origin is the treetop projected onto the cut. The chart starts at terrain level. With cross-section mode off, **Point CSV** saves all assigned returns.
5. Change the angle by 90° and sweep across the crown before judging it. Selecting a proposed group centres the viewer on that group's top. For the same fixed line across models, use the atlas.

### In the standalone atlas

Open the generated HTML in a current browser. It contains 1,177,680 measured returns at least 2 m high in 14 blocks. The six development blocks have 185 selectable original crowns and 13 methods. The eight held-out blocks add 422 crowns and six regional methods. No model runs or network calls are needed to inspect them.

Choose a block and a crown or **Whole block**. Click the plan to place the centreline and use the sliders to move or rotate it. **Focus cut** shortens the endpoints beyond the crown's horizontal extent. Clear it to see the full line across the block. **Reset cut** restores the preset geometry. Change the three selectors independently. The model summaries count only the selected returns in the strip. The whole-crown note and whole-block scores stay fixed.

The PDF includes the processing and validation guide on pages 1–4, five diagnostic cuts on pages 5–9, the two neural models on page 10, the eight held-out blocks on pages 11–18 and the remaining 32 reviewed crowns on pages 19–50.

## Three decisions from individual clouds

| Candidate | Whole footprint |         Selected strip | Interpretation                                                                                                                                     |
| --------- | --------------: | ---------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| #52       |           3,930 | 930 at 34.3°, 2 m wide | Conservative divides the strip into 603 and 327. Across the full footprint it divides 3,370 and 560. The larger upper group still spans 14.08 m.   |
| #39       |           7,780 | 1,182 at 22°, 2 m wide | Balanced divides a single marked interior into 227 and 309 across the whole crown. Conservative keeps all 536 together.                            |
| #23       |           6,024 |  3,163 at 0°, 3 m wide | Balanced shows 2,270 assigned and 893 without a visible group. Two tops beyond the northern block boundary own those 893 returns in the full grid. |

### Why per-point models look different

In the same diagonal strip, SegmentAnyTree assigns 666 of the 930 selected returns to five eligible groups. ForAINet assigns 122 to three. These are the saved instances for this block. A model can reject low vegetation that a 2D column includes. More assignments alone do not demonstrate better isolation.

![On the same diagonal through 52, SegmentAnyTree leaves 264 points without a visible instance and ForAINet leaves 808.](lidar-crown-sections/neural.png)

### Why an edge can look empty

On #23, the pink group in the right-hand panel comprises 472 points belonging to regional balanced label 36990 and 421 belonging to 36991. These points remain visible in the sheet grid. Across all 370 parent and proposal combinations, six comparisons lost visible groups to external tops. Six other differences arose because the viewer ran its baseline watershed on a 101 m window. On 1-19 its footprints for #41, #69 and #82 contain 144, 36 and 10 more returns than the corresponding regional footprints. Both proposed grids use the regional baseline.

![Three views of the northern boundary on 7-25. Pink marks 893 returns with proposed tops beyond the block.](lidar-crown-sections/23.png)

## What changed on new forest blocks

![East–west cut through 093B096442-0. The original method has 12 visible groups, conservative 13 and raw 17.](lidar-crown-sections/holdout.png)

The same mid-block strip spans all eight test blocks. On 093B096442-0 it contains 3,217 returns. Raw peaks resolve 18 of the 20 marked interiors across the block versus 10 for the baseline. Across all eight blocks raw resolves 119 of 129 but generates 938 candidates, compared with 105 of 129 and 422 candidates for the baseline. The test cannot penalize extra candidates outside the marked patches. Use raw peaks for finding possible omissions, and inspect conservative splits when a footprint looks merged.

| Question                            | Evidence and decision                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Which method is fast?               | [Comparable CPU trials](lidar-tree-decision.md) recorded 707 ms for raw, 718 ms for smoothed and 745 ms for the regional baseline on preloaded grids. The ranges overlap. Smoothed had the closest independent agreement with provincial positions at 99.81% F1 within 2 m.                                                                                  |
| Where did optimization help?        | [Indexed point assignment](lidar-refinement-speed.json) reduced 2.342 s to 0.955 s across 3,924 records on seven saved cores, including the sparse control core. [Native terrain and canopy](lidar-processing-and-faib.md) fell from 54.63 s to 31.75 s. The stages were measured separately.                                                                |
| Which workloads belong on a GPU?    | [T4 experiments](lidar-compute-benchmarks.md) and [regional follow-up](lidar-faib-regional.md) support reusing CUDA for canopy batches, repeated prediction and neural trials. Keep species training on CPU. Hardware WebGPU and stitched full-tile GPU timing remain unverified in this study.                                                              |
| How close are the products to FAIB? | [Five-sheet comparison](lidar-faib-regional.md#comparison-with-faib) covers 1 m terrain and canopy, 1 km processing cores with 20 m context, EPSG 3153, treetops and 60 metrics at 20 m. A 7.565% low-density screen, incomplete edge coverage, gap conventions, flightline checks and missing independent field measurements keep the results experimental. |

## Geometry, exports and reproduction

For each point subtract endpoint A in metres. Project the resulting XY vector onto the unit direction from A to B and its left normal. Keep distances from zero to the length of the line inclusive, with absolute perpendicular distance no greater than half the width. The atlas uses centimetre coordinates. It draws the observed points directly.

Most presets follow the upper cloud's longer principal axis. On development blocks the line passes through the recorded top. Held-out presets use the highest return in the assigned group. #52 uses the line between marked interiors 5 and 6, #39 crosses interior 13, #23 follows the northern edge, and #46 and #47 include the respective class 7 high outliers. The held-out whole-block cuts run east at 25 m north of the southwest corner. The presets illustrate the results and never enter the scoring.

- The atlas CSV uses distance from **A**, in contrast to the treetop-centred PGMaps display. Endpoint and point XY use the indicated projected CRS. The six development blocks use EPSG 3157 and native terrain. The eight held-out blocks use EPSG 3153 and regional terrain.
- `plot_row` indexes the corresponding NPZ array from zero. Use `original_row` from the PGMaps export for the original LAZ. `in_focus` is 1 for the chosen footprint or every row in whole-block mode. `interior` is one-based with 0 for unmarked. The method columns use −1 for no eligible assignment.
- Regional columns carry sheet IDs. The original core number #52 corresponds to sheet ID 5585. The viewer's native raw peaks have different IDs and can yield different counts from the regional raw peaks. Printed neural comparisons use the saved core models, independent of the full-tile GPU run.

Use the [refinement outputs](lidar-crown-refinement.md#reproduction) or extract the regional inventory archive containing `plots/` and `cores/tree-assessments.csv`. Run in PGMaps with the LiDAR Python environment. The print command uses the project's Playwright installation and a Chromium executable. Set `CHROMIUM_PATH` for a system Chromium if needed.

```sh
python scripts/lidar/crown_sections.py --plots "$out/plots" \
  --register "$out/cores/tree-assessments.csv" --output "$out/sections.html"
node scripts/lidar/print_crown_sections.mjs "$out/sections.html" "$out/sections.pdf"
```

The generator verifies the marked groups and their isolation scores against the recorded results. The print check tests the #52 partition, #23 edge case, page count, chart loading and printable bounds.

Derived from LiDARBC and provincial forest data under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).
