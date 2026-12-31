# Site diagram

Open [Site diagram](/dev/site-diagram/) directly or choose it in [Corridor](/dev/corridor/?view=diagram). Both addresses use the same editor. The initial example is a 400 m radius around Prince George City Hall on 21 June 2026 at 14:00 local time. The starting wind is an illustration.

## Make a site study

1. In **Express**, choose a location or keep City Hall. Type a local landmark, enter decimal latitude and longitude, choose on a map, or explicitly run a world search. Select a radius from 25 to 1,200 metres.
2. Drag to pan. Shift-drag or right-drag to orbit. Scroll or pinch to zoom. Use **Plan view** to compare footprints or **Fit site** to return to the site. In **Studio → Views**, save an angle to use again.
3. Choose **All 27** and try a drawing style. In **Studio → Style**, change individual colours. The site, buildings you edited, objects, camera and study time stay in place.
4. Scrub the solar clock or jump to sunrise, solar noon or sunset. **Studio → Sun & shadow** has the monthly paths, time zone, daylight saving, shadow controls and equinox and solstice dates. Use the actual local date when an exact astronomical event matters.
5. Open **Export** and select **Seasonal comparison**. Choose three times and a day of the month. **Build preview** shows June, September and December from a single camera. Choose PDF and A3 for a print sheet. A slot below the horizon has no direct sun or shadow.

## Move between Corridor views

| Starting view | What Site diagram receives |
| --- | --- |
| [Live city](corridor-live-city.md) | The selected feature, pinned location or camera centre, the lens radius and local lighting date and minute. The return link restores a surface view near the site and the lighting minute. |
| [Wind and solar](corridor-views.md#wind-and-solar-screening) | A picked grid cell opens a 500 m radius study at its centre. Returning from a BC site locates its screening cell. Screening estimates remain in Screening. |
| [Tabletop](corridor-views.md#tabletop) | The centre and scale of the downtown, mine, tower or span example. Mine locations request terrain. The resulting site uses the diagram’s own map and elevation sources. |
| [Mining, forests and energy](corridor-views.md) | The selected record’s point and name, or a pinned bedrock location. A mining study starts at 1,200 m. Other topics start at 500 m. A selected turbine with valid dimensions arrives as an editable model with its reported hub height and rotor diameter. The tower, housing and blades are schematic. |
| [Transmission](corridor-data.md) | A selected support opens a 150 m study. A selected condition opens a 400 m study at its displayed position. Simulated positions are illustrative. |
| [Replay](corridor-twin.md) | The shared explorer menu opens the diagram. Replay clocks, live readings, permits and scenarios stay in their original tools. |

For a link to a starting site, use [longitude first in the URL](/dev/site-diagram/?point=-122.7454,53.9128&radius=300&day=2026-09-22&minute=720). The location search box uses **latitude first**. The optional `terrain=1` flag applies to a mapped point. Use `blank=1` to work without map requests. These links carry initial parameters. Download a project to retain all edits.

## Studio controls

| Section | What you can change |
| --- | --- |
| Location | Centre, radius, north offset, circle or square, map style and opacity, satellite zoom, edge feather, terrain exaggeration, elevation, foundation and cutaway, clipped contours, grid, axes and rings. |
| Context | Building, tree, street, water and park visibility, dimensions and colours. Click a building for height, use, colour and a custom legend label. Hide features, restore the last or all, and reset individual changes. Prince George adds zoning, floodplain, utility mains and street lights. |
| Sun & shadow | Automatic site time or a manual offset and DST, date, local minute, monthly path colours and dates, compass, dome, linework, hourly markers, separate ground and face shadows, intensity and quality. |
| Climate & wind | Two winds, speed in m/s, direction **from**, temperature, humidity, arrow colours, scale and motion. Convert arrows to editable objects. An optional current estimate requires a second click to apply. |
| Objects | Search 20 symbols, insert five basic solids or six Corridor models, draw lines and areas, import media, add labels and apply motion. Move, rotate, scale, duplicate or replace a symbol. Edit visibility and materials per model surface. Link a material across objects, unlink a copy, apply UV mapping or masks, or purge unused materials. |
| Layers and Views | Select, lock, hide or isolate object layers. Switch context and analysis overlays. Save, rename, update and remove camera positions. |
| Settings | Metres or feet, global scale, text, background image, notes, placement and defaults. Use the style library to save, load or reset selected groups of settings. |

Right-click the picture, use **Diagram actions**, or focus the canvas and press **Shift+F10**. The choices follow the selected feature. Shift-click selects multiple objects. Ctrl or ⌘ while dragging duplicates. Enter finishes a drawing, Escape cancels, and Delete removes the selection or hides a mapped feature. Ctrl or ⌘ with K searches tools, objects, views, layers and palettes. Use Z with the same modifier to undo, Shift+Z to redo, and S for project files.

### Label a site

In **Objects**, search for **Location pin**. Add it and click the site to position it. Change **Object name** and press Enter. **Show name on diagram** places the label by the pin, while **List in notes** adds a colour key to the legend. You can use either choice on other objects too. Labels follow objects when you move them.

Search for **Wind** to find parallel arrows, flowing air and a vortex. The arrows and view cone start facing local north. Adjust **Rotation** to point them toward a path or vista. **Replace selected symbol** keeps the placement, layer and custom name. The dimensions of a drawn line or area are reset when replacing it with a symbol.

## Saving, privacy and offline use

- **Project and files** saves a named copy on this device or downloads a portable `.pgmaps.json`. A project includes its location, study settings, camera, views, drawings, edits and referenced media. Map data loads again from the selected source. Review the location and media before sharing a file.
- Optional recovery saves one local copy after edits. It starts off, stops on opening a different project or leaving the editor, and never replaces a named save. Restore or delete the copy from the same dialog. Use a downloaded copy for a backup outside the browser.
- **Styles** stores up to 80 named styles locally. A `.style.json` can include any of the six settings groups. Applying a style leaves your project location, date, wind readings and objects alone.
- Open [Blank studio](/dev/site-diagram/?blank=1) once while online. Check **Offline and storage** for readiness. A blank study can use typed coordinates for solar calculations, local media, saved projects and file exports without online map data. If a map request fails, **Continue without map** keeps the study, and **Undo** restores the mapped setup.
- Use self-contained GLB or glTF 2.0, PNG, JPEG, WebP or SVG. SVG becomes pixels. External model references are rejected. The limits are 10 MB per input, 1 MB for SVG, 500,000 triangles per imported model, 250 objects and 50 MB per project. A browser without WebGL 2 uses a simplified plan view.

## Outputs

| Choice | Result |
| --- | --- |
| PNG, JPEG or PDF | Current picture, a sequence of up to 12 local times, a nine-frame seasonal comparison, three combined shadow passes at 30% each, or a four-part sheet covering land use, access, climate and landscape. Batch months create individual files in a ZIP or pages in a single PDF. |
| Video | Orbit, daylight progression and object motion. Keep the tab visible. The browser selects MP4 or WebM. Preparing frames first uses more memory and can help on a slow device. |
| GLB, OBJ with MTL, STL | Local metre geometry with selected layers. GLB and OBJ are Y-up. STL is Z-up and also supports scaled print millimetres. GLB can include a vector plan texture. Check the mesh in a slicer before printing. |
| DXF | East, north and elevation in local metres. Includes selected site linework, roof and base outlines, planar symbol outlines and the bounds of solid objects. |

Geometry exports omit background photographs, provider imagery, text, animated vehicles and camera rotation. Height overrides and exaggeration affect the geometry. The terrain, shadows, street widths, building classifications and tree sizes support design studies. Confirm heights, property boundaries and services independently for engineering decisions.

## Sources and implementation

- The [Live city sheets](corridor-live-city.md) supply Prince George context and relief. Known heights are used when present. Unknown heights appear as low footprints. Coverage ends at the sheet edge.
- Other locations use [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Coverage and attributes vary. The terrain option uses Mapzen elevation tiles. Satellite options display Esri and partner imagery. The project file excludes provider tiles.
- World search sends the entered query to OpenStreetMap. **Get a model estimate** sends the mapped coordinates rounded to two decimals to [Open-Meteo](https://open-meteo.com/). The reading is current, independent of the study date. Wind arrows show direction and relative speed. They do not simulate airflow around structures.
- GeoToolkit supplies the workspace and shared controls, map and geocoding, astronomy, terrain, contours, local scene fitting and solid geometry. The editor uses PGMaps’ Corridor data, geometry, drawing tools, recording, file writers and local storage. Its source is in [dev-corridor/diagram](../src/pages/dev-corridor/diagram).

## Reference coverage

The supplied browser archive contained 593 requests over four page loads. It showed 27 distinct style previews and the editor controls, with missing preset settings and symbol responses. The gallery uses original PGMaps names, palettes and vector previews. It approximates the visible styles. The application contains no archived scripts, images, session details, or account data.

| Preview numbers | PGMaps styles in order |
| --- | --- |
| 1–6 | Midnight, Vellum, Cyanotype, Graphite, Ember, Moonlight |
| 7–12 | Daylight, Sea glass, Street atlas, Parkland, Silver, Carbon |
| 13–18 | Arterial, Campus, Watershed, Sage, Terracotta, Electric |
| 19–24 | Figure ground, Copper, Limestone, City lights, Ochre, Signal |
| 25–27 | Clay, Blueprint, Sandstone |

PGMaps uses its own project and style files, symbols, map services and local library. The reference service’s proprietary project format, cloud accounts, subscriptions, credits and private asset catalogue are outside this implementation.

## Verification

After [local setup](../README.md#local-setup), run the diagram unit and browser tests from the PGMaps root. The city browser cases require the current Corridor data. The offline test uses the production build and service worker as described in [offline-tools.spec.ts](../tests/e2e/offline-tools.spec.ts).

```sh
npx vitest run src/pages/dev-corridor/diagram
npx playwright test tests/e2e/corridor-diagram.spec.ts
npm run check:changed -- --base origin/main
```
