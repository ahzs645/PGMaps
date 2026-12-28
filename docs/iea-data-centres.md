# IEA Data Centre Map in PGMaps

In **Projects**, search for **IEA Data Centre Map** and select **Enter**.
The route is `/projects/iea-data-centres`. On a phone, expand the bottom sheet.
Use **Infrastructure** or the map legend to switch the gold power lines,
rose terrestrial fibre and blue submarine cables independently. All three
start visible. Zoom in for grid detail.

On the public site, the live grid opens first. Use **Open snapshot files** to
select all three generated `.gz` files together. The browser reads them locally
for the current visit. Reloading clears the selection. PGMaps Field can read
hub pins from a host with the snapshot and filter by market or status. Use
the web project for line layers and exports.

Search by hub name or market. Entering a market such as `US` gives exact
market matches. Filter by status, select a marker or table name to see
reported capacity, and use the table headers to sort. CSV, GeoJSON and JSON
exports include all filtered hub records across all pages.

## Refresh

Run these commands from PGMaps with Python 3.10+ and the project's Node installation.
The Python collector uses the standard library.

```sh
npm run projects:iea
npm run projects:iea -- --hubs-only
npm run projects:iea -- --probe --origin http://localhost:5173
```

- The first command refreshes the hubs and both fibre layers. Reload the project
  to see changes. The grid streams from OpenInfraMap at the current zoom.
- The second checks only the IEA data. An HTTP 304 keeps the existing hub file.
  Use `--force` for an unconditional fetch or `--input /path/to/ai-observatory.js`
  for a saved IEA module. The script decodes the embedded JSON without running
  the downloaded code. Unknown categories, ambiguous arrays, invalid coordinates
  and incomplete network responses stop the refresh before any file is replaced.
- The third checks CORS headers without writing files. Use the origin where
  PGMaps will run, with no trailing slash or path.
- A normal refresh updates the package's hub and market counts and source date
  and regenerates the project index when those values change. Use
  `--snapshot-only` to leave the tracked catalog unchanged. A saved module
  has no HTTP modification date and is labelled as a local import.

The PGMaps Vite development server runs the snapshot-only refresh on the first
request for a missing hub file. Concurrent requests share one download.
Other projects and production builds skip this step. On a clean checkout,
run the full refresh before making a private static build. There is no timer.
The three generated files under `public/data/projects/iea-data-centres/`
are ignored by Git. As with all Vite public files, a build made with those files
present includes them. Review redistribution rights before sharing a build or export.

## Size and browser access

The IEA module last modified 10 December 2026 was 4,232,300 bytes.
Its embedded array occupied 47,481 bytes. PGMaps reads a smaller local
file for the hubs and separate files for the networks.

| Local snapshot | Contents | Gzip bytes |
| --- | --- | ---: |
| `hubs.json.gz` | 413 hub records in 62 markets | 10,244 |
| `terrestrial.geojson.gz` | 35,211 operational ITU segments | 430,989 |
| `submarine.geojson.gz` | 1,110 parts from 444 in-service systems | 118,979 |
| **Total** | **Excludes the basemap and live grid tiles** | **560,212** |

At 1440 × 940 and initial zoom 1.1, the four live grid tiles advertised
1,106,570 compressed bytes in total. That brings the initial project data to
about 1.67 MB excluding the PGMaps app and basemap. Grid traffic varies with
the viewport, zoom and cache. A full refresh reads about 7.79 MB of ITU
GeoJSON and 0.63 MB of cable routes and status data in addition to the IEA
module, for about 12.65 MB before any HTTP compression or cache savings.

The IEA web page allowed cross-origin reads from both localhost and
`https://pgmaps.ahmadjalil.com`. The IEA Azure Data Lake endpoint allowed
the IEA site and omitted the allow-origin header for both PGMaps origins.
The network proxy refused the separate Azure Blob
endpoint, leaving its CORS policy unverified. The script tries both endpoints
for the same public object and keeps conditional requests specific to each host.
ITU also omitted the allow-origin header for both origins. CABLE's GitHub files and
OpenInfraMap tiles allowed cross-origin reads. The browser loads the three local
snapshots from PGMaps and requests the grid tiles directly.

## What the map represents

- Hub data adapted from the IEA (2026), [Energy and AI Observatory](https://www.iea.org/data-and-statistics/data-tools/energy-and-ai-observatory?tab=Data+centre+map),
  IEA, Paris, based on Omdia and Data Centre Map. Locations are approximate
  capacity-weighted centres. A hub can appear in more than one status.
  The snapshot has 49 operating records above 500 MW, 255 below 500 MW
  and 109 planned records above 500 MW. A dash denotes an unreported MW
  value. The 413 rows contain 318 distinct hub name and market pairs.
- PGMaps uses independent infrastructure sources. Coverage, generalization
  and dates can differ from the IEA's hosted Mapbox layers. No IEA Mapbox
  credential is needed. Proximity to a line does not establish a connection.
- Gold lines use [OpenInfraMap](https://openinframap.org/about) vector tiles,
  © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
  PGMaps sets a 110 kV minimum on the `power_line` layer. Tile generalization
  can hide smaller lines at world scale.
- Rose lines use [ITU Broadband Maps](https://bbmaps.itu.int/geonetwork/srv/eng/catalog.search#/metadata/f9af598b-da16-4a7a-a757-6cffc02e9565).
  The WFS query selects `Fibre Operational` links. They connect two published
  endpoints with a straight line. One source record had no geometry.
- Blue lines use the IEA-cited [CABLE archive](https://github.com/hasan-soliman/CABLE/tree/380d2c7ac0fc5c46c522003a2ab1a69b513289ca)
  of TeleGeography submarine routes ([CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)).
  The script matches in-service cable IDs at that revision, keeps vertices
  and groups paths without attributes. The revision is pinned, so refreshing
  reloads the historical cable inventory. Review the upstream release,
  status file and licence together before changing the revision.
- The IEA excludes data explorers from its general CC BY terms. See the
  [IEA terms](https://www.iea.org/terms) and
  [terms for non-CC material](https://www.iea.org/terms/terms-of-use-for-non-cc-material).
  The project is set up for internal use.

## Checks

```sh
python3 -m unittest discover -s scripts/iea-data-centres -v
node .agents/skills/pgmaps-project-builder/scripts/audit-project-package.mjs public/data/projects/iea-data-centres.json
npm run projects:index:check
npm test -- src/lib/projectPackages.test.ts src/maps/project-explorer/
npm run e2e -- tests/e2e/project-iea-data-centres.spec.ts
```
