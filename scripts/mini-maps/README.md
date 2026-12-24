# PGMaps Mini maps

A Mini map is a portable ZIP with vector tiles and a legend. You can send the ZIP directly or host it at a link. Opening it saves a copy in the current browser or on the device. Favourites and defaults stay local to that installation. Keep the ZIP if you may need to import it again.

## Open a map

- **PGMaps Field** • In Maps, tap the three dots → Mini maps → Open ZIP. For a link, paste the address, tap Open link and confirm the download. The saved map appears in Maps. Search by title or layer, for example “CanVec”. The active map appears under Current map.
- **Web** • Go to Mini maps (`/mini-maps`). Choose Open ZIP, drop a file or paste the address and choose Open link. Saved maps also appear on Home.
- **Default** • In Field, tap the map’s info button → Make default, or hold the map in Maps. Field opens it at the next normal launch. Choose Use Explorer as default to reset. On the web, star a map to pin it to Home. Tap the star again to clear it.

With two or more saved Mini maps, select the map title to switch. Web and Field keep the current centre, zoom and orientation if the centre falls within the new map’s bounds. Otherwise they show the whole map. Search, the table and the legend follow the selected ZIP. Your default stays the same.

Hold a saved map in Field’s Maps tab and choose **Remove from device** to remove that copy after confirmation. Removing the default restores Explorer. The original file stays intact.

With existing location permission, the map centres once on a recent position inside its bounds. Otherwise it shows the full area. Pan to take control or tap the fit button to return to the full area. The ZIP does not store your location.

Tap a legend row to show or hide that layer. Counts cover the whole layer. Tap a feature for details. In Field, the info button opens map options and **Sources and credits**. The street background needs an internet connection. The packaged data is local.

## Explore the data

Use **Search this map** to find a name anywhere in the package, even on a hidden layer. Search also matches regions, sources, difficulty and activities. Choose a result to zoom and reveal that layer. The **Map table** starts with visible layers. Select a row to focus the feature, or use the search field to narrow the list.

- On the web use **+** to draw. In Field use the ruler → **Draw a line** or **Draw a polygon**. These use the same editing controls as Explorer. Drawings stay separate from the imported map.
- **Line labels** shows names where space permits, from zoom 9.5 on trails and zoom 12 elsewhere. From zoom 14 a trail's name follows its line. Unnamed features still appear in the table. Fonts may need a connection on first use.
- Maps with a palette and terrain start with **Source ratings**. Open the three-dot **Trail colours** menu in the legend to choose another [difficulty system](#difficulty-systems). The key shows only ratings drawn in the current view and updates when you pan, zoom or hide trails. Trails without an estimate keep their source colour. Maps with only supplied ratings show **Difficulty**. The standard open BC edition uses separate colours by provider. Its terrain edition uses hiking colours. Try “Connaught Hill Park East Side Trail”.

**Trail sheets** open from a line, search result or table row on maps with trail metadata. Search for `profile` to find charts. Tap or drag on a graph, or use arrow keys on the web. A marker follows distance along the selected line, from the green circle to the red square. The map reads the original tile and up to four parents once on selection. It omits the marker if no continuous path of 2 to 100,000 vertices matches the mapped length within 5%. **Reverse** reads a profile from its other end, swaps climb and descent and changes the sign of average grade. Tapping again restores the recording. Recorded distance and average time stay fixed. This only changes the display. Any direction restrictions still apply. A relative profile carries no elevation units.

**Source rating** comes from the provider. **Est. hiking effort** uses the [Shenandoah National Park method](https://www.nps.gov/shen/planyourvisit/how-to-determine-hiking-difficulty.htm) when distance and ascent are available. Known zero gain falls in the easiest band even for steep descents. It uses the square root of twice the ascent in feet multiplied by distance in miles. The estimate is for one traversal in the displayed direction. The calculation omits technical features, surface, steep sections and weather. Net grade alone cannot establish cumulative ascent. In estimate mode, the map lines, labels, legend, search and table show the estimate for the original direction. The sheet updates the estimate when reversed. The package preserves the original data. When the estimate is unavailable the sheet identifies any source rating separately. Activities remain searchable and in the table. Older ZIPs must be reimported from a new build to include the extra metadata.

### Difficulty systems

**Trail colours** switches the lines, names, key, search and table together. The trail sheet lists the same trail in every other system under **Other ratings**. Planned routes show the chosen system for the whole route.

| Choice | What it rates | Levels |
| --- | --- | --- |
| Source ratings | What the provider assigned, for example Trailforks | The provider's own |
| Hiking effort | [Shenandoah National Park](https://www.nps.gov/shen/planyourvisit/how-to-determine-hiking-difficulty.htm): square root of 2 × ascent in feet × miles | Under 50, 100, 150, up to 200, over |
| Hiking time | [MIDE](https://www.adm-suances.es/sites/default/files/manualmide.pdf), p. 11: 4 km/h along, 400 m/h up, 600 m/h down; the longer time plus half the other | Up to 1, 3, 6 and 10 h, over |
| BC mountain clubs | [BC Trail Tracker](https://mountainclubs.org/view-a-trail/): Easy under 5 km and 100 m of ascent, Medium to 15 km and 500 m | Easy, Medium, Difficult; passing either limit moves a trail up |
| Steepness | Average grade in the uphill direction, in the steps of the [IMBA table](https://venturacountytrails.org/TrailMaps/TrailSymbols.htm) | To 5, 10 and 15 %, over |

All but the source ratings are PGMaps estimates from distance, ascent and descent. They are not issued by these organisations. They leave out surface, obstacles, exposure and season, so none is a technical rating. Each mapped trail is rated on its own, one way: a network of short trails scores easy even when a day on it would not. AllTrails and Trailforks publish no formula to repeat.

The thresholds live in `src/lib/mapApps/trailRatings.ts`. The map computes each colour from the tile's own numbers, so any package with trail statistics gets every system without being rebuilt.

**Offline terrain** ZIPs include estimated profiles and totals from the [Copernicus 30 m surface model](https://registry.opendata.aws/copernicus-dem/). Measured statistics take priority. Tap the information symbol beside the profile for the source. Multipart features have totals without a continuous chart. A short mapped segment can score Easiest even on a challenging route. See [Build with offline terrain](BC-Trails.md#add-terrain-for-offline-use).

**On-demand terrain** uses the [Open-Meteo elevation API](https://open-meteo.com/en/docs/elevation-api) on selection when a line of at least 90 m lacks both ascent and a profile. PGMaps sends up to 100 points along the line rounded to four decimals, omitting the trail name and device position. It requires a continuous line within 5% of the packaged distance. The Copernicus 90 m grid can miss short climbs. The open map retains successful results in memory. The app makes no bulk requests. Reopen the trail to retry a failed lookup. The same non-commercial terms apply to elevation and weather.

The shared **Local weather** panel uses the selected feature’s rounded coordinates and [Open-Meteo](https://open-meteo.com/en/docs). The request contains no feature name or device GPS reading. Weather needs a connection. Successful responses are reused in memory for up to five minutes. Tap the information icon for weather credits and units. A failed forecast can be retried without closing the local trail details. The public endpoint is for [non-commercial use](https://open-meteo.com/en/pricing).

## Update a saved map

Choose **Open ZIP** or **Open link** when you have a new package. Field and the browser validate the import and compare its map ID with local copies. They never poll the link. Earlier two-file ZIPs still open as display maps.

- Choose **Update existing** to replace a saved copy with a newer revision. Its local ID and default setting stay the same. If you have several copies, select the one you want first. **Keep both** saves a separate copy.
- An identical package opens the saved map without another copy. If the only change to an unversioned map is the addition of a revision, choose **Save revision**.
- A lower revision cannot replace a higher one. If the contents differ and either revision is missing or both revisions are equal, check the source and layer changes before choosing **Replace existing**. **Cancel** leaves the saved map untouched.

## Share a link

Field, Desktop and the website accept a Google Drive sharing link to an individual ZIP.
Anyone with the link must be able to download it without signing in. Drive may skip virus
scanning for large files. Only open trusted packages. If the download is restricted or
the browser blocks it, save the ZIP yourself and use **Open ZIP**.

Host the ZIP at a direct HTTPS URL that returns the file with a successful GET, without a login, redirect or intermediate page. For cross-origin use, allow the PGMaps website origin with the `Access-Control-Allow-Origin` response header. Test that the URL works without your own login. Only use public URLs intended for sharing.

Paste that URL into Mini maps on the web. **Copy map link** creates a link that opens an import prompt. **Open in Field** hands it to the installed app. Only pasted addresses use **Open link**. Shared links show the file and host and wait for confirmation before downloading. You can also construct the links by percent-encoding the complete ZIP URL.

- Web path — `/mini-maps?url=<encoded-zip-url>`
- Field — `pgmaps-field://mini-map?url=<encoded-zip-url>`

Optionally append `&id=<manifest-id>` to either link, outside the encoded URL. This lets the recipient see **Check for update** when a saved map has that ID. The app checks the actual downloaded manifest before saving anything. Links without the ID start with **Import map** and get the same comparison after downloading.

The development app uses `pgmaps-field-dev`. Loopback HTTP is for local development only. Sharing a file from your computer does not require hosting. Choosing a local ZIP does not publish it.

## Build a map

For the BC Trails dataset, see [BC Trails](BC-Trails.md). Its Python builder can run outside the PGMaps checkout with the listed dependencies. **Keep the local review edition private.** Review the source credits and distribution terms before hosting any map.

For a different dataset, start with `indexed.pgmaps.zip` (in `tests/fixtures` in the repository). Extract it to inspect the three files. Replace the vector tiles and update the manifest and feature index. Run the following from a PGMaps checkout with its Node dependencies installed. The TypeScript packer uses the same reader as both apps.

```sh
node --import tsx scripts/mini-maps/pack.ts manifest.json map.pmtiles index.ndjson sample.pgmaps.zip
node --import tsx scripts/mini-maps/pack.ts --check sample.pgmaps.zip
```

Choose a new output filename. The packer writes a classic ZIP up to 200 MiB with exactly three stored entries at the root. It checks the manifest, vector layer match and checksums.

- `manifest.json` (up to 64 KiB) contains `format` set to `pgmaps-minimap-v2`, `id`, `title`, `description`, `attribution`, `bounds` in west, south, east, north order and a `layers` array.
- Keep the same `id` across releases of one map. Add an optional positive integer such as `"revision": 1` and increase it every time you publish changes. Give independent editions separate IDs. The format describes the ZIP structure. Older clients with strict manifest readers need an app update to open ZIPs with a revision.
- Each layer has a unique `id`, a `label`, `geometry` (point, line or polygon), `color` (#RRGGBB), `count` (whole number) and `visible` (boolean). Use 1–32 layers and start with at least one visible. Use lowercase letters, digits and single hyphens for map and layer IDs.
- `map.pmtiles` contains PMTiles v3 vector tiles (MVT, gzip or uncompressed). Its `vector_layers` IDs must match the legend exactly. For useful feature details include `name`, `source_label` and `quality_label` in your tile properties.
- A line layer can optionally set `dashed` to true and supply a `palette` array of `{ "label": "Intermediate", "color": "#148CF0" }` entries. The text in the feature’s `difficulty` property selects its colour. Use `activities` and numeric `length_m` properties to provide details on tap.
- `index.ndjson` (up to 40 MiB, 250,000 rows) contains one UTF-8 JSON array per feature. Each line starts with 13 values in this order.

```json
[
  2,
  "bikes",
  "Loop Trail",
  -122.788,
  53.888,
  -122.77,
  53.94,
  "Example",
  "sample",
  "Intermediate",
  "Mountain biking",
  6123,
  "Prince George"
]
```

Use a unique positive integer matching the MVT feature ID, the layer ID, name, the four bounding numbers in west/south/east/north order, source, quality, difficulty, activities, length in metres and region. Use an empty string for unknown text and zero for unavailable length. Keep each record within 4,096 bytes. Include unnamed features. Row totals must match the manifest counts. The generic checker validates structure and counts. The BC builder also checks the encoded IDs against source records.

### Optional trail details

Trail search results show the name, colour and distance. All indexed terms still work.
Tap a crossing again or use the arrows on the trail card to cycle through the visible trails.
Select the name to see the list. A line drawn across several tiles appears once.
The `crossing.pgmaps.zip` test fixture contains two synthetic trails that cross at the map centre.

Use `trail.pgmaps.zip` for a synthetic example. Append an object as field 14 of a trail row. Set `layer_id` to the layer ID in the tile and store that same object as a JSON string in the tile’s `trail` property. Keep each complete row under the size limit above.

```json
{ "at": [-122.78, 53.91], "distance": 700, "climb": 10, "descent": 3, "grade": 1, "profile": [801,804,803,808,811,810,808], "surface": "Gravel" }
```

Only `at` is required, in longitude, latitude order. Use metres for distance, climb, descent and absolute elevation, positive amounts for ascent and descent, percent for grade and `seconds` for average time. Provide 2–160 samples equally spaced by distance. Use `relative: true` for a unitless trace. Other optional fields are `area`, `direction`, `description`, `report` (include its date), `tags` and `surface`. Use plain text up to 600 characters per field. Omit unavailable values. Network endpoints and custom code cannot be supplied by the package.

For offline hiking colours, set `"hiking": true` on each line layer that uses them. If any layer opts in, the map uses tile styling in place of the legacy search-index ID list. Each rated tile feature needs a numeric `hike_m2` property equal to distance in metres times ascent in metres. Use `length_m` when provider distance is absent. Omit the property for other features. The client supplies all thresholds, colours, expressions and links. Both labels and lines read the same property.

Include `terrain` on the index and tile trail objects only for modelled heights. Use `cop30` for a modelled profile with estimated totals, `cop30-profile` for a modelled chart with supplied totals and `cop30-parts` for separate segments with totals only. Each requires `climb` and `descent`. Profiles must use absolute heights. The optional `route` values `Access road` and `Chair lift` suppress the hiking score.

To make a display-only map, use `example.pgmaps.zip` as a template, set the format to `pgmaps-minimap-v1`, omit the index and leave out the optional style fields. The same packer accepts `manifest.json map.pmtiles output.pgmaps.zip`.
