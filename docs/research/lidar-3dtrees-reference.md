# Which 3Dtrees views can PGMaps support?

**PGMaps can display the measured points, grids and model results for the supplied surveys.** The [3D explorer](../../src/pages/dev-lidar/explorer/ExplorerWorkspace.tsx) includes seven BC inventory cores. The [optional review file](../../src/pages/dev-lidar/explorer/DATA.md) adds three forest surveys. Scanner paths, occlusion and fitted branches require separate inputs.

## What the evidence establishes

- **Original capture.** The supplied 3dtrees.earth archive records 2,200 requests and one document at `/map` (65). Zero-based entry numbers below refer to this capture only. It includes 1,383 HTTP 200 responses, 807 partial responses, seven HTTP 204 responses and three missing optional metadata files (467, 468, 479). Downloaded code establishes capabilities. Network records alone cannot establish clicks, screen contents or performance.
- **Later public viewer checks.** Separate signed-out checks covered [Revelstoke 3792 and 3793](lidar-dataset-entry.md) and [Nazko 3794](https://3dtrees.earth/datasets/3794). Native rasters, occupied-voxel counts and both models’ tile tables were decoded for all three. These products extend the evidence from the original archive. The original survey LAZ files were unavailable.
- **PGMaps scope.** At `73ba4128` with GeoToolkit `c0485d62`, PGMaps already had EPT streaming, file import, profiles and inventory tools. The table describes explorer components added since that baseline. Availability depends on the selected plot, attached products and file type. It does not certify feature parity in a deployed build.

The original map example was a 20,327,256-return UAV survey in BC Albers, EPSG 3005 (145, 426, 457). Both Revelstoke flights use NAD83 / UTM zone 11N, EPSG 26911. The [existing BC source](../lidar-viewer.md) has 84,608,005 returns, EPSG 3157 and no RGB. Keep these sources and their coordinate frames separate.

## From the reference to PGMaps

| Task                                 | Original reference evidence                                                                                                                        | PGMaps support and limits                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Find and open a survey               | 3,654 catalogue rows, 2,368 locations (85, 221) and 15 thumbnails (385–401). Filtering and 3D preview code (69, 80, 124, 133, 240).                | **Find plots** opens a [map](../../src/pages/dev-lidar/explorer/catalog/README.md) over the scene, with a list and a 3D preview of the selected plot.                                                                                                                                                                                                              |
| Inspect a cloud                      | Potree 2 metadata with 23 attributes (457, 469, 481), 575 octree and 229 hierarchy ranges. Viewer and Details code (442–444).                      | [Local Potree import](lidar-potree-converter.md) reads the root and optional complete levels from the first hierarchy chunk. [Field distributions](../../src/pages/dev-lidar/explorer/overview/fields/README.md) describe loaded rows before filtering and drawing limits.                                                                                         |
| Colour, isolate and compare          | Ramps, filters, picks and isolation (243, 444). Model fields and dictionaries (457, 465). Low-score shading in code (250, 444).                    | The [layer settings](../../src/pages/dev-lidar/explorer/LayerSettings.tsx) support per-field filters, isolation and optional dimming of ForestMamba scores ≤ 0.6. This display threshold leaves instance IDs and accepted-tree counts unchanged.                                                                                                                   |
| Navigate and measure                 | 60° field of view, depth shading, six axis views, north, touch, keyboard, fullscreen and a two-point ruler in code (240, 241, 444).                | The [Canopy view](../../src/pages/dev-lidar/explorer/viewState.ts) opens fresh 3792, 3793 and Nazko overviews in perspective. Axis views, voxels and surface columns use orthographic projection. Distance uses measured return coordinates.                                                                                                                       |
| Slice and edit                       | Transect and clipping code (109, 444). Boundary audit code inactive in the ordinary viewer (443–444).                                              | [Cross-section](../../src/pages/dev-lidar/explorer/section/README.md) links a plan, profile, picks and CSV. [Plot boundaries](../../src/pages/dev-lidar/explorer/boundaries/BoundaryView.tsx) supports local inclusion and exclusion edits, undo and GeoJSON. Edits do not rerun source processing.                                                                |
| Compare surfaces and volumes         | Terrain ranges (820, 821, 827), product list (308), voxel summary (480), two 25-tile layers (2169, 2170). Sheet picking and ordering code (444).   | **Raster** turns on native grids, [source voxels](../../src/pages/dev-lidar/explorer/columns/README.md) and [tile metrics](../../src/pages/dev-lidar/explorer/rasters/TileDetails.tsx) beside the points, and lists them apart from grids of the filtered returns. [Raster layers](../../src/pages/dev-lidar/explorer/rasters/README.md) stacks multiple products. |
| Place and share                      | Footprint (453), map styles (19, 39), 832 imagery tiles, 23 elevation tiles and imagery metadata (904, 1033–1040). Link and embed code (109, 444). | The location inset offers offline maps and optional online basemaps for public plots. The imagery date can differ from the survey. [View codes](../../src/pages/dev-lidar/explorer/overview/share/SharePanel.tsx) require access to the same data.                                                                                                                 |
| Check methods                        | Workflow illustrations (2193–2196), demonstration and citation code (2185, 2186, 2192).                                                            | [Processing steps](../../src/pages/dev-lidar/explorer/methods/README.md) follows one return across saved predictions. A workflow link cannot confirm the processing version or prediction accuracy.                                                                                                                                                                |
| Follow a scanner or inspect branches | Empty trajectory and RayCloudTools results (307, 309, 314, 464). Rendering and filtering code (444, 465).                                          | [Scanner path and occlusion](../../src/pages/dev-lidar/explorer/acquisition/README.md) and [tree models](../../src/pages/dev-lidar/explorer/structure/README.md) are layers of the scene. They accept local JSON and provide labelled synthetic examples.                                                                                                          |

The [catalogue preview](../../src/pages/dev-lidar/explorer/catalog/PlotPreview3D.tsx) samples registered plots on demand. The opening camera uses a nominal 60° vertical field of view at 1× zoom. PGMaps chooses its own framing, sample limits and shading. The archive cannot establish the original visitor’s camera or the availability of all catalogue data.

In the **Scanner path** layer, use **Visible paths** to compare several supplied trajectories on one time scale. Picking a sample activates its path for playback. Each path stays separate, and the user must verify that clocks agree. None of the three reviewed surveys supplied usable paths, pulse evidence, fitted cylinders or tree meshes.

## Native grids and occupied voxels

The terrain model (DTM) has 1 m cells. The surface (DSM), canopy height (CHM) and occupied-voxel products have 0.5 m cells. Survey Z was already normalized. Terrain describes residuals around zero. Absolute ground elevations cannot be recovered here.

| Survey |       DTM | DSM and CHM | Height bands | Occupied cubes | Included returns |
| ------ | --------: | ----------: | -----------: | -------------: | ---------------: |
| 3792   |   80 × 80 |   159 × 159 |           61 |        538,823 |       23,999,010 |
| 3793   |   80 × 80 |   159 × 159 |           55 |        284,843 |       35,839,882 |
| 3794   | 101 × 101 |   201 × 201 |           40 |        233,002 |       19,873,539 |

Each grid retains its native transform. At Revelstoke the grids share a northwest corner. At Nazko the half-metre grids start 0.5 m east of the DTM. The 20 m structural tiles have separate origins.

**Raster → About survey products** explains the available measurements. The terrain, surface and canopy shortcuts open flat sheets with points hidden. [Cell inspection](../../src/pages/dev-lidar/explorer/overlays/SheetInspection.tsx) reports the source value, dimensions and cell centre. Picks use zero search radius. NoData stays empty, and measured zeros remain selectable.

In **Voxels**, choose **Loaded returns** to aggregate the filtered sample or **Source · 0.5 m** for supplied counts. The source view supports cubes, centres, logarithmic colours, column profiles and CSV export. Overlaying the sampled points leaves counts unchanged.

Each occupied record came from a complete COPC node located by its hierarchy. All **1,056,668** unique cells matched the product summaries and included-return totals. The count matched LAS intensity, and the band matched user data. Each Z matched the containing DTM cell plus the band centre within 0.5 mm. The captures omitted the LASzip chunk tables and a per-cell validity raster. These checks verify the decoded cells only.

The original Nazko summary (480) matches the later product. Bands start at ground and exclude their upper edge. Negative heights are excluded from counts. Each Revelstoke product contains observations at 24,649 horizontal positions. Nazko contains 39,598 against 39,601 declared valid positions. A missing cube cannot establish visibility, absence of vegetation or occlusion. Keep unobserved coverage unknown.

## The 27 structural metrics

The two [structural tables](../../src/pages/dev-lidar/explorer/tileMetrics.ts) per survey pair ForestMamba (FM) and SegmentAnyTree (SAT) values at each 20 m square. The 16 vegetation, complexity and canopy fields agree within each pair. The remaining 11 depend on model screening.

| Group                 | Fields                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Vegetation height (6) | 90th percentile, mean, maximum, standard deviation, skewness and kurtosis                                                    |
| Vegetation volume (4) | Filled fraction, occupied and available voxel counts, upper height bound                                                     |
| Complexity (2)        | Vertical complexity index and box-counting dimension                                                                         |
| Canopy surface (4)    | Rumple index, gap fraction, height standard deviation and coefficient of variation                                           |
| Trees (11)            | Segment count, accepted tree count, then mean, maximum and Gini coefficient for height, crown area and occupied voxel volume |

| Survey | Tiles per model | FM segments → accepted | SAT segments → accepted | Filled vegetation voxels per table |
| ------ | --------------: | ---------------------: | ----------------------: | ---------------------------------: |
| 3792   |              16 |              844 → 804 |               679 → 665 |                          2,671,510 |
| 3793   |              16 |              433 → 402 |               433 → 415 |                          1,298,384 |
| 3794   |              25 |              911 → 845 |               794 → 769 |                            968,871 |

**Keep the counting units separate.** In 3793 the preview contains 432 distinct SAT instance IDs. Full processing reports 433 segments and accepts 415 trees. The Nazko preview contains 909 FM groups against 911 source segments and 845 accepted trees. IDs belong to one survey and model. Display colours repeat. The two models describe the same stand and their totals must stay separate.

A tile’s filled vegetation voxels use a different calculation from the half-metre point-count grid. Neither volume estimates merchantable timber. The perimeter flag marks 12 tiles per Revelstoke table and 16 per Nazko table. Reference code (444) separately marks less than 99.5% finite terrain support as partial. An edge flag alone cannot establish coverage.

## Sources and reuse

Credit Liam Irwin for [Revelstoke](https://doi.org/10.5281/zenodo.16413783) and Liam A.K. Irwin for [Nazko](https://doi.org/10.5281/zenodo.16413742) (234, 429). Link [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (236, 431) and describe sampling, coordinate handling, colour scaling and derived displays. Check separate terms for processed products, software, models and basemaps before redistribution. Keep the capture, private review data and third-party application code out of public builds.

Follow the [toolkit ownership guide](../toolkit-extraction.md). GeoToolkit supplies generic scales, spatial colour assignment, grids, selection and scene rendering. PGMaps owns survey adapters, field conventions, product checks, attribution and forest interpretation.
