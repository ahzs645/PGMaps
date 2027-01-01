# Shared map viewer and Cloudflare delivery

The reusable viewer is **https://pgmaps.ahmadjalil.com/dev/view**. It is intentionally absent from the `/dev` library and project catalogue. Opening it without a data URL shows an empty import form, never a list of hosted collections.

Share links use the fragment, so the collection address is not sent to GitHub Pages as a page request:

```text
https://pgmaps.ahmadjalil.com/dev/view#catalog=<URL-encoded HTTPS catalogue URL>
```

The actual collection capability URLs are **not committed to this public repository**. Keep the local `PRIVATE_SHARE.json`, generated catalogues and publication receipts outside the checkout. The viewer sets `noindex, nofollow, noarchive` and `no-referrer`. This is unlisted, anyone-with-the-link access, not account authentication: recipients can forward their link and download the data it exposes. Do not put a real link in issues, PR bodies, fixtures or public build logs.

## Read budget

The [PGMaps R2 read budget](r2-read-budget.md) covers each collection GET or HEAD that reaches the private bucket, including catalogs and range requests. Keep the external `READ_BUDGET` binding on every deployment. A 503 can mean that delivery has paused. Check the counter before replacing a working share link. Health checks and uploads do not consume read reservations. Never paste a real capability into a probe log.

From the repository root use `wrangler dev --local -c scripts/shared-maps-worker/wrangler.jsonc -c scripts/data-worker/wrangler.jsonc` to start the local reader and its counter together. Deploy the budget owner before deploying this Worker on a new account.

## Library and image previews

Collection links open a scrolling image library, including older links that contain a `map` identifier. All raster representations are available by default; a separate selections tab shows curated stories. Search and the virtualized preview grid keep large catalogues usable without fetching every image or opening a basemap.

The library is one scrolling page at every width (`MapLibrary.tsx`). The title row (collection name, **Word**, **Copy link**, a **More** menu) scrolls away; the search row below it stays pinned, with the scope switch beside it from 640 px and scrolling out from under it on a phone. The collection's description, its counts and **Open another map URL** are in the **More** menu, not above the maps. The phone's floating navigation covers the band above the scroller, so the scroller starts below it and nothing scrolls behind it.

Filters are one row of dropdowns from 1024 px. Below that a **Filters** button opens the same dropdowns in a bottom sheet, and each filter in use shows as a removable chip beside the count, so a narrowed list always says why. Filters apply as they are chosen. The count line names what the scope lists ("126 of 902 maps").

Cards are sized from the page's own width (`libraryColumns`): two across on any phone, then as many as keep a card at least 264 px wide. A card shows its thumbnail with the placement confidence in the corner, the title, the primary subject, and its date, page and variant on one line; a record with no date gets no "Date unknown" line. The whole card opens the image; its footer holds **Open on map** and, where the source has several layers, a link that filters to them. Check the library at 320 px, a short phone, a tablet and a wide desktop.

The image opens in the shared `DialogShell`, a bottom sheet on a phone, with **Open on map** and **Notes & sources** in a footer that stays in view. The larger preview is assembled on demand from existing raster tiles (up to 1,800 pixels on its longest side); it is a display derivative, not a replacement for the native GeoTIFF. Full source sheets, available legend crops, source notes and original downloads remain accessible from the image preview.

Map links explicitly add `&view=map&map=<map id>`. The map's **Library** button returns to browsing with the current search and scroll position retained. The map's sidebar leads with the selected map (opacity, basemap, source image, notes, share link) and lists the rest of the collection below it. The mobile map title sits below the main navigation, has a dismiss button, and can be restored with **Map info**. Loading background imagery does not block its controls or the historic overlay.

## Offline review sheets

Choose **Word** in the library to export the current scope and filters, including
records beyond the visible cards. In map view, use **Table → Table options →
Export to Word** to apply the table's search, sort, visible area and column choices too.

The default landscape sheet has three rows per page. It pairs each thumbnail
with the catalogue title of the item, the source date when known, the provisional
subject and a blank **Select for presentation** cell. Multi-page sources include
the page label under the title. Type in the last cell in Word or mark a paper copy.
Rename its heading to **Top 50**, or add blank columns for ranks or notes.
**Save as preset** keeps the layout in this browser for the next export.

The document embeds small copies of the thumbnails. Missing images leave a marked
cell and the rest of the row intact. The viewer never adds the share link, original
scans or tiles. Anyone with the file can still see the images and text after the
link is disabled. Limit copies to people authorized to review the collection.

## What the viewer accepts

- A `raster-catalog-v1` JSON catalogue (example structure below).
- A raster `.pmtiles` archive: PNG, JPEG, WebP or AVIF tiles.
- Raster TileJSON with tile URL templates and geographic `bounds`.

URLs must use HTTPS without embedded credentials. The remote server must permit cross-origin requests; PMTiles also requires byte-range GETs. Loading happens directly in the visitor's browser with credentials omitted, not through an unrestricted server proxy. There is no anonymous upload or server-side URL-fetch endpoint. The initial release supports raster display; vector PMTiles need a vector styling interface and raw GeoTIFFs must first be prepared as tiles.

```json
{
  "schema": "raster-catalog-v1",
  "title": "Example map collection",
  "items": [
    {
      "id": "example-map",
      "title": "Example map",
      "bounds": [-126, 53, -124, 55],
      "assets": [
        {
          "url": "tiles/example.pmtiles",
          "bounds": [-126, 53, -124, 55],
          "minZoom": 3,
          "maxZoom": 14
        }
      ],
      "sources": [{ "title": "Original source", "url": "https://example.org/source" }],
      "caveat": "Record the map's actual placement uncertainty."
    }
  ]
}
```

Paths resolve relative to the catalogue URL. Optional `thumbnail`, `download`/`downloads`, `dateLabel`, `alignmentReview`, `fullSheets` and `fullSheets[].legend` supply previews, original downloads and source-reading views. `featured` is an optional array of curated stories; it may group several raster assets, and is not added to the `items` raster-representation count. Identifiers must be unique within `items`; catalogues are limited to 5,000 records and 6 MB.

## Categories, source groups and image-only records

Optional `organization` metadata on a raster record supplies `subjects` (an array of IDs), `primarySubject`, `region`, `era`, `sourceGroupId`, `sourceGroupTitle`, `sourceGroupSize`, `pageLabel` and `variantLabel`. Top-level `facets` maps `subjects`, `regions` and `eras` to arrays of `{ "id": "…", "label": "…" }`. The library filters these supplied fields; it does not infer map dates from filenames or geographic placement from category names. It retains every raster and uses source IDs to browse variants, without collapsing repeated titles.

Category provenance can include `classificationConfidence`, `evidence`, `regionConfidence`, `regionEvidence`, `dateKind`, `dateEvidence`, `contextDateLabel` and `labelBasis`. Low-confidence region assignments are marked as inferred. These fields are independent of the raster's geographic `confidence` and `alignmentReview`. Map-date eras should describe supported map dates; edition, report, interview, imagery and scan dates belong in explicitly attributed date labels/context.

Optional top-level `coverage` can report `sourceDocuments`, `sourceRecords` and `unplacedSources`; these counts are distinct from `items.length`. The optional `unplacedSources` array supplies image-only source records, shown in **Source images N**. Its historical field name does not imply that every entry is an additional cartographic map or a member of the same placement queue. Each source record has `id`, `title`, `sources` and optional `description`, `thumbnail`, `image`, `imageLabel`, `imageScope`, `statusNote`, `dateLabel` and `organization`. Source-image entries never receive an **Open on map** action. Records without a direct image show their source links and status instead. Label excerpts, contextual images and incomplete archive leads honestly through `imageScope` and `statusNote`.

## Cloudflare resources

### Original scans alongside rectified maps

Optional `imageVariants` keep original scans, recovered edit sources and reading
previews on the same logical map record. The image dialog offers source, map and
comparison views, with separate downloads and native pixel dimensions. Large
source images use a flat-image PMTiles pyramid for progressive zoom; existing
geographic assets and saved project frames retain their own identities.

See [source-image preparation and publication](shared-map-image-variants.md) for
the metadata contract, lossless source retention, thumbnail/preview generation,
large-image preparation and conditional catalogue publication. This uses the
existing Worker/R2 service and does not require a new tile server.

### Delivery resources

- Worker: `pgmaps-shared-maps`, source/config in `scripts/shared-maps-worker/`.
- Private R2 Standard bucket: `pgmaps-shared-maps`, binding `MAPS`.
- Public Worker root and incomplete URLs reveal no collection listing. Objects are served only through `/c/<43-character random capability>/<allowed path>`.
- An owner-only temporary upload token authorizes `/__upload/<capability>/<allowed path>`. R2 validates SHA256 on upload. Remove `UPLOAD_TOKEN` when a publication is complete to disable writes.
- Worker responses support HEAD, HTTP ranges, conditional requests, ETags and CORS. Workers Cache is enabled; catalogues use a short TTL, versioned display/raw objects use immutable caching. No permanent GDAL or tile-rendering server is required.

The frontend stays on the existing GitHub Pages deployment. Cloudflare serves the map bytes; this does not change the main site's DNS or migrate unrelated applications.

For a reviewed transparency-mask repair or a finer export from a recovered
frozen model, use the bounded workflow in [Reviewed raster revisions](shared-map-raster-revisions.md).

## Owner setup and publication

Use the repository's existing Wrangler convention for this service. With owner-authorized Cloudflare credentials configured normally (never pasted into chat or committed):

```sh
wrangler r2 bucket create pgmaps-shared-maps
wrangler deploy --config scripts/shared-maps-worker/wrangler.jsonc
wrangler secret put UPLOAD_TOKEN --config scripts/shared-maps-worker/wrangler.jsonc
```

Use a cryptographically random 32-byte base64url collection identifier. The builder accepts its endpoint, collection identifier and owner token on hidden stdin, not command arguments. It requires GDAL, rasterio, NumPy, Pillow, httpx and `pmtiles==3.8.1`:

```sh
python scripts/shared-maps-worker/build_catalog.py \
  --inventory /private/ALL900_STORAGE_SIZE.json \
  --raster-index /private/effective_raster_index.json \
  --site-root /private/curated-site/dist \
  --replacement-model /private/optional-correction/model.json \
  --state-dir /private/publication-state \
  --scratch /private/temporary-tiles --workers 3
```

The inventory's `rasters` records contain `path`, `sha256`, `bytes` and `output_id`; the effective index is the source/provenance record array. `--site-root` supplies the existing curated collection and its sibling `curation-all.json`. The optional correction model explicitly replaces one old SHA with a new product, without modifying the frozen originals. Use `--limit` for an initial trial. State files allow completed items to be reused when resuming the same collection publication.

The builder snaps GDAL's EPSG:3857 output resolution to the XYZ grid and generates the full-resolution tiles and overviews with lossless PNG intermediates. It encodes each delivered tile once as WebP and checks every packaged tile against its encoded bytes. Each PMTiles object is addressed by the SHA-256 of the archive, so rebuilding a raster can publish a new archive without replacing one that browsers have cached. It preserves the source GeoTIFF bytes, uploads original files and small previews, verifies remote size/SHA metadata, and only publishes the complete catalogue when all requested rasters succeed. Display resampling/compression does not improve georeferencing or restore absent scan detail. Keep original uncertainty and source notes with each map.

After verification, disable owner uploads:

```sh
wrangler secret delete UPLOAD_TOKEN --config scripts/shared-maps-worker/wrangler.jsonc
```

Changing a catalogue can take up to its cache TTL to appear. Revocation requires retiring the capability's objects and purging cached responses (browser copies already downloaded cannot be recalled). Keep private link records in owner-controlled storage.

## Checks

```sh
node --test scripts/shared-maps-worker/worker.test.mjs
npx vitest run src/pages/dev-view
npx tsc -b
npx eslint src/pages/DevView.tsx src/pages/dev-view
```

Exercise empty/import/error states, catalogue search and scope switching, actual ranged tile loads, opacity, basemap changes, source reading, legend/full-sheet switching, downloads, copy/share and browser history at desktop and phone widths. Verify the blank viewer and Worker roots never disclose a real collection. The main GitHub Pages workflow verifies/builds the app and emits a real `/dev/view/index.html` entry point; it does not publish private map data.
