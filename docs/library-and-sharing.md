# Library and sharing

A personal library of routes, tracks, areas, waypoints and notes, in folders and ordered lists, on the web (`/library`, a panel on `/dev/outdoors` and `/dev/ski-hills`) and in PGMaps Field (**Notes → Library**). A list can be shared as a link or a file.

**There is no server. Sharing sends a copy.** The person who opens a link or file gets their own list. Later changes reach them only through a newer link or file, and nothing they do reaches the sender. Invitations, people editing one list together, and roles all need a server. This page ends with the path to add one.

## Where it lives

| Part                                                                              | Where                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model, hash, geometry, stats, query, store, share, files (pure, core-typechecked) | `src/lib/library/`                                                                                                                                                                                                  |
| The share envelope and link forms                                                 | `src/lib/share/envelope.ts`                                                                                                                                                                                         |
| The Apple app-site association                                                    | `src/lib/share/appLinks.ts`, `scripts/app-site-association-plugin.ts`                                                                                                                                               |
| The site origin                                                                   | `src/config/site.json`, read through `src/lib/siteConfig.ts`                                                                                                                                                        |
| Web storage (IndexedDB `pgmaps-library-v1`) and hooks                             | `src/lib/library/web/`                                                                                                                                                                                              |
| Web panel and map layer                                                           | `src/components/ui/library-panel.tsx`, `src/components/ui/map-library-layer.tsx`                                                                                                                                    |
| Web pages                                                                         | `src/pages/Library.tsx` (`/library`, and lists opened at `/s`), the **Library** section of `/dev/outdoors` (`src/maps/outdoors/planLibrary.ts`) and of `/dev/ski-hills` (`src/pages/dev-ski-hills/routeLibrary.ts`) |
| Trips: model, merge, share, typed places (pure, core-typechecked)                 | `src/lib/trips/`                                                                                                                                                                                                    |
| Trips: web storage (IndexedDB `pgmaps-trips-v1`) and page                         | `src/lib/trips/web/`, `src/pages/Trips.tsx` (`/trips`), `src/pages/trips/`                                                                                                                                          |
| Which page a share link opens                                                     | `src/pages/SharedLink.tsx` (`/s`)                                                                                                                                                                                   |
| Field storage (SQLite `field-saved-library.db`), screens and map layer            | `apps/mobile/src/library/`                                                                                                                                                                                          |

## The model

Each record (`LibraryItem`, `LibraryFolder`, `LibraryList`) carries `id`, `createdAt`, `updatedAt`, `revision` and an optional `deleted` tombstone. These live only on the local model and are never put in a link or a file. A deletion leaves a tombstone rather than removing the row, so a later sync can tell "deleted" from "never seen".

- **Item**: `kind` (`route`, `track`, `area`, `waypoint`, `note`), `title`, `notes`, `tags`, `geometry`, an optional `colour` and `source`, a `folderId`, and `contentHash`. Waypoints are Points, routes and tracks LineStrings, areas Polygons. A note may have no geometry. Positions are `[lng, lat]` or `[lng, lat, elevation]`, rounded to 5 decimals (about 1 m).
- **Folder**: a name. Deleting one moves its items and lists to the top level.
- **List**: `name`, `description`, `folderId` and ordered `itemIds`. An item can be in many lists. A list gets a `shareId` the first time it is shared, plus `sharedUpdatedAt` when it came from a share.

Every row read from storage or a share goes back through `readItem`/`readFolder`/`readList`, which trims text, clamps sizes and rejects malformed records. Storage is never trusted.

**Content hash.** `contentHash` hashes the kind, the title (NFC, whitespace collapsed) and the positions at 5 decimals. It does not hash notes, tags, colour or heights. The hash is 64 bits from two 32-bit streams (`src/lib/library/hash.ts`), pure JS, the same on Hermes and in browsers, with a pinned snapshot in the tests. A match on the hash is confirmed by comparing that canonical text, so a collision cannot merge two items. Saving something whose content is already in the library returns the existing item. Items received simplified keep the sender's hash as `originHash`, so a later full copy still matches them.

**Budgets** (`src/lib/library/model.ts`): title 120 characters, notes 2,000, 20 tags of 40, folder name 80, 5,000 vertices a line or ring (more are downsampled), 20 rings an area, 500 items a list.

**Stats.** `itemStats` uses recorded heights when available. BC guide hikes retain a sampled terrain profile, the guide's ascent and descent, and the same Munter walking estimate offline. Field offers an explicit Open-Meteo elevation request for a line without heights. That action sends sampled coordinates. Accepted personal hiking rates apply when supplied by the caller.

**Store.** `createLibraryStore(backend, { now, newId })` holds all the operations: save with dedupe, update, move, delete, folders, lists, reorder, `shareId` and `importList`. A `LibraryBackend` is only `load`, `write(change)` and an optional `subscribe`. The web backend is Dexie and the phone backend is SQLite. Both store the record's JSON beside the columns a query or a sync needs. The web backend tells other tabs about changes over a `BroadcastChannel` and calls `keepStoragePersistent()` after each write. Its database is in `STORE_CATALOGUE` as a `work` store.

## The share envelope

Everything shared from now on is one versioned envelope:

```json
{ "v": 1, "kind": "library-list", "data": { … } }
```

A list's `data` is `{ id, name, description, updatedAt?, items: [{ kind, title, notes, tags, geometry, colour?, source?, hash }] }`. `id` is the list's random **share id** (20 characters, made the first time the list is shared), never its local id. `hash` is the sender's content hash of each item. Folders, local ids, revisions and tombstones are never included.

**Link form**: `<origin>/s#share=v1.<token>`, where the token is the envelope's JSON, zlib-compressed (fflate) and base64url-encoded. The token sits in the fragment, which browsers never send to a server. The phone also accepts `pgmaps-field://s#share=v1.…` and the `-dev` and `-preview` schemes. `readShareLink` accepts only the configured origin's `/s` (and on the web, the page's own origin), a Field scheme or a bare fragment, so a link can never name another host or a file.

**File form**: the envelope as pretty JSON, named `<list name>.pgmaps.json`. File pickers detect one by its opening `{"v":…,"kind":` (`looksLikeShareFile`).

A reader refuses an unknown kind and says when an envelope comes from a newer PGMaps (`v` above 1).

**Kinds.** `SHARE_KINDS` lists them, and `/s` sends each to its page (`PAGE_FOR` in `src/pages/SharedLink.tsx`):

| Kind           | What               | Opens in                                                            |
| -------------- | ------------------ | ------------------------------------------------------------------- |
| `library-list` | A list of items    | The library, web and Field                                          |
| `trip-plan`    | A trip (see below) | `/trips` on the web; in Field, the library, as a list of its places |
| `ski-route`    | A ski trip         | Ski Hills on web and Field, or a route in the library               |

A ski route carries a random share ID, the hill key, title, start and finish, directions and line. An end is a public planner place key or a picked point in the hill's local metres. The line starts with longitude and latitude in millionths of a degree followed by differences in the same units. Every vertex travels with the copy. The planner recomputes the trip from its two endpoints and checks the full line before offering a ride. Library imports retain the original route at library precision. Oversized links use the same envelope as a file.

To add a kind: a line in `SHARE_KINDS`, a pure module with its reader (which validates everything) and writer, a pinned link in its tests, a line in `PAGE_FOR` when it has a page, and what a reader without that page does with it (`readShareAsList`).

### Budgets

| Limit                     | Value                               | Why                                                                  |
| ------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Whole link                | 7,500 characters (`LINK_MAX_CHARS`) | Under Field's inbox cap (8,192) and the same cap as Field-note links |
| JSON a link may unpack to | 64,000 bytes (`LINK_MAX_BYTES`)     | Stops a small token from expanding into a large one                  |
| A share file              | 8 MiB (`FILE_MAX_BYTES`)            | The picker refuses larger files                                      |
| Items a list              | 500 (`MAX_LIST_ITEMS`)              |                                                                      |

When a list is too long for a link, `shareList` simplifies lines and area rings step by step (Douglas-Peucker at 0, 2, 5, 10, 25 and 50 m, with 400, 400, 200, 120 and 80 vertices a line from the second step on). It reports the tolerance it needed, and the panel shows it. Points and the order are never dropped. If even the last step does not fit, the person is offered the file instead.

### Importing

Opening a link or file shows a preview. **Show on map** draws it without saving. **Save to library** (or **Update my copy**) is one optional click. `planListImport` works out what the import would do and writes nothing:

- Items are matched by content hash and confirmed by canonical text. Matched items are reused, not duplicated, and keep their local titles, notes and folders.
- If a list with the same share id already exists, the import **replaces that list's order and name**. Items the new copy leaves out stay in the library. The preview says how many.
- If the copy is older than the one already imported (`updatedAt` against `sharedUpdatedAt`), the preview says so. It is still one click to take it.

### Trips

`/trips` plans days of stops on a map: order, time, note and a tick for what was done. **Mini maps** lists the saved trips and takes a trip link. A trip's `data` is the whole trip, places included, so a site outside PGMaps can write one and its visitors open it here:

```json
{
  "id": "…",
  "name": "City day",
  "startDate": "2027-06-01",
  "days": [
    {
      "id": "…",
      "title": "Centre",
      "stops": [
        { "id": "…", "name": "City Hall", "at": [126.97806, 37.56636], "time": "10:00", "note": "", "done": true }
      ]
    }
  ]
}
```

- `id`s are letters, digits, `-` or `_`, random, and made for the trip: they are not local ids. Everything but a trip's `id` and `days` and a stop's `name` may be left out; a missing or repeated part id gets a new one.
- Limits (`src/lib/trips/model.ts`): 30 days, 40 stops a day, notes of 500 characters. `readTrip` drops and counts what is past them.
- **Continuing someone's trip.** Opening a link to a trip already kept offers what is new in it (`mergeTrips`): days and stops mine lacks, ticks, and a time or note where mine has none. Nothing of mine is removed, moved or overwritten, and merging the same copy twice changes nothing. A stop deleted here comes back if their copy still has it, since a share carries no tombstones.
- **A site's own trip.** A site may publish its trip as `trip.pgmaps.json` (the envelope above) at its root, served with `Access-Control-Allow-Origin`. Typing the site's plain address on **Trips** or **Mini maps**, or in Field's library or mini maps, opens it (`src/lib/trips/site.ts`). The page asks over HTTPS only. Where that fails it offers a link to `<site>/#pgmaps`, which a site that knows PGMaps answers by sending the visitor to `/s#share=…`.
- **Offline.** **Save for offline** keeps the streets round each stop in the browser, not the rectangle round all of them (`streetsAround`: up to 180 OpenFreeMap tiles, less ground and then less detail for a trip with more), and an overview of the country at zooms 4 to 7 (`overviewAround`). The page is one of the offline tools, so `/trips` opens with no network and draws the kept map. Streets are stored apart from the trip and never travel in a share.
- **In Field** there is no trip page yet. A trip opens as a library list of its places in visiting order (`tripAsList`), coloured and tagged by day with times and notes in each item's notes; the list keeps the trip's id, so a newer link replaces it. It cannot be sent on as a trip from there. A list's page has **Save the map for offline**, which downloads the same area as the web (without the overview: Field's saved maps start at zoom 6) into **Offline maps**, and then **Open the offline map**.
- **One list.** **My trips** also lists the trips kept by [Trip options](trip-options.md), which open there. The two are stored apart, and only the ones made here can be sent as a link.
- **Areas.** Stops within 40 km of each other are one area, called by the stop nearest to its middle (`areas.ts`). With more than one, **Area** keeps the days and the map to it.
- **Transit** and **Buses** draw the lines of the city in view, from a trip's zip or fetched by a button ([OpenStreetMap on a map](openstreetmap-live.md)).
- Names are looked up only in BC (the BC Address Geocoder). Elsewhere, type a coordinate, paste the long form of a Google Maps link (`readTripPlace`), or click the map.

### Older formats

Three earlier share formats keep their own readers and still decode as before. `shareLinkFormat` tells them apart by shape, and `src/lib/share/share.test.ts` pins one real token of each:

- The outdoors plan: `/dev/outdoors?s=1.lz.…` (json-url, `src/maps/outdoors/plan.ts`).
- The score builder: `/score-builder?s=…` (and the density and correlation labs, `src/maps/scorebuilder/lib/shareState.ts`).
- Field notes: `/explorer#field=v1.…` (`src/lib/fieldNotes/links.ts`).

Votes on a trip have a link of their own, `/dev/trip-options/?trip=…#votes=v1.…` (`src/lib/tripOptions/votes.ts`): they are of no use without the trip they are for ([Voting](trip-options.md#voting)).

The boundaries explorer also keeps its **view** in its address (`/misc?tab=boundaries&s=…`, json-url, `src/maps/boundaries/BoundariesSection.tsx`), as other pages keep a camera. A mini map link (`/mini-maps?url=…&id=…`) is not a share either: it names a ZIP to download.

New kinds go into the envelope. Do not add a fourth format.

**A file-name overlap.** Field project files also end in `.pgmaps.json`. Readers decide by content, not by name: a share envelope has `v` and `kind` at the top.

## A private copy

Optional, and off until a person turns it on: with it off every share holds what it always did. **Private copy** sits beside the share buttons on `/dev/outdoors` and in the library, and in Field in the library, a trip's sheet and a track's share. The choice (`SharePrivacy`, `src/lib/share/privacy.ts`) is kept on the device and serves all of them. It has three parts:

- **Places**: all, all but camps, or routes only (no places, notes, areas or hunting units).
- **Notes**: left out or kept, the plan's and the list's own included.
- **Ends of lines**: `TRIM_METRES` (200 m) cut off both ends. The cut is a circle round the end, not a length walked, because a phone left recording at camp wanders for hundreds of metres without leaving it. A line that never leaves the circle is not shared.

A line that ends at a hidden place is cut back whatever the choice, since it would point at what was left out. A recorded track keeps whole fixes only and starts at the first one shared. A private plan also drops its last view, which is often centred on what was hidden. A private list carries hashes of what is in it, never of the original. After sharing, the page says what was left out; names are kept, so it asks the person to check them. The person's own copy is never changed.

`planPrivacy.ts` applies it to a plan, `library/privacy.ts` to a list and `privateTrack` (`apps/mobile/src/library/SharePrivacy.tsx`) to a track. Field-note and project files are the working exchange between a crew and their desktop, so they are not changed by it.

## Journal

An item can hold **visits** (`visits`: a time and an optional note, at most `MAX_VISITS`). **Check in** adds one from an item's page on the web and in Field, and Field offers it for saved places near the phone. Lists show how often and when an item was last visited, and search reads visit notes. Visits are the person's own: they are never put in a share, an export or a content hash.

## Trails and GPX

Choose **Discover BC hikes** in [Library → Trails](/library?view=trails) or **Field → Notes → Trails**. Search by hike, area or trailhead, or paste a Hiker Atlas BC area or hike link into the **guide search**. A destination can have several approaches. Check the start, shape, distance, climb and descent before choosing one. The walking time excludes breaks and route finding. A missing SAC grade means the technical difficulty is unknown.

**Show on map** previews the line. **Save hike** creates a library list with the route and optionally the start and other places. **Save all** saves every itinerary in the area, including ones outside your current filters. Use a PGMaps list file to transfer the collection and its tags to another device, or export GPX for a GPS app. Check privacy options before sharing. Map tiles are a separate download. The [BC guide](../scripts/mini-maps/BC-Trails.md#bc-hike-guide) is a snapshot of computer-generated routes. Check current access, closures and conditions independently.

Choose **Edit a copy** to change the route without modifying the saved original. The copy starts with the complete line, including any return leg. **Out and back** adds a return to everything you enter. Enter coordinates as latitude then longitude, in decimal degrees. An empty point number appends and a number starting at 1 replaces a point. **Reverse path** swaps the start and finish. Known one-way hikes and trips using the uphill Grouse Grind are locked against reversing and out-and-back copies. Check the [operator’s rules](https://www.grousemountain.com/grousegrind.html) before travelling. These checks depend on the guide and retained metadata. An arbitrary GPX file can omit direction restrictions.

On the website, open [Library → Trails](/library?view=trails). Choose **Open GPX or shared list**, review the items on the map and save them. Search by name or filter by trail type. Opening one trail shows its line and nearby places on the main map.

To make a trail, choose **Draw trail**, enter a name and pick points on the map. **Path** follows the points in order. **Loop** adds a straight segment back to the first point. **Out and back** retraces the outward line. Check the preview before choosing **Save trail**. Use **Drag, snap, split or join** to adjust a point on the overview. A point number selects a vertex. **Snap point** moves it to the selected saved trail within 50 m. **Follow trail from previous point** replaces that leg with the connected path. Other legs stay straight. **Join** requires the saved line to start within 2 m of the draft end. Split a named Path at an interior point to save two separate copies. Check access and direction independently.

Use **Add viewpoint** to pick a place on the map or choose **Use my location**. You can also mark a saved waypoint as a viewpoint under **Items**. Browser and Field libraries are separate. Use a shared list or GPX file to move a copy between them.

In Field, **Notes → Trails** is a filtered view of the personal library. A `.pgmaps.json` list imports its routes and points into that library. The routes can be shown separately on the main map. On iOS, **Share → PGMaps Field** from Files opens a GPX copy for review. The original stays in Files. For a private Drive file, save a copy to Files and use the file picker.

Both link boxes accept direct HTTPS GPX links and public hiking.princegeorge.tech articles with an embedded Waymark track. They read map data without running page scripts. Downloads allow up to 6 MB and 20 seconds. If the address needs a sign-in, redirects or blocks browser access, choose **Open source** on the website and import a downloaded GPX file or a saved Hiking Prince George HTML page. A page without a usable recording cannot supply a route.

Trail type is an estimate from the endpoints and the overlap of the outward and return paths. Changing the label adds a tag and leaves the line intact. For BC guide routes the saved order and kilometres belong to each hike. **Show trail on map** uses these places plus nearby personal viewpoints. Other routes use nearby places in the same list and saved viewpoints within 100 m. Labelled starts must be within 10 m of the first fix. Saving street tiles samples the route at intervals up to 300 m, for lines up to 120 km and within the existing 40 MB download limit. A street basemap alone does not establish access or current conditions.

### On a saved trail

- **Near me** asks for location and sorts guide trailheads within 100 km by straight-line distance. **Search this map** uses the current bounds. Run the search again after panning. **Compare hike** keeps up to three selections during discovery. View the lines together before choosing one.
- **Before you go** estimates sunrise and sunset in device time. Check weather, fires and closures explicitly. Only the rounded trailhead goes to Open-Meteo and the search term to BC Parks. Wildfire points from BCWS are filtered locally within 25 km of the line. Point distances exclude fire perimeters. BC Parks keyword matches can miss a closure. Check local managers, road access, smoke and evacuations before departure.
- **Terrain map** saves a north-up overview for a BC guide hike. Choose **Save detailed topo offline** for shaded relief, labelled contours and elevation along the trail. Coverage follows BC guide routes. The website loads the relevant regional files on demand. Field includes them with the app. Each saved map keeps the blocks for that route on the device. Tap the overview, step along the route in 700 m increments or follow your progress. The 30 m elevation model can miss cliffs and small features. Check your saved map in airplane mode and carry a separate means of navigation.
- **Plan days** uses distances from the start. Add a camp to end a day, or a water stop to place it within a day. Recheck all suggested sites, water supplies, reservations and regulations. Removing a camp recalculates the adjacent legs.
- **Follow & record** uses foreground GPS on the web. Keep the screen open and save before leaving. In Field choose **Record in background**, allow background location and turn on notifications before locking the phone. Pausing separates the recorded legs. Reopen Field after an interruption to recover saved fixes. The phone can stop recording if the app is force-closed or background activity is restricted.
- Two recent accurate fixes beyond the warning threshold trigger a warning. Progress and ETA are estimates and may be ambiguous on overlapping legs. Lost or inaccurate GPS suspends ETA. Completion is manual. Choose whether to keep a GPS track.
- **History** totals completed route lengths, known climb and timed sessions. Journal entries and daily plans stay local. Tracks are ordinary library items. Check privacy settings before sharing a track.
- Move a saved list between devices using a PGMaps file. GPX extensions and GeoJSON properties preserve the guide estimate and direction in PGMaps. Other readers may drop them. Re-save older unmodified guide hikes to restore terrain and per-route stops. Offline grids stay on the device and can be saved again after import.

On the website, choose **Export GPX** from an item's options, beside a selection, or under a list's **More** menu. In Field use **Export GPX…** on an item or list. To include nearby places with one trail, select the export that names the number of places. Both clients apply **Private copy** to the selected items before writing GPX 1.1. Entries without geometry are omitted. Routes stay routes, track heights stay on track points, areas become outline tracks and viewpoints are marked in the waypoint type. The original items and private journal stay on the device.

## Files from a watch

The library and field notes open Garmin **FIT** and **TCX** activities beside GPX, GeoJSON and KML (`src/lib/fieldNotes/watch.ts`, over the toolkit's parser). A FIT file is recognized by its header as well as its name. An activity without a name is called by its sport and date. An indoor activity has no track, and the reader says so. Heart rate, power and laps are not kept.

## Backups

Field's **Settings → Backup** writes one encrypted `.pgmaps-backup` file with the library, notes, tracks, photos, forms, field packs and the trip plan. Downloaded maps, imported map sheets and a track still recording are left out.

- **The code.** The app makes a random 26-character code and shows it once. There is no passphrase to guess and no way to recover a lost code. The code and the file should be kept apart.
- **The file** (`src/lib/backup/format.ts`) is a list of named entries sealed with AES-256-GCM in 1 MB frames, by the system's own cipher (`apps/mobile/src/storage/cipher.ts`). A frame's number and whether it is the last are authenticated, so a cut or reordered file is refused.
- **Restoring only adds.** Nothing on the phone is removed or replaced by an older copy, and a trip plan already there is kept. The whole file is checked before anything the person sees changes.

The web has no backup of its own; a list goes to and from it as a share file.

## From a computer

`npm run phone:send -- <file>` (`scripts/send-to-phone.ts`) sends one file to Field over the local network: a mini map ZIP up to 200 MB, or anything the library opens up to 8 MB. It prints a QR code to scan with the phone's camera. Field asks before it fetches anything, then opens a ZIP in **Mini maps** and any other file as a library preview. `--host` picks another of the computer's addresses; `--dev` and `--preview` address those builds.

- The file is sealed with the backup format before it is served, and the code that opens it is only in the QR code. Plain HTTP therefore shows a listener nothing, and a changed file does not open.
- It is served from one local address, on a random port and path, until one complete download or ten minutes. `readOffer` (`src/lib/transfer`) accepts only a private network address, so a code cannot send the phone to the internet.
- iOS asks for the local network the first time, and that first try can fail; the same code can be scanned again. **Android release builds refuse plain HTTP**, so there it works in a development build only. A Wi-Fi network that keeps its devices apart (many public ones) blocks it as well.

On the web, a copied list link can also be shown as a QR code (`src/components/ui/phone-code.tsx`), up to 1,200 characters.

## Site origin and universal links

The origin is set in **one place**: `src/config/site.json` (`origin`, now `https://pgmaps.ahmadjalil.com`; `sharePath`, `/s`; `appleAppIds`). `src/lib/siteConfig.ts` validates it. New code reads `SITE_CONFIG` or `siteHost()` and never writes the origin out. `packages/map-apps/src/links.ts` (`SITE`) reads it too.

- **Field's associated domain.** `apps/mobile/app.config.ts` derives `associatedDomains: ['applinks:<host>']` from `site.json`, but only for the production and TestFlight bundle (`com.ahmadjalil.pgmaps`). Development and preview builds have no team entitlement for it. A test checks that the config and `appleAppIds` agree. Universal links work only after the **next native production build**: the entitlement is native, and an update cannot add it. `native:fingerprint -- --check` had no recorded build to compare against when this was added.
- **The association file.** `scripts/app-site-association-plugin.ts` writes `.well-known/apple-app-site-association` into the build from `site.json`, using the `components` format to claim only `/s`. The dev server serves it at the same path. The Pages workflow uploads with `actions/upload-pages-artifact@v3`, which includes dot-folders. Version 4 excludes them and would silently drop the file (a comment in `deploy.yml` says so). GitHub Pages serves the extension-less file as `application/octet-stream` with no redirect. Apple's CDN accepts that, but some validators warn about it. Pages cannot set a header, so a host that can should serve it as `application/json`.
- **Without the app**, the same link opens `/s` in a browser, which shows the preview and lets the person save to the browser's library. `/s` and `/library` are SPA routes (`scripts/write-spa-fallback.mjs`).

## Adding a server later

The model is built so a server can be added without changing it:

1. **Sync is a backend, not a new model.** A sync adapter wraps the local `LibraryBackend`. It pushes each `LibraryChange` and pulls remote records, merging **by id**: the higher `revision` wins, and equal revisions fall back to `updatedAt`. When both sides changed the same record, keep both by saving the remote one as a copy rather than silently dropping an edit. Tombstones carry deletions, and they can be purged once every device has seen them.
2. **Share ids become addresses.** A list's `shareId` can name the server's copy. A link would then carry only that id and the server could hand out the latest version, but the envelope stays the offline and fallback form. Links already sent keep working as copies.
3. **Invitations, editing together and roles** (viewer, editor, owner) need accounts and a server. None of these exist now, and none can be faked with links.

The rule that holds until then: **a share is a copy**. A link or file never carries a local id, a revision, a tombstone, a folder or a device path. It carries one random share id, so a newer copy replaces the same list, and items are matched by their content hash.

## Checks

- `src/lib/library/library.test.ts`: model, hash snapshot, store, query, stats and files.
- `src/lib/library/share.test.ts`: envelopes, budgets, matching and replacing.
- `src/lib/trips/trips.test.ts`: reading, limits, merging, the trip share with a pinned link, trips as lists, typed places, sites' addresses and the area kept for offline.
- `tests/e2e/trips.spec.ts`: opening, saving and merging a trip link, planning one, the Mini maps page, and a phone-sized screen.
- `src/lib/share/share.test.ts`: link and file forms, refusals and the three older tokens.
- `apps/mobile/test/siteConfig.test.ts`: site config, association file and the phone's associated domains.
- `src/maps/outdoors/planLibrary.test.ts`: planner features to items and back.
- `src/pages/dev-ski-hills/routeLibrary.test.ts`: a planned ski route saved once as a route.
- `apps/mobile/test/library.test.ts`: the SQLite backend on `node:sqlite`, inbox routing and saves.
- `scripts/map-loading/setups/library.mjs`: the map layer, measured as described in [map-layer-loading.md](map-layer-loading.md#library-19-december-2026).
- iOS simulator, 19 December 2026: saving a dropped pin, a field note, a route and a finished background track; folders, a list, search, the kind and folder filters, sort by name; sharing a list, opening the captured link with `xcrun simctl openurl … 'pgmaps-field-dev://s#share=…'` (preview, Save, a second import replacing the copy); showing a list on the map; a route's and a track's distance, climb, time (standard and personal Munter rate) and profile. Universal links (`https://…/s#share=…` opening the app) need a phone and the association file on the site.
