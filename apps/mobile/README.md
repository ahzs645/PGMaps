# PGMaps Field (experimental)

PGMaps Field is the Expo and React Native client for PGMaps. **Explore** shows the current map,
**Maps** switches among the 27 public destinations, **Saved** holds favourites and downloaded
areas, and **Field** opens field notes, measurements, offline sheets and road reviews. The designer issues a road to a crew from
`/dev/forestry/road-design` (Review → Field review → **Issue field pack**); the crew opens that
pack on the phone, records what they find against its checks, and shares the observations back
as KML, which the designer's **Import observations** reads. The loop and its rules are in
[`docs/forestry-road-design/field-review.md`](../../docs/forestry-road-design/field-review.md).

The [iPhone 17 simulator walkthrough](#simulator-run-11-december-2026) covers light and dark appearance.
Physical camera, GPS, sharing and airplane mode checks for both platforms are listed under
[First device run](#first-device-run).

To [release a beta from main](TESTFLIGHT.md#release-from-main-with-a-git-tag), push a new
`field-testflight-` tag on the tested commit. Xcode Cloud runs **Release** and distributes
the build to both TestFlight groups. [Manual starts on main](TESTFLIGHT.md#manual-release)
remain available. The Mac mini (`ios-mini`) is the fallback
for releases and the default for simulator tests. Do not use EAS Build.

## Map data delivery

Field accepts vector archives under `https://data.map.ahmad.sh/` in [project sources](src/projects/sources.ts). Keep that hostname and the PMTiles byte range contract. Field shares [one R2 read budget with web and desktop](../../docs/r2-read-budget.md). The team receives warnings at 500,000 and 800,000 reservations. After 1,000,000, new origin reads return 503 until the 18th at 00:00 UTC. Counter failures can also return 503.

Check Remediation results, the CANUE map, ParcelMap and a Canada administrative divisions story on the simulator. Test an uncached area as well as a repeat visit. A saved area may still work when live reads fail. Keep existing downloads and avoid aggressive retries or alternate bucket URLs. From the repository root run `PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test -- liveMaps`, then follow the iOS verification instructions.

## What this version does

**Maps → Experiments → Cloudburst** opens a 3D relief map. Search Maps for
“Cloudburst” to go straight to the entry. Hold and release a cloud, pour along
a path or soak the whole area. Pinch, twist or pan with two fingers. **Drain**
clears added rain. **Map settings → Animate water** pauses river motion.
Search the gallery by name, enter coordinates, paste a Cloudburst link or
choose **My location**, which uses Field's foreground fix. The terrain and
street tiles require a connection. [Cloudburst](../../docs/cloudburst.md) explains
what the water represents and how to run the browser and OpenPeach checks.

In **Maps**, tap the magnifier to reveal the search field and filter maps and downloads in place.
Close search to clear it. On the live map, the magnifier opens a sheet for places and layers
in that map. Tap the map title for the current results and tools. Tap a cluster to zoom in or a record to inspect its details. Save a favourite, share a web
link or [download records and basemaps](#basemaps-and-offline-areas). A favourite remembers a location
and mode. On reopening, an exact name and location match brings up that record. Otherwise the
map returns to the saved view. A download stores a dated copy on this device.

**Map layers → Forestry tools** compares two BC sites. **Blocks** schedules proposed boundaries
and compares harvest delays. **Road** fits a horizontal alignment and lets you issue station
checks to this device. Use saved drawings or place points at the marker. Share the plan or road
project before leaving Field to continue in the web designer. Saved field packs persist separately.
Road projects reference regional terrain for the designer to load. Ground review, engineering and
legal review remain separate steps.

**Back and swipe gestures.** On iPhone, hold the bottom bar and slide to a different icon.
Lift to open the selected tab. The active map title opens
the current results. Opening Projects there returns to the live map. Opening it through Maps
returns to Maps. Saved places and individual download details use the same page history.
Swipe from the leading edge to return one page. Android uses system Back and a toolbar arrow.
Map tools, tables and area previews stay over the map.

Tap the legend arrow to switch between compact and expanded keys. Tap a layer row to hide or
restore it. Measurement bands explain colours. Tap the legend title for settings. The scale
uses the same sampling, units and line or block styles as the web. Preferences stay on the device.
When adding a field point, tap **Place** to see its WGS84 grid reference. For independent
points, edit latitude and longitude in decimal degrees or restore the original fix before saving.
Manual coordinates clear the GPS accuracy. A linked point keeps its feature location.

**Map details.** Search, overlapping features and the detail sheet share the presentation rules
in `src/lib/mapApps/featureDetails.ts`. The sheet leads with the selected reading or main facts.
Directions are available for food facilities, public chargers, stops, parks, trails and amenities.
A park pin marks the centre of the mapped bounds. A trail pin marks the start of the drawn segment.
Neither identifies a confirmed entrance.

**Food Safety.** Open a facility for its address, hazard rating and directions. Distance is a
straight-line estimate when a position is available. On iOS choose Apple Maps or Google Maps.
On Android the system handles the destination. Under **Inspections**, tap a visit for findings.
Choose a second facility to compare or choose a total to colour the map. Totals cover all recorded
visits. A missing count is shown as unknown.

For mapped records, choose **Near me** to rank the filtered list by the last foreground position,
or **Nearest to map centre** to explore another location. With no position the list uses the map
centre and explains why. **Update my position** refreshes the ranking without moving rows as you
walk. Distances are approximate straight lines to the closest mapped point or edge. A point inside
an area counts as zero. A list opens in order of **Name**, and Food Safety also offers **Most violations** and
**Recently inspected**, as the site does. A map whose records come in an order of their own (a score, a route, a
report) opens on it instead, and **Original order** restores it (`src/lib/mapApps/resultOrder.ts`). Selecting a record moves the
camera and highlights its geometry. Reduce Motion keeps the highlight and skips the animation.

The **Field** tab keeps the original review workflow.

1. Opens an issued field pack (the `.kml` the designer writes, or a `.kmz` holding it) from the
   phone's files. Several packs can be open; one is selected for new observations. Opening the same
   issue again replaces it in place.
2. Shows the issued road, its station ticks and its checks (points, and ranges along the road) on
   a map over a basemap, with the phone's position and its reported accuracy as a circle.
3. Records an observation at the phone's position (**Record here**, with the fix's accuracy) or at a
   place tapped on the map (**Place**): a note, optionally a photo (camera or library), and
   optionally the check it answers, chosen from the pack's checks. Before saving it shows, with the
   designer's own rules, which check the designer will join it to and where it falls along the issued
   road.
4. Keeps everything in the app's own document folder, so it is there after the app is closed and
   reopened, with no connection.
5. Shares the observations through the phone's share sheet as KML, or as KMZ with the photos.
   Sharing again is safe: the designer adds nothing it already holds.

It never edits a pack, and nothing it records changes the design: the designer accepts or rejects
each observation in PGMaps.

**Compass and bearings.** While the live map shows the phone's position, a beam on the position dot
points the way the phone faces, wider as the compass is less sure. The locate button cycles: follow
the position, then follow the position with the map turned to the heading, then off (north up again).
Panning, zooming or turning the map by hand stops following and leaves the map as it is; so does
opening another view or losing the fix. The compass runs only while the map is
showing a position and the app is in front (`location/useDeviceHeading.ts`). The heading is true
north: the platform's own, or its magnetic heading plus the WMM2025 declination at the last fix.
**Appearance → Bearings** chooses whether bearings Field writes (the heading on the position line,
a photo's alignment) read from true or magnetic north; it does not change which way the map faces.

## Field notes on the phone and desktop

**Field → Notes → Offline project** and **Explorer → Field notes → Project files** exchange a single project. A `.pgmaps.json` file carries field records, photos, markup, templates and answers, the map position, a terrain grid and up to eight photo views. Adding offline maps switches the export to a `.pgmaps.zip` that includes these records and the selected maps. Open the ZIP directly. Repacking it with a compression utility can make it unreadable.

Use **Offline maps** to attach a saved street area with its labels, a saved sheet, a GeoTIFF or a new georeferenced PDF. Explorer can download streets for the current view. Adding a PDF file includes all original pages as well as a registered image of the selected page. A previously saved device sheet includes its image, registration and any elevation grid. Projects support up to 16 maps and 256 MiB total, including up to 32 MiB for the JSON content. Select **High** under **PDF resolution** to render four registered detail tiles over an overview. High resolution and projects with more than eight maps require version 2 of the map reader. A GeoTIFF image uses map reader version 3. An elevation grid requires version 4. Keep the original raster for analysis.

Check the merge summary and matching IDs. A fresh project starts with all current records. After opening a project, exports include its records and new work by default. Only include other device records if you intend to share them. Save a project copy before quitting. Notes persist independently. Reopen the file to restore terrain, photo views and offline maps.

Under **Offline project**, select **Required downloads** if there are saved areas to check, then **Check offline readiness**. The check covers the opened project, attached maps, the active saved sheet when using the device basemap, active road route and inspection points, linked records, photo files and selected downloads. Review warnings and reopen the project offline. Live overlays and separate library routes are excluded. Downloads and saved sheets stay on the phone until attached.

Use **Preview and save project** to include new work. For just the current versions of a file's records, choose **Open project → Preview matching GeoJSON without merging**. This matches device records by ID and reports missing records. Use **Export by field pack** for point returns. Select a pack and check the counts and attachment warnings. GeoJSON keeps the full album, KMZ includes the lead photo and KML carries no image files.

In Explorer, **Prepare offline terrain** downloads elevations around the photo GPS fix, a point or the map centre. On the phone, open a photo and choose **Align with project terrain**. Check the position and vertical field of view under **Camera**. Use **Calibrate camera** to try nearby viewpoints and lens angles or **Match skyline** to keep both fixed. Choose **Preview match**, check landmarks, then **Keep alignment** and save the note. Choose **Edit** in the markup tools to move, resize, recolour, relabel or remove a mark. See [Field workflows](../../docs/field-workflows.md) for coverage and accuracy limits.

1. In **Field**, choose **Record here** for GPS or **Place** to tap a point. The ruler offers **Draw a line**, **Draw a polygon** and **Record a GPS track**. Use **Next** to name the shape and add a note. Every item can carry up to four photos. Give each its own caption and choose pen, line, area, arrow or text markup. Use **Undo stroke** to correct a mark. Choose a map colour and optionally give a line an arrowhead. Tap **Save** to keep it on the device.
2. Tap the feature or its photo to edit it. The map shows up to 12 photo thumbnails at points or first vertices. **Notes** lists all items, including ones with overlapping thumbnails. Tap the main row to locate an item, or use **Edit note and photo**.
3. Choose **Share this item** or **Share all field notes** and save or send the GeoJSON. On desktop go to **Explorer → Field notes → Open**. The file includes locations, the underlying photos and any embedded metadata. Pen marks are editable and cannot redact an image. Share only with intended recipients.
4. In Explorer choose a feature to edit it, or draw a new one. **Save note** updates the current workspace. **Download** or **Save as** writes the file. Save a copy before leaving Explorer. On the phone use **Field → Notes → Open field notes** to bring that file back. Review the count before replacing matching items. Items absent from a file stay on the device. There is no automatic sync, deletion propagation or version history.

The exchange is a WGS84 GeoJSON FeatureCollection marked `pgmaps-field-notes/v2` when new metadata is present. Both clients continue to read and write v1 for simpler records. Keep the original for editing since other GIS writers can discard IDs, embedded images or normalized pen strokes. A file holds up to 2,000 items and 32 MiB, with up to 5,000 vertices per shape and 6 MiB per JPEG, PNG or WebP. Large collections can share individual items. Basemaps and issued packs stay separate. The road designer's KML and KMZ exchange remains available for points. Sending changed content to that importer can create a new observation.

**Field → Notes → Forms and links** creates, versions, loads and saves blank templates. Choose a form on the record sheet. Required answers and ranges are checked before Save. The office equivalent is **Explorer → Field notes → Manage forms**. Share templates via JSON or a link. Map links use **Share map view**, **Share item link** or **Share map with all notes**. A link carries a copy including the chosen item's exact locations and text. The full GeoJSON is needed for photos, form answers and track samples. This is separate from the existing map and camera deep link. See [formats and sharing](../../docs/field-workflows.md).

While drawing a polygon, **Path** measures the edges placed so far. The area preview starts at the third corner. **Next** shows the full **Perimeter**, including the closing edge.

On a new point choose **Site visit** to link an inspection, see the UTC date and GPS accuracy where available, and calculate a cross-section from width and depth. **Save & next** keeps the form and starts a fresh point. Tap the map or use **Record here** for a fresh fix. Previous values and photos stay with the saved point.

For manual lines and polygons, enable snapping from the ruler and use **Edit** to select a vertex. Cycle to a different vertex, tap the map to move it, or choose **Remove**. In Notes, choose **Edit vertices** to reopen a saved drawing. Recorded tracks keep their original geometry. Both clients import GPX tracks, routes and waypoints and export GPX waypoints and tracks. Use **Open field notes** to select simple 2D layers in a WGS84 or BC Albers GeoPackage or a Shapefile ZIP with projection and attribute files. Imported copies use WGS84. Export a new GeoPackage in Explorer. Under **Team revisions**, merge a file manually or keep copies of matching IDs and save a new snapshot. Each snapshot includes all notes, photos and exact locations.

### Library

In **Field → Notes → Trails**, choose **Discover BC hikes** to search the bundled Hiker Atlas guide. You can paste a BC Hiker Atlas link in the guide search. Check the trailhead and route variant. Choose **Show on map** to preview. **Save hike** keeps the route and optionally the places in a list. To take an area to the website, use **Save all**, then share the list file. Map tiles need a separate download. Check access and current conditions before leaving.

Use **Near me** for local trailhead search, **Search this map** after moving the map and **Compare hike** for up to three routes. Open the saved hike for daylight and weather checks, terrain, day plans, navigation and history. In **Terrain map**, save the overview and choose **Save detailed topo offline** for shaded relief and labelled contours along covered trails. Open the map in airplane mode before leaving. Check source notices and restrictions before travelling.

In **Follow & record**, choose **Record in background** before locking the phone. Allow background location and enable notifications for off-route alerts. This uses Field’s existing tracker, so you can follow one route at a time. Pause during a break and resume to start another leg. Save the completion and track on the phone when finished. Force-closing Field, battery restrictions or loss of GPS can interrupt tracking. Reopen Field to recover recorded fixes. For foreground recording, keep the hike screen open until saved.

Use **Create manually** or **Edit a copy**. Select a path, loop, out and back, or viewpoint. Enter a name and optional notes. Use **Draw on map** and then **Use line**, place a viewpoint on the map, use a GPS fix, or type latitude then longitude in decimal degrees. Enter a point number to move an existing point. A loop closes when saved. For an out-and-back, draw only the outward leg. **Edit a copy** starts with the whole existing line and leaves the original in place. Verify the line before exporting. [More about Trails and GPX](../../docs/library-and-sharing.md#trails-and-gpx).

**Field → Notes → Trails** shows saved routes and recordings. Paste a direct HTTPS address ending in `.gpx` or a [Hiking Prince George trail page](https://hiking.princegeorge.tech/garvins-canyon-bc/) with an embedded Waymark track. Choose **Open link** to preview. For a private Google Drive file, save the `.pgmaps.json` list or GPX to Files and choose **Open GPX or shared list…**. On iOS you can also use **Share → PGMaps Field** on a GPX in Files. Choose **Save to library** to keep a copy. A GPX and a shared list of the same walk can create different items, so choose one format.

Filter by **Loop**, **Out and back**, **Point to point** or **Viewpoints**. The app estimates the trail type from the path. Correcting the label keeps its geometry and length. Open a trail to see nearby places, show it on the main map or save street tiles along the route for offline use. While within 100 m of the line, choose **Save viewpoint here** to save a GPS point locally. You can also mark an existing library waypoint as a viewpoint.

On a point-to-point trail, **Save out-and-back copy** creates a planned route that retraces the same line. The original stays in your library. The option appears when the complete return route fits within 5,000 vertices.

Choose **Export GPX…** on an item or a list, then **Save to Files** or a share destination. A trail also offers an export with its nearby places. Check **Private copy** and the names before sharing. A GPX keeps waypoints, route lines and recorded track heights. Use a PGMaps list to keep the full library labels, colours and sources.

**Field → Notes → Library** keeps saved places, routes, tracks and areas in folders and lists (`src/library/`). Search, filter by kind and sort by name, kind, date or **Nearest** to the GPS fix. In **Notes**, **Save to library** copies a note, a placed point, a drawn shape or a finished GPS track; saving the same thing twice keeps one copy. An item's page renames it, moves it to a folder, adds it to a list or shows it on the map. A list's page reorders, removes, renames, shares or deletes. **Show on map** draws the list or item, with waypoints grouped when they crowd; close the notice to clear it.

**Share** sends a copy, never a link to your library: a short list goes as a link to the site's `/s#share=v1.…` page (long lines are simplified to the tolerance the notice gives) and a larger one as a `.pgmaps.json` file. A share link or `pgmaps-field://s#…` link that reaches the phone opens a preview, as does **Import file** (a share file, GeoJSON, GPX, KML, or a watch's FIT or TCX) and the link box above it, which takes a trip or list link or the address of a site that publishes its trip. A list's page has **Save the map for offline**: the streets round its places, kept with the other **Offline maps** (`src/offline/tripMap.ts`). The preview can **Show on map** without saving; **Save to library** is one optional tap, and items already in the library are matched by content. The library is its own SQLite database, `field-saved-library.db`, separate from `field-library.db`, whose version belongs to the field store. The site origin comes from the repository's `src/config/site.json` (`EXPO_PUBLIC_PGMAPS_SITE` adds one more origin to accept).

An item's page has a **Journal**: **Check in now** keeps the time and a note, on this phone only. **Private copy**, off by default, leaves places, notes or the ends of tracks out of what you share. **Settings → Backup** writes one encrypted file with your library, notes, photos and trip plan, and puts one back. The code it shows is the only way to open the file.

To send a mini map ZIP, GPX or list from a computer on the same Wi-Fi, run `npm run phone:send -- <file>` in the repository and scan the code with the phone's camera. Android release builds refuse this transfer; use a file or a link there. See [Library and sharing](../../docs/library-and-sharing.md) for all four.

The search on **Saved** covers everything on the phone, including records inside downloaded maps and mini maps ([Searching what is saved](../../docs/offline-packs.md#searching-what-is-saved)). A trip's sheet has [**Before you go**](../../docs/outdoors-planner-layers.md#before-you-go), which checks its offline maps, forecasts and the phone itself.

## Taking a field map offline

1. In **Field**, open the top map bar and choose **Import GeoTIFF** or **Import georeferenced PDF**. Select the original file in Files. PGMaps reads its embedded coordinates, shows the registered map frame, and keeps a local image for each supported page. Select a saved sheet in the same list to return to it. Removing a sheet keeps the original document, observations and measurements.
2. Check alignment against a known landmark before using the map. The registration estimate covers the fitted coordinates and a sample of the display grid. GPS uncertainty and errors in the original map are separate. Use the fit button if your position falls outside the sheet.
3. Choose **Record here** or **Place** with or without a pack. Check the WGS84 position and UTM zone, pick an optional category and attach a note or photograph. KML and KMZ carry the category as a separate field. The road designer still matches checks using its existing identifiers and text.
4. Tap the ruler to draw a line or polygon or change snapping. Choose **GPS and saved measurements** to record a foreground track, connect a receiver or review saved measurements. Only fixes up to 15 seconds old, within 25 m reported accuracy and at least 5 m from the previous accepted point count; **GPS fixes** offers Precise and Battery saver instead, and **Activity** sets what the track is recorded as. Each track shows moving and elapsed time, distance, speed, pace, filtered climb, splits and a graph, and its saved statistics can share it as GPX ([Activity recording](../../docs/activity-recording.md)). For screen lock, choose **Start background track** separately and allow background location. Stop and save or discard from Measurements. Use an up-to-date native build with Expo TaskManager, SQLite and the location configuration. External GPSD WebSocket bridges work in the foreground only. Saved measurements are independent of the issue and export together as WGS84 GeoJSON. Measure simple, non-crossing shapes. Areas and lengths are approximate.

**GeoTIFF** also opens through **Notes → Open field notes**. Use **Offline project → Offline maps → Add GeoTIFF** to attach a file directly or **Add saved map** for an existing sheet. Explorer and Field read north-up GeoTIFFs with a top-left tie point, up to 512 MiB and 268 megapixels. Supported grids use WGS84, BC Albers (3005 and 3153), Web Mercator or a [supported UTM zone](../../src/lib/geo/projectedCrs.ts). Choose an 8-bit greyscale, RGB or RGBA image or a single elevation band. The reader uses small sections of the file. Leave Field open during import or tap **Cancel GeoTIFF import**.

**Elevation** maps use shaded colours from green to pale ridges. Grey marks missing data. Tap the map to read a height when you are outside placement and drawing modes. The sheet list shows the sampled range and the selected sheet's grid spacing. Large grids retain up to 4,194,304 Float32 samples at the centres of the new cells, using the nearest source cell. Field labels these readings **Sampled elevation**. It shows **source units** when the file leaves units unspecified. Keep the original for analysis. See [field workflows](../../docs/field-workflows.md) for limits and project transfer.

**PDF** import accepts up to 32 MB and eight pages. It uses the web reader for projected ISO GEO viewports, checks the page crop and orientation, and samples a 7 by 7 grid against both MapLibre triangle splits. A fit residual over 3 m or sampled display deviation over 3 m is rejected. Core Graphics on iOS and PdfRenderer on Android produce a cropped JPEG up to 4,096 pixels per side and nine megapixels. High resolution in a project uses that same budget per quadrant, up to 36 megapixels total. A build with the native PDF module is necessary to attach a document on the phone. Ordinary scans, rotated or clipped frames, legacy TerraGo metadata, and manual calibration remain outside this importer.

See the [field workflow comparison](../../docs/field-workflows.md) for follow-up priorities and field checks.

## What it does not do yet

- The native maps show selected layers and fields. Project chapters can drive the map, with
  the full editorial layout and the scoring workspace available on the web.
  The three Labs use dated Prince George inputs and can recalculate edited models locally.
  Use **Full map on the web** for advanced tools, complete histories and analysis settings.
- Road Design imports point checks from KML or KMZ. Use **Map notes → Field forms** to exchange geographic annotations, photos and answers in Field GeoJSON.
- Camera calibration needs a starting location and a distinctive terrain skyline. The **Camera** controls offer nearby, 250 m and 1 km searches, plus a radial correction up to ±8% at the corner. Check the suggested position and alignment against landmarks. Use desktop Visual Quality for detailed forest rendering and impact assessment.
- No automatic team updates or live editing. Direct external GNSS hardware pairing and physical background track testing remain open.
- No traverse or survey field book, no culvert or ground-horizon entries.
- No accounts, cloud sync or analytics. Online maps fetch their data from PGMaps and upstream providers.
  Tile requests reveal the area viewed or downloaded. Shared web links can include the map centre
  and zoom. Field links can include shared notes. Photos stay local until you export a file. [Updates](#updates) are opt-in.

## How it is built

T3 Code (`pingdotgg/t3code`, MIT) was read for how it is arranged; no code was copied. What was
taken: an `apps/mobile` app beside the web and desktop apps; `app.config.ts` with an `APP_VARIANT` of
development, preview or production that installs side by side under separate identifiers and
schemes; a Metro
config that adds the shared source folder to `watchFolders` and resolves it; one file a platform
for what differs between iOS and Android ([The native look](#the-native-look)); a runtime version
tied to the native fingerprint for over-the-air updates ([Updates](#updates)); and a module's
WebAssembly translated to C so a build needs no second toolchain
([The cable-layout module](#the-cable-layout-module-trial-no-screen)). T3 Code's app is part of
a pnpm workspace with shared packages; this one is installed on its own, like `apps/desktop`, and
reaches into `../../src` directly.

```
apps/mobile/
  app.config.ts         variants, identifiers, permission texts, config plugins, updates
  eas.json              App Store Connect destination for manual IPA submission
  xcode-cloud/          production workspace, shared scheme and Xcode Cloud build scripts
  scripts/testflight-mini.mjs  Cloud rehearsal, unsigned archive or signed fallback on ios-mini
  fingerprint.config.js what the native fingerprint (an update's runtime version) hashes
  metro.config.js       watches ../../src and the shared package sources
  shared-paths.json     the one list of what the app takes from outside itself (see "Shared code")
  index.ts              registerRootComponent
  scripts/typecheck.mjs type-checks the app (see "Type checking")
  scripts/fingerprint.mjs  prints, records and checks the native fingerprints (see "Updates")
  scripts/generate-cable-wasm2c.mjs  the cable module's C from cable_layout.wasm (wasm2c)
  modules/cable-layout/    the cable-layout engine as a native module (no screen yet)
  src/
    navigation/              one active route, tab selection and incoming requests
    features/                Explore, Food Safety, field imports, forms, settings and diagnostics
    native/documents.ts      file picker and cleanup of its temporary copies
    persistence/             versioned SQLite field library and recovery
    state/                   favourites and their identity rules
    shared/roadDesigner.ts   imports the web designer's review and interchange rules
    maps/                    native workspace, map readers, layers and search panels
    offline/                 viewport selection, file transfers, PMTiles writer and offline style
    tools/                   map tool registry, native panels, comparison controls and readers
    widgets/                 shared series chart and locally bundled Food spinner canvas
    pack/readPack.ts         a field pack from its KML (pure)
    pack/mapFeatures.ts      GeoJSON for the map (pure)
    observations/model.ts    an observation, and its preview with the designer's rules (pure)
    observations/exportKml.ts  the observations KML (pure)
    observations/kmz.ts      KMZ with photos (JSZip)
    storage/state.ts         the kept document and its edits (pure)
    storage/expoStorage.ts   opens SQLite and manages photos and basemaps
    storage/useAppStore.ts   load once, save after every edit
    basemap/                 online style, PMTiles header and local style
    location/useLocation.ts  foreground position with accuracy (expo-location)
    location/compass.ts      heading smoothing, throttling, true-from-magnetic and bearing labels (pure)
    location/useDeviceHeading.ts  the compass heading while the map shows a position (expo-location)
    updates/                 updates' config, the About section and a check (pure) and expo-updates
    components/              the map, its chrome and the three sheets (see "The native look")
    components/native/       what differs by platform: X.tsx is iOS, X.android.tsx Android
    App.tsx
  assets/                    the app icon and Android's adaptive icon
  test/                      Vitest, in Node
```

Versions include Expo SDK 58 (`expo` 58.1.4, React Native 0.88.2, React 19.3.0).
SDK 58 runs on the New Architecture only, so
there is no switch for it. The map is `@maplibre/maplibre-react-native` 11.5.2 with
[the pinned terrain SDK](../../docs/ski-hills.md#native-map-and-planner) on iOS
(standard fallback 6.31.0) and Android 13.6.1. It needs a development build.
Expo's own modules do the
rest: `expo-location`, `expo-document-picker`, `expo-file-system`, `expo-sharing`,
`expo-image-picker`, `expo-crypto` (observation ids), `expo-dev-client`, and `expo-updates` with
`expo-constants` for over-the-air updates and the version the About section shows; the look is
`@expo/ui`, `expo-glass-effect`, `expo-symbols` and `expo-haptics` (below). `jszip` is a dependency of the shared KML reader; `yalps` is one of the road engine, which only the round-trip test runs.

### Field library and recovery

The first launch imports `field-review/state.json` into `field-library.db` in one SQLite
transaction. The original file remains on the phone as a migration backup. It can contain old
notes even after you delete them from the current library. An older build that only understands
the JSON file cannot see subsequent edits. Export current work before changing builds.

Each successful edit keeps a validated metadata snapshot and one previous revision. A failed
write leaves the previous state in place. If the latest record is unreadable and the previous
one can be opened, PGMaps keeps the bad record separately and shows a recovery notice. A newer
schema, unreadable original or database that cannot be opened stops startup and offers a retry.
Photos, PDFs and downloaded maps stay in their own files. Recovery cannot restore deleted
attachments. The separate GPS recording journal continues to work independently.

### Navigation, imports and diagnostics

`navigation/routes.ts` selects one native presentation over the map. The record editor owns
its dismissal. `navigation/useInbox.ts` handles cold and warm launches, queues links until edits,
imports and downloads settle, and processes a selected notes file or blank form from the library.
The queue lasts for the current session. A link cannot request arbitrary file access. Document
selection for packs, archives, projects, team files, scenes, PDFs, forms and notes goes through
`native/documents.ts`. Each feature retains its own parser and confirmation steps.

Under **Field → Packs and basemaps → Diagnostics**, view or clear the last 20 local incidents.
You can share the same report shown on screen. Only issue types and times are stored.
The React error boundary offers to reopen the library after a render failure. Native process
crashes require device logs. Development builds also offer **Component catalogue** here to
try the actual input, picker, list row, icon and progress controls without editing records.

### Testing the navigation

The mobile unit suite resolves the iOS and Android component imports separately and tests route
ownership, queued links and file handling. Run the optional [Maestro flow](test/flows/ios-navigation.yaml)
with an iPhone simulator showing the development client's map and no sheet or active draft.
It checks all four map controls, opens the diagnostics and component catalogue, and delivers a
Food Safety link while that sheet is open. It also checks taps in the middle and near the edge
of the spinner's play button.
It needs the map feed and Reduce Motion turned off.

```sh
maestro test apps/mobile/test/flows/ios-navigation.yaml
```

### The native look

The app draws no control of its own. Each platform's toolkit draws them, so an iPhone gets an iOS
app and an Android phone a Material one from one set of screens.

- **Sheets and forms** are `@expo/ui` (stable since SDK 56): its shared layer (`FieldGroup.Section`,
  `ListItem`, `Picker`, `TextInput`, `Text`) is SwiftUI on iOS and Jetpack Compose on Android. The
  map panels and Field sheets are written once with it.
- **Progress** uses SwiftUI and Compose indicators. Download progress is based on finished tiles. Source checks count completed downloads and report unavailable versions separately. The blue development banner came from React Native Fast Refresh. A development-only Metro adapter now delays short refreshes by 220 ms and shows longer ones in the current sheet header or map bar. Startup and error notices retain their original handling. Recheck the loading-view entry points on React Native upgrades.
- **What differs by platform** lives in `src/components/native/`, one component a file, as T3
  Code's phone app lays its own out: `X.tsx` is the iOS one, `X.android.tsx` the Android one, and
  `X.types.ts` the props both take. Metro picks the file; a screen imports `./native/X`.
  - `Sheet`: on iOS a SwiftUI sheet holding a navigation stack, so the title, the close button and
    the confirming action or overflow menu live in the system bar. The sheet normally holds a
    `Form`. The table owns its scroll surface inside the same iOS sheet. It rests at half height
    with the map live behind it and pulls up. The `locked` option prevents drag dismissal.
    The sheet takes no background colour from a screen: iOS draws its own glass at partial
    height and its own solid surface at full height. SwiftUI leaves room above a
    form's first section for a title even when it has none, so on iOS each section tells its sheet
    whether it has one (`formLead.ts`, `ExpoUiFieldSection.tsx`) and the sheet closes the gap.
    Android uses a Material 3 modal bottom sheet and keeps its dedicated full-screen table.
  - `MapNavigation` keeps one MapLibre view mounted for Explore and Field. Switching between
    them retains loaded Explore data and remembers a panned Field view for the active source.
    With a Mini map open, Field uses the same camera, layers and planned loop as Explore.
    In Field, taps work with notes and measurements. A selected Field project, pack,
    PDF, offline area or local basemap keeps its own view.
    Maps and Saved share the page transition and warm at idle on iOS. The local `map-tabs`
    module mounts one UIKit `UITabBar` over the map. UIKit draws its glass and handles selection
    and dragging. Only the icon bar scales down during map use and scrolling. VoiceOver gets
    destination names and the iOS flows target `map-tab-<destination>` identifiers.
    Android uses a Compose navigation bar. Maps reveals its search field below the toolbar.
    The project catalogue keeps a regular search field in the first row.
  - `PageStack` presents the route chain from `navigation/routes.ts` with a SwiftUI navigation
    stack on iOS and native-driver transitions with system Back on Android. Only browse pages
    enter the stack. Detail sheets retain a link to their parent for a contextual return.
  - `DangerButton`: the destructive button role on iOS, a text button on Android.
  - `RowIcon` and `Supporting` are the same on both (an `expo-symbols` icon, a quieter second line).
- **Over the map** (`MapChrome.tsx`) the pack bar, the position line and the buttons are `Glass`:
  Liquid Glass (`expo-glass-effect`) on iOS 26 and later, a plain surface in the theme's colour on
  earlier iOS and on Android. Icons are `expo-symbols`, each named twice (`{ ios, android }`): SF
  Symbols and Material Symbols.
- **Colours** (`theme.ts`) follow the phone's appearance with semantic colours on iOS and a
  Material 3 scheme on Android. In **Maps → Map options → Settings** or **Field → Packs and basemaps**,
  choose **System** (the default), **Light** or **Dark** for the map independently of the menus.
  One preference on the phone controls online streets, downloaded streets and street maps in
  field projects. Map labels, status bar text and, on iOS, every control over the map (`useMapTheme`)
  and the tab bar follow the map. Sheets and pages follow the phone (`useTheme`). Imported
  PMTiles archives and PDF sheets keep their own styling.
- **Haptics** (`haptics.ts`) mark a press on a map control, a choice, a save, a removal and a
  refusal; a phone without them answers nothing.
- **Never write `Platform.OS` in a screen.** A difference between the platforms is a component in
  `native/` with its two files, or a value in `theme.ts`.

Android was first built and run on 21 December 2026, on a Pixel 8 emulator (API 36): the tabs, the
Maps catalogue, Saved, the Field notes, layers and record sheets and their dropdowns were checked
in light and dark. Screens not opened there are unchecked, and so are `expo-symbols`' Material
Symbols for each name in `MapChrome.tsx` and `RowIcon.tsx`.

On Android `@expo/ui`'s form is a Compose `LazyColumn` of Material list rows, which draws three
things differently from SwiftUI, so the app adjusts it:

- **A form is `Form`** (`native/Form.tsx`), not `FieldGroup`. Android's `FieldGroup` makes each child
  that is not literally a `FieldGroup.Section` a row of an implicit section, so a component that
  returns sections drew as one blank card. `Form.android.tsx` passes such a component through and
  gathers only loose rows into a section (`formChildren.ts`). A component placed directly in a form
  returns sections, never a bare `@expo/ui` row: `test/formSections.test.ts` checks every one.
- **No card inside a card.** Metro serves three of `@expo/ui`'s own files from `src/components/native/`
  (`expoUiSwaps` in `metro.config.js`): the section (`ExpoUiFieldSection.android.tsx`; its iOS file only
  reports its title to the sheet), and on Android only `ListItem` and `Picker`. A `BareRow` has no card, as on iOS; a `ListItem` that an app component
  draws in a row takes the row's place and colour (`sectionRow.ts`); a `Picker` in a row is its
  choice as plain text and an arrow, lined up with the row's other text, and a `Picker` outside a
  section fills its width with no fill or underline. Recheck these copies when `@expo/ui` is
  upgraded.
- **Content beside a component's own `ListItem`s is in `RowContent`.** When a `ListItem` takes the
  row, the text, fields, switches or pictures next to it would sit flush against the list's edge
  with no card on Android. `native/RowContent` gives them a card of the row's colour there and is
  nothing on iOS. `test/rowContent.test.ts` checks every component that returns `ListItem`s.
- **A `Spacer` that pushes things apart is `flexible`.** SwiftUI's `Spacer()` always fills; on Android
  `@expo/ui`'s fills only when `flexible`, so a plain one is empty (`test/universalSpacer.test.ts`).
- **A button drawn from the app's own view** is `native/ContentButton`: Compose's button pads its
  content and cuts its corners, and draws nothing at all inside any other shape.
- **One surface.** A page's list has no background, the page and the navigation bar are the theme's
  surfaces, and a card set in the list (the Maps catalogue's) is `theme.pageCard`, the rows' tone.

Field asks for Google's Location Accuracy once; declining it falls back to GPS alone
(`useLocation.ts`) instead of reporting the settings error.

### Shared code

`../../src/lib/mapApps` defines the catalogue, links, camera validation and place geometry.
The mobile web menu links to the production scheme, for example
`pgmaps-field://map/food?lng=-122.75&lat=53.914&z=14`. Substitute `pgmaps-field-dev` or
`pgmaps-field-preview` for the corresponding builds. The link carries the mode and, where the
web page supports camera parameters, the view. Local files and filters stay on the device.
Project pages pass the catalogue slug, for example `pgmaps-field://map/projects?project=flight-paths`.
Field looks it up in the current catalogue before opening the guide.
`EXPO_PUBLIC_PGMAPS_SITE` can point the phone at a different site. The clients share data host
resolution and the restaurant, park and transit readers. To check live readers separately, run
`PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test -- liveMaps` from the repository root.
ParcelMap uses a native PMTiles source and needs a visual check.

The Transit map uses the web app’s shared street and exchange layout in
`src/maps/pgdata/transit/layout.ts`. Field draws the lines in native MapLibre. It updates their
geometry every quarter zoom level and scales their width between updates. Panning needs no
new read. From zoom 13, the diagram shows stops where their real coordinates touch a
serving route. The northern Downtown turns separate at 14. At 15, the map shows all visible
stops and the individual bays replace the exchange letters. Search and Departures keep the
original GTFS IDs. See the [OpenPeach transit check](scripts/openpeach/README.md) for the
iPhone layer simulation and its limits.
New saved areas include the available bay assignments. Older downloads without those
assignments still draw routes and stops, and a fresh download adds the exchange markers.

The app imports the road designer's own modules from `../../src` instead of copying them
(`src/shared/roadDesigner.ts`):

- `src/pages/dev-forestry-roads/fieldReviewRules.ts`: `FIELD_CHECK_KINDS`, `FIELD_PACK_TICK_M`,
  `FIELD_REVIEW_LIMITS`, `namedCheck` (how a returned point names its issue and check),
  `stationCandidates`, `issuedPositionAt` and the `FieldIssue`/`FieldCheck` types. It is the part of
  the designer's field review that needs no road. Opening a pack uses these lightweight rules.
- The forestry editor loads the road engine and `fieldReview.ts` on demand to fit roads and issue
  new checks. It shares the web planner's edits and exports through `block-planning/fieldPlan.ts`.
- `src/pages/dev-forestry-roads/surveyInterchange.ts`: `parseKml` (the designer's KML reader, used to
  read the pack) and `kmzDocument` (a KMZ's `doc.kml`).

Metro watches `../../src`, resolves `@/…` there, and resolves any package a shared module imports
from this app's `node_modules`, so the bundle never depends on the repository root being
installed. `tsconfig.json` and `vitest.config.mts` map `@/*` the same way. Metro also watches the
spinner source and the toolkit calculations. It resolves the pure geographic distance and terrain
math modules directly, and the toolkit's bearings and WMM2025 declination
(`calculations/bearings.ts`, `calculations/geomagnetism.ts`) for the compass. The app uses the same TypeScript source as the web build.

Every one of those paths is listed once, in [`shared-paths.json`](shared-paths.json): the module ids
resolved to a single file, the `@/` prefix, the folders Metro watches and the folders whose package
imports resolve from this app. `metro.config.js` and `vitest.config.mts` read the list.
`tsconfig.json`'s `paths` and the repository's `.easignore` cannot, so `npm run paths:check`
(`scripts/check-shared-paths.mjs`, also `test/sharedPaths.test.ts`) fails naming the entry one of them
lacks or still holds. To share another module, add it to the list, then to the two files the check
names. The check also follows the app's imports from `index.ts` and names a toolkit module missing from
the list, or a Vite `?raw` file missing from `plugins/rawFiles.js`.

Three large modules are loaded where they are used, not as the app starts (`expo export
--no-bytecode` shows each behind an `import()` or an inline `require`): the PDF reader and `pdf-lib`
when a map sheet is inspected (`inspectSheets`), `jszip` when a KMZ is read or written, and the
Index Lab's packed inputs (`src/projects/inputs.generated.js`) when a model is first asked for.
Together they were 1.1 MB of the 3.7 MB of JavaScript the bundle evaluated at start (14 December
2026); what that saves on a phone was not measured.

What could not be used, and why. This list is for the next round of work on shared packages:

1. **`fieldReview.ts` brings the whole road engine** (done, 14 December 2026). It imports
   `engine.ts` for `roadCentreline` and `issueRoad` (`centrelineSamples`, `positionAt`), which put 41
   designer modules and the `yalps` and `heap` packages in the original review-only phone bundle.
   The rules for reading packs (kinds, labels, `namedCheck`, `stationCandidates`,
   `issuedPositionAt`, the types) are now `fieldReviewRules.ts`, which imports no engine: the iOS
   bundle went from 1,516 modules and 5.10 MB of Hermes bytecode to 1,469 and 4.66 MB.
   `parseFieldReview` stays in `fieldReview.ts`; the phone does not call it.
2. **The types reach Vite-only web files.** `fieldReview.ts` imports its types from `types.ts`,
   whose `import type` graph reaches about 255 web-app files, among them `deployment.ts` and
   `terrain.ts` (`import.meta.env`), `src/lib/lidar/largeLaz.worker.ts`
   (`laz-perf/lib/web/laz-perf.wasm?url`), `src/lib/geotiff/decoders.ts` (`lerc`,
   `xz-decompress`) and `cutblockBuffers.ts`/`riparian.ts` (`@turf/*`). None is in the bundle, but
   TypeScript checks them under the app's settings. The app adds Vite's client types for
   `import.meta.env` and `?url`; the three diagnostics left (`@turf/buffer` and
   `@turf/boolean-intersects` typings behind their package exports) are in web-app files, which the root project checks with
   its own settings, so `npm run typecheck` lists them and fails only on errors in `apps/mobile`. Run
   it with the repository root installed (`npm ci` there): without it the web files cannot find their
   own packages' types (about 110 more diagnostics, all in `../../src` and `packages/`), and the
   shared exports the app uses are checked less strictly. A
   `Coordinate`/field-review types module that imports nothing would remove this.
3. **`terrain.ts`** imports map and network code. The app uses the same template and regional
   terrain extent through `roadDefaults.ts` and `regionalTerrainSpec.ts` without the web loader.
4. **`readSpatialFile`** (the designer's import entry point) takes a browser `Blob` and calls
   `text()`/`arrayBuffer()`. The phone reads files through `expo-file-system` and calls `parseKml`
   and `kmzDocument` itself, which is what `readSpatialFile` calls.
5. **`readObservations`' key (`observationKey`) is not exported.** The phone cannot compute the
   designer's key for an observation. The round-trip test proves the behaviour that matters
   instead: an unchanged observation is written the same bytes every export, and importing twice
   adds nothing.
6. Not used on the phone and not checked under Hermes: `issueRoad`'s default id
   (`globalThis.crypto.randomUUID`) and `parseFieldReview`'s `structuredClone`. Neither is called;
   whether Hermes provides them was not checked.

Phone-side rules that are not copies but stand in for what the pack does not carry, each pinned by
`test/fieldReviewRoundTrip.test.ts` against the designer's own code:

- The pack's KML has no chainages for the centreline's vertices. The app measures along the line
  and stretches it so each printed tick sits at its issued chainage (tick k at k ×
  `FIELD_PACK_TICK_M`, as `issueRoad` places them). Pinned within 1 m of the designer's chainages.
  Every station the phone shows says "about"; the designer reads each returned point against its own
  copy of the issue.
- A check's question is its placemark description without the station prefix and the closing
  instruction `fieldPackKml` writes. Pinned equal to the issued question.
- The observation's ExtendedData (`issue_id`, `issue_label`, `check`, `check_id`, `note`) are the
  names `namedCheck` and `readObservations` read. Pinned by reading the export back through
  `parseKml`, `readSpatialFile` and `readObservations`.

### The cable-layout module (trial, no screen)

`modules/cable-layout` is a local Expo module that runs the road designer's cable-layout engine on
the phone, so the shared `src/pages/dev-forestry-roads/cableLayout/cableLayout.ts` runs unchanged
there. Field review is still the app's only job: nothing on screen uses it.

**It is the browser's own `cable_layout.wasm`, translated to C.** Hermes has no WebAssembly, so
wabt's `wasm2c` turns the committed `.wasm` into C (`native/generated/cable_layout_wasm.c`) and
Xcode and the Android NDK compile it with the module, as T3 Code's phone app does for its
highlighter. There is no Rust and no prebuilt library in the build, so the module is linked in every
build and its answers are the WebAssembly's by construction. In a development build
it logs one line at start, `Cable layout self-check: pass` or `FAIL` with the first byte that
differs.

- **The generated C is committed** (3.0 MB, `native/generated/`), with wasm2c's runtime
  (`native/wasm2c/`, Apache-2.0, `native/NOTICE-WASM2C.md`), so a build needs only a C compiler.
  `npm run native:cable-c` writes both from the committed `.wasm` with wabt 1.0.42 (`brew install
wabt`; `WASM2C` names another binary of that release); `npm run native:cable-c:check` fails when
  they differ from what the `.wasm` generates. Run it after every change to `cable_layout.wasm` and
  commit the result in the same commit. Without wabt, `test/cableLayoutNative.test.ts` still fails
  when the generated files' banner names another `.wasm` than the committed one (its SHA-256).
- **Native side.** `native/pgmaps_cable_layout.c` calls the generated exports exactly as
  `cableLayout.ts` calls the WebAssembly's: `cl_alloc` in the instance's linear memory, copy the
  input in, call, `cl_free`, copy the result out at `cl_result_ptr`. `call(op, bytes)` makes an
  instance for the one job and frees it (about 1.1 MB, well under a millisecond), so calls run off
  the JavaScript thread on a concurrent queue with nothing shared; `begin`, `step`, `finish`,
  `analyze`, `cover` and `result` are the browser worker's stepped interface, synchronous, on one
  shared instance behind a lock, as the worker holds one. `format()` is the first value of the
  WebAssembly's reply to an empty input (the codec's version). A trap (out-of-bounds, a Rust panic,
  running out of memory) longjmps back to the call, frees that instance and is thrown to
  JavaScript as an error naming the trap; it never ends the app. The runtime is built with explicit
  bounds checks and no signal handlers or guard pages (`WASM_RT_USE_MMAP=0`,
  `WASM_RT_MEMCHECK_BOUNDS_CHECK=1`, `WASM_RT_SKIP_SIGNAL_RECOVERY=1`; the C refuses to compile
  without them), at `-O2` in Debug too (`-O0` ran a search about 20 times slower) and with
  `-ffp-contract=off`, so no multiply and add is fused into one rounding the WebAssembly does not
  make. iOS: `PGMapsCableLayout.podspec` at the module's root (`podspecPath` in
  `expo-module.config.json`) over `ios/CableLayoutModule.swift`. Android: `android/CMakeLists.txt`
  over `src/main/cpp/cable_layout_jni.c` and `CableLayoutModule.kt`, laid out as T3 Code's;
  compiled for arm64-v8a in the first Android build (21 December 2026), never run on Android.
- **TypeScript side.** `src/shared/cableLayout.ts` re-exports the designer's codec and
  `CableLayoutEngine`. `src/cableLayout/nativeEngine.ts` gives the engine the instance it expects of
  the WebAssembly (`nativeInstance`: its `memory` is a JavaScript buffer holding the input sent, then
  the result brought back) and offers `searchLayout`, `analyzeLayout` and `coverLines` over `call`.
  `src/cableLayout/selfCheck.ts` is the on-device check: one final analysis under the catenary
  model, compared byte for byte, through both routes, with the WebAssembly's reply
  (`selfCheckReply.generated.ts`, held to the committed `.wasm` by `test/cableLayoutNative.test.ts`,
  which prints the new text when it differs).
- **Measured** (11 December 2026, iPhone 17 simulator, Debug build, a shared and loaded Mac, so
  upper bounds): a support search over a 400 m profile with a ridge (237,517 doubles back) took
  1.20 s through `call` and 1.20 s stepped, against 1.20 s for the same request in Node's
  WebAssembly on the same Mac; a final analysis 0.2 ms; a coverage batch of three 360 m lines
  25 ms (Node 25 ms). Every reply matched Node's byte for byte. On the Mac itself the C answered
  all six test requests byte for byte, six threads ran 120 concurrent calls with identical replies,
  and an oversized input trapped and was reported with the shared instance working after it.
  Size: the committed `native/` folder is 3.1 MB (the generated C 3.0 MB); the compiled engine is
  about 0.47 MB of arm64 code, and the Debug simulator app grew from 140.7 MB to 142.1 MB.

### The exported KML

Each observation has a point placemark with an XML-safe `obs-` ID. The original
phone ID stays in `obs_id`. Road Design recognizes returns from both versions
and can attach the KMZ photo to a point already imported from KML.
`<name>` gives the issue, check (or "note") and UTC minute. `<TimeStamp><when>` gives the instant.
`ExtendedData` holds `obs_id`, `issue_id`, `issue_label`, `check` and `check_id` when a check was
chosen, `note`, `position` (`GPS` or `Placed on map`), `accuracy_m` and `photo`
(`photos/<file>` inside the KMZ). No `<description>` is written, so the designer's note is exactly
the crew's. Altitude is not written (the designer's reader discards it).

A free note can still join a check if its text names one (the designer's rule reads the note last);
the record sheet says so before saving.

## Map tools

Use **+** at the upper left beside the map title to place a point or photo, draw a line or polygon, or open
your field notes. The current map stays in place. The stacked layers button
opens basemap previews, available data layers and a field note visibility switch.
Choose **Appearance** there to set street and app appearance independently and
pick an accent colour. Preferences stay on this device. A browser saves its own
preferences. On web, download a field file to keep new notes when leaving a map.

On a connected map, open **Map layers → 3D terrain** to stream Mapterhorn
elevation on supported iPhones. Drag with two fingers to tilt. A saved area
uses only its own elevation. Imported maps keep their local style. Live
forecast layers and their requests pause when another map covers them.
**Show on map** in the library also displays saved points, lines and areas
over the current mini map.

Nine maps have a **timeline**: Food Safety, ICBC, WARS, Litter, Water, Crime, Drought, CANUE and BC
Assessment. Open it with the calendar button or in **Map layers**. Drag along the bars to choose a date, play
it, or choose how long a window ends there; **⋯** changes the scrubber (bars, dial or years) and the speed.
A shared link opens on the same date and window on the website and the phone ([Timelines](../../docs/timelines.md)).
Water reads 18 MB of samples the first time its timeline opens.

**Explorer** starts with five layers. Open the legend or **Map layers** to
add any of eleven more, filter supported records by date or turn on the point
density heatmap. Only the five starting layers are available for downloads.
**Network coverage** combines the CRTC's reported LTE and 5G polygons with
ISED sites. Filtering operators changes the sites. Each CRTC technology
has its own switch. **Map layers → Carrier layers** lists the available
carrier snapshots and capture dates. Choose a carrier or toggle individual
technologies. A blank part of a snapshot can mean missing data. When the
[coverage service](../../scripts/carrier-worker/README.md) has no published
snapshots, CRTC coverage and site filters remain available.

**Map layers → Outdoors and forestry → Show BC layers** offers forest
roads, cutblocks, forest visibility, railways, recreation and coastal
boat launches and lake depth contours. Zoom in as prompted. Tap a feature
to see its source details and limitations. Use **Trace a route** or
**Measure an area** to draw a line or polygon with the Field tools.
The full **Outdoors planner** and **Forestry tools** open separately in
Field using the website and require a connection. Local notes and camera
positions stay in Field and are not sent to these pages.

Tap or hold the scale on the map to choose metric, imperial, nautical or dual units, and
a line or alternating blocks. Click or right-click the scale on the website. The choice
applies across maps and is saved separately on each device and browser.

For a map with result rows, tap the grid below Layers or tap the map title and
choose **Table**. On iOS, drag the sheet up for a larger grid or down to use the map above it.
Tap the title to pick a layer or category. **Done** applies the choices. The close button
and swipe dismissal discard them. The count below the title reflects the current filters.
The **All** and **Visible** switch beside search starts on **All** matching results.
Choose **Visible** for records whose geographic bounds overlap the open map
above the resting iOS sheet or beside a split panel. This includes places inside clusters. Panning or zooming the
map behind the iOS sheet updates **Visible**. Rotating to landscape reveals
more fields and keeps the same area. Search, pick a layer and swipe across or
use the arrows to see the next fields. Each swipe fits whole columns
beside Name. Scroll through all records continuously. The headings and
Name column stay in view. Tap a heading to sort or a row to open its record.
Use **Columns** to choose what follows Name and which fields to display. The
phone remembers your layout for each map and layer. **Summary** describes a
column across the filtered rows. The top-right **…** menu opens **Results**,
**Share CSV** or **Share Excel**. Both file formats include all
matching rows in order, with just the visible columns. A tile-only map without
result rows has no table. See
[Map presentation across clients](../../docs/map-presentation.md).

After selecting a row, use **Table** in the detail header to return to the
same search, layer, sort, row and fields. **Close** ends the session. In landscape
on a wide phone, use **… → Show beside map** or **Full-width table**. The short
side panel puts **Rows**, **Columns** and **Summary** in that menu. Switching
layouts explicitly measures a new area. Expanding the sheet only changes how
many rows can be read at once.

Use **Fit results on map** from Results, or **… → Fit rows on map** for the current
table search, layer and extent. Records without a location are skipped. A point
keeps a closer zoom. A line or area fits its bounds. Tap a cluster to zoom to
the level where the group splits. If the records have identical coordinates,
pick one from the list instead. The detail sheet includes **Add field note**
and **Add photo and markup** for mapped records. The association uses the map,
layer, feature title and position and stays on this device. The annotation and
its attachments can still travel in the existing field formats. For a line or
area, verify the proposed vertex or use Add to place a point yourself.

Open **Measurements** on any map to check the background track, active
duration, distance, fix time and accuracy. **Pause recording** keeps the journal
on the device. **Resume recording** starts a separate section, so the distance
travelled while paused is excluded. After an interruption, review the last fix
and resume explicitly. Saving requires two fixes in a section. If some sections
only have a single fix, confirm before leaving them out.

Food Safety starts with the last 12 months ending in the most recent month in
the loaded inspection records. In the table, **No inspection** means there was
no recorded visit in that period. A zero is a measured count and a dash is an
unavailable value. Rings show how many places fall into each violation
band. Grey means no inspection in that period. Tap the legend for **Show hazard
ratings**. The rings then show the mix of hazard ratings. Older files without dated inspections open on hazard ratings.
The inspection comparison chart still uses all recorded visits.

See [Map presentation across clients](../../docs/map-presentation.md) for
the shared definitions, comparison procedure and remaining differences.

Tap the map title to see a mode's tools. Open a record to start a compatible tool with that
selection. The search within a tool can find a second record outside the current results, within
the same dataset or download. Moving to a hidden record clears the filters blocking it.

Tap the colour key under the map title for ranges, units, dates and counts across the filtered
results. Numbered circles group nearby points. A grey **No reading** stays distinct from zero.
Tap **Chart** from a compatible legend, then tap a bar or drag the native slider. The map and
legend follow the selection even after you close the sheet. Use **Reset map colours** in the
legend to return to the default. The map shows individual points while a point chart is active.

| Map                  | Tool and coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Food Safety          | In the legend, choose the inspection month, hazard rating or violation window and filter by hazard rating or for improving or worsening ratings. **Inspections** compares counts and recorded violations. Tap an inspection to read individual findings. Saved restaurants appear first in the picker.                                                                                                                                                                                                                                                                                                       |
| CANUE                | Opens on 2023 annual mean PM2.5 in B.C. community health service areas. **Monthly air quality** compares PM2.5, 8-hour ozone and mean ozone. **Compare months on one scale** keeps the breaks fixed across dates. The ranges describe the data and have no health interpretation. The online grid streams cells from the same PMTiles as the web. Tap a cell for monthly readings. Basemap downloads only.                                                                                                                                                                                                   |
| Parks & Trails       | **Park guide** shows the mapped segment length, surface, nearby mapped amenities and a link to directions. The destination is a mapped point, which may differ from an entrance. A user-requested elevation chart samples up to 40 points on the line from at most 10 [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) at zoom 13, fetched sequentially.                                                                                                                                                                                                                                    |
| Transit              | Show one or several routes and filter stops by city inventory, shelter and accessibility indicators. **Departures** reads the [BC Transit Prince George feed](https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22) when opened. Today and tomorrow use Pacific service dates, including exceptions and trips past midnight. Times are scheduled. Choose a departure for the route, or save a stop to see it first in the picker.                                                                                                                                                               |
| EV Chargers          | **Charger filters** combines connector and charging level at station level. Online reference boundaries show station and port totals. Port availability is unknown.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Air Quality          | The legend offers the web correction models for recent readings and a station density heatmap. Each station counts once. Historical charts use published values. Station colours identify monitoring networks. Adding reference boundaries shades areas by total matching sensors. **Station history** compares hourly PM2.5 for 24 hours or daily means over 7 or 30 days. Charts use the latest available archive timestamps in UTC, from the B.C. hourly station files or AQmap. The map inventory is a separate dated snapshot. Blank readings stay blank.                                               |
| Crime                | Both clients page through the published report history. **Map layers → Incident category** hides or shows each category, as the web's sidebar does. Use **Report trends** for a year, category or inclusive date range. If the live result is incomplete, reload before charting or saving. A saved trend contains counts and dates.                                                                                                                                                                                                                                                                         |
| Census               | Opens on people per km² by dissemination area. **Compare areas** shows 2021 age group totals and compares population, household and dwelling counts. **Browse all variables** searches the published categories by name or vector ID and filters by group. Selecting a variable updates the map, legend, comparisons and table. The detailed vectors are online and available at dissemination area level and above. Suppressed counts stay missing.                                                                                                                                                         |
| Drought              | **Basin history** opens with each basin’s annual high. **Custom date range** shows the highest overlapping report, including reports that began before the start date. Older saved areas only have report start dates. Tap a report in the chart to display that start date. Use **Show highest level** to return to the year. Grey means a report without a numeric level, and transparent means no report.                                                                                                                                                                                                 |
| Network coverage     | Operator wedges show ISED site operators. Filter by province, technology, spectrum band, site type or structure. CRTC LTE and 5G areas combine carriers. Choose a whole carrier or individual technologies when the [coverage service](../../scripts/carrier-worker/README.md) offers them. Blank areas may fall outside the snapshot.                                                                                                                                                                                                                                                                       |
| BC Assessment        | Open a parcel for **Assessment history** or the legend for the average of matching properties. **Map layers → Colour parcels by** offers total, land and building value and year built, and **Property category** hides or shows each category. Tap a year to colour the map. Missing years stay out of averages. Parcels without a reported year keep their current value. **Look up zoning by PID** shows City zoning and bylaw sections. Check the City overlays, review permits and amendments, or compare parcel and zoning dates online. A missing parcel in an older snapshot is reported separately. |
| Heat & Shade         | The legend offers dated MODIS surface temperature imagery. The colour scale is for land surface temperature.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Flood                | Choose current gauges, CLEVER or COFFEE forecasts. Snow basins can be drawn over the map.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ICBC and WARS        | ICBC shows crash types, yearly counts and density. With points on, the legend shows how their size follows the crash count. WARS offers winter range overlaps and density relative to the current view. The tilted viewport is approximate.                                                                                                                                                                                                                                                                                                                                                                  |
| Labs and Walkability | Edit a Lab model, compare local clusters, or share model settings with the web. Walkability links carry custom weights and presets.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| BCER                 | Filter by orientation, production and area. The production heatmap can show individual wells. Tap a well and request its detailed records online.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Drinking water       | **Map layers → Water view** switches between facilities by hazard and notices by type, each with a heatmap. **Map legend → Reference boundaries** shades areas by the facilities or notices listed in them, and starts off as on the site; an area with none listed is never shaded as a zero, because only Northern Health's facilities are listed. Open a facility and request notices, bacteriological or chemical samples when needed. Check the date and the serving system.                                                                                                                            |
| Monitoring           | Site details and the table include authorization information where available. The visit filter uses the latest recorded visit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Litter               | Filter by category and object. **Hexagons by item count** groups the reports into the web map’s hexagons, which grow as you zoom out. The point heatmap weights reports by item count. Either can be shown with or without the reports. Every point heatmap lowers its strength to suit its own points (`src/lib/mapApps/densityBalance.ts`, shared with the web), so only the busiest places reach the top colour.                                                                                                                                                                                          |
| Projects             | On iOS, scroll through the story to move the map. On a portrait iPhone, tap a chapter tab to jump, **Map** to expand the map or **Story** to return to your paragraph. Use **Map tools** for layers and offline saving. Explorers list mapped features. Presets offer sections and model controls. Tap a feature for details, toggle a layer or use **Map view** to switch between comparison sides, tour stops or source measures.                                                                                                                                                                          |

**Map layers → Outdoors planner** edits one on-device trip. Add the map centre or saved library features, save the trip to show it on the map, or exchange plan JSON and GeoJSON with the web editor. Share the current plan before replacing it if you need to keep both.

**Map layers → Imagery by date** shows Esri Wayback releases and NASA daily passes. Playback, opacity, capture metadata and the local change filter use the same dates as the website. An Esri release date may differ from the photo date. NASA only shows the strips flown that day. The separate high-resolution Sentinel-2 scene reader still uses the online planner.

**Map layers → Ground relief** draws the bare ground round the map centre with the same views as the ski hills: raised and sunk ground, red relief, openness, light from any side and more. It reads NRCan's 1 m laser-measured mosaic, at 1 to 8 m a cell for 500 m to 4 km of ground, and falls back to the 30 m national model where nothing finer is published. The controls offer only what the cells can show. Each picture downloads about 4 MB, needs a connection and lasts until it is removed or Field closes. NRCan receives the map centre you ask for. The water level is a flat surface, not a flood forecast.

**Forestry tools** compares inventory and road access near the map centre. Choose **Blocks** to sketch a boundary and compare schedules. Choose **Road** to place pegs and issue field checks. Export editable plans before closing Field. Drafts last for the current session and issued field packs persist. Detailed terrain engineering and legal review use the full web tools.

**Full online map in Field** opens the corresponding website inside the app. The primary map keeps its camera while the online page is open. The online page can receive public parameters such as a selected census variable, drought range or assessment identifier. It runs separately from local notes, library and offline state. **Map layers → More online tools** opens the development library.

### Ski Hills

Open **Maps → Ski Hills** or search for **Hart**, **Revelstoke** or **Troll**. Tap the hill name
to switch hills. To start Field on that hill, long-press the current map in **Maps**
and choose **Make default**. A hill loads from the PGMaps website when you open it, and
the parts already fetched are kept for next time. Tap a run or lift,
or open **Trails** to find one by name or difficulty. Tap the selection at the
bottom to see the elevation profile and connecting runs or lifts. Drag along the
profile to find that spot on the map. Check signs at the hill for current closures.

Choose **… → Online alternatives → Snow and weather** for the seven-day forecast, weather
alerts and snow reports on the selected hill. The online map follows the theme. Choose
**Sun**, **Wind**, **Powder**, **Snow** or **Surface** to see one layer at a time. **Report**
separates dated resort readings from model estimates. **Compare** ranks the three hills
using the same model. These views require a connection.

At **Troll Resort** near Quesnel, choose **Troll’s Face** for a long run to the base.
The dashed outline shows the approximate extent of the model. There is no mapped
descent from the Black T-Bar on Pinegrove Mountain. Follow posted signs at the resort.

To use a hill without a signal, tap its name and choose **Save for offline**. The
copy holds the trail map, 3D terrain, trees and ride: about 12 MB for Hart, 17 MB for
Troll and 29 MB for Revelstoke. The list marks saved hills. **Update offline copy**
appears when the website has a newer version, and **Remove offline copy** frees the space.
A hill that isn't saved needs a connection to open. No hill comes with the app.

Tap **Free ride** or select a run and tap **Ride this run**. The ride uses the saved
copy, or loads the same files from the website.

Open **… → Plan a route**. Choose the start and finish from the lists or pick
points on the map. Swap them to plan the return journey. The route, directions
and profile are worked out on the phone. **Save to Field** asks before
adding the route to your personal library.

On iOS the hill opens in native 3D. Drag with two fingers
to tilt it, rotate to look around, and tap **2D map** to flatten it.
**3D map** raises the terrain again. If native 3D is unavailable, the trails
stay usable in 2D. Tap **3D online** (**3D** on smaller screens) to open
the online map inside Field. **… → Terrain** draws contours and six terrain
overlays from the hill's own data. Hart uses a 2 m grid, Revelstoke a 16 m grid
and Troll a 12 m grid. The maps share contour styling with the web map, with closer
intervals and elevation labels as you zoom in. Contours start on and cover the
hill's own ground. Lines and lettering are bundled.

Boundary signs, difficulty badges and lift stations come with the app. A saved hill
includes the mountains around it. Lakes, forest, roads and place names nearby need a
connection. Turn them off with **… → Lakes, forest and roads nearby**.

The map starts with the same choices as the website: satellite imagery, single trees and
avalanche forecasts are off. Turn on **… → Standing trees in 3D** to draw the trees.
Field remembers what you choose, for every hill, the next time you open the app.

**Terrain overlay → Ground relief** reads the same grid. Pick a view,
the size of feature to compare over, the light and a water level. The choices follow
the grid: Hart's 2 m cells can show banks, ditches and old roads. Revelstoke's 16 m
cells only show ridges, gullies and benches, and the footer says so. Troll's terrain
comes from 30 m elevation data, so fine ground features are approximate. Its tree
positions and heights are estimates from satellite imagery.

Turn on **Avalanche forecasts** to read the current Avalanche Canada bulletin
for a hill or choose another region. Tap a region for its bulletin. An area
without a current forecast remains unshaded. Forecasts and satellite imagery
require a connection. Free Ride's light and weather settings work locally.

On iOS, **Free ride** tries the same SmartImposter worker as the web game.
It needs WebGPU and a connection to start. The built-in Three.js renderer takes
over offline or if the worker fails. In **Ride options**, scroll to **Renderer**
to see which one is drawing and why a switch happened.

During a ride, the four buttons across the top pause, return to the start,
open the trail map and show **Ride options**. Pause opens a native sheet with
**Resume ride**, **Replay**, **Photo mode**, **Best times**, **Tuner** and
**How to ride**. Tap **…** to turn off
**Wind sound** while keeping the snow and landings, or turn off **Sound** to
mute everything. You can also change headlamp, falls, camera or gear, or scroll to **Map credits**. Closing the
options returns to the previous play or pause state. Credit names and licences
work offline. Tapping a source opens its website.

The iOS build includes the local `ride-button` module. UIKit handles each tap,
hold, release and cancellation. The left thumb stays on the game's steering
surface while the right can charge a jump or boost. Rebuild the iOS client after
adding or changing the module. Older development clients and Android use the
shared map buttons across the top and the game's own thumb controls.

Test cold launches offline with an installed release build. A development client
still needs Metro for its JavaScript. The game and stylesheet ship with the app, and the
hills do not. The website publishes them at `/data/ski-hills/`, so deploy the site before
releasing an app that expects new hill files. For a development client, run
`npm run ski:field-files` from the repository root, serve `public/` and start Metro with
`EXPO_PUBLIC_PGMAPS_SITE` set to that address. See [the ski guide](../../docs/ski-hills.md#ski-hills-in-pgmaps-field)
for the offline export test.

### Open a mini map ZIP

Tap **+** in **Maps** or choose **Map options → Mini maps**. Choose **Open ZIP** to pick a file, or paste a direct
HTTPS URL or a Google Drive file link and choose **Open link**. Tap **Download** to continue.
For Google Drive, copy the ZIP’s sharing link. Anyone with the link must be able to download
the file without signing in. Field shows a scan notice before downloading from Drive.
For private files, save the ZIP to Files and use **Open ZIP**.
A `pgmaps-field://mini-map?url=<encoded HTTPS URL>` link goes straight to **Import map**.
Append `&id=<manifest-id>` to let Field offer **Check for update** when it finds a saved copy.
Field downloads only on confirmation and checks the package ID before saving anything.
Older `mini-app` links still work. Release builds require HTTPS. A development build also accepts
HTTP on localhost or a `.pgmaps.zip` served on port 18986 of the connected Metro computer's
private IPv4 address. Open `pgmaps-field-dev://mini-map?url=<encoded ZIP URL>` with Field Dev
connected to that computer on trusted Wi-Fi.

Field accepts Mini map ZIPs up to 200 MiB. Version 2 contains `manifest.json`, `map.pmtiles`
and `index.ndjson`. Older two-file packages still display. Import a version 2 ZIP to search
the features or open their table. Field verifies the archive and saves a local copy. The
original file stays untouched. Saved copies appear under **Mini maps** in the Maps tab.
When you import another ZIP with the same map ID, Field compares it locally and offers
**Update existing** for a newer revision. Choose **Keep both** to save a separate copy.
An update preserves the default map. Field never polls a download link.
The version an update replaced is kept until the next one. Choose **Go back to the previous version**
under **Mini maps** to return to it, or free its space there. If the newest copy is found damaged, Field
opens the kept one.
Search by title, description or layer name, or tap a card to open the map directly.
With two or more saved Mini maps, tap the title to switch between them.
Field keeps your location on the map, zoom and orientation when the next map covers that point.
Otherwise it fits the new map. Switching leaves your default unchanged.

Hold a Mini map in Maps and choose **Remove from device**, or use **Map options → Mini maps**.
Confirming removes only that copy. The original ZIP and any other copies stay intact.
Tap a legend row to hide or show its layer, a map feature for details, or the information
button for background options and **Sources and credits**. Streets load online. The imported layers
also work against a plain background offline. Field uses its foreground location if a recent
fix is inside the map. Otherwise the map opens at its full extent. **Fit mini map to screen**
returns to that extent. **Explore** keeps the active map while you browse Maps and Saved.

Inside a Mini map, use **Search this map** to find a feature anywhere in the ZIP. Search
matches names, layers, regions, activities, difficulty and source when supplied. The
**Map table** starts with visible layers. On hiking maps it puts distance and difficulty
beside the name when the screen has room. Tap a heading to sort, swipe across the records
or tap **…** to jump to a field by name. A layer you choose stays selected as you search.
Choosing a result zooms to its bounds and reveals
its layer. Tap **Measurements** to draw a line or polygon with the same controls and saved
measurements as Explorer. In the legend, **Line labels** shows trail names from zoom 9.5
and other lines from zoom 12, where space permits: the longest trails are named first, level on the
map, and from zoom 14 the names follow the line. Trail strokes narrow as you zoom out.
Maps with both ratings and terrain open with source colours. In the legend, **Trail colours**
chooses the difficulty system for the lines, names, search, table and profile together: source
ratings, hiking effort, hiking time, BC mountain clubs or steepness. A trail's sheet lists the
others under **Other ratings**, and a planned route is rated as a whole. The
[sources and thresholds](../../scripts/mini-maps/README.md#difficulty-systems) are shared with the web.
Maps with only estimates, including the OSM terrain packages, open with hiking effort.
Street tiles and uncached label fonts need a connection. See the [package guide](../../scripts/mini-maps/README.md).

Use the route icon above the table to **Plan a walk** on a compatible hiking map:
a **Loop**, or a route **To a place**. Start from **My location**, or use **Choose on map**
and tap the map or a parking symbol. A parking lot's own sheet has **Start a walk here**
and **Walk here** as well.

For **To a place**, choose the destination the same way and tap **Find routes**. The list
shows up to six different ways along the mapped trails with their distance, time, climb and
descent; sort by **Shortest**, **Least climb** or **Fastest**. Tap one, or its lighter line
on the map, to choose it. Time uses the Munter method, so hills count. Routes never cross open ground:
places more than 250 m from a trail, more than 25 km apart, or on trails that do not connect
have no route, and the planner says which.

For a **Loop**, select **Distance** (0.5–12 km) or **Time** (10–180 minutes), then **Find loop**.
The planner offers up to three different loops from one search. Tap **Loop 1**, **Loop 2**
or **Loop 3** to compare them. Each loop can start at a different nearby trail point.
The purple dot marks the start and finish. The gap from the selected location to this
dot is separate from the loop distance. A shared approach counts in both directions.
Tap the trail count to see the names in order and how time is estimated.
Tap **Done** to keep the preview and tap the
distance on the map to reopen it. **Clear** removes it.

Before or after **Find loop**, tap a nearby hiking trail on the map. Check the
orange stretch and its length, then tap **Include trail**. Every suggested loop
must walk that stretch, shown in teal while editing. The highlight usually ends
at a junction or name change. You can require several stretches of a long trail.
Tap a purple section and choose **Exclude section** to avoid it in both directions.
Dashed red lines mark exclusions. Tap a marked stretch and choose **Remove choice**
to release just that requirement, or **Undo** to reverse the last trail edit.

Once you have a plan, drag the slider or switch between **Distance** and **Time**.
The planner remembers the last setting for each mode and automatically recalculates
from the original location. All required and excluded stretches stay in place,
even if no loop fits. Adjust the target again to retry. **Clear**, a different
start or a change to the visible hiking layers resets the plan. Trail choices
never modify the map package.

The planner reads visible hiking layers from the installed archive and can run offline.
A loop's time assumes 4 km/h and excludes elevation, trail conditions and stops. A route may differ
from the target by up to 30%. Mapped junctions and restrictions can be incomplete.
Check access and conditions independently.

**Start walk…** records the planned walk in the background and buzzes on the way, also with
the screen locked: before a fork (50 m or 20 m, with the way to go) and halfway. Stop and save it
in **Measurements**. Under **Walk alerts** there you can switch each one off, add a buzz every
kilometre, and, for a recording without a plan, one to turn back after 15 to 180 minutes. The
phone asks to allow notifications the first time. Alerts follow the mapped trails and the phone's
GPS, so they can be early, late or missing: keep an eye on the map and the signs.

For ZIPs with trail details, tap a line or select the same record from search or the table.
Trail results show the name, colour and distance. Use `profile` to find a chart.
If several visible trails meet where you tap, tap the same spot again or use the
arrows beside the trail name to cycle through them. Tap the name to pick from the list.
The selected line has a light outline and a wider band in its trail colour.
Tap or drag along the elevation chart to move the marker on the trail. The green
circle marks the start and the red square marks the finish. **Reverse** swaps
them along with ascent and descent. If the saved geometry is incomplete, the
chart still works and the app leaves the position off the map.

Maps with the **Parking** layer show blue P symbols from zoom 10. Tap one or
search for parking to get driving directions, share a map link or copy the
coordinates. For earlier BC packages without parking, import the updated ZIP.

**Est. hiking effort** uses distance and known ascent. Zero measured gain falls in Easiest,
even on a steep descent. The sheet uses the displayed direction.
The map, legend, search and table use the original direction. A source rating remains where
an estimate is unavailable. Hiking effort leaves technical bike difficulty out of the calculation.

The BC Trails **Offline terrain** ZIPs include Copernicus 30 m estimates where recordings
are missing. A local tile property supplies the input for hiking colours at first paint.
Open the new ZIP once to save it alongside any older copy. The chart, totals, search and
table need no elevation service. Separate segments have totals only. Access roads and
chair lifts retain their own styles. See the [builder guide](../../scripts/mini-maps/BC-Trails.md).

If ascent and profile are missing, opening a trail of at least 90 m tries one Open-Meteo
elevation lookup for up to 100 samples of its mapped line. A complete line must be available
within 5% of its packaged length. The lookup sends trail coordinates rounded to four decimals.
The approximate profile uses a 90 m grid, which can miss short climbs. The map keeps successful
estimates in memory until you close it. Activities stay in search and the map table.
Swipe up for grade, direction, trail type, forecast and description when supplied. The weather panel’s
information button opens the provider, licence and units in a popover.
Weather uses the packaged point rounded to two decimals. Cached readings last five minutes.
The native `src/components/LocalWeather.tsx` and web `src/components/weather/LocalWeather.tsx`
accept the same props, e.g. `<LocalWeather at={[-122.83, 53.89]} location="Prince George" />`.
Both use the shared Open-Meteo reader in `src/lib/mapApps/localWeather.ts` in the repository root.
The location label is optional. The coordinates determine the forecast.

Press and hold a map card and choose **Make default** to open that map when Field starts.
The information button in a mini map offers the same choice. **Use Explorer as default**
returns startup to Explorer. A shared link takes precedence. Removing the selected mini map
also restores Explorer.

### Boundaries and opening measurements

Open **Map layers** or **Map legend** and choose **Boundaries**. CANUE has four health levels and three Prince George census levels. Census has five levels. The three Labs support communities, census tracts and dissemination areas. A change loads the measurements for that geography. **Find and zoom to an area** moves the camera. Other maps offer **Reference boundaries** and keep their own features and measures.

**All boundaries** groups and searches the web explorer’s 42 types. Field can draw 19 reference
types with the existing overlay reader. The catalogue labels local coverage, types available on
other maps and web-only choices. Choose **Open web boundary explorer** for the complete browser.

The app remembers a choice for each map during the session. Opening an explicit map link starts from the default. Downloads keep the geometry of the saved records. Changing geography and adding reference outlines require an online map.

The defaults in `src/lib/mapApps/defaults.ts` and the sources in `src/lib/mapApps/boundaries.ts` are shared with the website. The opening Labs show Greenest Neighbourhoods, monitors per 1,000 km², and population density against park access within a 10-minute walk.

From the repository root, run `node apps/mobile/scripts/lab-inputs.mjs --check` with Playwright Chromium installed or set `CHROME_PATH`. It opens the three web Labs at all three geographies and compares the recipe, selected measures, regional values and colours against the dated mobile snapshot. After reviewing a change, omit `--check` to refresh the snapshot. Run `npm --prefix apps/mobile test -- mapBoundaries` to verify the joins to map geometry.

### Project maps

**Projects** uses the website’s featured order and collection membership. Search inside a
folder to narrow its entries. Expand a project to read **Project notes and sources** or choose
**Open full project in Field · Online** for the site's interactive workspace. This opens only
on request, with the native bridge disabled. **Close workspace** keeps the native map and
model settings. The web workspace has its own state.

Map explorers and area explorers list the features drawn on the map. Tap a row to zoom in.
Nechako and EcoLens share record search, category filters and location grouping with the web.
In Nechako, filter by decade and switch **Locations** to all publications, regional publications
or a single research location. Records without pins are included in the publication lists. In BCTS, choose
the level and colour field with **Map view**, then filter the areas to update the summary.
Live BCTS boundaries and streamed tiles stay online.

Flight Paths draws great-circle routes from the selected airport. Choose a destination to
isolate a route. Prince George Census uses the linked atlas’s colours and values. Choose
two indicators and tap **Swap indicators** to switch the one drawn on the map. Use **Explore 3D globe** for a
draggable globe or flat projection and **Compare four maps** to inspect a shared location
across indicators. Tap a map heading to enlarge a dataset. The native atlas uses the same
projection, selection, colour scale, gesture and camera code as the standalone atlas.

The Nechako and EcoLens renderers share the web explorer's search, category facets, decade
counts and location selections. Tap a cluster to zoom. Ring slices show the resource mix,
and the number counts publications at the grouped locations. The same publication can
occur at several locations. Tap a research location to filter or clear it. Use **Exclude
locations** to omit publications associated with selected locations.

In a comparison chapter, the two maps appear together as you read on iOS.
Prague’s historical comparisons follow the article and its numbered stops. Drag the centre
pill or anywhere along the divider. Pan or zoom on either map to move both together.
VoiceOver users can adjust the divider in ten percent steps. **Reset** restores the original
camera and equal split. In Prague, pan or zoom to refresh both maps together. The historical
comparisons can stream the 1816, 1920 and 1938 plans from an alternate IPR Prague service.
Map information links to the plan catalogue. If the archive is unavailable, the building
polygons remain visible. Choose **Retry imagery** to check the archive again.

On a portrait iPhone, **Story** follows the project's reading layout.

- Documents such as Prague keep the map above a continuous article. Scroll in either
  direction to follow the chapter and tour stop at the reading line. Tap a numbered
  marker or a stop along the bottom of the map to move the map and text together.
- Sidecars keep the map above the narrative. Tap **Start reading** or jump directly
  to a chapter. Mixed sidecars scroll continuously, including through slideshow
  sections. A whole-story slideshow advances one chapter at a time.
- Guided slides have numbered buttons, arrows and horizontal swipes. Their map
  keeps the same height through the story. Scrolling stories place each step over
  the full map. Panel stories use a sheet you can drag between three heights.

The title menu lists all chapters. Choose **Continuous reading** for a fixed map
and continuous text, then **Original layout** to switch back. **Share project**
uses the current chapter or linked stop and language when available. Older project
links still open at the beginning. Opening a link to another stop in the same
online story closes **Map tools** and keeps the current map and navigation history.

Follow map actions and links in the text to change views or jump to another
chapter. The results chart is in **Map tools**. A saved story uses the stored
layout and available map layers. To keep media or both sides of a comparison,
choose the corresponding [offline download](#save-a-tool-for-offline-use).
Streamed historical imagery still needs a connection.

For a translated story, open **Map tools → Story language** and choose a language.
Field uses the same text and layer labels as the website. The active chapter stays
selected. This changes the authored story for this session. App controls and the
project catalogue keep their own language.

Tap **Full map** on the map to explore, then **Story** to return to your reading position.
The numbered stops remain available in both views.
The sliders button opens **Map tools** in a separate resizable sheet for layers, sources
and offline saving. Closing it leaves the reader in place. On wide iOS screens the
article occupies a side pane. Use **Chapter** to jump and **Read story** to leave the
tools. Labs and specialist explorers keep their own data controls.

Story place names appear above their coloured dots, including on a plain offline background. Tap a story pin to see its name and note. Reference boundaries sit above map areas and below points, clusters and chapter pins, even when you add the boundaries after opening a chapter.

The online reader uses the phone's MapLibre map. Chapter choices, highlights and legends use
the same story definitions as the web. The reader also supports research locations, EcoLens
pins, BCTS area coverage, the Climate and Health surfaces and the published B.C. climate
grids. A pending or failed data request leaves the previous view identified in the guide.
Fine snow grids need zoom 7 or closer. Pan to the area of interest and choose **Load cells
in this view**. The reader limits a grid to 45,000 cells and retains up to 24 MiB of decoded
block data for the open project.

Index Lab opens presets with scores, a legend and the highest-ranked areas. Select a bar to move to the area, or tap a polygon for score, rank and coverage. Choose an individual factor in **Map view** to see its values by area. **Edit model** changes factor weights, normalization and, for climate and health projects, the three category weights. Select an inactive measured factor and turn on **Include factor** to add it. Special formulas keep their original rules until you choose a weighted sum.

In a project, **Boundary system** offers the nine systems with measured inputs, including the current system. Field checks the formula, source measurements, air networks and treatment of missing values before recalculating. If the inputs are incompatible, it asks before replacing the draft with a measured recipe for those boundaries. **Study area** recalculates the model for two or more areas selected by name, code or map extent. The coverage filter only hides results. Standalone Index Lab uses the three local geographies.

In **Edit model**, choose **Create a metric** to combine measured factors with arithmetic or `mean`, `min`, `max`, `abs` and `clamp`. Select **Use weighted sum** first for a project with a special scoring method. With **Index score** on the map, measure filtered points by count, density, distance from the area centre or a numeric field average. Use HealthyPlan PG, food premises, a CSV or TSV with latitude and longitude, or a GeoJSON file. Local census tracts and dissemination areas also support census variables.

Saving stores the recipe, regional aggregates, study area, settings and input date on this device. Field discards the uploaded files and point coordinates. If a later snapshot no longer matches, Field opens the published model. Standalone Index Lab can share a formula through a web link. A link for a model with locally joined columns opens the original model. Export the ranked results to share the calculated values.

**Test sensitivity** checks 24 weight variations, omits each active factor in turn and compares normalization methods. Share the ranked CSV or, with the boundaries loaded, GeoJSON. Running sensitivity first adds confidence and interval results to the export.

Scoring runs on the phone with the web engine and a dated snapshot of public regional aggregates. The input generator runs the web preview's dataset hooks, stores compressed columns, and captures reference results for the parity test. To refresh all inputs, run `INDEX_CACHE="$(mktemp -d)" node apps/mobile/scripts/index-inputs.mjs` at the repository root with Playwright Chromium installed. Set `CHROME_PATH` to use another local Chromium executable. Use a new scratch directory for each fresh capture. Run `npm --prefix apps/mobile test -- test/projectScores.test.ts` and inspect the changes before publishing a new bundle. A changed recipe falls back to source measures until matching inputs are available.

**Read project text** includes the authored text and linked editorial and tour notes in the
native form. Editorial diagrams use the toolkit layout with native SVG and share a category
selection with map steps. Choose **Compare maps** to slide between linked views, or open either view separately.
Published editorial guides include map steps, tour stops and on-demand media. Expand **Map view**
to choose a stop. Prague uses the shared ArcGIS web-map adapter for raster services and bounded
polygon queries. Pan or zoom to update building details automatically. The previous view stays
visible during refresh. Zoom in if the area is too large. Tap a building for the original
attributes and labels. The map and controls are native. Video and image assets use a local Expo DOM
component. Specialist explorer tools and unsupported services remain available in the online project.

For a local comparison, initialize the data submodules and run `npm run data:sync-from-bcdatamapper` before capturing inputs. Run `PGMAPS_PROJECT_REPORT=/tmp/field-projects.json npm --prefix apps/mobile test -- test/projectParity.test.ts test/projectScores.test.ts` from the repository root. This reads the project index, follows linked documents, checks Field's map choices against the package definitions and compares regional scores with the web capture. The JSON counts resolved views, linked comparisons, tour stops, inline actions and interaction types. It records the web presentation settings for review. A matching definition does not establish that the controls are equally usable. See [Checking Field against the mobile website](PROJECT-PARITY.md) for the interaction checks and remaining gaps.

The published walkability grids come from the web worker. Regenerate them after updating the
walkability masks or project recipes with `VITE_DATA_HOSTS_LOCAL=1 node apps/mobile/scripts/index-surfaces.mjs`
from the repository root. The same mask calculation runs in Field with local compressed
inputs. **Edit model** lets the grid follow area weights or separate study factors.
**Restore study factors** resets the grid controls. The published starting grids are
checked against recalculation for each preset.

Run `PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test` for the published guide and example
map checks. For a larger network run use `PGMAPS_LIVE_PROJECT_SOURCES=1 npm --prefix apps/mobile test`.
It reads distinct sources, probes vector archives with a byte range and samples each climate product.

### Save a tool for offline use

Choose a project in **Projects**. For stories on iOS, tap **Map tools**. For other
projects, expand the reader to find the download options.
**Save story text offline** or **Save project guide offline** saves its chapters. Stories with
eligible media offer **Save story and media offline** and **Save story text only**.
For a loaded chapter map, choose **Save this map and guide offline**. For a comparison, wait
for both sides to load and choose **Save both maps and story offline**. If a layer requires a
connection, **Map view** lets you check each side separately.
The preview names the selected project. Review the contents before tapping **Download**.

**Projects → Downloaded** appears when this device has at least one saved project. Search by
the name you gave the copy and tap to open it directly in the reader. Older copies that contain
only street tiles stay in **Saved → Downloads**.

Open the tool online and use its **Save … offline** action once its data loads. Review the name and
contents, then choose **Download**. Data alone is the default. The optional street basemap has its own area selection.
Changing that area leaves the tool records unchanged. Open the download from
**Saved → Downloads → Open offline**, then tap the tool or the saved project. The app reuses the saved data without querying its
online source. Older area downloads may lack these extras.

| Tool                  | Data kept                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Station history       | Up to 30 UTC calendar days of hourly PM2.5 readings per selected station, including a comparison station when selected. Map colours at a chart date cover only those stations.                                                                                                                                                                                                                                                            |
| Park guide            | The selected trail, its sampled elevation profile and up to 15 nearby amenities. Open the profile before saving. Directions use the phone's Maps app.                                                                                                                                                                                                                                                                                     |
| Departures            | The full Pacific service day shown, with the loaded stops and routes. Route shapes are available in Transit. Explorer supplies stops only. The saved board always displays its original date.                                                                                                                                                                                                                                             |
| Report trends         | The chosen category, period and chart totals. Individual incident records, locations and file numbers stay online.                                                                                                                                                                                                                                                                                                                        |
| Project guide         | One project's chapters, callouts, camera locations and available preset weights. Saved stories keep their layout settings, cover text, diagrams and captions.                                                                                                                                                                                                                                                                             |
| Story media           | Up to 64 distinct published assets fit within the space left under the 40 MB download limit. JPEG, PNG and WebP files can be up to 6 MB each, SVG and MP4 up to 2 MB each. The story remains readable if a file is unavailable. Area details show the saved count and bytes. Removing the download removes its media.                                                                                                                     |
| Project map and guide | Adds the current chapter's loaded features, pins, legends and displayed scores. Other chapters can reuse the same complete layers with their own camera, colours and pins. Check the included layers and chapter count before saving. Street tiles are optional and cover only the selected area. Missing layers, streaming tiles, new queries and model editing need a connection. The guide version does not establish layer freshness. |
| Story comparison      | Saves both sides of the current comparison when all layers are eligible. Drag the divider or choose a side in **Map view**. Comparisons with streamed historical imagery still require a connection.                                                                                                                                                                                                                                      |

### Adding another tool

Add a panel in `src/tools` and register it in `toolsByMode` in `registry.ts`. The registry
controls the results entry, optional map shortcut, record-level `accepts` predicate and whether
the panel allows a map preview. Use `places` for comparison choices, `available` for the search
and layer selection before tool filters, and `results` for the actual map rows. The host owns
selection, navigation, favourites and filters. Keep optional data in `Place.facts` so offline
snapshots can retain it without parsing display labels. Put portable calculations under
`src/lib/mapApps` at the repository root. Use `controls.tsx` for pickers and cancellable reads,
and `widgets/SeriesChart.tsx` for two series on one scale. Give a map's dates to the shared timeline
(`maps/useTimeline.ts`), never to a picker of its own, and
set `categorical` for discrete bars.
Pass the selected measure or date through `colourChoice` and `setMapChoice`. The shared
`src/lib/mapApps/colours.ts` classifies the filtered rows for both legend counts and native
paint expressions. Keep the GeoJSON stable while moving a chart cursor. For on-demand snapshots
add a typed variant to `offline/toolSnapshots.ts` and disable online reads when `downloaded` is set.
On-demand tool reads stop after 15 seconds or when their selection goes away.

### Food spinner

Tap the fork and knife on **Food Safety**, or open the results sheet on **Food Safety** or
**Explorer** and choose **Food spinner**. The wheel samples eight eligible places by default
to keep labels legible. Change the size, shuffle, pick categories or narrow the choices by
distance, inspection history and hazard rating. The distance origin is fixed when you open the
tool. The pool follows search and visible layers. An offline area uses its downloaded records.
Tap the blue centre. After a draw, tap the centre again to spin the same
choices, or choose **Shuffle places** for a new sample. **Places** lists every
restaurant on that wheel. **Options** lets you adjust size one place at a time or use all eligible places. It also contains filters and
**Wheel sounds**. Choose **Off**, **Subtle** (the default) or **Standard**.
The phone remembers your sound level. Both clips work offline.
Tap the winning place for inspection details or the pin beside its hazard rating to highlight
the correct branch on the map. While the canvas starts, you can pick immediately. Reduce Motion
uses a direct draw.

The shared [map definitions](../../packages/map-apps/src/catalogue.ts) supply the map IDs,
web paths, tool membership and order, previews, shortcuts and snapshot support. The same
definitions drive mobile catalogue search, including tool names. For a new tool, follow the
[Food Safety example](../../packages/map-apps/src/food-safety/definition.ts), add its native
binding in `tools/registry.ts`, and implement its panel under `features/explore/`. A new mode
needs a reader in `maps/datasets.ts`. The compiler checks the tool bindings and readers.
The web and phone continue to share the existing filters, colours and geometry helpers in
`src/lib/mapApps`. The package contains no native or browser UI imports.

Each panel gets the visible results, camera, optional position, snapshot date and native actions.
Screens use the shared native sheet. Add a browser-based component only for the part that needs
the DOM. The [Expo DOM component](https://docs.expo.dev/guides/dom-components/) runs in
WKWebView on iOS and Android WebView on Android. The standalone export embeds the HTML, JS and
CSS in `www.bundle`. Development builds still fetch their JS and DOM bundle from Metro.

The shared `widgets/EmbeddedWebView.tsx` adapter waits for the first web view message before
sending commands. Expo supplies initial props at creation and replays them when the DOM is
ready. This avoids sending the first prop update to a native form row before it has a view
tag. After Expo upgrades, try both quick chapter changes in the editorial example and a spin
through **Show on map**.

`widgets/WheelDOM.tsx` renders the pinned spinner canvas source. Its input is a list of display
labels and opaque IDs plus the spin state. The canvas asks for the two bundled audio clips
once and stays mounted across the three sections. An 80-point native target covers the centre. The host validates the winner and handles navigation and haptics. The module bridge stays off. No remote page, coordinates, photos or inspection
history are passed into the widget. The browser and phone share the dining rules, sampling,
inspection counts, branch disambiguation, the spinner audio manager and the clips in `public/media`.

### UNBC indoor maps

**UNBC campus** is a card in **Maps** under **Indoor maps**, like every other map: its menu has
**Open map** and **Make default** (or **Use Explorer as default**), search finds it (`matchesCampus`),
it shows as **Current map** with the tick while it is open and under **Recently opened** after. It
opens like a mini map, over Explorer with the tab bar still showing; closing it, or Back once its
sheet is closed, returns to Maps. Choosing **Field** closes it, since Field draws its own layers on
the same map. As the default map, Field opens on it at launch.

Its controls stand where every map's do. The top row is Close, the title and Search; the title is
the map's menu (Make default). Under it, as on the web page, the floor button says where you are and
opens a popover (`ChoicePopover`) with the building's floors, highest first, and **Campus outdoors**.
Beside it one button changes between 3D and 2D, named for the view it changes to; Campus is always
from above and has none. **Map information** is at the row's right end, and under it the legend
(collapsed; shown when the view has entries). During a trip the popover lists only the floors it
crosses, and choosing one goes to its first step there. Fit stands at the lower right, with **Centre on me** in Campus view when there is a
position fix; there is no indoor positioning, so the floors have none. The
selected place, **Directions** and the route card stand above the tab bar and give way while one of
the map's sheets is open. In landscape the floor button takes the title's place and the information
button joins the top row.

Tap a building in 3D or on Campus, choose a floor, or search by room, name or path. Search also finds
offices, services, people, lockers and the Library's study rooms, and **Offices and services** lists them
by kind (`src/indoor/offices.ts`, over the web page's own directory). The card of a chosen place names who
is there; tap it for their website, UNBC profile or booking page. **Directions**
accepts a starting point and destination, plans with the web page's rules (added links, door hours, closed
entrances, plain steps) and says any notice above the steps. A bank of lockers can have a mapped approach in the hallway.
A room with no known approach, such as 04-313, stays in **Find** with a map-only explanation in
**Directions**. `pgmaps-field://indoor?…` takes the web page's
place, sign or trip. The web page's **Open in PGMaps Field** carries the chosen route, departure, lift
or entrance exclusions, washroom stop and instruction. Field plans again with the local campus data.
If a bookmarked instruction has changed, it opens the overview. **Start** follows the trip
as the web page does (`docs/indoor-maps.md`, Following a trip): from above with the way ahead up the
screen, and in 3D only where a lift or stair changes floor. `TripCards.tsx` draws the card with the
next move, which takes the place of the title row, and the card with the progress line and the
previous and next buttons (`StepButtons`). The floor picker has its own row. Above 120% system
text size, **I’m lost**, **Repeat** and **Report** stack below the arrows. A new instruction or
**Repeat** scrolls the cue back into view. `useFollowing` moves the floor drawing once the cards are
laid out, and `CampusLayers` the outdoor map. **Map information** has Make default, campus sources,
access notes and visitor licences. **Basemap credits** opens the native attribution dialog for the
active basemap. **Steps** lists the instructions, access notes and a share action that opens the
equivalent trip on the web. **Slower walking pace** changes the time estimate for this session. It stays
out of the link. These are route previews. Follow posted restrictions and check access on site.

On a walk, use **I’m lost** to enter a room sign. Check the replacement walk before accepting it.
You can also preview a detour around a blocked door or lift, compare a shorter outdoor leg and add
a washroom stop where available. **Report** prepares a note for you to review and share. It does
not send a location or open a ticket. At the end, **Return to start** plans a new route.
See [Check an indoor journey](../../docs/indoor-journeys.md) for the web and Field checks.
After an Expo export, [run the embedded map offline](../../docs/indoor-journeys.md#check-the-map-shipped-in-field)
with `npm run indoor:check:web -- --field` from the repository root. Add `--project=webkit` for the iOS export.

The map has the web page's marks: defibrillators, first aid, pay stations, parking lots and the rest
(`src/indoor/marks.ts`). Both clients use the same zoom levels and give a selected place priority,
followed by safety points, services and other features.
**Map information → Safety points and reserved parking** adds muster points, help phones, naloxone kits and
reserved parking, which search finds at any time. **Find a place** also opens two lists. **Library study rooms**
has each room's free times, read from the library every five minutes while they are on show, and colours the rooms
by them. Choose the visit length and arrival delay to see rooms free for the whole interval.
**Share** sends only the two time choices. The web map checks the latest openings when the link opens.
A booking still requires the library's own site. **Building simulation** shows aggregate readings
from the same scenarios as the browser. No people or devices are tracked.

**Walking distances** has the closest washroom, way out, lift and stairs to a room, with directions, and colours the
rooms by the walk to a washroom or a way out. A button above **Directions** goes back to the usual colours.
**Leaving** under **Directions** plans for another day and time; it shows only while a door or an area goes by the
clock, or when a link carries a time. The editors for places, paths and rooms stay on the web: they write to the
project's files through its local server.

**Map information → Buildings and floors** has the web page's two looks. **Simple** draws the floors natively, or with
the web's mesh in 3D when that is chosen. **Real materials** always uses the web's own drawing (`floorCanvas.ts`,
`dressFloor`), from above too, with the marks and labels in it; the native floor waits under it and answers when the
graphics fail. The tall halls rise as the map's middle comes to them, so the canvas gives the drawing the map's middle and zoom.
Outdoors the roofs and the grounds take their material's flat colour. The phone has no ground textures, modelled fronts, trees or lamps.
**Labels on the map** has the web's switches, and **Show outdoor paths** the walking network, which stays off until
then, as on the web. The look and the labels are kept in the phone's state (`campus`, `CampusChoices`). **Find a place**
starts with the web's common searches (`quickSearches`), and the card of a place shares the web page's link to it.
The web's **campus through the years** and its QR codes are not on the phone.

The grounds (`grounds.ts`) are the web's drawing of the roads, walks, lawns and stalls, by `groundLook.ts`. They go
over the basemap's roads and under its street names (`useRoadLabelAnchor`), and are left out over a photograph.

A move of the campus camera that also tilts the map passes its zoom through `tiltZoom`: the iOS binding works out the camera's height
from the old tilt, so the map landed 0.43 of a zoom level too close when 3D became 2D.

Names, campus colours, the legend and the drawings' dark appearance come from the web
page's `src/pages/dev-indoor-maps/presentation.ts`, so the page and the phone match. The campus
layers take every colour from `campusPalette`; the floor drawings follow the map appearance (Maps →
Map options → Settings → Map appearance, System by default). In dark mode each DOM component draws its paper and drawing through
`drawingAppearance`'s filter, and the native view behind it takes the paper's filtered colour. The
status bar, the tab bar and the glass are told what is behind them (the drawing, or the basemap in
Campus view) and take its appearance. The phone's
own catalogue logic (recents, the stored default, what an older Field reads) is
`src/indoor/catalogue.ts`, tested in `test/indoor.test.ts`. The indoor map is not one of the shared
catalogue's map ids, which the web menu and links also read. A Field build from before this one
reads an indoor default as Explorer and drops the indoor recent.

The campus, its ten indoor levels and route segments use FieldMap's existing
MapLibre view. Switching to 3D raises the rooms and walls. Tap or search for a
room to shade it and see its name and number. The web and native maps use the
same room boundaries, label rules and selection shade. Some room numbers are
display locations only. Directions require an entrance in the directory.

Field verifies the bundled public visitor archive against the web viewer's
SHA-256 pin. The local visitor prepares floor geometry and provides hallway
directions. A local canvas uses the website's WebGL mesh and label code over
the native camera. Native polygons and extrusions stay available when the
mesh is unavailable. Field also retains the separate local drawing. Directions
can exclude entrances. Slope colours and elevation profiles use surveyed outdoor
segments and do not determine accessibility. Choose **Map
information → Floor display** to switch manually. The basemap follows Field's
online or offline selection. Closing UNBC restores the preceding camera.

Restart Metro after changing the public drawings. Its config prepares the
allowlisted text assets in `.expo/indoor`. When updating the visitor, run
`node --test scripts/indoor-maps/visitor.test.mjs` from the repository root and
`npm --prefix apps/mobile test`. On the simulator, check the lift from 10-1000
to 10-2000 and the bookstore to training track example in both directions
through the steps, in light and dark appearance. Check that closing the map restores the prior view.
Check the same on Android, and there also change the phone to dark and back while the map is open.

## Basemaps and offline areas

- **Online** uses OpenFreeMap Positron and Dark for streets. The dark style travels in the app
  (`basemap/darkStreets.ts`) because the published one draws street names too dark to read. At launch,
  credits appear in the top-right information button for five seconds. It stays collapsed until restart,
  including across maps and tabs.
  Tap the button to see credits at any time. On Mini maps choose **Sources and credits**.
  Satellite, Hybrid and Terrain use Esri services. A tile already seen may be cached.
  Choose an offline area for disconnected use. Downloads continue to use OpenFreeMap
  streets with local fonts, independently of the online selection.
- **A PMTiles archive on the phone** (Packs and basemaps → **Add PMTiles archive…**): the app reads
  the archive's 127-byte v3 header (`basemap/pmtilesHeader.ts`), copies the file into its own folder,
  and draws it through `pmtiles://file://…`. Raster archives (PNG, JPEG, WebP) draw as they are.
  Vector archives draw with a plain style that assumes the Protomaps basemap layer names (`earth`,
  `water`, `landuse`, `roads`, `boundaries`); an archive with other layer names draws only the
  background. A local style has no glyphs, so tick and check labels are not drawn over it. This is
  written and unit-tested to the style it hands MapLibre; it has not drawn on a device.

### Download data

In **Maps**, press and hold Food Safety or another supported map and choose **Download data**.
**Entire dataset** saves all records available to the phone for the selected layer or period, including
records outside the screen. For the active map, **Current filters** keeps the filtered results by
default. Choose **All records** to include the rest. Another map uses its default dataset.
The app may need a connection to load the source records or boundary library before the preview.

Choose **Named boundary** to select a municipality, health area or another library shape.
**Custom polygon** accepts a field polygon or one drawn for this download. Both include complete
features intersecting the outline, respecting islands and holes. **Current view** includes records
whose bounds overlap the screen. Check the record count and data size before saving.
[Projects and tool snapshots](#save-a-tool-for-offline-use) have their own actions.

### Download a basemap

Choose **Maps → Map options → Download basemap** or **Saved → Download basemap**.
**BC overview** covers British Columbia at zooms 4–7 with major roads, places and water.
For local detail choose a view, named boundary or custom polygon and a zoom level.
Maps without downloadable records offer **Download basemap only** in their own menu.

Under **Saved → Downloads**, open a data copy to choose an **Offline basemap**.
Automatic selection prefers the most detailed covering archive. A named or drawn outline
must also match the saved coverage name. Pick a different archive to use its streets
where available, or choose **Plain background**. Without a matching archive the background
stays plain. The data copy holds only a reference, so removing a basemap leaves the records intact.

### Download current area

Choose **Adjust area on map** to pan and pinch beneath the white frame. The estimate updates during
movement. **Download** becomes available after the final area has been checked. **Cancel** returns
to the settings without saving. Named boundaries and field polygons have a fixed outline under
**Preview boundary on map**.

The preview measures the selected records as UTF-8 JSON. It estimates the space on the device for
whole street tiles, metadata and labels using local samples from Prince George. Dense cities and
sparse areas can differ substantially. Previewing a selection requests no offline tiles.
Actual bytes appear as the download runs.

An arrow on a map icon marks a saved copy. The checkmark takes its place on the current map.
Hold a map to open either of its two most recent copies, or choose **Manage downloads** for the full list.
For maps that support area downloads, the same action is available under **Map options**.

Pan and zoom, then choose **Saved → Download current area**. Choose a name, data, a basemap or
both. Use the current view, a named boundary, a saved field polygon or a polygon drawn for
this download. The basemap includes whole street tiles intersecting the area. Choose Regional
(zooms 6–9), Overview (6–12) or Streets (6–14). Review the tile count and record count. Tap **Download**, then select the entry under **Saved → Downloads → Open offline**.
An open area is restored on launch. Switch to Field to use its basemap under the road and notes.
Return to the online map from Saved, or open a different map. Removing an area leaves field packs,
photos, observations and favourites alone.

**Downloads** shows storage used by saved areas and tool snapshots, available device space, and
data and basemap sizes per entry. Sort by size or save date. **Review age** flags expired Pacific
service days, station readings at least 24 hours old and other copies saved at least 30 days ago.
Report periods and basin dates are shown separately where available. Open an individual copy
to see its download date and street edition where recorded. Use **Check for updates** there
to check only that copy.

Opening **Downloads** checks supported versions automatically while the app is active and
using an online map. Results stay in memory for an hour. Choose **Check for updates** to
check immediately or **Updates available** to list changed copies. Checks pause in the
background and while viewing an offline map. The check compares catalogue revisions for
guides, OpenFreeMap editions for newer basemaps and HTTP version headers for supported
files. The website build also writes a small `offline-revisions.json` manifest for the four
Food Safety inputs used by Food Safety and Explorer. New copies compare their content fingerprints
with that manifest. Older copies use HTTP headers. A timestamp change on a file of the same length
with a timestamp-based tag is unverified. Republishing the site can change these tags.
Checks request the catalogue, manifests or source headers, including a station identifier for
a saved station archive. It sends no saved bounds or field records.
An edition match covers only the sources listed in the check. A dated timetable can still expire
and a guide's linked layers can change separately. When metadata is missing or a check fails,
review the dates. Use **View online map** or **View online project** and save a new copy to
refresh it. The check never replaces a download.

- Area snapshots keep the current search, layer and measure results whose geometry bounds overlap
  the screen, including complete shapes. In a combined download, changing the basemap outline
  only changes the tiles. A snapshot can be older than its download date. Read the dates on individual records.
- The 16 area snapshot modes are Explorer, Food Safety, Parks & Trails, Transit, EV Chargers, Air Quality,
  Heat & Shade, Flood, Drought, Census, ICBC, Monitoring, Walkability and the three Labs. The other
  modes offer a basemap through this area menu. Separate tool downloads above also support Crime
  totals and Projects chapters. Field packs and observations are already on the phone.
- PGMaps limits each user-started download to 512 tiles and 40 MB. The byte limit applies
  to both the transfer and the stored files, including records and labels. This leaves headroom
  below OpenFreeMap's 50 MB per-download allowance. The app requests at most two tiles
  at once with its own User-Agent, within [OpenFreeMap's limits](https://openfreemap.org/tos/).
  The downloader reads a single version of OpenFreeMap's vector tiles, saves five ranges of
  Noto Sans Regular for local labels and uses the app's light or dark style. Other scripts can
  lack glyphs. No satellite imagery is downloaded.
- `offline/transfer.ts` streams pairs of tiles in Hilbert order into a
  [PMTiles v3 archive](https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md).
  Files live under `Documents/map-areas/<uuid>`. The index in the field document is updated after
  the files are complete. **Pause download** or closing the panel keeps a basemap
  request and completed tiles under `Documents/map-resume/<uuid>`. Open
  **Saved → Downloads** to resume or discard a partial download. Reopening the app
  clears unfinished output archives and keeps the checkpoints. Resume checks the
  current basemap version, rebuilds the archive in order and fetches missing tiles.
  A new version requires new tiles. Checkpoints take temporary extra space.
  **Cancel download** removes them. Data-only saves do not use the network or checkpoints.
- [QField's area workflow](https://docs.qfield.org/get-started/tutorials/get-started-qfs/) and
  [CoMapeo's offline resources](https://github.com/digidem/comapeo-map-server) informed the design.

## Updates

TestFlight builds set `PGMAPS_FIELD_TESTFLIGHT=1` and always use the embedded bundle.
Keep over-the-air publishing on hold while the native app is changing. Revisit the update
channel and build a compatible client before publishing. The other variants follow the rules below.

A fix to the app's JavaScript, or to the road designer's modules it bundles from `../../src`, can
reach crews without a new build: `expo-updates` (58.0.23) downloads it from EAS Update and the
phone runs it from then on. The app is linked to
[@firstform/pgmaps](https://expo.dev/accounts/firstform/projects/pgmaps).
Only builds made with this configuration can receive updates from this project.

### What an update can change

- **Yes:** anything Metro bundles. The screens and modules in `src/`, the shared `../../src` modules
  (`fieldReview.ts`, the KML reader and what they import), and images and fonts the JavaScript
  loads.
- **No:** anything native, which needs a new build. A new or upgraded package with native code (an
  Expo module, MapLibre), a config plugin or its options, a permission text, the identifiers, the
  icon, the Expo SDK, React Native, or the cable-layout module's native code: `modules/`, including
  the C generated from `cable_layout.wasm`, so a change to the `.wasm` reaches phones only in a new
  build.

An update is offered only to a build whose **native fingerprint** matches. `app.config.ts` sets
`runtimeVersion: { policy: 'fingerprint' }`: at build time `expo-updates` hashes the native inputs
with `@expo/fingerprint` and writes the hash into the build as its runtime version, and `eas update`
hashes them again and publishes the update under that hash. A phone asks only for updates of its
own runtime version, so an update can never load JavaScript into a build whose native side it was
not made for. `fingerprint.config.js` says what is hashed: the resolved app config (including the
variant's name, identifiers and channel, so each variant has its own runtime version), the
autolinked native packages and their config plugins, and the files the config names (the icon,
`src/updates/updatesConfig.ts`). It skips the `package.json` scripts and `.gitignore`, which build
nothing, and the generated `ios/` and `android/` folders. It never hashes JavaScript.

Measured on 11 December 2026 (production, `npm run native:fingerprint`): iOS `9fe4f7cd…`, Android
`01ffdec3…`. A comment added to `src/components/PacksSheet.tsx` and an export added to
`src/shared/roadDesigner.ts` left both unchanged; the fingerprint's sources name no file outside
`apps/mobile` (`../../src` is not among them, so no edit there can move it). Changing the location
permission text moved them to `41f81615…`/`96c85365…`, and taking `pgmaps-cable-layout` off
`expo.autolinking.exclude` to `0ad538c5…`/`9e733980…`. All three edits were undone. The module is
now linked by default (its C is generated from the `.wasm`, not built from the crate), which moved
production iOS to `b3ca0d2b…`; one comment appended to the generated C moved it again
(`4aa5ab1d…`), so the C is hashed.

### How the app takes one

- `checkAutomatically: 'ON_LOAD'` with `fallbackToCacheTimeout: 0`: the app **starts at once** from
  the code it holds, with or without a connection, and asks for an update in the background. A
  downloaded update runs the next time the app is started from cold.
- **The app never restarts by itself.** Packs and basemaps → **About** shows the version, the
  variant, the code running (as built, or the update's id and date) and the channel. **Check for an
  update** asks and downloads; once one is downloaded, **Restart into the update** writes every
  edit and restarts. A crew member mid-observation is never interrupted.
- If an update fails to start, `expo-updates` goes back to the code the build holds, and About says
  so.
- A development build runs what its development server sends and takes no updates; About says so.
- Each variant asks its own channel (`expo-channel-name` in the build, set by `app.config.ts` from
  `APP_VARIANT`): a preview build never sees a production
  update, nor the reverse.
- The rules are `src/updates/updatesConfig.ts` (the config) and `src/updates/appUpdates.ts` (the
  check, and what About shows), pure and tested in `test/updates.test.ts`;
  `src/updates/useAppUpdates.ts` binds them to `expo-updates`.

### What is sent, and when

With updates on, at each start and at each **Check for an update**, the phone sends one HTTPS
request to `u.expo.dev` (Expo's EAS Update service) for the project. It carries the platform, the
runtime version (the fingerprint), the channel, the ids of the update running and of the one the
build holds, a random id `expo-updates` makes once per installation (`EAS-Client-ID`, which Expo
uses to spread a gradual rollout), and, after an update failed to start, its error message (at most
1,024 characters). The server sees the phone's IP address like any request. Nothing the crew
records goes in it: no position, pack, observation, photo or name. If an update is offered, its
files are downloaded from the same service. With updates off nothing is sent.

### Before publishing

1. In `apps/mobile`, verify `npx --yes eas-cli@28.3.1 project:info` shows `@firstform/pgmaps`. The public UUID is
   in `app.config.ts`. The owner and slug must match the project.
2. Build the target variant with its native toolchain. Linking changes the native fingerprint.
3. When a build goes to crews, record its fingerprint with
   `npm run native:fingerprint -- --record preview` (or `production`) and commit
   `fingerprints.json`.
4. Publish the first update: `npm run update:preview -- --message "…"` (it runs
   `APP_VARIANT=preview npx --yes eas-cli@28.3.1 update --channel preview`; `update:production`
   likewise). The upload and update scripts pin the CLI version.

### Publishing, and checking first

```sh
cd apps/mobile
npm test && npm run typecheck
npm run native:fingerprint -- --check     # 0: every recorded build takes it; 1: lists what moved
npm run update:preview -- --message "Fix the station readout"
```

`--check` recomputes each recorded build's fingerprint and names the sources that changed. If one
moved, an update published now carries a runtime version no phone in the field has, so none of them
would see it. Make a new build first. Publish under the variant's `APP_VARIANT` (the
`update:*` scripts set it): the variant is part of the fingerprint, so an update published for the
wrong one reaches no build. There is no automatic workflow for this; the repository's rule is that
only `deploy.yml` runs for a push to `main`, and nothing runs for a pull request.

Rolling back: republish the update before the bad one to the channel (`eas update:republish`), or
send the channel back to the code its builds hold (`eas update:roll-back-to-embedded`); phones take
either at the next start or check, like any update. `eas update:rollback` asks which. These
commands are eas-cli's and were not run here (no account): run them as `npx --yes eas-cli@28.3.1 …`
and check `npx --yes eas-cli@28.3.1 update --help`.

## Run it

Use Node 22 or newer and npm. Install the app on its own; it is not a root workspace:

```sh
git submodule update --init --recursive
npm ci
npm --prefix apps/mobile ci
npm run setup:check
```

### Checks that need no native build

```sh
cd apps/mobile
npm run typecheck            # node scripts/typecheck.mjs
npm test                     # vitest run (Node)
npx expo export --platform ios --platform android --output-dir /tmp/pgmaps-field-export
npx expo-doctor
npm run native:fingerprint   # the native fingerprint per variant and platform (see "Updates")
```

`expo export` writes Hermes bytecode bundles; add `--source-maps` to see which `src/` modules went
in.

### Development on the Mac mini

On the configured MacBook, run `~/.local/bin/pgmaps-ios verify` from the active checkout.
This runs Metro on the MacBook and builds or reuses the development client on the mini's
iPhone 17 simulator. Use `~/.local/bin/pgmaps-ios help` for targeted tests. Cloud rehearsals and
fallback release archives use isolated copies on the same mini and leave the simulator alone.

### A development build on your own machine

For other setups, or an explicitly requested local iOS build, use Xcode and CocoaPods for iOS or Android Studio with an SDK and an emulator or device.
`expo run:*` generates the native projects from `app.config.ts` (`ios/` and `android/` are
git-ignored; never edit them by hand), installs the pods or Gradle dependencies and installs the
app:

```sh
cd apps/mobile
npm run ios        # APP_VARIANT=development expo run:ios
npm run android    # APP_VARIANT=development expo run:android
npm start          # serve the JavaScript to an installed development build
```

CocoaPods needs a UTF-8 locale: without one `pod install` stops with "Unicode Normalization not
appropriate for ASCII-8BIT". Set `LANG=en_US.UTF-8` in the shell that runs `npm run ios`. The first
iOS build also needs a simulator runtime (`xcodebuild -downloadPlatform iOS`, about 8 GB).

### Development on a physical iPhone

Install **PGMaps Field Dev** from Xcode on the development Mac connected to the iPhone.
Use the development variant and a registered development device. The dev client has its own
identifier, notes and downloads. TestFlight always runs its embedded bundle.

Run `npm start` from `apps/mobile` on the MacBook with both devices on the same trusted
Wi-Fi network. Scan the terminal QR code and allow local network access, or enter the
MacBook's Metro URL in the client. Leave Metro running for Fast Refresh. Rebuild after
changing native code, dependencies or native configuration.

The repository's [`.easignore`](../../.easignore) includes the mobile source, shared map code,
Geo Toolkit, spinner and climate decoder. Add any new shared directory there when adding it to
`shared-paths.json`; `npm run paths:check` fails while it is missing. Run `npm run testflight:check` on macOS to verify the filtered project in isolation.
Generated development projects, credentials and public datasets stay out of the copy sent to the mini.

#### Secure pages from Metro

Metro serves the app over plain `http://`. WebKit hides WebGPU from pages loaded that way, so
**Free ride** uses Three.js and says why. TestFlight and other release builds load the ride from
the app and are not affected. To try SmartImposter with live edits on an iPhone, put https in
front of the running Metro. This needs a Mac:

1. Leave `npm start` running and run `npm run start:https` in a second terminal. Add
   `-- --metro 18081` if Metro uses another port.
2. The first time, send the certificate it names to the iPhone with AirDrop. Install it under
   **Settings → General → VPN & Device Management**, then turn it on under **General → About →
   Certificate Trust Settings**.
3. In the development client, enter the `https://….local` address it prints.

The certificate lasts 800 days and stays outside the repository. It covers that Mac's `.local`
name only and its signing key is deleted once made. Renaming the Mac or reaching the expiry date
makes a new one to trust. Remove the profile from the iPhone when you no longer need it.

## First device run

To check on a real phone, and again in a simulator where it applies:

- [ ] The online basemap draws; the issued line, ticks, check points and ranges draw over it; labels
      show on the online basemap.
- [ ] The location prompt shows the app's own text; position and the accuracy circle follow you;
      denying location still lets you place observations on the map.
- [ ] The heading beam points the way the phone faces and turns smoothly through north; the locate
      button follows the position, then turns the map with the heading, then stops (north up); a pan
      or a turn by hand stops following; with **Bearings → Magnetic north** the position line's
      "facing" reads the declination less than with true north.
- [ ] Open a pack from Files (iOS) and from Downloads/Drive (Android), as `.kml` and `.kmz`; open it
      twice and see it replaced, not doubled.
- [ ] Record here: the fix and accuracy are kept; Place: the tapped place is kept.
- [ ] Take a photo and choose one from the library; the camera and photo prompts show the app's
      text; no microphone prompt.
- [ ] Share KML and KMZ through the share sheet to Files, Mail and AirDrop/Quick Share; import both
      in the road designer and confirm ids, places, notes and checks; import again and see nothing
      added.
- [ ] Force-quit and reopen: packs, observations, photos and the basemap choice are all there.
- [ ] Airplane mode: open a pack, record with GPS, attach a photo, share to Files; the app works with
      the online basemap missing.
- [ ] Download a street map and records. In airplane mode restart, search, tap a pin, open Field,
      record a point and return to the area. Check the labels, then remove the download.
- [ ] Spin with a downloaded Food Safety area in airplane mode. Verify the winner, its highlighted
      pin, the no-animation draw with Reduce Motion and the empty state after filtering.
- [ ] Add a small raster and a small Protomaps vector `.pmtiles`; both draw offline.
- [ ] On a physical phone, change chapters in Northern B.C., switch a Heat + Shade measure,
      inspect a polygon and a climate cell, then pan and load fine snow cells at zoom 7 or closer.
      Check memory use, touch accuracy and recovery after losing the network during a layer change.
- [ ] Open Downloads online, check a guide and basemap edition, then open a saved copy in
      airplane mode. Verify that checks pause and the guide and optional basemap still reopen.
- [ ] Rotate, background and return during recording; the record sheet keeps its text.
- [ ] Updates (a preview or production build made after the EAS project exists): it opens at once
      in airplane mode. Use a regular preview or production profile for this check. TestFlight
      always runs the embedded build. About shows the version, variant and channel. An update published to its
      channel downloads, **Restart into the update** runs it with everything recorded kept, and
      the next cold start runs it too; an update for another variant never shows.
- [ ] Cable layout (any development build): Metro's log shows `Cable layout self-check: pass` on
      an iPhone, an arm64 Android phone and the x86_64 emulator (the iOS simulator passed on
      11 December 2026). Xcode links the module during the release build.

### Simulator run, 11 December 2026

A separate iPhone 17e simulator check covered switching modes, ParcelMap drawing, saving a
favourite, downloading an area with 92 records and 13 street tiles, reopening it after restart,
switching to a data-only area and deleting it. Another area contained 2,097 Explorer records
and 152 tiles. A simulated disk error kept the Field note editable and retrying saved one
observation. The spinner completed with both online and downloaded records. These tests used
a development build with Metro available.

The first native build, on an iPhone 17 simulator (iOS 27.2, Xcode 27.2), with a pack written by the
designer's own `fieldPackKml`. It is not a phone: every box above stays open until a real one is
tried.

Held:

- The online basemap, the issued line, ticks, check points, the rock range and their labels.
- The location prompt's own text, the position and its accuracy.
- A `.kml` pack opened from Files (On My iPhone).
- **Record here** (position and ±5 m kept, "about 200 m along, on the line") and **Place on map**
  ("about 302 m along, 11 m right", answering a crossing check).
- **Share KML** opens the share sheet. The exported file, read by the designer's `parseKml` and
  `readObservations`, gave both observations their place, time, check and station; reading it again
  added nothing.
- Force-quit and reopen: the pack, both observations and the framed road were there.

A second pass the same day went through the rest:

- A `.kmz` pack opens; opening the same pack again replaces it and says so.
- **Choose photo** attaches a library photo; the list shows it. **Share KMZ** wrote the document and
  the photo, and the designer's `readSpatialFile` and `readObservations` read all three observations
  across two packs (the photo reported as not kept), then nothing on a second read.
- **Take photo** shows the app's own camera prompt and no microphone prompt. The simulator's camera
  has no feed, so no picture was taken.
- **Show on map**, **Delete** (it asks first, and the photo's file goes with it) and removing a pack
  with nothing recorded under it.
- A raster and a vector `.pmtiles` both draw, with no labels over them as stated; the choice
  survives a force-quit; **Online map** comes back; an archive not in use can be removed.
- Location refused: the screen says so, **Record here** is off and **Place on map** still records.
- Rotating both ways and leaving the app and coming back keep the record sheet's text.

Found and fixed in those runs:

- No label drew: the app's symbol layers named no font, so MapLibre asked OpenFreeMap for its
  default stack and got a 404 (`ONLINE_LABEL_FONT`, `src/basemap/styles.ts`).
- **Fit road** put the road's ends behind the pack bar and the buttons (`CHROME_TOP`,
  `CHROME_BOTTOM`, `FieldMap.tsx`: the fit is padded by the safe area and what the bars cover).
- The keyboard covered the note field and **Save observation**. The sheet is now the platform's
  own (`native/Sheet`), which moves its form clear of the keyboard itself.
- **Choose photo** asked for the whole photo library, and a refusal then blocked choosing at all.
  The system's picker needs no access; only the camera is asked for (`RecordSheet.tsx`).
- A drag down on the record sheet, or **Close**, threw a typed note away with nothing asked. A
  sheet holding a note or a photo is now `locked` against the drag, and **Close** asks first.
- Removing the selected pack left none selected, so the bar read "No field pack open" over a pack
  that was. The pack opened last among those left is selected (`withoutPack`).

Not tried: Android, a picture from a real camera, sharing on to Files, Mail or AirDrop, and airplane
mode. The cable module was tried later the same day, once it became C generated from the `.wasm`
(see [the module](#the-cable-layout-module-trial-no-screen)): `Cable layout self-check: pass`. In landscape with the keyboard up a phone leaves the note field about
one line. The dev client's floating gear sat over the pack bar and a sheet's **Save**, so the
development build turns it off (`toolsButton: false`, `app.config.ts`); shake the phone for the
developer menu (in a simulator, Device → Shake).

A third pass the same day was on the native look: the glass chrome, the three sheets at half and
full height, the check picker, a typed note staying above the keyboard, a locked sheet refusing a
drag, **Close** asking, a library photo in the form, **Save**, **Place**, the list, **Share KML**,
and all of it again in dark appearance.

A fourth run the same day, after `expo-updates` was added (updates off, no EAS project): the
development build linked it (its `Expo.plist` reads `EXUpdatesEnabled` false, `CheckOnLaunch`
`NEVER`), started with the earlier pack and observations, and the packs sheet's **About** read
"Version 0.1.0 · development build" and "From the development server". No build with updates on
has run; that needs the EAS project.

To repeat it without a person at the simulator: boot one (`xcrun simctl boot <udid>`), install
`ios/build/Build/Products/Debug-iphonesimulator/PGMapsFieldDev.app` (`xcrun simctl install`), start
`npm start`, and open the build on it with
`xcrun simctl openurl <udid> "pgmaps-field-dev://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"`
(iOS asks **Open** first). `xcrun simctl location <udid> set <lat>,<lon>` gives it a position, a
file copied into the simulator's `File Provider Storage` folder shows under On My iPhone, and
`xcrun simctl io <udid> screenshot` takes a picture. Taps and typing need a driver such as Maestro,
which finds the map's buttons by `record-here`, `place-on-map` and `list`, a sheet's rows by
`open-pack`, `share-kml` and `share-kmz`, and the system's own buttons by their names (**Close**,
**Save**). The pack bar is one button whose label is its two lines together.

## Before a store release

Check **Maps → Map options → Settings → Help and support** and **Privacy policy**, also linked in About.
Their static pages in `public/field/` work without JavaScript. Update them when request destinations,
permissions, contact details or retention practices change. The store profile embeds its own bundle
and disables Expo updates. Revisit the privacy disclosures before enabling updates.

- Confirm the registered identifiers and check the launch screen and icon on a device.
  [TestFlight](TESTFLIGHT.md) lists the first iOS setup and checks.
- Android declares `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE` through the pickers; check they
  are needed on the Android versions supported.
- Document location, camera and photo use, the geographic extent visible to online tile providers,
  camera coordinates in shared links and user-initiated exports. With updates on, say that the app asks Expo's update
  service for a new version when it opens, with the data listed under
  [What is sent, and when](#what-is-sent-and-when), and declare it in the App Store privacy details
  and Google Play's data safety form (an install id and diagnostics after a failed update).
- Record each build's fingerprint when it goes to crews (`npm run native:fingerprint -- --record`).
- The cable-layout module is linked into every build, release included, though no screen uses it
  (about 0.5 MB of arm64 code; the self-check runs only in development). Build Android once and see
  the self-check pass there before a release carries it, or exclude it (`expo.autolinking.exclude`
  in `package.json`) until a screen needs it.

## Next version

- A first Android build and run (it needs the Android SDK and an emulator or a phone), and a pass
  over the Material sheet's title row, the list rows and each Material Symbol name.
- A first run on a real iPhone, through [First device run](#first-device-run).
- The [manual iOS workflow](TESTFLIGHT.md#unsigned-checks) checks unsigned builds only. Run
  `npm run native:cable-c:check` with the pinned wabt locally after changing the engine.
- Let an issued pack name a matching offline area and support resuming interrupted transfers.
- Split the shared types out of `types.ts` (item 2 above). `yalps` is no longer bundled (item 1); it
  stays a dependency while the round-trip test issues a road through the engine.
- Edit a saved observation, with the designer told it replaces the earlier one (today it would be a
  second observation).
- Lines and areas once the designer's import reads them.
- A test that runs the bundle under Hermes itself (for example `hermes` on the exported bytecode)
  for the pack reader and the export, beyond Metro compiling it.
