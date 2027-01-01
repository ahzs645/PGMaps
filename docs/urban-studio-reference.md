# Urban studio reference inventory

Open **Dev library → Urban studio** and use the [studio guide](urban-studio.md) to try the four views. **Urban tools** searches four views and 20 related workspaces, switches views in the same project and opens related PGMaps tools in separate tabs.

[Site plan](#site-plan) · [Urban scan](#urban-scan) · [All 34 analyses](#all-34-analysis-families) · [Street design](#street-design) · [Landform](#landform) · [Next steps](#priorities)

The offline review covered 987 site plan, 200 urban scan, 60 street design and 1,609 landform network entries. Requests establish what the browser sought. Guides, catalogues and controls describe intended features. Missing response bodies and the absence of a screen recording limit what can be confirmed about results and exports. No scripts ran or requests were replayed from the recordings.

## Follow-up review

| Reference evidence | Available in the studio | Remaining distinction |
| --- | --- | --- |
| Urban Scan entries 9 and 46 describe site reports and project comparison | [Named boundaries](urban-studio.md#compare-areas) compare existing and proposed measurements on one inventory | Cross-project snapshots, travel-time polygons and a separate context model |
| Urban Scan entries 10, 26 and 51 describe age coverage and playback | [Recorded-year playback](urban-studio.md#building-timeline) with an area-weighted 60% threshold | Source dates require verification. Surviving inventory cannot reconstruct demolition |
| Urban Scan program and sun guides | [Whole-floor uses](urban-studio.md#floor-uses-and-dates), [solar paths and ground sampling](urban-studio.md#sun-and-shade) | Subdivided floors, canopy and façade exposure, annual irradiation |
| Street entry 47 describes profile application | [Pin segments and fit a profile to one or all](urban-studio.md#street-design) | Joined intersections, bends and automatic green infill |
| Planimetric entry 9 and Street entries 42–45 list formats | [Site KML and layered site, street plan and section DXF](urban-studio.md#saving-and-exports) | The recordings contain no completed reference drawings for geometric comparison |
| Urban Scan terrain and drainage guidance | [Relative position and static depression storage](urban-studio.md#landform) | The Landform recording alone does not establish hydrology results |

Entry numbers start at 1 within each archive. The six-area and 20-pinned-street limits, grid sizes and local defaults are implementation choices. Private requests were never replayed.

## Site plan

`/dev/urban?view=plan` · [Site plan controls](urban-studio.md#site-plan)

- **Reference.** Requests covered project creation, site and context checks, building parts, streets, rail, paths, transit, trees, waterways, land use, facilities, boundaries, elevation and aerial imagery. A Sentinel-2 search filtered by date, extent and cloud cover below 15%.
- **Catalogue only.** Plan, axonometric, floor and section views, indicator sheets, wind, renders and albums. Listed outputs include PNG, SVG, PDF, GeoJSON, KML, CSV, JSON, DXF, GLB, OBJ, Rhino, SketchUp, IFC and STL.
- **Urban studio.** Search Prince George places, enter coordinates, size a rectangle or circle, draw a boundary or import polygons from GeoJSON, KML or a zipped shapefile. Inspect existing or proposed buildings in 2D and 3D alongside local context, a metric grid or online street and satellite tiles.
- **Edits and files.** Draw, place, move, duplicate, rotate, redraw, remove or restore footprints. Set height, year, floors and use by level, inspect a movable section, place a [street profile](#street-design) and test [shade](#sun-and-shade). Save in the browser or exchange project JSON. Export site KML and DXF, building GeoJSON or CSV, a map PNG, a site model OBJ and a plan and section SVG.
- **Other PGMaps tools.** [Mission workbench][mission] offers snapping and linked plan and 3D scenes. [LiDAR buildings][roofs] has roof sections and experimental meshes.
- **Remaining work.** Independent site and context modelling, historical imagery, verified spectral indices, albums, floor plans and specialist 3D CAD and BIM exports.

## Urban scan

`/dev/urban?view=scan` · [Urban scan controls](urban-studio.md#urban-scan)

**Reference.** The registry and guide describe detailed sites up to 20 km² and generalized cities up to 20 km across. They list source selection, raster inspection, WFS and ArcGIS overlays, pins, captions, polygon and travel-time comparisons, animation and exploded diagrams. They also list shared comments, project comparisons and result-specific CSV, GeoJSON, GeoTIFF, KMZ, DXF, GLB, PNG, SVG, PDF and video exports.

**Urban studio.** Compare existing and proposed records on one site. Slide between aligned plans and export both to SVG. Form, Use and Access share the map selection, colours and inventory. Download a CSV with values, changes, units and methods. Compare named boundaries, play recorded years and inspect daily shade. Separate city mode, cross-project comparison, shared comments and the exploded diagram editor remain outside the studio.

### Building metrics

The UNBC sample contains unverified roof candidates. Several can belong to one building. Civic sites describe municipal assets. Counts include intersecting records. **Coverage** divides the sum of in-site footprint areas by site area, counting overlaps separately. Floor area ratio uses floor space over the same area. Missing floors can be estimated from building height and the chosen floor height. Where both are unknown, floor totals omit the record and the comparison withholds the change.

**Ground coverage** in Form counts overlapping ground once. The Civic sites example has 11 intersecting records covering about 29,268 m², with 904 m² repeated in the footprint sum. The site CSV reports net coverage, ground under footprints, repeated area and land outside mapped footprints. That land can include roads and unrecorded buildings.

### Nearby services

Pick a centre or use the centre of the site bounds. A 400–2,000 m straight-line radius counts mapped retail and service locations, education facilities and bus stops, including points beyond the site. Inspect the nearest in each category and export the points to GeoJSON. At 1 km, the Civic sites example returns 119 retail and service records, 16 education records and 57 stops.

The BC Transit schedule snapshot matches 438 of 442 municipal stops. Each stop shows calls on its busiest weekday schedule where known. Stops may share trips and use different dates. These counts cannot establish current frequency or whether an entrance is accessible.

### Travel access

The Access indicators measure straight-line distances from the centre of each footprint’s bounding box to mapped stops, trees and municipal parks or open spaces. **Travel access** follows the connected Prince George network from the site centre or a picked point. Choose 5, 10, 15 or 20 minutes walking at 4.8 km/h or cycling at 15 km/h. The map and GeoJSON include reachable nodes and complete links, even beyond the site.

The network respects mapped mode and direction rules. The model allows a straight walk of up to 150 m to reach the starting node. It counts a destination only if the remaining time covers the final walk, up to 100 m for retail, service and education records or 50 m for mapped stops. Grades, traffic, turn restrictions, delays and schedules are excluded. Stop access is unverified.

### Sun and shade

Site plan and Urban scan project building shadows on flat ground at one instant. Choose a date and time in Vancouver or UTC, or supply sun angles. Each intersecting footprint with a supplied or estimated height casts a shadow using that constant height. The overlay excludes footprint interiors and counts overlapping shade once. Review shaded area, share of open ground and longest unclipped cast, or export the shade polygons to GeoJSON. Trees, terrain and buildings wholly outside the site are excluded. Daily playback and a seasonal diagram show the solar path. Ground exposure samples open cell centres at ten-minute intervals with at least 5° elevation. Download per-point minutes and time-series counts.

### Sightlines and site constraints

[Draw sightline](urban-studio.md#sightlines) checks the straight segment from an observer to a target against existing and proposed buildings on level ground. It flags missing heights and unassessed portions. [Site constraints](urban-studio.md#site-constraints) clips City of Prince George 2025 planning areas to the part of the site inside the municipal boundary. The exported GeoJSON records its sources and distinguishes missing coverage from zero mapped overlap.

### All 34 analysis families

**C** marks the 19 families listed for city mode. **P** marks the 18 affected by proposals. Both flags describe the reference. The studio column identifies the available part of each workflow. A dash means there is no corresponding studio analysis. Other PGMaps tools open separately and coverage varies by source.

#### Urban form

| # | Reference family | Urban studio | Other PGMaps tools | Remaining work |
|---|---|---|---|---|
| 1 | Building dimensions (C, P) | [Footprints, heights, floors](#building-metrics), source, tallest and largest records | [LiDAR buildings][roofs] shows roof candidates | Verify heights and group roof parts into buildings |
| 2 | Age | Year colours and [playback](urban-studio.md#building-timeline) at 60% dated footprint area. Civic years mark installation | [Assessment][assessment] gives known construction years | Verify construction dates and account for removed buildings |
| 3 | Density (C, P) | Records per hectare, coverage, floor area and ratio | [Density Lab][density] compares regional metrics | Estimate dwellings, people and jobs over 100–1,000 m radii |
| 4 | Blocks (C, P) | [Net ground coverage](#building-metrics) and area-weighted floors for one site | [Parks & Trails][parks] maps neighbourhood boundaries | Derive street blocks, open space and Spacematrix classes |
| 5 | Street enclosure (P) | [Sections](#street-design) show example façades and widths | [LiDAR transects][sections] show measured sections | Sample facing heights relative to street width |
| 6 | Visibility (P) | [Building sightline and section](#sightlines-and-site-constraints) | [Viewshed][viewshed] tests terrain visibility | Include terrain and canopy in urban sightlines and measure visible area and sky-view factor |
| 7 | View targets (P) | [Pick observer and target heights](#sightlines-and-site-constraints) and compare scenarios | [Local DEM tools][dem] support observer and target heights | Test many targets toward water, greenery and landmarks |
| 8 | Barriers | — | [Mission workbench][mission] supports drawn barriers | Verify fences, gates, crossings and public access |
| 9 | Parcels | Comparisons for up to six saved site polygons | [ParcelMap][parcel] screens public-land candidates | Join footprints to a parcel inventory and compare parcels |
| 10 | Imagery | Online satellite basemap | [Mission workbench][mission] supports raster queries | Check dates, bands and masks. The guide mentions indices but controls were unverified |

#### Land use and access

| # | Reference family | Urban studio | Other PGMaps tools | Remaining work |
|---|---|---|---|---|
| 11 | Building program (C, P) | Ground-floor footprint shares, floor ranges by use and normalized use diversity | [Assessment][assessment] shows property categories | Subdivide individual floors and link places |
| 12 | Destinations (C) | [Nearby services](#nearby-services) maps records, counts and nearest distances by category | [Index Lab][index] lists business and education sources | Check duplicates and measure density and diversity |
| 13 | People and jobs (C, P) | Illustrative homes from residential floor area and assumed m² per home | [Census][census] provides population totals | Validate occupancy and employment estimates |
| 14 | Location value (C, P) | — | [Assessment][assessment] gives assessed values and history | Establish market prices, rents and a city baseline for scoring |
| 15 | Service access (C) | [Service proximity](#nearby-services) and [destinations reachable by walking and cycling](#travel-access) | [Travel times][travel] routes walks | Validate real entrances and barrier-free connections |
| 16 | Public space (P) | In-site park and open-space area, including overlaps | [Parks & Trails][parks] lists amenities | Measure frontage activity, residents, greenery, enclosure and quality |
| 17 | Walkability (C, P) | Network density, use mix and stop proximity | [Walkability][walk] adjusts local factor weights | Compare junctions, services and combined scores across areas |

#### Movement

| # | Reference family | Urban studio | Other PGMaps tools | Remaining work |
|---|---|---|---|---|
| 18 | Network structure (C) | Street and path length, density and [network reach](#travel-access) | [Flatten][flatten] routes on a local graph | Add driving, junction tolerance, angular integration, choice and depth |
| 19 | Pedestrians (C, P) | Walking reach from one point | [Flatten][flatten] finds walking routes | Calibrate origin and destination flows by time and animate trips |
| 20 | Vehicles (C, P) | — | [Parks & Trails][parks] maps traffic counts | Model mode share, through traffic, capacity, volumes and congestion |
| 21 | Transit (C) | Stop counts, 100–1,200 m footprint proximity, reachable stops and [scheduled calls](#nearby-services) | [Transit][transit] maps routes. [Travel times][travel] uses a dated schedule | Compare routes, service frequencies and modes |
| 22 | Cycling (C) | Cycle network length and cycling reach | [Flatten][flatten] finds bike routes | Validate speed, separation and junctions for low-stress access |
| 23 | Isochrones (C) | [Reachable links and nodes](#travel-access) for walking and cycling | [Travel times][travel] draws walk and bus contours | Add travel polygons, area origins, driving and reachable people and jobs |
| 24 | Parking | [Street design](#street-design) allocates parking width | [Data Table][table] inspects imported inventories | Count street, lot, structure and private spaces and estimate demand |

#### Environment

| # | Reference family | Urban studio | Other PGMaps tools | Remaining work |
|---|---|---|---|---|
| 25 | Sun (P) | [Instant shadows, playback and daily ground sun](#sun-and-shade) | [Sun planner][viewshed] checks the terrain skyline | Include terrain, trees and façade exposure |
| 26 | Wind (P) | — | [AQMap][air] displays wind vectors | Validate pedestrian wind ratios, comfort and flow by direction |
| 27 | Sound (P) | — | [Parks & Trails][parks] provides traffic context | Model road and rail noise, shielding and façade levels by time |
| 28 | Rain (P) | [Landform](#landform) shows a fixed water level and static depression storage | [Road design][road] estimates ponding | Model storms, drains, runoff, peak and residual depths |
| 29 | Tree access (C) | Mapped tree counts, park area and building proximity to both | [Canopy][canopy] covers a sample tile | Validate visibility, canopy, park entrances and vegetation indices |
| 30 | Heat (C) | — | [Heat & Shade][heat] offers proxies and scene metadata | Compare cloud-masked surface temperatures against nearby vegetation |
| 31 | Terrain (C) | [Elevation, contours, slope, aspect, hillshade, ridges and hollows](#landform) | [Road design][road] previews terrain | Check terrain classes against surveyed landforms |
| 32 | Drainage | [Flow paths, outlets, basins, upstream catchments and depression storage](urban-studio.md#drainage) | [Road design][road] routes flow within a grid | Extend catchments beyond the site and calculate wetness and multi-direction flow |
| 33 | Constraints (C) | [Flood and wildfire planning area overlap](#sightlines-and-site-constraints) and affected records | [Parks & Trails][parks] maps flood hazards and sensitive areas | Confirm current designations and add protection and heritage areas |
| 34 | Rooftop solar (P) | — | [LiDAR buildings][roofs] provides candidate roof geometry | Verify usable area, irradiation, roof shading, system losses and consumption |

## Street design

`/dev/urban?view=street` · [Street design controls](urban-studio.md#street-design)

- **Reference.** Controls cover street templates, automatic layout, cross sections, changes along a street, frontages, utilities, width and clearance checks, perspectives, print scales and applying profiles to several streets.
- **Urban studio.** Start empty or use one of eight layouts. Set the right-of-way and length, edit 16 zone types, drag dividers, lock or fit widths, mirror, reorder, duplicate and undo. Set direction and surface level. Add parklets, trees, loading areas and benches along eligible zones. Set floors, setbacks and ground-floor use. Place water, storm, sewer, power and telecom lines with offset, depth and advisory checks.
- **Views.** Plan and Section share a movable cut. Show typical objects or only those intersecting the cut. Choose a corner and a trimetric, isometric, dimetric or military projection in Axonometric. Eye level supports pedestrian, cyclist and driver views in compatible zones. Zoom and pan with the pointer or keyboard.
- **Outputs.** Save the framed drawing as SVG or PNG, the surface model as OBJ or zone dimensions as CSV. Plan and Section offer DXF, physical print scales and browser PDF output. The [site plan](#site-plan) fits profiles to individual or multiple pinned segments. Utilities and individual blocks stay in Street design.
- **Other PGMaps tools.** [Road design][road] links plan, profile, section and 3D at a common station.
- **Remaining work.** Check local accessibility, emergency access, tram and utility standards. 3DM and material bundles remain catalogue items.

## Landform

`/dev/urban?view=landform` · [Landform controls](urban-studio.md#landform)

- **Reference.** Controls describe site search, dimensions up to 10 km, build, save, share and export. Requests covered terrain, buildings, transportation, trees, current and historical imagery, satellite masks, water occurrence and hourly wind. One Canadian high-resolution terrain request failed. Simulation and fabrication results could not be verified.
- **Urban studio.** Choose UNBC plot medians or LiDAR, interpolated street heights, regional terrain tiles, a local elevation GeoTIFF or a synthetic hillside. Inspect coverage, source spacing and elevation. Adjust contours and lighting, map slope, aspect, relative terrain position and depth to spill, orbit a relief model or draw a two-point profile with ascent and descent.
- **Limits and files.** Missing elevations stay blank. The water preview counts covered cells at or below a level and ignores connectivity and flow. The separate Drainage tool routes flow and exports paths, outlets, basins and a selected catchment. Export grid or profile CSV, contour GeoJSON and an OBJ surface in local metres at true vertical scale.
- **Other PGMaps tools.** [Local DEM tools][dem] read cropped elevation GeoTIFFs. [Mission workbench][mission] samples profiles. [Road design][road] links terrain to road geometry.
- **Remaining work.** Historical imagery, wind and water modelling, fabrication layouts and specialist CAD exchange need separate data or validation.

## Priorities

1. Verify building coverage, identifiers, heights, uses and parcel matches against a measured site before extending comparisons.
2. Verify entrances, timetable dates, final walking legs and missing links before relying on comparisons between destinations.
3. Verify imagery rights, dates, bands and masks. Validate traffic, climate, drainage and solar estimates against local observations before publishing them.

Keep reusable calculations and rendering in [GeoToolkit](toolkit-extraction.md). PGMaps supplies local data, assumptions and routes. See the [shared UI guide](shared-ui.md) for controls.

[mission]: https://pgmaps.ahmadjalil.com/dev/mmgis
[roofs]: https://pgmaps.ahmadjalil.com/dev/lidar/buildings/
[sections]: https://pgmaps.ahmadjalil.com/dev/lidar/transects/
[canopy]: https://pgmaps.ahmadjalil.com/dev/lidar/canopy/
[assessment]: https://pgmaps.ahmadjalil.com/bc-assessment
[density]: https://pgmaps.ahmadjalil.com/density-lab
[index]: https://pgmaps.ahmadjalil.com/score-builder
[parks]: https://pgmaps.ahmadjalil.com/pgdata?tab=parks
[viewshed]: https://pgmaps.ahmadjalil.com/dev/viewshed
[dem]: https://pgmaps.ahmadjalil.com/dev/viewshed/terrain
[parcel]: https://pgmaps.ahmadjalil.com/misc?tab=parcelmap
[census]: https://pgmaps.ahmadjalil.com/misc?tab=census
[transit]: https://pgmaps.ahmadjalil.com/pgdata?tab=transit
[travel]: https://pgmaps.ahmadjalil.com/dev/transit
[walk]: https://pgmaps.ahmadjalil.com/misc?tab=walkability
[flatten]: https://pgmaps.ahmadjalil.com/dev/flatten/pg
[table]: https://pgmaps.ahmadjalil.com/dev/data
[air]: https://pgmaps.ahmadjalil.com/dev/aqmap?windBarbs=vector
[road]: https://pgmaps.ahmadjalil.com/dev/forestry/road-design
[heat]: https://pgmaps.ahmadjalil.com/misc?tab=heatShade
