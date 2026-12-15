# BCTS canopy height processing on PAVICS, 15 December 2026

The province-wide queue runs in `writable-workspace/bcts-bc-chm-2026-12-15/` on PAVICS.
Use `BCTS-CHM.ipynb` there to inspect results. The controller runs separately from the notebook.
The [source mirror and test guide](../../scripts/lidar/speed/pavics/README.md) include the
controller, Rust build inputs and comparisons. Keep the queue, licensed boundaries, receipts,
per-tile validation files and rasters in the private workspace.

The active release at the latest restart was `pipeline-qo7Klnu4`. It uses the faster Rust
reader, the original grid order and six simultaneous downloads. The limit remains ten
four-thread workers with automatic throttling. See the [comparison results](#dense-tile-comparisons)
and the [selected settings](../../scripts/lidar/speed/pavics/selection.json).

## Check progress or resume

In a PAVICS terminal, run the following to watch progress. Ctrl+C closes the viewer.

```sh
cd /notebook_dir/writable-workspace/bcts-bc-chm-2026-12-15
/opt/conda/envs/birdy/bin/python -B report.py --watch
```

- `areas.csv` lists every operating area ID and its output location. `summary.json` counts
  finished areas and failures. `live.json` shows active areas, workers, transfers and resource limits.
  Times in the logs are UTC.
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

- Up to ten four-thread workers share the CPU pool. The controller reduces concurrency under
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
paused. The [test guide](../../scripts/lidar/speed/pavics/README.md#reproduce-the-dense-trial)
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
range. The selected binary, code and validation hashes are pinned in
[`engine.json`](../../scripts/lidar/speed/pavics/engine.json). On PAVICS, the release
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
