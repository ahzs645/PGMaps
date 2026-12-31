# Batched LAZ decompression

PGMaps uses this Rust WebAssembly module automatically in **Canopy from your
tiles** and **Terrain and slope only**. It runs in the existing browser workers.
Height normalization has a [separate switch](../height-bench/README.md).
Workflows that need complete point records, including the restoration metrics
reader, continue to use laz-perf.

## What the worker reads

`supportsLazBatch` checks the LAS header and LASzip variable length record for
a 30-byte format 6 record, compressor 3, coder 0 and a single POINT14 v3 item.
The Rust module uses [laz-rs](https://github.com/tmontaigu/laz-rs) to decode
the base fields, elevation, classification and flags. It skips intensity, scan
angle, user data, point source ID and GPS time. The first record in each chunk
is uncompressed. The worker keeps the file's original integer coordinates and
order, including negative coordinates, withheld returns and noise.

Each call takes one compressed chunk. A 4 MiB input buffer and a 1 MiB output
buffer are reused within the worker. Each output row contains four 32-bit
integers for X, Y, Z and the classification with the withheld flag in bit 8.
The caller reads the output before decoding another chunk. The linker limits
the decoder to 32 MiB of linear memory including temporary arithmetic decoders.

Unsupported layouts and chunks above 65,536 points or 4 MiB use laz-perf.
When the first fixed-size chunk exceeds the point limit, the whole file uses
the full decoder and its timing estimate. Variable chunks are checked individually.
The module checks the point count and the sum of the layer lengths before
decompressing. If loading or decoding fails, the worker uses the original
reader for the same bytes before delivering any points. It keeps the existing
chunk progress, cancellation and ground reuse behaviour. The canopy tile
record reports successful batch calls, returns decoded in batches and
remaining individual decoder calls under `stats.decompression`.

## Rebuild and check

Run from PGMaps. A normal web build uses the committed module. To verify that
the binary matches the locked source use the second command with `--check`.

```sh
rustup toolchain install 1.101.0 --profile minimal --target wasm32-unknown-unknown
rustup run 1.101.0 node scripts/lidar/laz-batch/build.mjs --check
npx vitest run src/lib/lidar/lazBatch.test.ts src/lib/lidar/tileChm.test.ts
```

After changing Rust, run the same build command without `--check` and commit
the resulting `src/lib/lidar/laz_batch.wasm`. Keep the runtime dependency
notices in [public/licenses/laz-batch](../../../public/licenses/laz-batch/)
up to date. The build uses Cargo.lock and the Rust standard library.

## Compare in Chromium

Use exactly four neighbouring format 6 LAZ files with the same survey year and
CRS. Use original, unmodified LidarBC filenames so the folder recognizes the
survey. Choose tiles whose ground models fit the 448 MiB Rust height limit.
For production timings, set `PGMAPS_E2E_BASE_URL` to a local production build.
Use `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` for a system Chromium installation.

```sh
PGMAPS_CHM_COMPARE_LAZ=1 PGMAPS_CHM_BENCH_DIR=/absolute/path/to/four-tiles \
  npx playwright test tests/e2e/lidar-canopy-heights.spec.ts --workers=1
```

The test starts fresh browser contexts and saves three JSON files with
click-to-completion seconds, records and output hashes. `original.json` blocks
the batch module to exercise laz-perf with Rust heights. `rust.json` enables
both, and `js.json` uses batched LAZ and JavaScript heights. The test checks
call counts and compares all six files and the non-timing processing results.
See the [four-tile measurements](../../../docs/lidar-terrain-workflow.md#batched-laz-decompression).
