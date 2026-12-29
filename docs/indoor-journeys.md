# Check an indoor journey on the web and in Field

The same campus data should produce the same stop, distance, access warnings and next action across the browser, Field and a kiosk link. Verify the journey again after a drawing, access rule or directory update.

## Offline review and GeoToolkit patch

Download the [indoor review pack](indoor-map-review/PGMaps-Indoor-Review-Pack.zip), extract it and open `PGMaps-Indoor-Verification.html` in a browser. It includes desktop and phone screenshots, Field export checks, the 31 search cases and a checklist you can save as CSV. The pack records PGMaps commit `5249e8945`. This branch already contains the application changes in the ZIP.

The [GeoToolkit accessibility patch](indoor-map-review/PGMaps-Sheet-Accessibility.patch) gives the mobile panel’s resize handle and show or hide button separate keyboard focus. It includes a browser test and matches the copy in the ZIP. PGMaps still pins GeoToolkit `9d083cbb8`. The fix needs to pass [GeoToolkit’s own checks](agent-rules/shared-ui.md) upstream before the pin moves.

To check that the patch still applies without changing the submodule, run this from the PGMaps root.

```sh
git -C packages/geo-toolkit apply --check ../../docs/indoor-map-review/PGMaps-Sheet-Accessibility.patch
```

## Run the checks

Use the Node version and installations in the [local setup](../README.md#local-setup), including Field. Run from the repository root.

```sh
npm run indoor:check
npm run indoor:check:web
```

The first command runs the indoor plugin, visitor package, synthetic pilot, campus and Field tests. The second uses Playwright Chromium. It verifies the public visitor archive against the repo pin, extracts only the approved files in a temporary directory and starts a loopback Vite server. No sibling OpenIndoorMaps checkout is needed. It closes the server and removes only the temporary files on exit. To use an installed Chromium, set `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH`. To target an existing local dev server, set `PGMAPS_E2E_BASE_URL` and serve the same visitor there. The browser checks include the local access editor and make no edits to campus files.

To repeat the journeys with Playwright WebKit, install that browser with `npx playwright install webkit` and run `npm run indoor:check:web -- --project=webkit`. Use `PGMAPS_WEBKIT_EXECUTABLE_PATH` for an existing Playwright WebKit executable. The desktop and phone runs use different viewports, touch settings and user agents. On Linux these runs do not exercise iOS itself.

To focus on one walk, run `npm run indoor:check:web -- --grep "washroom"`. When software rendering the maps, keep other CPU-heavy checks separate.

| What changed | Additional check from the repository root |
| --- | --- |
| Drawing, picking, floor controls or map editing | `npm run indoor:check:web -- --map` stages the same visitor for the [broader map checks](indoor-maps.md#try-the-map). Tests that require missing private review files skip. |
| The site bundle or public visitor | Run `npm run build`, then `npm run indoor:check:web -- --built`. This serves the existing `dist/` output with Vite preview and tests the public entry points without the development middleware. Rebuild after changes. |
| Printed signs, links or the kiosk planner | `npm run indoor:venue -- <folder>` produces the [kiosk package and receipt](indoor-maps.md#a-venue-package-for-other-screens). The venue tests check the archive, allowed public data, directions and instruction handoff. |

`npm run indoor:check:web -- --grep "31 common"` runs the 31 searches in [visitorQueries.testing.ts](../src/pages/dev-indoor-maps/visitorQueries.testing.ts) in Find and Destination at both widths. The first row must name the right place, offer an explicit correction or explain why the map cannot give directions. Press Enter on “bookstore” and check for 07-240. In a fresh tab, a printed sign with just a starting point opens the destination field. A conflicting floor cannot change a visitor's start.

Field's `indoorSearch.test.ts` uses that same list in Find, Starting point and Destination. It runs the sheet, controller and packaged directory with stand-ins for native controls. It checks the text the user gets, including the P01 sign at the bus shelter. A second check supplies a 40-minute opening to the Field booking adapter and operates the duration, arrival and seat controls on the rendered sheet. `indoorCards.test.ts` exercises the actions and accessibility announcements on the trip and maneuver cards in regular and compact layouts. Above 120% system text size the app stacks the three text buttons. Check that the step arrows come first and the floor menu has the full card width.

Field's `indoorController.test.ts` runs the React controller against the packaged visitor and step map. The tests send results back out of order, dismiss a proposed walk, change a lift landing manually, change pace, replan the return and end a trip. They replace platform feedback and text input, so use a device to inspect the actual sheet and VoiceOver or TalkBack before a release. See the [Field guide](../apps/mobile/README.md).

### Check the map shipped in Field

Export once after changing the app, shared decisions or assets. From the repository root, run

```sh
(cd apps/mobile && npx expo export --platform ios --platform android --max-workers 1)
npm run indoor:check:web -- --field
npm run indoor:check:web -- --field --project=webkit
```

Use `PGMAPS_FIELD_EXPORT` to point to an export outside `apps/mobile/dist`. [The export check](../tests/e2e/indoor-field.spec.ts) finds the indoor component in Expo's generated HTML and verifies the visitor archive, five floor files, ground and directions data byte for byte against each platform’s asset list. WebKit uses the iOS file directly. Chromium uses the Android export with the two entry files supplied in memory. The test rejects external requests.

The host supplies the same props and asset callbacks as Field. The exported map must search, return a native floor, open the clinic route and its outdoor comparison, preview a lift detour, recognise the study link and read the simulated totals without reloading the campus.

The test also supplies a camera centred on each landing, finds the painted switch and calls the same tap handler Field uses. Check the two captures in Playwright’s output. Floor 2 should offer Floor 3 in light mode and Floor 3 should return to Floor 2 in dark mode. Only the embedded map layer is present. The surrounding space is where the phone adds its basemap. The test checks the native floor data is ready when the detailed layer is turned off. A device is still needed for the native controls, map gestures, haptics, screen reader and operating system link handling.

### Record a device or site run

Copy [the acceptance checklist](indoor-acceptance.csv) for each build, drawing and target. Use the six **Web and Field** rows on each client, then the rows specific to **Web** or **Field**. Use the **Venue** rows with the venue team. All 14 rows start as **Pending**. Mark a completed check **Passed** or **Needs review**, or use **Blocked** when the check cannot be completed. Record the target, revision and UTC date. Keep personal details, device identifiers and patient information out of the file.

A browser viewport cannot establish native control sizing, speech or operating system link handling. On the website, check keyboard focus on the phone sheet’s resize handle and its buttons separately. In Field, use the screen reader on each platform. Repeat the venue rows when a public drawing or access rule changes.

### What to check on each client

| Journey | What you should see |
| --- | --- |
| Find and Directions | Try Medical Clinic, 05-161, 07240, 7 240 and libary. Choose a correction explicitly. A complete unknown number cannot pick a different building. 04-313 can be found on the map but cannot start a walk. |
| Bus shelter P01 to clinic reception 05-161 | With the current public paths and no closure, compare 303.0 m via 05-165 with 320.7 m via 06-201. The second route cuts outdoor walking from 294.3 m to 92.6 m. Switch, reload and switch back. Report estimated outdoor grades separately from entrance thresholds. |
| Building 10, 10-2014 to 10-3012 | At step 3, inspect the departure and arrival of Lift 10 West. Repeat the cue and check that the step stays selected. Avoid that lift, confirm a 127.5 m walk in place of 46.6 m, and clear the exclusion. A link to the old step must open the overview if the actions have changed. |
| P01 to 07-240 | Choose **I’m lost** and try 04-313 and then 06-201. The second sign previews four steps over 15.0 m, including a lift. Cancel once, then accept. At the destination, choose **Return to start**. Verify the reverse walk is planned afresh. |
| 07-240 to 10-1060 | Choose **Avoid steps**. Preview a washroom stop, confirm, share, reopen and remove it. The chosen room, total extra walk and number of floor changes come from the two checked legs. |
| Library study rooms | A continuous 40-minute slot fits a 30-minute visit after 10 minutes of walking. It fails after 15 minutes, for a 45-minute visit or when the room lacks a requested accessible seat. Switch from Floor 2 to Campus outdoors. The building badge, room labels and list must agree. Open `?view=study&studyFor=30&arriveIn=10` in Field and reopen it in the browser. The times are relative to when you open the link. Seat preferences, room names and bookings stay out of the link. Old or missing times keep the directory and official booking link available. |
| Access editor on desktop | Choose **Check 7 visitor walks** at a fixed campus departure time. Compare the saved and draft rules. Inspect the first changed action, reason, door, distance and lost access. Check signage on site before publishing a changed turn. |
| Simulated building view | Change the building, level or stack, scenario and clock. The browser has nine display modes. Field shows aggregate simulated readings and opens the full web map with those choices. **Library, live** reads the real library separately. |

Repeat on a narrow phone, a short landscape viewport and desktop with keyboard navigation. `npm run indoor:check:web -- --grep "landing clear"` opens the lift at 320 × 568, rotates into 568 × 320 and 640 × 320, pans away, returns to portrait and recentres. It checks the drawn floor label against the card bounds and keeps **Back to this step** clear of both cards. `npm run indoor:check:web -- --grep "twice the normal"` repeats the lift in dark mode with 200% text. Check that all eight actions can receive focus, the floor stays visible and repeating or advancing returns the instruction to its first line. The shared floor renderer chooses lettering after the floor filter changes the chip colour. `outdoorVisibility.test.ts` checks the drawn label against its background for a contrast ratio of at least 4.5 in both themes. The tablet check keeps the four map controls available with the sidebar open at 768 × 1024 and after rotation. At 200% text it checks the active step with the sidebar folded away, then restores normal text. Switching between the current landings from the map or the floor menu also keeps the active instruction. On a device, check the screen reader, larger text, rotation and opening links in both directions. Sharing a problem uses the visitor’s explicit copy or share action. No report is sent by the test.

## Where the decisions live

- `visitorSearch.ts` reads room numbers, drawing-only locations and the directory for both clients. `routeLink.ts` resolves printed signs against the exact venue, room and supplied floor. Pasted sign links cannot supply a new destination, profile or outage.
- `visitorWorker.ts` runs the campus rules for web, the embedded Field map and the kiosk. Each calculation starts a separate worker and honours the caller’s cancellation signal. Identical copies of the script share a temporary URL through a burst of entrance checks. The last worker releases the URL after a second to let WebKit finish a pending module load.
- `planTrip.ts` refuses an indoor walk when an active closure cannot be checked. This includes a hallway between outdoor stops. The browser and Field tests disable the local rules worker during a lift exclusion. The visitor must see that the current route is unchanged, get no unverified alternative and be able to retry.
- `visitorTrip.ts` freezes the departure time and evaluates both route choices against the same rules. The alternative gives outdoor distance twice its usual weight and must save at least one outdoor metre. It is a comparison of viable walks, with no promise of weather cover, accessibility or a globally minimal outdoor distance. An unverified outdoor route stays unavailable for the step-free profile.
- `alongWalk.ts` tries up to five mapped washrooms within 35 m of the starting route on its floors. The distance to the line only shortlists candidates. Both legs must route successfully without access warnings. A new suggestion needs the start or a newly confirmed sign. The chosen stop travels in the link by its public key.
- `indoorTiming.ts` uses 72 m/min or a session-only slower 48 m/min. Each stair floor adds 10 seconds. Each lift ride adds a single 40-second boarding allowance and 5 seconds per floor. These are estimates. The guide, review and service arrival use the same clock. A short walk uses seconds, with **under 5 s** for positive times below five seconds.
- `tripGuide.ts`, `guideStep.ts` and `useLanding.ts` keep the active instruction separate from its visible floor. `instructionRow` gives both lists the same door, floor, lift name and walking distance. Screen readers and the repeat action get “Floor 2 to Floor 3” in words. The automatic preview waits 900 ms. Choosing a landing cancels the timer. Both buttons require mapped geometry. `stepCamera.ts` accounts for the width used by the cards on a short landscape phone. The web view also corrects the zoom for the height of the floor above the terrain, using the drawing’s datum while elevation tiles are loading. Web cards scroll vertically when text is enlarged. The landscape column in Field scrolls as a unit. Both bring the next instruction back to the top. A transfer uses the next segment only on the same indoor leg, preserving explicit facility and basement landings.
- `instructionLink.ts` checks an instruction bookmark against the ordered public steps. It detects a changed walk and is not an authorization mechanism. Older links with only an instruction number still work. `closureLink.ts` keeps published outages distinct from visitor and link choices. Clearing personal restrictions leaves published rules in place.
- `visitChange.ts` prepares a separate proposal for a sign, a washroom or a blocked door or lift. `routeHelp.ts` builds a review note from the issue, side or transfer, public label and drawing revision. It excludes free text, coordinates, endpoints, personal names and photos. A local avoidance expires when the trip ends. Only the restriction follows a deliberately shared route.
- `campusLabels.ts` and `markLayout.ts` reserve room for the library badge and keep nearby landmarks from covering other tap targets on either client. A selected place comes first, followed by safety, services and features. The web map also reserves the actual positions of the map controls. A marker hidden at one zoom can reappear when the map moves. Its directory entry stays available.
- `studyRooms.ts` evaluates continuous windows in the campus time zone. Refresh every five minutes and discard times after two missed intervals or more than a minute of future clock skew. Empty feeds, unreadable spans and feeds with no matching rooms cannot establish availability. An empty list for a known room means the library lists no free times for that room. `studyAvailability` removes published closures, including midday breaks, before either client displays room details. Missing building hours remain unconfirmed. `useStudyVisit` keeps the same filters for the list, the floor and the campus badge.
- `serviceAdvice.ts` uses the destination’s listed schedule at arrival. A missing source or check date, a check later than arrival or a check older than the map editor's one-year review window leaves hours unconfirmed. This affects the advice about the service. The actual entrance rules still govern the route.
- `live/preview.ts` validates the scenario and selections, and derives room and equipment totals from the same simulated day for both clients. The simulation handoff admits only building, floor, look, mode, scenario and minute. The map has no live staff or equipment feed.

## Separate rehearsals for a future public venue

`scripts/indoor-maps/pilot.test.mjs` uses a fictional clinic in local metres. Its two entrances, pickup point, public lift and desk exercise the same path solver and campus clock as the visitor. It withholds a route when a check lacks an owner, source, verification time or usable expiry. A closed desk blocks a trip to it while a safe return can remain possible. The scope check in the equipment fixture is only a test input. No staff login, equipment endpoint or hospital data is installed in either client.

Before using a real site, obtain an approved public drawing, access rules, service contacts and sign inventory. Walk each route both ways with the venue, including after-hours and lift failures. Staff equipment requires a separate authorized service. Readiness and position have independent timestamps. A fresh location cannot clear a cleaning hold. Positioning trials must compare observed errors and paired recovery times with the sign flow on the same checkpoints. Synthetic results cannot validate a blue dot, clinical use or an emergency exit.

## Reference checks

The references below informed behavior and tests. PGMaps uses its own code and the existing GeoToolkit router. Links pin the sources reviewed. Live demos can change independently.

| Project | Check performed | PGMaps application |
| --- | --- | --- |
| [NavigaTUM](https://github.com/TUM-Dev/NavigaTUM/tree/095ec318f3b74396ab27e407ab484a9dc629483e) | [Campus demo](https://nav.tum.de/), Audimax 0509.EG.980, free rooms and wheelchair-accessible facilities. Some availability was unknown. | Share the service index and make unknown times visible. |
| [c3nav](https://github.com/c3nav/c3nav/tree/2d51d310589a0225b38a97caf3bf1a73bde04fb0) | [Event map](https://c3nav.de/), elevator 39I on Z to the Helpdesk on Level 1, 430 m. Inspected path preferences and reporting without submitting. | Keep an exclusion local and preview a detour before changing a walk. |
| [IndoorKit](https://github.com/vivi-shiki/IndoorKit/tree/d3813583b8a56d245f6f79197676ea8407a0943a) | [Hospital, parking and museum demos](https://vivi-shiki.github.io/indoorkit-demo/?lang=en) and the project’s verification suite, 232 tests. The demo readings were simulated. | Separate simulated operations, published services and live booking times. |
| [GeoLibre](https://github.com/opengeos/GeoLibre/tree/96299011ba258ae14d536201e6a1b21e4b338c90) | Ran 47 IMDF and IndoorGML checks, including URL detection, file handoff and conversion. | Keep stable public identifiers separate from geometry and path connectivity. |
| [indoor=](https://github.com/indoorequal/maplibre-gl-indoorequal/tree/40e90fd8aa13099612d89ff56332a5578b67a774) | Ran the six level parsing and ordering tests. | Preserve level names such as Lower and Main through the handoff. |
| [NavCog](https://github.com/hulop/NavCogIOSv3/tree/15e66567539940a17fad5277eac2b7b97bcc4acf) | Formatted the English instructions using GNUstep. Five assertions covered the floor, basement, lift in both directions and exit cue. No beacon or iPhone trial. | Give both floors and a repeatable cue, even without a photo. |
| [OpenCampus GIS](https://github.com/CampusMap-OpenLab/open-campus-map/tree/6f49bcf526a6d200fef257bb5fd6c8a93d3e9a59) | Ran its graph and Dijkstra functions on a one-way test with short stairs and a longer step-free branch. | Apply the visitor’s constraints on every leg, including an optional stop. |
| [OsmInEdit](https://github.com/PanierAvide/OsmInEdit/tree/cd1e9551b5049c61a54e0c270bbacd507a7221a2) | Opened map editing and floor-plan import in the [web editor](https://osminedit.pavie.info/). Checked disabled controls, then selected a synthetic PNG offline and stopped at the account prompt. No upload or save. | Compare saved and draft access rules before saving. |
| [Google RTT Positioning Tool](https://github.com/google/rtt-positioning-tool/tree/e701d36a5c1b7781ab8addf3c345e071920fac9c) | Opened [synthetic data](https://google.github.io/rtt-positioning-tool/rtt-positioning-tool.html). Checked 3 m across and 4 m along a line, a 5 m error, a time window and absent ground truth. No radio measurements. | Measure wrong floors, wrong corridors and recovery against a manual baseline. |
