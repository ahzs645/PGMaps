# Project map explorer packages

Projects can render a native, reusable map explorer from a project package's
`workspace` object. The package selects a renderer, a data adapter, and an ordered
list of capability blocks:

```json
{
  "workspace": {
    "type": "map-explorer",
    "schema": "map-explorer-v1",
    "data": {
      "adapter": "research-records-v1",
      "baseUrl": "https://example.org/data/",
      "files": {
        "overview": "overview.json",
        "records": "records.json",
        "locations": "locations.json",
        "timeline": "timeline.json"
      },
      "categories": [
        { "id": "report", "label": "Reports", "color": "#f59e0b" },
        { "id": "other", "label": "Other", "color": "#94a3b8" }
      ],
      "aggregateLocationIds": []
    },
    "map": {
      "center": [-123.5, 53.9],
      "zoom": 6,
      "minZoom": 4,
      "maxZoom": 15
    },
    "labels": {
      "recordSingular": "record",
      "recordPlural": "records",
      "locationSingular": "location",
      "locationPlural": "locations",
      "yearPlural": "years",
      "loading": "Loading data…",
      "unavailable": "Data unavailable"
    },
    "features": [
      {
        "type": "summary-stats",
        "items": [
          { "metric": "records", "label": "Records", "icon": "book-open" },
          { "metric": "locations", "label": "Locations", "icon": "map-pin" },
          { "metric": "year-range", "label": "Year Range", "icon": "calendar" }
        ]
      },
      {
        "type": "timeline",
        "title": "Timeline",
        "granularity": "decade",
        "showLabel": "Show Timeline",
        "hideLabel": "Hide Timeline"
      },
      { "type": "category-filter", "title": "Categories" },
      {
        "type": "search",
        "placeholder": "Search…",
        "fields": ["title", "author", "tags"]
      },
      { "type": "ranked-list", "title": "Locations", "limit": 30 },
      {
        "type": "map-legend",
        "title": "Categories",
        "description": "Circle size represents record count."
      },
      { "type": "location-popup", "maxCategories": 5 }
    ]
  }
}
```

## Capability blocks

The `features` array is both configuration and display order. Omit a block to
remove that capability.

- `summary-stats` supports records, mapped locations, source years and distinct
  filtered measurement groups (`groups`, such as markets, with a `globe` icon).
- `timeline`: a standard sidebar decade selector plus the shared animated map
  timeline. The selector is a static filter; only the shared map-footer control
  is presented as the timeline. Search and category filters apply to every
  playback bucket, popup, legend count, and sidebar total. While playback is open,
  the chosen bucket drives the sidebar's decade; closing playback restores the
  previous static decade filter. Bucket histograms span the source decade range
  and include zero-result buckets.
- `category-filter`: category totals and filtering, sized consistently with location rows.
- `aggregate-boundary`: an opt-in polygon overlay for aggregate-only records, with adjustable shading and a live count anchored on the polygon. `data` is a GeoJSON collection URL (`/data/` or HTTPS, gzip supported); `idProperty` and `featureId` select the exact boundary; `title` and `description` identify its provenance and the scope of the count. Counts follow all filters and describe aggregate tags, not spatial containment. Boundary loading is lazy, with retry on failure.
- `aggregate-records`: opens records assigned only to configured aggregate
  locations. Text supports a `{count}` placeholder.
- `search`: searches any configured combination of title, author, and tags.
- `ranked-list`: ranked mapped locations with a configurable page size (`limit`).
  Page controls expose all matching locations without mounting an unbounded list. Click filters records to that location and focuses the camera. Clicking again clears it. Right-click or the visible exclude control removes any record tagged to that location (including multi-location records). Restore reverses it. Facet counts respect search, categories, and decade while remaining available to switch or restore location filters. Location filters also apply to timeline buckets and aggregate counts. The shared overlay scrollbar keeps the full sidebar width available.
- `point-table` provides sortable measured locations with a `title`, `groupLabel`
  and `limit` of 1–100 rows per page. Unknown measurements sort last. Select
  a row to focus the location. CSV, GeoJSON and JSON use all filtered points.
- `line-overlays` draws independently toggleable reference lines below the
  markers, in `layers` order. Each entry needs a unique lowercase `id`, `label`,
  hex `color`, `credit` and optional `visible` (default true). Use `format: geojson`
  with a `data` path under `/data/` or an HTTPS URL for a line collection
  (gzip supported). Use `format: vector` with an HTTPS XYZ `tiles` template,
  `sourceLayer` and `minimum` with a numeric property `field` and inclusive
  `value` for tiled lines. The sidebar and map legend share visibility and errors.
- `map-legend`: shared map legend using the configured categories; collapsed by
  default on phones. Map controls use the shared shell's mobile offsets.
- `location-popup`: mapped-location detail with a configurable category limit.

## Renderer anatomy

The renderer is partitioned so package options, code components, and model
guidance have the same boundaries:

- `ProjectMapExplorer.tsx` handles loading, errors, layout, and timeline state.
- `ProjectExplorerSidebar.tsx` renders configured sidebar blocks in package order.
- `ProjectExplorerMap.tsx` composes map layers, map-only features, and the shared timeline.
- `features/*.tsx` contains one file per `ProjectExplorerFeatureDef` option.
- `adapters/*` owns source-specific loading and normalization.
- reusable presentation belongs in `src/components/ui`, not inside an adapter or package.

The repo-local `.agents/skills/pgmaps-project-builder` skill mirrors this
structure with one focused reference per feature. When adding a feature, update
the TypeScript union, normalizer, component, composition switch, documentation,
skill reference, tests, and a working package example together.

## Data ownership and adapter contract

Embedded dev workspaces can pass an optional `backLabel` to `ProjectMapExplorer`
to identify their actual return destination. Package routes retain the default
catalog/folder label. The Nechako dev showcase reuses the normalized research
configuration with a root-relative repository data override; this does not
change the package parser's HTTPS source contract or the original live project.

For `research-records-v1`, `baseUrl` must be HTTPS. PGMaps fetches the overview,
record, location, and decade JSON files at runtime using the Nechako data shapes.

For `geojson-points-v1`, set `data.url` to a `/data/` path or an HTTPS URL. It
loads a GeoJSON `FeatureCollection` with one `Point` per record. Use a stable
string feature `id`, `[longitude, latitude]` coordinates, and properties `title`,
`region` (a category ID), `tags` (strings), `url` (an optional HTTPS record link),
and `month` (optional `YYYY-MM`). An unrecognized region maps to `other`. The
location popup displays the source link and available story metadata. EcoLens
uses a snapshot synced from BC DataMapper and the shared search, region filter,
story pin list, and location popup.

`iea-hubs-v1` takes a `baseUrl` under `/data/` or on HTTPS and a single
`files.records` JSON filename (optionally gzipped). It reads `hubs` with
`hub_name`, `market`, `type`, `longitude`, `latitude` and nullable MW `value`.
Each row becomes a measured point. Search uses the name as title and market
as a tag, with priority for exact market matches. Points with identical
names and coordinates share a popup. See the [IEA project and refresh guide](./iea-data-centres.md)
and [example package](../public/data/projects/iea-data-centres.json).

## Built-in research maps

A research pack can select a built-in map with `researchMap` and leave
`workspace` unset. Use this for maps that need controls specific to their data.
The project package references the map by name. It contains no source data.

| `researchMap` and project slug | Web | Field |
| --- | --- | --- |
| `fallout` | Sites and communication lines | Same features, search, province and type filters |
| `msp` | Cumulative payments and fiscal timeline | Cumulative payments and fiscal year picker |
| `climate-vulnerability` | Scores, comparisons, inputs, projections and area profiles | Single scores, respondent thresholds and input variables for mapped areas |
| `wait-times` | ER map and surgery map at `?view=specialist` | Choose either snapshot under Map view |

The web components live in `src/maps/project-workspace/`. Field builds the
corresponding views in `apps/mobile/src/projects/book.ts` and loads each
selected dataset in `researchMaps.ts`. Keep data and calculations shared.
Use `src/lib/projectCollections.ts` to put a map inside a folder or feature it
at the top level. The back button follows that assignment.

## Planned feature-backed sub-projects

The Flood Study Library and BC Snowpack require parent projects whose child views
are generated from feature indexes rather than listed as independent catalog
packages. The proposed `feature-subprojects-v1` contract, route conventions,
licensing boundary, and implementation sequence are documented in
[`docs/flood-studies-snowpack-subprojects.md`](./flood-studies-snowpack-subprojects.md).

Aggregate-record dialogs use bounded 20-record pages. Keep paging and filtering
in their owning feature/adapter; do not truncate records silently or make the
map compositor manage list pagination. The shared pagination hook resets on
filter changes and clamps the page when a result set shrinks.

When `aggregate-records` and `aggregate-boundary` are both configured, their
sidebar controls share one section named for the boundary: a publications button
with the count, the boundary toggle, provenance note, and shading slider. The
count is not repeated on the toggle. The publications button remains available
at zero results; turning the boundary on or off does not open the dialog.
