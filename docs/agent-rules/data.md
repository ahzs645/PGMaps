# Agent rules: Data

> Rules for agents working on scraper-owned data under `vendor/`, the data hosts that serve `public/data`, and updating a submodule's data, moved word for word from the root `AGENTS.md` on 11 December 2026. The root `AGENTS.md` holds here too.

## Scraper-owned data

- `vendor/bcdatamapper` is the Git submodule and source of truth for scraper code, source archives, and deployable scraper snapshots.
- Treat paths copied by `scripts/sync-bcdatamapper-data.mjs` into `public/data` as generated build output. Do not force-add ignored copies of those files to the PGMaps repository.
- In particular, WARS artifacts belong only in `vendor/bcdatamapper/datascrapers/bc/wars/output`. Keep the manifest and deterministic compressed `*.gz` snapshots there; generate `public/data/wars` with `npm run data:sync-from-bcdatamapper`.
- The walkability heatmap's factor masks are committed in bcdatamapper (`datascrapers/walkability/output/heatmap/factor_masks.json`) but built by PGMaps' `npm run walkability:build-factor-masks`, which runs the worker's own rasterization (`docs/walkability-factor-masks.md`). Never commit a copy in `public/data`, and never build them from bcdatamapper's grid builder, whose factor list is a separate copy. `walkabilityFactorMasks.test.mjs` fails when a source file they were built from changes: rebuild, commit there, then move the pointer.
- Keep deployment checkout configured with recursive submodules. A build that does not initialize `vendor/bcdatamapper` cannot assemble scraper-owned data.
- `vendor/canadadatamapper` holds national (Canada-wide) scrapers under the same rules; `scripts/sync-bcdatamapper-data.mjs` copies its `canadaPathMappings` too, and the deploy cache key includes both submodule revisions. ISED cell sites land at `public/data/canada/cell-sites`. Build towers from ISED's `Site_Data_Extract_FX.zip`, never by scraping ertyu.org, whose `robots.txt` disallows automated clients.

## Data hosts

- `docs/data-hosts.md` is the contract for `src/config/data-hosts.json`, which lists the `public/data` folders served from another host. Moving a folder off Pages is one entry there; the sync script, deploy cache key and service worker follow it.
- `cciss`, `census`, `citypg`, `drought`, `forest` and `network-availability` are served by bcdatamapper's own Pages site, not this build. Their layout lives in `vendor/bcdatamapper/pages/site.json`; do not re-add their mappings to `scripts/sync-bcdatamapper-data.mjs`. A bcdatamapper data push reaches the live app without a deploy, and `scripts/check-data-hosts.mjs` warns in the deploy when the live folders differ from the pinned submodule.
- Those folders are not in `public/data` during a build or a unit run. A build script that needs one reads it through `createDataSourceResolver` (`scripts/lib/data-source-path.mjs`), and a test reads the submodule's copy. The deploy only copies what bcdatamapper commits, already built: do not add a step that builds scraper output into `public/data`.
- bcdatamapper's Pages site is 541 MB of its 1 GB limit. Publish only what the app loads: `canada-admin` (202 MB) sat there unread until it was removed, because the story reads PMTiles on R2. Check for a reference in `src` before adding a folder, and leave full-detail sources (the `BCMoH` originals, province-wide `BCFWA` files) out.
- The Prague story (`/data/story-documents/prague`, 50 MB) is its own repository, `ahzs645/pgmaps-story-prague`, checked out as `vendor/pgmaps-story-prague` and served by its own Pages site (`docs/data-hosts.md`, **The Prague story**). Change it there, then move the pointer; never copy it back into `public/data`. A data host is named after its submodule in `vendor/`, whose `pages/site.mjs` exports `readSite` and `folderFingerprints`: `dataHosts.test.ts` and `check-data-hosts.mjs` read it by that name.
- Resolve every data URL with `withBase` (`src/lib/dataUrl.ts`), directly or through `fetchJson`/`fetchBytes`. A bare `'/data/...'` handed to MapLibre, deck.gl, a worker or a link, or a URL built from `import.meta.env.BASE_URL`, always loads from this site and breaks once its folder moves.

## Updating submodule data

1. Make and validate scraper/data changes inside `vendor/bcdatamapper`.
2. Commit and push the submodule change first.
3. Update the PGMaps submodule pointer without committing duplicate generated files under `public/data`.
4. Run `npm run data:sync-from-bcdatamapper` and the relevant tests/build from PGMaps.

Do not generalize this policy to app-owned files explicitly preserved by `scripts/sync-bcdatamapper-data.mjs`, or migrate other already-tracked datasets without reviewing their ownership and deployment path.
