# BC Trails for PGMaps

The Offline Maps builder uses a stable ID per edition. The parking release is revision 2 for Trailforks, combined trails and routes. OSM starts at revision 1. Bump the applicable entry in `REVISIONS` in `bc_trails_offline.py` for each changed release. Reimport the ZIP to compare it with a saved copy. Older unnumbered maps require a manual comparison the first time.

`build_bc_trails.py` converts the 12 December 2026 BC Trails consolidation into one map ZIP. Both editions read `data/trails_deduped.gpkg` and `source/Sources.csv` inside the input directory. The private edition also reads the supplied style tables, QGIS styles, start checks and available recorded tracks. The standard build runs offline. The terrain build downloads missing DEM tiles only with an explicit flag. The script leaves the source untouched and replaces any previous ZIP of the same edition in the output directory after checking the new one.

| Edition                        | File                         | Unique lines | Legend rows |
| ------------------------------ | ---------------------------- | -----------: | ----------: |
| Government layers, the default | `BC-Trails-open.pgmaps.zip`  |       31,354 |           5 |
| Private review only            | `BC-Trails-local.pgmaps.zip` |       85,305 |          12 |

**Keep the local edition private.** It includes Trailforks data and provincial records flagged for review. Use only the open edition when evaluating public distribution. Keep the source credits with the map and check the supplied terms before publishing. The script never uploads either file.

## BC hike guide

**Library → Trails → Discover BC hikes** on the website and **Field → Notes → Trails** on a phone share `src/lib/library/bc-hikes.zip`. Vite loads the guide on demand. Expo packages the same asset for Field. Its index and per-area JSON members are internal application data. Use GPX or a PGMaps list to transfer saved hikes. Mini maps have their own file format and builder.

The 19 November 2026 [Hiker Atlas](https://www.hikeratlas.com/hikes/canada/british-columbia) snapshot contains 2,960 itineraries in 434 BC areas. This includes 2,415 day hikes, 175 short walks, 22 multi-day trips, 103 approaches to camp and 245 trips from camp. The builder skips 13 point-only stops and 48 repeated route keys within an area. It keeps different routes to the same destination. It reads public route data only. User tracks, photos and reviews stay on the originating service.

The index and regions files in [the North America release](https://public.hikeratlas.com/routes/north-america/index.json) must match the numbered bundle. Put `index.json`, [regions.json](https://public.hikeratlas.com/routes/north-america/regions.json) and the file named by `index.json` under `bundle` (here `44610726446.bin`) together. Run from the repository root with Python, Shapely 2.1, pyproj, NumPy and rasterio. Use the release date for the snapshot. Add `--fetch-dem` on the first run to allow downloading missing Copernicus tiles.

```sh
python3 scripts/mini-maps/hiker_atlas.py /path/to/release src/lib/library/bc-hikes.zip \
  --date 2026-11-19 --dem-cache /path/to/dem
python3 scripts/mini-maps/hike_relief.py src/lib/library/bc-hikes.zip src/lib/library/bc-relief.zip \
  --dem-cache /path/to/dem
python3 scripts/mini-maps/hike_topo.py src/lib/library/bc-hikes.zip src/lib/library \
  --dem-cache /path/to/dem
npx vitest run src/lib/library/hikes.test.ts src/lib/library/hikeTrip.test.ts
```

Both terrain builders need tiles around the route too. Use the same `--fetch-dem` option for missing tiles. The relief builder stores a north-up 65 by 65 grid per itinerary as signed differences in metres. The topo builder divides Copernicus GLO-30 elevations into shared 64 by 64 blocks along the routes. The four `bc-topo-*.zip` archives contain 8,480 blocks for this snapshot. The app reads adjacent blocks to draw shaded relief and contour labels locally. Refresh the guide, relief and topo archives together. The tests check block coverage against the guide. The guide build flags trips sharing the uphill Grind and stops for review if it finds a substantial reverse overlap.

Distances, ascent, descent and available technical grades come from the release. Short lines reported as zero kilometres use BC Albers length. Profiles sample the Copernicus GLO-30 terrain model independently, so the chart and reported climb can differ. The travel estimate uses the PGMaps hiking rate. Check the counts, sample routes and credit notices when updating.

Data from Hiker Atlas and [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the ODbL for OSM data. The archive includes the full Copernicus WorldDEM-30 terrain notice. Keep the notices with the data. Review [Hiker Atlas terms](https://www.hikeratlas.com/terms), redistribution permission for the compiled guide and ODbL obligations before a public release. The project code licence does not cover external datasets.

## Build on macOS

Run from the folder containing `build_bc_trails.py` (`scripts/mini-maps` in PGMaps). Use Python 3.11 and Tippecanoe with PMTiles support. The sample builds used Tippecanoe 2.79.0. Install missing tools with Homebrew if needed.

```sh
brew install python@3.11 tippecanoe
work="$(mktemp -d)"
python3.11 -m venv "$work/venv"
py="$work/venv/bin/python"
"$py" -m pip install shapely==2.2.0 pyproj==3.7.2 pmtiles==3.8.2 mapbox-vector-tile==2.3.0
input="$HOME/Downloads/BC-Trails-Consolidated-2026-12-12"
output="$HOME/Downloads/BC-Trails-Maps"
"$py" build_bc_trails.py "$input" "$output" --work-dir "$work"
```

To generate the private edition, run the following command in the same shell.

```sh
"$py" build_bc_trails.py "$input" "$output" --edition local --work-dir "$work"
```

Open the resulting ZIP directly in PGMaps. Each `pgmaps-minimap-v2` ZIP holds `manifest.json`, `map.pmtiles` and `index.ndjson` at its root, using classic ZIP storage without a second layer of compression. The manifest defines the bounds, colours, labels, default visibility, attribution and counts used by the map and legend. Both editions contain trail overlays. The local edition also has 111 provider start checks. These points compare nearby linework and do not establish public trailheads. Neither ZIP includes a basemap or routing engine.

## BC Offline Maps with government trails

Use `bc_trails_offline.py` for the private 14 December snapshot. It needs the extracted consolidation including `extract/offline`, the decoded trails, routes and places GeoJSON, the regional SQLite file and the main GeoPackage. It never logs in to a provider. Keep the resulting maps and audit private.

With the Python environment and paths from the build instructions above, run the following. Keep about 6 GiB free for public terrain tiles and 2 GiB for temporary files.

```sh
"$py" -m pip install rasterio==1.4.4 ijson==3.6.0
"$py" bc_trails_offline.py "$input" "$output" --work-dir "$work" \
  --dem-cache "$work/copernicus-30m" --fetch-dem
"$py" -m unittest test_build_bc_trails test_bc_trails_dem test_bc_trails_match
```

Omit `--fetch-dem` to use only previously downloaded DEM tiles. The optional `--terrain-base` accepts the original verified local terrain ZIP for this exact snapshot to accelerate the build. The optional `--trail-details` reads a private JSON supplement keyed by trail ID. The offline track supplies the geometry and statistics in preference to the old record. The builder decodes elevation deltas, checks the profile and mapped length and samples the DEM when the supplied profile is missing or fails those checks.

Import **BC-Trails-Offline.pgmaps.zip** in Mini maps. The 29,773 offline IDs replaced 28,817 older IDs and added 953 usable paths. Three unusable paths appear in the exceptions file. Four identical paths share a feature. The other 13,381 legacy Trailforks IDs remain accounted for in the audit. The map has 84,701 lines across all sources, 1,947 parking locations and 111 optional provider points. It includes 84,489 profiles. Disconnected lines have totals without a continuous chart. The separate open-government edition is unchanged.

Matching uses BC Albers metres, a spatial index and samples at intervals of 10 m or less along every part. A match requires equal geometry, close agreement in both directions including endpoints, or a shorter section tightly contained by a preferred alignment. A name alone cannot remove a trail. Offline tracks take priority over government traces. An access-flagged offline track cannot suppress a government line. Exact route duplicates share one feature, separate from individual trails.

The **Possible overlaps** layer starts hidden. It holds 2,746 government alternatives near a visible line. At least 95% of samples on each alternative fall within 12 m of that line. The builder also checks the closest, median and largest offsets and applies tighter limits to short sections. These are approximate matches and may include separate paths. Search includes hidden records. Turn the layer on to compare them.

Import **BC-Routes-Places.pgmaps.zip** separately to see 4,699 itineraries, the same 1,947 parking locations and 5,288 optional places. This keeps itineraries from drawing over their constituent trails. The maps use the regional table for names. They omit the standalone polygons, activity database and basemap cache. The builder's rectangular extent is a coarse plausibility check, not a provincial boundary.

**BC-Trails-audit.zip** is a report. It contains source IDs and names, retained feature IDs, merge evidence, possible overlaps, review pairs and exceptions. Counts of pairs can include the same feature many times. The supplied source data remains unchanged.

### View one source at a time

Add `--source-only trailforks` or `--source-only osm` to the offline command above. Each run builds an independent Mini map before matching sources. The other source cannot appear in search or the table. Existing combined editions are unchanged.

- **BC-Trails-Trailforks.pgmaps.zip** contains 28,613 distinct Offline Maps tracks and 1,947 parking locations. It omits older overview lines, named access roads, lifts and tracks flagged closed, planned, restricted or hidden. Four identical geometries share a record. Keep this map private.
- **BC-Trails-OSM-sample.pgmaps.zip** covers Cranbrook Hill and the areas around 111 sample starts. It is a partial extract. Of the 6,713 ways, 2,517 have the supplied trail-like classification. The builder omits 39 tagged with private or prohibited access or foot use. Paths, tracks and bridleways start visible (607). Footways, cycleways, pedestrian ways and steps are optional (1,871). The OSM identity supplies the name and tags even for lines shared with another source. Only modelled terrain is reused.

To compare the same area, open Trout in the Trailforks map and Lake View Trail in the OSM sample. These lines partly overlap and have different endpoints. A street basemap can still show faint background paths.

### Province-wide OpenStreetMap

Download the [British Columbia .osm.pbf from Geofabrik](https://download.geofabrik.de/north-america/canada/british-columbia.html) and verify the checksum for the same snapshot. This build runs independently of the consolidation. Keep the source PBF and intermediate files outside the checkout. With the Python environment above, set `pbf` to the downloaded path.

```sh
"$py" -m pip install rasterio==1.4.4 ijson==3.6.0 osmium==4.4.0
"$py" bc_trails_osm.py extract "$pbf" "$work/ways.sqlite"
for group in trails tracks west east
do
  "$py" bc_trails_osm.py build "$work/ways.sqlite" "$output" --group "$group" \
    --work-dir "$work" --dem-cache "$work/copernicus-30m" --fetch-dem
done
"$py" -m unittest test_bc_trails_osm
```

The extract step requires a new SQLite path. All four builds can reuse that file and the DEM cache. Omit `--fetch-dem` once the terrain tiles are available. The 14 December 2026 extract produced the following maps from [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright).

| File                       | OSM ways | Contents                                                             |
| -------------------------- | -------: | -------------------------------------------------------------------- |
| `BC-OSM-trails.pgmaps.zip` |   88,405 | 71,294 paths and bridleways, plus 17,111 cycleways hidden by default |
| `BC-OSM-tracks.pgmaps.zip` |  101,842 | Tracks, including some resource and service roads                    |
| `BC-OSM-west.pgmaps.zip`   |  111,310 | Footways, pedestrian ways and steps starting west of 123° W          |
| `BC-OSM-east.pgmaps.zip`   |  127,558 | The same classes starting at or east of 123° W                       |

These are individual ways. A named trail can span several ways. The filter excludes areas and ways marked `no` or `private` for access or foot use. It merges identical geometry in either direction, preferring named ways. It does not infer public access or add route relations. Keeping whole ways in one ZIP avoids duplicate lines at the split and keeps each search index below 40 MiB. The profile uses up to 32 heights after computing the full segment’s terrain statistics.

Import **BC-OSM-trails** alongside a saved trail map. Select the map title to compare sources at the same location. For example, switch near Cranbrook Hill in Prince George. Use the legend to show cycleways. Each map has its own search and table.

The builder reads category 2 POIs marked for display from the offline places file. Of 1,954 records, five fall outside the working extent and two duplicate a coordinate. The **Parking** layer starts visible at zoom 10. Its tiles retain the original coordinates for navigation and sharing. The locations reflect a snapshot and do not establish access or availability.

## Add terrain for offline use

The two **Offline terrain** editions include charts and the data for hiking estimates. The private edition opens with source ratings. Use the current PGMaps client and import the new ZIP once. Older saved copies remain separate. After opening a new map, pan, search, open the table or tap a trail without an elevation service. The online street background, new fonts and live weather still need a connection.

Keep `bc_trails_dem.py` beside the builder. Run from the same shell as above. Set `cache` to a directory on a drive with room for about 6 GiB of GeoTIFFs and allow another 2 GiB for intermediate files. The first command that uses `--fetch-dem` needs curl and internet access. Only tile names go to the public host. Both editions share the cache. Omit `--fetch-dem` to require a completely offline build, which stops if a tile is missing.

```sh
"$py" -m pip install rasterio==1.4.4
cache="$work/copernicus-30m"
"$py" build_bc_trails.py "$input" "$output" --dem-cache "$cache" --fetch-dem --work-dir "$work"
"$py" build_bc_trails.py "$input" "$output" --edition local --dem-cache "$cache" --fetch-dem --work-dir "$work"
"$py" -m unittest -v test_bc_trails_dem
```

For the private review build, add `--trail-details` pointing to the separate private JSON supplement if available. The new files have distinct names. Removing the cached GeoTIFFs after the build leaves the ZIPs fully usable.

| File                                           | Lines with totals | Charts | Hiking colours |    Size |
| ---------------------------------------------- | ----------------: | -----: | -------------: | ------: |
| `BC-Trails-open-terrain.pgmaps.zip`            |            31,354 | 31,255 |         31,354 |  59 MiB |
| `BC-Trails-local-terrain.pgmaps.zip` (private) |            85,305 | 84,943 |         84,498 | 132 MiB |

The private map samples 4,400,525 positions on 85,000 lines using 213 [Copernicus GLO-30 tiles](https://registry.opendata.aws/copernicus-dem/). The data is a surface model and may include trees or structures. The sampler follows the original BC Albers geometry at intervals up to 30 m. It interpolates across neighbouring grid posts, including changes in grid width. A 1–2–1 moving average reduces isolated peaks while keeping both endpoints. Gain and loss use all smoothed samples before reducing each continuous profile to at most 101 whole-metre heights. The 362 multipart records aggregate each part separately and omit the continuous chart and grade. This avoids inventing a hill between disconnected segments.

The 305 recorded profiles take precedence. Five other tracks and the private supplement keep their supplied statistics with a modelled chart. The original supplement remains separate. Estimated heights can miss short or steep sections. The 486 access roads retain a purple dash and 321 chair lifts retain a separate type. In estimate mode, the remaining lines use the [Shenandoah hiking effort calculation](https://www.nps.gov/shen/planyourvisit/how-to-determine-hiking-difficulty.htm) in their mapped direction. A known zero gain falls in the lowest band even on a steep descent. The result applies to a single mapped line, which may be only part of a route. Technical riding difficulty and conditions require separate assessment.

The ZIP stores profiles and summaries, with no raster tiles or credentials. Original difficulty stays in the tiles and index. Trailforks layers retain the full colour table even when terrain is included. The legend starts with source colours and offers the other [difficulty systems](README.md#difficulty-systems). PGMaps restores the missing table when opening an earlier BC terrain package. Both the manifest and PMTiles include the [Copernicus source notice](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM).

## How the map is made

1. The script checks exact licence labels in the supplied register for all 13 government layers. A changed or missing licence stops the build. The default selection uses government geometry and attributes from the primary government identity only. Every geometry linked to a `bc_rec_review` identity, even a secondary one, is excluded. This removes 5,133 of the 36,487 government geometries, including four also indexed as heritage routes.
2. Each selected geometry belongs to one legend row. The open map has CanVec archive, Historic routes, BC recreation, Municipal trails and Parks Canada. The local map also includes OSM overview, Trailforks overview, BC pending review and Trailforks tracks, plus access roads, access roads pending review and provider start checks. Historic routes and pending review start hidden. Toggling a layer changes its visibility. Counts refer to the whole map.
3. The converter reprojects BC Albers (EPSG:3005) to longitude and latitude, then builds PMTiles v3 vector tiles for zooms 0 through 12. Lower zooms simplify lines and thin dense areas. The builder checks all feature IDs at zoom 12 against the original selection by layer, so the map retains even the short segments. Tile clipping and coordinate rounding still apply.
4. The line feature ID is the GeoPackage `fid`. Each start check ID is the highest line ID plus its own `fid`. The original scalar properties are `id` (original geometry ID), `source`, `source_id`, `quality` and `name`. For display, `source_label` identifies the provider or dataset, such as City of Prince George or CanVec. The `quality_label` field reads “Source geometry”, “Generalized overview” or “Recorded track”. Each `layer_label` matches the corresponding legend row and can stand in for a blank trail name. The original GeoPackage holds the complete identity history.
5. Both the vector tiles and the search index use the primary identity’s original name, readable difficulty and activities, and the deduplicated geometry’s length in metres. The corresponding tile properties are `name`, `difficulty`, `activities` and `length_m`. Overview lengths describe the generalized line and may be partial. Parks Canada activity codes without definitions remain labelled codes.

## Search and styling

Each UTF-8 line of `index.ndjson` starts with these 13 fields. Trail lines add a fourteenth object, described below.

```text
[fid,layerId,name,west,south,east,north,sourceLabel,qualityLabel,difficultyLabel,activities,lengthM,region]
```

There is one row per geometry in ascending numeric feature ID order, including unnamed lines. Missing text uses an empty string. Bounds use decimal degrees rounded to seven places and cover the full geometry. Search can locate a trail outside the current view without reading all the map tiles. To check the result, search for “Connaught Hill Park East Side Trail” in either edition. Its City of Prince George record describes a 296 m walking trail.

A line’s extra object contains `at`, a point halfway along the line rounded to hundredths of a degree. The same object is encoded as JSON in the tile property `trail`. A tap, search selection or table row can open the same sheet without loading a separate feature service. The sheet fetches [local weather](https://open-meteo.com/en/docs) only on selection. Distance from the provider takes precedence over approximate map length for the displayed distance.

In the private edition the builder joins `source/Trailforks-BC-trails.jsonl.gz` by provider and trail ID when available. The December input has 310 recorded tracks. Of these, 305 have paired distance and height arrays for a chart. The other five retain their recorded statistics. Profiles use 101 evenly spaced distances interpolated from the source. Search for `Reflection lake profile` to select the recording.

To supply extra details for a private overview record, pass `--edition local --trail-details /path/to/details.json`. Key the JSON object by the Trailforks overview ID. For example, `{"123":{"name":"Sample path","distance":700,"surface":"Gravel","relative":true,"profile":[2,5,4]}}`. Include the matching name as a cross-check. A relative trace shows shape and distance only. Keep any private supplements separate from the general kit. The local review ZIP prepared for this project includes the supplied Molli Malarkey trace and a dated historical report. They are separate from the original consolidation.

Without the terrain option, the open edition uses separate colours for each government layer and the private edition follows the supplied QGIS approximation.

- `docs/Trailforks-map-symbols.csv` supplies the general Trails swatch. The 55 captured symbols include unrelated roads, labels, land cover and other basemap features, so they do not produce 55 trail layers.
- `docs/Trailforks-trail-difficulty-style.csv` supplies 13 Trailforks grades and a red Unknown fallback. Only the two Trailforks layers have a palette. Their line colours follow the feature’s difficulty label.
- `styles/trailforks-approx.qml` defines solid Trailforks tracks, dashed Trailforks overviews, solid olive government lines and dashed blue-grey OpenStreetMap lines. The builder checks the colours in the QGIS difficulty rules against the CSV.

- `styles/fsr-approx.qml` supplies the dashed purple access road style (`#7C88FF`). The name rule finds 486 lines. Of those, 481 begin visible and five stay hidden under pending review. Each line is counted once, so the 85,305 unique lines are unchanged. Try “Upper Elgood FSR”.

CanVec routes may be decades old. Heritage routes are historical context. Overview geometry is generalized. A displayed line does not establish access, current conditions or trail status.

## Credits and supplied terms

The government credit text is embedded in both the manifest and PMTiles metadata. The source register identifies the following providers and terms.

- Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc).
- Contains information licensed under the [Open Government License – City of Prince George](https://pgmapinfo.princegeorge.ca/opendata/CityofPrinceGeorge_Open_Government_License_Open_Data.pdf).
- Contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- Contains information licensed under the [Open Government license - North Vancouver](https://www.geoweb.dnv.org/data/).
- Contains information licensed under the [Open Government Licence - Resort Municipality of Whistler](https://portal-rmow.opendata.arcgis.com/pages/policy).
- Contains information licensed under the [Open Government Licence – City of Burnaby](https://data.burnaby.ca/pages/open-government-licence).
- Contains information licensed under the [Open Government License – District of Lake Country](https://gis.lakecountry.bc.ca/LakeCountryOpenDataLicense.pdf).

The local edition also credits [© OpenStreetMap contributors, ODbL 1.0](https://www.openstreetmap.org/copyright) and [Trailforks](https://www.trailforks.com/about/data/). Refer to `SOURCES.md`, `source/Sources.csv` and `licences/` in the consolidation for the original notices and provenance.

## Verify

Run the command tests from the same folder. They build both editions with a synthetic input, verify the ZIP, manifest, styles, search index and encoded line labels, exercise secondary review filtering, and check handling of changed licences and unknown government layers.

```sh
"$py" -m unittest -v test_build_bc_trails
unzip -t "$output/BC-Trails-open.pgmaps.zip"
unzip -p "$output/BC-Trails-open.pgmaps.zip" manifest.json
```
