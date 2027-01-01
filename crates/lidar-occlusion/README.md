# PGMaps LiDAR occlusion

This experimental Rust crate estimates an airborne sensor track from multiple returns, reconstructs each supported pulse and maps which 3D cells the laser could have sampled. It also exposes nearest points on finite segments and ordered voxel traversal. The Rust core has no dependencies. The optional web build includes LAS/LAZ decoding, JavaScript bindings and TypeScript declarations.

In PGMaps, go to **LiDAR → Canopy occlusion** at `/dev/lidar/occlusion/`. Choose **Open LAS / LAZ** or use **Analyse canopy occlusion** in **Import & data** to pass an eligible local file to the same workspace. Start with **Example plot** for a simulated forest. The analysis runs locally in a worker. Export the sensor track and pulse paths as CSV and the grid as JSON with its origin, dimensions, spacing and class names. Keep the source CRS with any exports.

The regular PGMaps build loads `pkg/` through Vite and needs no Rust installation. After changing Rust, run `npm run wasm:occlusion` at the repository root and commit the updated package. Use `npm run wasm:occlusion -- --check` to verify it. The build also creates a standalone viewer at `dist/pgmaps-occlusion.html` inside this crate. Open that file in a modern browser or serve `dist` locally if local files are restricted.

## Interpreting the output

Use a **full-density, unthinned** airborne LAS or LAZ plot up to 32 MiB and 500,000 returns. Keep GPS time in seconds, flight line IDs, scanner channels and intact return numbering. The fit needs multi-return pulses. A standard XYZ-only file or an entirely single-return flight cannot establish the track.

Verify that horizontal coordinates are in **projected metres** and elevations are in metres before opening the file. Keep the original elevations. Terrain-normalized heights can distort the inferred paths. PGMaps makes a best-effort check and rejects EPSG 4326 and 4269 when the header reader identifies them. Other geographic coordinates, missing metadata and units such as feet can pass this check. Neither viewer reprojects coordinates or converts units. Keep the source CRS, vertical datum and LAS GPS time convention with your exports.

| Value | Class      | Evidence                                                                     |
| ----- | ---------- | ---------------------------------------------------------------------------- |
| 3     | Filled     | At least one recorded return                                                 |
| 2     | Empty      | A beam crossed the cell before its last return and no hit was recorded there |
| 1     | Occluded   | Only a projected continuation past a last return crossed the cell            |
| 0     | Unobserved | No hit or modelled ray crossed the cell                                      |

Higher values take precedence. Empty cells can contain material the sensor missed. Occlusion is a geometric estimate. The percentages cover the entire box, including space above the canopy. Shadows from non-ground last returns extend to a **flat lower grid boundary**. Real terrain can intersect the beam sooner. Sloping plots may include underground cells. A ground or water last return ends the ray.

Inspect **Pulses traced** first. If most groups were skipped, treat the map as sparse evidence. A low RMS line offset indicates internal agreement between beam lines and the fit. It cannot establish absolute flight path accuracy. Check against withheld GNSS/IMU trajectories before using results to evaluate a survey.

## Build and verify

From this directory, use Rustup, Node 22 or later and the matching wasm-bindgen CLI. The toolchain file selects Rust 1.92.0 and wasm32-unknown-unknown.

```sh
cargo install wasm-bindgen-cli --version 0.2.108 --locked
cargo test --locked --all-features
./build.sh
node tests/wasm.mjs
```

With Python Playwright and Chromium available, `python tests/browser.py` checks the single-file viewer with networking disabled. The optional `CHROMIUM_PATH` selects a local browser. The build creates the ES module, declarations, WASM, licence notices and single-file viewer under `dist/`. Ship the notices with the library. The HTML already contains them.

## Browser integration

Run analysis in a worker. The ES module takes typed arrays, so a host can pass returns from its existing decoder. For a small local plot the bundled decoder also works.

```js
import init, { decode_las, analyze_plot } from './dist/lidar.js'

await init()
const rows = decode_las(new Uint8Array(await file.arrayBuffer()))
// Example box in the source CRS. Use bounds that cover your plot.
const grid = new Float64Array([512000, 5971000, 700, 128, 128, 80, 1])
const result = analyze_plot(rows, grid, 0.05)
try {
  const track = result.track()
  const pulses = result.beams()
  const cells = result.cells()
  console.log(track.length / 8, pulses.length / 10, result.groups(), cells.length)
} finally {
  result.free()
}
```

- Input rows are nine Float64 values each, ordered as `x, y, z, gpsTime, sourceId, scannerChannel, returnNumber, numberOfReturns, groundOrWater`. Use 0 or 1 for the last flag. The decoder drops withheld points and noise classes 7 and 18, and flags classes 2 and 9 as terminating surfaces.
- The grid uses `[minX, minY, minZ, nx, ny, nz, cellSize]`. The viewer rounds each coordinate minimum down to a voxel boundary. The native API also accepts explicit bounds. `cells()` returns bytes in order `x + nx * (y + ny * z)`, with Z increasing upward.
- `track()` returns `source, channel, time, x, y, z, supportingLines, rmsMetres`. Each row of `beams()` contains `source, channel, time, originX, originY, originZ, lastX, lastY, lastZ, groundOrWater`. Times retain the LAS GPS convention. `incomplete()` counts malformed or ambiguous groups. Total skipped groups equal `groups() - beams().length / 10`.
- `closest(a,b,c,d)` returns the two closest XYZ points on segments AB and CD. `traverse(grid,start,end)` returns ordered Uint32 cell indices. Pass Float64Array arguments.
- Web limits are 32 MiB per file and 500,000 returns. The decoder works through 16,384 records per batch, but the file and plot rows reside in memory. Use cropped plots. Avoid loading whole provincial tiles. Grids allow up to 4,096 cells per dimension and 16,777,216 cells total. The viewer supports 0.25–5 m voxels.

## Method and limitations

1. Group returns by source ID, scanner channel and exact GPS time, then sort by return number. Duplicate, partial or vertically reversed groups retain their measured hits but cannot generate paths. The same applies if an intermediate echo falls more than 1 m from the first-to-last segment.
2. Within each short time window, use complete first-to-last baselines at least 1 m long with vertical component at least 25% of their length. Fit one position minimizing squared perpendicular distance to those lines. The solver centers projected coordinates, requires four or more supporting pulses, checks conditioning, trims outliers and rejects residuals above 3 m. These thresholds are experimental.
3. Interpolate positions between nearby fits on the same strip and scanner, spanning at most two window widths. At an edge, hold a position for at most half a window. Single returns may use this local estimate. For short or shallow baselines, the first echo must lie within 1 m of the segment from that estimate to the last echo. This experimental tolerance allows for rounding and beam width. Larger windows increase support but also increase sensor motion within a fit. No scan-angle, attitude or velocity model is used.
4. Trace straight segments from the estimated origin to the last return and, when applicable, toward the lower boundary. Clip both segments against the box and advance all axes tied at a voxel edge or corner. Point touches alone do not traverse a cell. Every retained hit is marked separately.

The geometry and estimator are independent implementations. No MGEOS source is bundled. This is an alternative algorithm, with no claim of numeric parity with CANOPy. The application follows [Gassilloud, Koch and Göritz (2025)](https://doi.org/10.1016/j.jag.2025.104493) for the occlusion concept and [Amanatides and Woo (1987)](https://www.cse.yorku.ca/~amana/research/grid.pdf) for grid traversal.

## Existing implementations reviewed

| Project                                                                                                             | Relevant capability                                                |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [PDAL filters.trajectory](https://github.com/PDAL/PDAL/blob/master/doc/stages/filters.trajectory.md)                | Sensor trajectory estimation from multiple returns and scan angles |
| [lidR track_sensor](https://github.com/r-lidar/lidR/blob/master/man/track_sensor.Rd)                                | Airborne trajectory reconstruction in R                            |
| [AMAPVox](https://github.com/umr-amap/AMAPVox)                                                                      | Pulse traversal and attenuation estimates                          |
| [Parry](https://docs.rs/parry3d-f64/latest/parry3d_f64/query/closest_points/fn.closest_points_segment_segment.html) | Rust closest points on 3D segments                                 |
| [fast-voxel-traversal](https://github.com/AThilenius/fast-voxel-traversal-rs)                                       | Rust 3D traversal iterators                                        |
| [las](https://crates.io/crates/las) and [laz](https://crates.io/crates/laz)                                         | Rust LAS and LAZ decoding used by this build                       |

## Validation

The synthetic fixture has known origins at 60 m above a flat plot. The WASM test checks all 64 fits against those origins to within 1e-7 m on ideal data and traces all 23,040 pulse groups. This numerical check does not predict field accuracy. Native tests include noisy data, an outlier, separate scanners, missing pulses, LAS and LAZ round trips and an independent comparison of 1,000 segments against every cell of a small box.

The following local file checks used 2 m voxels and a 50 ms window. To repeat, give local paths to `node tests/wasm.mjs`. The sample files are not part of this package.

| Sample                                                                                         | Retained returns | Pulse groups | Traced | Sensor fits |
| ---------------------------------------------------------------------------------------------- | ---------------: | -----------: | -----: | ----------: |
| [lidR Topography.laz](https://github.com/r-lidar/lidR/blob/master/inst/extdata/Topography.laz) |           73,403 |       56,976 | 40,990 |          79 |
| [las 0.11.3](https://crates.io/crates/las/0.11.3) test file 32-1-472-150-76.laz                |            5,628 |        3,649 |    304 |           1 |

The second crop has too little support for a continuous flight path. The [MixedConifer.laz](https://github.com/r-lidar/lidR/blob/master/inst/extdata/MixedConifer.laz) fixture contains multi-return records, but each of its 37,657 retained returns has a distinct GPS time. Without complete multi-return groups, the estimator rejected the scan as expected. None of these field checks had a reference sensor track or labelled occlusion volume.
