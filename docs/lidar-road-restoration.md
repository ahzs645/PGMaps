# Browser LiDAR restoration and stand structure

Open `/dev/forestry/road-restoration` or `/dev/lidar/restoration`. Both routes use
the same workspace, worker and pure calculation modules. The Forestry library,
LiDAR library and Road design terrain tab link to it.

Choose classified LAS/LAZ files from local storage, select grid sizes, and run.
Files are read inside a disposable browser worker; neither raw files nor decoded
points are sent to a processing service. The basemap still requests public map
tiles: the map is the shared one every map page uses (theme-following basemap,
the Map / Satellite choice, the shared legend panel), never a page-local style.
Cancel terminates the worker and releases its WASM heap. A completed run returns
only typed raster arrays and metadata to the page. Changing inputs or grid sizes
clears results to prevent exporting stale calculations.

## Products and methods

The starting reference is [BC Government SCRIP](https://github.com/bcgov/SCRIP-LiDAR-Road-Restoration/tree/7a6d042221d4953de5f97311171297dcf9d1b107).
This is an independent browser adaptation. Unlike the source's lidR TIN, the
browser averages class 2 ground returns at 1 m by default, fills short gaps in
three simultaneous passes (at least three finite neighbours), and normalizes
returns with bilinear ground sampling. Large holes remain missing. Source
coordinates and heights must be in metres; no vertical transformation or ground
classification is performed. The browser excludes noise classes 7/18 and
withheld returns before both terrain and density calculations.

| Product                  | Default cell | Definition                                                                         |
| ------------------------ | ------------ | ---------------------------------------------------------------------------------- |
| Ground elevation         | 1 m          | Ground-cell mean with limited gap filling                                          |
| Terrain confidence       | 1 m          | Ground support per cell, including gaps and empty margins                           |
| Slope (%)                | 1 m          | Horn 3 × 3 derivative magnitude × 100; complete support required                   |
| Mean first-return height | 10 m         | Arithmetic mean normalized height of first returns, including low/negative returns |
| Vegetation density       | 2 m          | Returns strictly above 0.5 m / full cell area                                      |
| Canopy return cover      | 2 m          | Returns strictly above 0.5 m / all accepted returns × 100                          |
| Understory               | 2 m          | Returns in (0.5, 2] m / all accepted returns × 100                                 |
| Midstory                 | 2 m          | Returns in (2, 10] m / all accepted returns × 100                                  |
| Overstory                | 2 m          | Returns above 10 m / all accepted returns × 100                                    |
| Ground density           | 2 m          | Class 2 returns / full cell area                                                   |
| Normalization support    | 2 m          | Returns with usable terrain / all accepted returns × 100                           |

Every accepted return is counted; density inputs are never thinned. Cells with
no accepted returns are NoData. A cell with observed non-ground returns can
have a measured zero ground density. Vegetation cells with any unsupported
return remain NoData; mean-height cells require support for every first return.
The support product makes that distinction inspectable. Boundary densities
divide by the full grid cell area, rather than an invented occupied footprint.
An elevated building return can enter height bands; these are not automatically
vegetation-class, species, biomass or restoration-suitability estimates.

The additional [PEMlidr](pemlidr-browser-audit.md) family uses a separate 5 m
grid. It excludes class 2 as well as noise/withheld returns and heights above
100 m. Eligible counts include heights at/below 2 m (including negatives).
Above-cutoff counts, mean, RMS and sample standard deviation use heights strictly
above 2 m. Standard deviation has an n − 1 denominator; fewer than two
participating returns is NoData. First-return cover divides eligible first
returns above 2 m by all eligible first returns. The extra coefficient of
variation divides sample deviation by mean, as a ratio. It is **not** the source
command's `cov`, which means canopy cover. Missing terrain makes the structural
cell incomplete. These declared formulas are not a claim of LAStools binary
parity. Percentile CHMs, skewness and kurtosis are not implemented.

## GIS interoperability and reuse

Choose **Map ground classes** to see which grid cells contain a measured
ground return (1), use interpolated ground (2), or have no elevation (3).
These counts include the entire rectangular grid, even where there are no
returns. A measured cell with several returns counts once. An elevation of
zero is valid. Use [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/) to inspect a saved
`confidence.tif`. Click the map to read the original cell behind the preview.

**Terrain and slope only** calculates elevation, slope and confidence in
one pass over the points. **Restoration metrics** reads the points twice and
exports 18 products. Both modes offer a lossless **GeoTIFF format** choice
for the selected product and the ZIP. The shared [GeoTIFF writer](raster-file-formats.md)
keeps the projected cell grid. Confidence uses one byte per cell with zero
reserved for NoData. The other rasters keep float32 values with NaN NoData.
Only the ground elevation file retains the source vertical EPSG when known.
The ZIP includes a run manifest with the inputs, methods, grid parameters,
class totals, codes, colours and statistics for continuous rasters.

**Open DEM in Terrain & watersheds** passes the ground grid to Whitebox in
the same tab. Save other products before leaving. The receiving tool needs
square cells up to 5 m and a grid of at least five rows and columns. If a
watershed crosses a margin or a gap, check upstream coverage before using
the reported area.

Mean-height GeoJSON exports individual source-cell footprints transformed to
WGS84. They are not dissolved height classes or full-footprint canopy means.
The map image uses projected corner coordinates for a context preview; exported
GeoTIFFs retain the analytical grid. Download `terrain.tif` and import it as a
GeoTIFF in Road design to use the same ground surface there. The screening
method and ground-support limitations still apply to that terrain.

For another forestry tool:

- Import `runRestorationWorker`, `DEFAULT_OPTIONS`, result types and product
  definitions from `src/features/lidar-restoration`.
- Pass local `File[]`, explicit grid settings, an optional `AbortSignal` and
  progress callback. Own cancellation and UI state in the consuming workspace.
- Read `result.rasters` directly, or call the GIS export functions in `outputs.ts`.
- For non-browser validation, call `runRestoration` with `Blob` inputs carrying
  names and an injected laz-perf factory. Pure grids and accumulators have no
  DOM or network dependency.

The shared LAS/LAZ header reader in `src/lib/lidar/lasHeader.ts` is also
available to existing road imports. Terrain-only analysis streams LAS and
chunked LAZ from local files. The full restoration reader visits each record
in turn and retains first-return and withheld flags. For LAZ it keeps the
compressed input and one decoded record in WASM. Plan for desktop memory
when processing an entire sheet.

## Limits and budgets

| Limit                                                                                                       | Enforcing code                                                                                      |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Restoration metrics, up to 768 MiB of inputs and 150 million source returns                                | `MAX_INPUT_BYTES`, `MAX_SOURCE_POINTS` in `model.ts`, checked by `run.ts`                           |
| Terrain and slope only, up to 400 million returns and 12 million grid cells                                 | `runRestoration` in `run.ts` and `MAX_TERRAIN_CELLS` in `model.ts`                                   |
| Restoration grids up to 4,194,304 cells each. All cell sizes from 0.5 to 100 m                             | `MAX_GRID_CELLS`, `makeGrid` in `model.ts`                                                          |
| No silent resolution change                                                                                 | `makeGrid` throws when over budget                                                                  |
| Metre UTM / BC Albers with explicit supported EPSG (NAD83(CSRS) UTM 7–16N, NAD83 and WGS 84 UTM, EPSG:3005) | `isMetricCrs` in `run.ts`                                                                           |
| Identical horizontal/vertical CRS across files                                                              | `runRestoration` header preflight                                                                   |
| No substantially overlapping tile bounds (>10% of the smaller tile)                                         | `runRestoration` preflight; small lat/long-sheet edge overlaps are allowed, duplicates are rejected |
| Mean-height polygons: at most 50,000 finite cells                                                           | `meanHeightPolygons` in `outputs.ts`                                                                |
| LAS metadata prefix ≤16 MiB; extended CRS metadata read ≤1 MiB                                              | `runRestoration` preflight                                                                          |

Adjacent files accumulate on one source-aligned grid before statistics are
calculated, so averaging already-computed tile means is avoided. This does not
reproduce PEMlidr's buffered LAStools retile/interpolation workflow. Unknown or
mixed CRSs, overlapping tiles, missing ground, truncated records and oversized
jobs fail with actionable errors. Browser memory exhaustion can require cropping
the source even when the configured budgets pass.

## Verification

Unit tests cover analytic slope, threshold equality, denominator populations,
first-return/withheld/class handling, unsupported terrain, adjacent mosaics,
invalid inputs, float/NaN/CRS GeoTIFF round trips, GeoJSON and archive contents.
PEM moments have separate hand-calculated tests. Browser tests exercise an actual
synthetic LAZ through WASM, LAS recovery after errors, map source readiness,
download readback, input invalidation and phone controls.

```sh
npx vitest run src/features/lidar-restoration \
  src/pages/dev-forestry-roads/pointCloud.test.ts \
  src/pages/dev-forestry-roads/lasSurface.test.ts \
  src/pages/dev-forestry-roads/terrain.test.ts \
  src/pages/dev-lidar/workspaceTools.test.ts --maxWorkers=2
npx tsc -b
npx vite build
PGMAPS_RESTORATION_LAZ=/path/to/source.laz npx playwright test \
  tests/e2e/lidar-restoration.spec.ts --workers=1
python scripts/lidar/validate_browser_restoration.py \
  --source /path/to/source.laz --products /path/to/extracted-zip
```

The opt-in real-data browser test uses LidarBC's 2024 tile 093G086 4.4.4,
[`bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz`](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/pointcloud/bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz), 550,572,701
bytes, 84,608,005 returns, SHA-256
`f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf`.
The independent Python validator chunk-reads a single source, rebuilds the
documented SCRIP ground model and metrics, and compares raster geometry,
CRS, float32/NoData values, confidence codes when present and manifest
counters. This validates the documented
browser approximation; it is not an R/TIN or LAStools equivalence benchmark.

The [earlier full-tile validation](lidar-restoration-validation.json) passed
all 17 products, six counters and every NoData mask. Sixteen products matched
exactly; the largest difference in the additional coefficient of variation was
1.46 × 10⁻¹¹. Chromium processed and exported the complete source in 258 seconds
in the review environment; performance depends on the device. Sixty focused
unit/regression tests and the desktop/mobile browser workflows also passed.

### Ground confidence on 093G086444

The [independent comparison](research/lidar-storage/restoration-classes.json)
for the 18-product browser ZIP passed all seven counters. Every confidence
code and NoData mask matched. The only numerical difference was in the
coefficient of variation, at most 1.46 × 10⁻¹¹. A complete two-pass run and
export took 249 seconds in Chromium on the four-CPU test machine. The
validator computed the source hash from the original LAZ.

The 1 m browser and [published grids](lidar-viewer.md) have identical cell
origins and measured ground locations. The tables use different denominators.
On 31 December 2026, comparing their GeoTIFFs cell by cell gave these counts.

| Published support | Measured in browser | Interpolated in browser | Missing in browser |
| --- | ---: | ---: | ---: |
| Measured | 1,446,262 | 0 | 0 |
| Interpolated | 0 | 791,195 | 42,423 |
| Missing | 0 | 27 | 5,529 |
| Outside observed footprint | 0 | 7,800 | 7,372 |

The browser classifies all 2,300,608 cells in the rectangle. Local filling can
extend ground a few cells beyond the observed footprint. Use the published
mask for comparisons restricted to its 2,285,436 observed cells. Review any
interpolated cell near a drainage divide or crossing before relying on it.
