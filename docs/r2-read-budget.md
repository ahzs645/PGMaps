# PGMaps R2 read budget

**Accepted 30 December 2026.** The PGMaps maintainer owns delivery. The Cloudflare account owner owns billing, verified email and threshold changes. Keep this policy, the Worker configs and the checks in the same change. Client guidance lives with [web](../README.md#map-data-delivery), [Field](../apps/mobile/README.md#map-data-delivery) and [desktop](../apps/desktop/README.md#map-data-delivery).

## Decision and scope

Keep `https://data.map.ahmad.sh/`. Field validates this exact prefix. Preserve the web and native clients' single byte ranges. During 30 November through 29 December 2026 the four PGMaps buckets recorded 24,398 Class B operations. The ceiling is about 41 times that volume. All 6,142 observed partial responses were PMTiles. That sample crossed two billing periods and included administrative operations.

```text
data.map.ahmad.sh → WAF → pgmaps-data → fresh cache hit → serve
                              │ miss
pgmaps-shared-maps ───────────┤
pgmaps-carrier-tiles ─────────┘
                              ↓
                  ReadBudget named pgmaps
                    ├─ grant → one private R2 operation
                    └─ exhausted or unavailable → 503
```

| Shared reservations             | Action                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 500,000                         | Email the verified billing contact. Check usage growth, cache misses and recent releases.                   |
| 800,000                         | Email again. Investigate immediately, pause bulk downloads and narrow abusive traffic at the edge.          |
| 1,000,000                       | Grant the last read. Deny further origin reads with `503`, `Cache-Control: no-store` and `Retry-After: 60`. |
| 18th of each month at 00:00 UTC | First reservation creates the new cycle. No reset job or manual deletion.                                   |

The renewal day follows the account's observed billing date and [Cloudflare's UTC billing policy](https://developers.cloudflare.com/billing/understand/billing-policy/). Reconfirm it after any subscription change. The first cycle alone starts with 14,000 reserved for usage before cutover. Analytics showed 13,033 object GETs and HEADs between 18 December and 30 December at 22:02 UTC. The difference allows for reporting delay and migration traffic.

- [Public data](../scripts/data-worker/gateway.mjs) uses the private `maps` binding. The two phase 1 WAF rules allow only GET, HEAD or OPTIONS under `/bc/`, `/canada/`, `/canue/`, `/census/`, `/climate/` and `/environmental-burden/`. Add new prefixes to both WAF and Worker before publishing. Keep a single fail-closed zone route `data.map.ahmad.sh/*`. **Keep the R2 custom domain connected but disabled** so DNS and TLS stay in place. Keep `r2.dev` off on all four buckets and the data Worker's preview and workers.dev endpoints off.
- [Shared maps](shared-map-viewer.md) keeps its existing Worker URL, capability checks and private `pgmaps-shared-maps` bucket. Authorised upload PUTs do not spend reads. [Carrier coverage](../scripts/carrier-worker/README.md) uses `pgmaps-carrier-tiles`. Each inventory fetch, manifest, archive directory or tile range needs its own grant. Keep the reviewed release and provider list intact on redeploy.
- The fourth bucket, `pgmaps-private-data`, is private storage with no app delivery binding. Any future reader must use the same gate. Authenticated administrative and publishing tools, backups, writes, storage, other apps, Workers, Durable Objects and email can incur charges separately. Keep the phase 1 account usage alerts ($1 and $5) and the 40 GB storage monitor. Its SQL uses a fixed list of ten buckets. Update the list after any bucket addition, removal or rename. **This ceiling cannot cap the Cloudflare bill.**

## How enforcement works

All three Workers use [the same gate](../scripts/data-worker/gate.mjs), class `ReadBudget` in `pgmaps-data`, object name `pgmaps`. [SQLite](../scripts/data-worker/budget.mjs) atomically reserves one slot before each origin GET or HEAD, including misses, conditional reads and failed attempts. A validated If-Range request can spend two slots. Cached grants would allow overshoot. The gate only remembers confirmed denials for up to 60 seconds or until reset, whichever comes first. A missing binding, timeout or invalid reply fails closed. No public reset, status or override endpoint exists.

The data Worker caches exact ranges and whole objects separately, including the query string. A cold range reads only the requested bytes. [Cloudflare's Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) rejects 206 writes, so the Worker stores each slice internally as 200 and returns 206 with its original byte boundaries. It limits cache entries to 8 MiB, restores the original browser policy and enforces its own expiry. Missing freshness metadata defaults to 60 seconds at the edge. Validators and explicit revalidation bypass that cache. Inspect `X-PGMaps-Cache` and `X-PGMaps-Delivery`. A warm slice can still work during a cutoff. Another slice, a different location or an expired entry may fail. See [Cloudflare range handling](https://developers.cloudflare.com/workers/cache/configuration/#range-requests).

## On an alert or 503

1. Open Cloudflare → Workers & Pages → Durable Objects → `pgmaps-data_ReadBudget` → object `pgmaps` → SQL storage. Use these read-only queries. The latest row is the last active cycle. An absent current cycle means no grants yet.

   ```sql
   SELECT start, reads, 1000000 - reads AS remaining FROM cycles ORDER BY start DESC LIMIT 3;
   SELECT start, threshold FROM pending ORDER BY start, threshold;
   ```

2. Compare the slope to days remaining. Check R2 operations by bucket, Worker errors, data-host status codes, cache hits and WAF events. Review new releases, repeated 404s, unique query strings and bulk download jobs. Keep capability URLs, upload tokens and email addresses out of logs and tickets. Avoid challenges on app traffic.
3. If reads are below the limit, check the shared namespace binding, Worker deployment and SQL availability. A failed counter also returns 503. If full, keep the gate in place and serve existing cache entries until renewal. Communicate affected layers and the reset time. Never clear the counter or re-enable public R2 to recover.
4. The two warning thresholds enqueue durable jobs. An [alarm](https://developers.cloudflare.com/durable-objects/api/alarms/) sends through `EMAIL` to the `ALERT_TO` Worker secret. Failed jobs stay in `pending` and retry after 15 minutes. Delivery is at least once and a retry can duplicate a message. A cleared row indicates provider acceptance. Verify inbox receipt separately. For stuck jobs check the verified destination, sender domain and [email binding](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/). Rotate the address with `npx wrangler secret put ALERT_TO -c scripts/data-worker/wrangler.jsonc`. Never put it in Git.
5. After an incident, record UTC times, cause, usage, response and verification. Update the tests and these instructions if the response changes.

## Change, test and roll back

From the repository root with Node 22.13+ and installed dependencies, run the offline suite. It exercises both warnings with a fake mailer, alarm retries, the last five grants under contention, rollover, the cache and all three gates.

```sh
node --test scripts/{data,shared-maps,carrier}-worker/worker.test.mjs
```

Use the correct Cloudflare account. Review live versions, routes, email verification, secret names and carrier configuration. Dry-run each changed config with `npx wrangler deploy --dry-run -c scripts/data-worker/wrangler.jsonc` or the corresponding peer path. On a new installation first create the data Worker without routes, configure the verified destination secret and verify the namespace. Test one catalog and one archive before routing the full host. On updates deploy the budget owner first, keeping RPC compatibility. Deploy peers only when needed. The checked-in carrier config has **no active release**. Never replace an enabled release with empty values unintentionally.

```sh
npx wrangler deploy -c scripts/data-worker/wrangler.jsonc
npx wrangler deploy -c scripts/shared-maps-worker/wrangler.jsonc
# Only for a deliberately disabled carrier deployment
npx wrangler deploy -c scripts/carrier-worker/wrangler.jsonc
```

Verify the identical namespace ID across the three bindings, fail-open disabled on the route, public bucket access disabled and TLS active. Run live checks only with budget available. They spend real reads. Verify one cold range and its matching warm hit from the same edge. The live script compares bytes, ETag, total size, 206, 304, 416, CORS and rejected paths. It uses PGMaps’ PMTiles reader to load metadata and an actual tile from each of the Canada, ParcelMap and census archives. Exercise shared-map health and a synthetic missing collection without sharing a private link. For an enabled carrier release follow its own checklist.

```sh
node scripts/data-worker/check.mjs
node scripts/carrier-worker/check.mjs https://pgmaps-coverage.ahmadjalil.com/ --disabled
PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test -- liveMaps
# With the local Vite dev server running
npm run test:field-pages
# On the development MacBook
~/.local/bin/pgmaps-ios verify
```

For a regression, roll back only to a known-good **budget-aware** version in Workers & Pages → Deployments. Recheck bindings and repeat the probes. A code rollback does not restore routes, DNS or SQL state. Preserve the migration, namespace, object name, current cycle and pending jobs. If no compatible version exists, repair forward while leaving the gate closed. Never roll a peer back to direct reads. For stale data check the publisher's object metadata and version identifiers before replacing data. Prefer versioned URLs for immutable archives.

The structure follows the [AWS guidance on recording architecture decisions](https://docs.aws.amazon.com/prescriptive-guidance/latest/architectural-decision-records/best-practices.html) and [Google SRE guidance on operational response](https://sre.google/sre-book/being-on-call/). Keep one decision and recovery procedure here. Keep each client's checks and user impact beside its code.
