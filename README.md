# PGMaps

PGMaps is the frontend map app. Data scraper tooling and scraper-related source documentation live in the `bcdatamapper` submodule:

## Desktop application (experimental)

PGMaps has an isolated Electron desktop foundation using the same React/Vite
application. It includes native procedural tree-atlas generation, GPU diagnostics
and host-platform packaging. See [desktop setup and testing](apps/desktop/README.md)
and the [SmartImposter integration plan](docs/desktop-smartimposter.md).
The web deployment is unchanged.

## Phone application (experimental)

`apps/mobile` is PGMaps Field, an Expo app for iOS and Android that does one job: the road
designer's field review on a phone. A crew opens the pack the designer issues, records
observations against its checks with the phone's position, a note and a photo, and shares them
back as KML or KMZ for the designer to import. It bundles the designer's own modules from `src/`
rather than copying them. It has run on an iOS simulator only: not yet on a real phone, and
Android has not been built. See [its README](apps/mobile/README.md) for what it does, how to run
it and what is unverified. The web deployment is unchanged.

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

## Continuous integration

`checks.yml` (typecheck, lint, formatting and unit tests) and `deploy.yml` (the
Pages build on pull requests; build and deploy on `main`) run automatically.
The checks run as parallel jobs (types, lint, and the unit suite in three parts)
under one `checks` result. Before pushing, `npm run check:changed` runs the lint,
format and tests a change touches; the whole type check and suite stay CI's job.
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
