# BCTS canopy height processing on PAVICS, 15 December 2026

The province-wide queue runs in `writable-workspace/bcts-bc-chm-2026-12-15/` on PAVICS.
Use `BCTS-CHM.ipynb` there to inspect results. The controller runs separately from the notebook.
The [source mirror and test guide](../../scripts/lidar/speed/pavics/README.md) include the
controller, Rust build inputs and comparisons. Keep the queue, licensed boundaries, receipts,
per-tile validation files and rasters in the private workspace.

See the [18–19 December exception review](lidar-pavics-recovery-2026-12-18.md)
for the verified Stuart–Nechako results and the 14 empty areas. Both
Academus and Muldoe have verified recoveries in a separate workspace.
The main queue retains the original failures.

The active `budget-gavfs334` release uses
[the lower CPU limit and tested Rust settings](#dense-rust-parsing-and-canopy-trial) alongside
[resumable downloads and smaller Rust batches](#interrupted-downloads-and-rust-batch-size)
with a [24-tile window and early downloads](#prefetch-worker-layouts-and-rust-16-december-utc).
It retains the 36 corrected download URLs from `links-pgsyryan`, six
simultaneous downloads, grid order and ten single-thread workers with
automatic throttling. The [85-tile comparison](#six-versus-ten-downloads-on-85-dense-tiles)
measured both transfer limits. The [59-tile comparison](#results-on-59-dense-tiles)
covers exact coordinate tables, direct return loading and uncompressed
temporary mosaics. See the [deployed manifest](../../scripts/lidar/speed/pavics/engine.json)
and [raw LiDAR cleanup](#download-urls-and-raw-lidar-cleanup).
The [40, 48 and 56 thread comparison](#testing-48-and-56-threads) measured
the effect of sharing physical cores between workers. Those historical
tests exceed the current budget and should stay off shared PAVICS.

## Current production settings

The release uses the following settings together. The measurements come
from different file sets and worker limits. The [32-tile replay](#worker-replay-and-queue-order)
measures the latest change to the worker layout.
The percentages in this table cannot be added together.

| Stage | Enabled in production | Evidence |
| --- | --- | --- |
| CPU and scheduling | Ten shared single-thread workers, ten logical CPUs total, rolling account check and host throttling. Keep grid order and one mosaic at a time. | [CPU budget](#shared-cpu-limit) and [tile order](#scheduling-results-and-deployment) |
| Downloads | Six HTTPS requests across both areas, URL space encoding, retry on resets, validated byte-range recovery with a strong ETag | [36 repaired URLs](#download-urls-and-raw-lidar-cleanup), [transfer limit](#six-versus-ten-downloads-on-85-dense-tiles) and [interrupted transfers](#comparison-on-100-dense-tiles) |
| Prefetch | Up to 24 tiles per area, 30 GB buffer guard, four-minute handoff target. Two decodes can share the existing workers during assembly. | [10.8% less time through readback](#confirmation-and-calibration) |
| LAZ reader | Batched decoding, packed returns, efficient border writes and two million points per read batch | [46-file comparison](#transfer-and-reader-results) and [8.1% less time with smaller batches](#rust-profile) |
| Coordinates and returns | Cache exact UTM terms, use guarded projection for eligible centimetre rounding and reload temporary columns directly from disk | [Exact tables and direct reads](#results-on-59-dense-tiles) and [rounding fallback](#centimetre-projection-filter) |
| Terrain and heights | Skip redundant configuration lookups and avoid terrain interpolation when the return cannot raise the canopy maximum | [Earlier Rust upgrade](#first-production-upgrade) and [canopy bounds](#canopy-maximum) |
| Outputs | Keep both bands per tile. Assemble only canopy in windows, use uncompressed staging, then write and verify the final LERC_DEFLATE GeoTIFF. Remove temporary raw files after successful decoding. | [Canopy assembly](#validation-before-the-first-restart), [temporary compression](#results-on-59-dense-tiles) and [cleanup](#download-urls-and-raw-lidar-cleanup) |

The benchmark code also records alternatives that stayed off. Dense-first
ordering, extra downloads, split S3 requests, in-memory returns, fused
LAZ handling and skipping terrain edges did not consistently improve the
tested workload. Earlier 12 × 3 and 40–56 thread layouts exceed the new
shared-host budget. The production launcher uses the CPU build.

## Worker replay and queue order

The 16 December replay compared the archived final block from
`points-ItPbah3t` with `budget-gavfs334`. Both runs used the same
binary, Rust flags, eight original CPUs and 32 cached inputs for
Fisher Creek and Mud Lake, totalling 27.59 GB and 4.18 billion retained returns.
The new layout used two more CPUs inside the same ten-CPU ceiling.
It kept six shared download slots, one mosaic at a time and the same
tile order. [Aggregate measurements](../../scripts/lidar/speed/pavics/benchmark/budget/budget-results.json)
and the [replay procedure](../../scripts/lidar/speed/pavics/README.md#reproduce-the-constrained-worker-comparison)
record the comparison.

| Shared Rust layout | Through last tile | Including mosaic readback | Tiles/hour | Mean / peak estimated cores | Peak sampled job memory |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 workers × 4 threads | 968.838 s | 980.358 s | 117.5 | 5.62 / 6.70 | 8.1 GiB |
| 10 workers × 1 thread | 562.627 s | 574.636 s | 200.5 | 9.05 / 9.98 | 22.6 GiB |

This run took **41.4% less time** through verification, equivalent to
**70.6% more tiles per hour**. SHA-256 matched for packed returns,
border files, bare-earth and canopy arrays, all tile products and
both final mosaics. The replay excludes downloads and comparison
hashing. These were separate runs on a shared host with average host
utilization of 64.74% and 64.45%. The new sampler includes reaped
children, so the two rolling CPU estimates differ in accounting too.
The production affinity ceiling remains ten logical CPUs.

The controller stopped after Kaslo and verified 285 area records
covering 8,814 tile entries. That brought usable coverage to **319
of 433 IDs** (48 earlier and 271 new). Another 14 had no cells inside,
one is deferred for FAIB and MULDOE still needs a footprint review.
The 98 pending areas account for 21,242 entries, including the
Stuart - Nechako group. The checkpoint also retained ten valid
receipts from MULDOE. The 32 verified raw trial files were removed
after comparison.

**Stuart - Nechako runs first.** The TSN business area covers DJA and DVA.
At this switch 12 IDs already had verified CHMs. The remaining 16 eligible
IDs need 3,328 planned tile entries, starting with Barlow/Pitka, Ta-Da-Chun
and Crystal. Sawtooth has no listed point cloud. The first pass and one
retry pass run before other areas, preserving order within each group.
Applying the [header sampling method](#remaining-work-at-the-16-december-checkpoint)
to these 16 plans alone gave 91 samples and weighted estimates of
247 billion points and 1.44 TB. These describe the input volume and
exclude any benefit from reuse. A persistent failure remains visible.
Check `priority_pending_ids` and `issues` together in `summary.json`.

For planning, scaling the 574.636 seconds by the estimated point
count gives 9.4 hours of computation for TSN. Scaling only by tile count
gives 16.6 hours. The previous 90% point and 10% tile assumption gives
10.1 hours with cached inputs. At the earlier transfer rate of about
76 MB/s, downloading 1.44 TB takes another 5.3 hours, some of which
can overlap processing. Allow roughly **12–18 hours for TSN** including
larger mosaics and varying shared-host load. Applying the same calculation
to the earlier provincial backlog sample gives about 71 compute hours
and 39 transfer hours, or **roughly 4–6 days in total** with partial
overlap and overhead. These projections assume continuous operation,
use a single cached replay and exclude time to resolve bad source data.
Recheck after several large areas.

**Published FAIB products.** The 16 December
[FAIB index](https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip)
had 20,344 completed rows with source files and archive URLs. During
Kaslo processing the audit matched all planned files in one of 101
unfinished areas. Landslide had matching acquisitions for all 95 interior
and three buffer sheets. ZIP directory range requests confirmed a nonempty
canopy GeoTIFF entry for each. These checks establish catalogue availability.
They do not test raster pixels or establish equivalence to PGMaps CHMs.
The queue marks this ID `deferred_faib` without changing any product,
queue or plan file. Create `INCLUDE_FAIB` at the workspace root before a
controlled restart to process deferred areas. The 18 partially matching
areas had 1,962 of 3,907 planned entries listed. They retain their full
plans, including Baptiste in TSN.

**No cells inside.** All 14 records passed the plan and output hash
checks and accounted for all 37 planned tile receipts. Thirteen had
no valid canopy cells even with the 100 m output buffer. West Cracroft
had 501 cells in the buffer alone. These records stay out of the queue
after verification and do not count as usable CHMs.

## Remaining work at the 16 December checkpoint

**Before the worker replay, 318 of 433 areas had a CHM.** This includes 270 new results and 48
areas covered by earlier mosaics. Another 14 had no valid cells inside
the boundary. The remaining 101 comprised 100 queued areas and MULDOE,
which [needs source review](#interrupted-downloads-and-rust-batch-size).
Checked area records covered 8,721 of 30,209 planned tile entries.
Subtracting nine saved MULDOE receipts leaves 21,479 entries to plan for.
A sheet used by two areas can require different neighbours, so this
estimate counts entries rather than distinct filenames.

The [header sample](../../scripts/lidar/speed/pavics/benchmark/points/sample_backlog.py)
used seed 20261216. In queue order, split each unfinished area into
`ceil(entries / 40)` consecutive groups of nearly equal size. Choose
one file per group, request only bytes 0–374 and weight the LAS point
count and compressed object size by the number of entries in that group.
All 589 requests succeeded across 101 areas. The sample suggests
**10.66 TB** and **1.75 trillion source points**. The 496 MB average
is well below the 905 MB in the 96-tile comparison under the new limit.

| Projection from the optimized runs | Time |
| --- | ---: |
| Same rate per tile, 96 in 3,392.643 seconds, or 101.9 per hour | 210.9 hours |
| Same rate per compressed byte, 86.89 GB in the timed sample | 115.6 hours |
| Same rate per point, 13.99 billion retained returns in the sample | 118.1 hours |

These are cached-input scenarios. Raw header counts include points the
reader may discard. For planning, assign 10% of processing time to fixed
work per tile and scale 90% by point count, giving about 127 hours.
This is a planning assumption based on earlier receipts. The
[100-tile transfer control](#comparison-on-100-dense-tiles) suggests about
39 hours of downloads, much of which can overlap computation.
Allowing for incomplete overlap, retries, large mosaics and variation
in shared-host load gave **roughly 6–8 days** of continuous operation
from the previous restart. Long pauses and new source errors would extend the estimate.
MULDOE may still need a corrected source. Recheck after several large
areas using new receipts and elapsed wall time from this release only.

## Check progress or resume

In a PAVICS terminal, run the following to watch progress. Ctrl+C closes the viewer.

```sh
cd /notebook_dir/writable-workspace/bcts-bc-chm-2026-12-15
/opt/conda/envs/birdy/bin/python -B report.py --watch
```

- `areas.csv` lists every operating area ID and its output location. `summary.json` counts
  finished areas and failures. `live.json` shows active areas, workers, transfers and resource limits.
  Times in the logs are UTC. `account_cores` is a rolling estimate in cores. The host-wide
  `cpu` percentage can be high even when the account is quiet.
- A verified `complete` record requires a finite height inside the original boundary.
  `no_data` means the check finished with no usable cells inside. Count these separately.
  See `products/OA-####/run.json` for coverage and checksums and `chm.tif` for the canopy.
- To pause deliberately, create an empty `PAUSE` file in the queue directory and let active areas
  finish. Check the lock with the report and inspect `queue.log` and `events.jsonl` before resuming.
  A saved PID alone can be stale.
- Only after the controller has stopped and any intentional pause has been cleared, run
  `nohup sh start.sh >>queue.log 2>&1 </dev/null &` in the same directory. The launcher takes a
  single-controller lock and rechecks plans, engine hashes, receipts and outputs. Investigate a
  mismatch before reusing products. Keep the sibling `bcts-pg-lidar-2026-12-10/` workspace in place.

## What the queue covers

The [coverage inventory](https://pgmaps.ahmadjalil.com/projects/bcts-operating-areas-lidar/)
had 700 operating area IDs. Published point clouds overlapped 433 of them, including two whose
displayed percentage rounded to zero. The other 267 had no published overlap. Earlier work
covered 48 IDs with 29 mosaics, leaving 385 IDs for this queue.

The plans choose the latest acquisition per sheet within 125 m of each boundary. The 30,209 tile
entries count shared sheets and border work each time an area needs them. They represent 29,006
distinct LAZ filenames. The final 1 m BC Albers grid (EPSG:3153) includes a 100 m buffer.
Heights are metres above ground. A measured zero is valid and missing cells remain NaN.
LERC_DEFLATE has a maximum error of 0.005 m.

## First production upgrade

The first upgrade used release `dense-QBGbu1tB`. Under `releases/dense-QBGbu1tB/`, see
`app/parallel.py` for the controller, `rust/` for the source and lockfile, `REPORT.md` for
validation and `previous/` for the prior setup. The Rust source in commit `d8ae306c` predates the
[reader changes](../../scripts/lidar/speed/rs_tile/src/main.rs). The first upgrade added
this line at the start of `Returns::on_quantum`, before `let q = quantum()`.

```rust
if !self.round_after { return v; }
```

Coordinates rounded during decoding can skip a configuration lookup on every access. Late rounding
still uses the existing branch. The optimized source SHA-256 is
`a01753d36275bfdab053fc26209ab14b8b5a90736f802726584be56d1a3b06f0`.
The release manifest records the Linux executable hash separately.

- The first release used up to ten four-thread workers. The controller reduces concurrency under
  resource pressure and checks free scratch space. Two areas of up to 64 tiles each can run together.
  A larger area gets the compute pool to itself.
- Six transfers are shared across the queue. The next area's downloads can overlap final assembly.
  Temporary files are validated before use. Connection resets get up to three retries with
  2, 6 and 18 second delays.
- Each intermediate tile still has bare earth in band 1 and canopy in band 2. Neighbours contribute
  ground within 20 m. Final assembly reads band 2, takes the higher canopy at overlaps and applies
  the same mask and buffer. It skips the unused terrain mosaic. Only one mosaic runs at a time.

### Validation before the first restart

All 36 two-band GeoTIFFs matched the earlier files byte for byte across 3,880,326,854 retained
returns and 208,595,086 band values. The tile timings sum the earlier production receipts and
the validation runs for the same inputs. They include writing the tiles and exclude downloads
and LAZ decoding. All three final canopy GeoTIFFs also matched byte for byte.

| Stage | Earlier seconds | New seconds | Speedup |
| --- | ---: | ---: | ---: |
| Tile products, 36 tiles | 2,934.55 | 1,114.25 | 2.63× |
| Subset over 200 million returns, 8 tiles | 1,459.76 | 502.98 | 2.90× |
| Dodd assembly, 18 tiles | 13.88 | 8.24 | 1.68× |
| Ireland assembly, 10 tiles | 16.20 | 9.85 | 1.64× |
| Firth assembly, 198 saved tiles | 208.85 | 106.32 | 1.96× |

The release's `tiles_passed.json`, `mosaics_passed.json`, `smoke_passed.json` and
`writer_passed.json` hold the checks. The restart preserved 147 finished area records,
2,146 checked entries and 12 additional receipts from unfinished work. See `checkpoint.json`.

### Measured production rate before the second trial

These windows on 15 December include time spent downloading, decoding, writing, assembling and
switching areas. Count new `source=rs_tile` records in `products/OA-*/receipts/*.json` by
their UTC timestamp. Divide by elapsed wall hours, including intervals with no new tiles.
Use `queue_start` in `events.jsonl` for each start. End at `summary.json`'s `updated_utc`
for a paused run or `live.json`'s `utc` for a running one. Filter the receipts by `engine_release`
when available. This excludes the validation breaks and reused work.

| Ten-worker run (UTC) | New tiles | Tiles/hour | Billion retained returns/hour | Source GB/hour |
| --- | ---: | ---: | ---: | ---: |
| Earlier, 15:43:14–17:54:43 | 676 | 308.5 | 24.28 | 150.65 |
| First upgrade, 18:03:30–18:50:09 | 393 | 505.5 | 38.96 | 225.15 |
| First upgrade through pause, 18:03:30–19:10:02 | 495 | 446.4 | 39.88 | 239.03 |

Across the full window through the pause, throughput rose 45% by tile count and 64% by
retained returns relative to the earlier run. Source GB/hour counts the input
bytes represented by completed receipts. The windows covered different tiles on a shared host.
The [11 December worker benchmark](lidar-pavics-scaling-2026-12-11.md) started from local files
and used a different workload.

At the 19:10:02 UTC pause, 152 new areas had verified canopy, 14 had no valid cells inside,
219 were pending and zero were marked failed. Subtracting 2,653 checked entries left
27,556 entries, of which 23,489 belonged to 127 areas over 64 tiles. The largest area
represented in the first upgrade's production window had only 30 tiles.

For a size adjustment, split the 27,682 outstanding entries at 18:46:50 UTC into 320 contiguous
groups of nearly equal size in queue order. Draw one entry per group with Python's
`random.Random(20261215)`. A request for bytes 0–374 returns the compressed size in
`Content-Range`. All 320 requests succeeded across 164 areas. Weighting by group size gave
491.23 MB per entry. The full production window averaged 535.47 MB per entry.

The window ending at the pause suggests roughly 57 hours of processing from this checkpoint, based on
27,556 × 0.49123 GB ÷ 239.03 GB/hour. Varying throughput by ±20% gives 47–71 hours.
This planning range assumes continuous operation and excludes testing time. Recalculate
after several large areas finish to capture their assembly and transfer costs.

## Dense tile comparisons

The next trial used 46 complete LAZ inputs from Snowshoe (22) and Tranquille Lake (24).
They totalled 44,038,993,055 bytes and 7,026,295,284 retained returns. Of the 46 tiles,
45 exceeded 100 million retained returns, 24 exceeded 150 million and two exceeded
200 million. All trial writes went into a separate release directory while the queue was
paused. The [test guide](../../scripts/lidar/speed/pavics/README.md#reproduce-the-46-tile-comparison)
describes how to repeat the comparisons.

- **Downloads.** Alternate the size-sorted files between two blocks of 23. Use six
  transfers first in block one and eight first in block two. Time the full transfers,
  including validation and retries. Compare the SHA-256 of every validated LAZ file
  outside the timer. Allow eight only if faster overall with no extra retries.
- **Rust reader.** Pair the builds on the same four cores per tile, splitting which goes
  first evenly. Compare each decoded return and neighbour border file byte for byte.
  The candidate packs coordinates in ordered blocks of 8,192 points and writes the
  borders in bounded, ordered batches. The two binaries were compiled with different
  Rust versions (1.98.0 and 1.100.1). The times compare the builds as deployed and
  tested. Select the new reader only if its summed time wins and it wins a majority
  of pairs.
- **Scheduling.** Use the selected reader and cached LAZ files, with ten four-thread
  workers and the same CPU groups in every round. Compare grid order to prioritizing
  larger ready downloads for reading and larger retained counts for tile production.
  Every fourth slot uses the usual order. Border dependencies still apply. Reverse the
  policy order on the second area. Time the tile phase separately from final assembly
  and check the output of both orders against the original production products.

### Transfer and reader results

Every downloaded file matched across runs. All 46 pairs of decoded return files and
all 46 pairs of neighbour borders matched byte for byte. The download times include
one recovered reset with six transfers and none with eight. Both settings fetched
the same 44.04 GB. Six averaged 75.58 MB/s and eight averaged 73.35 MB/s.

| Measurement | Control (s) | Candidate (s) |
| --- | ---: | ---: |
| Block 1, six then eight transfers | 290.32 | 309.73 |
| Block 2, eight then six transfers | 292.37 | 290.66 |
| Total wall time, six vs eight transfers | 582.69 | 600.39 |
| Snowshoe, summed reader time, 22 files | 1,488.99 | 1,373.16 |
| Tranquille Lake, summed reader time, 24 files | 1,702.93 | 1,637.62 |
| Both areas, summed reader time | 3,191.92 | 3,010.78 |

Keep six transfers. The new Rust build used **5.7% less summed reader time** and won
29 of 46 pairs. It won on aggregate within each area and under both reader orders.
Summed parsing time fell from 1,847.49 to 1,721.34 seconds and border output from
144.36 to 71.22 seconds. Decompression alone rose from 1,101.79 to 1,117.86 seconds.
Two additional checks outside this batch also matched at 197 and 207 million retained
returns. The downloads and reader tests ran concurrently. Reader times add up
over parallel workers and cannot be added to wall time or used as the speedup for
the whole queue.

### Scheduling results and deployment

| Cached tile processing | Grid order (s) | Dense first (s) |
| --- | ---: | ---: |
| Snowshoe, grid first | 340.252 | 328.656 |
| Tranquille Lake, dense first | 342.378 | 354.417 |
| Total elapsed | 682.630 | 683.073 |

Grid order won by 0.443 seconds across both areas. The difference was just 0.065% and
the faster order varied by area. Keep the simpler grid order. All rounds reached ten
workers with no observed throttling. Peak sampled process memory was 36 GiB.
This comparison measures ready work with local input files. It cannot establish a benefit
for a thousand-tile operating area with downloads in progress.

Both orders reproduced all 46 original two-band tiles and both complete canopy mosaics
byte for byte. The checks covered **92 tile files and four final CHMs**. Readback also
matched cells in the boundary, valid cells, cells including the buffer and the height
range. Commit `1a3e102a` records that release’s binary, source and validation hashes
in `scripts/lidar/speed/pavics/engine.json`. On PAVICS, the release
directory under `releases/` contains the report, checkpoint, previous launcher and
manifest, and the full comparison records. Keep them with the earlier release.

At 19:57:28 UTC the controller switched to the new reader after the transfer, prefetch,
throttling, retry and format checks passed. The restart revalidated all 166 area records
and preserved all 2,653 checked tile entries. The earlier queue throughput and planning
range exclude the trial pause.

### First production check after the second restart

Granville finished at 20:03:23 UTC. All 30 tiles and the final canopy file matched their
new checksums. Readback confirmed valid canopy cells inside the boundary.
By 20:05:19 UTC, the release had written 51 fresh tiles across three areas. All 51 files
passed a second checksum check. The queue had 153 verified CHMs, 14 records with no
valid cells inside, 218 pending or active areas and no failures. Rocky and Peddie were
active. The pool had reached ten workers and six simultaneous transfers.

The first 469 seconds averaged 391.5 tiles/hour including startup. The mean input was
only 265 MB per finished tile and most of the larger in-flight tiles were still being
processed. This short window cannot establish a change in sustained queue throughput.
Use the longer pre-trial window for planning until more large mosaics finish.

## Exact coordinate tables, temporary returns and mosaics

The third comparison used 59 different UTM tiles with verified reference products
from Nanaimo (30), Adelphi (12) and Glen Lake (17). The inputs spanned UTM zones
10 and 11, 72,861,769,977 compressed bytes and 11,243,460,903 retained returns.
Every tile had more than 100 million retained returns. Of these, 54 exceeded
150 million and 19 exceeded 200 million. Production drained its active areas
and paused at 20:30:34 UTC with 173 finished records, 2,880 checked entries and
no failures. Benchmark copies and scratch files stayed in a separate release.

- **Coordinates.** The exact inverse UTM series repeats work for points that
  share an easting or northing. The Rust reader evaluates those terms once
  per integer LAS coordinate. It retains the original arithmetic order and
  final BC Albers projection. The cache skips sparse or overlarge ranges
  and uses the original calculation outside its bounds. No interpolation is
  involved. Both Linux builds used Rust 1.100.1 with the same Cargo lockfile.
- **Temporary returns.** Each decoded tile has a 32-byte header followed by
  three integer columns and flags. The candidate reads directly into the
  final arrays, avoiding an extra full-file copy. We also tested a Linux memory
  file as an alternative to writing returns to the workspace. The test
  reloaded every tile both ways and compared the resulting bytes. Earlier data remains readable.
- **Mosaics.** Each area ran four times with the same tiles, using DEFLATE,
  uncompressed, uncompressed and DEFLATE staging, in that order. The final
  LERC_DEFLATE GeoTIFF, error bound, mask, buffer and readback checks stay
  the same. The historical count of cells in a discarded terrain mosaic
  applies only to the earlier pipeline. Both bands in each intermediate
  tile still have to match.

### Results on 59 dense tiles

For each tile the two readers used the same LAZ file and the same four
CPU cores on PAVICS. The prior reader ran first on 30 tiles, and the new
reader ran first on the other 29.
Every pair produced identical return columns, flags and border bytes.
The direct reader also reproduced each file from disk and from RAM.

| Measured step | Previous seconds | Trial seconds | Time saved | Faster pairs |
| --- | ---: | ---: | ---: | ---: |
| Point parsing and projection, including table setup | 3,359.46 | 1,933.02 | 42.5% | 59/59 |
| Whole reader excluding the return write | 5,701.29 | 4,353.03 | 23.6% | 58/59 |
| Reload intermediate returns from disk | 257.05 | 125.02 | 51.4% | 59/59 |
| Assemble the canopy mosaic | 92.29 | 62.91 | 31.8% | 6/6 |
| Mosaic including checks and readback | 113.57 | 82.22 | 27.6% | 6/6 |

The two reader rows overlap, as do the two mosaic rows. Reader times sum
the individual tile timings across concurrent workers. Mosaic times sum
six runs per method, including two runs for each area. The longer mosaic
timing includes validation of the inputs and the final checksum. The
independent byte checks follow those timers. Downloads, waiting for
neighbours and canopy computation affect overall production throughput.
These measurements do not establish a queue-wide speedup.

Direct disk loading won on every tile. Adding the RAM buffer took 224.76
seconds for writes and direct reloads against 220.70 on disk. RAM won only
28 of 59 comparisons, so the production setting is `RAM_BUDGET = 0`.
The exact coordinate cache, direct reads and uncompressed temporary mosaic
each reduced total time and won a majority of the paired comparisons
for their stage. The [selection file](../../scripts/lidar/speed/pavics/selection.json)
records all comparisons. See the [reproduction guide](../../scripts/lidar/speed/pavics/README.md#reproduce-the-59-tile-comparison)
for the setup and checks.

### Full replay and restart

Before switching the queue, the production scheduler rebuilt all three areas
from the cached LAZ files. Every two-band tile and every final CHM matched
the saved production SHA-256. The replay checked both canopy and bare-earth
data in the tiles, neighbouring returns, and the valid area and height
range in the final CHMs. All 12 additional mosaic comparisons above
matched the same three reference files.

| Area | Matching tiles | Tile processing (s) | Mosaic assembly (s) | Peak sampled memory (GiB) |
| --- | ---: | ---: | ---: | ---: |
| Nanaimo | 30/30 | 491.26 | 9.66 | 37.4 |
| Adelphi | 12/12 | 224.81 | 9.74 | 45.4 |
| Glen Lake | 17/17 | 292.69 | 5.57 | 38.8 |

The isolated replay used the selected settings and ten four-thread workers
with automatic throttling. The tile times exclude downloads and mosaic
assembly. There was no second timed run of the whole previous pipeline.

At 21:24:30 UTC, PAVICS activated `axes-6EuHalzc` after the release checks
passed. The controller revalidated all 173 prior records and preserved the
2,880 checked tile entries. That included 159 verified CHMs and 14 areas
with no valid cells inside. Processing resumed at Talunkwan Island and
Gloucester Amendment with 212 areas pending or active. The private release
directory contains the validation results, checkpoint and previous launcher.

At 21:26:51 UTC a second check confirmed one controller, the same 173
records and four fresh Talunkwan Island tiles with matching SHA-256 values.
Three used the UTM cache. The tile with 3,242 retained returns used the
uncached calculation. All four read intermediate returns from disk.

## Download URLs and raw LiDAR cleanup

Across 30,209 planned tile entries, 36 distinct LidarBC URLs had a literal
space before `(2).laz`. They occur 41 times across Hawks Creek (32),
Meldrum (3), NOGOLD (2), Copper_Telkwa (2) and TFL 41 Offshore (2).
The downloader encodes spaces as `%20` only when preparing the request.
This preserves existing escapes, original filenames, plan hashes and
reuse signatures. PAVICS fetched all 36 files (4,756,003,661 bytes) and
validated LAS headers, byte counts and footprints for every affected entry.
These checks covered the inputs. The five areas remain in queue order.

The queue removes each local `source.laz` and `download.ok` after a successful
Rust decode and any required return-size check. A failed or interrupted
decode can leave a copy for recovery. During normal operation fresh downloads
and prefetched files are visible in `scratch/`. The worker removes temporary
returns after writing the tile and its receipt. It removes borders after
their last use and clears the area scratch folder after saving `run.json`.
Keep the two-band GeoTIFFs, CHMs and receipts for reuse and restart.
This cleanup only affects working copies on PAVICS.

## Six versus ten downloads on 85 dense tiles

Each limit downloaded the same 85 distinct LAZ files from scratch
(75,906,635,612 bytes and 11,538,109,066 retained returns per pass).
Every tile had over 100 million retained returns. The first block paired
Gloucester Amendment (33) with Mud Lake (13). The second paired Fisher
Creek (19) with Never Touch (20). Each pair ran concurrently, with the
order of the two limits reversed between blocks. The controller shared up
to ten four-thread Rust workers, automatic throttling and a single mosaic
slot across the pair. The same executable, grid order, projection cache,
direct disk reads, temporary mosaic settings and final writer ran throughout.

Elapsed times below start at dispatch. The last download includes any wait
for a free slot and source validation. The last tile includes processing and
writing both bands. The final time includes canopy assembly and readback.
These stages overlap, so their times do not add. Input hashing ran alongside
decoding. Independent comparison with archived products ran outside the timer.

| Block | Download limit | Last download (s) | Last tile (s) | Final readback (s) | Retries |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gloucester Amendment and Mud Lake | 6 | 567.207 | 708.217 | 728.647 | 0 |
| Gloucester Amendment and Mud Lake | 10 | 553.011 | 785.395 | 804.224 | 0 |
| Fisher Creek and Never Touch | 10 | 469.763 | 690.188 | 700.053 | 0 |
| Fisher Creek and Never Touch | 6 | 507.173 | 659.673 | 668.878 | 6 |
| Both blocks | 6 | 1,074.380 | 1,367.890 | 1,397.525 | 6 |
| Both blocks | 10 | 1,022.774 | 1,475.583 | 1,504.277 | 0 |

All 85 downloaded file hashes agreed between passes. Both runs matched
the original SHA-256 values for all 85 two-band GeoTIFFs and four final
CHMs. Checks also covered neighbouring returns, cell counts, coverage and
height ranges. The six curl receive errors in the last round recovered on
retry and are included in the timings. Peak sampled memory was 33.2 GiB.

**Keep six concurrent downloads.** Ten reduced the time to the last
validated download by 51.606 seconds (4.8%). It took 106.752 seconds
longer overall (7.6%), with slower completion in both blocks. This is
a comparison of two pairs of dense areas on a shared host. It does not
establish the cause of the slowdown or predict throughput for a much
larger mosaic. See the [reproduction steps](../../scripts/lidar/speed/pavics/README.md#reproduce-the-85-tile-comparison).
In `selection.json`, `download_trial` holds this comparison. The earlier
reader and mosaic measurements refer to the 59-tile trial.

### Production restart and cleanup check

At 23:18:17 UTC on 15 December, `links-pgsyryan` activated the URL fix
with six transfers. The Rust executable, worker pool, grid order and
writer were unchanged. The controller revalidated 184 existing records
(170 verified CHMs and 14 with no usable cells inside) covering 3,261
tile entries. Processing resumed with Babine and Cai.

At 00:02 UTC on 16 December, one controller was running and nine more
areas had finished. All 184 original records remained unchanged. A fresh
check matched the nine new mosaic hashes and 378 new tile hashes, including
work in progress. There were 179 verified CHMs in the new queue, 14 areas
without cells inside, 192 pending or active and zero failures. Across
all 193 finished records there were no leftover area scratch folders.
The products and test releases held no raw LiDAR. The only raw files
in the queue were temporary downloads for active work.

## Prefetch, worker layouts and Rust, 16 December UTC

### Method

The production queue drained at 02:10:29 UTC with 202 verified areas,
14 with no points inside, 4,506 checked tile entries, 169 pending areas
and zero failures. The earlier 48 IDs remain separate. CPU affinity allowed
logical IDs 0–79 on two Xeon Gold 5218R processors, with 40 physical cores
and two hardware threads per core. No CPU quota was visible in the job's
cgroup. Each worker group uses distinct physical cores. Both runs kept
the shared host pressure controls, which reduced the pool under load.

The comparison used 33 tiles from Gloucester Amendment and 13 from Mud
Lake. Each tile had over 100 million retained returns. Together they
covered 6,307,291,173 retained returns from 41,560,789,746 downloaded
bytes. To exercise a handoff between large areas on complete, previously
verified products, the replay lowered the small-area cutoff from 64 to
32 tiles. Production still treats an area as large at 65 tiles. This
tests the transition on real LiDAR, without representing the entire
duration of a 1,161-tile area.

The timing includes both tile production and final mosaic readback, and
excludes the subsequent comparison with the original product hashes. Both
download runs used the deployed Rust executable, ten four-thread workers
and six shared transfers. Each started with empty scratch. Every raw
input SHA-256, two-band tile SHA-256, final canopy SHA-256 and readback
matched. Both finished without a download retry.

| Schedule | Last tile (s) | Readback (s) | Max queued per area | First download relative to mosaic start | Decodes during mosaic |
| --- | ---: | ---: | ---: | ---: | ---: |
| 12 tiles, downloads at assembly | 832.656 | 837.961 | 10 | 1.04 s after | 0 |
| 24 tiles, four-minute estimate | 735.856 | 742.009 | 13 | 134.63 s before | 2 |

The three changes together saved 95.95 seconds (11.5% less elapsed
time). The result cannot assign a separate speedup to the wider window.
The following area contained only 13 tiles. The offline scheduler test
drives a simulated 1,161-tile area through all 24 slots and verifies
the two-decoder limit and the handoff to full production.

### Rust and worker comparison

The control Linux build reproduced the deployed executable byte for byte.
The candidate fused decompression with point packing per ordered LAZ chunk
and skipped triangle edge lengths where neither an edge output nor a
finite rejection threshold needed them. Synthetic LAS formats 3 and 6
covered withheld returns, overlap, partial chunks, edge output and finite
thresholds. All 32 local cases matched.

All three cached rounds processed the same 33 inputs with no network
transfers, using 29,741,302,794 bytes of temporary hard links.
The per-stage totals below sum overlapping worker times. The product
stage includes terrain, canopy and tile writing.

| Stage | Deployed (s) | Candidate (s) | Faster tiles |
| --- | ---: | ---: | ---: |
| Decode and pack | 1,822.35 | 1,824.33 | 13 of 33 |
| Products | 1,714.80 | 1,716.86 | 16 of 33 |

| Cached configuration | Last tile (s) | Readback (s) | Peak job RSS (GiB) |
| --- | ---: | ---: | ---: |
| Deployed Rust, 10 × 4 | 402.661 | 423.350 | 32.2 |
| Candidate Rust, 10 × 4 | 410.667 | 429.750 | 29.9 |
| Candidate Rust, 12 × 3 | 399.170 | 419.326 | 46.6 |

Keep the existing Rust binary. Both candidate stages lost their paired
comparisons. On the same candidate build, 12 × 3 used 2.4% less elapsed
time and more peak memory than 10 × 4. The 36 compute threads use up to
36 distinct physical cores. The other 44 logical IDs include 40 sibling
hardware threads and four more physical cores. Host load varies, and
a single paired run cannot establish a long-term gain of this size.

### Confirmation and calibration

With the deployed Rust executable, 12 × 3, a five-minute trigger and
fresh inputs, all 46 tiles and both mosaics matched in 757.368 seconds.
Two simultaneous connection resets recovered on retry. This combination
failed the no-extra-retries check and took longer than the 10 × 4
prefetch replay. The controller resumed the previous release and
finished Urquhart Creek and Brittain East. The next checkpoint verified
218 results and 4,597 tile entries with no failures.

A diagnostic run on 10 × 4 excluded decoder startup from the average.
It matched in 737.803 seconds with no retries, but only gave 129.2
seconds of lead. Across the four fresh runs the 20th download preceded
the first area's last tile by 225–256 seconds. Products were finishing
in bursts as neighbouring tiles became available, making the last
product a poor guide to the remaining work.

The deployed scheduler checks two estimates. It still uses combined
decoded and completed tile counts. When fewer than 24 downloaded
tiles are waiting for products, it also estimates the transfer time
left using elapsed time per download, including half a batch of
six transfers for work still in flight. Either estimate can open the
next area at four minutes remaining. This targets a three-to-five-minute
lead. Network speed, density and shared CPU use can move the actual
handoff outside that interval.

The final fresh run matched all 46 downloads, 46 two-band tiles and
both verified canopy rasters. The first transfer began 232.402 seconds
before mosaic assembly. Two decodes started during the mosaic. Last
tile time was 740.929 seconds and readback finished at 747.157 seconds
with no retries and 33.9 GiB peak job RSS. Against the 837.961-second
baseline, that is **10.8% less time or 12.2% higher throughput** on
this replay. This measures the complete scheduling change on one
transition. Scaling to the whole province will depend on density,
available bandwidth and the fraction of time spent near area boundaries.

### Prefetch release

At 03:50:28 UTC, PAVICS activated `ahead-3wj3bm8l` and resumed from
the 218 saved area records. The scheduler allows 24 in-flight or ready
tiles per area, with six downloads shared across both areas. At 30 GB
of ready inputs it stops speculative downloads and reduces the main
window to 12. Already-running downloads can finish. Until the first
area's transfers finish, the next area can take at most two connections.
During assembly, up to two next-area decodes can borrow existing worker
slots if job RSS is below 64 GiB and tracked scratch is below 160 GB.
The next area's product writes wait. These limits keep the original
automatic throttling and the 40-compute-thread ceiling.

The controller still deletes raw inputs after successful decoding.
The temporary comparison links were removed, and both test release
folders and the finished product tree were checked for remaining LAZ
files. The [test guide](../../scripts/lidar/speed/pavics/README.md#reproduce-the-prefetch-and-rust-comparison)
covers reproduction. The unchanged Rust source is active, and the
experimental patch stays under `benchmark/ahead/`.

## Testing 48 and 56 threads

On 16 December UTC we stopped accepting new areas, let both active areas
finish and verified 227 saved records covering 5,015 planned tile entries.
There were 213 canopy results, 14 areas with no usable cells and no failures.

PAVICS exposed 40 physical cores with 80 logical CPUs. There was no lower
CPU quota visible to this job. Other processes use the same host. We used
one logical CPU per core first, then the second hardware thread on the
eight or sixteen least busy cores. Each Rust process kept four CPUs.
The existing CPU, memory and disk guards stayed on.

Each run required a 30-second window with average host CPU at most 55%
and no five-second sample above 60%. Block 1 combined Gloucester Amendment
and Mud Lake (46 tiles). Block 2 combined Fisher Creek and Never Touch
(39 tiles) and reversed the order. The 85 verified inputs occupied 75.91 GB
and contained 11.54 billion retained returns. Each exceeded 100 million
returns. The timer included source checks, decoding, terrain, canopy,
mosaics and readback. It excluded downloads and the initial quiet window.
All six runs used the same Rust binary and cached inputs.

| Block | Thread limit | Starting CPU | Last tile (s) | Through readback (s) | Peak RSS (GiB) | Full samples | Throttled samples |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 40 | 47.17% | 499.139 | 517.710 | 31.5 | 130/255 | 62/255 |
| 1 | 48 | 47.08% | 507.397 | 525.990 | 37.6 | 18/258 | 214/258 |
| 1 | 56 | 48.08% | 483.178 | 501.877 | 38.9 | 20/247 | 228/247 |
| 2 | 56 | 45.68% | 404.488 | 414.363 | 37.1 | 19/203 | 175/203 |
| 2 | 48 | 47.47% | 405.998 | 415.627 | 34.8 | 31/204 | 118/204 |
| 2 | 40 | 46.28% | 387.622 | 397.165 | 30.3 | 135/193 | 0/193 |

A full sample means all requested four-CPU groups were observed running
Rust simultaneously. A throttled sample means the controller reduced
the admission limit. Active work can finish after a reduction, so those
counts may overlap. Samples were about two seconds apart.

All limits reproduced the production SHA-256 checksums of all 85 two-band
bare-earth and canopy tiles and all four final canopy rasters. The readback
checks, tile signatures, cell counts, return counts and neighbour counts
also matched. We verified the cached inputs again and removed them.

| Workers × threads | Time to last tile (s) | Total through readback (s) | Elapsed time vs 40 |
| ---: | ---: | ---: | ---: |
| 10 × 4 | 886.761 | 914.875 | baseline |
| 12 × 4 | 913.395 | 941.617 | +2.92% |
| 14 × 4 | 887.666 | 916.240 | +0.15% |

The decision required a full Rust sample and improvements in both last
tile time and readback time in each block, with identical outputs. The
48-thread run was slower in block 1. At 56 threads block 1 took
15.833 seconds less than at 40, but block 2 took 17.198 seconds longer.
The net difference was 1.365 seconds (0.15%). We saw no consistent
gain and the 56-thread run used 7.4 GiB more peak job memory.
At 06:05:46 UTC the `ahead-3wj3bm8l` controller restarted with the same
ten four-thread workers. It reverified the 227 records and began Kettle
and Loon Lake at 06:06:31 UTC.

The [aggregate results](../../scripts/lidar/speed/pavics/benchmark/smt/smt-results.json)
and [test guide](../../scripts/lidar/speed/pavics/README.md#reproduce-the-40-48-and-56-thread-comparison)
include the timing evidence and reproduction steps. The small differences
on cached sources do not predict a province-wide speedup with live transfers.

### Transfer experiments proposed after the thread trial

- Four connection resets recovered while staging the 85 files. On those
  four objects a byte-range request with the current strong ETag in
  `If-Match` returned the exact final 4,096 bytes. A stale tag returned
  HTTP 412. A stale `If-Range` still returned 206. Test resuming an
  interrupted transfer only with a matching strong ETag and exact range,
  length and final file verification. Fall back to a fresh file on mismatch.
- During the production hour before this trial, 42 of 118 samples had all
  six transfers busy, spare compute slots and no resource hold. Test one
  extra download only during sustained gaps with no ready work. Compare
  total time and reset counts with the six-transfer control.

## Interrupted downloads and Rust batch size

The 16 December UTC checkpoint covered 283 finished area records and
8,627 planned tile entries. Together with 48 earlier IDs this gave 317
areas with a CHM and 14 with no usable cells inside. At the checkpoint
101 areas were queued and one needed investigation.

MULDOE (568) failed the source footprint check. We verified and kept
its seven completed tile receipts. A separate chunked read of the
4,568,742-point public file found 37 points outside its planned grid
and an anomalous maximum elevation above 716,000 m. The release keeps
the original spatial checks. Do not count this area as finished.

### Comparison on 100 dense tiles

The six areas were Gloucester Amendment and Mud Lake (46 tiles),
Fisher Creek and Never Touch (39), and Stuart Terrace and Ursie Creek (15).
The three blocks used 88.91 GB of distinct input and 13.60 billion retained
returns. Each tile exceeded 100 million returns. The middle block reversed
the order of both the live connection tests and the cached decoder tests.

Each setting ran with up to ten four-thread workers, the same Linux
Rust binary and the same 1 m grid, border rules, output format and
pressure controls. We checked raw SHA-256 values across the network runs,
verified cached files again before removal and matched the production
hashes for all 100 two-band tiles and all six final mosaics in every run.
Readback statistics, cell counts, neighbour counts and signatures also matched.

Elapsed times below sum the three blocks per setting. Each clock starts
at dispatch. Input time ends at the last validated download, tile time at
the last two-band product and total time after final mosaic readback.
Checks of the raw file hashes took place outside the timed intervals.

| Live test | Last input (s) | Last tile (s) | Total (s) | Transferred (GB) |
| --- | ---: | ---: | ---: | ---: |
| Six downloads | 1183.239 | 1541.513 | 1575.763 | 88.91 |
| Adaptive seventh | 1217.162 | 1574.288 | 1609.997 | 88.91 |
| Resume at halfway | 585.972 | 1259.588 | 1292.369 | 44.45 |

The seventh transfer could start after ten seconds with all six
connections busy, free compute slots, no queued inputs and adequate
resources. It ran in all three blocks but took 2.2% longer in total.
The release keeps six connections.

The recovery test staged the first half of each verified file and the
original response headers. It simulated a connection reset at that point
and requested the remainder from the real object store. The six-download
control represents fetching the entire file again. The elapsed times
exclude the work already spent on the interrupted prefix. All 100 resumed,
saving 44.45 GB and 18.0% of elapsed time through readback. These savings
apply to the tested interruption pattern. The previous eight hours of
production recorded just 13 retries across thousands of tiles.

The new client retains a partial file only during the current attempt
sequence. It requires a strong ETag from an identity-encoded response and
sends `If-Match` with the exact byte offset. It writes the suffix separately,
then checks HTTP 206, the ETag, range and byte counts before joining.
A stale version or unusable suffix triggers a fresh attempt. The original
footprint check still runs before marking the input complete. Raw LAZ
files are removed after decoding.

### Rust profile

The cached comparison used the same verified sources and changed only
`READ_BATCH_POINTS`. The durations for individual Rust stages sum time
across overlapping workers. Only the final column measures wall time
across the three blocks.

| Points per batch | LAZ decompression (s) | Parsing (s) | Terrain and heights (s) | Total through readback (s) |
| --- | ---: | ---: | ---: | ---: |
| 8 million | 2693.38 | 2396.81 | 3367.77 | 1226.539 |
| 2 million | 2623.54 | 2237.67 | 3383.31 | 1127.024 |

The smaller batch reduced total elapsed time by 8.1%. It lost the first
block and won the next two. Decompression improved by 2.6% on the summed
stage timings. Terrain and height calculations took slightly longer.
The release changes the decoder batch setting, leaving the terrain
algorithm intact. Shared host load varied between runs, so the measured
difference has uncertainty. Download recovery and cached processing
measure different workloads and their percentages cannot be added.

See the [aggregate timings](../../scripts/lidar/speed/pavics/benchmark/range/range-results.json)
and [reproduction guide](../../scripts/lidar/speed/pavics/README.md#reproduce-the-100-tile-transfer-and-rust-comparison).

### Anonymous S3 comparison

The existing URLs already use `nrs.objectstore.gov.bc.ca` and the
`gdwuts` bucket. We tested the client and transfer pattern on the same
endpoint. Anonymous access worked for all requests. The first two
blocks contributed their 12 largest inputs each. The order reversed
for the second set. All methods used at most six simultaneous requests.
The split test used three files with two ranges per file, including a
metadata request per file to check the version. The timer included
retries and local writes. SHA-256 checks followed each timed run.

| Client | Set 1 (s) | Set 2 (s) | Total (s) | Retries |
| --- | ---: | ---: | ---: | ---: |
| Current HTTPS client | 209.712 | 172.433 | 382.145 | 0 |
| S3 whole files | 209.151 | 174.142 | 383.293 | 0 |
| S3 two ranges per file | 216.767 | 177.674 | 394.441 | 0 |

Each client transferred 27.36 GB. All 24 SHA-256 checksums matched
for every method, with zero retries. Whole-file S3 won the first
set by 0.56 seconds and lost the second by 1.71 seconds. Over both
sets it took 0.3% longer than curl. Split requests took 3.2% longer.
The [S3 timings](../../scripts/lidar/speed/pavics/benchmark/range/s3-results.json)
cover downloads only. We kept the existing HTTPS client with the new
retry path. The trial did not measure authenticated requests.

### Production restart

PAVICS activated `range-vieuiwy_` at 16:55:55 UTC on 16 December.
The controller rechecked all 283 saved area records by 16:57:12 UTC,
confirmed the 700 area boundaries and started MULDOE and Cochrane.
That release used the same ten four-thread groups, six shared downloads,
24-tile window, four-minute lead and up to two decodes during assembly.
The verified temporary inputs from both comparisons were removed.

## Dense Rust parsing and canopy trial

The 16 December comparison uses five complete areas and 129 distinct
LAZ files. Each has more than 100 million retained returns. The paired
runs use the deployed `range-vieuiwy_` executable at commit `87221cc8`
and one Linux candidate built offline with the same locked dependencies.
The control rebuild reproduced the production executable byte for byte.
Both binaries read two million points per batch. The first pair finished
before PAVICS requested a lower CPU footprint. The interrupted run on
Mow Creek was discarded and repeated from the verified input cache.
Blocks 2–4 used two four-thread workers throughout. These 96 tiles
supply a separate timing comparison under the new production limits.

| Block | Areas | Tiles | First build |
| ---: | --- | ---: | --- |
| 1 | Gloucester Amendment | 33 | Control |
| 2 | Mow Creek | 40 | Candidate |
| 3 | Tranquille Lake | 24 | Control |
| 4 | Fisher Creek and Mud Lake | 32 | Candidate |

The queue finished its active area and saved a checkpoint before staging
the 116.63 GB of inputs. These contained 18.50 billion retained returns
in UTM zones 10 and 11. The two runs in each block share the same CPU
assignments. Each uses local links to the same verified LAZ files. The
timer includes source checks, Rust decoding and gridding, raster writing,
mosaic assembly and readback. Download time and the extra comparison of
intermediate file hashes are outside the timed interval.

The parser and canopy stages run in separate Rust processes. For each
tile, the comparison checks SHA-256 for the packed returns, neighbour
border, bare earth and canopy float arrays and two-band GeoTIFF. It also
compares signatures, counts, mosaic SHA-256 and readback statistics to
the saved production results. The test retains temporary hard links so
the uncompressed arrays can be checked even after the normal cleanup.
No raw LiDAR or per-tile results go into Git.

### Shared CPU limit

PAVICS requested about ten cores for sustained work, allowing occasional
short peaks. The controller restricts every existing thread to a common
mask of at most ten logical CPUs before loading the queue. Children
inherit that limit. The Rust trial used two groups of four CPUs.
The current schedule assigns one CPU to each of ten Rust workers.
Both areas, downloads, GDAL and mosaic work share the same mask. Neither prefetch nor mosaic overlap opens another Rust pool.

Every two seconds the controller samples process CPU times for its own
user ID, starting with a ten-second warm-up and keeping the last minute.
The current controller includes CPU time charged to reaped children.
At 9.8 cores it reduces admission to at most nine workers. At ten
it holds new starts and lets running tiles finish. Existing host load, memory and disk checks
can reduce concurrency further. Short-lived processes between samples
can be missed, and the affinity limit only covers this job. The
controller cannot enforce a quota on unrelated notebooks.

### Centimetre projection filter

`PGMAPS_GUARDED_CM=1` applies only to early 1 cm packing with UTM
caching, the Krüger series, no shift and no diagnostic lattice. For
dense inputs it builds a 4 m grid of exact projection samples. A
bilinear estimate is accepted only when **both** axes are more than
0.5 mm from a rounding boundary. Other returns go through the original
projection. Points outside the header bounds always use that fallback.
The stored coordinates still pass through the same centimetre rounding.
The table is limited to zones 7–11, eastings 100–900 km, northings
5,300–6,800 km and spans of at most 3 km on each axis.

The guard uses the linear interpolation error bound twice. For each
output coordinate and grid spacing `s`, the error is bounded by
`s² (max |f_xx| + max |f_yy|) / 8`. The following conservative bounds
come from the series and ellipsoid constants in `rs_tile/src/main.rs`.

- Divide the source axes by `0.9996 × big_a`, over 6.36 million metres.
  Including the grid padding, the absolute corrected arguments are
  below 1.08 and 0.066. Summing the six absolute coefficient terms
  after differentiation bounds their first and second derivatives
  along either normalized axis by 1.02 and 0.02.
- The argument to arcsine stays below 0.883 in magnitude. Combining
  the chain rule with the six latitude correction terms gives bounds
  of 2.6 and 21 for the first and second latitude derivatives. The
  two-vector used by atan2 has length above 0.47, giving longitude
  bounds of 3.2 and 17.
- For latitude below 1.09 radians the Albers square root exceeds 0.46.
  Radius in units of the ellipsoid major axis and its first two
  derivatives with respect to latitude are bounded by 2, 2.5 and 16.
  The product rule for the final sine and cosine coordinates gives
  a bound below 300 in normalized units. Multiplying by
  `6378137 / (6.36e6)²` leaves each pure second derivative below
  `0.0001 / m`. At 4 m the interpolation allowance is therefore
  0.4 mm, with a further 0.1 mm margin for numerical error.

### Canopy maximum

`PGMAPS_CANOPY_BOUNDS=1` keeps the original triangulation and bare
earth. For each 1 m cell it records the minimum vertex elevation over
all triangles whose bounding boxes touch that cell. A linear terrain
height inside a triangle cannot be below its lowest vertex. Including
extra triangles can only weaken this bound. The implementation subtracts
another 10 cm from that minimum and disables pruning for cells touching
nearly degenerate faces. It tries the highest absolute return in each
cell first. The next return bypasses interpolation only if its height
upper bound cannot improve an existing valid result. A missing first
height or a return above 80 m still allows a runner-up.

An initial synthetic test detected a wrong row for points exactly on
a metre boundary. The corrected path uses the existing row-above rule
for both the triangle bounds and the returns. Column boundaries still
go to the right. If opposite orientations of an edge would give
different rounded heights, it restores the original lookup hint and
recomputes the chunk in input order. Metrics, edge output, finite CHM
edge thresholds, late rounding, nonstandard precision and sparse or
degenerate chunks use the original traversal.

The Linux and local Rust suites each passed eight tests. The local
comparison matched 144 synthetic cases, including point formats 3 and 6,
millimetre and centimetre scales, withheld points, overlap, direct
reloads, edge outputs, alternate rounding and height thresholds.

### Timing criteria

Each switch needs lower summed stage times, improvements on at least
three of four blocks and wins on a majority of the 129 tiles. This
applies to parsing and total read time for the parser, and height,
terrain and total product time for the canopy calculation. The complete
build must also improve elapsed time to the last tile and through final
readback in total and on at least three blocks. If only one switch
qualifies it runs across all 129 inputs on its own before activation.
The lower-budget pairs must independently improve the same metrics,
including two of the three blocks and a majority of their 96 tiles for
each stage. The interrupted timing cannot enter either comparison.

### Results under the new CPU limit

Both switches passed. The two builds produced identical SHA-256 hashes
for all 129 sets of packed returns, borders, bare-earth and canopy float
arrays, two-band GeoTIFFs, and five area mosaics. The files contained
100.2 to 243.2 million retained returns each. See the
[aggregate run records](../../scripts/lidar/speed/pavics/benchmark/points/points-results.json).
Each row below compares the same inputs and worker placement for both
builds. The sum excludes the initial higher-concurrency block.

| Run | Tiles | Previous build (s) | Both changes (s) | Time saved |
| --- | ---: | ---: | ---: | ---: |
| Mow Creek | 40 | 1,731.600 | 1,525.189 | 11.9% |
| Tranquille Lake | 24 | 1,030.852 | 887.096 | 13.9% |
| Fisher Creek and Mud Lake | 32 | 1,172.669 | 980.358 | 16.4% |
| Two-worker total through readback | 96 | 3,935.121 | 3,392.643 | 13.8% |

This gives 101.9 dense tiles per hour, up from 87.8, or 16.0% higher
throughput excluding network time. The rolling account estimate averaged
5.6–5.8 cores across the three optimized runs and peaked at 6.72. A
separate one-minute process-tree sample during Mow Creek averaged 6.49
cores, with a highest five-second interval of 7.52. Both areas shared
the two workers in the last block. The earlier Gloucester Amendment
pair took 528.461 and 383.261 seconds. It had different host throttling
and used the old concurrency setting.

| Stage across the 96 tiles | Previous (s) | Optimized (s) | Time saved | Faster tiles |
| --- | ---: | ---: | ---: | ---: |
| Parsing | 1,745.74 | 913.51 | 47.7% | 96 |
| Total read | 4,109.17 | 3,332.91 | 18.9% | 95 |
| Canopy height CPU time | 7,478.66 | 5,637.15 | 24.6% | 87 |
| Terrain and heights | 2,414.10 | 1,977.51 | 18.1% | 83 |
| Total product | 3,468.90 | 3,103.04 | 10.5% | 76 |

The stage totals overlap across workers. Decompression, triangulation
and bucketing individually took 2.0%, 4.3% and 6.0% longer. The faster
parsing and height calculation more than covered these increases.
The [forecast](#remaining-work-at-the-16-december-checkpoint) uses the
elapsed totals from this comparison and the
[remaining area sample](../../scripts/lidar/speed/pavics/benchmark/points/backlog.json).

### Production restart with both Rust improvements

At 20:58:53 UTC on 16 December, PAVICS activated `points-ItPbah3t` and
started one controller. It rechecked 284 completed area records,
8,721 tile entries and all 700 boundaries, then started Kaslo and
retried MULDOE with nine saved receipts. The release verified and
removed the 116.63 GB test cache before starting production. The two
Rust settings are opt-in in the shared crate. The PAVICS launcher sets
`PGMAPS_GUARDED_CM=1` and `PGMAPS_CANOPY_BOUNDS=1`. Other consumers
keep the original defaults.

The terminal report and the private `BCTS-CHM.ipynb` show the mapped
area count, rolling account CPU estimate, job ceiling and host-wide
utilization separately. A retry can move an area from failed to active
before its source is checked again. Count it only after final readback.

A 60-second production sample starting at 21:01:13 UTC averaged
**6.86 CPU cores** for the controller and its descendants. The highest
five-second interval was 7.51. Both Rust workers were present at all
13 observations, each restricted to four CPUs inside the controller's
ten-CPU mask. Other visible processes under the same user ID averaged
about 0.04 cores. The sample describes this interval only.
