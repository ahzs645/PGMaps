# Boundary search catalog

Open **MISC → Boundaries** at `/misc?tab=boundaries`. The **Find** box searches in two places.

- **All boundaries** searches the generated catalog across sources and levels, including layers that are not on the map yet. **Filters** narrows it by category, source, level and how the text must match.
- **On the map** filters only the currently selected and loaded layers.

The explorer adds a compressed `s` parameter to share layers, selections and filters. An empty view needs only the tab. Older `/dev/boundaries` links redirect to this tab and restore saved views.

The global catalog is generated after scraper-owned data has been assembled in `public/data`:

```bash
npm run boundaries:search-index
```

The generator reads registered boundary snapshots, extracts scalar text and identifier properties without copying geometry, validates stable result IDs, and writes:

```text
public/data/boundary-search/manifest.json
public/data/boundary-search/catalog.json.gz
```

The manifest carries a content revision used in the catalog request URL. The catalog is loaded lazily when the global search is first used.

The catalog is about 27 MB once unpacked, so only a worker reads it (`src/maps/boundaries/boundarySearch.worker.ts`). The page asks the worker for one page of matches at a time through the atoms in `src/maps/boundaries/state/search.ts`, and for every match only on **Select all**. Never load the catalog on the page itself.

Both `predev` and `prebuild` run the generator after `data:sync-from-bcdatamapper`. The GitHub Pages workflow therefore compiles the catalog from the exact `bcdatamapper` revision assembled for that deployment. `public/data/boundary-search` is generated deployment output under the already-ignored `public/data` tree and must not be force-added to PGMaps.

Adding records or scalar properties to an existing registered snapshot updates the next catalog automatically. Adding a new source or level requires a deliberate entry in `scripts/generate-boundary-search-index.mjs` so unrelated or restricted datasets are never indexed by directory scanning.

Province-wide Dissemination Block search is intentionally excluded. Its geometry is remote PMTiles and does not have a complete local property snapshot. If DB search is added, generate a separately versioned and prefix-sharded index in `vendor/bcdatamapper`, publish it next to the DB PMTiles on R2, and expose its manifest through the same client search interface.
