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

Use Python 3.12 in an activated environment at the repository root and run `python -m pip install -r scripts/lidar/requirements.txt`. For the regional command and standalone examples, set `SCRATCH` to an existing writable directory or omit the scratch option. Before converting for PGMaps, check the [supported projected systems](../../src/lib/geo/projectedCrs.ts). The regional map reads BC Albers and supported UTM grids in metres.

For indexed derivatives choose PDAL with `readers.las` and `writers.copc` (the default), or install the optional [Rust copc_converter](https://crates.io/crates/copc_converter) with `cargo install copc_converter --version 0.18.1 --locked`. Only the chosen writer is required. Both use the same Python staging and verification. Ordinary builds need neither executable. Append the following options to the [regional command](lidar-workflows.md#run-and-inspect-the-regional-products).

```sh
--copc --copc-block-size 500 --copc-scratch "$SCRATCH"
```

This runs after validation and exports original source returns for output sheets only. A regional index is written to the run's copc/index.json, with a second index inside each sheet directory. Each file has a matching .copc.json sidecar. The index contains relative file names, native-coordinate bounds, counts, SHA-256 hashes, CRS and point identity. The 250, 500 and 1,000 m choices control interactive storage granularity independently of the analytical tile grid and buffers.

To export one source separately, set `STUDY` to your source LAS or LAZ path, `NEW_DIRECTORY` to a new block directory and `NEW_WINDOW` to a new file name without the `.copc.laz` suffix. The standalone bounds use west, south, east, north in the original projected CRS, including the lower edges and excluding the upper ones.

```sh
python scripts/lidar/regional_copc.py "$STUDY" "$NEW_DIRECTORY" \
  --block-size 500 --scratch "$SCRATCH"
python scripts/lidar/regional_copc.py "$STUDY" "$NEW_WINDOW.copc.laz" \
  --bounds 511700 5972150 511950 5972400
```

Add `--copc-writer rust` to either the regional or standalone command for the Rust writer. Use `--pdal` or `--copc-converter` for an executable outside PATH. Use `--expected` with the standalone command to verify a known source SHA-256 before staging. Both writers support georeferenced point formats 6, 7 and 8 with space for a new unsigned 32-bit `original_row` field. Preserve the original sheet and check that the source CRS is projected in metres before choosing the block width.

The exporter assigns an original row ID before cropping or partitioning. Use the pair of source SHA-256 and zero-based original_row to join to tree predictions. The COPC sequence changes during indexing. The exporter checks every record against the numbered LAS by source row, checks coordinate scales, offsets and CRS, and performs a real spatial query in each output. It rejects a pre-existing destination and publishes the block directory only after all records are verified.

Allow scratch space for a numbered LAS for one source sheet, about 2.88 GB for the 84,608,005-return format 6 study source. PDAL memory also depends on point density. A single-file conversion of the entire sheet exceeded a roughly 4.8 GB process address-space limit on the test host. The default regional block width is 500 m. Use smaller blocks if dense areas need more memory.

### Open an index in PGMaps

1. Open [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/) and choose **Regional COPC → Choose COPC folder**. Select the directory containing `index.json`. The top index owns the relative paths, including any nested sheet folders. A single sheet also works by selecting its index and matching blocks together. To try the interface without research data use `tests/fixtures/regional-copc/`, a synthetic two-block survey.
2. Alternatively enter an HTTPS URL ending in `index.json` or `blocks-index.json` and click **Connect stream**. The host must allow cross-origin reads, respond with HTTP 206 to byte-range requests and expose `Content-Range` to the browser. Keep blocks under the index directory. Requests omit cookies, reject redirects and leave query parameters on the index request only. The older [PDAL index](lidar-storage/blocks-index.json) describes the layout, but requires its matching point files.
3. Select a grid cell or choose **COPC block**. Missing local files appear grey. The largest available block is selected initially. Reading the index opens no point files. Click **Stream selected block** to check the file size, COPC header, count, EPSG codes, bounds and row field before streaming. Use **Fit index** to see the full grid again. **Close index** releases the selection.

On a phone, open the panel to select a block. It folds down when the first returns arrive or when you choose **Fit index**. If the read fails, check the message in **Regional COPC** and retry.

The importer limits an index to 16 MiB and 4,096 entries. It reads one active cloud, with a display budget of 750,000 points and individual range reads capped at 16 MiB. A Vite adapter in both builds passes local slices and checked HTTP ranges through the pinned `maplibre-gl-lidar` loader to copc.js. Keep the local and remote browser tests when updating that dependency. The viewer checks metadata. Full-file hash and record verification happen during offline conversion.

The point-cloud readers load the same laz-perf WebAssembly decoder that PGMaps ships for local restoration. Opening a COPC block needs no connection to a package CDN. Basemaps and remote surveys still need their own hosts.

For an indexed stream, every response must expose the requested range and the total size declared in the index. A standalone HTTPS `.copc.laz` link also needs HTTP 206. With a direct link the importer can read from an older server that hides `Content-Range` behind CORS, though it can only verify the response length in that case. Expose the header to let the browser check both the offsets and total size.

Failed ranges stop the read and clear partial point buffers. The adapter disables the loader's full-download fallback for these readers. Test a server that stops returning HTTP 206 for a hierarchy page or point node as well as one that refuses the first range. The per-point `original_row` stays an unsigned 32-bit integer so that picks above 16,777,216 retain their exact source row.

The Rust writer can split the COPC hierarchy into many small pages at the end of a block. When the decoder asks for a page within the final 64 KiB and beyond the initial 64 KiB, the importer reads from that position to the end once. Later requests inside that range get independent copies so a worker can take ownership of a page. The same HTTP 206 and length checks apply to this combined read.

PDAL and the Rust writer can encode the same survey as WKT1 `COMPD_CS` or WKT2 `COMPOUNDCRS`. For supported projected systems the index, LAS inspector and point renderer share the horizontal EPSG lookup. The renderer uses the PGMaps projection definition for the map and keeps the original WKT for vertical units. Check both the loaded count and the location in the browser. A correct header alone cannot verify placement.

### Full-sheet check

I converted the entire 093G086444 source into 14 blocks of 500 m in 229 seconds, including staging, conversion and verification. The set retained all 84,608,005 original returns. Its COPC files totaled 673,256,239 bytes compared with the original 550,572,701 bytes. This increase includes the extra row ID and spatial indexing. Keep derivatives only where repeated local access warrants the space.

The browser importer accepted the COPC headers and EPSG 3157 for all 14 files and for an independent 250 m square containing 2,834,751 returns. The export checks included a spatial lookup per file. Browser checks covered import classification and size limits. Remote range serving and sustained 3D rendering were outside this run.

### PDAL and Rust comparison, 31 December 2026

Two new full runs on the same four-CPU machine used the same source SHA-256, 500 m grid and record checks. Each produced 14 COPCs and preserved 84,608,005 returns, including the same class counts and original row identities. Sizes exclude JSON. Times include staging and verification and are single observations under shared load.

| Writer                |  COPC bytes | Elapsed |
| --------------------- | ----------: | ------: |
| PDAL 2.10.2           | 673,256,291 | 347.6 s |
| copc_converter 0.18.1 | 645,665,726 | 181.7 s |

For a downstream check, a 100 m square from 511600 E, 5971650 N to 511700 E, 5971750 N (EPSG:3157) returned the same 566,934 points including 11,585 ground returns. Sorting by `original_row` before writing the plot made the Rust `rs_trees` results directly comparable. Both writers gave byte-identical treetop CSVs for `faib_lmf`, `dalponte2016` and `silva2016` (151 candidates each). Within each crown method the label files also matched. The methods assigned 401,845 and 449,442 returns respectively. This tests data preservation. Field validation is a separate question.

I served each index and its blocks from a separate local HTTPS origin with CORS and HTTP 206 enabled. In the compiled viewer at 1,550 × 1,000 pixels, I opened the largest block at 511500 E, 5971500 N (11,934,776 returns) with the default camera and recorded the initial view. Reading the index alone requested no point data. The counts below include header checks and exclude the index.

- PDAL displayed 576,069 points and requested 5,297,648 of 96,780,039 bytes. Combining the last hierarchy pages reduced the range requests from eight to six.
- Rust displayed 581,731 points and requested 5,889,398 of 95,282,006 bytes. Combining the last hierarchy pages reduced the range requests from 122 to nine.

For each writer the displayed count and total bytes stayed the same before and after combining pages. The writers organise the same returns into different nodes. Expect the display count and requested bytes to vary with the view.

### Rust processing already in PGMaps

- [rs_tile](../../scripts/lidar/speed/rs_tile/src/main.rs) decompresses LAZ chunks with laz-rs and builds a buffered ground TIN with Spade and Rayon. It needs existing class 2 ground returns and writes 1 m bare-earth and canopy-height grids. The optional `--metrics` pass computes forest metrics on 20 m cells. Its optional GPU path is separate from the CPU check below.
- [rs_trees](../../scripts/lidar/tree-benchmark/rs_trees/src/main.rs) computes treetop and crown candidates on plots. [forest-inventory-rs](../../scripts/lidar/forest-inventory-rs/) contains the forest inventory implementation. For local LidarBC folders the existing [Canopy from your tiles](https://pgmaps.ahmadjalil.com/dev/lidar/tiles/) page offers the browser workflow.
- The [published analysis](../lidar-viewer.md#actual-reference-engine-executions) already runs GeoLibre/Whitebox through WASI, including slope and hillshade. Use the original projected DEM for derivatives. Fill a separate copy for D8 drainage and check masks and outlets. Roofer remains the source of the Buildings geometry.

To compare the Rust terrain against the [published 093G086444 grid](../lidar-viewer.md#terrain-surface-and-height), set `STUDY` to the original source LAZ and `OUTPUT` to a new output directory. Run this command at the repository root.

```sh
cargo run --release --locked --manifest-path scripts/lidar/speed/rs_tile/Cargo.toml -- \
  "$STUDY" "$OUTPUT" --grid 511498,5972415,1648,1396 --threads 3
```

Read `bem.f32` and `chm.f32` as row-major float32, north first. Keep finite cells common to both grids for the absolute differences. Count the one-sided gaps separately.

To open these Rust results in [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/), write separate single-band GeoTIFFs. The second argument specifies the CRS already used by the Rust grid. It can also be a GeoTIFF whose CRS matches that grid. This step does no reprojection.

```sh
python scripts/lidar/speed/rs_to_tif.py "$OUTPUT" EPSG:3157 --split "$OUTPUT/viewer"
```

Choose **Import files** and select `bare-earth.tif` and `canopy-height.tif`. Switch layers to read the two values in metres. The first grid uses the source vertical datum. The second gives height above the modelled ground and includes roofs. For a run with `rs_tile --albers` use EPSG:3153 instead. The existing positional output path still writes the two bands together for FAIB.

Both single-band exports from this run matched the raw Rust arrays and the two-band export, including all no-data cells. The PGMaps importer read all 4,601,216 cells and preserved their CRS, grid bounds and checksums across project save and restore.

Save any open project. Select `bare-earth.tif` under **Layers** in **Import & data** and choose **Open DEM in Terrain & watersheds**. This hands the original GeoTIFF to the Whitebox worker in your browser. You can also open `bare-earth.tif` directly in [Terrain & watersheds](https://pgmaps.ahmadjalil.com/dev/lidar/terrain/). Use a north-up BC Albers or UTM grid in metres with square cells up to 5 m. The tool can crop larger grids around an outlet. Check gaps, upstream coverage and any watershed cut by a grid edge before interpreting drainage. Keep the source survey’s vertical datum with the results. The Rust bands identify the horizontal CRS only.

| Compared to published product | Common cells | Median absolute difference | 95th percentile | Rust only | Published only |
| ----------------------------- | -----------: | -------------------------: | --------------: | --------: | -------------: |
| Ground elevation              |    2,277,097 |                    0.025 m |         0.156 m |     6,731 |          2,783 |
| Surface height above ground   |    2,279,726 |                    0.040 m |         0.265 m |     5,579 |            154 |

The methods answer slightly different questions. The published terrain averages ground returns within cells and bounds interpolation by support distance and triangle edges. The Rust terrain evaluates a return-based TIN at cell centres and normalises each return before taking the maximum height. The differences measure agreement between methods. The confidence layer continues to describe the published ground grid.

## Regression checks

The archived checks include [browser sizes and decode times](lidar-storage/viewer-check9.json), [indexed versus direct point matching](lidar-storage/browser9.json), [raster sizes by product](lidar-storage/raster-check.json), [checkpoint trials](lidar-storage/cache-check.json), the [COPC block index](lidar-storage/blocks-index.json) and the [browser header audit](lidar-storage/copc-browser.json). In the decode file, `a` and `b` are bytes for legacy JSON and PGI1 respectively. The two timings in `ms` follow that order.

The SHA-256 of the JSON file written by `benchmark_inventory_ids.mjs` for these seven cores is `6c6d29631c27a82840b715a44415164d41588798b3fe9c95a5a4790b7138cdb1`. A new inventory, row order or model revision requires a fresh audit.

```sh
npm test -- src/pages/dev-lidar
npx playwright test tests/e2e/lidar-workflows.spec.ts --workers=1
python -m unittest discover -s scripts/lidar -p test_ground_confidence.py
python -m unittest discover -s scripts/lidar -p test_rs_to_tif.py
python -m unittest discover -s scripts/lidar -p test_inventory_storage.py
python -m unittest discover -s scripts/lidar -p test_inventory_returns.py
python -m unittest discover -s scripts/lidar -p test_full_pointgroup.py
python -m unittest discover -s scripts/lidar -p test_cuda_workers.py
```

Each COPC integration test runs when its writer is on PATH. Browser checks need the local analysis products. Set `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` to a Chromium build with the WebMCP DevTools domain to include native tool checks. PointGroup tests require PyTorch. Production GPU inference, public hosting and asset deployment are separate operations.
