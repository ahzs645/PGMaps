# Making a ground read fast on a block of many parts

Research for the block planner's *On this ground* (`docs/forestry-ground-instruments.md`), 28 November 2026, following the back-test of 27 November 2026 (finding c8: case 9, a block of fourteen parts, took 163 s, 338 requests and 149 MB). Blocks are named by back-test case number only; their ids and shapes are kept outside the repository.

## Short answer

- **Bytes were already fixed; time was not.** Since the back-test, the pine gate asks only its field and each part leaves out the records earlier parts gave. On current main (57e33a4d) case 9 read 6.2 MB, but still took 131 s and 353 requests.
- **The time was request count against a few slow layers.** Four layers take about 2–3 s a request whatever the shape: parks, forest development units, TFLs and the visual landscape inventory. Each was asked once a part, 14 times.
- **One MULTIPOLYGON a layer fixes it.** On case 9, DataBC answered `INTERSECTS(geom, MULTIPOLYGON(all parts))` in 1–5 s per layer, with exactly the records the parts gave one by one. An OR of fourteen `INTERSECTS` was barely faster than asking part by part, and timed out (504) on the visual inventory.
- **Built:** parts read together as one MULTIPOLYGON a layer, and layers read four at a time. Case 9 now takes 17 s and 33 requests; single-part blocks take 6–9 s instead of 16–23 s. All six cases measured gave deep-equal reads on live data before and after.
- **A local copy of the layers: no.** After this change, the slowest read on every case is a layer that changes daily (forest development units) or the precedent's RESULTS joins and overlay work. A copy of the rarely-changing layers, read by range requests from bcdatamapper's Pages site, would save at most 0.5–1.6 s a block, and nothing at a realistic 0.6 s a lookup. It would also cost up to about 0.5 GB of the site's remaining 459 MB for the visual inventory alone, and a dated copy of law-bearing layers. Recommend against.

## 1. Measured on current main

Ground part of the back-test harness (`readGroundInstruments`, every request logged), run from this worktree on 28 November 2026. Wall time is the whole read, precedent included.

| Case | Parts | Before: s | Requests | MB | After: s | Requests | MB | Read |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 9 | 14 | 131.5 | 353 | 6.2 | 16.7 | 33 | 6.2 | identical |
| 10 | 3 | 40.5 | 89 | 12.8 | 12.1 | 35 | 12.8 | identical |
| 15 | 3 | 26.9 | 82 | 4.8 | 11.8 | 35 | 4.8 | identical |
| 4 | 2 | 23.3 | 56 | 4.8 | 6.5 | 32 | 4.8 | identical |
| 1 | 1 | 18.8 | 32 | 6.5 | 6.2 | 32 | 6.5 | identical |
| 6 | 1 | 15.6 | 32 | 7.8 | 8.6 | 32 | 7.8 | identical |

"Identical" means the `GroundRead` objects are deep-equal: every instrument, feature, area, sliver, context layer and precedent row. The back-test's own figures for case 9 (27 November) were 163 s, 338 requests and 149 MB.

Case 9, the layers that dominated (seconds summed over requests; after, four run at once):

| Layer | Requests before | s before | Requests after | s after | MB |
| --- | --- | --- | --- | --- | --- |
| Parks and protected areas (`TA_PARK_ECORES_PA_SVW`) | 14 | 38.3 | 1 | 6.1 | 0.00 |
| Forest development units (`FSP_FDU_POLY_SPG`) | 14 | 32.1 | 1 | 11.3 | 3.61 |
| TFLs, by hull (`FADM_TFL_ALL_SP`) | 14 | 12.7 | 2 | 4.7 | 0.00 |
| Visual landscape inventory | 14 | 12.2 | 1 | 1.7 | 0.03 |
| Legal planning objectives | 14 | 5.6 | 1 | 1.0 | 1.01 |
| VRI, pine-leading | 14 | 5.0 | 1 | 0.5 | 0.02 |
| The other 20 layers | about 14 each | about 1 each | 1 each | 0.1–0.5 each | small |

Parks answer in 2–4 s even when nothing is there: the cost is DataBC's, per request, not the shape's or the bytes'. The same holds for TFLs and the inventory.

### Ways of asking, tried on case 9

Each layer was asked four ways (record keys compared, never kept):

| Layer | Part by part, one after another | Part by part, 4 at once | OR of 14 `INTERSECTS` | One `MULTIPOLYGON` |
| --- | --- | --- | --- | --- |
| Parks | 45.8 s | 11.6 s | 41.9 s | 3.9 s |
| Development units | 64.3 s (228 MB without the exclusion) | 26.9 s | 35.6 s | 5.0 s |
| TFLs (hulls) | 14.5 s | 3.9 s | 12.1 s | 1.0 s |
| Visual inventory | 31.7 s | — | 504 after 300 s | 2.4 s |
| Ungulate winter range | 3.2 s | — | — | 0.3 s |

Every MULTIPOLYGON returned the same record set as the parts one by one. One of 5,470 vertices (a 110 kB filter, case 9's rings densified eightfold) was answered in 0.4–3.6 s with the same records. The OR form is how GeoServer passes several spatial tests to Oracle, which appears not to use the spatial index for them; a MULTIPOLYGON is one spatial test.

Reading layers four at a time without the MULTIPOLYGON would have taken case 9 to about 49 s: concurrency alone does not answer a block of many parts.

## 2. What was built

- **Parts together** (`partGroups`, `ringsFilter`, `src/lib/forestry/wfsReads.ts`; `GROUND_PART_GROUPING` in `groundLayerRead.ts`).
  - Each layer and each gate is asked with the footprint's rings as one MULTIPOLYGON.
  - A ring goes in a read of its own when, as printed to five decimals, it meets, touches or lies inside another: a hull over an interlocking part, or two parts sharing an edge. So every MULTIPOLYGON sent is valid.
  - A read sends at most `MAX_READ_VERTICES` (5,000).
  - Asking a group is asking each of its rings, so the record set is the same. A footprint of one part sends exactly the POLYGON filter it always did.
- **Falling back.** A grouped read that DataBC does not answer, or that comes back past the layer's cap, is asked again part by part. When nothing is truncated the records are the same either way; past the cap, which records are kept depends on how the parts were put together, so the part-by-part read decides, as before. A failure is still *Not read* when the per-part read fails too.
- **Four layers at once** (`GROUND_READ_CONCURRENCY`, `inLanes`, `groundRead.ts`). Results are measured in the catalogue's order. A cancel aborts every read in flight.
- **Order that does not depend on reading** (`byLayerKey`). The lists measured from a layer (near lines and points, area features) end their sort on the layer's key, numbers by value and text by code point, as DataBC sorts them. Read part by part, records came part after part; read together, in key order. Tied near points (four water licences each one inside, one near) were the only lists that showed the difference. For a one-part block the order is the same as before.
- **Proof.** `groundReadParts.test.ts` runs `readGroundInstruments` against a stand-in for DataBC that answers each request from fixed records by the rings in its filter. A five-part footprint (an L, a part in its notch touching it, three in a row) is read the old way (`PER_PART`, one layer at a time) and the new way, and the two reads are pinned deep-equal. The test covers:
  - every catalogue layer, with records over one part, several parts and none;
  - the pine gate;
  - tied near points whose keys run against the parts' order (the test fails without `byLayerKey`);
  - a line layer;
  - precedent;
  - a layer past its cap, which falls back to part by part;
  - a grouped read refused with 504, which also falls back.
  Records carry a holder's name, and the test checks none survives. `wfsReads.test.ts` pins the grouping rules.
- **Progress.** The panel's stage now says how many layers have been read ("Reading parks… (12 of 26 layers read)").

Not changed:
- The precedent reads: openings are already one request per grown part (the 5 km growth joins a block's parts). Its 1–5 s is mostly local overlap work (openings by instrument region), not requests.
- The other readers built on `readAcrossParts`: tenure records, mapped crossings, grazing evidence, old forest. They keep per-part reads by default; `readAcrossParts` takes the grouping as an option when one of them needs it.

## 3. Our own copy of the layers

The owner asked whether a local copy of the layers would make reads faster. It was measured and judged, not built.

### Which layers change how often

From the DataBC catalogue (`resource_update_cycle`, `record_last_modified`, read 28 November 2026) and each layer's own date fields:

"Cycle" is the catalogue's stated update cycle; "Catalogue record" is when its record last changed; "Newest record date" is the latest past date in any of the layer's own date fields, province-wide (blank where the layer has none). "Copy?" is the judgement used below.

| Layer | Cycle | Catalogue record | Newest record date | Copy? |
| --- | --- | --- | --- | --- |
| Parks and protected areas | daily | 2026-11-28 | established 2024-06-20 | Stable, but published daily |
| TFLs | as needed, continual | 2026-11-27 | — | Stable, but published continually |
| Timber supply areas (pine gate) | as needed, weekly | 2026-04-17 | — | Stable |
| Landscape units | as needed | 2025-12-10 | — | Stable |
| BEC | as needed, irregular | 2026-07-09 | — | Stable |
| Legal planning objectives (orders) | as needed, continual | 2026-04-10 | legalised 2026-01-15 | Stable, law-bearing |
| Legal OGMAs | as needed | 2026-11-27 | amended 2025-06-05; GIS change 2026-10-28 | Stable, law-bearing |
| Non-legal OGMAs | as needed | 2026-11-27 | amended 2025-05-07; GIS change 2026-08-05 | Stable |
| Ungulate winter range | as needed, daily | 2026-09-01 | notice 2026-08-13 | Stable, law-bearing |
| Wildlife habitat areas | as needed, daily | 2026-02-26 | notice 2025-07-10 | Stable, law-bearing |
| Fisheries-sensitive watersheds | as needed, daily | 2025-05-12 | | Stable, law-bearing |
| Federal critical habitat | as needed | 2026-06-22 | edited 2026-05-14 | Stable |
| Community watersheds | as needed | 2026-11-18 | created 2009-02-02 | Stable |
| ALR | as needed, quarterly | 2026-11-27 | — | Changes by Commission decision |
| Visual landscape inventory | as needed, irregular | 2026-01-30 | updated 2020-03-13 | Stable |
| Indian reserves | as needed, monthly | 2026-11-20 | — | Stable |
| Treaty lands | as needed | 2026-01-30 | | Stable |
| VRI (pine-leading stands) | annually | 2026-05-27 | | Annual, but 1.2 million stands in three districts |
| Crown tenures (Tantalis) | as needed, daily | 2026-11-28 | expiry 2026-10-26 | Changes daily |
| Range tenures | as needed, daily | 2026-11-27 | tenure change 2026-11-26 | Changes daily |
| Private parcels (ParcelMap BC) | weekly | 2026-11-23 | updated 2026-11-20 | Changes weekly |
| Mineral tenures | as needed, daily | 2026-11-28 | updated 2026-11-27 | Changes daily |
| Water licences | as needed, daily | 2026-09-10 | status 2026-11-26 | Changes daily |
| Managed licences (woodlots, community forests) | as needed, daily | 2026-11-28 | retired 2026-11-25 | Changes daily |
| Recreation sites and trails | as needed, daily | 2026-11-26 | retired 2026-11-25 | Changes daily |
| FSP development units and identified areas | as needed | 2026-11-28 | | Changes as plans are amended |
| Special purpose areas | daily | 2026-04-21 | | Published daily |
| RESULTS openings | as needed, daily | 2026-11-28 | | Changes daily |
| Forest tenure cut blocks | as needed, daily | 2026-11-28 | | Changes daily |
| Harvesting authorities (tenure records) | as needed, daily | 2026-11-28 | | Changes daily |
| ALR applications | irregular | 2026-11-27 | | Changes with each application |

Even the stable layers are republished on a daily or continual cycle, and several were edited in the last month. "Stable" means their boundaries change by a decision (an order, a legalisation, an amendment) a few times a year in these districts, not that they are frozen.

### Size for the three districts

Counts are records meeting each district's boundary (DataBC's `ADM_NR_DISTRICTS_SPG`, simplified to about 1 km for the request, so a slight overcount). Bytes per record are from a sample of 50 records in DPG as GeoJSON with the reader's fields and geometry. FlatGeobuf would be roughly 0.6–0.8 times that size, uncompressed, since range requests are not compressed.

Samples were the first 50 records by key, so bytes per record are rough: a layer of a few huge polygons (TFLs, TSAs, development units) varies by an order of magnitude record to record.

| Layer | Records DPG / DMK / DVA | kB a record (GeoJSON) | Three districts, GeoJSON |
| --- | --- | --- | --- |
| Visual landscape inventory | 2,511 / 1,011 / 2,609 | 84 | about 516 MB |
| Non-legal OGMAs | 11,469 / 17 / 0 | 5.7 | 65 MB |
| BEC | 720 / 1,391 / 728 | 21 | 60 MB |
| Landscape units | 114 / 111 / 107 | 180 | 60 MB |
| Timber supply areas | 10 / 6 / 11 | 2,012 | 54 MB |
| Federal critical habitat | 2,562 / 279 / 67 | 16 | 45 MB |
| Legal planning objectives | 1,656 / 134 / 1,596 | 5.6 | 19 MB |
| Parks and protected areas | 52 / 33 / 36 | 71 | 8.5 MB |
| Legal OGMAs | 682 / 194 / 16 | 6.8 | 6.0 MB |
| Wildlife habitat areas | 13 / 62 / 55 | 38 | 5.0 MB |
| TFLs | 4 / 1 / 0 | 787 | 3.9 MB |
| ALR | 104 / 6 / 64 | 17 | 2.9 MB |
| Fisheries-sensitive watersheds | 143 / 2 / 35 | 14 | 2.5 MB |
| Indian reserves | 25 / 17 / 109 | 10 | 1.5 MB |
| Community watersheds | 5 / 0 / 0 | 15 | 0.1 MB |
| Ungulate winter range | 246 / 2,125 / 559 | not sampled (DataBC timed out) | |
| VRI | 342,883 / 452,922 / 416,746 | not sampled (DataBC timed out) | several GB |

For comparison, the layers that change daily are as large or larger: development units about 272 MB, RESULTS openings 182 MB, cut blocks 205 MB, harvesting authorities about 960 MB, Crown tenures 105 MB and private parcels 60 MB for the three districts.

The stable layers the ground read uses, without the visual inventory and the VRI, come to about 160 MB of GeoJSON for three districts (about 110 MB as FlatGeobuf), plus the winter ranges. Adding TSAs, landscape units and BEC, which other planner reads use, brings it to about 335 MB.

### What it would save

The six cases' after-change logs were replayed through the four-lane schedule, with the rarely-changing layers replaced by a lookup from a copy. The replay reproduces the measured layer time within 1.1 s. The copied layers are parks, TFLs, legal objectives, legal and non-legal OGMAs, UWR, WHA, critical habitat, community and fisheries-sensitive watersheds, the ALR, the visual inventory, special purpose areas, treaty lands and reserves.

A FlatGeobuf lookup on bcdatamapper's Pages site needs two to four range requests: header, index, then features. Each was measured at 0.20 s from here (five 16 kB range reads of a file on the site; `accept-ranges: bytes`, CORS open).

| Case | Now, s | Copy at 0.3 s a lookup | Copy at 0.6 s a lookup | Every layer copied (0.3 s), for scale |
| --- | --- | --- | --- | --- |
| 1 | 5.3 | 4.8 | 5.6 | 3.3 |
| 4 | 6.0 | 5.4 | 6.2 | 3.2 |
| 6 | 7.6 | 7.1 | 8.0 | 4.0 |
| 9 | 15.9 | 14.4 | 15.1 | 4.0 |
| 10 | 11.1 | 10.1 | 11.0 | 7.3 |
| 15 | 11.4 | 10.8 | 11.6 | 4.8 |

The slowest read left is the forest development units (3–11 s, 1–5 MB), a layer that changes as plans are amended, then precedent. Copying the slow but stable layers (parks, TFLs, the inventory) only moves them off a path the development units already set. Even copying every layer, including those that change daily, which currency rules out, would save 2–12 s a block.

### Cost and currency

- **Space.** bcdatamapper's Pages site uses 541 MB of its 1 GB limit (`docs/agent-rules/data.md`, **Data hosts**).
  - The visual inventory alone is about 0.5 GB for three districts as GeoJSON: its polygons are detailed. That is more than the site has left, and the site has a policy of publishing only what the app loads.
  - The other stable layers the ground read uses come to about 160 MB of GeoJSON for three districts, about 110 MB as FlatGeobuf, before the winter ranges.
  - Province-wide is several times that. PMTiles would be smaller but generalised, and the ground read measures areas on the source geometry, so tiles cannot answer it.
- **Currency.**
  - Most "rarely-changing" layers are still published `asNeeded`, `daily` or `continual`, and several changed within weeks: the legal OGMAs' GIS on 28 October, a winter range notice on 13 August, parks and TFLs republished on 27–28 November.
  - A legal OGMA, a UWR or a TFL boundary change is law the read must reflect on the day.
  - A copy would have to state its date on every instrument it answers, be refreshed at least as often as the source's own cycle, and never answer for a layer that changes daily: tenures, range, mineral, water, managed licences, recreation, FSPs, RESULTS and cut blocks. That leaves the slowest of those to DataBC anyway.
- **Risk.** A copy is a second source of truth beside the catalogue's layer definitions: fields, filters, keys. It is also a second pipeline in bcdatamapper to keep in step with them.

### Recommendation

Do not build a local copy for speed. The live read is now 6–17 s on the measured blocks, set by layers a copy may not answer for, and a copy would save under 2 s while costing space the Pages site does not have and a currency guarantee the read now gets for free.

Revisit only:
- if DataBC becomes unavailable often enough that a dated fallback is worth its caveats (as *Keep inventory copies* does on the visual quality page);
- if a single stable layer becomes the slowest read (not the case on any block measured).

## Not built

- **The development units' geometry.** It is the slowest read left: 1–5 MB of large polygons for a few records. WFS cannot clip on the server. A two-step read (ids first, then only the units that pass `layerCql`) would not cut bytes, since the filter is already in the request.
- **Grouping in the other readers.** Tenure records, mapped crossings, grazing evidence and the old forest reads still ask part by part. Each would need its own equivalence check before switching.
- **Running precedent's joins at once.** They are under a second in total; its time is local overlap work.
