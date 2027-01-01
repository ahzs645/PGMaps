# Height normalization in Chromium

The **Use Rust for canopy heights** switch on `/dev/lidar/tiles/` runs
`walk.rs` in the canopy worker. It uses the existing JavaScript triangulation
and extrapolation. The browser build includes the compiled module and needs no
Rust toolchain. Run these commands from PGMaps to rebuild it after editing Rust.

```sh
rustup toolchain install 1.101.0 --profile minimal --target wasm32-unknown-unknown
rustup run 1.101.0 node scripts/lidar/height-bench/build.mjs
rustup run 1.101.0 node scripts/lidar/height-bench/build.mjs --check
```

Use `--check` alone to compare a fresh build with the tracked binary. The linker
and `src/lib/lidar/heightWasm.ts` both limit a tile to 448 MiB of WASM memory.
The worker copies the ground mesh once, reuses buffers for 16,384 queries and
keeps the triangle walk's state across chunk and batch boundaries. When available,
`ArrayBuffer.transfer(0)` releases the old arrays after the last successful copy.
All recovery paths then use the new mesh through the same typed views. A long walk
returns the completed prefix so JavaScript can restart at the current query.
A trap causes JavaScript to replay the pending batch and finish that tile.

## Browser checks

With the application dependencies and Chromium installed, run

```sh
npx vitest run src/lib/lidar/tileChm.test.ts
npx playwright test tests/e2e/lidar-canopy-heights.spec.ts --workers=1
PGMAPS_CHM_BENCH_DIR=/absolute/path/to/four-tiles npx playwright test tests/e2e/lidar-canopy-heights.spec.ts --workers=1
```

The small fixture checks both engines and a blocked module. The optional folder
test expects exactly four adjacent LAZ files from the same survey and CRS. It
uses fresh browser contexts, four workers and the default 20 m neighbour buffer.
It checks the selected engine and compares hashes for the four GeoTIFFs and
both VRTs. The two JSON files in the test output contain elapsed seconds and
tile records. For a built app set `PGMAPS_E2E_BASE_URL` to its local server.
Use `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` for a system Chromium installation.
To measure peak memory separately, sample the sum of `Pss` from Linux
`/proc/<pid>/smaps_rollup` over all processes in the test browser once per
second during the run. Close other instances before sampling by process name.
See [full-tile measurements](../../../docs/lidar-terrain-workflow.md#rust-and-webassembly-height-normalization).

## Isolated interpolation benchmark

```sh
node scripts/lidar/height-bench/compare.mjs src/lib/lidar/canopy_height.wasm clips/*.laz > timings.json
```

Set `CHROMIUM` to use an installed browser. Playwright intercepts all requests.
Each clip must have at most 12 million returns. Per clip, read class 2 and 9
ground and keep the first million eligible queries in file order. Withheld
points and classes 7 and 18 are excluded. Both paths use the same Delaunator
triangles, origin, elevations, queries and LAS rounding. This isolates the
walk on each clip without adjoining ground or the production deduplication
stage. The benchmark excludes LAZ decoding, triangulation, raster maxima,
compression and worker startup.

Warm both paths once and alternate the order of six trials. `jsMs` includes
writing the normalized heights. `kernelMs` times the WASM loop alone.
`withCopiesMs` includes copying the query batch in, copying results out and
using the original JavaScript interpolation for any queries outside the hull,
degenerate triangles or unusually long walks. `setupMs` measures one allocation
and copy of the triangulation. `initMs` includes loading and instantiating the
local WASM. `memoryBytes` is extra WASM linear memory, not browser peak memory.
The script exits nonzero on any unequal normalized height, with the worst
trial's mismatch count and the largest absolute error across the trials.

The isolated test uses a single large input buffer for each clip. Use the folder
test above to measure the cost of bounded batches, decoding and file output.
