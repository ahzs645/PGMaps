---
name: pgmaps-lidar-results
description: Compile and verify PGMaps LiDAR results, rebuild the offline Prince George tree atlas from saved data, export BCTS pilot maps, PDFs and GIS packages, or report product dependencies, storage, tile counts and measured timings without rerunning models.
---

# Compile saved LiDAR results

Read [the build recipes and timing ledger](../../../docs/research/lidar-analysis-workflows.md). Identify the run, product, audience, coordinate system and output folder. Prefer the smallest verified cached stage. Keep data, rendered maps and research outputs outside Git. Local packaging and viewer tests do not require local model runs.

## Prince George

- Use the five December inputs specified in the ledger for citywide predictions. The original three inputs reproduce the earlier evidence layers alone. Keep `city-report.json` with `pg-species.bin.gz`. The compiler checks both the snapshot and the ordered peak cells and crown IDs. Run from the repository root with absolute external paths to existing inputs and a **new** output. Check the returned prediction row count against the intended release.

  ```sh
  atlas=scripts/lidar/pavics-pilot/treetops/atlas
  node --test "$atlas/compile.test.mjs"
  node "$atlas/compile.mjs" "$inputs" "$output"
  node "$atlas/verify.mjs" "$output"
  ```
- If a digest or spatial join fails, find the matching input. Never bypass a version check to combine releases. A new area or threshold requires its own grid, support, links, source notes, bounds, classifications and tests. The renderer does not accept a raw LAZ or arbitrary GeoParquet.
- Check city count, area selection, jump to tallest, species sources, group filters, empty results, model disagreements and CSV counts with no external fetches. Keep the City record separate from the prediction and stand. For viewport-dependent changes follow the map-layer-loading skill and compare the before and after journeys.

## BCTS and other outputs

- For an approved update to an existing Colab delivery, follow [Publish corrected tiles and preserve links](../../../docs/lidar-area-run.md#publish-corrected-tiles-and-preserve-links). Inspect the private outputs, archive and verify the live set before editing, pilot one sheet and confirm remote SHA-256 values, IDs and sharing after sync. Keep manifests out of Git and the shared report. Check the standalone report offline and distinguish the original logs from the current VM summary.
- Use the [paired pilot files](../../../scripts/lidar/pavics-pilot/README.md) on PAVICS. Inspect the working directory, BCTS_ROOT, pairs.csv, source version, references and intermediates before choosing a renderer. A joined raster alone cannot reproduce a trained score or a mapped reference.
- Build only the requested deliverable with the ledger recipe. Reopen GeoTIFFs at native resolution, validate CRS, nodata and feature IDs, test the ZIP, and inspect maps, legends and attributions. Distinguish the original pair from the connected follow-up. Keep licences and limitations with exported data.
- Record distinct tiles, sheet uses, processed cells, area and exclusions. Separate elapsed wall time, concurrent worker sums, hardware, network, feature preparation, fitting and render time. Record output sizes, digests and what remains unknown. Label all projections. Never extrapolate model fit time to an inventory by itself.
- For the separate deployed LiDAR snapshot process read [LiDAR rules](../../../docs/agent-rules/lidar.md). Do not replace CI snapshots from a local build or publish a private report.
