# LiDAR storage and interactive access

11 December 2026 · [Compression trials and grading](lidar-compression.md) · [Regional processing](lidar-faib-regional.md) · [Tree identity](lidar-tree-identity.md)

Keep the original provincial LAZ file and its SHA-256. All four changes are lossless for the data each format receives. The viewer still uses the existing rounded display coordinates. Use original LAZ records for survey measurements.

## Browser tree inventory

The seven lazy point assets occupy 4,433,236 bytes, down from 11,379,423 bytes in gzip-base64 JSON. A Vite build of the inventory loader emitted exactly those seven binary assets. The browser still loads one core at a time on demand.

The new [Python writer](../../scripts/lidar/inventory_points.py) and [TypeScript reader](../../src/pages/dev-lidar/inventory/pointCodec.ts) use gzip over PGI1. The first four uncompressed bytes are the ASCII magic. A little-endian uint32 gives the length of a UTF-8 JSON header, capped at 4,096 bytes. The header contains the source hash, run ID, chunk key, row count and the first integer row. Each of the eleven columns then stores one signed little-endian int32 difference per subsequent return. Longitude and latitude use 1e-8 degrees, elevation and normalized height use centimetres. The other seven columns keep the original row and model labels, including zero and negative values. The writer rejects precision loss or overflowing differences.

Chromium reconstructed all 607,489 rows, preserving every value and the source, run and core identifiers. The sum of five-run median decode and validation times across seven in-memory responses was 469 ms for the legacy format and 182 ms for PGI1. Gzip level 9 is appropriate for these infrequently published assets. The resulting files were smaller than the level 6 test. Network latency and server compression are separate costs.

The inventory generator now emits the new format directly. The viewer, offline analysis and FORA loader support both formats, preferring the binary file when both exist. The hook still checks each core's source hash, run ID and chunk before displaying it. The viewer benchmark checks assignments against the direct label and polygon scans. It reproduced all 3,924 previously audited tree membership hashes.

```sh
python scripts/lidar/inventory_points.py "$OLD_JSON_FOLDER" "$NEW_GRID_FOLDER"
CHROMIUM_PATH=/usr/bin/chromium node scripts/lidar/benchmark_inventory_ids.mjs "$OUTPUT_DIGESTS"
```

The conversion command checks every decoded value against the original and leaves the source folder intact. For precise reproduction of the earlier compression benchmark, pass the original JSON folder as the second argument after the measurements directory to benchmark_compression_viewer.mjs. Otherwise it reconstructs the legacy baseline from the current assets.

## Regional GeoTIFFs

Run the normal regional build. The 1 m BEM and CHM are stored as separately addressable bands. Regional crown rasters and refined crown labels use the same 256 × 256 blocks. Both layouts use DEFLATE level 6 with prediction off. The 60-band 20 m product keeps its existing floating-point predictor. The native CI-pinned study products and analysis algorithms are unchanged.

| Four-sheet check                                | Previous bytes |  New bytes | Reduction |
| ----------------------------------------------- | -------------: | ---------: | --------: |
| Four terrain and canopy products                |     43,625,600 | 34,917,048 |     20.0% |
| Sixteen crown ID grids across four methods      |     19,180,306 | 12,612,290 |     34.2% |
| Sixteen metrics, review, cover and cutoff grids |     63,297,784 | 63,297,784 |        0% |

The main-region rebuild used the previously staged points, terrain and metrics, with CPU canopy processing and all four inventory methods. Every cell, mask, CRS, transform, dtype, band description and dataset tag matched the prior 36 rasters. The existing reference comparison completed against the provincial products. Its two additional difference grids for 093B096443 and 093B096444 matched the earlier comparison files byte for byte. Compression fidelity does not establish field accuracy or FAIB compliance.

## AI checkpoints

Install the [LiDAR dependencies](../../scripts/lidar/requirements.txt) in the inference environment. The full PointGroup runner, paired coordinator and CUDA workers accept the same cache selection.

| Argument     | Behavior                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| --cache auto | Default. Uses Zstandard when installed and falls back to a conventional compressed NPZ when absent.        |
| --cache zstd | Requires the zstandard Python package. Writes tile-X-Y.npz.zst with a versioned encoding in the tile JSON. |
| --cache npz  | Writes the conventional tile-X-Y.npz payload for older consumers.                                          |

The [shared cache reader](../../scripts/lidar/pointgroup_cache.py) verifies the payload hash before decoding. Original uint32 source rows, int8 semantic classes and int32 instance labels are delta coded in their original dtypes. Core ownership and uint16 per-return vote counts remain separate. A Zstandard level 1 frame wraps an uncompressed NPZ with a content checksum. The runner publishes the JSON marker after the payload. The CPU and CUDA paths, merge, preliminary comparison, inventory generation, neural example export and pilot use the metadata to select the decoder. Missing encoding in an older JSON marker means NPZ.

Keep the original payload and marker together. Do not recompress a historical run in place. The inventory run ID depends on checkpoint hashes. Original cached outputs remain readable. Inference resume continues to enforce the exact model, source, parameters and code signatures. Use the matching runner to continue an earlier job or start a fresh output directory with the new code.

A two-core integration test used controlled predictions to exercise both codecs, overlap context, checksum verification, worker collection, resume without repeating prediction and the final merge. Separately, saved SegmentAnyTree and ForAINet labels for seven cores per model occupied 513,443 bytes versus 2,025,136 bytes with conventional NPZ. Those 14 checkpoint samples used core-only masks and one synthetic vote per row because the original halo votes were unavailable. Treat that reduction as an illustration. It is not an estimate of full GPU inference speed or cache size.

## Interactive COPC exports

Install PDAL with readers.las and writers.copc for this option. Existing builds have no PDAL requirement. Append the following options to the [regional command](lidar-faib-regional.md).

```sh
--copc --copc-block-size 500 --copc-scratch "$SCRATCH"
```

This runs after validation and exports original source returns for output sheets only. A regional index is written to the run's copc/index.json, with a second index inside each sheet directory. Each file has a matching .copc.json sidecar. The index contains relative file names, native-coordinate bounds, counts, SHA-256 hashes, CRS and point identity. The 250, 500 and 1,000 m choices control interactive storage granularity independently of the analytical tile grid and buffers.

To export one source separately, choose a new output directory for blocks or a new .copc.laz file for one window. The standalone bounds use west, south, east, north in the original projected CRS, including the lower edges and excluding the upper ones.

```sh
python scripts/lidar/regional_copc.py "$STUDY" "$NEW_DIRECTORY" \
  --block-size 500 --scratch "$SCRATCH"
python scripts/lidar/regional_copc.py "$STUDY" "$NEW_WINDOW.copc.laz" \
  --bounds 511700 5972150 511950 5972400
```

Use --pdal to select an executable and --expected to verify a known source SHA-256. In PGMaps, open the LiDAR importer and select a .copc.laz file, or use its HTTPS URL from a host supporting range requests and CORS. The sidecar is for provenance. Local files work without hosting or uploading the data.

The exporter assigns an original row ID before cropping or partitioning. Use the pair of source SHA-256 and zero-based original_row to join to tree predictions. The COPC sequence changes during indexing. The exporter checks every record against the numbered LAS by source row, checks coordinate scales, offsets and CRS, and performs a real spatial query in each output. It rejects a pre-existing destination and publishes the block directory only after all records are verified.

Allow scratch space for a numbered LAS for one source sheet, about 2.88 GB for the 84,608,005-return format 6 study source. PDAL memory also depends on point density. A single-file conversion of the entire sheet exceeded a roughly 4.8 GB process address-space limit on the test host. The default regional block width is 500 m. Use smaller blocks if dense areas need more memory.

### Full-sheet check

I converted the entire 093G086444 source into 14 blocks of 500 m in 229 seconds, including staging, conversion and verification. The set retained all 84,608,005 original returns. Its COPC files totaled 673,256,239 bytes compared with the original 550,572,701 bytes. This increase includes the extra row ID and spatial indexing. Keep derivatives only where repeated local access warrants the space.

The browser importer accepted the COPC headers and EPSG 3157 for all 14 files and for an independent 250 m square containing 2,834,751 returns. The export checks included a spatial lookup per file. Browser checks covered import classification and size limits. Remote range serving and sustained 3D rendering were outside this run.

## Regression checks

The archived checks include [browser sizes and decode times](lidar-storage/viewer-check9.json), [indexed versus direct point matching](lidar-storage/browser9.json), [raster sizes by product](lidar-storage/raster-check.json), [checkpoint trials](lidar-storage/cache-check.json), the [COPC block index](lidar-storage/blocks-index.json) and the [browser header audit](lidar-storage/copc-browser.json). In the decode file, `a` and `b` are bytes for legacy JSON and PGI1 respectively. The two timings in `ms` follow that order.

The SHA-256 of the JSON file written by `benchmark_inventory_ids.mjs` for these seven cores is `6c6d29631c27a82840b715a44415164d41588798b3fe9c95a5a4790b7138cdb1`. A new inventory, row order or model revision requires a fresh audit.

```sh
npm test -- src/pages/dev-lidar
python -m unittest discover -s scripts/lidar -p test_inventory_storage.py
python -m unittest discover -s scripts/lidar -p test_full_pointgroup.py
python -m unittest discover -s scripts/lidar -p test_cuda_workers.py
```

The COPC integration test runs when PDAL is on PATH. PointGroup tests require PyTorch. Production GPU inference, public hosting and asset deployment are separate operations.
