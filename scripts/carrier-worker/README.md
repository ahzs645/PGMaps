# Carrier coverage in production

Field and the website use the same [layer catalogue](../../src/maps/networks/carrierTiles.ts), [discovery and selection code](../../src/maps/networks/useCarrierInventory.ts) and XYZ requests. The Worker reads ranges of one PMTiles archive per layer in a **private** R2 bucket. No client needs a storage key or a full archive download. The public CRTC footprint and ISED sites remain independent.

The service is [pgmaps-coverage.ahmadjalil.com](https://pgmaps-coverage.ahmadjalil.com/catalog.json). The checked-in deployment config enables no release. It is safe to test a disabled deployment with `node scripts/carrier-worker/check.mjs https://pgmaps-coverage.ahmadjalil.com/ --disabled`. This checks an empty catalogue and denied direct requests for each provider. It does not prove a release has data.

`/catalog.json` retains the array response for older clients. `/catalog.json?details=1` also supplies capture dates from the reviewed manifests. Each client shows these dates alongside the corresponding names. Both the catalogue and direct requests require a matching completion marker and provider. Only a verified inventory is cached for one minute. Failed reads can be retried immediately.

Treat each carrier's snapshots, derived layers and Bell polygons as separate from the government data. Confirm the right to redistribute the specific products, the required credits and the release date before enabling a carrier. The Worker exposes enabled products publicly. Do not use this setup for access restricted to individual subscribers.

## Read budget

The [shared R2 budget](../../docs/r2-read-budget.md) covers the inventory, individual files and each PMTiles range. One tile can require several grants. Keep the `READ_BUDGET` binding to `pgmaps-data` when deploying an approved release. A 503 indicates unavailable data and must never be converted to a transparent tile. The offline review command reads local files and consumes no reservations.

## Prepare and test locally

Start from the repository root with the [authorized local inputs](../../README.md#optional-local-data), the root npm dependencies, Python 3.11+ and an isolated Python environment. Use only the carriers approved for the intended release. To inspect a candidate offline, omit the upload flag.

```sh
python -m pip install pmtiles==3.8.1
python scripts/carrier-worker/pack.py bell telus rogers
node --test scripts/carrier-worker/worker.test.mjs
```

The packer checks coordinates, formats and zoom coverage against the clients' catalogue. It rereads every packed tile and compares the XYZ and byte digest. It writes a new content-addressed folder under ignored `.vite/carrier-releases`. Compare the counts with the source inventory before publishing. A missing file inside a sparse layer can mean incomplete capture. Never use the absence of a tile to infer a lack of service.

To inspect an existing candidate without repacking, pass the 24-character release ID printed by the packer.

```sh
node scripts/carrier-worker/check.mjs --review "$RELEASE"
```

This reads the staged files and runs the Worker against a local read-only bucket adapter. It checks the completion marker, every release object digest, provider counts and capture dates, one tile per layer at each saved zoom and every Bell polygon file. Nothing is uploaded or served. The report separately flags layers missing from source metadata, count differences and zooms beyond the recorded request. A source manifest may describe only one run in a multi-run archive. Reconcile these differences with the source owner and confirm dates, credits and permitted products before publishing.

Use Wrangler 4 with `scripts/carrier-worker/wrangler.jsonc`. For integration tests, use a temporary local config with the printed release as `RELEASE` and a JSON array of lower-case carrier IDs as `PROVIDERS`. Put the files under their release prefix in the local R2 simulator, including `inventory.json` last. Run `wrangler dev --local --config <local-config> --config scripts/data-worker/wrangler.jsonc` with the same persistence directory. The second config supplies the local read counter. Against this service run the check below, which compares one tile at every layer and zoom and all enabled polygon files with the original files on disk.

```sh
node scripts/carrier-worker/check.mjs http://127.0.0.1:8787/ bell telus rogers
```

## Publish an approved release

1. Use a dedicated private bucket named `pgmaps-carrier-tiles`. Keep public bucket access disabled. Use bucket-scoped S3 credentials in the operator's environment and set `CLOUDFLARE_ACCOUNT_ID`. No keys belong in Expo, Vite, source control or the public site.
2. Install `boto3` in the isolated environment. Rerun the packer with the exact reviewed provider list and append `--publish-approved <reviewed-release-id>`. This rebuilds the candidate from the source files, refuses a changed ID, reads each upload back, then writes the completion marker. No client sees the new data yet.
3. Set `RELEASE` and the `PROVIDERS` array in a deployment config for the [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Deploy that config with Wrangler. Deploying the checked-in empty list disables any existing release. It uses an [R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/). Requests outside the allowlist return 404. A missing archive returns 503. Sparse coordinates return a transparent PNG or a 204 for vector tiles.
4. Run `node scripts/carrier-worker/check.mjs https://pgmaps-coverage.ahmadjalil.com/ <provider> ...` with the exact approved list. It checks each active provider, its capture date, disabled providers and tile bytes. Check the network map in a browser and on a phone. The optional staging overrides are `VITE_PGMAPS_CARRIER_TILES` and `EXPO_PUBLIC_PGMAPS_CARRIER_TILES`.
5. Publish [carrier-tiles.json](../../public/carrier-tiles.json) with the clients. Run `node scripts/carrier-worker/check.mjs --site https://pgmaps.ahmadjalil.com/ <provider> ...` with the same approved list. This starts at site discovery, compares it to the checked-in configuration, then checks the service. Use `--disabled` instead of a provider list to verify a staged site pointing at a disabled service. An HTTP 404 or HTML discovery response fails this check even if the Worker is healthy.

On both platforms, local development first looks for a local catalogue unless a staging override is set. Empty or unreachable local catalogues fall back to site discovery. A missing discovery file (HTTP 404) or a site response of `{"service":null}` leaves only the public coverage and site data. A service failure offers a retry. Older sites using `/__dev_network_data/` need the client changes as well as the discovery file. Never expose that development directory in production. Clients with discovery support pick it up when they open the network map. Existing app binaries released before discovery support require an app update first.

To roll back, restore the previous approved release and allowlist on a Worker that still enforces the read budget. To withdraw a carrier, remove it from the Worker allowlist. Setting the site's service to `null` disables client discovery only. Catalogue responses can be cached for a minute and tiles for five minutes. Previously delivered data may remain on clients.
