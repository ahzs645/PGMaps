# Forestry road design workspace

The road designer opens in the interface you last used (Ribbon, Guided map, Engineering workbench or Dashboard), or the one a `?interface=` link names. With neither, it opens the Ribbon on the linked plan, profile and cross-section panels. Switch interface from **View** to keep the selected road, station and editing history. See [Workspace layouts](forestry-road-design/workspace-layouts.md) for the available controls and configuration.

`/dev/forestry/road-design` is the road-planning workspace in the forestry toolkit.
`/dev/forestry/roads` is its route alias. The layout follows the connected-view
pattern used by the water-temperature workspace: a plan, longitudinal profile,
cross-section, terrain preview, quantity/mass chart and station schedule operate
on the same selected alignment and chainage. This is preliminary planning and
geometric design, not a certified construction or cable-logging design system.

Before relying on a result, read the [limits and checks guides](forestry-road-design/README.md).
They cover terrain and point clouds, alignment and optimization, quantities and costs,
drainage, and exports, and say what each assumes and how problems show up.

**View → Map layers → Sentinel-2 imagery** draws Copernicus Sentinel-2 true colour, NDVI or the
NDVI change between two scenes under the plan, as evidence only: never a constraint, never a
route-search input, never proof of a road. See [Sentinel-2 imagery on the plan](forestry-road-design/sentinel-imagery.md)
for its sources, limits and the "first seen between" interval.

For preliminary stream classes, start with [the data checklist and worked examples](research/stream-planning/connected-drainage.md#what-we-have-and-what-a-new-road-needs).
See [stream screening before road selection](forestry-road-design/stream-screening.md) for input fields and limits.
The [printable guide](../src/pages/dev-streams/reports/Stream-screening-guide.pdf) is also in **Stream evidence → Reports and GIS**.

**Terrain → Access history** reconstructs dated block-to-road-to-crossing candidates
from explicit entrances, source records and physical events. It preserves reviewed
assertions in project files separately from present road reuse. See the
[worked example and BC data expansion plan](forestry-road-design/access-history.md).

The **Design → Plan road network** workflow adds browser-native multi-landing
network projection and raster utilities adapted from LandSciTech/roads. See the
[network planning guide](forestry-road-design/network-planning.md) and
[package compatibility inventory](forestry-road-design/roads-package-compatibility.md)
for its scenarios, four algorithms, source attribution and differences from R.

What is not built yet (curves that hold K, culverts that stay attached to a ditch,
construction rules over station ranges, editing any selected object the way a culvert is
edited, and adopting and designing a whole network with its shared roads and junctions) is
listed, with where each stops today, in
[design intent and networks: not built yet](forestry-road-design/design-intent-and-networks-follow-up-2026-11-20.md).

See the [reference matrix](forestry-road-reference-matrix.md) for the functional
comparison and completed checks, and the [workspace gallery](forestry-road-gallery.md)
for actual native-terrain views with their entered engineering assumptions.

## Reference-to-feature mapping

The implementation was informed by the user-supplied material below. PDF page
numbers are the actual PDF page index. The 2019 PDF has different printed slide
numbers. These are workflow references, not specifications for proprietary
RoadEng or Forsite algorithms. No copyrighted screenshots, slide decks or
vendor source code are included in this repository.

| Reference                                                                                                  | What it demonstrates                                                                                                                                | Implementation relationship                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `2026-01-21-FPBC-s-Innovation-Forest-Management.pdf`, p45                                                  | Roads/grades/crossings, skid trails, landings, timber profiles, streams; ArcPro and RoadEng examples                                                | Shared road plan/profile/section; editable geometry; context crossing review                                                                                                         |
| Same, p46                                                                                                  | DEM-sampled D-line with yarder/tailhold heights and offsets, deflection assumption                                                                  | Separate geometric D-line and terrain-clearance profile                                                                                                                              |
| Same, pp34–38                                                                                              | Point clouds, bare-earth DTM, hillshade/contours, slope/aspect, drainage/wetness                                                                    | Distinguish source terrain from visual layers and derived hydrology                                                                                                                  |
| Same, pp43–44; screenshot 9:42:01 PM                                                                       | Virtual cruising and individual-tree/species/volume summaries                                                                                       | These remain separate forestry inventory tools; a terrain DTM cannot supply those attributes                                                                                         |
| `Craig-Robinson-LiDARForestOpertations-FPICIF-2019_v22-compressed.pdf`, pp56–59 (printed slides 66, 68–70) | Slope tools, stream profiles, live road-pegging grades and lengths, completed route profile                                                         | Terrain/stream transects, horizontal editing, route/segment grade and distance, ground profile                                                                                       |
| Screenshot 9:41:19 PM                                                                                      | Connected Section/Profile/Plan, selected station, ditch/culvert annotation, template/material bands, mass haul                                      | Connected chainage, template/material bands, entered culvert geometry, cut/fill sections, material-aware mass and cost; geological layers and hydraulic capacity are not inferred    |
| Screenshots 9:46:12–9:46:45 PM                                                                             | Road, urban/rural and landing cross-section templates                                                                                               | Named reusable template library, independent left/right components, station assignments/transitions, four-condition previews, landing/turnout ranges                                 |
| Screenshots 9:48:17 and 9:48:24 PM                                                                         | Pegging layout: Section, Profile, Data and Plan with a shared cursor and grade annotation                                                           | Connected engineering workspace, plan edits and station navigation                                                                                                                   |
| `image(20261021-050719).png`                                                                               | Manual/optimized alternatives, material layers, mass-haul and cost breakdown                                                                        | Editable alternatives, bounded terrain-cost route assistance, supplied material horizons, deterministic haul allocation and detailed scenario costs; no proprietary/global optimizer |
| `Pasted text(20261021-051007).txt`, RoadEng “Forest Road Planning Basics” webinar transcript               | Crop/thin LiDAR; landing/D-line exploration; peg horizontal route; design vertical grade; widen by station; duplicate/spur; refine corridor terrain | Workflow ordering, separate horizontal/vertical controls, turnout/landing semantics and terrain provenance                                                                           |

The supplied RoadEng v11 resource-road tutorial (`V11_RoadEngResourceRoad - FINAL PDF.pdf`),
document version 20 February 2025, is an additional primary workflow reference.
Chapter 11 (pp89–98) demonstrates mass/haul reporting and pit inputs; chapter 13
(pp105–115) separates ground materials and stripping; chapters 14–16 (pp116–142)
cover named templates, station overrides and reporting; chapter 17 (pp143–147)
shows drainage-structure placement and section/profile inspection. This workspace
implements its own documented calculations below. Its deterministic allocation
uses its own bounded material-flow solver rather than Softree Optimal/OptiHaul.
Excavated stripping horizons and explicit pre-section site preparation are separate inputs;
the latter removes ground beneath fill and records replacement fill.

The transcript's example turnout reaches 6 m of extra width on the left from
stations 210 to 240 m, with transitions over 200–210 m and 240–250 m. In this
workspace's range convention that is a start of 200 m, end of 250 m and 10 m
taper. Its landing uses a left-only template
from approximately station 660 m to the road end. It explicitly distinguishes a
simple deflection picture from a cable tension/load calculation. It also
explains why preserving full point density in a road corridor can be useful
while thinning the surrounding visualization. Those examples are not mandatory
road-design criteria or universally appropriate LiDAR processing parameters.

## Architecture and ownership

- `src/pages/dev-forestry-roads/types.ts` and `engineeringTypes.ts` are the
  project/model contracts. Optional per-alignment engineering preserves older
  `pgmaps-road-project-v1` files without fabricating materials or structures.
- `engine.ts` contains deterministic geometry, profile, section, quantity,
  intersection and geometric cable calculations. It accepts any
  `ElevationSource`, and has no DOM or network dependency.
- `templates.ts` resolves station/side assignments and validates bounded
  engineering inputs. `engineering.ts` intersects material horizons with
  excavated sections, allocates supported haul movements, samples culverts and
  produces material-aware mass and itemized costs. Both are pure calculations;
  compiled road geometry is supplied by the engine rather than reconstructed
  from rendered map lines.
- `cableGeometry.ts` resolves support offsets and yarder/tailhold orientation
  consistently for the cable engine, map and exports.
- `terrain.ts` adapts the synthetic training terrain, published native 1 m
  LiDAR DTM, imported GeoTIFF and coarse regional DEM. It carries source
  resolution, horizontal CRS, vertical reference and checksum.
- `surfaceGrid.ts`, `designSurface.ts`, `hydrology.ts` and `drainageRun.ts` build the
  design surface and the drainage check. The designer and Urban studio’s Landform
  share depression filling and square-cell D8 routing through
  `@pgmaps/geo-toolkit/analysis/flow`. The designer keeps its tiled corridor,
  crossing checks and culvert sizing.
  `tinSurface.ts` triangulates ground points with breaklines.
  `pointCloud.ts` reads LAS/LAZ and classifies ground. All take terrain and
  projections as arguments and have no DOM or network access. `pointCloud.worker.ts` and
  `pointCloudClient.ts` run point clouds off the main thread.
- `routing.ts` provides deterministic, bounded terrain-cost A\* route
  assistance. Its inputs and returned geometry are separate from the designed
  vertical profile and earthwork-cost calculation. Optional project `routeSearch` settings are
  validated by `parseRouteSearchOptions`, retained in project/library saves, and include
  explicit clearance, stream-crossing, terrain-slope and reviewed-road proximity assumptions.
  See [Forester constraints and route comparisons](forestry-road-design/planning-constraints.md).
- `terrainDisplay.ts` makes bounded hillshade, slope, aspect, elevation and contour
  previews from the selected source; those display products never replace the
  terrain sampler used for calculations. Each picture is drawn the first time
  the plan shows it (`TerrainDisplay.image`), not all five for every terrain.
- `project.ts` and `engineeringProject.ts` validate versioned project files,
  portable template/material libraries and WGS84 line/polygon context. Outputs
  include projects, libraries, GeoJSON, station/engineering CSV and printable HTML.
- `profileOutputs.ts` derives D-line measurements and CSV/HTML outputs from the
  current calculated cable profile, and exports selected-section coordinates,
  levels and point codes. `sectionGeometry.ts` supplies the same semantic points
  to these exports and the linked views; neither reads rendered map elevations.
- `EngineeringControls.tsx` stages numeric template edits separately from saved
  definitions. Preview, Save and Discard are explicit operations; the host shares
  the resulting preview analysis across its connected views.
- `Charts.tsx` and `TerrainPreview.tsx` visualize the shared model. The selected
  station belongs to the host workspace; a chart does not maintain its own
  independent chainage. `chartScale.ts` picks the round axis ticks.
  `RoadPaneLayout.tsx` arranges the connected views for each layout.
- No new server, raw-LiDAR processing service or per-user virtual machine is
  required. Bounded point clouds are processed in a browser worker; heavy LiDAR
  processing remains in the existing `scripts/lidar/` pipeline.

## Terrain choices

Historical cutblocks, harvest ages, nearby-road candidates and physical road
deactivation evidence are covered in the [cutblock history guide](forestry-road-design/cutblock-history.md).
The **Terrain → Cutblocks & harvest history** panel keeps this evidence separate
from constraint areas and from road-tenure dates.

The **Projects** dialog includes a design and training scenario library: the native Prince George
LiDAR tile; regional Tabor Mountain, Kamloops, Vernon and Smithers maps; and offline hillside,
existing-road-reuse, local-gravel, connected full-cost access and harvest-history training scenes. `scenarios.ts` loads terrain and public
road/harvest context together, checks the sampled section corridor before opening, and retains
load-time source warnings in `RoadProject.scenario`. Each load starts a new editable project.
The regional draft screen tests bounded orientations/lengths and samples starting profile controls;
it does not establish a recommended route. The [terrain guide](forestry-road-design/terrain-and-point-clouds.md#the-scenario-library)
records provenance, limits and the distinction between a ground-coverage check and complete sections.

**Projects → Find BC cutblocks** adds bounded live search by opening, licence,
cutting permit, timber mark and block ID. A block with no RESULTS opening ID has no
study; **Design from this block** opens it, with nearby FTEN roads, as a design with no
road yet, framed on the block ([guide](forestry-road-design/bc-access-discovery.md#search-behavior-you-can-rely-on)).
**Check LiDAR** places each LidarBC flight over a result before, during or after its harvest, and
**LiDAR test blocks** lists 22 screened real blocks to test on ([guide](forestry-road-design/lidar-test-blocks.md)).
The scenario library also contains four
checked real-record studies. These open in persisted **Access investigation** mode:
the source map, block/road-record counts and evidence panel replace the engineering
dashboard. The internal compatibility alignment is neither drawn nor analysed;
**Start design** opens a design with no road, keeping that alignment hidden as
`designPlaceholderId` until a user adds a route from **Plan block access**, pegs, sketches
or loads the first road. A road record's
**Load as road** starts the design from that mapped road instead. Saved unedited legacy
opening-60677 starter projects migrate to this mode. See [BC discovery and actual case findings](forestry-road-design/bc-access-discovery.md).

**Load as road** (map card, Access history record or an empty design's list) turns a mapped
road into a road held as recorded: its formation follows the ground, its line is read-only, and
its build quantities are not compared. **Load mapped roads in view** loads every mapped road in the
plan's view at once, each in its own colour, for the road switcher. **Sketch** and **Extend** draw a road freehand and continue
it from an end. See [Mapped roads as roads, and sketched roads](forestry-road-design/mapped-roads-and-sketching.md).

### Offline training hillside

The optional training example (`?example=training`) is explicitly synthetic,
located near Prince George only for map context. Its analytical terrain needs
no network request; the basemap can still request map resources. A fresh normal
session loads the published real LiDAR terrain; saved projects restore their
own source. The analytic hillside has a slope, drainage depression and bounded
footprint. Both route alternatives, the synthetic stream/review area,
landing/turnout, D-line and design grades are example inputs. They are not
surveyed or optimized roads. A basemap underneath the example does not make
its terrain real. The synthetic function reports missing data outside its
recorded demonstration extent.

The initial vertical controls sample the terrain at a few stations to provide
an editable starting grade, then remain independent of subsequent plan and
terrain changes. This initialization is not an earthwork or safety optimizer.

### Published BC LiDAR

The real-data option reads the same published products as `/dev/lidar`:

- Base: <https://pgmaps.ahmadjalil.com/data/lidar-analysis/bc-093g086/>
- Terrain: `dtm-1m.tif`, native 1 m, EPSG:3157 (NAD83(CSRS) / UTM zone 10N).
- Vertical reference: CGVD2013 (CGG2013), EPSG:6647, metres.
- Source LAZ SHA-256:
  `f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf`.
- The loader checks the source hash in `summary.json`, reads the published
  terrain checksum from `checksums.json`, and delegates GeoTIFF SHA-256 and
  1 m north-up/CRS checks to `src/lib/lidar/sourceGrids.ts`.
- `loadTerrainMetadata()` reopens a saved remote project against its recorded
  terrain checksum. It does not quietly replace the saved terrain with a
  newly published product. A mismatch is an error requiring explicit review.
- The initial real-data line is a draft across the tile to make editing and
  viewing possible immediately. It is labelled as needing review; it is not
  an existing road, a field traverse or a recommended route.

The DTM methodology, ground-support limits, source audit and accuracy caveats
remain documented in [LiDAR viewer](lidar-viewer.md). The road model reads the
source DTM rather than the 3 m Web Mercator display/height grid or MapLibre's
LOD-dependent terrain. The pinned EPSG:3157 transformation is reused so samples
agree with the existing LiDAR analysis. Bilinear interpolation references cell
centres; any missing neighbour leaves the sample missing. Interpolation does
not add measured resolution or establish survey accuracy.

### Imported LAS and LAZ

"Import GeoTIFF, LAS, LAZ or RoadEng" accepts a LAS or LAZ point cloud of up to 1 GB. The page reads
the header and the SHA-256, then transfers the file (not a copy) to a worker
(`pointCloud.worker.ts`) that reads it, classifies ground when needed and grids it, so the page
stays responsive and only the grid comes back.

- **Reading.** `pointCloud.ts` decodes LAS in JavaScript and LAZ through `whitebox-wasm`
  (MIT OR Apache-2.0; 4.5 MB of WASM, fetched only for LAZ). Above 3 million points the
  cloud is thinned to one point per cell, preferring ground and then the lowest non-noise
  return, and the summary says so.
- **CRS.** The CRS comes from the GeoTIFF keys VLR or the OGC WKT VLR (EVLRs included).
  An uncompressed LAS without one stops at its header and asks for the EPSG code. For a LAZ
  without one, the worker takes the CRS from whitebox's `lidar_info` once the cloud is
  decoded, posts it to the page (`crs`) and waits; the page projects the breaklines into it,
  or asks for the code if there is still none, before the ground filter runs. A stated code
  applies only to files that carry none and is recorded as entered. The vertical datum comes
  from the entered field or, failing that, the header's vertical key; with neither, the
  import asks for it. Several LAS/LAZ tiles chosen together import as one surface.
- **Ground classification.**
  - "Use the file's; classify if none" (the default) runs the filter only when the cloud
    has no class 2 points. "Re-classify here" always runs it. "Use the file's only"
    never does.
  - The filter is WhiteboxTools' `lidar_ground_point_filter` from the 17.6 MB
    `whitebox-cli.wasm`, fetched only when classifying. It runs with a 2 m search radius,
    a 0.5 m height threshold and a 65° slope threshold. 65° rather than the tool's 45°
    keeps cut banks and 80–130 % BC hillsides as ground; 0.5 m rather than 1 m keeps shrub
    and slash returns out.
  - Clouds are classified in overlapping tiles of about 40,000 points, at about 55,000
    points a second, so a million points takes about 20 s. No tile is wider than 1,000 km
    (`MAX_TILE_SIDE_M`). Each tile is written to the filter as LAS at 0.001 m per axis,
    ten times coarser only on an axis spanning more than int32 holds (about 2,147 km). The
    filter's output must return every point within two coordinate steps of where it was
    sent, or the import fails naming the point. Noise (classes 7 and 18) keeps its class.
- **Surface.** The grid covers the ground (class 2) points only, so non-ground outliers do
  not enlarge it or coarsen its cell.
  - _Ground cell mean_ (`gridGroundPoints` in `lasSurface.ts`) averages ground points into
    cells of about 1 m, grown to stay within 4.19 million cells. A gap is filled only from
    at least three known neighbours, up to three cells in; anything wider stays missing.
  - _TIN with breaklines_ (`tinSurface.ts`) triangulates the ground points with
    `delaunator` and constrains breaklines with `@kninnug/constrainautor` (both ISC).
    Above 1.5 million points it first thins to the lowest point per 0.5 m cell.
    Breaklines come from a GeoJSON file of lines or polygon rings, added under the
    surface choice. Their z is the third coordinate, else a `z`, `Z`, `elevation`,
    `ELEVATION` or `elev` property,
    else draped on the point TIN. Crossing breaklines share a vertex; a segment that
    cannot be constrained is skipped and reported, never fatal. Triangles with an edge
    longer than eight cells stay missing, so a TIN never bridges a real data gap.
    Rasterizing reads each cell centre's height from its triangle's plane.
    `constrainautor` is pinned at 4.1.0 because `tinSurface.ts` replaces its internal flip
    set, which cut constraining 20,000 segments on a million points from 12 s to 1.4 s.
    Check that before upgrading it.

The grid then behaves exactly like an imported GeoTIFF, including checksum restoration.
The import summary gives ground and total points, thinning, classification time, the grid,
the breakline count, how many cells were left missing, and whether the CRS and datum came
from the file or were entered. It is kept in the terrain's preparation record and shown on
the terrain card after its notice has gone.

### Imported GeoTIFF

Import requires a north-up, single-band bare-earth elevation raster and a
user-entered vertical reference, asked for at import when the field is empty.
Preserve native cell values and no-data. Do
not treat a DSM/canopy-height surface as bare-earth ground. The application
cannot establish from pixel values alone that the submitted raster represents
bare earth; the source description matters.

Supported horizontal systems are WGS84 geographic, Web Mercator, BC Albers,
NAD83/WGS84 UTM zones 7–11, and NAD83(CSRS) / UTM 10N (EPSG:3157). Unsupported or
rotated grids and declared non-metre vertical/projected units are rejected.
Cell centres respect GeoTIFF PixelIsArea/PixelIsPoint metadata. The import
limits are 64 MB and 4,194,304 native cells; users must crop larger rasters
instead of receiving silently downsampled data.

An imported raster is embedded in the editable project JSON so it can be
reopened without a network request. Local raster projects use compact JSON to
avoid indentation multiplying raster file size. A SHA-256 records the original
GeoTIFF bytes; embedded values and geometry are validated on project import.
The stored checksum identifies the source file, not a newly created GeoTIFF.

When a new DEM does not overlap the active road, importing it fits the map to its
coverage instead of returning to unrelated old roads. **Fit terrain coverage** is
also available on the map; Map display settings contains **Fit selected road**.
The all-road Fit control remains available, and existing roads are retained.
Opening a saved project fits its active road when that road overlaps the terrain.

### Native 1 m detail areas and map relief

**Load 1 m DEM** prepares separate buffered boxes around imported blocks and roads, or the map view. It reads NRCan CanElevation native DTM windows, supports GeoTIFF ZIP downloads and optional nearby active FSR records. Map relief follows the viewport independently of calculation terrain. See [Detail DEM areas](forestry-road-design/detail-dem.md) for coverage, import behaviour and budgets.

### Regional DEM

Regional Terrarium terrain is a coarse screening fallback, not a LiDAR
substitute. The loader uses the existing DEM loader at zoom 12, limits a request
to 64 tiles, and preserves failed/missing tiles as no-data. The displayed
metres are tile sample spacing at the extent's latitude; original source
resolution may be coarser. Vertical datum and construction accuracy remain
unverified. A saved regional project does not embed the downloaded tile mosaic.
Restoring it re-fetches tiles for the alignments' current extent, which can differ from
the original request, and nothing checks the new tiles against the old ones.

The terrain-type label must accompany results. A failed terrain load does not
activate the requested source. The current source, or the explicitly labelled
synthetic startup example, remains visible with an error. Dismissing a failed
startup/restore error must not enable an autosave that overwrites the saved
project. Synthetic or regional ground must never appear under a LiDAR label.

## Terrain display and connected views

The plan's hillshade, elevation colours, slope/aspect colours and contours come from
the selected source, including an imported DEM. The plan currently samples a
preview grid with a maximum dimension of 192 cells; the display helper accepts
32–384. The aspect ratio determines the other dimension. Its displayed sampling
distance therefore varies with the source extent and is usually coarser than
the native 1 m LiDAR grid. Hillshade, slope and aspect are calculated from neighbouring
preview samples. Slope colours use **degrees**; road grades and route-search
grade limits use **percent**.

Aspect is the **downslope compass bearing**, clockwise from geographic north:
0°/360° north, 90° east, 180° south and 270° west. Its cyclic colour legend uses
the same east/north gradients as hillshade and slope, without additional terrain
queries. Flat terrain is neutral grey; missing centre or required neighbour
samples remain transparent. Context toggles hide actual loaded feature kinds in
the map only; they do not remove constraints from calculations or project data.

Contours start at a **1 m vertical interval**. Marching squares interpolates
the preview samples, resolves saddle cells and joins shared segment endpoints.
The display counts the required segments before creating geometry. If the
60,000-segment budget would be exceeded, the interval doubles to 2 m, 4 m and
so on until the layer fits. The returned interval appears in the plan overlay;
the code does not truncate a dense layer while continuing to call it “1 m”.
Every fifth contour interval is marked as an index contour in the layer data.

Contour interval, display sample spacing and native source resolution are
different quantities. A 1 m contour interval does not imply 1 m horizontal
display resolution, centimetre height accuracy or a surveyed surface. Missing
preview samples remain transparent, and contour cells with missing corners are
omitted. Display sampling can still miss small source features or gaps between
its samples. Calculated station elevations, sections and routing checks query
the native terrain adapter directly; they do not read a contour, rendered
image, 3D mesh or MapLibre terrain LOD.

The 3D view uses a lazily loaded **Three.js 0.188.0 / WebGL2** renderer, with the
existing canvas/SVG preview kept as a compatibility path. Its terrain, road,
structures, camera and picking share one local frame in the terrain's export CRS.
**Finished** and **Subgrade** select one exact `designSurface` TIN at a time, with
the same faces as the engineering surface export. Incomplete intervals stay open;
neither a better picture nor display gap infill completes those sections. The
chosen TIN's triangle footprint is clipped out of the sampled display ground so
original ground does not cover a designed cut. New ground-edge vertices retain
the sampled ground face's interpolated elevation; the analytical source is unchanged.

Natural ground uses indexed geometry with smooth normals; design faces keep their
breaklines. The display mesh uses fixed local coordinates and discrete spacing.
**Auto quality** allows 192 samples along the longer side, **High quality** 256,
and **Efficient** 128; spacing never goes below the terrain's stated source
resolution. Separate drawing-buffer budgets cap screen pixels and device pixel
ratio. Auto reduces those pixels while moving and sharpens 350 ms after the
camera stops. See [3D view: rendering, inspection and verification](forestry-road-design/3d-view.md)
for the architecture, controls and complete budgets.

Cells containing missing centreline or cross-section samples are classified as
unsupported even if their mesh corners have terrain.
**Fill gaps** is on by default for the 3D display: enclosed unsupported components
no wider or taller than 80 m receive estimated display patches. Missing preview
vertices are relaxed toward the mean of their four neighbours, bounded by the
measured surrounding terrain (at most 128 iterations). Measured vertices are never
changed. While patches are drawn, the Fill gaps button's tooltip says so;
turning Fill gaps off restores the source holes. Components touching a mesh edge
and larger unsupported areas stay open; the display does not extrapolate outside
coverage. Infill is never passed to the source sampler, analysis, quantities or
exports. Profile and section charts still hatch missing terrain intervals, and
the selected station still explains missing source coverage. Resolving those
analysis gaps requires a DEM with coverage there.
The simplified formation used when batters are hidden or the exact TIN is unavailable
can remain continuous wherever its elevations and widths are known. The selected
station still says when its ground is unverified. The hidden-batter path clips only
the visible formation's footprint, preserving ground beside it. Batters and ditch
geometry require supported calculated sections; infill never supplies them.
The accelerated scene caches up to 262,144 finite or missing terrain samples;
the sampler's default remains 65,536. Fixed-grid overlaps reuse those samples.

GPU depth testing handles visible road, terrain and structure surfaces. **X-ray
structures** exposes buried culverts; **Cutaway at selected station** clips the
display at that cross-section. Culverts use their calculated endpoint elevations
and entered dimensions/count; multiple-barrel spacing and arch outlines remain
schematic. **Orthophoto** uses an already imported, visible RGB background and
its own CRS, pixels, transparency and opacity. It fetches no new imagery.
Camera-only changes reuse GPU geometry and request a frame on demand; there is
no continuous animation loop while the view is still.

The canvas/SVG preview stays available until the first GPU frame, after a failed
or lost WebGL context, or when the footprint-clipping budget cannot be met. A
notice explains the fallback. This path keeps its existing simplified formation,
estimated ground, SVG selection and `terrainOcclusion.ts` software depth cover;
it is labelled as a simplified subgrade preview. GPU-only inspection controls are
disabled. **Whole road**, **Around station**, camera rotation, zoom, pan and
vertical exaggeration change presentation only.

The 3D camera works like the plan beside it: drag to pan, right-drag, Ctrl-drag or
Alt-drag to rotate and tilt, scroll or pinch to zoom toward the pointer, and
double-click to zoom in on a point (Shift-double-click zooms out). Arrow keys pan,
Shift+arrows rotate and tilt, +/− zoom and Home fits. Zoom, rotation and pan all
work around one focus point on the ground, held at the same place on screen
(`previewCamera.ts`), so a zoom or a turn never throws what you are looking at off
the pane. A press that moves less than 3 px is a click, so a click on the road still
selects its station while a drag that starts on the road pans. The fit uses the actual
coarse terrain and design vertices, avoiding empty corners of their enclosing box;
loading a finer patch does not change that fit. The toolbar holds
**Fit**, which resets the view, then zoom, a compass (click to turn north up), rotate
buttons and **Centre on selected station**. The scale
bar is measured at the focus, and perspective shortens distances beyond it.

Zoomed in past 2×, the ground around the focus is meshed again at finer spacing,
covering about twice the visible width and snapped to the coarse cells, and every
road station inside it is drawn by the simplified preview. The patch uses the
selected mesh budget and the same source-resolution floor. The camera fit, colour
range and median elevation keep the coarse mesh, so the finer patch never moves the view. Vertical
exaggeration defaults to **Auto**: the smallest of ×1, ×2 and ×4 that draws the
road's ground relief at least a tenth of its extent. Hill shading follows the drawn
exaggeration; slope colours always use true metres, and the legend says when
heights are exaggerated.

The Around station window spans 240 m around the selected station and recentres
when the station changes. Neither the mesh nor vertical exaggeration changes
profile elevations or quantities. Plan, profile,
section, mass curve and station schedule share the selected horizontal chainage.

## Workspace layout and readouts

The header holds the **view layout** picker (the shared `AppSelect` combobox): the
linked overview (plan | profile / detail) or the four-view plan · profile · section ·
data and pegging layouts ((plan / data) | (profile / detail)), plus two panes and map-only.
**Screen presets & panels** offers visual presets and checkboxes to restore closed
panels. Each panel has a close button; remaining views fill its space, and the last
visible panel cannot be closed. Picking a preset, from either control, always shows
that preset as defined and drops panel changes made in it earlier. While the panels differ
from the current preset the picker reads `<preset> · edited`, so the label cannot claim an
arrangement that is not on screen. Visibility is saved per layout under
`pgmaps-road-panels:<layout>` and copied into a named saved layout, which keeps its own
panels; to keep a changed arrangement, save it.
The tree keeps the same
shape in every layout, so switching layouts keeps the plan's map mounted.

Landings and turnouts have a compact list with **Manage landings & turnouts**
opening the shared settings dialog. Selecting a widening, template assignment,
ground horizon or haul site shares its station with the section and 3D views,
frames it on the map in rose, and marks its station range on the profile and
mass-haul charts. **Clear selection** removes that feature highlight; ordinary
station navigation remains available. Selections are temporary and scoped to
their road alternative. Peg measurement guidance opens from **About peg measurements**
on hover, keyboard focus or touch, and closes with Escape.

Loading and operation errors use dismissible notifications at the top of the
workspace. Progress remains until completion, without a timer. Dismissing it
does not cancel work or bring it back on the next progress update; **Show loading
notification** in the header restores it. Cancellable searches retain a separate
Cancel action in the notification. Completion removes progress, and failures
show an error notification. Dismissing an initial restore error does not enable
autosave; explicit source recovery is still required.

The plan has its own error boundary. If its map cannot start, including when the browser cannot
initialize WebGL 2, the plan pane states the reason and offers **Retry map**. The profile, section,
data and design controls remain mounted, with their current state. Retrying remounts only the plan
map; it does not reload the workspace or replace the project.

Every pane boundary is a `ResizableSplit` separator (`src/components/ui/resizable-split.tsx`):
drag it, or focus it and use the arrow keys (Shift for larger steps); double-click
restores the default. The controls sidebar and the connected views share one more
boundary. The plan map resizes and redraws on every frame of a drag, in the frame
it is presented, so its markers follow without a blank frame. Chart labels cannot
be selected by dragging.
The left-hand Road summary has the same separator on its right edge: drag or use
Left/Right (Shift for larger steps), and double-click to reset. Its width is saved
per interface under `pgmaps-road-summary:<interface>:width`; the top row and the
compact summary keep their automatic sizes.
Each layout stores its own sizes in `localStorage` under
`pgmaps-road-panes:<layout>:<split>` (`pgmaps-road-panes:sidebar` for the sidebar);
storage that refuses writes leaves the defaults in place. The workspace fills its
available height without page scrolling. Below 1280 px wide, or at most 620 px high,
Plan / Profile / Detail / Data tabs show one pane at a time; the map and other pane
components stay mounted, and returning to a larger window restores the saved split
layout. Road controls open over the views on these screens rather than pushing them
down. Forms and tables scroll inside their own panes.

At short desktop heights (up to 760 px), summary tiles become a compact horizontal
strip. Phones use a three-column, two-row summary with short labels and single-line
values, so every metric fits without sideways scrolling. Large quantities and costs
use compact display notation; full values remain in accessible text and the cost dialog.
The estimate's tile never stands alone: its note says what the total leaves out
("Leaves out: 120 m without complete sections · 3 culverts unpriced · haul not allocated"), and the
cost dialog prints the same line under its total (`costExclusions`, `costReadiness.ts`, read from the
rules behind Review's cost prompts). With nothing it can name, the note gives the cut and fill rates;
an empty line is not a statement that the estimate is complete.
Where a route search priced drainage, the tile is **Estimate with drainage**: the build plus the search's
allowance for modelled streams and low points (`planningCost`, `foundRoadSearch.ts`). Compare, the road
list, the cost dialog, Quantities and the reports give the same total. A culvert you place is priced in the
build, so it takes one site of its kind out of the allowance. Moving the line drops the allowance, and the
note then says drainage is no longer priced. A road added to a plan takes the estimate with it when every
section is complete, and the plan's **Roads** tab shows it.
Open and Save are icon-only on phones, retaining their accessible
names; desktop shows their text labels. The page navigation title is “Road design”.
Pane-header actions match the view dropdown's 32 px height, including in short
windows. Close and fullscreen controls stay square; on narrow panes the dropdown
can shrink so the adjacent actions remain fully visible.
Mobile omits the duplicate workspace heading, back link, action subtitle and terrain
badge beneath that navigation; the desktop heading row remains visible.
At 480 px high or less, **Show road summary** opens the numbers and cost action
on demand over the views, reserving that space for the plot by default.
The profile and detail panel headers carry a **Details below chart** toggle (`ChartHeader`,
`Charts.tsx`) that shows or hides the legend and readouts under the chart. The profile adds a
**Grade, curve, template & material bands** toggle beside it, which opens the engineering bands
directly under the plot, aligned to its stations, whether or not the details are shown. There is no
readouts-only view: a legend and station readout mean nothing without the chart they describe.
Until someone picks, a chart slot below 260 px shows the chart only and a taller one
shows both. The choice is kept per panel in this browser and holds when the detail view changes. The pane tabs respect the selected
screen preset and closed panels; resizing never changes the road or saved layout.
On phones, the cross-section's four adjustment buttons share one row with their
full accessible labels; the group captions and hover text beneath them are hidden.

“Save or manage layouts…” at the bottom of the layout picker saves the current arrangement
under a name. A saved layout (★) starts from the current pane sizes, then remembers its own
under `pgmaps-road-panes:saved-<id>:<split>`, and can be deleted from the same dialog. Saved
layouts stay on this device.

The station table can report every 20–500 m instead of every calculated station. It reports
the calculated station nearest each multiple, plus both ends, and sums cut and fill since the
previous row. A row whose road holds an interval with unknown earthwork reports the known part,
in amber, with a flag stating the metres it leaves out; a row is blank only when none of its
road is known. The Cum. tot. row is therefore the sum of the rows at every interval, and it
states the total length left out. The first row starts the table and sums nothing.

Besides cut and fill the table reports, per row and in the totals, **surfacing** (m³),
**stripping** (bank m³: the cut of materials marked as stripping, which is part of the cut
volume) and, once haul is allocated, **borrow** (compacted m³) and **waste** (bank m³). Borrow
is the fill an interval takes from off the road and waste the cut it sends off the road or
sidecasts, whether or not a site had room, so their totals are the haul summary's
(`calculateEngineering`). The table's CSV button downloads the reported rows at the chosen
interval with every column and a `total` row (`stationReportCsv`, `stationReport.ts`); the
Station CSV in Save carries the same four volumes for every calculated station. Its Columns
menu shows or hides each column, including optional mass, width and coordinate columns, and
remembers the choice. The covered estimate table shows the share of road length with complete
sections beside its total. Both figures update after edits.

The detail pane (section, 3D, grade, mass haul, stations, compare, D-line, pegs,
quantities, landing, drainage, swept path) is chosen from a combobox (accessible name **Road
detail view**) that stands in the pane's title, through `FullscreenPanel`'s `heading`: the picker's
value already names the view, so the title stays only as the pane's accessible name, a visually
hidden heading and the detached window's title. Pane actions such as Section CSV follow it in the
same row, so the pane spends no row on a tab strip. Section CSV drops to a download icon when
the pane is narrower than 34 rem: the panel is an inline-size container, so it follows the pane, not
the window. The section's Hold scale, Pin and Use this section for… are in its **Section view
options** popover in the same row. The hydrology tools (streams, ponding,
drain to point, watersheds) are the **Drainage** view. Engineering → Drainage, where culverts are
entered, links to it with **Drainage check: streams, ponds, catchments**, and the view links back
with **Culvert inputs**. The mass-haul view explains the term behind an (i).

The **Grade** view (`gradeDiagram.ts`, `GradeChart`; ribbon Road → Design criteria → **Grade along
road**) plots grade against chainage. The design grade is a step over the interval each station's
grade describes (`gradeSpanOf`), the interval the grade standard measures a pitch on, so its red
(over the standard) and amber (short pitch allowed) bands are `reviewGrades`' stations, the
Review's grade row. The ground grade is a chord between calculated stations at least
`GROUND_GRADE_CHORD_M` (12 m, the ground-trend window) apart, never interpolated between them: a
0.5 m interval beside an event station would otherwise read micro-relief as a steep pitch. A
chord over missing terrain is unknown and hatched, never zero. Dashed lines mark the sustained
limit each way (favourable and adverse once a loaded direction and adverse limit are set), and a
dotted amber line the short-pitch allowance where it is above them. With no profile designed the
road follows the ground and is judged on its grade between stations, as the Review does. On a
terrain profile it shows the ground grade and judges nothing.

The grade chart's options button (**Grade chart options**, in the pane header) turns on a **rolling
average** (`rollingGrade`, settings in `GradeAverageOptions.tsx`): the length-weighted mean grade
over a window centred on each interval, which over complete ground is the rise across the window
divided by its length. Its parameters are the line it averages (ground, design or both), the window
(`GRADE_AVERAGE_LIMITS`, 12–1,000 m, default 50 m, presets 25/50/100/200 m) and the minimum known
share of a window (default 50 %): below it the average is unknown, so a terrain gap is never smoothed
over. The window is cut to the road at its ends. The average is a display aid kept in this browser
(`pgmaps-road-grade-average`) and shared by every grade chart on the page; it never reaches the
project, the grade standard, the red stretches or the Review. Shift-click measuring on the grade chart
prints the same average ground slope and formation grade as on the profile (`averageSlopePercent`).

The profile pane's title is a picker too (accessible name **Road profile view**, `roadProfileViews`):
**Profile**, **Profile + grade**, where a grade strip under the profile takes the profile's zoom and
station and leaves its readouts to the profile, and **Grade** alone. In **Profile + grade** the two
charts share one station axis: the profile leaves out its labels and title (`hideXAxis`, a 6 px frame
bottom) and the strip's axis serves both, so their plots line up pixel for pixel. A Shift-click
measurement is one selection across both (`sharedMeasurement`): drawn on each plot, read out once,
on the profile, with its average ground slope and formation grade. The choice is kept in this
browser (`pgmaps-road-profile-view`).

Deleting a road shows the road beside it in the list, not the first one, and a notice in the
notification stack names the deleted road and the one now shown, with **Undo** (`roadLifecycle.ts`).
The header's Undo also restores it.

The plan keeps the road readable at every zoom (`planAnnotations.ts`). Station
labels are small, unboxed and placed beside the line on the right of travel, at the
smallest round interval (10, 20, 25, 50, 100 … 5,000 m) that keeps them at least
110 px apart on screen. Start and end are always labelled, so an overview shows a few
stations and zooming in adds more. Ticks cross the road at each labelled station, with
minor ticks at a fifth of the interval once they are 10 px apart. Curve callouts
(`C<n> R=<radius>`) appear on the left once the arc is 28 px long on screen. The
selected station, which follows the pointer along the road, always shows its full
readout (station · grade · ground Z) on the left of travel. The Labels checkbox hides
labels, ticks and callouts together.

A station typed into the station box is honoured exactly. Between two calculated stations
the section is evaluated at the typed chainage (`roadStationAt`, `stationAt.ts`, through
`createRoadStationSampler`), with the same terrain, template and reference rules as a
calculated one, and the plan marker, profile, section and readout all show that station.
A site, culvert or other item added "at the selected station" takes it. Such a station has
no interval volumes, and its mass ordinate is read off the line between its neighbours. It
carries the flags of the point itself (its section's, a radius below the minimum, an
avoidance area) and the reasons an incomplete section could not be completed, because the
engine builds it with the same `stationRecord` as a calculated station. The grade standard
is judged over runs of calculated stations, so it takes the grade flag, or the lack of one,
of the neighbour whose grade it has. A vertical-check message stays on the calculated
station it was raised at. A value outside the road is held to the nearer end and the box
says so. Pointing at a chart, the slider and the arrow keys still select calculated
stations.

The views follow each number as it is typed, and the text in the box is never rewritten
during the entry: it stays as typed until Enter or blur (`StationBox.tsx`). While an input
is invalid the typed station is evaluated on the road that is shown, the one with its last
valid inputs (`calculatedAlignment`, `useRoadWorkspace.ts`). A terrain profile has ground
at its calculated stations only, so there the views show the nearest one; once the entry
is finished the box takes that station and a note beside the slider says the nearest
calculated station is shown (`typedStationNote`). The same note appears on a road whose
section cannot be evaluated at the typed station.

Dense profiles stay readable. When PVIs fall under 44 px apart on screen (an optimized line,
or a long road zoomed out), the profile drops curve bands and labels, thins station callouts
to 30 px apart and shrinks the PVI handles. Zooming in brings them back. The mouse wheel or a
trackpad pinch zooms about the pointer's chainage, and a horizontal scroll or Shift+wheel
pans, without scrolling the page. The mass chart and bands follow the same range.

**Measure on a graph.** Shift-click two points, or hold Shift and drag across a span, on the
road/terrain profile, cross-section, mass-haul or D-line graph. A shaded span and dimension
line mark the selection; the floating readout gives its **horizontal distance** in metres and
the two stations (offsets in a section, distances on a D-line). This is the difference on the
distance axis, not a slope length or a length measured off the vertically exaggerated picture.
Elevation graphs also show **Avg ground slope**, with **Avg formation grade** on a road profile
and **Avg formation slope** on a cross-section. These are signed net elevation change divided
by horizontal distance. When ground and formation averages match to the displayed 0.1 %, they
share one **Avg slope** line; different or unknown readings retain their separate labels.
The averages can match even where the two lines differ between the selected endpoints.
Slopes are measured toward increasing station or offset, with endpoints interpolated from
the plotted samples (`chartSlope.ts`). They are distance-weighted net slopes, not averages of
sample grades or absolute slopes. A zero-length selection, missing endpoint or gap in that
line leaves its slope unknown (—); one unknown line does not hide the other's reading. The
mass-haul graph has a volume axis and reports distance only.
Zooming or changing vertical exaggeration keeps the reading. Shift-click again to start a new
measurement; **×** or Escape clears it. Measuring never moves the selected station or edits the
road. Changing the road clears its measurement; stepping to another section clears that
section's. The profile's PVI/tangent handles keep their editing gestures, **Use this section
for…** keeps its range picker, and an open D-line support editor keeps Shift-drag for no-support
sectors (close it to measure). `ChartMeasurement.tsx` owns the temporary selection and readout.

Click or drag the connected profile data bands to inspect stations in all linked views.
Mouse and touch gestures capture the pointer and keep the starting visible range fixed;
dragging outside the SVG continues inspection and clamps at that range's ends. Releasing
or cancelling leaves the last inspected station selected and ends the gesture. This only
changes the shared station, without editing PVIs, templates or other road data. Left/right
arrows still move by 10 m; Home and End select the full road's ends.

The profile's zoom and vertical-exaggeration controls sit in the profile panel's title
row, ahead of its toggles (`ChartHeader`'s controls slot), so the plot starts right under
the title; a profile outside a panel header floats them over its top-right corner
instead. Each control shows only while it can act, so the bar stays small in a
narrow pane: zoomed in, the visible station range and Fit join it, and pan arrows sit
on the plot's left and right edges for whichever direction has more road; at the full
road none of them show, because the axis already gives the range. The top-left carries a
slope-profile summary (length, elevation difference, maximum and minimum grade,
elevation range). Station ticks fall on round chainages with minor ticks, the
elevation axis is titled on the left, PVIs carry a leader and rotated station
callout, tangent grades are labelled along the drawn line, curves read
`VC <length> K=<k>`, and the selected station is labelled at the top of its cursor.

The section is labelled with its station above the centreline and `◂ L` / `R ▸`
in the top corners, and the axis reads “Offset (m) · looking up-station”. Under it,
a `ReadoutGrid` gives the section status block: L-Stn, centreline cut depth (Cut
Dp, ground minus formation; negative is fill), grade, ground and formation levels,
half-widths, crossfall, cut and fill batters, daylight offsets, cut and fill areas
and the template on each side. Each abbreviation has its full definition as a
hover title. Station, pegging and curve schedules use `EngineeringTable`: a
quantity and unit header, ruled columns, fixed decimals and a tinted selected
row that the station table keeps scrolled into view.

There is no footer or status row. The planning basis the footer used to state
(concept planning; the terrain's vertical reference; native DEM sampling with
missing ground left missing, or synthetic ground that is not survey data; earthworks
by average end areas; field and engineering review required for construction) is the
hover title of the terrain badge in the header, and is documented here and in
[Geometric quantities and coverage](#geometric-quantities-and-coverage). The
starting alignment on the published LiDAR tile is an editable example, not an
existing or optimized road; its name says “review required”. It was chosen from the DTM
(`loadLidarTerrain`) so that no no-data cell lies within 60 m of the centreline and the
ground grade over any 50 m stays under 8 %: about 930 m with every section complete. Only
a browser without a saved project gets it, or one replacing the training example. The header
line carries the open project's name (click to rename) beside the heading, and under it the save
state: the time of the browser save and whether a project file holds the same thing. Action
notices (exports, optimizer results, restores) take that line's place for eight seconds in a polite
live region instead of occupying a dismissible row; a notice longer than the line has an (i) that
shows all of it. A reopened session and a first visit's example each say so once in the
notification stack. See
[Autosave and restore](forestry-road-design/exports-and-project-files.md#autosave-and-restore).

## The sidebar

The sidebar states actions and current values; explanations sit behind (i) buttons. Each tab keeps
its panels mounted but hidden, and each folded section's row shows its live values, so a section can
be read without opening it (`RoadSection` with `summary`, `SidebarParts.tsx`). Keep to that when
adding to it: a number or a button belongs in the panel, a paragraph belongs in an `InfoTip`, and a
warning someone must see stays an `InlineAlert`.

- **Terrain:** the source and its three loads, then [streams, constraints and terrain
  profiles](forestry-road-design/streams-and-constraints.md). Cutblocks, reference layers, import
  options, terrain preparation, imagery, the field book and existing roads fold.
- **Design:** the road, then **Find the best route**. Everything hand-tuned folds below it, and tools
  that open elsewhere are tiles at the end.
- **Section:** the eight template numbers. Components and **Superelevation & widening** fold.
- **Engineering:** four input tabs. The aggregate source sits under Haul.
- **Review:** **Ready to review**, the checks a designer answers for on the active road, in three
  states: met, needs attention, not assessed. A check the workspace could not make is never shown as
  met. Each row states the result, the measured value and the limit it was judged on, and a row with
  something outstanding has an action that leads to what clears it. The rows that need attention
  lead, under a one-line verdict; **Not assessed** and **Met** fold to a line each that gives their
  count. The rules are `readiness.ts`; the report prints every row. The **Crossing register** lists mapped and modelled crossings once and
  says which are the same crossing. **Design standards** holds the job's limits, including the
  short-pitch grade allowance. See
  [Review checks, design standards and the crossing register](forestry-road-design/review-and-standards.md).
  The FPPR's road and crossing rules for the active road are Review → *Legal review*: [Legal review of a designed road](forestry-road-design/legal-review.md).
  Model flags, sampling, rates and D-lines fold.

## Editing the road path

Design → **Peg road** starts a new alignment: click the start, any middle guide points and the end,
then **Finish road**. **Inspect** selects roads and stations. **Edit points** shows draggable
numbered controls for the start, end and middle points. **Select start** and **Select end** in
Horizontal points also enter edit mode and reveal their numeric coordinates. In edit mode,
Delete (or Backspace) removes the selected point, as **Remove selected point** does, unless the
keys are being typed into a field or a dialog; a road keeps at least two points.

A profile's PVIs are stored by station, so a plan edit leaves the grade line where it was and
puts different ground under it. Moving or removing a point on a road with PVIs says so in the
header notice (`profileKeptNotice`, `horizontalTools.ts`).

In edit mode, drag a **+** off the road to bend it there: the road is drawn through the handle as a
circular arc, and letting go adds the middle control that arc belongs to, beyond the handle, with the
radius its legs carry (`bendArc.ts`; [Bending a leg into an arc](forestry-road-design/plan-edit-limits.md#bending-a-leg-into-an-arc)).
The selected point's round violet handle, inside its curve, changes that curve's radius by dragging. A click adds nothing, so a point always changes the road; Enter on a focused **+** adds one at
the segment's middle for keyboard use. Handles show only where a segment has 48 px on screen, so zoom in to bend a
short one. **Remove straight points** under Horizontal points clears points that do not turn the road. Then drag it
to shape the pathway. The + sits on the control leg; changing controls can alter fitted curves,
so inspect the curve warnings afterwards. The map previews the drag; releasing it updates the
profile, sections and quantities and records one Undo action. Click **Duplicate road** before
editing to keep the original path as an alternative, then switch paths with **Active road**.
A corridor optimizer's middle guide points shape its search corridor; they are not mandatory
waypoints. Manually edited control points remain part of the saved alignment.

## Map notes and cutblock details

The plan's **Map notes** button opens a notes bar with four tools: **Pen** (drag to draw; the map
stops panning while it is in hand), **Pin**, **Line** (click points, double-click or Enter to finish,
optional arrowhead) and **Area** (click corners, double-click or Enter). Escape drops the tool,
Backspace removes the last point. Each finished note opens a card on the map for its text, colour,
arrow and deletion, and shows a length or area. Text appears as a label on the plan.

Notes are `project.notes` (`mapNotes.ts`): their own collection, validated on load, saved with the
project file and exported alone as **Map notes** GeoJSON from Save & export. No calculation,
fingerprint or route search reads them, so a note never stales a result. A note edit is an
ordinary project edit, so Undo takes it back. Pen strokes are thinned (Ramer–Douglas–Peucker at
about 1.5 screen pixels) before they are stored. The eye button in the bar, or **Map notes** in map
settings, hides every note; the choice is kept in this browser.

Clicking a cutblock on the plan opens a card there (`CutblockCard.tsx`) with its footprint area
and perimeter measured on the sphere, the harvest-age summary, harvest years, opening ID and
source. When the source records its own area and it differs from the footprint by more than 5%,
both show. **Full history & nearby roads** opens the sidebar's cutblock history, which used to open
straight away.

An existing road works the same way. Clicking one on the plan highlights it (pink, the review
highlight) and opens `ExistingRoadCard.tsx` with its length, tenure status, deactivation, record and
whether route reuse is on; **Review road** opens it in Terrain → Existing roads & reuse. Picking a road
in that panel's **Review existing road** list highlights it on the plan without moving the camera;
the locate button beside the list brings the plan to it. The panel's evidence block is the road's
condition followed by label/value rows. The cutblock history's **Nearby roads** list holds only
distance and status and opens each road in that same panel, which owns the road's record.

## Geometry and calculations

### Horizontal alignment and chainage

Horizontal controls are WGS84 longitude/latitude. A local spherical
azimuthal-equidistant metric frame supplies plan geometry. Chainage represents
horizontal distance, not slope length.
Interior PIs may carry circular-curve radii. Tangents and circular fillets are
used where they fit. A radius that cannot fit its neighbouring tangents or
would overlap an adjacent curve leaves a sharp PI and an explicit warning;
the model must not silently adjust the requested radius. The selected point's
radius field takes 0–10,000 m (`MAX_HORIZONTAL_RADIUS_M`); a value outside that is
held to the range and the note under the field says so. When the radius is not
fitted, the same note gives the tangent it needs, the leg (or the neighbouring
curve) that is short, the largest radius that fits as the neighbours stand, and
the remedies: shorten this curve, shorten a neighbour, or move the points
(`horizontalCurveFits`, `engine.ts`; `curveFit.ts`).

Station positions and arc lengths use the fitted geometry. Curved pieces are
also represented by chords no longer than 5 m and no wider than 2 degrees of
arc for exported centreline display and context-intersection searches. Those
intersection stations are geometric approximations at that chord tolerance.
The selected-road map can additionally join adjacent analysis stations for
grade colouring; its drawn chords are not a replacement for the curve model.
Clothoids use their actual integrated positions with the same 5 m / 2 degree
maximum step criteria, rather than a single chord between their endpoints.
`horizontalCurveSummary()` lists only fitted arcs. Its existing start/end/length
fields describe the circular portion; fullStart/fullEnd/fullLength include the
adjacent spirals. It also supplies direction, full/circular deflection and spiral
lengths. A rejected requested radius must not appear as a fitted curve in the
schedule. `planAnnotations.ts` shares BC/EC or TS/SC/CS/ST event stations between
the map, curve schedule and profile band.

An imported road line keeps the input vertices and initially assigns zero radii.
A third coordinate is not taken as a ground observation or invented vertical
grade. A file in a CRS the workspace knows is reprojected to WGS84; one it does
not know is refused instead of being treated as longitude/latitude.

### Vertical alignment

Independent PVIs contain station, formation-centre elevation and optional
vertical-curve length. Tangent grade is 100 times elevation change divided by
horizontal station difference. Interior vertical curves are parabolic where
they fit. Overlapping/unfit curves retain the tangents and report the issue.
`verticalCurveSummary()` reports each requested curve with a validity flag,
incoming/outgoing grades in percent, and K in metres per percentage point of
grade change. Zero grade change has no finite K. A requested curve that fails
the fit/overlap checks is annotated as unfitted, with the reason and the tangent
left on each side. The PVI list in the sidebar states under that PVI the half
length it needs, what is available and toward which PVI, the longest curve that
fits, and the same remedies (`verticalFitNote`, `curveFit.ts`).
A PVI beyond the shortened route end remains visible as a warning; the model
does not silently discard a previously entered design control.

One PVI defines a constant elevation. With two or more PVIs, the first and last
tangent grades extend outside the control-station range, so endpoint controls
should be checked after a route is lengthened or shortened. Horizontal edits
do not silently move the vertical controls or refit their elevations to ground.

A road with no vertical controls explicitly uses terrain-following formation.
That behaviour is called out in the results; it must not be described as a
completed designed grade. Separate `profiles` in the project represent ground
transects/stream profiles. They are not added to the engineering-alignment list,
and their GeoJSON role is `terrain-profile`.

### Cross-sections, template libraries and widening

Cross-section offsets are negative to the left and positive to the right when
looking along increasing chainage. The section is drawn the same way, as road
sections conventionally are: viewed looking up-station, the road's left on the
left of the plot. The engine samples ground at `bearing + 90°` × offset, the plan
draws left half-widths and daylight at `bearing − 90°`, and each template's left
components and `side: 'left'` assignments resolve onto the negative offsets, so
left and right agree across plan, section, templates, bands and tables. The
`cross-section orientation` tests in `engine.test.ts` pin this for eastbound,
westbound and northbound roads against ground built from the travel direction
alone; the same check against the published LiDAR tile put the plan's left and
the section's negative offset within one section sample (0.15 m) of each other at
every probed station.
Formation-centre elevations are subgrade
levels. Positive crossfall falls away from the centreline; a negative side
crossfall rises away from it. Each side can independently override crossfall,
cut/fill H:V batters, ditch width/depth and surfacing depth. Omitted side values
inherit the symmetric template setting. The V-ditch is added only on a cut
side. Daylight is solved against the supplied terrain source; missing terrain
or unresolved daylight within the section width prevents a complete section.
The station flag says which: a batter still above or below the ground where the
reach ends is `beyondReachFlag` ("batter runs past the N m section reach"), and
the plan draws it in red out to the reach rather than dropping the envelope;
terrain that runs out first keeps "extend section or check terrain".

Each alignment may store named template definitions and station-range
assignments. An assignment applies to the left, right or both sides. It can
step directly to the assigned template or interpolate every numeric component
from the base section over an entered transition distance inside each end of
the range. Transition length cannot exceed half the range. A transition returns
to the base section at the range end; it is not an automatic interpolation into
the next named template. Same-side ranges cannot overlap. Independent left and
right ranges, and ranges that touch at an endpoint, are allowed. A touching
boundary uses the assignment that starts there.

Assignment endpoints and transition breakpoints become calculation stations.
A step also receives a nearby station on the opposite side of the discontinuity,
so a short assigned section is not spread across an ordinary station interval.
The profile's template bands and the selected section use these resolved
values. Named templates have four synthetic condition previews that use the
same section engine: cut, fill, and ground rising toward either side. Those
previews do not change the project terrain or its quantities.

Numeric library edits remain an unsaved candidate until **Save template**.
**Preview at station** evaluates that candidate against the active terrain and
temporarily supplies its analysis to the linked views. **Discard changes** restores
the saved definition and closes the candidate preview. Closing a preview alone
does not persist the candidate. Assignments and library exports use saved
definitions; selecting or previewing a candidate is not an assignment.

The portable `pgmaps-road-library-v1` JSON format stores template and material
definitions. Merge preserves existing definitions/assignments and gives imported
colliding IDs distinct names. Replace swaps the definitions and clears their
station assignments/horizons. Presets are editable starting dimensions, not a
road-class standard or an inferred site-specific design.

A template ditch may have a **bottom width**. Zero is the original V ditch; any value up to
the ditch width gives a trapezoidal (U) or box ditch with side slopes over the remaining
width. The bottom width can be set per side, like the other components.

**Template components** (Template tab) shows the base section as RoadEng's editor does: a
tree per side of a resource lane (width, crossfall, surfacing), a conditional standard
ditch (built only where the hinge is below ground; top width, depth, bottom width) and a
standard cut/fill slope. Each component has its rule and its properties, and a to-scale
sketch highlights the selected one. A side value overrides the symmetric base; "Use base
value" clears it. The tree is an editor over these fixed components, not a way to add new
component types.

**Design speed** (Section → Superelevation & widening → Design speed) turns on curve rules:

- Superelevation e = V²/(127 R) − f, held between the normal crown and the entered maximum,
  or (Superelevation from → Lookup table) a RoadEng-style table by radius and design speed,
  or (Superelevation from → Side friction) RoadEng's side friction method,
  e = e max · V²/(9.81 R) / (e max + f max).
  The section rotates about the centreline, so the inside falls by e and the outside rises
  by e. Each curve can have its own speed, e max, e and runoff: choose it in the curve table.
- Inside **widening** L²/(2R) for a vehicle of length L.
- Both run in linearly over the runoff length before each curve and out after it, unless a
  share of the runoff is set inside the curve or a tangent runout is on (a road read from
  RoadEng has both, as RoadEng applies them). On a spiralled curve they run in over the longer
  of the runoff and the spiral, ending at the SC (see [Spirals](#spirals)).

The widening counts in widths, sections, clearing and surfacing. These are entered planning
rules, not a BC road-class standard.

A culvert can **dip** the inlet-side (left) ditch. Near the culvert, the ditch is deepened so
that its bottom falls at the entered grade to the inlet invert, to at most 4 m below the
ditch hinge in total (`MAX_DITCH_DIP_DEPTH`). It needs a known inlet invert.

Landing and turnout ranges add width after the station template resolves.
Start and End are the outer ends of a range, so its tapers lie inside them and the
whole extra width runs from Start + entry taper to End − exit taper; the form states
that full-width range. The entry and exit tapers together cannot be longer than the
range. A typed taper that would be is held to the room the other taper leaves, and
the form says what it was held to and why (`limitedTaper`, `wideningEntry.ts`); an
unset end follows the shared Taper, at most half the range. Duplicate asks for the
copy's start station and refuses one that would run off the road.
Their extra width tapers in/out; overlapping width overrides use the maximum
extra width per side rather than stacking widths. Added landing width is
unsurfaced; added turnout width uses that side's resolved surface depth. The
resolved road width retains its own surface depth. A wide landing template is
therefore different from an unsurfaced extra-width override: the template
replaces the selected side's base dimensions and can set its surfacing to zero.
There is no separate graded 3D landing-pad model or arbitrary component-expression
language.

### Geometric quantities and coverage

Cut/fill section areas integrate the difference between terrain and formation,
splitting intervals that cross between cut and fill. Earthwork volumes use
average end areas at the actual horizontal station separation. Surface volume
is additional material above formation; it does not lower subgrade. The
surfacing calculation integrates horizontal width times entered vertical
thickness on each side. A midpoint Simpson evaluation preserves the quadratic
product when width and depth both transition linearly.

Only intervals bounded by complete sections enter earthwork, surfacing and
clearing subtotals. Clearing is the sampled daylight-to-daylight footprint with
no assumed extra buffer. Coverage is supported interval length divided by route
length. Adding stations can discover gaps or unresolved batters that a coarser
run missed; more stations do not guarantee a larger supported quantity.

No quantity is invented for a missing interval: its cut, fill, surfacing and
clearing stay unknown, are left out of every total, and its stations are flagged.
A gap in the terrain data is not a gap in the road, though. The cumulative mass
ordinate is the known earthwork so far, so it holds its value across a missing
interval and carries on after it. The mass-haul diagram draws the line through
the interval, hatches it, and labels the end balance with the road length it
excludes. A numerical calculation error returns an unavailable analysis with an explicit
message, not a plausible complete road with zero quantities.

### Ground horizons and excavated materials

Ground materials contain an entered excavation rate in CAD/bank m³, reusable
fraction, and conversion factor in compacted m³ per reusable bank m³. Station
ranges assign those materials between vertical depths below original ground.
A null bottom depth extends the material below the entered finite horizons.
Where two horizons overlap in both station and depth, the later one in the list
replaces the earlier one over the overlap (`resolveHorizons` in
`groundHorizons.ts`), so a whole-road layer can be entered first and a local
range after it; no depth is ever counted twice. The editor names the horizons a
later one replaces, and the calculation and the project file follow the same
rule: neither refuses an overlap. **Add material horizon** adds the next metre
down over the whole road (`nextHorizon`); under an open-ended horizon it starts
a metre below that horizon's top and replaces it there. Horizon endpoints become
calculation stations. The approach-side horizon applies at the road endpoint.
These layers are user-entered assumptions or observations: the bare-earth DTM
does not identify rock, soil, organic depth or suitability.

For each complete section, layer area is the exact clipped integral of
`max(ground − formation − top depth, 0)` minus the corresponding bottom-depth
integral. This includes the intersected portions of cut batters and ditches;
it does not classify an entire footprint with a uniform rectangular depth.
Layer interval volumes use the same average-end-area method as total excavation.
Their sum, including explicit **unclassified excavation**, equals total bank cut.
Unclassified excavation uses the road's default cut rate, reusable fraction 1,
and the road's reusable-cut conversion factor. Missing sections retain null
layer areas and interval volumes, rather than zero.

For each classified interval:

- Usable compacted cut = bank cut × reusable fraction × compaction factor.
- Unusable bank cut = bank cut × (1 − reusable fraction).
- Material excavation cost = bank cut × its entered excavation rate.

A material marked as excavated stripping must have reusable fraction zero.
Its intersected cut quantity and excavation cost are reported separately, and
it is excluded from reusable mass. A stripping horizon alone is **cut-only classification**.
Explicit `sitePreparation` ranges remove ground before section construction, including
beneath fill, with separate stripping quantities and replacement fill. Inside/outside
offsets bound that preparation footprint. Original and prepared ground remain separate
in views and exports; ordinary unclassified cut is never relabelled as stripping.
See [section assemblies and site preparation](forestry-road-design/section-assemblies.md).

A material can be marked **rock** (`GroundMaterial.rock`). The top of its shallowest horizon is the
top of rock, drawn on the section. A template's optional `rockCut` (and `leftRockCut` /
`rightRockCut`) gives the batter in rock, a ledge where the cut batter rises out of rock, a blasting
level below the subgrade that falls to the ditch and rises at a drainage fall to the rock face, and a
shallow-rock depth (`rockExcavation.ts`). Quantities then split common excavation, rock cut, shallow
rock and overbreak, priced at the material's excavation, shallow-rock and overbreak rates; the
overbreak is refilled in place, so only its swell reaches the mass. A stripping range can remove
ground to the top of a named material instead of a fixed depth. Every one of these is optional and
off by default. See [rock excavation](forestry-road-design/rock-excavation.md).

Material-aware cumulative mass is usable compacted cut minus compacted fill.
The reported covered balance applies the same expression to supported subtotals.
When no engineering definitions are present, this reduces to the original
`cut volume × reusable-cut conversion factor − fill volume` calculation.

### Haul, borrow and waste scenarios

The [gravel and aggregate source guide](forestry-road-design/gravel-sources.md)
documents the optional surfacing supply scenario, BC pit candidate lookup and
site enable/disable controls. Surfacing supply prices acquisition, processing,
loading, entered one-way haul and placement separately; finite capacity leaves
the rest at the base surfacing rate. The total-cost vertical optimizer scores
these entered costs. Horizontal route/corridor search does not choose a pit or
solve delivery routes. Borrow/waste sites optionally use delivered batch cost
instead of nearest-site order; each batch is re-ranked after capacity is used.

Haul allocation is disabled by default. Legacy nearest-source mode remains a deterministic
allocation scenario rather than an economic optimum. Optional economic mode solves a bounded
mixed-integer material-flow model with quality/exact-material requirements, fixed site opening
costs, shared capacities, construction-direction ranges and sidecast limits. Infeasible or
unfinished prescriptions do not become complete estimates. See
[material allocation](forestry-road-design/material-allocation.md) for conservation,
pricing and solver budgets. In legacy nearest-source mode, fill intervals are visited in
chainage order and draw from the nearest remaining reusable cut anywhere on the
road. Material conversion factors are retained for every movement.

Both modes treat the road as one continuous haul route. An interval with unknown
earthwork supplies and demands nothing, and material is hauled past it at its
full chainage distance, so cut beyond a terrain or daylight gap can reach fill or
a site before it. A site beside or inside such an interval is used like any
other; a site beyond the road end is not on the road and is never used. Only a
construction-direction range the user enters (forward, backward or blocked)
stops a movement. Nearest-source order can still strand cut and produce both
borrow and waste on a road whose net balance looks favourable; it never does so
because of a gap in the data.

Engineering → Haul keeps the allocation enable control visible. Enabling it
opens **Haul & cost settings**, which groups rates, distances and borrow/waste
sites in the same dialog frame as widening settings. The settings button also
opens it later without changing the allocation switch. Edits apply immediately;
Done closes the dialog. Selecting a site closes it and locates that road station.

Each movement is priced by `haulUnitCost`:

- free haul (up to the free-haul distance) at the free-haul rate over its whole distance;
- overhaul (up to the overhaul limit) and endhaul (beyond it) at their own $/(m³·km), counted
  only beyond the free-haul distance;
- every class adds its own loading $/m³.

This is RoadEng's piecewise haul-cost curve, and the estimate dialog draws it. Projects saved
before these rates existed read them as zero, which keeps free haul free.

Remaining fill demand is compacted-volume borrow. Remaining reusable cut and
all nonreusable material become bank-volume waste. Available sites are considered
in order of road-chainage distance plus the entered access distance, subject to
their capacities. Borrow capacity and supply rate use compacted m³; waste
capacity and disposal rate use bank m³. A site's fixed preparation cost is
charged once when it is used. These are entered access distances and capacities,
not a surveyed access route, geometric pit-volume calculation, environmental
approval, material compatibility test or construction schedule.

The movement classes use entered free-haul and overhaul distance limits.
Distances at or below the free-haul limit incur no overhaul or end-haul cost (the free-haul
and loading rates still apply when they are not zero);
those up to the overhaul limit use the overhaul rate; greater distances use
the end-haul rate. For either paid class:

`haul CAD = transported m³ × max(0, distance − free-haul distance) / 1000 × selected CAD/(m³·km)`.

The selected rate applies to all distance beyond free haul, not to a second
increment beyond the overhaul threshold. Borrow/cut-to-fill movement volume is
compacted m³; waste movement volume is bank m³. The result stores their volume
and m³·km summaries separately. Bank-waste work must not be added to a compacted
haul-work statistic without an explicit conversion basis.

The mass-haul diagram shows the allocation on the curve (`massHaul.ts`). A dashed line is
the balance after borrow and waste. At each site's road station it steps up by the
compacted volume borrowed there, or down by the reusable cut wasted there, converted to
the compacted m³ the curve is drawn in. Unusable cut was never in the curve, so wasting
it moves nothing. The line ends on zero when every surplus and deficit found a site;
otherwise it ends on what is unallocated, and the end-balance line says how much. Each
site is marked and labelled at its station and listed under the chart. Bars at the foot
of the plot mark the road each haul class moves material over, and the legend gives each
class its distance range and its compacted and bank volumes. Above zero the net haul
runs up-station; below zero, down-station.

Unallocated borrow/waste is reported when no reachable site capacity remains.
Its default supply/disposal unit rate is included in the scenario subtotal, but
its unknown haul distance, haul work and haul cost are excluded. The haul and
engineering results remain incomplete. Nothing silently creates an unlimited
pit, a zero-distance disposal site or a quantity for missing terrain.

### Culvert inventory, geometry and cover

Culverts are explicit station-based structures, with an optional associated
stream-feature ID or a cross-drain purpose. Association records the user's
chosen crossing; it does not choose hydraulic capacity or retarget the station
when the road later changes. If the associated feature has no current road
intersection, or its nearest intersection is more than 1 m from the entered
culvert station, the structure and engineering results remain incomplete with
an association-review warning. Existing geometry, cover and cost calculations
remain available at the entered station. Multiple intersections are compared
by distance to that station; an unrelated feature cannot satisfy the association.
Entered horizontal span, diameter and skew define a centred
barrel line. Zero skew is perpendicular to the road; positive skew rotates
clockwise from the right-facing perpendicular. The left endpoint is the entered
inlet and the right endpoint is the outlet.

The along-barrel profile samples the native terrain and the road's fitted path,
vertical design and resolved crossfall, superelevated on a curve exactly as the section is
there (`sectionCrossfall` in `templates.ts`). Invert level varies linearly between
entered endpoint inverts; crown level is invert plus the entered diameter.
Signed pipe grade is 100 times outlet-minus-inlet elevation divided by horizontal
span. A level or rising outlet receives a flow-direction/grade review flag.
Both inverts are required to calculate grade and cover. A single known endpoint
can remain visible while the intervening profile stays unknown.

Cover is the minimum sampled **subgrade-to-crown** separation within the road
formation. It excludes surfacing thickness and does not establish structural
cover capacity. Missing terrain anywhere along the barrel, unsupported road
formation, or unresolved centre-section daylight leaves required coverage
results unknown. A requested cover exceedance is reported alongside the actual
sampled value. Sampling does not certify the continuous minimum between points.

The required centred daylight span is
`2 × max(left daylight, right daylight) / cos(skew)`.
Using the farther side on both ends matters for asymmetric sections: the sum of
left/right offsets would not ensure a barrel centred at the road centreline
reaches both batters. This is a centre-cross-section span check; longitudinal
terrain changes, steep skewed roads, inlet/outlet headwalls and actual end
placements still require review. A culvert beyond the current route end is
excluded from geometry and cost with a warning.

Circular internal area is `π × diameter² / 4`. When both endpoint inverts are
known, actual inclined barrel length is
`sqrt(horizontal span² + invert elevation difference²)`. Internal volume is
area times that inclined length, and installation cost is inclined length times
the entered CAD/metre rate plus fixed cost. When inverts are unknown, actual
barrel length remains null; volume and cost use horizontal span provisionally,
with an explicit warning. Internal volume describes void space, not concrete,
metal or excavation quantity.
No hydraulic sizing, peak discharge, headwater/tailwater solution, erosion
protection, fish passage, bridge design or geotechnical stability is inferred.

### Itemized scenario cost

The cost report separates classified/unclassified cut, excavated stripping,
fill placement, surfacing, clearing, structures, haul, borrow supply, waste
disposal, site preparation and mobilization. Mobilization is an explicit fixed
amount. Contingency is the entered percentage of that subtotal, and total is
subtotal plus contingency. Material excavation rates replace the default cut
rate only in their assigned horizons; fill/surface/clearing retain the entered
road rates.

These are user-input scenarios, not current market quotes. Zero rates identify
unpriced work. Partial coverage, unknown structure inputs and unallocated haul
are retained in the result warnings/completeness. Editable maximum grade,
minimum radius and cover thresholds are planning assumptions, not a claim of
compliance with a particular BC road class.

Click the **Covered estimate** tile to open the calculation (`CostBreakdown.tsx`).
Each priced line is shown as quantity × rate = amount: excavation by material,
fill, surfacing, clearing, structures (culvert count and installed total), then
`haulCostLines` (`engineering.ts`): per haul class and volume basis a distance row in
m³·km and a loading row in m³ — compacted and bank volumes are never added together, and
the m³·km is over the whole distance for free haul and beyond free haul for overhaul and
endhaul — then borrow and waste per site at the site's rate, a default-rate row for volume
no site took, one site-preparation lump sum per site used, and mobilization; then subtotal,
contingency and total. Base, material, default borrow and waste, mobilization and
contingency rates are editable in place. Haul class rates, loading rates and the free-haul
and overhaul distances are edited in the fields below the table; site rates and fixed costs
in Engineering → Haul. An edit recalculates the whole road, so the line, the total, the
headline tile and every linked view change together, and the dialog shows the
change since it opened. Rates are saved with the project, and undo reverts them.

**Where the default rates come from.** The direct unit-price preset, _PG Maps
placeholder rates_ (`DEFAULT_ROAD_SETTINGS` in `terrain.ts`: cut $12/bank m³,
fill $8/m³, surfacing $40/m³, clearing $1.50/m²), contains round planning
numbers with no published source, price date or regional adjustment. Editing a
base rate makes the preset read _Custom · this project_. Restoring the preset
changes only these four prices; the independently entered reusable-cut factor
is preserved. Material, structure and haul rates remain per project.

**Coverage is not budget completeness.** The dialog describes calculation
freshness and section coverage separately from cost scope. Above the table, one
row holds the rate preset (its source note behind an (i)) and **BC references**,
and one amber line counts the review items; **Review** lists them in their own
dialog, so the calculation table stays in view.
`costReadiness.ts` identifies remaining placeholder values independently,
positive work with zero amounts, unclassified material, disabled/unallocated
haul and structures needing review. With haul off it screens the aggregate
minimum borrow as max(0, covered fill − assumed usable compacted cut), using
material-aware cut when available. This assumes that usable material can reach
fill: it is neither a site allocation nor a priced addition. Zero-cost work
needs a price, an inclusion elsewhere or an explicit exclusion. No generic
percentage of budget completeness is inferred.

**BC cost references.** **BC references** opens a dialog over the estimate whose regional browser covers all eight natural
resource regions with dated primary sources, local material lists and explicit
quote gaps. Its **Evidence** tab holds the wider catalogue (supplier prices, contract
awards, project costs, tender averages and worked estimates from BC and beyond), each
record in its own currency, unit and price year and none written to a rate. The
[BC cost evidence guide](forestry-road-design/bc-cost-evidence.md)
records the source inventory, unit-basis cautions and remaining calculation work.
The 2026 Interior and Coast appraisal comparisons use their published **2024 cost
base**, separately from the itemized total. Neither is an automatic regional
multiplier or a contractor price.

- `bcInteriorCost.ts` implements IAM 4.3.2.3 subgrade equations for groups
  2–12. Road group, uphill side slope, rock percentage, road type, BEC and
  moisture must be entered; known ECE cases are refused. Group 1 requires the
  Coast methodology through Interior ECE procedures. Optional section length
  scales the comparison only; it does not fill gaps in the designed road.
- `bcCoastCost.ts` implements CAM Table 5-1 construction categories, rock
  hardness and reviewed isolation/point-of-origin additions. The allowance
  bundles activities including its category's ballast/surfacing, so it must not
  be added to the quantity-based road estimate. Isolation uses eligible timber
  volume fraction, not road-length fraction.
- The comparison controls require applicability review, retain unknowns and
  export assumptions, source metadata and results as JSON. Their temporary
  inputs are not part of the saved road project; project rates are untouched.
- `costRateTools.ts` converts tonne or loose-yard quotes to compacted-volume
  supply prices using explicit conversion factors, computes full-cycle truck
  cost per compacted m³, and derives productive equipment/crew cost per bank
  m³. It provides no assumed density, swell, payload, cycle or production rate.
  Results are components to scope, not automatically applied prices.

### Access from FSR

Ribbon is the fresh-browser and recovery layout. **Road → Plan block access → Inside block → Check harvest access** opens a service and cost comparison before an alignment exists. The standard line comparison remains available. See [Harvest access comparison](forestry-road-design/planning-constraints.md#harvest-access-comparison) for the assumptions and [the historical replay](research/forestry-road-harvest-review-2026-12-11.md) for the British Columbia checks.

**Before drawing a road**, open **Design → Plan block access** or use **Plan block access** on
the Road ribbon. Choose a harvest polygon or draw one and finish the block. The plan shows
where each nearby road could join a route to the same interior point. Compare the mapped
sections, inspect the grades and skid reach, then choose **Add as road**. That one decision
replaces the hidden placeholder. The same choices remain under **Access from FSR** after
adding a road. See [the 60-block BC review](research/forestry-road-access-2026-12-11.md)
and [the search assumptions and budgets](forestry-road-design/planning-constraints.md#access-from-fsr).

Design → **Access from FSR** (`AccessReviewPanel.tsx`, `accessReview.ts`) works back from where a
new road has to reach to the roads it could leave, since a new road has to start on an existing one.
It replaced Block access and the FSR connector.

- Choose **Inside block** for a shared destination or **Nearest edge** for a separate
  approach from each start. You can also pick a point on the plan. **This road** connects
  the active alignment’s start or end to another road.
- **Mapped roads** includes permit roads. **Nearest FSRs** tries one to four active Forest
  Service Road sections (`nearestFsrConnections`). **Find nearby FSRs** loads choices around
  the destination. To choose an individual host, use the list or click an active road
  on the plan (`pickActiveRoad`, within 250 m). Closing or retiring a chosen host blocks
  the run. Unreviewed deactivations and changes requiring geometry review also prevent a
  start. The plan labels the destination and junctions for the loaded network.
- For each start, a terrain-cost route from the junction to the end is the corridor, and the route
  goals are compared along it with `compareRoutes`. The start's own route stays in when it already
  leads a goal; a start that finds nothing gives its reason. ★ marks the overall leader of each goal
  across every start, judged by `ROUTE_GOAL_MEASURES` as one comparison judges its own roads.
- Each variant lists length, maximum design grade, the steepest sampled ground climb **loaded**
  (end → junction) and **empty** (junction → end), and price. Arrow keys move through them and the
  plan draws every variant in its start's colour, the selected one thicker.
- **Add as road** adds the selected variant from the junction (chainage 0) to the end. From **This
  road** it is added as a connector instead (`accessConnector`): reversed (`reverseAlignment`:
  points, profile controls and widenings measured from the other end, sides swapped) so it runs from
  the road's endpoint to the exact junction, with an `fsrConnection` record (preference `chosen` for
  a chosen road, otherwise `nearest`). The record is listed in the panel, with a warning once the
  road's ends move, and its junction is marked on the plan. The junction, access rights and road
  condition still need review.
- **Search on regional terrain (screening)** loads the regional DEM across the end and every start.
  Adding a road from such a run opens a separate reconnaissance project and leaves this one as it was.

### Deterministic terrain-cost route assistance

“Suggest terrain-cost alternative” runs `A*` (`suggestRoutes` in `routing.ts`)
on an eight-neighbour grid between the current road's endpoints. It is
deterministic route assistance, not an AI model or a call to an external
optimizer. It creates editable alternatives and keeps the original alignment.
It does not design PVIs or compute earthworks. Each route found becomes a road with curves of at
least the minimum radius where they fit and stay on the terrain (`routeFit.ts`).

The search prices a route in dollars:

- **Road $/m** on level ground, rising to 4× that at the grade limit (factor 1 + 3(g/gmax)²).
- **Crossing $** for each stream-segment intersection.
- The entered **zone cost** per metre inside any review polygon that has one. A review
  polygon with a zone cost can be crossed at that price; one without blocks the search.

The defaults, $100/m and $8,000 per crossing, keep the earlier relative weighting, in which a
crossing was worth 80 m of level road. They are placeholders, not sourced construction or
crossing costs. Missing terrain and blocking polygon boundaries block an edge.
Endpoints inside blocking polygons are rejected, with polygon holes respected.

Optional **start and end headings** keep the first and last legs within ±45° of a compass
bearing. **Alternatives** (1–5) are found by repeating the search with a 60% surcharge on
edges that earlier routes used. A new route is kept only if no more than 70% of its edges
are shared with a route already kept, and the routes are returned ranked by their own cost.
Each becomes a separate road named `<road> · terrain-cost route <n>`. The search's score stays
out of the name: it is kept on the road (`routeSearch`) and listed under **Routes found**, as a
ranking figure and not an estimate. A later search replaces the found roads that have not been
changed since; see the
[alignment guide](forestry-road-design/alignment-and-optimization.md#built-in-assumptions). The
entered maximum grade constrains sampled **ground** slope; it does not prove that a designed road
can be constructed at that grade.

Candidate grid edges are sampled at intervals no greater than 5 m during the
search. Before returning a route, every chosen segment is checked again at
intervals no greater than 1 m. A failing segment is excluded and the search
can retry, up to four attempts. The search returns its vertices as found. Curves
are fitted to them afterwards only where the whole fitted centreline has ground
under it and stays out of blocked areas; the ground grade along those curves is
not rechecked. All terrain reads still use the selected source: checking a
coarse regional DEM at 1 m spacing does not turn it into 1 m terrain.

The search is local and bounded. Endpoints must be at least 2 m and no more
than 15 km apart. The search margin is 35% of the direct separation, clamped
to 80–1,000 m; the grid has approximately 96 nodes per axis at most and at
least 2 m spacing. Route assistance accepts grade limits above 0% and at most
60%. Failure means no verified route was returned within these constraints
and budgets, not that no field-designed road is possible. The resulting
sharp PIs, grade, earthwork sections and crossing locations still need review.

### Sketched corridor optimizer

“Optimize sketched road corridor” (`corridorOptimizer.ts`) takes the pegged guide points of
the active road. It searches a corridor of the entered half-width around them (default 180 m)
for a tangent-and-arc centreline at the minimum radius, with the objective shortest, balanced
or contour-following. The sampled ground grade along the candidate stays within the road's
maximum grade. The run can be cancelled. The candidate opens in a review dialog that compares
it with the guide (length, maximum ground grade, ascent and descent, excess rise and fall),
and it is adopted only as a new alternative. Vertical design, culverts and template
assignments are not copied onto the new stations.

### Vertical standards, control points and profile optimization

Each road can carry vertical standards (`verticalStandards.ts`), entered in Design → Vertical
standards:

- signed grade limits by station range, for example −12 % to 10 %; where ranges overlap,
  the tightest limit applies;
- a minimum K for sag curves (grade increasing) and for crest curves (grade decreasing);
- a minimum vertical-curve length and a minimum tangent between curves.

Control points fix a formation elevation, a grade or both at a station, each with its own
tolerance. “Get from alignment” sets both from the designed profile at the control's station
and says what it read. On a road with no profile yet it sets the elevation from the ground and
says there is no grade to read.

Any value left empty is not checked, and the road-wide maximum grade still applies. Each
failure becomes a station flag (in the tables and on the plan), a workspace warning and a
line in the sidebar that selects the station when clicked. An unrounded grade break counts
as K = 0, and so does a break whose entered curve does not fit its tangents or overlaps its
neighbour: the engine does not apply that curve, so it is never judged on the length that was
typed. The profile draws control points as squares with tolerance bars, green when met and
red when not, and labels a failing curve in red. “Set every curve from K” gives each interior
PVI a curve length of K × its grade change (and at least the minimum length). Curves are
rounded up to 0.1 m, and a curve is shrunk only when its tangents cannot hold it.

“Optimize profile” (`verticalOptimizer.ts`) searches for the cheapest cut-and-fill grade line
over the fixed horizontal alignment:

- PVIs sit at the entered spacing, at both ends and at every control point. A spacing PVI
  close beside a control or a range boundary gives way to it.
- Each PVI's formation may take one of a ladder of levels within ± the search depth of the
  ground, in the level step. An end can be tied to ground, and a control narrows its PVI
  to its tolerance. A control's own elevation is a level exactly as entered, and the PVIs
  beside a control also get the levels that run at exactly its grade from it or straight
  through it, so a control held to ±0 at a value read off the ground or the profile is
  always inside the search. A vertical curve at a control moves the line there, and the
  search holds the control on that curve, not on the tangents.
- A PVI the spacing puts on a gap in the terrain slides to the nearest station with ground.
  Across a wider gap the line follows the straight line between the ground at the gap's
  edges. An end tied to ground has to have ground under it, and so does at least half of
  the road: less than that is refused before the search, with the widest gap named.
- A returned profile has every vertical curve built at its full length. A line whose curve
  the engine would drop is repaired by taking out a PVI, or fails naming the grade break.
- The material plan never refuses a profile. When haul allocation cannot close, the profile
  is returned and the log says what its earthwork needs.
- Section cut and fill areas are solved with the engine's own section model once per sample
  station and level (`sectionAreasAt`), then interpolated between levels.
- Dynamic programming over pairs of adjacent levels keeps every tangent inside its grade
  window and the road maximum, keeps every grade change curvable at K within half of each
  adjoining tangent, and keeps every control inside its tolerance.

The cost minimized is cut × cut rate + fill × fill rate, with a penalty per metre for sections
that cannot close.

With the **Total cost** objective, each interval's imbalance (reusable cut minus fill) is
also priced, at five levels from none up to twice the larger of the fill, borrow and waste
rates. The dynamic programme is solved for each, against the same section tables, and the
line the full analysis prices lowest is kept. That analysis includes the haul allocation,
borrow and waste when they are entered. The search itself cannot carry a running mass
balance, so this is a priced selection rather than a global haul optimum. It never costs
more than the cut-and-fill line.

The search places a PVI at every spacing step. Afterwards the line is simplified
(Douglas–Peucker, 0.3 m, then half and a quarter of that), and the simpler line is kept only
if every curve still fits and it still meets every limit at no more than 1 % extra cost. On the LiDAR road below, that gives 15 PVIs instead of 22. Curves are sized from K and the result becomes a new
alternative road, with the covered estimates before and after in the notice. If no profile
meets the limits, the optimizer names the interval, the limit or control that conflicts there
and what to change, instead of returning one. The search stops at 5,000,000 level transitions
across all price runs (`maxTransitions`), so fine-level searches may need a coarser step or
smaller depth. It runs in slices on the page's thread: the progress line shows a percentage and
Cancel stops it. **Last run**, under the button, then lists what the search sampled and used and
what the returned line costs, including the waste or borrow it leaves; see the
[alignment guide](forestry-road-design/alignment-and-optimization.md#reading-optimizer-and-route-results).

On the published LiDAR tile's earlier example road (1,050 m, 22 PVIs at 50 m, ±12 m in 0.5 m steps, K 4, ends free)
the search took about 1.3 s in a desktop browser. It lowered the covered estimate from
$795,170 to $420,793 at the 12 % maximum grade. With both ends tied to ground, the road's
25 % drop near its end cannot be met at 12 % within ±5 m, and the optimizer reports that.

### Spirals

A horizontal point can carry a clothoid transition length on each side of its curve
(Design → Horizontal points, or "Set spirals on every curve"). The engine then builds TS →
spiral → SC → arc → CS → spiral → ST:

- each spiral's heading runs ψ0 + κ·t²/(2L), integrated by Simpson's rule;
- the arc turns Δ − 2θs, where θs = Ls/(2R);
- the tangent length is (R + p)·tan(Δ/2) + k, with the shift p and abscissa k from the
  clothoid series. It decides where the curve starts and whether it fits its legs.

If two spirals would turn more than the deflection, the curve falls back to a simple curve
with a warning. Superelevation and widening run in linearly over max(runoff, spiral length),
ending at the SC, and out from the CS over the same length (`curveDesignAt`). A runoff no
longer than the spiral follows it exactly, 0 at the TS and full at the SC; extra runoff starts
on the tangent before the TS or after the ST. Between opposite curves, the transition is
limited to each spiral plus half the intervening tangent, so both return to normal crown and
zero curve widening at its midpoint. Review the crossfall rotation rate where that shortens
the entered runoff. Spirals export to LandXML as `<Spiral spiType="clothoid">`,
and the bulk radius fit accounts for their longer tangents.

### Horizontal curve tools

**Design → Add a switchback** uses `switchback.ts` to extend a separate road
alternative with two fitted 90-degree circular arcs, entered radius and tangent
lengths, and an initial constant formation grade. Staging does not mutate the road;
creation goes through the normal project update/undo path and selects the new turn.
The [switchback guide](forestry-road-design/switchbacks.md) specifies formulas,
metadata preservation/reset, numerical limits and the remaining vehicle/footprint
checks. This is not an automatic terrain siting or road-standard solver.

**Horizontal curves** (the four-pane data pane, or **Stations** in the detail view) expands each fitted curve into a section-based review
and CSV via `curveReview.ts`. Inside formation/daylight radii, qualified inner-edge
grades, required/capped/actual crossfall and incomplete-data status remain distinct.
The [alignment guide](forestry-road-design/alignment-and-optimization.md) describes
the sampling assumptions; [final connector checks](forestry-road-design/final-connector-checks.md)
add denser adoption gates for local folds and excessive actual bank.

**Reduce points, fit curves** (`fitPolylineAlignment` in `polylineFit.ts`), under Design →
Horizontal points, is the polyline-to-alignment step for an imported line or a found route: as
few points as hold the line within the entered maximum deviation, a curve of at least the minimum
radius at each, and a notice with the point count before and after and the largest measured
deviation.

`fitHorizontalRadii` (`horizontalTools.ts`), under Design → Horizontal points, has two modes:

- **Fit sharp corners** gives every corner that has no radius the default radius (35 m, as in
  the RoadEng workflow).
- **Best fit every corner** gives each corner the largest radius whose arc stays within the
  tolerance of the pegged corner (external distance E = R(sec(Δ/2) − 1)).

Both then reduce any radius whose tangents cannot hold it. Each trim stays inside 98 % of its
legs, and adjacent curves share a leg. The notice reports curves that were reduced, or that
fall below the minimum radius.

### Drainage on the design surface

Detail view → **Drainage** asks how the road changes where water goes. It compares flow
on the ground as it is with flow on the ground the road leaves behind.

1. **Sample** (`corridorGrid.ts`, `surfaceGrid.ts`): the active terrain is sampled at its native
   resolution or an explicitly requested coarser working resolution (at least 1 m, grown to
   stay within 4.19 million routed cells). The actual cell size is recorded. The area covered
   is the catch-line corridor plus an upslope buffer, 250 m by default, so catchments above the
   road can be included: the grid over the corridor's box is held only in its 32-cell tiles
   within the buffer of the road, so a long or winding road keeps its cell where the whole box
   would not fit. A tile sampled with no ground is dropped unless the road reaches it. Scans
   over the held tiles run in the full grid's row-major order, so where the box holds no ground
   outside them the results are a dense run's, cell for cell. Drainage uses a local UTM ground-metre grid, including for
   imported Web Mercator rasters; projected Web Mercator distances and areas would
   distort the buffer, contributing areas and flow estimates. Export CRS stays unchanged.
   Missing ground stays missing. Results warn about the finite catchment, missing ground
   and analysis cells coarser than 2 m.
2. **Burn the road** (`designSurface.ts`): neighbouring stations' sections are joined into
   triangles, matched by template position (centreline, formation edge, ditch bottom,
   catch point), and rasterized at design elevation. Outside the catch lines the ground
   is untouched.
   - Ditch bottoms and uphill fill toes are then burned again as continuous minimum lines
     every half cell. A V ditch narrower than a cell otherwise aliases into a staircase of
     pits that read as ponds every station.
   - Each culvert becomes a one-cell channel at its inverts across the footprint, plus up
     to 10 m of apron. A missing invert is taken as the lower end ground minus 0.3 m.
3. **Route** (`hydrology.ts`): both surfaces use the selected depression policy: legacy
   full Priority-Flood, preservation, or whole-basin depth-limited filling. Potential spill
   storage remains a separate diagnostic under every policy. D8 directions are set,
   contributing area is accumulated and streams are extracted from the entered threshold
   (1 ha by default). Each flow line records `thresholdRatio` and `widthCells`: its own
   contributing area over the threshold and over its longest flow path, measured at its last
   cell before the confluence it ends on, so a strip running into a ditch is not read as the
   ditch.
4. **Compare** (`analyzeDrainage`):
   - _Stream crossings._ For every existing-ground stream that enters the footprint, it
     finds where the same water leaves on the design surface. Water carried more than
     20 m along the road without passing a culvert is "redirected": the road turns the
     stream down its ditch.
   - _Cross-drain candidates._ Places where design flow of at least 0.05 ha, and at least four
     cells (`LOW_POINT_MIN_CELLS`), leaves the prism or ponds against it. Outlets within 40 m of
     the last along the road, on either side, are one site (`crossDrainSiteGroups`,
     `CROSS_DRAIN_SITE_M`, the same distance route comparison prices a cross-drain by), with the
     stretch it spans, its largest outlet and the culvert that carries it if any. Flow a culvert
     carries never joins a site with flow it does not. On cells coarser than 2 m
     (`DITCH_DETAIL_CELL_M`) the ditch is narrower than a cell, so candidates are a screen: the
     panel says so and Review reads its row as not assessed rather than counting them.
   - _New ponding._ Groups of cells filled more than 0.05 m deep on the design surface
     where the existing ground did not pond.
   - _Culvert sizing._ Each culvert's catchment on both surfaces, the Rational-method peak
     Q = C·i·A/360, the full-pipe Manning capacity of its diameter (slope from its
     inverts, or 2 % when unknown) and the smallest standard diameter that carries Q.

Rainfall intensity (50 mm/h by default), runoff C (0.35, forested hillside), pipe Manning n
(0.024, corrugated steel), stream threshold and buffer are editable. On the plan, design
streams are solid blue, widening with area, and existing streams are dashed; zoomed out only the
larger, convergent flow lines are drawn and the rest fade in by zoom 16 (`STREAM_ZOOM_STOPS`).
Redirected crossings are red lines from entry to exit, and new ponds small blue dots. A
cross-drain candidate without a culvert is a yellow sleeve along the road over its stretch, with
a dashed yellow line across the road at its largest outlet from zoom 14.5 (`crossDrainMarks.ts`). The page keeps one run per road. A run is stale when that road's
alignment, the road settings, the terrain or a drainage input changes; edits to other
alternatives do not stale it. A stale run stays in the panel with a notice but is not drawn on
the plan. The
project saves drainage inputs and compact, fingerprinted review evidence (run date, source/datum,
crossing and culvert metrics, catchment/watershed polygons and warnings). Full grids are not saved,
since they recompute in seconds and hold tens of megabytes. Older projects use browser input
defaults (`pgmaps-road-drainage-settings`). Unchecksummed regional terrain requires a fresh run
after reopening. Drain-to-point supports an arbitrary plan location and metric snap radius;
the snap policy explicitly chooses greatest contributing area or lowest pre-fill elevation.
Optional watershed partitioning returns exact unions of D8 basin cells with boundary/no-data
truncation flags. Users can save up to 12 compact numeric comparison runs, select a baseline,
compare contributing/culvert areas and actual outlets, and export historical comparison evidence.
The [drainage guide](forestry-road-design/drainage.md) specifies the polygon,
portable-evidence and cell budgets, exports and interpretation limits.
Selecting a drainage-table station updates linked views; focused mobile layouts also
open the plan so the location and flow overlay can be inspected immediately.

On the published LiDAR road (1.29 million 1 m cells, about 4 s in the browser), the check
finds five stream crossings. The one at 0+866 (5.2 ha) is carried 184 m to the road's end.
It also lists 27 ditch outlets and sags as cross-drain candidates. The road has no
culverts yet, which is the expected first finding.

### Context and D-lines

Stream/existing-road crossings are geometric intersections with supplied
lines. Review/harvest polygons are supplied context; avoidance warnings test
whether the centreline enters an avoidance polygon, respecting holes. They do
not compute the affected road earthwork footprint or imply that all constraints
have been discovered. No imported streams does not mean no streams exist.

D-lines retain their original endpoints and can move either physical support
along that original line by an entered offset. Positive offsets move inward;
negative offsets extend outward. Yarder orientation assigns the yarder and
tailhold heights to the chosen physical endpoints. Resolution happens once for
the engine, map cursor and exports; it does not mutate the original controls.
Offsets that collapse or reverse the effective span are rejected. Terrain is
sampled at the resolved supports.

The resulting support elevations and entered heights define an assumed
parabolic sag. Deflection is a percentage of the effective horizontal span. The
entered sag is the midpoint drop below the straight support-to-support line,
not a cable length or a tension parameter. The clearance profile is sampled;
if any sample is unsupported, the minimum
clearance is unavailable. The result is a geometric screen, not a cable force,
payload, rigging, anchor or operating-safety calculation. It does not estimate
crown clearance unless a suitable separate surface is explicitly used.

Radial exploration applies that same D-line model to a fixed-radius fan centred
at a selected landing station. The user enters radius, starting bearing,
clockwise sweep, angular step, yarder/tailhold heights, sag and required
clearance. Each spoke queries the active terrain source. Spokes are classified
as meeting the entered geometric clearance, conflicting with it, or unknown;
any support/interior terrain gap keeps the minimum clearance unknown. A ray's
known-ground percentage reports its actual sampled coverage.

Map spokes, the results table and a selected ray's profile/distance cursor are
connected. A selected ray becomes a persistent D-line only through explicit
adoption. Changing the landing, terrain or settings invalidates the fan. Full
circles omit a duplicate 360-degree ray; partial sweeps retain their ending
bearing. This is a fixed-radius comparison of assumed sag geometries, not an
automatic maximum-reach search, safe operating envelope, equipment selection,
cable-tension or payload solution.

## Scope boundaries

The implemented reference extensions are described in the guides for
[section assemblies](forestry-road-design/section-assemblies.md),
[material allocation](forestry-road-design/material-allocation.md),
[terrain preparation and survey](forestry-road-design/terrain-preparation-and-survey.md),
[drawings and vertical alternatives](forestry-road-design/drawings-and-vertical-alternatives.md),
[alignment and search](forestry-road-design/alignment-and-optimization.md), and
[drainage](forestry-road-design/drainage.md). They use explicit source inputs and bounded
calculations; they do not reproduce proprietary software algorithms.

The workspace still does not infer geological properties or material quality, perform
geotechnical/retaining-wall structural design, calculate pit reserves from excavation
geometry, schedule construction/fleets, or prove a global minimum over every possible
horizontal alignment, profile, pit and haul circuit. Economic material-flow optimality is
limited to the entered model, while joint plan/profile refinement is a bounded local search.

Terrain preparation preserves named source grids, can mosaic compatible inputs, retain and
edit a constrained TIN, compose a designed road or graded pad, and preserve a point-cloud
corridor while thinning its surroundings. It does not convert vertical datums or establish
survey accuracy. Combined point-cloud imports remain bounded to 1 GB; heavier work belongs
in the existing LiDAR pipeline or an external tool.

Template components use typed, bounded geometry and named feature/surface references.
They are not arbitrary executable scripts. A wall component is a geometric face, not a
structural design. Composite road/pad surfaces support geometric intersection preparation,
not an automatic intersection-design or swept-vehicle analysis.

D8 catchments and Rational/Manning screens do not solve infiltration, subsurface flow,
time of concentration, hydraulic grade lines, inlet control, bridge capacity, fish passage
or terrain stability. Cable D-lines remain assumed geometric sag/clearance, without
force/tension, payload, anchor or safe-operating-envelope calculations. A bare-earth DTM
does not supply measured tree/species/DBH or merchantable timber inventory.

Open handoff includes KML/KMZ import, survey field books, LandXML alignment and terrain
surfaces, ASCII grids, shapefiles, stakeout CSV and configurable A3/A4 plot books. Native
RoadEng/DWG project compatibility remains unavailable without a documented format and
receiving-application validation. Survey reduction and point exports are not a complete
instrument-specific construction stakeout package.

## Computation and file budgets

- At most 20 alignments and 2,000 horizontal control points per project;
  individual alignments at most 100 km.
- At most 500 vertical controls and 200 widening ranges per alignment.
- Per alignment: at most 50 named templates, 200 template assignments,
  32 materials, 200 station/depth horizons, 100 culverts and 100 haul sites.
  Same-side template overlaps are rejected. Material horizons may overlap in
  station and depth: the later one replaces the earlier (`resolveHorizons`), and
  the project file keeps them as entered. Side crossfall is −20% to 20%; template
  width is 0.1–50 m per side.
- Material intersections: at most 15,000,000 section-sample/layer pairs.
  Haul: at most 20,000,000 source comparisons and 20,000 emitted movements.
  Exceeding a budget returns an explicit calculation error, not truncated
  quantities or an invented allocation. Movements are paginated in the UI.
- Culvert horizontal span: at most 500 m; skew: −80° to 80°. The barrel
  profile has 40 regular intervals plus formation-edge/midpoint samples.
  Haul-site access distance is an entered value of at most 100 km. Capacities
  can be explicitly unbounded; finite capacity is at most 10¹² m³.
- At most 20 ground profiles and 2,000 total profile vertices.
- At most 500 context features / 50,000 vertices; 2,000 context intersections
  per road analysis.
- Curved centreline tessellation: at most 30,000 pieces; context intersection
  search: at most 5,000,000 candidate segment checks per analysis.
- Requested station spacing: 2–100 m. The 3,000-station limit includes curve,
  widening, template, horizon, structure, site and crossing events. Spacing increases with a visible warning if
  needed; too many mandatory events requires splitting the road.
- Cross-section half-width: 5–100 m. Sampling pitch is the larger of 0.25 m
  and full transect width / 220; exact template/daylight breakpoints are added.
- Horizontal radii: 0–10,000 m. Vertical elevations: −12,000–12,000 m and
  curve lengths: 0–10,000 m. Distinct vertical stations must be at least
  1 mm apart. Imported/project latitude must be strictly between −85° and 85°.
- At most 100 D-lines. A calculated span is 0.01 m–10 km, with 20–1,000
  sample intervals and an even count that retains the midpoint. Support
  heights are 0–100 m and supported sag is 0–30% of horizontal span. Support
  offsets are −200 to 200 m at each end and must preserve a positive span.
- Radial D-line exploration: radius at most 2,000 m and at most 72 spokes;
  the angular step widens when necessary to respect the spoke budget. The
  worst case is 72,216 terrain lookups (1,001 profile samples plus two support
  samples per spoke). No missing support is replaced by a default elevation.
- Route search: at most 20,000 relevant context vertices, 450,000 terrain
  samples and 2,000,000 geometry checks. Each search makes up to four attempts, and all
  searches together visit at most 40,000 grid nodes per requested alternative
  (`routing.ts`, `budget`), across up to three rounds per alternative. Budget exhaustion
  returns an error rather than an unchecked shortcut.
- GeoTIFF: 64 MB / 4,194,304 cells. Project JSON: 120 MB. Large embedded
  rasters may exceed browser storage quotas even though project-file export
  remains available.

These bounds constrain browser work. They do not certify that a particular
station interval captures every terrain feature; coarser source terrain and
sparse stations can miss small ditches, scarps or sharp cut/fill transitions.

## Exports and restoration

**Save & export → Report → Designer** uses the [shared planning report controls](forestry-report-designer.md) on the active design.
The selected report sections supply the available engineering tables. The optional
[transport plan](forestry-road-design/exports-and-project-files.md#report-designer-and-transport-plan)
adds annual costs, road lengths and capacity-constrained deliveries across scheduled project roads.
The plan travels with the project file. The custom report definitions stay in the browser.

The header's **Save** button opens the **Save & export** dialog. It only saves:
the project file (with the project's name, edited on that row) and every data and
document export. Opening a project file is under **Projects**, and road lines,
including LandXML alignments, come in through **Import line** on the Design tab.
Files is no longer another sidebar tab. Every output is a row in one grouped list (`exportCatalog.ts`
holds its type, description and why it is unavailable); the selected one is
previewed beside the list from the same content its download writes, built by
`exportFile` in `DevForestryRoads.tsx`: documents render in a sandboxed frame,
CSVs show their first rows, GeoJSON and shapefiles draw their geometry, and XML,
grids and the project file show their opening lines. The report and the plot book
are each one row with a format dropdown ("Report format": PDF or HTML,
`EXPORT_FORMAT_FAMILIES`, `exportCatalog.ts`); each format keeps its own kind, so
its Download label, file and last-export record are as before. The Report PDF
previews its report page, the Plot book PDF its sheets and the Map PDF its
captured plan. Every preview is drawn by the shared file viewers
(`docs/shared-ui.md`, **File previews**): a PDF's pages, a picture and an HTML
document zoom alike, and a page wider than the pane, such as a plot-book sheet, is
fitted to the pane's width. Once the pane is about 900 px wide the output's
settings (its setup or issue stamp) and its preview sit side by side, with no
Preview tab (`SIDE_BY_SIDE_FOLD`, `FilesDialog.tsx`); the preview column shows the
file in the chosen format, and the report's contents keep it on the selected
part where it is HTML. The dialog keeps the previews it has written while the content is unchanged
(`KEPT_PREVIEWS`, by output and `previewVersion`), so going back to an output shows
its file at once; any change to what the files are made from drops them all. The Map
PDF as shown is always written afresh, since it captures the plan's current view
(`previewCacheable`). A drainage fingerprint keeps each terrain's canonical text by
terrain object (`drainageEvidence.ts`), so the report's review no longer writes a 1 m
grid out again for every preview. An output with nothing to write is greyed out
with the reason: the stream register, for example, until the project has a stream. The dialog opens on the project file
each time, since its Save button (`Save project JSON`) is what the header promises. **Map PDF** downloads the current plan with its rendered
terrain, roads, station labels, crossing marks and scale bar. `mapImage` (`pdf.ts`)
composes the WebGL canvas with the map's HTML overlays through html2canvas: buttons
are left out as controls unless they sit in a marker (station labels are buttons),
the clone is held at the on-screen size, because laid out again it grew about
26 px and pushed the scale bar off the image, and each marker label is redrawn as
one SVG of its box and text (`markerLabelAsSvg`), because html2canvas set the text
about 5 px below its box and painted the translucent box over anything inside it. **Report PDF** writes the same report content as
HTML, with paginated text/tables and profile/cross-section plots. **Plot book PDF**
draws each plot-book sheet as vector pages on the book's paper (`plotBookPdf.ts`,
svg2pdf.js pinned at an exact version). These are direct PDF downloads; the HTML
report and plot book remain available.
The plan uses the shared styled `AppSelect` for terrain display, a settings popover
for overlays/context, and the shared collapsible `MapLegendPanel`. Fit is above zoom.
The legend is anchored 8 px from the plan's bottom/right edges in both states;
expanded content is bounded to the available map height.
Basemap attribution remains accessible above the scale bar at the lower left.
The distance scale is fixed 8 px from the map's left and bottom edges on phones too; it
does not inherit the shared map controls' mobile-sheet/legend clearance. Fit,
terrain-fit and zoom buttons use the same 32 × 32 px size as Map display settings.

- Project JSON: `pgmaps-road-project-v1`, optional saved `routeSearch` assumptions, full editable alignment/vertical/
  widening/template/settings/context/cable/profile state, optional engineering
  definitions/assignments/materials/structures/haul assumptions and terrain provenance.
- Library JSON: `pgmaps-road-library-v1`, portable named template and material
  definitions, with explicit merge or replace behavior.
- GeoJSON: WGS84 linework, control/design properties, crossings and context;
  culvert barrel lines, stationed borrow/waste sites and optional engineering
  inputs; design elevations retain their explicitly named vertical reference in
  properties. Ordinary line geometry is not silently given ellipsoidal Z.
- Station CSV: numeric chainage, ground/design heights, grades, areas/volumes,
  mass, completeness/flags and source metadata. Unknown values stay blank.
- LandXML 1.2 (`designExports.ts`): the fitted lines, arcs and clothoids (northing easting),
  the PVI profile with parabolic curves, the ground profile and cross-sections every 20 m. It
  uses the terrain's projected CRS, or WGS84 UTM (EPSG:326xx/327xx) for a geographic source,
  and names the vertical datum. Element lengths, radii and centres are grid values measured
  between the written coordinates (an arc's radius from its grid chord and angle, a clothoid's
  length and radii scaled by grid chord ÷ model chord); `staStart`, PVI, profile and section
  stations stay chainage. An XML comment says so and gives grid length ÷ chainage (about
  1.0017 at Prince George on a diagonal road). A missing value is left out, never written as 0.
- Stakeout CSV: every 20 m, the centreline, formation edges, ditch bottoms and one catch point
  per side (`left-catch`/`right-catch`), with offset (negative left), grid coordinates, level,
  ground and cut (+) / fill (−). Level is design, or ground at a catch point; missing values
  are blank, a point with neither design nor ground is omitted, and `-0.000` is never written.
  It contains only numbers and fixed codes.
- Shapefile (zip): `shapefile.ts` writes SHP, SHX, dBase III, WGS84 `.prj` and UTF-8
  `.cpg` without a dependency. There are three layers: every road centreline with its
  length, grade, quantities and cost; the active road's stations with levels, areas
  and flags; and its culverts. Fields widen to fit, numbers up to 19 characters and text up
  to 254 bytes; a value that still does not fit, or a number of 10²¹ or more, is blanked or
  cut and counted in the page notice.
- GeoPackage and KMZ (`gisExports.ts`, writers in `src/lib/gis`): the QGIS project's layers
  (the shapefile's three plus `context_lines` and `context_areas`), one road or every road, with a
  `STATION` label in the road's own stationing on stations and culverts. The GeoPackage stores each
  layer's `.qml` as QGIS's default style; the KMZ puts each road and each kind of context feature in
  its own folder, coloured from `exportStyles.ts` as far as KML draws it, and lists what it
  simplified. Both are refused while an input is invalid.
- 3D surface model (`designModelExport.ts` over `designSurfaceModel.ts`): the active road's
  subgrade and finished surface, face for face the LandXML TINs, with the ground beside the road
  from the sections' own samples, as glTF, zipped OBJ + MTL or STL in local metres from a stated
  origin. A picture for modelling software; the LandXML surfaces are the ones to build from.
- **Save as…** beside Download opens the browser's save dialog (where it has one) with the name
  Download uses (`exportFiles.ts`) and builds the same file after a place is chosen; the Map PDF and
  the report package stay on Download only.
- Plot book (`plotBook.ts`), configurable A3/A4 landscape with saved chapters, ranges,
  scales, subviews, label templates and schedule columns. The backward-compatible default
  remains A3 landscape in two chapters:
  1. Plan-and-profile sheets, 250 m each. The plan is rotated so the road runs left to
     right, with contours from the active terrain, formation edges, catch lines, station
     ticks, a turned north arrow and a scale bar. Each plan prints the contour and index
     interval and the sample-grid spacing, or "Contours unavailable". Below it, the profile (ground, design,
     grades) sits above a mass-haul strip on the same station scale.
  2. Cross-section sheets of twelve, every 20 m, each drawn at one scale for both axes.

  Every sheet has a title block: project, road, sheet, terrain and datum, sheet n of N,
  scale, and "not for construction".

- Printed report: a cross-section chapter after the profile, with one plot per 20 m
  station, two per row, starting on a new page (at most 240 plots).
  Text fields are quoted and protected against spreadsheet formula injection.
- Engineering CSV: material bank/compacted quantities, culvert inventory,
  each allocated haul movement with explicit volume basis, and itemized costs;
  unknown fields remain blank and every row retains source provenance.
- Selected-section CSV: signed left/right offsets, WGS84 coordinates, semantic
  section codes, ground/design elevations, ground-minus-design cut/fill depths,
  completeness, optional prepared-ground elevation/depth and source provenance. Actual cut-side ditch and daylight points
  use the calculated section; unavailable ground or exterior design stays blank.
- D-line CSV and printable HTML: effective supports and sampled profile, yarder
  orientation, signed offsets, horizontal span, signed support rise, inclined
  support chord, assumed sag, sampled geometric cable length and clearance
  coverage. Stale or empty profiles are rejected. Missing support ground leaves
  dependent geometry unknown; an interior terrain gap can retain assumed cable
  geometry while clearance remains unknown. Geometric length is not a purchase
  length, catenary or cable-load specification.
- Printable HTML: selected road summary, profile, full station schedule,
  crossing review, material quantities, culvert review, haul scenario, itemized
  costs, source provenance and assumptions. User text is escaped;
  the document has no scripts or network resources.

The UI imports GeoJSON, zipped shapefiles, KML and KMZ through one reader
(`spatialImport.ts`) for road lines, streams, cutblocks, existing roads and
reference layers. [Company source-map PDFs](forestry-road-design/source-pdf-import.md) also
provide georeferenced drawings, canopy/slope class grids with point queries and block summaries
(exact not-drawn splits, JPEG estimates kept apart), and terrain from labelled contours, entirely in
the browser. [Another company's sheets](forestry-road-design/map-pdf-profiles.md) need a profile.
The plan's **Layers** pane also takes folders of shapefile
parts. It reprojects from the file's CRS, keeps feature
names, and asks what features are when neither the picker nor the file settles
it; see [Bringing spatial files in](forestry-road-design/exports-and-project-files.md#bringing-spatial-files-in).
Every imported feature then passes the same geometry validation a project file
does. Check that the source's projection metadata is present and correct. Project
JSON is the editable round-trip format. Importing an exported road GeoJSON as
linework preserves its spatial vertices and names, but does not reconstruct
independent PVIs, templates, widenings or every project field from those
properties.

Repeated imported line/context IDs must be renamed when merging into an
existing project. Duplicate IDs, nonfinite data, invalid ranges, conflicting
CRS/raster metadata and unsupported schemas are rejected. A failed restore
must not be treated as a successful loading of a different terrain.

Autosave uses browser-local IndexedDB, validates before replacing the saved
project, and retains the last valid save when an intermediate edit is invalid.
Each project has its own slot in a browser-local library (`projectLibrary.ts`); see
[Autosave and restore](forestry-road-design/exports-and-project-files.md#autosave-and-restore)
for new projects, switching and the stored keys. Training-mode saves use a separate key outside
the library, so they never overwrite a project; `?example=training` always opens the example
fresh and does not read that key back. A
failed initial restore or local-storage read keeps normal autosave disabled until an explicit
successful recovery/source action. Undo/redo history is in-memory; downloading
the project remains the portable way to preserve work across browsers/devices.

## Validation

Meaningful unit checks cover analytical flat/cut/fill sections, slopes/ditches,
short final intervals, circular and vertical curves, side-specific tapers,
crossings, polygon holes, missing coverage and a mass balance carried across
gaps. Engineering fixtures
check asymmetric templates and superelevation, exact simultaneous width/depth
transitions, short stepped assignments, clipped material-area conservation,
cut-only stripping, material conversion factors, culvert skew/cover/unknowns,
capacity-limited borrow/waste, separate volume bases, a nearly balanced road
hauled across unknown ground without borrowing and wasting at once, and
transfers stopped by an entered blocked range. Cable checks cover moved supports, yarder orientation
and sag on the resolved span. Radial fixtures include flat ground, a valley,
a ridge, support/interior gaps, bearing wrap, budget enforcement and adoption. Actual encoded
GeoTIFF fixtures check PixelIsArea/PixelIsPoint centres, known bilinear values,
edge round-trip tolerance, no-data and strict recorded-hash restoration.
Project checks cover round-trip, finite/range/CRS validation, unchanged
GeoJSON vertices, independent profiles, no-data persistence, CSV injection and
HTML escaping. Route tests exercise determinism, endpoints, grades,
exclusions, gaps and bounded failure.
Aspect fixtures cover compass direction, flat/no-data states and actual display
pixels. Section/output fixtures cover resolved point codes, geometric D-line
measurements, missing terrain, stale results and escaped export metadata. Orientation
fixtures pin left-of-travel ground and template components to negative section
offsets. Pane-size fixtures (`src/components/ui/pane-sizes.test.ts`) cover pixel
limits, untouched neighbours and stacked heights; axis fixtures (`chartScale.test.ts`)
cover round 1–2–2.5–5 ticks and their decimals.

Drainage fixtures (`hydrology.test.ts`, `designSurface.test.ts`) cover:

- a tilted plane draining all of its area to its outlets;
- a filled pit and missing cells acting as outlets;
- one stream down a V-valley;
- Rational and Manning values worked by hand;
- sections burned on the correct side at the station levels, a 90° curve without gaps,
  and culvert channels at their inverts;
- a road across a gully that carries the stream 132 m without a culvert and 1 m with one;
- a road at 17° to the grid without aliasing ponds.

Point-cloud fixtures (`pointCloud.test.ts`, `tinSurface.test.ts`) cover:

- LAZ against the same cloud as LAS, with CRS from GeoTIFF keys and WKT;
- ground recall and canopy rejection on synthetic forest slopes;
- deterministic thinning;
- a crease reproduced within 1 cm only with its breakline;
- gaps left open, and crossing breaklines.

`forestry-road-drainage.spec.ts` runs the check in the browser and imports an unclassified
LAZ, compressed by WhiteboxTools in the test, through classification and a breakline TIN.

Run the relevant local checks with:

```sh
npx vitest run src/pages/dev-forestry-roads
npx tsc -b
npx eslint src/pages/DevForestryRoads.tsx src/pages/dev-forestry-roads scripts/forestry/check-road-terrain.ts
```

The browser suite checks rendered MapLibre sources/layers and real pointer
interactions, linked station selection, pegging, vertical edits, one-sided
widening, alternatives/exports, ground-only profiles, phone/fullscreen
layouts and protection of a saved project after a failed terrain restore.
The dedicated view suite checks chart navigation without model mutation,
shared profile/band/mass ranges, actual aspect/context source changes, section
level edits and connected four-pane layouts. It also drags and keyboard-resizes
every pane boundary, checks sizes survive a reload per layout and reset on
double-click, switches focused panes at phone width without page scrolling,
and checks the header layout picker, the absent footer and status row, the
profile toolbar's position on the chart and the section's up-station labels.
`forestry-road-responsive.spec.ts` checks fourteen desktop/tablet/phone/landscape
sizes (including 844 × 320 and 667 × 375), actual chart/canvas bounds, retained map/station state,
short controls, 3D, fullscreen and collapsed/expanded legend anchoring.
Most workflows use explicitly synthetic training terrain and a stub basemap;
they do not substitute for a real-source check. The optional
[new-area desktop/mobile journeys](forestry-road-new-area-check.md) start with real
Kamloops and Vernon DEM imports and navigate using only the rendered controls or
pointer/touch gestures. They verify editing, optimization, exports and reopening.
The follow-up [optimization option comparison](forestry-road-optimization-options-check.md)
checks all three corridor preferences on one guide, both profile objectives and
explicit haul/site sensitivities, including exact endpoint-site registration.
The separate
[real DEM workflow check](forestry-road-workflow-check.md) imports a separate public
GeoTIFF at three locations, pegs and saves roads, optimizes their plan and profile,
then verifies device restoration and downloaded-project reopening without external
network access. Run the ordinary browser suite from the repository root:

```sh
npm run toolkit:build
npx playwright install chromium
npm run e2e -- tests/e2e/forestry-road-design.spec.ts tests/e2e/forestry-road-views.spec.ts --project=chromium --workers=1
```

Playwright starts its configured local Vite server. The repository's optional
`PGMAPS_E2E_BASE_URL` and `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH` settings allow an
already running deployment/server and a supplied Chromium executable. Do not
change data products or weaken rendering assertions to make a browser run pass.

The public-source smoke check downloads and verifies the existing DTM, reads
known route points, verifies out-of-footprint no-data, runs actual sections and
quantities, and checks same-process restored-sampler equivalence. The raster
unit tests separately exercise a fresh recorded-hash fetch and mismatched
bytes. The smoke script writes no generated data:

```sh
node --import tsx scripts/forestry/check-road-terrain.ts
# When Node supports this flag and the environment requires its configured proxy:
node --use-env-proxy --import tsx scripts/forestry/check-road-terrain.ts
# Check every library scene with real terrain and bounded public context (optional IDs narrow it):
node --use-env-proxy --import tsx scripts/forestry/check-road-scenarios.ts
```

For a live visual check, open the normal route without `?example=training`,
confirm the real-source label and finite elevations, then inspect the plan,
profile, a complete section and a missing/unresolved section. A successful
fetch, unit suite or synthetic browser workflow alone does not prove the live
terrain and every connected pane rendered correctly. Keep actual run outcomes
with the change/review record; these commands describe verification rather than
claiming an unperformed test run.
