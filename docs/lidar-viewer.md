# LiDAR forest and structures workbench

Start with the [LiDAR processing and inventory guide](research/lidar-workflows.md) for the viewer walkthrough, commands, full-tile GPU result, BCTS estimates and validation limits.

`/dev/lidar/` is a native PGMaps page. The same React workspace is built by
`npm run lidar:preview:build` for the private Sites preview. There is no iframe,
embedded upstream application, or second copy of the workspace implementation.

For the two-date Plumas example, see [Compare repeat LiDAR surveys](lidar-change.md)
at `/dev/lidar/change/`. To walk through one hectare of it at eye level, see
[Walk a LiDAR hectare](lidar-walk.md) at `/dev/lidar/walk/`.

See the [CPU measurements, GPU options and FAIB comparison](research/lidar-processing-and-faib.md)
for a full-tile benchmark, a one-hectare height experiment and the steps toward provincial products.
The [Hugging Face T4 and multicore tests](research/lidar-compute-benchmarks.md)
compare raster, species, tree model and browser workloads separately.
The [regional FAIB comparison](research/lidar-faib-regional.md) covers five experimental
BC Albers sheets, three provincial references and follow-up device measurements.

## Canopy occlusion

Open **Canopy occlusion** from the LiDAR library at `/dev/lidar/occlusion/`. Start with the
simulated forest or choose **Open LAS / LAZ**. For an eligible scan already in **Import & data**,
choose **Analyse canopy occlusion** to reuse it. A local worker runs the Rust engine using
WebAssembly. Closing the workspace stops an active reconstruction.

Use an unthinned, full-density LAS or LAZ plot up to **32 MiB and 500,000 returns**.
Keep GPS time, original elevations and intact multi-return pulses. Verify that the horizontal
coordinates are in projected metres and the elevations are in metres. The header check can miss
geographic coordinates and other units. PGMaps does not reproject the scan.

For ordinary LAS or LAZ files over 64 MiB or 2 million points, **Import & data** reads the
file in chunks when it has an embedded CRS. If the map supports the file's EPSG code, zoom to
a small plot and choose **Full detail for this view**. The resulting uncompressed LAS must
fit both occlusion limits. Streamed sources and sampled overviews are ineligible. If the file
exceeds an occlusion limit and the crop control is unavailable, crop it at full density in
another LiDAR tool before opening it. A crop can split pulses at the edges. Their measured
returns remain visible, but incomplete groups cannot establish paths.

Increase the voxel size if the grid is too large.

Inspect the traced fraction and sensor fit before interpreting the plan or cross-section.
Point to a cell to read its class and centre coordinates. The grid shows where an airborne scan
might have missed vegetation. Shadows extend to a flat floor, so inspect slopes with care.
The sensor track and pulse paths export as CSV and the full voxel volume as JSON.
Keep the original CRS with the exports. See the [method, limitations and build instructions](../crates/lidar-occlusion/README.md).

## Tree inventory and regional products

Open Tree inventory at `/dev/lidar/inventory/` and choose core `7-25` to compare the seven saved methods, four experimental watersheds and two crown split options. The [method decision and measured results](research/lidar-tree-decision.md) explain the distinct tests for speed, tree isolation and provincial agreement. The Mapsheet 093G086444 extension covers six forest cores. Existing reviews retain their original IDs.

Use **Browse** to look up a full candidate ID or a local ID such as `faib-watershed:7-25:52`. Enable points and use **Compare by shared returns** in the Tree panel to open a counterpart in another method. The [tree identity audit and timings](research/lidar-tree-identity.md) explain how to interpret the numbers and join exported point and section CSVs to the inventory.

Select **Point-cloud assessment** under Colour for the [individual crown checks](research/lidar-tree-assessments.md). The Tree panel shows canopy shape, raw and filtered heights, model overlap and any visual notes. Use Browse to find disagreements. Reviewer decisions stay separate.

To [compare proposed crown splits](research/lidar-crown-refinement.md), choose **FAIB-style peaks + PGMaps watershed** and search for `#52` in Browse. Select the result and compare the original with each conservative or balanced group. Only tops in the current selection appear. Use the full sheet to review clipped groups.

To [inspect a cross-section](research/lidar-crown-sections.md), open **Points & profile** and select **Cross-section**. The map above the profile marks the strip. Change its rotation, width and offset, then use **Section CSV** to save just those returns. Selecting **Cross-section** again restores the 3D view.

In Canopy at `/dev/lidar/canopy/`, select **Map → FAIB-style products**. Pick one of the 1 m surfaces or 60 forestry metrics at 20 m and turn the treetops on in **Layers**. Click to inspect values. The browser loads individual compressed grids on demand. The metre grids use centimetres or hundredths of a percentage point, with missing cells transparent. The 20 m grids retain their float32 values. Map corners are transformed from EPSG 3153 and clicks use the projected source lattice. These experimental layers require independent validation.

## Architecture and ownership

- `src/pages/dev-lidar/LidarWorkspace.tsx`: host UI, layer choices, metrics,
  downloads and methodology. Shared PGMaps sidebar/fullscreen/button components
  provide the frame.
- `NativeLidarMap.tsx`: MapLibre plus `maplibre-gl-lidar@0.21.0`, the same LiDAR
  rendering component used by GeoLibre. It streams EPT on demand with a
  750,000-point display budget. Raw source attributes remain unchanged.
- `types.ts` and the analysis `summary.json`: the frontend/data contract.
  Images, vectors and source-grid downloads are separate assets.
- `scripts/lidar/`: reproducible batch processing, version-pinned dependencies,
  actual GeoLibre WASI runs, scientific checks and publication. Heavy processing
  does not rerun whenever someone opens the page.
- `vendor/pgmaps-lidar-data`: the complete original cloud's EPT index, built and published
  by that repository. No source points are removed from this visualization dataset. A
  Release stores the tiles and its GitHub Pages site serves them, because browsers cannot
  read Release assets: GitHub sends no CORS headers on those downloads. The viewer loads
  them at runtime, so they are not in this site's deployment. Set `VITE_LIDAR_CLOUD_BASE`
  to use other tiles.
- `lidar-preview/`: a small entrypoint importing the same workspace for Sites.
  Sites is a hosting adapter, not the source of the analytical methods.

GeoLibre supplies directly reusable JS rendering and WASI processing components.
RustGIS is a companion for inspecting exported rasters/point clouds and shares
GeoLibre tools, but its complete app is not required inside this interface.
Browser plugins and processing versions are pinned and can be upgraded with the
recorded output checks. Re-evaluate thresholds/CRS/source metadata when adapting
the dataset-specific pipeline to another tile.

## Source and audit

- Source: LidarBC 2024 point cloud, tile 093G086 4.4.4 (<https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/pointcloud/bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz>,
  listed in the [LidarBC index](https://lidar.gov.bc.ca/pages/download-discovery))
- File: `bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz`
- SHA-256: `f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf`
- LAS 1.4 / point format 6; 84,608,005 points; 550,572,701 compressed bytes.
- EPSG:3157, NAD83(CSRS) / UTM 10N; EPSG:6647, CGVD2013 (CGG2013) height.
- Header elevation limits 589.95–864.47 m; no RGB channels.
- Classification audit over the entire file: 78,253,302 unclassified (1),
  4,921,625 ground (2), 146,764 low-noise (7), 1,286,314 legacy overlap (12).
  There are no vegetation (3–5) or building (6) classes. No withheld or overlap
  flags were set.

Source classes 7, 12 and 18 are excluded from the analysis. The raw EPT cloud
retains all original classes and points. The point cloud is transformed to
EPSG:3857 for web streaming; all scientific analysis remains in metre-based
EPSG:3157 and preserves the source vertical datum.

## Methods and results

### Terrain, surface and height

Ground DTM: mean of classified-ground returns in each 1 m cell. Missing ground
cells are interpolated linearly from a TIN of ground-cell centres coarsened in
3×3-cell bins. Interpolation is limited to 30 m from an observed ground cell and
60 m maximum triangle edge. A two-cell nearest fill only repairs the coarsened
TIN's outer rim. Cells outside the observed footprint remain no-data.

This fills terrain under roofs without using roofs as ground or flattening a
slope through nearest-value interpolation. The ground-support-distance layer
makes the distance to actual ground returns visible; it is not a vertical error
estimate. No independent vertical accuracy assessment was supplied.

Open **Data → Terrain confidence** on the [Buildings map](https://pgmaps.ahmadjalil.com/dev/lidar/buildings/).
**Map ground classes** shows how the terrain was supported at each location.
The 2,285,436 observed cells in 093G086444 break down as follows.

| Code | Ground support                                | 1 m cells |  Share |
| ---- | --------------------------------------------- | --------: | -----: |
| 1    | Measured, with a ground return in the cell    | 1,446,262 | 63.28% |
| 2    | Interpolated from nearby ground               |   833,618 | 36.48% |
| 3    | Missing terrain inside the observed footprint |     5,556 |  0.24% |

Zero in `ground-confidence.tif` marks no data outside the observed footprint.
The nominal 3 m Web Mercator preview uses nearest-neighbour sampling and can
miss small gaps. Click the map for the original class or choose **Support
distance** and click for metres to the nearest ground cell. Each inspection
checks the GeoTIFF against the published checksum and samples the projected
1 m grid. Zero distance means the cell contains a ground return. The distance
can still be known where no ground elevation could be interpolated. In this
survey it reaches 35.5 m in a missing cell. Use the class raster to preserve
these gaps when calculating slopes or drainage.

For your own classified LAS or LAZ, choose **Terrain and slope only** in
[LiDAR road restoration](https://pgmaps.ahmadjalil.com/dev/lidar/restoration/) and select **Map ground
classes** after the run. The full restoration run produces the same layer.
Here the percentages cover the entire rectangular grid, including empty
margins. Class 1 records a cell with accepted class 2 returns. Class 2
records a gap filled from at least three neighbours in one of three passes.
Class 3 has no elevation. The run manifest lists all three totals. The
locally processed and published surfaces use different gap-filling methods.

Use **Selected GeoTIFF** to save the class grid or download the whole ZIP
and open `confidence.tif` in [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/). Both routes
preserve the codes. **Open DEM in Terrain & watersheds** always passes
ground elevation to Whitebox, even while you view the class grid.

DSM: maximum valid return elevation per 1 m cell. The canopy-height proxy is
`max(DSM - DTM, 0)` on supported cells, with values >80 m excluded. Because
vegetation is unclassified, structures can remain in this elevated-surface
height raster. The downloadable DSM retains supported-cell absolute elevations.

The processed footprint covers 228.544 ha; height estimates cover 227.988 ha
(99.757% of observed cells). Median elevated-cell height (>2 m, excluding detected
roof patches) is 20.246 m; P95 is 29.247 m. These are grid-area statistics, not
field-measured tree heights.

### Cover and vertical structure

Elevated first-return cover is first returns >2 m above the terrain divided by
all valid first returns with supported normalization (74.55% here). It includes
buildings and other elevated objects and must not be described as verified
vegetation closure. The 1 m cover grid and the tile aggregate have different
weighting: the aggregate is return-weighted, not the mean of grid percentages.

The return-height profile tabulates valid returns in <0.5, 0.5–2, 2–5, 5–15,
15–30 and >=30 m bands. It describes vertical sampling, not fuel load, biomass,
canopy base height or understory completeness. Occlusion and flight sampling
influence these fractions.

### Full-tile crown candidates

A Gaussian-smoothed height surface (sigma 0.7 m) supplies local maxima separated
by at least 3 m and >5 m high, with >=1 m local relief. Candidate seeds must be
within 3 m of a ground-supported cell and outside a 2 m buffer around detected
roof patches. Marker-controlled watershed partitions connected height >2 m
surfaces; regions smaller than 4 m² are not reported as crown candidates.

This produces 16,136 dominant-crown candidates. It does not locate stems,
identify species, measure DBH, separate every overlapping crown, or count
suppressed trees. Crown area is the watershed region's planimetric area.
Tile-edge and unusually large regions require review. Some non-tree objects can
remain. The interface reports sensitivity to 2, 3 and 5 m peak separation;
these alternatives are algorithm sensitivity checks, not confidence intervals.

### Roof-like planar patches

A 5 m DSM neighbourhood estimates a local plane. Candidate cells are 2.5–35 m
above ground, have <=0.22 m plane-fit residual, >=65% local single-return
fraction, complete local surface support and slope <=atan(1.2). A one-cell
closing joins small holes; connected regions >=20 m² become candidate patches.

There are 178 patches, not necessarily 178 buildings. A building can produce
several disconnected facets, and rock, smooth canopy, vehicles or other planar
objects can pass the screen. No authoritative footprints or field validation
were used. Raw candidates remain the default displayed geometries.

GeoLibre's `regularize_building_footprints` also runs on these candidate polygons
in UTM coordinates (`right_angles`, tolerance 1 m). The regularized GeoJSON is a
separate download. Cartographic regularization does not validate building use or
make candidate boundaries survey-grade.

### Export to Blender and preview 3D Tiles

In [Buildings](https://pgmaps.ahmadjalil.com/dev/lidar/buildings/), select a patch, then use **Analyze →
3D models → Blender export**. Choose the selected patch or all 178, then
**Download GLB**. In Blender choose **File → Import → glTF 2.0**. PGMaps
checks the Roofer CityJSON sequence against its pinned SHA-256 before the
worker decodes LoD2.2 solids. The full scene has 537 mesh parts and 19,120 triangles.
Roof, wall and ground groups keep their materials and patch identifiers.
These candidates remain unverified even when exported. The review ledger
is separate.

The local origin for every download is 512,300 m east and 5,971,700 m north
in NAD83(CSRS) / UTM zone 10N (EPSG:3157), at 750 m CGVD2013 (EPSG:6647).
The glTF root and parent node store the origin and provenance in `extras`.
After Blender's default axis conversion add that origin to X, Y and Z in
metres to recover projected positions. Imports from this sheet align without
moving them or placing float32 vertices millions of metres from the origin.

**Preview 3D Tiles** groups whole patches by their centres into 250 m cells.
The pilot has one level and 15 GLB files. The existing deck.gl overlay reads
the visible tiles from memory. Switch back to the selected mesh at any time.
**Download tiles ZIP** includes the 3D Tiles 1.1 `tileset.json` and all its
relative GLBs. Keep them together. The transform locates the scene on Earth,
with each patch's modelled ground at zero for a flat map. Raised terrain
pauses this preview. Use the Blender export for original relative heights
and the documented CGVD2013 origin.

### Survey inspection and browser assistants

Choose **Data → Survey inspection** on a published analysis, or open a point cloud
or a regional index in [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/).
An index reports the whole region until you stream a block. The **Processing goal** selector gives
the same checks and steps as the optional WebMCP tools. No assistant is
required. The survey reports available point counts, complete class totals,
coordinate references, acquisition date and ground evidence. Missing fields
remain unknown. A thinned display cannot establish class proportions.

For a standalone COPC link, PGMaps inspects the first 64 KiB already read
by the viewer. It shows the LAS version, point format, point count and any
coordinate references it can read there. The file size stays unknown when
the server hides the total. Survey inspection makes no extra requests.

On browsers with WebMCP, `inspect_lidar_survey` takes no arguments and
`recommend_lidar_processing` takes one `goal` from `terrain`, `canopy`,
`buildings` or `streaming`. Both read existing metadata. Neither starts
processing, reads point records or sends a file. The published sample is
available on its analysis pages. Imported data requires **Allow WebMCP survey
inspection** for the current selection. Changing the selection or leaving
Import & data ends that permission. Paths, URLs, file names, WKT and coordinates
are excluded. A source SHA-256 can identify a known survey.

See [regional streaming and the Rust tools](research/lidar-storage.md#interactive-copc-exports)
for folder import, HTTPS requirements, verified COPC creation and comparisons
with the existing Rust terrain and tree implementations.

### Actual reference-engine executions

`geolibre-wasm==1.7.1` uses the GeoLibre/Whitebox WASI engine through Wasmtime.
`geolibre-runs.json` records exact arguments, input/output SHA-256 hashes,
exit codes, stdout and timings.

- `slope`: full 1 m DTM, degrees; Zevenbergen–Thorne gradient.
- `hillshade`: full DTM, azimuth 315°, altitude 45°, Z factor 1.
- `individual_tree_detection`: fixed 100×100 m forest ROI at UTM
  [512700,5971550,512800,5971650], 8,756 normalized 1 m surface samples.
  Search radii 2–4 m, minimum height 5 m, vegetation-class restriction disabled
  because the source has no vegetation labels. It returns 131 candidates,
  shown as a separate pink overlay. Its exported Z attribute is integer-valued.
  This is a method comparison on a derived surface, not full-cloud segmentation.
- `regularize_building_footprints`: candidate polygons, as described above.
- `individual_tree_segmentation`: attempted on the same ROI with grid
  acceleration. It fails with `failed building thread pool: Not supported
(os error 58)` in this WASI runtime, even with one thread requested. No output
  from it is displayed. The full-tile watershed regions are explicitly separate.

An exploratory full-surface GeoLibre tree-detection run was stopped after about
five minutes without output. The published reproducible run uses the bounded
ROI. The general ROI scope is recorded; a fresh run does not repeat that
unbounded attempt.

## Running and validation

For the standalone viewer, initialize the pinned toolkit and JSON URL submodules and run `npm ci --ignore-scripts` followed by `npm run ci:prepare` in a checkout with the build dependencies. The standalone entry uses the application's theme provider, toolkit stylesheet and MapLibre worker entry. Keep the exact `maplibre-gl` alias aligned with the root Vite configuration so the build emits the worker. Run `npm run lidar:preview:build` to create `dist-lidar-preview/`. The host must route tool URLs to its index and serve the analysis and point cloud under `/data/`. For a local copy of the published analysis, `npm run lidar:fetch-analysis` checks the deployment's checksums and replaces the local analysis directory.

A standalone smoke test can use a plain background style and the checksum-verified analysis files. Open `/dev/lidar/inventory/` and inspect `faib-watershed:7-25:52`. A 2 m, 0° section at offset zero should export 605 rows plus the header. In `/dev/lidar/canopy/`, open **Map**, select **Canopy height · chm**, inspect a supported cell, then open **Layers** and turn on **Treetops ≥4 m**. Check for a value in metres at 1 m resolution and successful requests for the MapLibre worker, canopy grid and treetop grid. The plain style avoids a dependency on third-party basemap availability during this check.

Create a Python environment and install `scripts/lidar/requirements.txt`, then:

```sh
python scripts/lidar/run.py --source /absolute/path/to/source.laz
python scripts/lidar/validate.py --analysis public/data/lidar-analysis/bc-093g086
python scripts/lidar/test_processing.py
python -m unittest discover -s scripts/lidar -p test_ground_confidence.py
python -m unittest discover -s scripts/lidar -p test_inventory_storage.py
npm run lidar:preview:build
```

Without `--source`, the runner downloads the supplied public Drive file and
verifies its checksum. Intermediate full-resolution arrays and LAS samples stay
in temporary working storage. Published output is ignored under
`public/data/lidar-analysis/`; generated binary artifacts are not committed.

The scientific unit checks use known sloping terrain under a synthetic roof,
a wide unsupported gap and an outside-footprint mask. Product readback checks
source count/hash, asset digests, vector counts, source-grid size/CRS, no-data
preservation, area accounting and actual successful reference-engine executions.
A complete local rerun reproduced the two full-tile candidate counts.

GitHub Actions independently caches EPT and analysis artifacts. An uncached
analysis run installs pinned dependencies and regenerates these products after
the application build. Every deployment validates cache hits too. The Site's
initial HTML/JS renders a loading/error state if its analysis is unavailable;
opening an application is not treated as proof of rendered points.

## Display and hosting

Overview images use a 3 m Web Mercator grid. Height readouts distinguish a
resampled overview from a 1 m source cell. Ground classes and support
distance are read from the 1 m UTM source grids. Crown colours identify
regions. Use the Species tool to inspect species estimates.

On the flat map, the published cloud and selected mesh use a local ground
origin when available and otherwise use the lowest elevation in the sheet.
On raised terrain they keep their own elevations. These display choices leave
the source data unchanged. The [3D Tiles pilot](#export-to-blender-and-preview-3d-tiles)
has a separate flat-map placement for each patch.

Buildings has a resizable sidebar on desktop and a bottom sheet on phones.
**Analyze** holds the model exports. **Map** controls the display. **Roofs**
shows height statistics, whole-patch plane diagnostics and a sampled
terrain and surface profile. **Data** contains terrain confidence, survey
inspection, previews and downloads. **Methods** explains the analysis.
See [building inspection](research/lidar-building-inspection.md) for measured
examples and reconstruction limits.

Open **Layers** to choose **Map**, **Satellite** or **None** and toggle
**3D terrain**. The shared map uses CARTO styles. Satellite adds Esri imagery.
See the [basemap review](research/lidar-basemap-review.md) for the study
area's imagery dates and coverage checks.

To compare and profile saved grids and returns outside PGMaps, see
_Grids and point clouds_ in [saving a map](map-html.md). The export for
each tool is defined in `src/pages/dev-lidar/carried.ts`.

The private Sites host uses the same compiled React entrypoint. Its small Worker
proxies the two private static tile bundles using server-only service credentials.
The analysis products are partitioned alongside the existing EPT files to stay
within Sites' 256 MiB archive input limit. No bypass token is sent to the browser.
This adapter does not change the PGMaps GitHub Pages production publication.

Each tool loads its analysis snapshots on demand and checks them against
the published product hashes. See [workflow methods and reproduction](research/lidar-building-inspection.md)
for canopy openings, 25 m and 50 m plots, proximity to roof patches,
Roofer LoD2.2 meshes and their classification limits.

### Browser checks

Put the processed survey in `public/data/lidar-analysis/bc-093g086/` and run
the following from the repository root.

```sh
npx playwright test tests/e2e/lidar-workflows.spec.ts tests/e2e/lidar-import.spec.ts tests/e2e/lidar-restoration.spec.ts --workers=1
```

These checks cover GLB and ZIP downloads, 3D Tiles, source cells, projection,
local files, simulated HTTPS range responses, a Rust WKT2 block, the phone
panel and the handoff to Whitebox. To include native assistant checks, set
`PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` to a Chromium executable with the WebMCP
DevTools domain. Set `PGMAPS_RESTORATION_LAZ` to the original study LAZ for
the optional full-sheet check. The [map movement checks](map-layer-loading.md#lidar-survey-layers)
use the development server. The private Sites adapter has separate access checks.

## Primary references

- GeoLibre reusable rendering: <https://github.com/opengeos/maplibre-gl-lidar>
- GeoLibre/Whitebox processing: <https://github.com/opengeos/geolibre-rust>
- RustGIS: <https://github.com/opengeos/RustGIS>
- Local maxima / crown segmentation context: <https://r-lidar.github.io/lidRbook/itd.html>
- Canopy-model context: <https://r-lidar.github.io/lidRbook/dsm.html>

The full-tile watershed implementation uses SciPy/scikit-image. It is not
labelled as `lidR::dalponte2016`, pit-free CHM, or the failed GeoLibre mean-shift
algorithm.

## Forestry structure lab

Analyze now includes original-return vertical layers, canopy texture and
opening-edge/interior screening on 924 source-grid plots. Compare high/low
plots, pin A/B fingerprints, inspect original 3D points and export a spatially
spread field-check shortlist. [Methods, findings, metric definitions and reruns](research/lidar-forestry-explorer.md)
describe the actual 82.6 million accepted returns and the evidence needed for
forest boundaries, inventory modelling and change detection. The workflow
selector keeps navigation compact, with legends visible below the map.

## Linked tree inspection and segmentation comparisons

The tree workflow keeps map and profile visible together, with top/3D views, thin slices, original-return picking, persistent comparisons, reversible point-group review/editing and native GeoLibre transects. The Methods tab compares twelve actual watershed/lidR/PointTree runs on three buffered plots with preserved unassigned returns and source-bound exports. See [the inspector guide](research/lidar-linked-tree-inspector.md) and [benchmark methods/results](research/lidar-segmentation-benchmarks.md).

The [earlier workspace checks](research/lidar-tool-workspaces.md) describe
the original six tools. `npm run lidar:inspector:browser` expects that layout,
the standalone build and a local EPT copy. Use the [current browser checks](#browser-checks)
for the survey and model workflows.

## Stand map

`/dev/lidar/stand/` is one map of tile 093G086. Canopy, Trees, Forestry, Species, Buildings and Transects are its views: **View** changes the side panel, and each view keeps the address it had as a page (`/dev/lidar/canopy/` and so on, `?view=` links included).

- **Layers** lists every layer the views draw, under the same groups in each view. A layer turned on there stays on when the view changes, so canopy gaps can lie over the species map. A view's own analysis comes on with the view, marked _This view_, and can be turned off in the list. A kept layer uses the settings last chosen in its own view.
- _Tree crowns_ is drawn as green outlines when it is kept under another view. In the Trees view each crown has its own colour.
- The orange squares are the 3D explorer's seven 50 m plots. Click an outline, or a plot under **Map → Open a plot in 3D**. The explorer's **Stand map** button returns to the same view, camera and layers. Opened any other way, it goes to the plot the explorer shows.

The code is `src/pages/dev-lidar/stand/`: `views.ts` (which pages are views), `modes.ts` (the list's rows and what a switch changes), `mapLayers.ts` (drawing the kept layers and the plots), `plots.ts` (the outlines and the way back) and `layerGroups.tsx` (the list). Selected building models stay in the Buildings view.

```bash
npm run lidar:fetch-analysis
npx playwright test tests/e2e/lidar-stand.spec.ts --workers=1
```

## Focused tool routes

Open [the LiDAR library](https://pgmaps.ahmadjalil.com/dev/lidar/) to switch tools.

- In [Buildings](https://pgmaps.ahmadjalil.com/dev/lidar/buildings/), choose **Analyze → 3D models** for GLBs and 3D Tiles or **Data** for ground classes and survey inspection.
- [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/) opens regional COPC indexes and offers optional WebMCP access for imported surveys.
- [Road restoration](https://pgmaps.ahmadjalil.com/dev/lidar/restoration/) maps ground classes from local classified LAS or LAZ files.
- [Terrain & watersheds](https://pgmaps.ahmadjalil.com/dev/lidar/terrain/) runs Whitebox on a DEM.
