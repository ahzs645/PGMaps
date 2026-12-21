---
name: pgmaps-lidar-hydrology
description: Extract preliminary channels from BEM, resolve watershed edge effects, calculate height above drainage, screen FWA stream classes, identify potential road crossings and measure riparian canopy with PGMaps LiDAR.
---

# Streams and connected terrain

Use the [PAVICS pair replay](../../../scripts/lidar/pavics-pilot/README.md), [layer guide](../../../scripts/lidar/pavics-pilot/GUIDE.md) and [measured scopes](../../../docs/research/lidar-analysis-workflows.md). Work on a private copy of the run, within the account budget. Never start the production canopy queue for cached hydrology.

1. Check the planned sheets, native 1 m metre grid, ground band, valid mask and survey dates. Keep upstream support outside the delivery polygon. Preserve original overlap ownership. Read FWA, DRA and FTEN snapshots with dates, identifiers and licence attribution. Keep mapped channels distinct from terrain predictions.
2. Build compare.cjs from the checkout and transfer it and the pilot sources. Compile flowcore, hclass, forest and bands on PAVICS as documented. Verify inputs, stage references with areas.py and run runner.py on the fixed manifest. Reuse a single conditioned BEM, D8 downstream graph and area accumulation at 0.5, 1, 2 and 5 ha. Convert hectares to cells using actual pixel area. Keep the original BEM for relative heights. Inspect pits, flats, masked gaps, negative heights and outlet cells.
3. Compare directions, drainage area and edge flags, then vector digests for all thresholds against the reference. Only 1 ha vectors persist by default. Save other outputs explicitly when requested. Rust parity covers the dense default fill, excluding physical depression-depth diagnostics. Report mapped overlap in both directions and include tolerance.
4. Run connected.py with the documented cohort. Hold original observations fixed, extend with survey-matched neighbours, then **reroute**. Compare fixed endpoints at 0, 500 and 1,000 m. Track cleared, new, persistent and displaced or subthreshold anchors separately. Extend unresolved basins to divides. Re-extract intersections for a new network. Rechecking prior anchors alone misses new crossings.
5. Cluster channel proximity to mapped road lines. Review area, edge influence, FWA distance and possible culverts. Keep candidate contacts separate from verified structures. For [width screening](../../../docs/research/stream-class-methods-2026-12-17.md) retain mapped reach ID, width source, conditional scenarios, threshold sensitivity and unknown fish or watershed status. Never promote a terrain line to a regulatory class.
6. For riparian analysis align CHM, mapped streams and terrain support. Use exclusive distance rings or explicitly label nested buffers. Report valid area, height threshold and fraction with that denominator. Separate unsupported cells. Finish roads.py before screens.py for the combined pilot. Use the results skill to export.
