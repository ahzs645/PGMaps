# How many CPU workers to use for LidarBC tiles on PAVICS

For the production settings, see the [15 December BCTS canopy run](lidar-pavics-chm-2026-12-15.md).
That queue uses up to ten four-thread workers with automatic throttling and a newer Rust build.

**Start with six workers × four threads (24 threads).** This used the fewest CPU hours for the
24 tiles. **Ten workers × four threads (40 threads)** finished fastest, saving 55 seconds over
six workers. Use that setting when the shared host has capacity. Eight workers saved only 9 seconds.
These are starting points for a larger trial. The production queue was left unchanged.

The test ran on 11 December 2026 Pacific time (12 December UTC in the logs). It repeated the same
24 tiles at four settings. It completed no additional operating areas.

## Measurements

| Workers × threads | Total threads | Elapsed | Tiles/hour | Speed vs 16 | Mean cores used | CPU hours | Peak RSS (GiB) | Median host CPU busy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 × 4 | 16 | 12m 10.37s | 118.30 | 1.00× | 11.43 | 2.32 | 6.10 | 73.1% |
| 6 × 4 | 24 | 6m 45.25s | 213.20 | 1.80× | 17.17 | 1.93 | 9.01 | 46.5% |
| 8 × 4 | 32 | 6m 35.91s | 218.23 | 1.84× | 20.85 | 2.29 | 11.29 | 77.9% |
| 10 × 4 | 40 | 5m 50.22s | 246.70 | 2.09× | 24.89 | 2.42 | 12.85 | 83.3% |

The clock started with the LAZ files on disk and stopped when the last two-band GeoTIFF was written.
It included decoding, extracting and sharing borders, computing terrain and canopy, and encoding
the tiles. The table excludes downloads, verification, mosaics, hillshade, slope, classes and tree
segmentation. This was a CPU run. It used no GPU.

- **With downloads included**, six concurrent transfers fetched 20.582 GB in 249.28 s, about
  82.6 MB/s in total. Adding that one transfer to the fastest trial gives 599.50 s (about 10 minutes)
  before verification. With the same transfer added to both times, the 40-thread speedup over 16
  falls from 2.09× to 1.63×.
- **The trade-off** was 13.6% less elapsed time at 40 threads than at 24, at the cost of about
  25% more CPU time. Mean cores used = process CPU seconds divided by elapsed seconds. The host CPU
  column includes other users and the benchmark itself. RSS is sampled resident memory summed over
  the controller and its children.
- **Confidence is limited.** Each setting ran once, in ascending order, on a shared host. Host load
  varied substantially and the filesystem cache could warm between trials. The 40-thread run was
  the fastest observed. The server quota and optimal thread count remain unknown.
  We did not try 48 or 64 threads.

## What ran

The earlier Prince George production queue (`bcts-pg-lidar-2026-12-10/summary.json`) covered 34
areas. It recorded 25 complete, including RV, and nine with no published tiles. That last status
records what the catalogue offered at the time. It cannot establish whether an area had been flown.
The benchmark read reference rasters from that run and wrote to its own directory.

1. **Hold the work constant.** Select three adjacent targets apiece from Colbourne, Buckhorn,
   Chief Lake, Greg, Dome, Eskers, Parnsnip and West Lake (names from the saved plan). The selection
   favoured groups with moderate return counts and fewer inputs. The targets ranged from 25.5 to
   79.2 million returns, totalling 1,298,532,456 before counting any extra neighbours. RV and
   Mooney were excluded. The saved `plan.json` fixes the inputs and grids for all four trials.
2. **Share the inputs.** The 24 targets and their neighbours generated 126 file references to
   58 distinct LAZ files. Download each file once for the whole experiment. In each trial, decode
   every source once with `rs_tile --read-only`, extract 20 m borders, and save the full returns
   only for targets. Start a tile when its returns and all required borders are ready.
3. **Share the workers.** A free worker takes a ready tile first, otherwise another source read.
   The scheduler favours areas without an active worker and lets several workers help one area.
   Peak concurrency reached 4, 6, 8 and 10 workers across 4, 6, 8 and 8 areas respectively.
   Each worker used `taskset` on four distinct physical cores, one logical CPU per core,
   with four Rayon threads. OpenMP, OpenBLAS, MKL and GDAL each had one thread.
4. **Write and verify.** The production writer made a tiled, DEFLATE-compressed Float32 GeoTIFF
   on the 1 m BC Albers grid (EPSG:3153). Band 1 holds bare-earth elevation (BEM) and band 2 canopy
   height (CHM). This intermediate tile format is separate from the LERC + DEFLATE option for
   finished area mosaics.

**All 96 outputs passed.** Each trial compared 24 files, covering 120,928,540 band values, against
the original production tiles. It checked the file set, dimensions, coordinate system, transform,
resolution, band count, data types, NaN no-data and masks. Both bands had zero changed values,
counting two NaNs as equal. This tests agreement with the existing pipeline. For accuracy against
independent FAIB products, see the [earlier field tests](lidar-pipeline-speed-2026-12-06.md).

## Find the evidence in JupyterLab

Open `writable-workspace/bcts-lidar-scaling-2026-12-11/` on the PAVICS account that ran the test.
The commands below read the archived results without starting processing.

```bash
cd /notebook_dir/writable-workspace/bcts-lidar-scaling-2026-12-11
/opt/conda/envs/birdy/bin/python -B report.py
cat results.csv
```

| File or folder | What to check |
| --- | --- |
| `README.md`, `results.csv` | Summary, input and engine SHA-256 hashes in the README, and the four timed rows in the CSV |
| `plan.json`, `downloads.json`, `stage.log` | Selected groups, neighbours, source sizes and transfer times |
| `status.json`, `bench.log` | Phase, most recent progress and completed `trials`. The first three trials also have a snapshot in `first-three.json` |
| `extra.log`, `load.log` | The first 40-thread launch was deferred by the benchmark's host check. The later retry passed in `load.log` |
| In each `cpu-N/` folder, `result.json` and `samples.jsonl` | Summary and time series of active workers, areas, host CPU, memory and worker limit for N total threads |
| In each `cpu-N/` folder, `timings.jsonl`, `verification.json` and `tiles/` | 58 reads and 24 tile tasks per trial, per-tile comparisons and hashes, and the test rasters |

The archive occupied **1.103 GB** after removing the 58 temporary LAZ copies. The `ready` status in
`downloads.json` is a record of that transfer. The cache is now empty. Keep plans, source lists,
logs and rasters in the private workspace, outside Git.

## Repeat the comparison on PAVICS

This procedure uses the archived benchmark scripts and their sibling production directory.
The scripts are on PAVICS. A PGMaps checkout alone lacks the private plan and reference rasters.
The production queue recorded revision `480308b30e51bce8dc1ff76a5104483767089bf8`. It supplied
`scripts/lidar/speed/fieldwork/area_rs_job.py` and `area_products_job.py`. The deployed copy and
`.engine/rs_tile` under `bcts-pg-lidar-2026-12-10/` are the dependencies for this test.
The environment had Python 3.12.13, NumPy 2.2.6, Rasterio 1.4.3 and psutil 7.2.2, plus Linux
`taskset` and `curl`. Keep Python assertions enabled. Check the available cores, memory and scratch
space against the safeguards below before starting.

**Use a fresh directory.** The runner reuses any existing `cpu-N/result.json`. Copy only the scripts
and frozen plan, then redirect the copy's output root `r`. Leave the production input root `o`
unchanged. Run these blocks in order in the same JupyterLab terminal.

```bash
work=/notebook_dir/writable-workspace
src="$work/bcts-lidar-scaling-2026-12-11"
py=/opt/conda/envs/birdy/bin/python
run=$(mktemp -d "$work/bcts-lidar-repeat-XXXXXXXX")
(
  set -eu
  cd "${run:?}"
  cp "$src"/*.py "$src/plan.json" .
  "$py" -B - <<'PY'
from pathlib import Path
stage = Path("stage.py")
text = stage.read_text()
old = "r=w/'bcts-lidar-scaling-2026-12-11'"
assert text.count(old) == 1
stage.write_text(text.replace(old, "r=Path(__file__).resolve().parent"))
PY
  "$py" -B -c 'from bench_engine import *; assert r == Path.cwd() and all(ref(s).is_file() for s in targets)'
  printf 'Run directory %s\n' "$PWD"
  "$py" -B -u stage.py >stage.log 2>&1
  "$py" -B -u benchmark.py >bench.log 2>&1
  "$py" -B report.py
)
```

The first block downloads the inputs, then runs 16, 24 and 32 threads. For live progress, run
`/opt/conda/envs/birdy/bin/python -B report.py --watch` from the printed directory in another
terminal once `status.json` exists. Rising read counts with zero finished tiles are normal while
neighbours are being decoded. If progress stops, check the latest samples and the relevant log.
An old PID file alone says nothing about progress.

**Optional 40-thread trial.** After the first three pass, use the same fresh directory and cache.
The launcher checks for eight additional physical cores, no earlier worker reductions, a faster
32-thread trial than 24, host CPU below 55% and more than 150 GiB available. It can defer the trial.

```bash
(
  set -eu
  cd "${run:?}"
  "$py" -B -u load_check.py >load.log 2>&1
  "$py" -B report.py
)
```

**Verify and export.** The controller writes `status.json`. Export the CSV separately after the last
intended trial. If the 40-thread trial was deferred or skipped, remove `40` from `expected` to
record the first three. The export refuses to replace an existing CSV.

```bash
"$py" -B - "${run:?}" <<'PY'
from pathlib import Path
import csv, json, sys

root = Path(sys.argv[1])
state = json.loads((root / "status.json").read_text())
rows = state["trials"]
expected = [16, 24, 32, 40]
assert state["phase"] == "complete" and [t["threads"] for t in rows] == expected
for t in rows:
    assert t["inputs"] == 58 and t["tiles"] == t["verified_tiles"] == 24
    assert t["changed_values"] == 0
with (root / "results.csv").open("x", newline="") as out:
    writer = csv.DictWriter(out, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
PY
```

After all intended trials pass, remove only the temporary LAZ copies made in the new run's
`cache/` if space is needed. Keep the verification files and the original archive intact.

## Resource safeguards and the next full area

- The benchmark sampled host load roughly every two seconds. Five consecutive readings above 90%
  host CPU, below 100 GiB available memory, or above 76 GiB process RSS reduced the worker limit
  by one. Five readings below 80% CPU with over 128 GiB available and under 64 GiB RSS restored one
  worker up to the configured limit. None of the four running trials needed a reduction.
- The controller pauses new tasks below 64 GiB available memory or at 80 GiB RSS. Exceeding
  **96 GiB RSS** stops the trial. This watchdog fell within the proposed 64–128 GiB budget.
  It reserved no RAM.
  Staging required at least 140 GB free before each new transfer and processing checked for 90 GB
  free for scratch. Those thresholds were local choices for this experiment.
- Before committing to a large batch, repeat 24 and 40 threads in alternating order on denser tiles
  and on one large area shared by several workers. Record download, tile processing, mosaic and
  derivative times separately, plus scratch space and peak memory. The sample's 247 tiles/hour
  applies only to the timed stage. For the older Colab workflow, see the
  [area run guide](../lidar-area-run.md).
