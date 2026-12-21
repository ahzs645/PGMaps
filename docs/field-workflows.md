# Field mapping for natural resources crews

Review of PGMaps Field, QField and Avenza Maps on 11 December 2026. The working scenario is a crew taking a block map, access route and crossing checks into an area with no reception, then bringing its observations back to the office.

## What the crew can do

| Workflow | Reference | PGMaps Field on this branch | Next work |
| --- | --- | --- | --- |
| Take an issued map into the field | Avenza [imports registered maps](https://support.avenzamaps.com/hc/en-us/articles/4961897108628-Importing-maps-from-custom-locations) from local storage and other providers. | Open a GeoTIFF or a page of a georeferenced PDF, fit the sheet and check the phone position. Local PMTiles and downloaded street maps remain separate options. | Test actual map exports from QGIS and ArcGIS Pro, larger sheets, legacy registrations, numeric GeoTIFFs and seamless adjacent sheets. |
| Record the inspection | [QField forms](https://docs.qfield.org/how-to/project-setup/attributes-form/) use the QGIS project settings. [Avenza attribute schemas](https://support.avenzamaps.com/hc/en-us/articles/4961565761940-Attribute-Schema) can travel separately from observations. | Choose a versioned form on points, lines, polygons and tracks. Capture up to four individually captioned and annotated photos. | Add assignments and per-question changes to the manual team history. |
| Walk a boundary or access route | QField supports [digitizing](https://docs.qfield.org/fieldwork/data-collection/digitize/) and [tracking](https://docs.qfield.org/fieldwork/navigation-and-positioning/tracking/). | Move or delete vertices, optionally snap manual drawings to saved vertices within 5 m and check polygon crossings. Foreground and opt-in background tracks include sample time and reported accuracy. | Test screen lock, interruptions and battery drain on physical devices. Add segment snapping. |
| Check position quality | QField's [GNSS workflow](https://docs.qfield.org/how-to/navigation-and-positioning/gnss/) includes external receiver support. | Use phone GPS or a foreground GPSD WebSocket bridge and check the map against a known point. The PDF fit check measures the map transform only. | Test under canopy, Bluetooth receiver integration, position averaging, accuracy gates and project-specific datums. |
| Exchange work with GIS staff | [GPX 1.1](https://www.topografix.com/GPX/1/1/) models waypoints, routes and tracks. [GeoPackage](https://www.geopackage.org/spec/) stores feature tables in SQLite. | Choose GeoPackage tables and zipped Shapefile layers on either client. Open simple WGS84 GeoJSON, road map notes and GPX. Export GPX on either platform and GeoPackage from Explorer. | Test editing and re-export in QGIS and ArcGIS with representative crew files. |

## Recommended division of work

| Task | Field app | Website |
| --- | --- | --- |
| Prepare a survey | Keep blank templates on the device and make small revisions. | Define IDs, labels, ranges and choices, preview answers and save a versioned JSON file for the crew. |
| Collect evidence | Use the camera, device location, present map or offline PDF or GeoTIFF. Mark each photograph separately. | Review captions, shapes and answers on a larger screen. Add local photographs and new features. |
| Send a quick location | Preview a link for the view, a single item or all items. | Open and review copies, edit geometry, send a new link or export a file. |
| Return a complete survey | Save the original field file. Review matching IDs before replacing any local work. | Retain the original file and export typed GeoPackage columns for GIS analysis. |

### What transfers from the GeoLibre comparison

The reference is the supplied GeoLibre source tree, under `apps/geolibre-desktop/src`. These are code comparisons. The PGMaps browser and desktop shell both run Explorer. Field uses the same form, geometry, coordinate conversion and project readers through `src/lib/fieldNotes`. File picking, local storage and sharing stay on each platform.

| Workflow | GeoLibre code reviewed | PGMaps decision |
| --- | --- | --- |
| Departure | `lib/offline-package-coverage.ts` tracks missing tiles and incomplete layers. | Check the actual local maps against paths and inspection sites. The phone can also check downloaded data and dated snapshots. |
| Return | `lib/geojson-zip-export.ts` collects exportable layers from a project. | Match records by ID to a chosen project file, or select an issued pack for a point return. Preserve photos in Field GeoJSON. |
| Repeated inspections | `lib/field-collection-defaults.ts`, `lib/field-collection.ts` and `components/layout/FieldCollectionRelated.tsx` cover defaults and related records. | Keep the form for another capture. Save a parent ID per related question. Multiple visits can refer to one parent. PGMaps does not run QGIS expressions or manage relational database tables. |
| GIS files | `lib/geopackage-drop.ts`, `lib/file-io/shapefile-zip.ts` and `lib/raster-subset-export.ts` separate vector and raster work. | Import editable vector copies on both clients. Open GeoTIFFs directly in Field or Explorer. Both use the same image and registration checks and can exchange the resulting map in a project ZIP. |

### One form definition

[ODK XLSForm](https://docs.getodk.org/xlsform/) separates named questions, choice lists and form settings. [ArcGIS Field Maps Designer](https://doc.arcgis.com/en/field-maps/latest/prepare-maps/configure-the-form.htm) supports required fields and conditional visibility. PGMaps uses a smaller data-only definition. The single question sheet below is shorthand for its JSON format. The visual editor builds a single equality condition per question. The same rule works in the optional fifth text column, for example `review | Review date | date* | | blocked=Yes`. Only earlier yes/no and choice questions can control visibility. Changing a parent clears answers throughout the hidden branch. Importing an XLSForm workbook and evaluating arbitrary expressions remain outside this format.

```text
site | Site ID | text*
structure | Structure | choice* | Culvert, Bridge, Ford, Other
width | Channel width (m) | number | 0,
blocked | Blocked | yesno
review | Review date | date
```

Use **Forms and links** on the phone or **Manage forms** on the web. Start from Forestry, Stream crossing, Inspection or Site visit, or create a new form. A star makes a question required. Use a stable lowercase ID for each question and change the version when revising the form. Each observation stores its definition with its typed answers. Blank JSON and form links carry no answers. The web list lasts for the session. Download its JSON before leaving. Device copies work offline.

Try **Site visit**. Choose a saved record, enter a width and a depth, then **Save & next**. On the phone, tap a new point or use **Record here** with a new GPS fix. In Explorer, start the next drawing on the map. The form stays selected. Locations, titles, attachments, links and entered answers start empty. Use ordinary Save when editing or recording a track.

Use `recorded` for the observation date in UTC, `accuracy` for the reported GPS accuracy in metres and `related` for a saved record ID. A manual pin has no GPS accuracy. A `calculated` question accepts two earlier numeric IDs and one arithmetic operator in column four, for example `area | Cross-section | calculated | width * depth`. Chain questions for additional steps. Missing inputs and division by zero leave a blank result. A required blank prevents saving.

### Map and photo markup

The shared Field library supplies the shared map note types, palette, map arrowheads and project annotation reader. Geographic marks use longitude and latitude. The same pin, line, sketch and area primitives on a photograph use fractions of image width and height. The app draws its controls through Expo UI and displays the same local SVG editor as Explorer. On a map, the photo belongs to its observation. A pixel inside an ordinary photo has no known ground position. Opening a road project extracts its map notes only and leaves the source project unchanged. Road Design still takes point checks by KML or KMZ, with the lead photo in KMZ. A field file keeps every attachment.

On the web choose **Explorer → Field notes → Manage forms → New form**, or **Road Design → Map notes → Field forms** on a geographic plan. Drag the grip, use the arrow buttons, or enter rows. Select a preview width, rotate it, or set Custom to 240–2,560 CSS pixels per side. Responsive uses the available preview area. Try conditional answers without adding a record. These are web layouts. The phone uses the same field order, rules and validation with native pickers and text controls.

In Road Design use **Import field notes** and review matching IDs before merging. Edit a note to attach a completed form or marked photos. **Download notes** returns editable Field GeoJSON. The original annotations remain separate from engineering calculations. A project save includes the original image files and answers. Keep a separate Field copy if the project will be edited in an older release. Each plan accepts up to 300 annotations, 2,000 vertices per shape, 20,000 vertices overall and 1,000 characters per note. An unsupported shape or oversize import fails as a unit.

### Sharing and field positioning

A Field URL uses the Explorer fragment `#field=v1.` followed by compressed JSON. The web page previews a copy and offers **Open in PGMaps Field**. A phone can also paste a link under **Notes → Forms and links**. Map links contain exact positions, timestamps, titles, note text, categories and styles for included items. Anyone with the link can read it. Camera-only links omit all items. An import assigns new IDs. Large transfers, photos, track samples and form answers use the field file. No server stores the shared payload on behalf of the sender. This format does not transfer arbitrary layers, projects, analyses or other tools' URL settings.

Import GPX logs from a receiver to bring in waypoints, routes and separate track segments. GPX export writes lines and closed polygon outlines as tracks. Field GeoJSON retains polygon semantics and recorded accuracy. **Measurements → Record a GPS track** stops in the background. **Start background track** separately requests background permission using [Expo Location](https://docs.expo.dev/versions/v58.0.0/sdk/location/) and [TaskManager](https://docs.expo.dev/versions/v58.0.0/sdk/task-manager/). Phone GPS fixes are journalled in the app's private SQLite database. Return to Measurements to stop and save or discard. Interrupted recordings can be reviewed there. The phone may interrupt location updates. Check permissions, screen lock and battery on a physical device.

For [external positioning](https://docs.qfield.org/fieldwork/navigation-and-positioning/gnss/), the app accepts a user-specified secure WebSocket bridge that pushes one [GPSD TPV report](https://gpsd.gitlab.io/gpsd/gpsd_json.html) per message. Supply UTC time, longitude, latitude, mode 2 or 3, and horizontal error in metres as `eph` or both `epx` and `epy`. It ignores stale and low-quality reports and keeps phone fixes separate until disconnect. There is no direct Bluetooth, USB, NMEA or correction service. Verify the receiver's datum and accuracy conventions in the field.

### Editing GIS copies and syncing with a team

**Open field notes** accepts GeoPackage feature tables in WGS84 (EPSG 4326) and BC Albers (EPSG 3005 and 3153). Both readers check the declared spatial reference, work on a read-only copy and convert to WGS84 with new local IDs. Select the tables to import, including the parent table for related inspections. Load the original blank template first to recover named answers. Other scalar columns become questions on a generated form. Export a new GeoPackage in Explorer. Column names and types may change. Keep Field GeoJSON for a return trip with photos and original IDs.

For Shapefiles, ZIP the matching `.shp`, `.dbf` and `.prj` parts together. Keep the `.cpg` for text encoding. Include multiple sets to choose layers. Both formats support 2D points, single lines and single-ring polygons. Prepare multipart, holed, measured or elevated features in desktop GIS first. Limits are 64 layers, 2,000 selected features and 40 questions per form. A ZIP can contain up to 256 recognized parts totalling 32 MiB unpacked.

Under **Team revisions**, open the latest team file, select a version, review the counts and merge or keep both. A missing note never deletes a local one. Save a new revision to a shared folder or send it manually. Confirm that all local notes belong in the file. Each full snapshot includes locations, answers and original photos, including older versions of removed items. Keep files private. The active history stays in memory until detached or the session ends. A file holds ten revisions or 32 MiB. Detach to start a new file. Coordinate edits before publishing, as this workflow provides no automatic network sync, account permissions, branch detection or per-field conflict resolution.

### One offline field project

1. On desktop, go to **Explorer → Field notes → Project files**. Enter a name. Add a Visual Quality scene, or use **Prepare offline terrain**. Select the camera location and height above ground, check the lens angle and choose the area. The wide grid covers 180 km at 225 m spacing. The 50 km and 10 km grids trade distant ridges for more detail. Terrain preparation requests AWS Terrain Tiles for the area. The photo stays local.
2. Use **Add terrain or photo layers** for editable views. Open **Offline maps** to attach streets, a GeoTIFF or a georeferenced PDF. **Download project** writes one file. A `.pgmaps.json` holds the map position, records, tracks, shapes, embedded photos, ink, camera settings, templates, answers, optional terrain and up to eight photo layer views. With attached maps the file becomes a `.pgmaps.zip` containing this JSON and the maps. Remote services and team revision history stay separate.
3. On the phone, go to **Field → Notes → Offline project → Open project**. Review the summary and choose **Merge project**. Matching record IDs are replaced after confirmation. Other records stay local. Conflicting form versions stop the import. The same steps work in reverse on desktop.
4. A fresh export includes the current collection. After opening a file, only its records and templates plus new work are included by default. Check the counts before sharing. The file contains precise locations, original photos and potentially identifying metadata. Markup cannot redact the originals.
5. Save a new copy after editing and before leaving the app. The phone saves observations separately. Reopen the package to restore its terrain, photo views and offline maps. Coordinate replacements with teammates and keep a backup. There is no automatic sync.

#### Before leaving and on return

Use **Check offline readiness** in Project files or Offline project. It checks the opened project's inventory, map files, form templates, links, points, path segments and polygon edges. Adjacent maps can cover different parts of a route. Switch maps manually. A clipped street area can fail the rectangular tile check even when the planned route is visible. This check does not verify polygon interiors or every pixel.

Field also checks original photo files, the active road pack's centreline and inspections, and the areas chosen under **Required downloads**. It starts with the active download. When using a saved PDF or GeoTIFF as the device basemap, Field verifies the image and any elevation grid and counts the map extent on this device. Check the map visually for gaps inside that extent. Attach the sheet to include it in a shared project. The selection applies to this check on this device. It checks stored records, linked street files, terrain archives and dated condition snapshots. Refresh flagged snapshots. Downloads stay on the phone. Attach any streets the recipient needs separately. Live layers and standalone library items are outside this check. Open the saved copy in airplane mode and inspect the route at working zoom before departure.

For a complete return including new work use **Preview and save project**. To return just the records listed in a specific file, choose **Open project** and **Preview matching GeoJSON without merging**. Review missing records. The export uses current device values for matching IDs and omits new IDs. To return road observations, use **Export by field pack** in Notes. GeoJSON keeps all photos and answers, KMZ keeps the first photo per point and KML omits image files. Replace unreadable photos before exporting a format that includes them.

#### Offline maps inside the project

- To keep a map on the phone, use **Field → Packs and basemaps → Import GeoTIFF** or **Notes → Open field notes**. To attach a file directly to a project, use **Offline project → Offline maps → Add GeoTIFF** in Field or **Offline maps → Add GeoTIFF → Add map to project** in web or desktop Explorer.
- Choose a north-up GeoTIFF with a top-left tie point. Explorer and Field read 8-bit greyscale, RGB and unassociated RGBA, plus single-band 16/32-bit integer or 32/64-bit floating-point elevation. Supported coordinates include EPSG 4326, 3005, 3153, 3857 and [supported UTM zones](../src/lib/geo/projectedCrs.ts), including BC's EPSG 3157. The limits are 512 MiB, 268,435,456 source pixels, 128–65,536 pixels per side and 16 MiB per decoded block. Crop long strips if the prepared short side falls below 128 pixels.
- Field keeps a registered JPEG up to 4,096 pixels per side and nine megapixels. Large imagery can use built-in overviews. The display registration check samples displacement against a 3 m limit. Look for gaps in grey and verify alignment against a landmark. The display check excludes source accuracy, cell size and GPS uncertainty.
- Tap an elevation map in Field for the value at that location. Field applies the band's scale and offset, preserves no-data holes and reports source units if the file does not specify a vertical unit. Large grids retain the nearest source cell to each new cell centre, up to 4,194,304 Float32 values. The saved map shows the new spacing and labels reduced readings **Sampled elevation**. Small features and gaps can disappear between samples. Keep the original GeoTIFF for analysis.
- Image-only GeoTIFFs use map reader version 3. Projects with elevation samples require version 4. They include the registered image plus the grid and its georeferencing, so readings work offline in Field. The **3D terrain** scene remains separate. When a project's saved centre falls outside its active offline map, Explorer and Field fit the map when opening it.

- In Explorer, zoom to the area, choose regional or detailed coverage and select **Download streets** followed by **Add map to project**. Downloads include OpenFreeMap vector tiles through zoom 12 or 14 and five local label ranges. Each area is limited to 512 tiles and 40 MB. On the phone, download an area with streets first, then choose **Add saved map**. Coverage ends at the selected area. Check the intended route while offline.
- Choose a page and **Add georeferenced PDF**. A newly attached document includes **every page of the original PDF**, plus a cropped, registered image for displaying the selected map offline. Review all pages before sharing. A PDF page from the device's saved sheet library includes only its registered image. Use projected ISO GEO maps up to 32 MB and eight pages. Scans without registration, rotated pages and maps with excessive position error are unsupported.
- **PDF resolution** defaults to **Standard** for one registered image up to 4,096 pixels on the longer side and 9 megapixels. **High** renders four separate JPEG tiles directly from the page, up to 8,192 pixels across the longer side and 36 megapixels in all. A smaller overview stays underneath while the tiles load. The tiles share edges in Web Mercator. All four are resident while the map is active, so use Standard on devices with limited memory. Zooming beyond the selected resolution enlarges the saved pixels.
- Select a map to display it and fit its bounds. Switch back to the regular basemap for online work. The project remembers its active map. Removing a map leaves the original download and existing project files intact.
- Open the PGMaps ZIP directly. It holds up to 16 maps and 256 MiB in total. The JSON portion has its own 32 MiB limit, including photos and terrain. PGMaps reads individual entries and checks their sizes and checksums. It writes the original buffers in uncompressed ZIP entries. The selected maps still occupy memory. Keep the original ZIP unchanged during transfer. Older projects open as before. Projects using high resolution or more than eight maps require the version 2 map reader.

In the **Markup** tools, choose **Edit**. Tap a mark, or cycle through overlapping marks with **Next**. Drag it to move, resize with the minus and plus buttons, change its colour or edit the text. **Undo edit** and **Redo** apply to this editing session. The original photo stays unchanged.

### Visual Quality on the phone

Open a photo in a note. Use **Align with project terrain** on the phone or **Align 3D outlines** in Explorer. You can also load a Visual Quality scene JSON. A new photo can supply GPS, a true heading and a lens estimate. When a photo taken in Field lacks GPS, Field can use the fix from opening the camera if it is still within 20 seconds and reports an accuracy of 30 m or better. This fallback never applies to library images. **Camera** lets you choose the scene position, map centre or an available photo position. Use GPS altitude only for a known airborne view. Ground views use height above terrain.

**Calibrate camera** searches for heading, pitch, roll and vertical field of view near the initial lens setting. Open **Camera** to choose the search radius. **Nearby** samples eight positions at a distance of 15–80 m depending on the terrain grid. **250 m** adds rings at 125 and 250 m. **1 km** adds rings at 250, 500, 750 and 1,000 m. Each ring samples eight compass directions. The wider searches take longer. A position change needs better agreement on a second set of skyline samples. Competing headings or widely separated locations can prevent a suggestion. These are sampled viewpoints around a starting location. The method needs a distinctive visible ridge and terrain covering the area.

**Radial** adjusts the overlay near the image edges. Zero disables the correction. The range is ±8% of the radius at the image corner. Positive values push the overlay outwards. Automatic calibration tests 2% steps only when the skyline reaches both sides, and requires better agreement with held-out samples. Use **Reset distortion** for a rectilinear overlay. The original image stays unchanged. This single radial term cannot model every lens or digital crop. **Match skyline** keeps the position, lens angle and radial setting fixed.

Use **Preview match** to compare landmarks, then **Keep alignment** and save the note. A different terrain grid leaves the stored alignment inactive. Field GeoJSON carries per-photo settings and capture locations. The project file also carries the terrain.

Tap the photo to estimate the first ground intersection. **Show on map** locates it on the main map. Tap the north-up terrain map or choose **Find map centre** to project a point into the photo. The blue marker shows the camera. Gold outlines show scene openings and cyan outlines show field polygons. A point behind terrain, outside the frame or on unknown ground may have no visible marker in the photo. A standalone photo layer view uses image coordinates and cannot establish a geographic position by itself.

Both clients run the same WebGL renderer. The phone hosts it through a local [Expo DOM component](https://docs.expo.dev/guides/dom-components/). The reader accepts v1 inner grids up to a million posts in files up to 32 MiB. It simplifies terrain, depth tests sampled outlines and omits trees, buildings and distant scene grids. Missing terrain, vegetation, cropping, lens distortion and approximate camera positions can all affect the preview. Treat ground picks as estimates. Never infer visibility from a missing outline.

Before porting matching to native code, profile cold load, gesture frame time, memory, skyline search and reprojection error on the same synthetic scenes on iOS and Android. If matching dominates, keep an isolated numeric interface with calibrated camera inputs, candidate poses and residuals. Compare compiled results against reviewed web results before accepting any pose. The form and scene controls stay independent of that implementation.

## Device acceptance run

1. Prepare a synthetic or authorized map with several independently known grid intersections. Keep actual field plans, place names, photographs and coordinates outside the repository.
2. Import it through Files on iOS and the Android document picker. Verify the centre and edges at multiple zooms. Check the off-sheet warning and ensure a plain PDF is rejected. Compare the original file before and after deleting the local sheet.
3. Download the project map and guide, with streets if needed. Enable airplane mode, force quit, and reopen the app. Check polygons, labels, legend, pins and feature details. Move beyond the saved extent and confirm the app describes the missing coverage.
4. Record a point with and without a pack, draw a boundary, and walk a known line. Check denied location, poor accuracy, screen lock, low storage, interrupted imports and reopening. Save tracks before quitting.
5. Share a field notes file containing a point and a polygon with a marked photo. In desktop **Explorer → Field notes**, change the caption, add a stroke and draw a line. Download the file. Open it in **Field → Notes**. Check the count of matching items, cancel once, then replace matches. Reopen after a restart and verify both strokes, geometry, the edited caption and unrelated local notes. A file includes unredacted photos and exact locations.
6. Inspect the GeoJSON in a desktop GIS and import the KML or KMZ into the road designer. Check IDs, coordinates, photos and units. Reconnect, check versions and confirm the original snapshot stays available until removed.

The simulator verifies file import, persistence, simulated position, measurements and selected project interactions. A physical-device acceptance run remains outstanding. See [mobile setup and implementation limits](../apps/mobile/README.md).
