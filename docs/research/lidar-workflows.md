# PGMaps LiDAR processing and tree inventory

12 December 2026 · [Viewer and data sources](../lidar-viewer.md) · [Regional benchmarks](lidar-faib-regional.md) · [BCTS planning](lidar-bcts-planning.md)

Use the CPU for the existing map and the buffered forestry products. Start regional inventories with FAIB-style peaks and PGMaps watershed crowns. Inspect close neighbours with the raw-peak or conservative split methods. Reserve 3D neural inference for stands where seeing individual return assignments would change a decision.

## Inspect a tree

1. In `/dev/lidar/inventory/`, choose **Browse** and enter `faib-watershed:7-25:52`. Open the match. The full record ID fixes the run, method and core. A bare number such as #52 can refer to other candidates.
2. Open **Points & profile** and **Compare by shared returns**. The selected 2D footprint contains 3,930 canopy returns. SegmentAnyTree #100 shares 953 of them. Use **Compare crown splits** to inspect parts proposed from the same parent.
3. Toggle **Cross-section** and rotate or offset the strip. The 2 m east–west cut through the apex contains 605 returns. **Section CSV** preserves the original row numbers and cut settings. Keep the source hash with the row number for joins.
4. Colour by **Point-cloud assessment** to review crown shape and disagreement flags. Save reviewer decisions separately. Multiple methods can describe the same physical tree.
5. In **Browse**, select **Possible merges** or **Possible splits**. Inspect the peak separation or follow **Inspect partner** to see the other assignment. The [screening results and limitations](lidar-crown-conflicts.md) explain how the queues differ from saved decisions.

[Candidate #52 and three more cross-sections](lidar-crown-sections.md) · [ID and overlap audit](lidar-tree-identity.md) · [Individual assessments](lidar-tree-assessments.md) · [Inventory, DBH and volume](lidar-tree-inventory.md) · [Isolation and detail layers](lidar-tree-isolation-and-detail.md)

![Plan view and cross-section of candidate 52, with competing crown assignments](lidar-crown-sections/52.png)

## Choose a method

| Question | Finding | Interpretation |
| --- | --- | --- |
| Which CPU segmentation finished fastest? | Raw PGMaps peaks plus watershed, 707 ms per sheet in the benchmark. | Detection alone was faster. The 201 ms FAIB-style peak pass produced no outlines. |
| Which independent method placed tops closest to FAIB? | Smoothed PGMaps peaks, 718 ms and 99.81% position F1. | The regional default reused FAIB-style seeds and scored 99.84% in 745 ms. PGMaps supplies the crown delineation. |
| Which separated the most marked interiors? | Raw peaks resolved 119 of 129 on eight held-out blocks. The regional default resolved 105. | Raw peaks produced 938 candidates versus 422 and 18 splits versus seven. Treat extra tops as review candidates. |
| Which 3D model finished first? | On the same T4 core, SegmentAnyTree took 111.81 s and ForAINet took 137.98 s. | Only SegmentAnyTree completed a full GPU tile. A comparable full-sheet speed ratio remains unknown. |

The [method comparison](lidar-tree-decision.md) and [held-out split trials](lidar-crown-refinement.md) distinguish agreement with published tops from separation of manually marked canopy interiors. Neither measures accuracy against surveyed stems. The inventory opens on the original ForestTools reference method. Its seven saved methods cover seven cores. The four additional watersheds and two split variants cover six forest cores. The combined 3,924 records are competing candidate descriptions.

## Run and inspect the regional products

The example uses Python 3.12 in an activated environment from the repository root. The [source and validation procedure](lidar-faib-regional.md#reproduction) describes the public downloads, pinned test regions and working space. Use a new output directory. The runner is scoped to the tested acquisitions.

```sh
python3 -m pip install -r scripts/lidar/requirements.txt
work=$(mktemp -d)
python3 scripts/lidar/fetch_faib_sources.py --folder "$work/inputs"
npm run lidar:regional -- --source "$work/inputs" --output "$work/main" \
  --region main --device cpu --workers 4 --inventory faib-watershed
```

Use `--inventory all` for the four watershed variants, `--region south` for the validation group and `--copc` for [indexed copies and regional streaming](lidar-storage.md#interactive-copc-exports). The default writer is PDAL. Add `--copc-writer rust` to use `copc_converter` instead. With compatible CUDA PyTorch, `--device cuda` runs the canopy-cover calculation on the GPU. This command never submits a paid job. The [native processing guide](lidar-processing-and-faib.md) covers the separate pipeline behind the existing map. Keep the CI-pinned snapshots tied to CI products.

In `/dev/lidar/canopy/`, open **Map → FAIB-style products**. Inspect the BC Albers surfaces at 1 m, the 60 metrics at 20 m and the treetop markers. The viewer loads prepared grids for 093G086444 on demand. The runner writes local outputs. Publishing a new acquisition requires validating and exporting matching assets.

## Cost, storage and verification

| Task | Evidence and limits |
| --- | --- |
| CPU, CUDA and WebGPU | [Device tests](lidar-compute-benchmarks.md) and [regional comparisons](lidar-faib-regional.md). The optimized native pass went from 54.63 to 31.75 s. CPU species training remains the default. Browser testing used a software adapter. |
| Full-tile inference | [Final GPU records](lidar-faib-regional.json) and [earlier CPU work](lidar-full-tile-comparison.md). One T4 took 10 h 35 min over 969 cores. All 84,608,005 returns received semantic predictions. The 93,772 merged groups are candidates. The job retained counts and hashes only. |
| BCTS planning | [Estimates by area](lidar-bcts/estimates.csv) and [assumptions and validation plan](lidar-bcts-planning.md). Whole-file CPU processing is estimated at 686.5 hours across indexed BCTS areas. SegmentAnyTree on a selected 0.1% is estimated at 246.9 T4 hours. These workloads cover different products and areas. |
| Compression | [Tests and grading](lidar-compression.md), [101 scores](lidar-compression-grades.csv) and [storage checks](lidar-storage.md). The browser cores went from 11.38 MB to 4.43 MB. Use tiled DEFLATE for regional GeoTIFFs, Zstandard for AI checkpoints and optional COPC for repeated spatial access. Retain the original LAZ. |

### Release checks

- Run `npm run check:changed` and `npx vitest run src/pages/dev-lidar`. The inventory tests exercise both complete and missing optional grids. The [browser audit](lidar-storage.md#regression-checks) compares point memberships with direct scans.
- Run `python3 -m pytest -q -rs scripts/lidar` with the [species](../../scripts/lidar/requirements-species.txt) and [compression](../../scripts/lidar/requirements-compression.txt) dependencies, pytest and CPU PyTorch. The PDAL and Rust COPC integration tests each require their own writer on PATH. Original benchmark arrays and the processed native tile are separate inputs to two checks.
- Review the [flightline results](lidar-flightline-results.json) and the [density audit](lidar-faib-regional.md). The initial screen put 7.565% of cells below eight last returns per square metre. Confirm exclusions, acquisition requirements and independent ground control before making a compliance determination.
- Repeat 3D seam tests with retained owner and halo assignments. Validate on independently surveyed plots before using the counts as stem estimates. The current products are experimental and carry no FAIB certification.

## Offline tree and volume studies

The production inventory, the optional visual review of split and merged crowns, and the experiments below serve different purposes. A candidate ID is local to a run and core. A high point overlap does not establish the species or the volume. Use independent plots and compare the same utilization, dates and area before relying on a timber estimate.

| Question | Method and evidence |
| --- | --- |
| Does a detected crown have a second leader or a split partner? | [Automatic review queue and its false alarms](lidar-crown-conflicts.md) |
| Which crowns warrant another pass? | [Selective grid inventory](lidar-selective-inventory.md), [vertical SAM](lidar-vertical-sam.md) and [labelled BC plots](lidar-bc-crown-review.md) |
| Do smaller voxels help? | [Voxel alternatives](lidar-voxel-inventory.md) and [the 5 cm and 25 cm comparison](lidar-whitebox-5cm.md) |
| What might a larger run cost? | [Operating-area timing assumptions](lidar-operating-area-timing.md) |
| Can competing 3D models separate neighbouring crowns? | [Point-level comparisons](../../scripts/lidar/forestry-trials/separation/README.md) and [external model adapters](../../scripts/lidar/forestry-trials/external/README.md) |
| How do tree decisions affect volume? | [Trial replay](../../scripts/lidar/forestry-trials/README.md), [merchantability checks](../../scripts/lidar/forestry-trials/merchantable/README.md) and [BC measurements in Rust](../../scripts/lidar/forest-inventory-rs/README.md) |

The experiment in `selective_crown_review.py` is separate from the live [crown-review workflow](../../scripts/lidar/crown-review.md). The Rust crate is a standalone research implementation for comparison with FAIBBase. The web application continues to use its existing [timber volume implementation](../forestry-timber-volume.md). The research results have no automatic effect on accepted tree boundaries, field observations or published volume estimates.

### Local checks

From the repository root, use a Python environment containing the [LiDAR dependencies](../../scripts/lidar/requirements.txt), scikit-learn and pytest. No model downloads or private field files are required for these checks.

```sh
python3 -m pytest -q scripts/lidar/test_crown_conflicts.py scripts/lidar/test_crown_review.py \
  scripts/lidar/test_selective_crown_review.py scripts/lidar/test_selective_inventory.py \
  scripts/lidar/test_section_sam.py scripts/lidar/test_operating_area.py \
  scripts/lidar/test_voxel_inventory.py scripts/lidar/forestry-trials/merchantable/test_methods.py
cargo test --locked --offline --manifest-path scripts/lidar/forest-inventory-rs/Cargo.toml
```

With the GDAL development library installed, repeat the Cargo command with `--features gdal`. See the [34-function crosswalk](../../scripts/lidar/forest-inventory-rs/PORT.md) for scope and numerical limitations. Full data replays use the documented study inputs. Check each external model's licence before using it. No training weights, private plot tables or Drive credentials are included in these tools.
