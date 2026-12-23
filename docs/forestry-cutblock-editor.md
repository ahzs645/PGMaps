# Cutblock editor and standards unit builder

In **Forestry tools**, open **Cutblock editor** (`/dev/forestry/cutblock-editor`) or **Standards unit builder** (`/dev/forestry/standards-unit-builder`). Both open the same local project. The June 2018 BCTS Spatial Edit Intro training exercise for blocks informed the record, polygon construction and unit workflows. These tools support local planning. They do not connect to LRM or certify current submission rules.

The commands sit on the same ribbon as road design. Each tab (**File**, **Blocks**, **Units**, **Review**) opens its settings beside the map, or as a sheet from **All settings** on a phone. **Ribbon** in the tab row switches to Guided mode, which keeps the steps in a sidebar.

## Try a real block

1. On **File**, choose opening **1665275** and press **Open BC example**. Opening an example replaces the current draft. Save a project file first if you need a separate copy.
2. Select **Units**. The example has one road. Enter **25 m each side** for a **50 m total** corridor. Press **Preview units**. You should see 4.041 ha permanent access in amber and 10.999 ha productive in green, within a gross block of 15.040 ha.
3. **Apply changes**, then open **Review**. Export the blocks and units separately. Try **Undo** and **Redo**, or reload the page to check that the applied units and road settings survived.
4. Try **1721447** for a multipart opening with two sections. Both are preselected in this example. At 10 m per side the results are 1.881 ha access and 35.812 ha productive. Opening **1593315** has a real self-intersection. Zoom to the flagged point and inspect it before editing. A project draft can retain the fault. Final polygon exports and handoffs remain disabled.

## Working with a plan

**Reshape or split** on the Forestry page opens the plan’s blocks and roads here beside any work already open. Undo removes them. **Schedule selected block** or **Send all blocks to the plan** in Review returns them, and the planner matches each one to the block it came from. **Net area** opens one block with its road in the Units step. Apply the units to keep the split as a saved check.

## Drawing on open ground

**Find ground to log** (`docs/forestry-open-ground.md`) hands an area over with **Draw here**. The editor opens on it with the closed ground in grey, stands led by aspen, birch or cottonwood in yellow and the streams in blue. **Show what is closed** hides them. They stay until the page is reloaded and are not saved with the project. Closed ground is a guide on 20 m cells: it does not stop you drawing over it.

## Working with your own data

- **Import into** chooses cutblocks, road or stream lines, reference polygons, or units for the active block. Use WGS84 longitude and latitude GeoJSON or a zipped shapefile with projection information. Spatial imports are limited to 30 MiB and coordinates in or near BC. Geometry calculations use two dimensions in BC Albers (EPSG:3005). The displayed location is the centre of the Albers extent converted to latitude and longitude. A concave block can have an extent centre outside its boundary.
- The **Basemap** button also turns on hillshade, contours with their heights, and slope (30 to 45% and over 45%), under your blocks. All three use the finest ground there is in each place (`src/lib/groundElevation/`): a LiDAR file you add, then NRCan's live 1 m LiDAR, then general elevation about 20 m across, where a short pitch or a gully does not show. Where they meet, only the general ground is eased, over 12 m for each metre the two disagree (25 to 150 m), so the LiDAR is never altered. Contours keep to what each source holds: 20 m apart on general ground (10 m if you choose), and 10, 5 or 2 m by zoom on LiDAR (1 m if you choose). The settings icon under the layers opens **Elevation**: use general ground only, tint where the LiDAR is, download LidarBC's files for the view and add them. LidarBC does not let a website read its files, so they are downloaded and added by hand. Added files stay in this browser (`pgmaps-ground-files-v1`) and are not uploaded. The choices are kept in this browser too (`src/components/ui/map-ground-overlays.tsx`).
- With one of the three on, the download icon beside it opens **Export contours**, for ArcGIS Pro or QGIS (`src/components/ui/map-ground-export.tsx`, `src/lib/groundElevation/groundExport.ts`). It takes the ground in the map view, whatever the map itself is set to: mixed, LiDAR only (left empty where there is none) or general only. Contours come as a GeoPackage, whose lines carry their height, or a zipped shapefile, in WGS84, with `elev_m`, `major` (every fifth line), `interval_m` and `source` (LiDAR or General) on each line. General lines stay at least 10 m apart. **Elevation raster** is the ground itself as a GeoTIFF in BC Albers (EPSG:3005) with cells of 1.5 m or more, for the program's own hillshade, slope or contour tools. The export reads at most 64 tiles, so a wider view is read more coarsely (the closest spacings go), and past that it asks to zoom in. It waits for all of the LiDAR and stops with a message if NRCan does not answer, so a file never holds general ground in place of LiDAR that was not read.
- The location button (`MapLocate`, also on the block planner and the open ground map) shows your position with a ring for how far off the GPS may be, and moves the map with you until you drag it. When the signal drops it keeps your last place in grey and goes on listening. The position stays on the device.
- The editor opens and works with no network after one online visit ([Offline tools](app-updates-and-caching.md#offline-tools)).
- **Blocks** lets you draw a new boundary or create an empty record, then link a reference using **Pick and copy** on the map. Leave the new ID blank to replace the active boundary. Use **Reshape** to drag corners on the map, by mouse or finger, or to pick a vertex, move or remove it, or insert the following midpoint. One change can take several corners. Snapping uses nearby vertices within ten screen pixels. Inspect the dashed previous boundary and hectares before applying changes.
  - A line over the map follows the drag with hectares and how far it is **across** at the widest: the diameter of the largest circle that fits inside the boundary, stopping at any island left standing. The circle is drawn on the map. Its radius is how far the farthest ground is from an edge. Press the width for the distance between the two farthest corners and for the limit.
  - **Most metres across** starts blank. Past it, the line turns red and says by how many metres. It never says an order is met.
  - Where the block is on a winter range whose order gives a width, that number shows beside the width and is offered with the limit: 250 m for mule deer orders U-7-002, U-7-010 and U-7-013. The Omineca moose order asks for no point more than 125 m from a reserve or security cover, which is 250 m across only where the trees left on every side are cover. Reshape sends the block’s outline to DataBC to find the range, unless automatic lookups are off on the Forestry page.
- Select only the source lines and polygon edges you need. **Flatten** makes enclosed pieces from that linework and the active boundary. Toggle the pieces to keep. **Split block** requires a cut through the boundary and assigns the remaining pieces to a second ID. **Explode multipart** uses disconnected parts as the pieces. An existing second ID must have no shape. **Merge blocks** keeps the active ID and clears the other shape. Resolve any units on the second block first.
- **Clear shape** resets recorded hectares to zero. **Remove shape record** preserves the parent’s recorded area. Both actions remove dependent units after review and retain the block ID. Changes to a retained parent boundary trigger a fresh check of its existing units. Resolve conflicts by correcting the boundary, clearing and rebuilding units, or importing corrected units.
- The two routes share one browser draft. Applied changes autosave when storage is available. Up to 30 undo steps remain in the current session. **Save project** retains the records, temporary lines, comparison selection, references, applied unit settings and projected coordinates. Save a file before changing devices. In-progress previews and undo history stay in the current session.

## Building units and checking coverage

Use drawn roads or import centreline features. Road Design exports are filtered to `kind = alignment` when present. Choose the intended alignment IDs when a file contains alternatives. Temporary cutting lines stay out of road buffers and line exports.

The builder buffers each selected section with round caps and joins, using eight segments per quadrant. It dissolves junctions and clips the result to the parent as `NPPERMACC`. Optional exclusions use the remaining land in reference-list order, tagged `EXCLUSION` with an `EX-` ID. The remainder becomes `PROD`. Disconnected pieces share a unit ID. Holes remain outside the allocation. A complete miss or a buffer leaving no productive land stops this two-class workflow.

The editable 25 m distance comes from a training example. A road that came from your plan with a width uses half of it each side instead, and one without a width starts empty. Confirm actual widths and classifications. A 20 m total corridor in Visual Quality corresponds to 10 m on each side here. Productive hectares alone do not establish merchantable area.

**Review** checks all shaped project blocks and any explicitly chosen comparison polygons. It does not query a provincial inventory. A shared edge is allowed. Invalid geometry, peer overlap, unit overlap, gaps and spill are reported separately. Select an issue to zoom to its location. Comparisons ignore round-off up to 0.00001 m² per overlay result. A failed overlay stops validation. Blocks without units may be exported on their own. Empty records are omitted from spatial layers and retained in the CSV and project.

| Output         | Contents                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| Blocks GeoJSON | One feature per shaped block with `BLOCK_ID`, `GROSS_HA`, extent centre, source and harvest context                |
| Units GeoJSON  | Separate features with `BLOCK_ID`, `SU_ID`, `SU_CODE`, `AREA_HA`, plus buffer distance and road IDs when generated |
| Lines GeoJSON  | Persistent linework with names                                                                                     |
| GPS file (GPX) | Every saved boundary and permanent line as tracks, each ring its own segment, for a GPS or a phone map app         |
| Review CSV     | Recorded and calculated hectares, productive and access totals, comparison selection and issues by block           |

The four handoffs use the receiving tool’s existing file importer with **only the block polygons**. AVAST and THLB receive candidates and assessment areas. Visual Quality adds scene targets. Road Design adds the polygons as proposed cutblocks in the open project and locates the incoming area. Even historical examples are treated as proposals here. Check that the loaded terrain covers the area. Handoffs do not run an assessment.

## Verification

Reusable geometry, vertex editing and history are exported by [GeoToolkit editing](../packages/geo-toolkit/src/editing/index.ts). The [forestry model](../src/pages/dev-cutblock/model.ts) owns ID, area, classification and validation policy. [Unit tests](../src/pages/dev-cutblock/model.test.ts) cover shared edges, crossing roads, holes, multipart results and equal-area gap and overlap errors.

The [BC block–road reference set](https://github.com/ahzs645/PGMaps/tree/db9991c79391248928a88f2f95ffb7660519a344/examples/forestry/access-history/reference-pairs) contains BC Ministry of Forests FTEN cutblock polygons and road section lines from six districts, retrieved 2026-11-09 according to its source notes. The [three included examples](../src/pages/dev-cutblock/examples.json) retain the source block and built-road coordinates with reduced labels. The full run used only the `block` and `built_road` roles. Pair IDs below are FTEN object IDs.

| Historical check                     | Observed result                                                                                                                                            |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input validity                       | 347 pairs. Both engines rejected self-intersections on 1065292 and 1174326.                                                                                |
| Partition and merge                  | 345 valid blocks, including 52 multipart. Real roads made separate faces for 54. The other 291 used a controlled north–south cut through the largest part. |
| Merged boundary vs source            | Maximum symmetric difference 0.00005843 m²                                                                                                                 |
| Corridors at 10 m and 25 m each side | 690 attempts. The 10 m buffers missed 1030180 and 949393 in both engines.                                                                                  |
| Independent unit comparison          | 688 partitions, 1,376 units. Maximum symmetric difference 0.00007798 m² and maximum absolute area error 0.00000352 m² per unit.                            |

The independent checker projects the original coordinates with PROJ and constructs each corridor and unit in Shapely/GEOS. It verifies actual polygon footprints with a 0.1 m² per-geometry failure threshold, including the split and merged boundaries. This measures computational agreement. The historical set does not document approved SU boundaries or surveyed road widths.

### Repeat the checks

The [manual Actions workflow](../.github/workflows/forestry-cutblocks.yml) runs these checks against a production build and attaches the comparison summary and browser report.

Run from the PGMaps root with initialized submodules, npm dependencies, Chromium, and Python with Shapely 2.1+ and pyproj. The pinned PGMaps data revision must exist in the local Git object store. Fetch it if needed. The full reference set is read from that revision without changing the checked-out source.

```sh
npm run toolkit:build
npx vitest run src/pages/dev-cutblock src/spaRoutes.test.ts
npx playwright test tests/e2e/forestry-cutblocks.spec.ts --workers=1

mkdir -p tmp
revision=db9991c79391248928a88f2f95ffb7660519a344
git fetch origin "$revision"
git show "$revision:examples/forestry/access-history/reference-pairs/reference-pairs.geojson.gz" > tmp/reference.geojson.gz
npx tsx scripts/forestry/cutblock-backtest.ts tmp/reference.geojson.gz > tmp/checks.jsonl
python3 scripts/forestry/cutblock-reference.py tmp/reference.geojson.gz tmp/checks.jsonl
```

The [browser suite](../tests/e2e/forestry-cutblocks.spec.ts) exercises real map clicks, rendered unit colours, file imports and downloads, a 360 px layout and all four handoffs. It substitutes a blank basemap and empty BC web-service responses for external context so that remote cartography and service availability do not determine the results.
