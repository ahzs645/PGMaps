# PGMaps

PGMaps includes a React and MapLibre website, PGMaps Field for phones, and an experimental desktop client. The [agent guide](AGENTS.md) directs contributors to the rules for each area.

## Map data delivery

Web maps read JSON and PMTiles from `https://data.map.ahmad.sh/`. The website, Field, desktop, shared maps and carrier delivery share the [R2 read budget and recovery procedure](docs/r2-read-budget.md). Warnings go out at 500,000 and 800,000 reservations. After 1,000,000, fresh cache hits can still work while new reads return 503 until the 18th at 00:00 UTC.

Keep byte ranges, ETag and CORS intact. Test a pan and zoom on ParcelMap and the Canada administrative divisions story, then open Remediation. Run `node scripts/data-worker/check.mjs` for live delivery checks. A 503 means data is temporarily unavailable. Do not treat it as an empty layer or retry in a tight loop.

## Local setup

From the checkout root use Node 22 (see `.nvmrc`) and npm. A fresh checkout needs the pinned submodules. Field has its own lockfile and installation.

```sh
git submodule update --init --recursive
npm run worldgen:checkout
npm ci
npm --prefix apps/mobile ci
npm run setup:check
```

For Field alone, skip `npm run worldgen:checkout`. Recursive checkout skips the Worldgen renderer so Xcode Cloud can fetch Field without downloading Blender assets. For web and desktop, run `npm run worldgen:checkout` after cloning and whenever the Worldgen pin changes. It checks out the pinned source with Git LFS downloads disabled for that command only.

On an existing checkout, start with `npm run setup:check`. It reads the local setup without changing it. Check for edits inside submodules before updating them. If you work only on the website you can omit the Field install and expect the combined check to flag it.

- **Website** — `npm run dev` prepares the toolkit and data, then runs Vite. This first preparation can take time, write generated files and access the network. Use the URL Vite prints.
- **Field** — Follow [Run it](apps/mobile/README.md#run-it) for a development client with the project's native modules. With a compatible client already installed, run `npm --prefix apps/mobile start` in another terminal for Metro. Run Metro from the checkout being edited. To [release a Field beta from main](apps/mobile/TESTFLIGHT.md#release-from-main-with-a-git-tag), push a fresh `field-testflight-` tag on the tested commit. Xcode Cloud distributes it to both TestFlight groups.
- **Data** — Collectors and their source notes live in [bcdatamapper](vendor/bcdatamapper). For collector work install its dependencies with `npm --prefix vendor/bcdatamapper ci`. See [data ownership](docs/agent-rules/data.md) before regenerating outputs.

### Optional local data

- **Network** — To review authorized archives, run `python3 scripts/prepare-network-tiles.py /path/to/archive-directory` with `telus-output.zip`, `bell-output.zip` and `rogers-output.zip` in that directory. The script stages verified tiles under ignored `.vite/pgmaps-network`. Keep those files out of public assets and source control. Vite serves the inventory at `/__dev_network_data/catalog.json` on loopback. The iOS development client uses port 5173 on the simulator host. For a remote simulator, forward its loopback port to the Vite port on the editing machine. Production clients share [one service setting and release process](scripts/carrier-worker/README.md). A service must have redistribution rights for each carrier it offers. Public CRTC coverage combines carriers.
- **Early Learning** — Without a local EDI release, development shows school districts without scores. For authorized local review, use the [collector instructions](vendor/bcdatamapper/datascrapers/bc/early-learning/README.md), Python 3 and uv. Run `npm run early-learning-boundaries:sync` for the historical workbook, then `npm run early-learning:sync:local -- --capture YYYY-MM-DD --workers 3` with the capture date. Check validation and coverage before interpreting the dashboard. Keep restricted values and derived releases local.
- **Remediation** — Development uses the local manifest and its matching resource when present. With no local manifest it requests the published snapshot. A partial local release needs repair.
- **Nechako** — Public layers work in direct mode. Use the connection check when testing the optional local portal.
- **LiDAR** — For the published survey, run `npm run lidar:fetch-analysis` before `npm run dev`. This checks the downloaded files and replaces the local analysis directory. In [Buildings](https://pgmaps.ahmadjalil.com/dev/lidar/buildings/) use **Analyze** for [Blender GLBs and the 3D Tiles preview](docs/lidar-viewer.md#export-to-blender-and-preview-3d-tiles), or **Data** for terrain confidence and [survey inspection with optional WebMCP](docs/lidar-viewer.md#survey-inspection-and-browser-assistants). [Import & data](https://pgmaps.ahmadjalil.com/dev/lidar/data/) opens [PDAL or Rust COPC block indexes](docs/research/lidar-storage.md#open-an-index-in-pgmaps).

### Changing a map on both clients

Check which parts of a feature apply to the website, PGMaps Desktop and Field. Desktop runs the website’s React pages in Electron. Keep common behaviour in one portable module and use platform adapters for capabilities such as file access, networking and native controls. For example, [Mini map downloads](src/lib/mapApps/miniMapDownload.ts) share link handling and size checks while Field writes to disk and the website and Desktop use a Blob.

1. Locate the web route and page in `src/App.tsx`, `src/pages` or `src/maps`. Follow the [Field catalogue](src/lib/mapApps/catalogue.ts) to `apps/mobile/src/maps`, the feature inspector and the map's controls. Indoor and ski maps also have dedicated workspaces.
2. Share the dataset reader, units, date and filter rules, history calculations, styling choices and link parameters in a DOM-free module in `src/lib` or the relevant `src/maps` folder. Use thin platform adapters for MapLibre GL and MapLibre Native, gestures, storage and device permissions. Check [shared paths](apps/mobile/shared-paths.json) and [the core type check](AGENTS.md#core-type-check).
3. Add a regression test with the same input and expected outcome for both clients. Check a known feature, a changed filter or date, and missing data. A successful page load alone cannot establish that a graph responds, an overlay draws or selection survives a shared link.
4. Run `npm run check:changed` and [Field checks](apps/mobile/README.md#checks-that-need-no-native-build). For live data changes run `PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test -- liveMaps` with network access. Open the changed page in a browser and an installed Field client. Compare the same place, year, record count, value and interaction. Record any untested platform, optional data or online-only step.

With Vite already running, `npm run test:field-pages` visits the web routes in the Field catalogue and specialist routes in a phone-sized browser. It checks the carrier and remediation responses, EDI availability and assessment year selection. It needs Playwright Chromium or `CHROME_PATH` pointing to an installed Chrome executable. Set `PGMAPS_DEV_URL` for a different local base URL. The script starts no build and saves no screenshots.

## Desktop application (experimental)

PGMaps has an isolated Electron desktop foundation using the same React/Vite
application. It includes native procedural tree-atlas generation, GPU diagnostics
and host-platform packaging. See [desktop setup and testing](apps/desktop/README.md)
and the [SmartImposter integration plan](docs/desktop-smartimposter.md).
The web deployment is unchanged.

## Phone application (experimental)

[PGMaps Field](apps/mobile/README.md) uses Expo and React Native for live maps, offline areas, the personal library, field observations and road reviews. Its README describes device requirements, testing and the KML/KMZ workflow with the road designer.

## Publication maps and research figures

Open **Publication map** in City data, MMGIS, Explorer, the Nechako portal or supported story and research projects to turn filtered features into a print layout, a vector PDF or a portable QGIS project. The [publication guide](docs/publication-maps.md) covers the ten paper styles, analysis choices, templates, WebMCP tools and local commands. Try the [river example](docs/examples/publication/temperature.json) or [redraw published figures](docs/examples/publication/studies/README.md).

## Agent-native maps with WebMCP

The project catalog and its interactive workspaces expose page-scoped
[WebMCP](https://webmachinelearning.github.io/webmcp/) tools. In a compatible
browser, a person and an agent can work on the same live map: find and open a
project, move through story scenes, control layers, filter a research map, and
select a place for visual inspection. Site-wide discovery tools can also open
Food Safety, air quality, census, Index Lab, boundaries, outdoors planning, and
other PGMaps experiences.

The Food Safety map adds a cross-dataset collaboration: an agent can filter
historical restaurant inspections, compare establishments by violations and
nearby mapped property-crime incidents, explain the radius, lookback, and
weighting used, then open the selected establishment and its inspection history
on the shared map. The ranking is explicitly exploratory context rather than a
guarantee of safety or food quality.

Try the deployed catalog at
[pgmaps.ahmadjalil.com/dev/projects](https://pgmaps.ahmadjalil.com/dev/projects).
ChatGPT's built-in browser supports these site tools. For local testing in
Google Chrome, enable `chrome://flags/#enable-webmcp-testing`, relaunch Chrome,
and run:

```bash
npm install
npm run dev
```

The implementation is a progressive enhancement: PGMaps keeps its full human
interface in browsers without WebMCP. Project registrations live in
`src/lib/projectWebMCP.ts`, site discovery in `src/lib/siteWebMCP.ts`, Food
Safety tools in `src/maps/foodmap/foodWebMCP.ts`, and lifecycle support in
`src/lib/webmcp.ts`.
The [challenge submission brief](docs/webmcp-challenge-submission.md) includes
the product story, implementation summary, demo script, and final checklist.

```text
vendor/bcdatamapper
```

Initialize submodules after cloning:

```bash
git submodule update --init --recursive
npm --prefix vendor/bcdatamapper install
```

The PGMaps npm data commands delegate into that submodule while keeping PGMaps as the working directory.

Deployable data snapshots live under the owning bcdatamapper source or scraper folders:

```text
vendor/bcdatamapper/datascrapers/*/output
vendor/bcdatamapper/data-sources/*/*/output
```

PGMaps hydrates its Vite static directory from those scraper-owned outputs before local dev and production builds:

```bash
npm run data:sync-from-bcdatamapper
```

GitHub Pages uses the clean variant before rebuilding generated datasets, so the deployed app still serves browser requests from `/data/...` without requiring PGMaps itself to own the bulky data files:

```bash
npm run data:sync-from-bcdatamapper:clean
```

Local runs reuse unchanged copies, UI datasets, EchoScreen layers, raster tiles and the boundary search index. Their input/output fingerprints live in the ignored `.vite/pgmaps-data` directory; changed inputs or missing/edited outputs regenerate automatically. Use `npm run data:build-ui -- --force` or `npm run boundaries:search-index -- --force` to explicitly rebuild those derived datasets. The clean sync still assembles a fresh deployment tree while preserving app-owned data.

The PM2.5 raster tile archive remains in `vendor/bcdatamapper`; deployment includes the extracted tiles.

The scraper inventory is documented in [vendor/bcdatamapper/README.md](vendor/bcdatamapper/README.md).

## Application updates and project catalog

Production builds publish their Git commit SHA for in-browser update detection, and the project catalog is generated with content revisions so additions, removals, and edits do not remain stale behind the service worker. See [Application updates, caching, and the project index](docs/app-updates-and-caching.md) for the cache policy, project commands, and deployment verification steps.

## Data source policy

The [government map catalog](https://pgmaps.ahmadjalil.com/dev/gov) inventories all 12 maps and six related
data views in B.C.'s air-monitoring visualization project. Each entry includes
source links, data-stream fields and a proposed native recreation. The
[air-monitoring integration guide](docs/bc-air-monitoring-integration.md)
documents the CORS and legacy-parser tests, recovery results, source ownership
and the recommended refresh pipeline. These are cataloged proposals; refreshed
streams and native map recreations are not implemented by the catalog.

See [BC Data Catalogue and ArcGIS Live Usage](docs/bc-data-live-usage.md) for guidance on using BC Data Catalogue records and BC-published ArcGIS REST services in PGMaps. In short: licences are often permissive with attribution, but live APIs have operational limits, so large or core datasets should usually be synced and cached instead of queried directly from the browser.

## Walkability generated assets

The walkability equation builder uses committed bit-packed factor masks so arbitrary weights and supported option changes can update quickly in the browser. See [Walkability Factor Masks](docs/walkability-factor-masks.md) for the build command, committed asset policy, and why this project-level note lives in `docs/`.

## Transit travel times

`/dev/transit` combines BC Transit schedules and City of Prince George street/path
data with a live travel-time heatmap, draggable origins, journey details and
shared views. See the [map guide](docs/dev-transit.md) and
[pipeline and city-adaptation guide](docs/transit-pipeline.md) for source ownership,
rebuilding, coverage checks and the configuration refactor needed for other cities.

## City access

`/dev/access` shows what people can reach without a car, who misses out, what would help and which
proposed cycle links to build first, for Prince George. See the [method and how to add a
city](docs/city-access.md), and [how it compares with the Better Places Lab's
tools](docs/better-places-lab-comparison.md).

Four more pages follow the same lab's ideas for Prince George:

- `/dev/sidewalks` — where sidewalks are too steep or narrow, and main streets with none. [Guide](docs/sidewalks.md).
- `/dev/tree-change` — trees gone, new and standing across the city, 2019 to 2024. [Guide](docs/tree-change.md).
- `/dev/bike-parking` — where to put secure bike parking first. [Guide](docs/bike-parking.md).
- `/dev/visits` — read what people recorded on site, and accept it or not. [Guide](docs/sidewalks.md#visits).

## Brazil infrastructure

`/dev/brazil-infrastructure` plays a day of scheduled power flow along Brazil's transmission
lines, with plants, substations and large assets. See the
[guide](docs/brazil-infrastructure.md) for what it reuses, its sources and licences, and how to
update the snapshot.

## Continuous integration

Checks run on your machine, not on GitHub. While working, `npm run check:changed` runs
the lint, format and tests a change touches. Before a change goes to `main`,
`npm run check:merge` checks the commit in a clean checkout beside this one: the types of the
whole site, and the lint, format and tests the change touches. When the change reaches the
whole site (dependencies, configuration, submodules, shared UI, or more than 150 source files)
it runs everything, as `npm run check:all` always does: all lint, formatting and unit tests, and
the app build. Then push it to `main`; no pull request is needed. `deploy.yml` builds and publishes the site for each push to `main` and is the
only workflow a push starts. `checks.yml` runs the same checks on GitHub when started by hand.
Feature suites with browser or R reference runs — forest drought, forestry roads,
roads vs native R, forestry Castor, MMGIS, Nechako and viewshed — run only when
started by hand: Actions → the workflow → Run workflow, choosing the branch (or
`gh workflow run <file>.yml --ref <branch>`). Run the suite for the area a change
touches before merging it. [AGENTS.md](AGENTS.md) records the same policy for
coding agents; it is a short set of rules for every task and a table that sends
each area's work to its rules file under [`docs/agent-rules/`](docs/agent-rules/).

## Terrain viewshed

`/dev/viewshed` adds live terrain visibility from a movable observer to the Dev
Library, using MapLibre and the existing PGMaps terrain/sightline code. It runs
on key-free overview tiles or a locally imported BC DEM. See the
[viewshed guide and BC terrain sources](docs/dev-viewshed.md).
