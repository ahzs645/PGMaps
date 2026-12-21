---
name: pgmaps-lidar-surfaces
description: Plan or resume PGMaps LAS/LAZ and LiDARBC work, build or verify BEM and CHM, choose reusable terrain and canopy products, size an archive, or investigate coverage gaps and PAVICS resource limits. Use for raw point clouds, tile selection and shared preprocessing.
---

# Ground and canopy surfaces

Read [LiDAR rules](../../../docs/agent-rules/lidar.md) and the [product and timing ledger](../../../docs/research/lidar-analysis-workflows.md). Start from the requested output and work backwards. Use the trees, hydrology, roads or results skill for the downstream step.

1. Inventory the area ID, boundary, survey dates, horizontal and vertical reference, metres per pixel, sheet IDs and source checksums. Report distinct source files separately from planned uses, buffers and retries. Compare the area to **valid cells**, not just tile bounding boxes. Keep unsupported cells distinct from zero. Do not mix survey years or lend ground across incompatible surveys.
2. Inspect existing receipts before fetching anything. Native paired tiles support most products. A canopy mosaic alone lacks ground elevations. Retrieve approved source clouds only where a new ground fit, return heights, intensity, 3D instances or point-level QA require them. Keep raw inputs and scratch data out of Git. Never delete a user's source files during cleanup.
3. Choose one execution path.
   - For the BCTS queue follow the [source mirror](../../../scripts/lidar/speed/pavics/README.md) and [check progress or resume](../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume). Check the active process, lock, release manifest, free disk, live.json and summary.json. Run the mirror's check_sources.py and test_release.py before staging changes. Use the current workspace start.sh only for an authorized, inactive queue. Share about ten sustained CPUs across the **whole account**, including other jobs. Check account_cores and cpu_ceiling. The old 40–56 thread trials are historical.
   - For an isolated study use a fresh PAVICS directory, restricted permissions and a fixed manifest. Decode large clouds in chunks. Retain eligible ground support through interpolation, calculate height above that surface, and keep both full-extent bands. Inspect negative values, spikes, seams, voids and outlying classifications. Keep whole tiles for hydrology. Clip display copies only.
   - For a user's own browser folder follow [Canopy from your tiles](../../../docs/lidar-tile-chm.md). Respect the two passes, survey-scoped neighbours, final completion record, method version and Albreda check. Do not run the research models on the workstation.
4. Reopen native-resolution outputs after writer close. Check dimensions, affine, CRS, band order, nodata masks, overlap ownership, finite ranges, counts inside the boundary and hashes. Compare against the same inputs and baseline, including edge cases. Verify lossless claims on decoded values and masks. A changed container can legitimately have different bytes.
5. Reconcile complete, no_data, deferred FAIB, failed and recovered IDs against the [recovery register](../../../docs/research/lidar-pavics-recovery-2026-12-18.md). Inspect earlier surveys separately for empty areas. Describe missing chunks and never count a retry twice. Report remaining work, bytes, measured wall time and CPU budget. Avoid estimating from a single fast kernel.

For drainage work, pass the full native BEM, valid mask, acquisition dates and compatible neighbouring sheets to the [hydrology workflow](../pgmaps-lidar-hydrology/SKILL.md#ncd-and-hc-ncd-workflow). Preserve raw elevations for bank profiles and a separate conditioned surface for routing. Retain CHM for riparian cover. A missing ground cell, dry channel or tile-edge outlet cannot establish NCD or HC-NCD status.

For slope, hillshade and height or slope classes, reuse joined grids and read the needed halo once. See [window and readback tests](../../../scripts/lidar/speed/pavics/benchmark/derived/README.md). Preserve parameters, grid and coverage metadata with the foundational rasters.
