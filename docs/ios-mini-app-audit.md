# iOS mini-app review · 13 December 2026

## Recommended order

1. **Prove table reliability on the phone.** Repeat the release test below on the affected iPhone, first with EV Chargers, then Network coverage and BC Assessment. Capture a hang or termination report if it recurs. A simulator pass cannot establish what happened to a TestFlight process.
2. **Share the actual table columns.** The clients share searching, sorting and geographic filtering. The browser has typed columns per layer. Many iOS maps put multiple attributes into one Details string. Start with assessed values, monitoring visits and incident dates. A person should be able to sort a dollar value numerically, summarise a count, or export a date without splitting text.
3. **Reopen selections across devices.** Returning from details now keeps the table session on the phone. Give a selected feature and its active view a link both clients can reopen. Include the date, unit, data edition and supported filters. Keep private field notes out of URLs.
4. **Expand time and comparison tools.** Use a common date picker, series chart, colour breaks and unit labels for CANUE, Air Quality, Drinking water and Flood. Download the same data window the chart uses. Show the observation time separately from the time it was downloaded.
5. **Connect the labs and specialist layers.** Reuse the working Projects model editor in Index Lab, then add regional inputs for Density and Correlation. For heavy raster or specialist views, keep a link to the matching web view until the iPhone can reproduce a reference result within its memory budget.

## Legend and boundary review

I opened all 27 web destinations in Chromium, using *Where Does Northern B.C. Begin?* for Projects. The [live phone test](../apps/mobile/test/liveMaps.test.ts) read the 26 record sources, checked for labels and colours, and matched the sum of the bins to the row count. [ParcelMap](../apps/mobile/test/flows/ios-map-catalogue.yaml) uses vector tiles and was checked separately on the iOS simulator. These checks cover opening views and data contracts. A matching count alone cannot establish that the same geography, time period or rendering is in use.

| Map | What the legends mean today |
| --- | --- |
| Explorer, Food Safety | Both clients use the five Explorer layers and the inspection period, violation buckets and hazard colours for Food. A cluster count and an inspection count have different meanings. |
| Parks & Trails, Transit | Both open Parks & Trails on parks and trails, with amenities off. The phone distinguishes park classes, trails, amenities, routes and stop types. Route counts refer to line features. The web key also controls individual layers. |
| Drinking water, Flood, Monitoring | Both use facility hazard ratings, station return periods and monitoring site types. Phone ratings describe facilities. Current advisories, area totals and flood basin overlays need their own sources and keys. |
| Drought, Heat & Shade | Shared drought levels distinguish a missing report from one without a numeric level. Heat & Shade distinguishes tree points, forest areas and cooling access proxies. |
| Property Crime, WARS, BCER wells, Remediation | Both use incident categories, species, well orientation and registry location colours. The phone has a limited crime window. It does not show all web overlays, such as winter ranges. |
| BC Assessment, ParcelMap | The phone uses the web assessed-value stops for current parcels. It labels the actual intervals, including values above the last cutoff. ParcelMap distinguishes candidate fills and selected outlines. Neither selection nor a visible tile implies a complete inventory. |
| Projects | Chapter keys follow rendered layers and show labelled highlights as outlines. The web reader still supports more specialised layers and interactions. |
| CANUE, Census | Both clients open on the choices in `src/lib/mapApps/defaults.ts`: CANUE on the 2023 annual mean and Census on population density by dissemination area. Areas without a matching series are omitted on the phone. |
| Air Quality, EV Chargers | The web opens with monitor networks and station cluster sizes. The phone classifies PM2.5 readings and charging levels. Give both clients a shared choice of metric before comparing the colours. |
| Litter, ICBC, Network coverage | Phone points represent reports, crash locations and cell sites. The web offers litter categories and crash density. Network coverage had no standard key at opening. A cell location does not describe the area served. |
| Walkability, Index Lab, Density Lab, Correlation Lab | Shared geography alone is insufficient. The phone uses community summaries and presets. Verify score definitions, denominators and breaks before comparing the web index or density map. A single scale cannot represent the web correlation grid. |

The [legend walkthrough](../apps/mobile/scripts/map-legend-smoke.ts) opened the keys of all 26 ordinary maps on the iOS simulator. The story flow below covered Projects separately. The [display](../apps/mobile/test/flows/ios-map-display.yaml), [layer picker](../apps/mobile/test/flows/ios-map-picker.yaml) and [search](../apps/mobile/test/flows/ios-map-search.yaml) flows exercise the common controls.

**Boundaries.** The phone legend names the areas actually loaded. **Emphasize outlines** changes their edges without reclassifying the data. Drought and ParcelMap have dedicated strokes. Older downloads can still show a generic layer if they predate the new category fields. Refresh a snapshot to get the additional attributes.

The website's [Boundaries explorer](../src/pages/DevBoundaries.tsx) also supports choosing, comparing and inspecting geographies. That workflow remains web-only. Start with the boundary choices available for each dataset, the source year, the join field, the unit and the policy for missing values. Keep reference outlines separate from a change of analysis area. Switching the analysis area must update geometry, totals, legend, table, chart, download and share link together. A practical first test is a CANUE area with no observations next to one with a measured zero.

**Story maps.** The [reader](../apps/mobile/src/projects/reading.ts) uses the authored layout and chapter override. Scrolly and floating sidecars start low on portrait iPhones. Slides and docked sidecars start halfway up. Chapters without map content can use the expanded reader. **Map** and **Read** adjust the sheet, while wide screens place the text beside the map. Android uses the available half and full sheet positions. The [iOS flow](../apps/mobile/test/flows/ios-story-reader.yaml) checks chapter navigation, the key, the reading positions and rotation. The live guide check covered 140 guides and 555 chapters including overviews, without exercising every interactive layer on a device.

## Catalogue

This compares the [destination registry](../packages/map-apps/src/catalogue.ts), [native readers](../apps/mobile/src/maps/datasets.ts), [regional calculations](../apps/mobile/src/maps/regions.ts) and [native tools](../apps/mobile/src/tools/registry.ts) with their web routes. Counts are from one online read of the default iOS datasets. They measure the rows delivered to the phone, including unlocated records. They are not web totals. A proposal in the last column names the next useful part of the web workflow to bring over or verify.

| Destination | Rows | Available on iOS | Next web workflow to cover on iOS |
| --- | ---: | --- | --- |
| [Explorer](../src/maps/explorer) | 2,337 | Combined food, parks and transit layers, map tools and field work | Reopen the same layer selection, feature and table from a shared browser view. Check field-package attachments both ways. |
| [Food Safety](../src/maps/foodmap) | 457 | Inspection findings, comparison, spinner, favourites, hazard and violation views | Bring the rating-change list and inspection range selection into the same filtered view as the table. |
| [Parks & Trails](../src/maps/parks) | 1,437 | Park and trail details, profile, directions and nearby amenities | Filter the map by amenities and surface. Distinguish nearby amenities from amenities inside a park. |
| [Transit](../src/maps/pgdata/TransitDataSection.tsx) | 496 | Stops, route geometry and scheduled departures | Toggle individual route colours from the legend, expose stop type and status as columns and test the service date offline. |
| [EV Chargers](../src/maps/pgdata/evCharging.tsx) | 15,462 | Station inventory, connector and level filters | Add boundary selection, regional totals and scoped exports. Keep unknown live availability explicit. |
| [Projects](../src/maps/project-story) | 140 | Catalogue, chapter maps, research packs, climate layers and editable supported index presets | Show an itemised list of online-only media, layers and unsupported interactions before saving each project. Check rendering per chapter. |
| [Air Quality](../src/maps/airquality) | 3,050 | Stations, recent history and comparisons | Add the web heatmap, boundary summaries and correction information alongside the active pollutant. |
| [Heat & Shade](../src/maps/pgdata/MiscDataSection.tsx) | 5,788 | Trees, forest polygons and facilities | Add dated Landsat surface layers and scene provenance. Keep a tree proxy distinct from measured surface temperature. |
| [Drinking water](../src/maps/pgdata/water) | 1,125 | Facility and system inventory | Link the notice timeline, sample reports and source dates to the selected facility. The current location alone cannot establish service or safety. |
| [Flood](../src/maps/pgdata/flood.tsx) | 522 | River stations and observation details | Add basin polygons, station categories and the full station readout. Identify the issuing source and reading time. |
| [Drought](../src/maps/drought) | 40 | Annual peak, dated reports, basin history and comparisons | Round-trip the selected report, year and basin. Validate missing reports, level zero and legend colours together. |
| [Monitoring](../src/maps/enmods) | 32,234 | Sites, IDs, types, visit counts and last visit dates | Extend search to permit and holder fields and expose the latest visit and source references as structured details. |
| [CANUE](../src/maps/pgdata/CanueSidebar.tsx) | 56 | 2023 monthly PM2.5 and ozone for local dissemination areas with data | Add dataset families, years, ranges, grids and alternate boundaries. Display which areas have no data. |
| [Litter](../src/maps/pgdata/openLitterMap.tsx) | 18,981 | Report locations, dates, categories, objects and item counts | Add the web hexagon density view, category controls and totals for the visible area. |
| [Census](../src/maps/census) | 135 | Local 2021 population, age, household and dwelling comparisons | Expand variable and geography selection and keep suppressed counts distinct from zero in charts and exports. |
| [Property Crime](../src/maps/pgdata/CrimeDataSection.tsx) | 2,000 | Category and date filters and report trends on a capped snapshot | Add the density view and clarify the history covered by the 2,000-record limit before comparing trends. |
| [Walkability](../src/maps/pgdata/walkability.tsx) | 31 | Community profile | Bring over the variants, factor weights and equation preview, then the fine-scale heatmap. |
| [Network coverage](../src/maps/networks) | 54,720 | ISED cell sites, operators and technologies | Add the CRTC and carrier coverage layers and grid controls. A tower location alone does not show service coverage. |
| [ICBC crashes](../src/maps/pgdata/icbc.tsx) | 1,659 | Locations, crash type, year and report count | Add dataset toggles, crash-type symbols and separate numeric columns for comparing intersections. |
| [WARS wildlife collisions](../src/maps/pgdata/wars.tsx) | 40,985 | Species, date, town and animal count | Add month and year charts, species filters, density and winter-range overlays. |
| [BC Assessment](../src/maps/bcassessment) | 30,634 | Parcel outlines, address, PID, values and build year | Start with numeric valuation columns. Add boundary summaries, history and related bylaw context. |
| [ParcelMap](../src/maps/parcelmap) | Tiles | Tap a screened parcel for PID, ownership category, class, status and district | Validate identification and source details. A bounded feature query with deduplication is needed for a table. A tile sample is not a complete parcel list. |
| [BCER wells](../src/maps/pgdata/bcer.tsx) | 39,506 | Surface locations, well number, operator, area and formation | Add orientation and production filters with links to the relevant well and operator profiles. |
| [Remediation](../src/maps/remediation) | 27,984 | Registry locations, addresses, site and file numbers | Surface record-request links and catalogue provenance and make site and file numbers separate export fields. |
| [Index Lab](../src/maps/scorebuilder) | 31 | Three community score choices. Supported project presets have a separate editor. | Use the project editor for standalone factor selection, weights, coverage, rankings and reusable models. |
| [Density Lab](../src/maps/scorebuilder/lib/labs.ts) | 31 | Transit stops, amenities and intersections per area | Add a measure and boundary picker, units, cluster analysis and typed numeric export. |
| [Correlation Lab](../src/maps/scorebuilder/lib/labs.ts) | 31 | Three predefined pairs of community measures | Offer variable pairs, a linked scatterplot and a count of observations excluded for missing values. |

## What to share

Keep React Native for the mobile shell. A mini-app supplies its data, columns, colours and tools. It should not implement a second table, camera, observation editor or download manager.

| Concern | Shared implementation | Platform responsibilities |
| --- | --- | --- |
| Map and table | [Camera targets](../src/lib/mapApps/resultCamera.ts), [map frame and hit selection](../src/lib/mapApps/interaction.ts), [result rows](../src/lib/mapApps/resultTable.ts) | The renderer projects screen points. The phone [measures the open map](../apps/mobile/src/maps/useMapPresentation.ts) and keeps the table query stable while reading a detail. The browser keeps its own panels and layer-specific columns. |
| Inspection | [Feature inspector](../apps/mobile/src/features/map/FeatureInspector.tsx) for mobile mini-apps and the existing observation editor | Native camera, photo picker and storage. A local association uses the map, layer, title and first coordinate. A renamed or moved feature can lose that association. The note remains in the notebook. |
| Field work | [Street archive writer](../src/lib/fieldNotes/streetTransfer.ts) and [track calculations](../src/lib/fieldNotes/track.ts) | The phone owns the [download checkpoints](../apps/mobile/src/offline/checkpoint.ts) and [GPS journal](../apps/mobile/src/location/background.ts). A browser can use the calculations without importing a phone API. |

The shared TypeScript modules can run on either platform. The interactive sheet, split panel, device download recovery and recording controls in this pass are mobile features. They do not imply an equivalent browser control or synchronization between devices.

## What the release checks establish

The iOS simulator froze during the sequence Explorer → Food Safety → Parks & Trails → Transit → EV Chargers. The main thread was laying out a SwiftUI-hosted React Native view and waiting on the text measurement mutex. The JavaScript thread was measuring a paragraph and waiting for a text storage notification to finish. This was a live process sample during development of the new sheet. No Apple crash report connects that sample to the earlier phone issue.

The grid now waits for nonzero dimensions and a quiet layout frame before mounting text. The last complete size constrains the grid during resizing. The touch host reconnects when the measured layout enters or leaves compact mode. A React rendering failure can return to Results or the map and records only a local issue category and time. A native hang or process termination bypasses React recovery.

After the change, a single Release session on an iPhone 17 Pro simulator running iOS 27.2 opened all 26 tables, tapped the first row in each, and checked that ParcelMap had no grid. A separate ParcelMap tap opened parcel details. The EV Chargers repeat test passed four consecutive table → detail → close cycles. Food Safety tests exercised both entry points, scrolling, rotation, sorting, column controls, summary and the share menu. The menu check stops before sending any files. The web checks covered map controls and table behaviour in Chromium. The API and App Store Connect showed no submitted crash or screenshot feedback at review time.

The [sheet regression flow](../apps/mobile/test/flows/ios-map-table-sheet.yaml) exercises repeated presentation and fitting. The [rotation flow](../apps/mobile/test/flows/ios-map-table-rotation.yaml) checks the row position and column controls. Run the [live data check](../apps/mobile/test/liveMaps.test.ts) with `PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test -- test/liveMaps.test.ts` to recheck the published datasets.

### Repeat the development checks

With the development client running on the simulator, start from an online map with no sheet open. From the repository root, generate one flow from the same catalogue used by the clients. This lets new mini-apps join the test automatically.

```sh
node_modules/.bin/tsx apps/mobile/scripts/map-table-smoke.ts > /tmp/pgmaps-tables.yaml
maestro test /tmp/pgmaps-tables.yaml
maestro test apps/mobile/test/flows/ios-map-table-sheet.yaml
maestro test apps/mobile/test/flows/ios-map-overlap.yaml
maestro test apps/mobile/test/flows/ios-table-return.yaml
maestro test apps/mobile/test/flows/ios-map-table-rotation.yaml
maestro test apps/mobile/test/flows/ios-map-table.yaml
```

The catalogue check opens each table, selects the first row and returns from the detail or guide. ParcelMap is the tile-only exception. The focused flows check repeated opening, coincident Food Safety records, the linked photo editor, split view, rotation and the table controls. They do not send a file or take a photo.

On the iPhone 17e simulator, swiping to a later field and choosing **Summary → Columns → Rows** exposed a second issue. The horizontal offset could be restored before the listener for the pinned Name column attached. The grid now sets both offsets together. The [table flow](../apps/mobile/test/flows/ios-map-table.yaml) checks that both Name and Hazard rating remain visible and that a name opens its detail. The rotation flow returns from a scrolled row before rotating.

For offline recovery, start a Food Safety download with streets, pause after several tiles, terminate the app and relaunch. Open **Saved → Downloads**, check the saved count, resume and verify **Open offline** becomes available. The iPhone 17e simulator recovered from 33 of 439 tiles and saved 431 records with the completed basemap.

For GPS, the [journal tests](../apps/mobile/test/recording.test.ts) use SQLite with simulated fixes. In the iOS simulator, **Measurements → Start background track** also exercised the permission warning, recording, pause, resume and saving to Field notes. Two simulated sections 1.1 km apart yielded 21 fixes and 158 m of travel. Repeat the sequence on the phone with the screen locked between fixes and check that the gap contributes no distance.

### Repeat on a phone

1. Record the build, iOS version, map name and approximate time. Start the five-map sequence above. Open the grid, tap the first row, close and switch maps. Also try **Results → Table**. Note whether the screen freezes, returns to the Home Screen, or shows a recovery message.
2. On Food Safety select **Visible** and pan while the sheet is halfway up. Verify the count changes. Expand, sort, scroll several screens, rotate, advance the columns and rotate back. The row and extent should survive. Verify search, summary and the **…** menu against the same rows.
3. Check a cluster, a long trail, a basin and a saved camera. Verify **Fit rows on map** with a filtered set. Repeat with an offline area and with Reduce Motion enabled.
4. If the issue recurs, check the in-app diagnostics and the TestFlight feedback for that build. For a termination, inspect the matching device diagnostic report. For a freeze, collect a running process sample or hang report. Keep raw device logs, locations and photos out of the repository.
