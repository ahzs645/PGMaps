# Height normalization in Chromium

This experiment compares the JavaScript `GroundSurface.heightAt` with a Rust
triangle walk compiled to WASM. It does not change the LiDAR worker. Run from
PGMaps with the application dependencies, Playwright, Rust and its WASM target.

```sh
rustup target add wasm32-unknown-unknown
rustc --crate-type=cdylib --target wasm32-unknown-unknown -C opt-level=3 -C panic=abort -C strip=symbols scripts/lidar/height-bench/walk.rs -o /tmp/pgmaps-walk.wasm
node scripts/lidar/height-bench/compare.mjs /tmp/pgmaps-walk.wasm clips/*.laz > timings.json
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

A production worker would also need bounded buffers, a fallback under memory
pressure and end-to-end checks of overlaps and NoData on complete tiles.
