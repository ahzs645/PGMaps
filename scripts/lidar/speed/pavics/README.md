# PAVICS BCTS canopy queue

For area failures, consult the [18–19 December exception review](../../../../docs/research/lidar-pavics-recovery-2026-12-18.md).
It lists the 14 empty areas, both verified recoveries and the
[single-source Muldoe check](recovery/muldoe.py). The helper runs outside the release.

For the 17 December 2026 [two-band storage, on-demand products and browser trials](benchmark/derived/README.md),
see the paired results and the separate product tools. These keep BEM and CHM,
leave the ten-CPU controller running and require no change to its release manifest.

This is the source mirror for the private, resumable provincial run on PAVICS.
See the [production notes](../../../../docs/research/lidar-pavics-chm-2026-12-15.md)
for coverage, output definitions, measurements, monitoring and restart instructions.
The [current production settings](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#current-production-settings)
list all enabled optimizations alongside the evidence for each choice.
The [earlier scaling trial](../../../../docs/research/lidar-pavics-scaling-2026-12-11.md)
used a different workload. See the [100-tile comparison](#reproduce-the-100-tile-transfer-and-rust-comparison)
for transfer recovery, concurrency and decoder batch size, the
[40, 48 and 56 thread comparison](#reproduce-the-40-48-and-56-thread-comparison)
for earlier CPU tests, the [prefetch and worker comparison](#reproduce-the-prefetch-and-rust-comparison)
for queue settings, the [85-tile trial](#reproduce-the-85-tile-comparison)
for the download limit, the [59-tile trial](#reproduce-the-59-tile-comparison)
for the Rust and mosaic settings and the [46-tile trial](#reproduce-the-46-tile-comparison)
for the earlier reader and scheduling tests.

## Current CPU budget

Start the queue only with the current `sh start.sh` from the workspace root.
Two operating areas can share up to **ten single-thread Rust workers**.
All Rust jobs, downloads, Python threads and GDAL work share one affinity
mask of ten logical CPUs. The queue can use fewer when the network,
tile dependencies, host load, memory or disk space limit throughput.
Earlier 40–56 thread schedules are historical. Do not launch those
controllers or replay those schedules on shared PAVICS.

Watch `account_cores` and `cpu_ceiling` in `live.json`. The separate
`cpu` field measures the shared host in percent. The rolling account
estimate uses CPU seconds over up to 60 seconds. It includes time charged
to finished children and samples other visible processes of the same UID.
At 9.8 cores the controller limits new admissions to nine workers or the
lower host limit. At ten it holds new starts and lets running jobs finish.
The affinity mask applies to the queue. Unrelated jobs can still consume CPU.

## Scheduling and temporary exclusions

- The controller reads the original queue in two groups. `TSN` (Stuart -
  Nechako, DJA and DVA) runs first, including one retry pass. Prefetch
  stays within each group. Both groups keep their existing order. See
  `summary.json` for `priority_pending_ids`, `deferred_faib_ids` and
  `issues`. Saved failures stay visible until their turn to retry.
- A matching `run.json` and verified CHM hash restore both `complete`
  and `no_data`. A no-data area has no valid cell inside the boundary.
  Its tile entries count toward processing and its ID stays out of
  the usable CHM total.
- Only untouched plans with full matching FAIB product listings can be
  deferred. The controller checks the evidence hash, area name, plan
  hash, all sheet IDs and all product records, including buffer sheets.
  Missing evidence or a changed plan leaves the area eligible. To
  process deferred areas, create an empty `INCLUDE_FAIB` file at the
  queue root before the next controlled restart. Remove the marker
  before a later restart to enable deferrals again. No plan changes
  or mixing of different canopy products are needed.

## Check the mirror

Run from the PGMaps root with Python 3.11 or newer and `patch` on the path.
Install `curl` to include the loopback transfer test.

```sh
cd scripts/lidar/speed/pavics
python3 -B check_sources.py
python3 -B test_release.py
python3 -B benchmark/smt/test_smt.py
python3 -B benchmark/range/test_range.py
python3 -B benchmark/points/test_points.py
python3 -B benchmark/budget/test_budget.py
```

The first command checks the Linux release manifest against the Python sources,
the Rust source, the launcher's release path and the selected settings. It stages the
PAVICS variant of the raster writer in a temporary directory and verifies its
SHA-256. The second checks the worker limits and release decisions without
contacting PAVICS. The third checks the CPU comparison, including the
recorded measurements and script hashes. The fourth checks the recovery
and decoder trials, including a local interrupted transfer. The fifth
checks the Rust timing and byte comparison gates. The sixth checks
priority, retries, FAIB decisions and replay acceptance. For a source-only
copy in a new folder, pass
`--stage /path/to/new-folder` to `check_sources.py`. Keep that copy outside
a running workspace.

| Location | Purpose |
| --- | --- |
| `workspace/` | Queue root scripts for coverage, plans, outlines, progress, notebook generation and launch |
| `app/` | Active release controller, resource guard, tile pipeline, windowed canopy assembly and readback |
| [Rust processor](../rs_tile/src/main.rs) | The processor built for Linux with the committed Cargo lockfile |
| `pavics-writer.patch` | Exact PAVICS format and writer changes relative to [the common writer](../fieldwork/area_products_job.py) |
| `engine.json` | Deployed hashes and format settings. Linux binaries and individual receipts stay on PAVICS. |
| `selection.json` | Measured timings and the choices verified against the manifest |
| `benchmark/` | Isolated comparisons, including the alternative tile order |
| `release/` | Checkpoint verification, selection, staging, smoke tests and guarded activation for the December trial |

The launcher belongs at the queue root on PAVICS. The controller lives under
`releases/<release>/app/` beside `rust/rs_tile`. The sibling
`bcts-pg-lidar-2026-12-10/production/scripts/lidar/speed/fieldwork/` supplies
the two Python helpers represented by the staged `fieldwork/` folder. The
workspace also holds the original coverage inventory, licensed outlines,
plans, prior product references and receipts. A code export alone cannot
restart this queue. Keep those inputs, results and temporary LAZ files out
of Git. Rebuilding a Linux executable can change its hash, even when source
files match. A new executable needs its own validation and manifest.

## Reproduce the constrained worker comparison

[Aggregate measurements](benchmark/budget/budget-results.json) compare
the last cached block of the [Rust trial](#reproduce-the-rust-parsing-and-canopy-comparison)
with a new replay on the same 32 files. The earlier manifest is
[archived here](benchmark/budget/previous-engine.json). Keep all tile-level
data and the FAIB evidence on PAVICS.

1. From the workspace root, use a new private directory under `releases/`
   and put its basename without a newline in `PAUSE`. Use the Birdy Python
   environment, the same thread and Rust exports as `workspace/start.sh`
   and `PYTHONPATH` covering the new directory and workspace root. Staging
   requires the verified `points-ItPbah3t` baseline, the previous trial
   files and at least 700 GB free. The archived comparison targets that
   baseline and will refuse a different production manifest.
2. Copy `benchmark/budget/{check_faib,stage_pool,budget_trial}.py`,
   `release/{checkpoint,activate_budget}.py`, `workspace/{report,make_notebook}.py`
   and the new `app/parallel.py` as `candidate.py` to the new directory.
   Run `check_faib.py --index PATH` with pyshp on the pinned
   [FAIB distribution index](https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip)
   and save stdout without its trailing newline as `completed.json` there.
   Run `check_faib.py --audit` from the workspace root. The hash in the
   activation script pins the reviewed evidence. Review new inventory
   versions or different candidate sets before changing the pin.
3. Run `budget_trial.py --prepare` once. It copies the verified release,
   changes the controller and adjusts the replay's thread-count assertion.
   Run `stage_pool.py` to wait for idle transfers and validate the 32 LAZ
   files by SHA-256. Run `budget_trial.py --after` to wait for a paused
   queue and verified inputs. It acquires the queue lock and writes to
   temporary directories. Both timings must improve, hashes must match,
   and observed resource use must pass the checks in `budget_trial.py`.
4. Review the results. Run `activate_budget.py --checkpoint` and
   `activate_budget.py --apply` in separate processes. Activation checks the
   staged files, receipts, expected issues and priority set, removes the
   verified raw replay cache, then switches the launcher under the lock.
   The previous files remain under `previous/`. Follow the
   [restart instructions](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume).
   Back up the status notebook and its generator before refreshing an
   unchanged template. Keep any manual notebook edits.

## Check synthetic tiles locally

From `scripts/lidar/speed/pavics`, build the previous reader from commit
`1a3e102a` in a separate target directory. Install the
[LiDAR Python dependencies](../../requirements.txt) in your test environment.

```sh
set -e
scratch=$(mktemp -d)
python3 -B check_sources.py --stage "$scratch/staged"
mkdir "$scratch/control"
git -C "$(git rev-parse --show-toplevel)" archive 1a3e102a:scripts/lidar/speed/rs_tile Cargo.lock Cargo.toml src | tar -x -C "$scratch/control"
cargo build --release --locked --manifest-path "$scratch/control/Cargo.toml" --target-dir "$scratch/old"
cargo build --release --locked --manifest-path "$scratch/staged/rust/Cargo.toml" --target-dir "$scratch/new"
python3 -B benchmark/compare_readers.py "$scratch/old/release/rs_tile" "$scratch/new/release/rs_tile"
cargo test --release --locked --manifest-path "$scratch/staged/rust/Cargo.toml" --target-dir "$scratch/new"
python3 -B benchmark/compare_readers.py --axes "$scratch/old/release/rs_tile" "$scratch/new/release/rs_tile"
python3 -B benchmark/compare_mosaic.py
```

The test generates temporary LAS point formats 3 and 6 in LAZ files. It checks
decoded return order, borders, both rasters and the late-rounding path across
one and four threads, including partial blocks, overlap and withheld flags.
With `--axes` it also checks that dense UTM data uses the exact cache and
that a direct reload reproduces the original columns and both rasters.
The mosaic check reverses two overlapping rasters and verifies the higher
canopy at a seam, zero height, missing cells, CRS and identical file bytes.

## Reproduce the Rust parsing and canopy comparison

The [129-tile trial](benchmark/points/) compares the previous Rust reader
and canopy calculation with the proposed shortcuts. See the [method,
bounds and timings](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#dense-rust-parsing-and-canopy-trial).
The [aggregate measurements](benchmark/points/points-results.json)
exclude private plans, per-sheet timings, point clouds and products.

To reproduce the [16 December estimate](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#remaining-work-at-the-16-december-checkpoint),
run the following from the private queue root. The script reads only
the saved plans and checkpoint, makes 589 sequential public requests for
375-byte LAS headers and prints the weighted totals. It does not change
queue state. It estimates the checkpoint backlog even if processing has
since moved on.

```sh
T=releases/points-ItPbah3t
/opt/conda/envs/birdy/bin/python -B "$T/sample_backlog.py" --sample "$T/checkpoint.json"
```

Run the decision tests from this folder with `python3 -B benchmark/points/test_points.py`.
For the synthetic comparison, use a Python environment with `numpy`
and `laspy[lazrs]`. Use two different release binaries built with the
same toolchain. From the repository root, build the previous executable
from commit `87221cc8` and the candidate from this checkout.

```sh
scratch=$(mktemp -d)
crate=scripts/lidar/speed/rs_tile
git archive 87221cc8 "$crate" | tar -x -C "$scratch"
cargo build --locked --release --manifest-path "$scratch/$crate/Cargo.toml"
cargo test --locked --release --manifest-path "$crate/Cargo.toml"
cargo build --locked --release --manifest-path "$crate/Cargo.toml"
python3 -B scripts/lidar/speed/pavics/benchmark/points/compare_points.py \
  "$scratch/$crate/target/release/rs_tile" "$crate/target/release/rs_tile"
```

The full trial needs a private copy of the paused 16 December queue,
the 284 completed area records, partial MULDOE receipts and the PAVICS
Linux toolchain. Allow space for 116.63 GB of cached inputs and one
block of intermediate files above the normal 500 GB free-space guard.
Use an isolated copy to reproduce it without affecting production.

1. From the workspace root, create a fresh folder under `releases/`
   and export its absolute path as `T`. Use the Birdy environment with
   the numerical thread limits in the baseline launcher. Set
   `PYTHONPATH="$T:$PWD"` and leave both experimental switches unset.
   Copy `app/` and `rust/` including the pinned executable from
   `releases/range-vieuiwy_` to `$T`. Replace `$T/app/parallel.py` with
   [the capped controller](app/parallel.py) from this checkout. A fresh
   run uses two workers in all four blocks. The archived first block is
   included only in the original evidence.
2. Put `cache_points.py`, `points_trial.py`, `points_decision.py` and
   `build_points.sh` from [points](benchmark/points/) in `$T`. Add
   [range_checkpoint.py](benchmark/range/range_checkpoint.py) and
   `checkpoint.py`, `activate_release.py`, `activate_points.py`,
   `validate_release.py`, `decisions.py` and `resume_points.py` from
   [release](release/). Put the candidate `main.rs`, `guarded_cm.rs`
   and `canopy_bounds.rs` in `$T/proposed/`.
3. Run `sh "$T/build_points.sh" > "$T/compile.log" 2>&1`. The script
   verifies that an offline rebuild of the control matches the original
   binary before compiling the candidate. Then run
   `python -Bu "$T/points_trial.py" --check`.
4. On the isolated copy, set a fresh `PAUSE` marker containing the
   basename of `T` without a newline. Never replace a pending pause.
   Confirm that the saved issue matches the original MULDOE failure.
   The following commands take the controller lock in turn.

```sh
python -Bu "$T/cache_points.py" --stage &&
  python -Bu "$T/points_trial.py" --run &&
  python -Bu "$T/activate_points.py" --check
```

Review `points-results.json`. Each complete round can be reused with the
same checkpoint and binaries. An incomplete round must run again.
`--apply` repeats verification, hashes and removes the trial inputs,
and installs only an eligible selection. If no build qualifies, the queue
stays paused until the baseline binary has a CPU-limited launcher. Follow the [standard restart instructions](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume).
For an unattended trial, `--after` in place of `--run` waits for a
successful cache stage and `resume_points.py` handles both activation
checks and the single restart. Redirect the staging and trial processes
to `$T/cache.log` and `$T/trial.log` respectively. Do not also restart
the controller by hand.

The remaining sections document earlier experiments for offline analysis.
Their worker settings and restart scripts predate the current CPU limit.

## Reproduce the 100-tile transfer and Rust comparison

The [trial](benchmark/range/) uses three pairs of complete areas. The
[measurements](benchmark/range/range-results.json) contain aggregate
timings. Source URLs, per-tile hashes, raw point clouds, output rasters
and boundaries stay in the private workspace.

Run `python3 -B benchmark/range/test_range.py` from this folder for offline
checks. The tests reconstruct the measured modules with
[replay.py](benchmark/range/replay.py) in temporary storage. They cover
an interrupted connection on loopback, stale validators, ignored ranges,
truncated responses, the seventh transfer and rejection of inconsistent
or slower results.

To repeat the full trial, use an isolated copy of the PAVICS queue with
the `ahead-3wj3bm8l` release at commit `87d2271d`, the pinned executable,
the six original area outputs and the 16 December checkpoint. Allow space
for one pair of raw input sets, partial files and intermediate products
in addition to the 500 GB free-space guard. The trial makes two fresh
downloads per file and one real suffix request, about 222 GB plus retries.

1. From the queue root, create a fresh `releases/range-<id>` folder. Export
   its absolute path as `T` and use the Birdy environment and numerical
   limits in [start.sh](workspace/start.sh). Set `PYTHONPATH="$T:$PWD"`.
2. Copy the baseline `app/` and `rust/` to `$T`. Replace the two trial
   modules in the copy of `app/` with the bytes from `replay.staged()`.
   Put `range_checkpoint.py`, `range_trial.py` and `range_decision.py`
   from the trial folder at the top of `$T`, together with
   `checkpoint.py`, `activate_range.py`, `activate_release.py`,
   `decisions.py` and `validate_release.py` from [release/](release/).
3. Run `python -Bu "$T/range_trial.py" --check` to validate the source
   hashes and reference outputs. Confirm that the recorded queue issue
   is exactly the one in `range_checkpoint.py`. With no other pause in
   effect, put the basename of `T` in a new `PAUSE` file without a newline.
   Allow existing work to drain before continuing.

```sh
python -Bu "$T/range_checkpoint.py" &&
  python -Bu "$T/range_trial.py" --run &&
  python -Bu "$T/activate_range.py" --summary
```

The scripts acquire the queue lock and require assertions. The checkpoint
retains the unresolved footprint failure and checks every partial receipt.
Completed rounds can be reused under the same checkpoint and build. An
interrupted round must run again. The trial verifies the cached files
before deleting each block.

Review the result before applying changes. The release script reconstructs
the selected modules from the baseline and the measured code. It checks
the saved controller, executable, receipts and policy under the lock.
If one or more candidates passed, run `python -Bu "$T/activate_range.py" --check`
then repeat with `--apply`. Follow the
[restart procedure](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume).
A run without a winning candidate keeps the baseline launcher.

### Optional anonymous S3 test

On the paused copy, after all five settings have passed and before the
release switch, run `python -Bu "$T/s3_trial.py"` from the queue root.
Place [s3_trial.py](benchmark/range/s3_trial.py) beside the other trial
scripts. It uses the installed Boto3 client in unsigned mode and the
same HTTPS endpoint and bucket as the production URLs. No credentials
are required. Budget for three downloads of each of the 24 objects.
The [S3 measurements](benchmark/range/s3-results.json) are separate
from the controller decision.

## Reproduce the 40, 48 and 56 thread comparison

The [simultaneous multithreading trial](benchmark/smt/) tests whether
using both hardware threads on some cores improves throughput.
It requires a private copy of the
`ahead-3wj3bm8l` workspace at commit `cc250682`, including the original
four area products, the saved transfer proofs in `links-pgsyryan` and
the pinned Linux executable. Allow 500 GB free in addition to the cache. The benchmark
downloads about 76 GB once. All timed rounds read the same files.

1. Make a fresh `releases/smt-<id>` folder. Export its absolute path as
   `T`. Copy `release/checkpoint.py` and the Python files under
   `benchmark/smt/` into it. Use the Birdy environment and numerical
   thread settings in [start.sh](workspace/start.sh). Set
   `PYTHONPATH="$T:$PWD"` with the queue root as the working directory.
2. Run `python -Bu "$T/cache_smt.py" --check` first. With no other
   pause request in progress, create `PAUSE` containing the basename of
   `T` without a newline. Let the controller finish the active areas.
3. Run the following from the workspace root with assertions enabled.

```sh
python -Bu "$T/cache_smt.py" &&
  python -Bu "$T/smt_trial.py" &&
  python -Bu "$T/summary_smt.py"
```

Each script that processes tiles takes the queue lock. The trial waits
for six consecutive five-second CPU measurements with mean at most 55%
and maximum at most 60%, over 128 GiB available memory and more than 500 GB free.
The threshold reflects the observed background load on this shared host.
The normal pressure controls apply during each round. If a quiet window
does not arrive within 30 minutes the trial stops with completed rounds
saved. Run the trial again under the same checkpoint. Leave the raw
cache in place until all rounds pass the final integrity check.

Review `decision.json` against the individual block files. For this run
the [40-thread limit had the shortest total time](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#testing-48-and-56-threads).
When the 40-thread pool wins, `python -Bu "$T/resume_smt.py"` verifies the
checkpoint, retires this trial's pause and starts the original controller
once. A higher limit requires a separately checked release. Only the
aggregate [timings](benchmark/smt/smt-results.json) belong in the repo.
Use `python3 -B benchmark/smt/test_smt.py` for the offline tests.

## Reproduce the prefetch and Rust comparison

Use a private copy of the workspace at commit `d254bf4c` with its
`links-pgsyryan` engine, original products for areas 295 and 320 and
at least 500 GB free. A full comparison including confirmation downloads
about 125 GB. Never use a running controller's output directories as test
scratch.

1. Make a fresh `releases/ahead-<id>` directory, export its absolute path as
   `T`, and copy the previous `app/` and `rust/` into it. Save a separate
   copy of the previous Linux executable as `$T/pinned`. Use Birdy Python,
   the thread limits in [the launcher](workspace/start.sh) and
   `PYTHONPATH="$T:$PWD"` from the workspace root. Leave assertions enabled.
2. Stage the [trial scripts](benchmark/ahead/) at the top of `$T`, along with
   `checkpoint.py`, `decisions.py`, `activate_release.py`, `validate_release.py`
   and `activate_ahead.py` from [release/](release/). Copy the new
   [reporter](workspace/report.py) as `$T/candidate_report.py`. Use the
   app from `cc250682` with ten four-thread workers, a 24-tile window,
   a 240-second lead and two mosaic decode slots. Set both `FUSE_LAZ`
   and `SKIP_UNUSED_EDGES` to `True` in the isolated trial copy only.
   The harness changes the settings per round. For the initial timing
   estimate, reverse [clock.patch](benchmark/ahead/clock.patch) with
   `patch -R -p1` from the copy of `app/`. Save this version of
   `shared_workers.py` at `$T/original_workers.py`.
3. Build the candidate with the
   [Rust trial patch](benchmark/ahead/rust.patch) applied to a fresh copy
   of the previous crate with `patch -p1`. Keep the original lockfile, Linux
   toolchain and target flags. Run `cargo test --release --locked --offline`
   and `cargo build --release --locked --offline`, then place the resulting
   executable at `$T/rust/rs_tile` alongside its sources. Rebuild the
   control in a separate directory and check that it matches `pinned` first.
4. Create `PAUSE` only if absent, containing the new directory basename
   without a newline. Let the active areas drain. The benchmark obtains
   the queue lock and verifies the previous release. Run from the queue root.

```sh
python -Bu "$T/trial.py" --preflight &&
  python -Bu "$T/trial.py" &&
  python -Bu "$T/confirm.py"
```

The two fresh runs replay the previous and proposed download schedules on
the same 46 tiles. A temporary hard link to each of the first 33 inputs
keeps them available for three runs without network variability. The
harness checks SHA-256 before and after the cached rounds and removes
the links. A failed round preserves evidence for inspection. Confirm the
test has stopped before cleaning any remaining test inputs.

The follow-up specifically reproduces the observed case where the
12 × 3 confirmation had more retries than the baseline. On that branch,
rename the first `confirm.json` to `layout.json` in the test release,
apply `clock.patch` forward to `app/shared_workers.py` and run the
following commands from the same paused workspace. These steps require
one more fresh transfer of the same 41.56 GB. Preserve the first release
if using a second release directory for the follow-up. Copy only the
trial scripts, binaries, build sources and round files into the new
release, then obtain a new checkpoint under its own pause marker.

```sh
python -Bu "$T/activate_ahead.py" --checkpoint &&
  python -Bu "$T/steady.py" &&
  python -Bu "$T/activate_ahead.py" --check
```

The follow-up verifies the previous results and only changes the time
estimate for the last run. It uses the winning 10 × 4 schedule with
the pinned Rust build. Review the round records and selected settings.
`python -Bu "$T/activate_ahead.py" --apply` repeats the checks, installs
the selected release and retires this trial's pause marker. Resume once
with `sh start.sh`. A failed integrity check stops the switch.

For a local check of the experimental Rust code, use
`benchmark/compare_readers.py --ahead` and repeat with `--axes --ahead`
against the unmodified and patched executables. The command compares
temporary return and border files, ground and canopy rasters, and edge
rasters when requested. The active Rust source excludes this experiment.

## Reproduce the 85-tile comparison

Use an isolated copy of the private workspace with the `axes-6EuHalzc`
release from Git commit `8fb6ff79`, its unchanged plans and the original
products for operating areas 295, 320, 497 and 279. This comparison
downloads about 157 GB in total. It requires more than 500 GB free
before each round.

1. From the queue root, create a fresh release folder under `releases/`.
   Export its absolute path as `T`. Use Birdy Python, PATH and the numerical
   thread limits from [the launcher](workspace/start.sh) and export
   `PYTHONPATH="$T:$PWD"` for the checks. Keep assertions enabled.
2. Copy the baseline `app/` and `rust/` (including the pinned Linux executable)
   into the new release. Replace only `$T/app/production_tiles.py` with the
   download code from commit `d254bf4c`. Start with the baseline
   six-transfer worker module. Copy both [trial scripts](benchmark/links/)
   and the files `checkpoint.py`, `activate_release.py`, `validate_release.py`,
   `decisions.py` and `activate_links.py` from [release/](release/) into `$T/`.
3. Let the controller drain by creating `PAUSE` with the trial directory
   name as its entire contents, without a newline. The trial waits for
   `paused` and takes the queue lock. Each round uses empty temporary
   folders with no access to the controller's tile reuse index.

```sh
python -Bu "$T/transfer_trial.py" &&
  python -Bu "$T/activate_links.py" --checkpoint &&
  python -Bu "$T/activate_links.py" --check
```

4. Check `links_passed.json`, `transfers_passed.json`, `REPORT.md` and
   `checkpoint.json` in the new release. The first block uses six then ten
   transfers, and the second reverses the order. All input SHA-256 values
   must agree across the two limits. Every two-band tile and final CHM must
   also match production, including the readback checks. Ten must reduce
   summed wall time to the last valid download, the last completed tile
   and final readback without increasing retries. A tie keeps six.
5. To deploy, `python -Bu "$T/activate_links.py" --apply`
   rechecks under lock, installs the selected configuration and retires
   the owned pause marker. Follow the
   [restart procedure](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume).
   Existing manifests, the prior launcher and all product files remain
   available. Keep the detailed evidence on PAVICS.

## Reproduce the 59-tile comparison

Use the sources at commit `8fb6ff79` for this historical trial.
This trial compares against `pipeline-qo7Klnu4` at Git commit `1a3e102a`.
It needs the private queue, its reference products, and the matching fieldwork
helpers. Use a separate copy of the workspace. The comparison requires a
stopped controller, its queue lock and a pause marker owned by the trial.
The test files never belong under production `products/`. Keep at least
650 GB free before starting. Allow about 73 GB of downloads.

1. Use the queue root as the working directory and a new subdirectory of
   `releases/` as `T`. Export `T` as an absolute path. Use the same Birdy
   Python, `PATH`, thread limits and `PROJ_NETWORK` setting as
   [the launcher](workspace/start.sh). For these scripts only, set
   `PYTHONPATH="$T:$PWD"`. Use `python -Bu` with assertions enabled.
   Set the pause marker's entire contents to the trial folder name without
   a newline. Check the paused phase and the prior manifest before starting.
2. Stage the [Rust crate](../rs_tile/) under `$T/rust`. Run
   `cargo test --locked --offline --release` and
   `cargo build --locked --offline --release` with the same toolchain
   and preloaded dependencies. Use a separate target directory. Place the
   executable beside `Cargo.toml`. Save a JSON object mapping the relative
   paths of `Cargo.toml`, `Cargo.lock` and all files inside `src/` to
   their SHA-256 digests in `$T/build_sources.json`.
3. Place `benchmark/axes/cache_dense.py` at the trial root. Copy the other
   scripts from `benchmark/axes/` to `$T/bench/`. Copy the Python files
   from `release/` to the trial root. Copy `app/` into `$T/app/`.
   Put a copy of `production_tiles.py` in `$T/template/` with
   `CACHE_UTM = True`, `DIRECT_RETURNS = True` and
   `RAM_BUDGET = 16 * 2**30`. The candidate temporary GeoTIFF in
   `$T/app/canopy_only.py` must have `compress='none'`, with no predictor.
   The final COG options stay unchanged.
4. Run the following commands in order. The downloads can overlap the
   mosaic trial. The paired reads start as soon as the mosaics pass and
   validated inputs become available. The control and challenger for a
   given tile use the same four CPU cores in alternating order.

```sh
python -Bu "$T/cache_dense.py" >"$T/cache.log" 2>&1 &
downloads=$!
python -Bu "$T/bench/check_mosaics.py" >"$T/mosaic.log" 2>&1 &&
  python -Bu "$T/bench/paired_axes.py" >"$T/paired.log" 2>&1 &&
  wait "$downloads" &&
  python -Bu "$T/activate_axes.py" --checkpoint &&
  python -Bu "$T/bench/select_axes.py" &&
  python -Bu "$T/activate_axes.py" --check
```

5. Inspect `selection.json`, `areas_passed.json`, `REPORT.md` and the
   checkpoint for the selected build. The comparison requires all 59
   return files and borders, every original two-band tile and all three
   final CHMs to match. A setting changes only with less total elapsed time
   in its stage and a majority of paired wins. Exact file comparisons,
   readback and coverage checks run outside the projection and scratch
   timers. The mosaic wall times include final readback and hashing.
   No production file is replaced by `--check`. The release-specific
   `--apply` command validates again under lock, backs up the previous
   configuration and clears the owned pause marker. Follow the
   [restart steps](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume)
   and verify new receipts before removing any test copies.

The paired trial allows up to 32 GiB of anonymous scratch. Its production
template would allow up to 16 GiB across concurrent areas if that method
won. RAM lost to direct reads from disk, so the deployed `RAM_BUDGET` is
zero. Scratch files are disposable. The completed GeoTIFF and its verified
receipt are the restart point.

## Reproduce the 46-tile comparison

Use the sources at commit `1a3e102a` for this historical trial.

These comparison scripts depend on the frozen `dense-QBGbu1tB` controller,
its receipts for Snowshoe and Tranquille Lake and the December plans. Use a
fresh test release under the queue's `releases/` directory on an isolated
copy of that workspace. Set the queue root as the current directory and
put it on `PYTHONPATH`. Use the Python environment and numerical thread
limits from [start.sh](workspace/start.sh). Run with assertions enabled.
The benchmark deliberately refuses a different baseline or a live queue
without its own pause marker.

1. Put the two reader comparison scripts `compare_transfers.py` and `paired.py`
   at the test release root. Put the two Python files under `benchmark/tests/`
   into its `tests/` folder. Run `benchmark/prepare_order.py` with the
   baseline's `app/shared_workers.py` and a new destination
   `<test-release>/tests/priority_workers.py`. It verifies both input and
   output hashes and leaves the baseline intact.
2. Stage the tested Rust source at `<test-release>/candidate/rust/`. Build with
   `cargo build --release --locked --offline` with dependencies available,
   then place the resulting `rs_tile` beside `Cargo.toml`. The paired trial
   checks the candidate source hash before reading data.
3. On that copy, the controller must have drained its active areas. The
   `PAUSE` file contains the test release folder name with no newline.
   Run `compare_transfers.py` with output redirected to `transfer.log` inside
   the test release. Run `paired.py` alongside it. It keeps a link to the
   validated benchmark input and alternates reader order on the same cores.
   Budget about 88 GB of network traffic for both full passes and at least
   600 GB free on the workspace volume.
4. After both passes succeed, run `tests/compare_scheduling.py` from the
   workspace root using its full path. It times cached full tile processing
   in reverse order on the second area. Each policy must reproduce every
   two-band file and both final mosaics. It never writes to production products.
5. The December release scripts run from the test release root by absolute
   path, with the queue root still the working directory. In order, run
   `checkpoint.py`, `stage.py`, `validate_release.py` and
   `activate_release.py --check`. The last step prepares a manifest and report
   for review. Only `--apply` replaces the launcher, manifest, viewer and guide.
   It takes the exclusive lock and preserves the prior files in `previous/`.
   Use the [restart instructions](../../../../docs/research/lidar-pavics-chm-2026-12-15.md#check-progress-or-resume)
   and check the new receipts and worker count.
