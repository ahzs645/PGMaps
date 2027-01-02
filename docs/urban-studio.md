# Urban studio

Open **Dev library → Urban studio** at `/dev/urban`. The four tabs work on one site. On a phone, pull up the bottom sheet for tools and lower it to see the map. The grid button in the header opens **Urban tools**, where **Find a tool** searches the four studio views and the PGMaps pages for city work. Its list comes from the Dev library's own entries (`src/pages/dev-library/entries.ts`), and a search also finds the library's other pages. The other workspaces open in separate tabs so the studio keeps your edits.

| View | Direct route | Try this |
| --- | --- | --- |
| Site plan | `/dev/urban?view=plan` | Draw a building or select one and move its section cut. |
| Urban scan | `/dev/urban?view=scan` | Compare plans, check a sightline, find destinations or inspect planning areas. |
| Street design | `/dev/urban?view=street` | Fit a cross-section to a right-of-way and put it on the site. |
| Landform | `/dev/urban?view=landform` | Inspect slopes, orbit the relief, trace a catchment and draw an elevation profile. |

The address selects a view or opens a tool. Unsaved work is kept in this browser as you edit, and the next visit offers to restore it. The [reference inventory](urban-studio-reference.md) distinguishes the four recorded applications, the 34 analysis families described in Urban Scan and the capabilities available in PGMaps.

### Go straight to a tool

Search for **sightlines** in **Urban tools** and press Enter. The studio switches to Urban scan, opens Sightlines and keeps your project. If several results match, use the arrow keys to choose one. An exact view name opens that view without selecting a tool.

Copy a link such as `/dev/urban?tool=drainage` or `/dev/urban?view=scan&tool=sun` to open the same controls later. The link carries no project data. Use **Project files → Export project JSON** to share edits.

| Views | Values for `tool` |
| --- | --- |
| All four | `files` |
| All map views | `study`, `layers` |
| Site plan | `corridor` |
| Site plan and Urban scan | `sun` |
| Urban scan | `areas`, `growth`, `travel`, `services`, `sightlines`, `constraints`, `zoning` |
| Street design | `utilities`, `width` |
| Landform | `lighting`, `drainage` |

## A first comparison

1. Open **Site plan**. The university sample starts with 64 intersecting roof candidates. Choose **3D** to see their estimated heights and **2D** to return to a north-up plan.
2. In **Proposed**, choose **Place block** and click inside the dashed boundary. The default block measures 24 × 16 m and has four floors. Set the height or change the floors in the selected record. Press Enter or leave the field to commit.
3. Switch between **Existing** and **Proposed**. Try colouring by **Change**. The original inventory stays available while you edit the proposal. **Undo** and **Redo** track site edits, including a change of sample. Ctrl+Z and Ctrl+Shift+Z (⌘ on a Mac) do the same.
4. Open **Urban scan**. A complete block inside the site adds 384 m² of footprint and 1,536 m² of floor space. Net ground coverage changes by less if the block overlaps another footprint. Choose **Compare plans** to slide between footprints or save a pair of plans at the same scale. Download **Site CSV** to inspect assumptions and unrounded results.
5. Open **Project files**. Save in this browser or export project JSON to reopen the plan and street elsewhere. A project save under an existing name replaces that copy.

## Study area and sources

**Study area** supports a drawn rectangle, circle or polygon, numeric dimensions and bearing, a local Prince George place search, a map centre or typed coordinates, and a single imported polygon. Choose two points for a rectangle or circle. A polygon needs at least three corners. When drawing, click or tap, or pan using the keyboard and press Enter to add the map centre. Use Backspace to undo a point and Escape to cancel. A rejected draft stays available for correction.

Changing the boundary remeasures the original and proposed inventories. Features outside it remain in the project. **UNBC roofs**, **Downtown**, **Civic sites** and **Blank site** replace both inventories and clear the street location. Blank keeps your boundary. **Open in Site diagram** opens the same area in the [Site diagram](corridor-site-diagram.md) on the City's buildings. Your own buildings and streets stay in the studio.

| Inventory | Source and coverage | Interpretation |
| --- | --- | --- |
| UNBC roofs | 178 input patches from the [LiDAR explorer](lidar-viewer.md) CityJSON snapshot. The initial site contains 64. | These unverified roof candidates can be parts of one building. Only source patches count. The fitted child models describe the same roofs. |
| Downtown | City of Prince George building outlines with measured heights, from the city sheet Site diagram and the 3D city use (`src/lib/pgCitySheet.ts`). 73 stand round the initial boundary, 72 with heights. | Outlines carry no use, floors or dates, so floors are estimated from height. |
| Civic sites | 62 City of Prince George facilities, with 11 intersecting the initial downtown boundary. | The year describes asset installation. Heights and floors start unknown. Other buildings are absent. |
| Imported | Local GeoJSON, KML or zipped shapefile. Use **Project files → Import building footprints**. | One record per polygon or multipolygon, including holes. The file establishes a new site and both inventories. Other geometries and non-building studio layers are skipped. |

**Map layers** switches between local hillshade and online street or satellite tiles. It controls footprints, roads and paths, municipal trees, stops, parks, cycling links, the metric grid and building opacity. Local coverage is limited to Prince George. The local map uses the [Flatten PG](flatten-sf-dev.md) network and hillshade. Street strokes indicate mapped links, without surveyed widths. **Street names** uses local labels from zoom 13 where space permits. An unavailable online style can fall back to the local map. If satellite tiles fail, choose **Use local map**. A failed context layer can be retried.

In 2D, City trees are dots. In 3D they stand as trees, drawn by the tree layer the forestry pages use (`src/lib/trees/treeLayer.ts`), with full models within about 190 m of the camera. They are illustrations. `trees.ts` picks the nearest drawing to the City's common name: there is none for ash, elm, maple or linden, which share one broadleaf, as do trees without a name. The City has a height for 182 of 5,438 trees, all 3 m or less. The rest grow from trunk diameter by a simple rule for shade, small, columnar and conifer trees, or take a typical size where no diameter was recorded. Trees inside a shown footprint are left out. Nothing is measured from them: shade, sightlines and the site model still ignore trees. Landform keeps the dots, since standing trees would hide its colours.

### File requirements

Use non-wrapping WGS84 longitude and latitude after any input reprojection. Latitudes must be within ±85°. The site needs at least 25 m². The site and each footprint can span up to 20 km on either axis. Rings must close without self-crossings. Keep holes inside their polygon. Separate parts of one record may meet at a corner but cannot overlap.

Geometry files are limited to 10 MB, with up to 1,000 buildings and 60,000 positions per inventory and 2,000 positions per feature, including ring closures. The project JSON limit is 25 MB. Empty optional values stay unknown. For building attributes the importer tries exact field names first, then ignores case to handle DBF spelling variants. Invalid numeric fields identify the failing feature before the current inventory changes.

| Building property | Accepted names | Meaning |
| --- | --- | --- |
| Height | `heightM`, `height_m`, `height`, `HEIGHT` | 0.1–1,200 m above ground |
| Floors | `floors`, `building:levels`, `storeys`, `levels` | 1–300, whole numbers |
| Use | `use`, `building:use`, `landuse` | Default category label |
| Individual floors | `floorUses` in project JSON or GeoJSON | Ordered list of inclusive ranges, each with integer `first`, `last` and a text `use` |
| Ground | `groundM` | Ground elevation in metres, preserved separately |
| Year | `year`, `year_built`, `YEAR_BUILT` | Whole year, interpreted according to the source |

## Site plan

**New building** sets block dimensions, initial floors and use. **Draw footprint** uses your polygon. At least part of a new or moved building must intersect the site. The list searches names, uses, sources and IDs. Its filters leave the map and statistics unchanged.

Select a footprint or list row to edit, move, rotate, duplicate, redraw or remove it. Restore a changed original from its detail panel or a removed original from the list. Use Undo for deleted additions. The plan and east–west section show the complete footprint, including courtyard gaps. The section assumes a constant floor plate and equally spaced storeys. Its SVG contains both views at the chosen cut.

Height and floors are independent. If one is absent, the **Floor height** in Urban scan supplies an estimate for the other. Floor count rounds to the nearest whole floor with a minimum of one. Two missing inputs stay unknown. Class breaks for height, floors, footprint and year are calculated across both scenarios. Changing the displayed inventory keeps the same scale.

### Floor uses and dates

Select a proposed building with an explicit floor count, then open **Floor uses**. For a four-storey residential block with a ground-floor shop, set both floor fields to 1, type Commercial and choose **Add range**. The section highlights the assigned floor. The Use map colours it as commercial, and the Use indicators attribute three floors to housing and one to commerce. Each use counts a participating record once. Only the ground use receives its footprint. Ranges apply to whole floors, must stay within the building and cannot overlap. Edit or clear affected ranges before reducing the count.

Set **Recorded year** only when the date and its meaning are known. Duplicating a building retains the floor uses and clears the date and ground measurement.

## Urban scan

- **Form** reports intersecting records, density, coverage, heights, footprint areas and floor area ratio. The site and all in-site footprint areas use the same longitude scale at the centre latitude of the site bounds. The coverage numerator sums each record’s area inside the site. Floor area multiplies each such area by its floors. Floor area ratio divides that total by the site area. Missing floors are reported, and unsupported changes are withheld.
- **Ground coverage** subtracts the union of the footprints from the site, including buildings without heights. It reports repeated area separately. At the downtown sample, the 11 records sum to about 30,172 m² and cover about 29,268 m² once. Land outside the mapped footprints can still contain buildings, streets or water.
- **Use** groups the floor space by use. The mix measure compares floor-area shares among supported named uses. An optional housing illustration divides gross residential floor space by your assumed gross area per dwelling and counts whole homes. It cannot determine zoning, liveability or occupancy.
- **Access** measures mapped street and cycling lengths clipped to the site, trees, stops and municipal open-space records. Choose a shared access radius from 100 to 1,200 m. Each full footprint’s bounding-box centre is tested against stops, tree points and the nearest park or open-space polygon. Nearby features can lie outside the site. A centre inside a park has zero park distance. The nearest edge can differ from the nearest entrance. The tree inventory is partial and does not measure visibility or canopy.

### Compare areas

Open `/dev/urban?tool=areas`. Save the current boundary with a name. Use **Study area** to draw or import a smaller site, then save it too. Compare up to six named polygons and an unsaved current site. Select buildings, footprint, coverage, floor area, floor area ratio or records per hectare. The CSV and GeoJSON include all six metrics for both scenarios and their differences. Missing floors leave a partial total and suppress the corresponding change.

**Show on map** restores the boundary. Undo restores the previous site. Named areas stay with the project until removed or a different project is opened. They use the latest inventories, including buildings outside the currently displayed site. Replacing an inventory changes all comparisons. An empty area can mean missing source coverage. Save separate project files to preserve results from different inventories.

### Building timeline

Open `/dev/urban?tool=growth` and choose **Civic sites** or an inventory with dated footprints. Select Existing or Proposed. The timeline uses the selected scenario’s records and requires dates for at least 60% of the sum of in-site footprint areas. Grey records have unknown dates and do not enter the running totals. Step or play through the recorded years, or download the yearly counts and footprint totals. The display shows surviving records only. Civic dates describe asset installation and cannot establish construction dates. The UNBC roof patches have no dates.

### Nearby services and travel access

**Nearby services** counts retail and service locations, education facilities and municipal stops within 400–2,000 m of the site’s bounding-box centre or a picked point. On irregular sites the centre can fall outside the boundary. A 1 km radius at the campus sample currently finds 1 retail or service point, 3 education records and 1 stop. The downtown sample finds 119, 16 and 57. **Export services GeoJSON** includes the origin and source metadata.

HealthyPlan PG supplies the point inventories using OpenStreetMap, City business licences and provincial education sources. Counts describe mapped records. The [GTFS summary](transit-pipeline.md) matches 438 of 442 municipal records by stop ID in the current snapshots. Each stop uses its busiest weekday service ID, which can differ across stops. The largest count at one stop describes scheduled calls. It cannot establish service reliability or unique trips.

**Travel access** follows the shared walking and cycling graph. Choose 5, 10, 15 or 20 minutes. **Set origin** picks a point. **Fit streets** frames the result. The exported GeoJSON gives arrival times, complete reachable links, destination counts, points and final walking legs. At the campus the default ten-minute walk reaches one retail or service location, one education record and one stop. At the civic sample it reaches 57, 8 and 24 respectively. Each physical link contributes once. The total network length can exceed the length of a single trip.

Walking uses 4.5 km/h (`src/lib/walking.ts`, the speed of City access and the Walking distance page) and cycling 15 km/h. The panel links to City access and Sidewalk gaps. Straight walking connections cover up to 150 m to the starting node, up to 100 m to a retail, service or education point and up to 50 m to a stop. Both endpoint walks count toward the time limit, including on cycling trips. Mapped points can differ from actual entrances. The graph respects mapped directions and modes. Proposed streets do not change the source graph. Real barriers, grades, traffic, turns and closures can change a journey. See [Transit travel times](dev-transit.md) for scheduled bus routing.

### Sightlines

Open **Sightlines** and choose **Draw sightline**. Pick the observer and target on the map. Adjust the two heights above ground or swap the endpoints. The section shows the active inventory, distances and the line between the two heights. Review the result for both inventories and export both in one GeoJSON.

The line is 1 m to 20 km long in a local horizontal frame. The analysis intersects the line with footprint edges, including courtyards. It uses supplied heights or estimates them from floors. Off-site portions, missing heights and ambiguous contact with a wall or roof prevent an unqualified clear result. An isolated point contact has no length and is omitted. Each scenario supports up to 4,000 intervals. Ground is level. Trees, topography and unmapped buildings are excluded.

### Site constraints

Open **Site constraints**, choose **Flood hazard** or **Wildfire**, then turn on **Show planning areas**. The selected layer loads on demand. The studio clips the study to the Prince George municipal boundary, then measures the union of the intersecting mapped areas. It counts each affected building record once per inventory. **Export constraints GeoJSON** includes the assessed site, mapped overlap, footprint intersections, method and source.

The City’s 2025 Official Community Plan supplies the [flood hazard](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Official_Community_Plan_2025/FeatureServer/51) and [wildfire development](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Official_Community_Plan_2025/FeatureServer/48) areas. The local BC municipal boundary is simplified at 3 m. About 51.38% of the civic study area intersects the flood layer, including parts of 10 of 11 civic records. Outside the municipality, coverage is unknown. Zero overlap applies only to the assessed area and selected snapshot. These screens cannot establish current risk, safety or permit requirements. Check with the City.

### Zoning check

Open **Zoning check** (`?tool=zoning`) to compare the displayed inventory with the limits of the City's Zoning Bylaw 7850: height, storeys, coverage, floor area ratio, floor area and, once you enter a number of **Homes**, density. The City sheet says which zones the study area lies in. The check starts on the zone holding the most building footprint and measures only the part of the site in that zone. Choose another zone to test a what-if. Each row links to its clause.

The rules are the reviewed catalogue that [BC Assessment's bylaw review](municipal-bylaw-engine.md) uses, and **Findings report** saves the result for the contract review page. A building without a height leaves the height limit unmeasured. The study area stands in for the lot, streets included, so draw it round one property before relying on coverage or density. The sheet covers 8 km around downtown. The campus lies outside it, where a zone has to be chosen by hand. This is not an approval.

### Sun and shade

In Site plan or Urban scan, choose **Show building shadows**. Set a date and time in Vancouver or UTC, or supply manual sun angles. The calculation uses the site’s bounding-box centre and a minimum solar elevation of 5°. It projects the walls of intersecting buildings onto a horizontal plane, removes occupied ground, clips to the site and counts overlapping shade once.

Review supplied, estimated and missing heights in the panel. The longest cast is measured before clipping. Shade GeoJSON records the current inputs. The estimate excludes terrain, trees, weather, varied roof heights and buildings wholly outside the site. It describes one instant. Ground and shade calculations each allow 8,000 input vertices per scenario and stop after 12 seconds. Failed or incomplete calculations are identified in the UI and outputs.

**Date and time** adds a sun path, seasonal shortcuts, sunrise, solar noon, sunset and **Play daylight**. The times use the geometric centre of the sun and omit terrain and refraction. Choose **Measure ground sun** to sample the open-ground centres of a 24 × 24 grid across the site bounds. At ten-minute interval midpoints with sun elevation of at least 5°, each point contributes ten minutes if unobstructed. Select a target in hours to compare the points. GeoJSON carries minutes per point. The time CSV gives sunlit and shaded counts. The survey represents sampled points, with the same exclusions as instant shade. It cannot determine façade exposure, canopy shade or energy production.

## Street design

Start with an empty layout or one of eight populated templates. Set the right-of-way and length. Select a zone on the drawing, numbered strip or menu. The editor supports 16 zone types and up to 20 zones.

- Drag a divider or use the arrow keys to transfer width between neighbours. **Fit to width** works in centimetres and respects locks and advisory minima. **Use total** adopts the occupied width. **Mirror** exchanges sides, directions, buildings and utilities. The editor has a separate undo history. A drag counts as one edit.
- **Along the street** adds up to six blocks per supported zone. Set façades independently and add up to twelve utilities. Warnings cover horizontal reservations and suggested cover. Verify accessibility, traffic, grades and underground separation independently.
- **Section** and **Plan** share a movable cut. **Only objects at section cut** limits silhouettes to objects at that position. **Axonometric** offers four corners and four projections, omitting the near building for visibility. **Eye level** offers pedestrian, driver or cyclist views in compatible zones.
- **Place on site** asks for two points on the plan. The street occupies its actual zone widths along the full segment. The first zone is on the left looking from the first point to the second. Changing the profile updates the mapped bands. The segment can be 1 m to 20 km long. Utility lines and individual blocks stay in Street design.

In **Site plan → Street on plan** (`?tool=corridor`), **Pin street** saves the centreline and profile as an independent segment. Edit the live profile and place another segment. Up to 20 pinned streets and one live placement can coexist. Select a pinned street to locate it, move it, copy its profile to the editor, remove it or apply the editor’s layout. **Fit each right-of-way** respects width locks and allowances. Disable it to copy exact widths. Applying to all pinned streets is a single plan edit. If one fit fails, no streets change. Plan Undo and editor Undo are separate. The bands are straight and do not trim intersections.

For a measured drawing, open the export menu in **Plan** or **Section** and choose **Print to scale**. Select paper, orientation and a scale that fits the unzoomed drawing. Save the sheet as a standalone HTML document or print it using the browser, including to PDF. Use the selected paper at 100% with fitting, margins, headers and footers turned off. Check the printed scale bar before using a ruler.

## Landform

A site inside the UNBC 1 m LiDAR tile, such as the campus, starts on it. If the tile cannot be read the studio says so and uses interpolated medians from 50 m LiDAR plots in CGVD2013, which are also the start for a site that only partly overlaps the campus. Elsewhere the automatic example is a labelled synthetic hillside, and **Drainage** warns that its flow paths are not real. Choose another source to study real terrain. Other choices include street elevations, AWS Terrarium regional terrain, the UNBC 1 m LiDAR product and a local elevation GeoTIFF with a supplied vertical reference. The regional loader requests at most 36 tiles. Gaps remain blank.

Choose Elevation, Slope, Aspect, Hillshade, Position or Storage. Inspect a location with the pointer or a tap. Adjust light direction, elevation, contour interval and opacity. The water level only counts covered cells at or below that elevation. It does not simulate flow, connectivity or a flood. Drag the 3D relief to orbit or use its controls. Vertical exaggeration affects the preview only. **Draw profile** samples a line across the site. Missing stations break the line, ascent and descent.

Use the source spacing and datum shown with the result. A denser preview cannot improve the source measurement. Check the source before using a profile or comparing elevations from different layers.

**Position** compares elevation with the mean of other cell centres in a circular neighbourhood. The default radius is 100 m. Differences of at least +0.5 m mark ridges and at most −0.5 m mark hollows by default. Change the radius or threshold to test sensitivity. Cells near the site's edge have no complete neighbourhood and stay blank. An enclosed gap of up to 1% of the circle (about 300 m² at 100 m) is bridged from the ground around it when averaging, so a few missing LiDAR cells do not blank everything within the radius. The missing cells themselves get no result, and larger gaps still blank their surroundings. A larger source cell may require increasing the radius.

**Storage** fills closed depressions to their spill elevations. Inspect depths, area and estimated static volume. The grid edge and missing cells act as drains. A result of zero is possible on a hillside. Resolution, interpolation and clipped edges can create or erase depressions. These values cannot predict rainfall, drainage capacity or flood timing. Each mode adds its measurements to **Terrain grid CSV**.

### Drainage

Expand **Drainage** to route flow over supported terrain cells. Choose a minimum contributing area as a percentage of covered terrain. **Outlet basins** shows the cells draining to each qualifying outlet. **Trace catchment** selects an upstream area. A zero snap radius keeps the picked cell. A positive radius picks the cell with the greatest contributing area nearby. The readout includes upstream area and **Drainage GeoJSON** preserves paths, outlets, enabled basins and the selected catchment.

Priority-Flood fills depressions before the D8 model chooses the steepest of eight downhill directions. Cells without a lower neighbour become outlets. Flat terrain, interpolation, site edges and data gaps can change or truncate the results. The water threshold is independent of routing. Neither calculation simulates rainfall, storage, drains or flooding. The [forestry road guide](forestry-road-design/drainage.md) describes the shared routing method.

## Saving and exports

| File | What it preserves |
| --- | --- |
| Project JSON | Site, whole existing and proposed inventories, floor height, colouring, floor ranges, named areas, live profile and pinned streets. Older projects open without the additional fields. Browser saves use the same schema. Opening a project starts fresh histories. |
| Studio GeoJSON and building CSV | The selected inventory. GeoJSON includes the site, whole intersecting buildings and proposed street bands when applicable. In-site footprint areas and supplied and estimated attributes are distinct. CSV guards formula-like text. |
| Site KML | 2D WGS84 placemarks in a styled folder each for the site, buildings and proposed street bands, written by the shared `src/lib/gis/kml.ts`. Floor ranges are kept as JSON text. |
| Site and street DXF | Layered 2D linework in metres. Site axes run east and north from the southwest corner of the bounds. Courtyards use hole layers. Proposed streets include centrelines. Street Plan shows zone and block outlines. Section shows levels and utilities at the cut. |
| Map PNG | Current map canvas with credits and the applicable legend or terrain caption. Sidebar charts, HTML markers and controls are omitted. At a tilt the scale applies at the centre. Above 60° it is omitted. |
| Site model OBJ | Whole intersecting buildings in local metres from the southwest corner of the site bounds, east on X and north on Y. For Blender, use Z up and −Y forward. Ground is flat at Z = 0. Missing heights use floors × floor height when known. Otherwise footprints remain outlines. Only the proposal includes street bands. |
| Building and street drawings | SVG for a building plan and section, or paired existing and proposed footprints. Street SVG and PNG use the current framing. Street OBJ is a surface model with +Y forward and +Z up. Zone CSV lists dimensions in order. Scaled street sheets use the selected physical paper size. |
| Analysis exports | Comparison CSV and GeoJSON, recorded-year CSV, ground sun points and time CSV. Site CSV and GeoJSON for shade, sightlines, site constraints, nearby records and travel access describe their inputs and limitations. |
| Terrain exports | Grid and profile CSV, contours and drainage as GeoJSON and a local OBJ surface at true vertical scale. |

Save locally by name or keep a portable project JSON. Map pose, basemaps, analysis switches, open panels, history and imported elevation files are session settings. Keep source elevation files separately. Browser storage is limited and specific to this browser and origin. Saves and recovery copies are kept in IndexedDB (`pgmaps-urban-studio-v1`), so a large inventory fits. Each tab keeps its own recovery copy, removed once its work is saved, discarded or undone. If an individual save is unreadable, the others still open. The studio has no account or shared server project.

## Verification

After the [toolkit and data setup](toolkit-extraction.md), run the checks from the PGMaps root.

```sh
npm run toolkit:build
npx tsc -b
npx vitest run src/pages/dev-urban
npx playwright test tests/e2e/urban-studio.spec.ts --workers=1
```

The **Verify Urban studio** workflow (`urban-studio.yml`) runs the same checks on a branch when started by hand. Unit and browser tests read the pinned City snapshots in `vendor/bcdatamapper`, so they need no data sync. The browser tests block external services, exercise the Dev library and direct routes, inspect rendered map features, verify edits and downloads and test the phone sheet. See [GeoToolkit’s API](../packages/geo-toolkit/API.md#site-planning) for the reusable calculations.
