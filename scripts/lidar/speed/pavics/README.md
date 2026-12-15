# PAVICS BCTS canopy queue

This is the source mirror for the private, resumable provincial run on PAVICS.
See the [production notes](../../../../docs/research/lidar-pavics-chm-2026-12-15.md)
for coverage, output definitions, measurements, monitoring and restart instructions.
The [earlier scaling trial](../../../../docs/research/lidar-pavics-scaling-2026-12-11.md)
used a different workload.

## Check the mirror

Run from the PGMaps root with Python 3.11 or newer and `patch` on the path.

```sh
cd scripts/lidar/speed/pavics
python3 -B check_sources.py
python3 -B test_release.py
```

The first command checks the Linux release manifest against the Python sources,
the Rust source, the launcher's release path and the selected settings. It stages the
PAVICS variant of the raster writer in a temporary directory and verifies its
SHA-256. The second checks the worker limits and release decisions without
contacting PAVICS. For a source-only copy in a new folder, pass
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

## Check synthetic tiles locally

From `scripts/lidar/speed/pavics`, reconstruct the control from the original
commit plus the first release's early return. The hash check pins that source
before building. Use a separate target directory per build. Install the
[LiDAR Python dependencies](../../requirements.txt) in your test environment.

```sh
set -e
scratch=$(mktemp -d)
python3 -B check_sources.py --stage "$scratch/staged"
cp -R "$scratch/staged/rust" "$scratch/control"
python3 -B - "$scratch/control/src/main.rs" <<'PY'
import hashlib, pathlib, subprocess, sys
src = subprocess.check_output(["git", "show", "d8ae306c:scripts/lidar/speed/rs_tile/src/main.rs"])
start = b"    fn on_quantum(&self, v: f64) -> f64 {"
src = src.replace(start, start + b"\n        if !self.round_after { return v; }")
assert hashlib.sha256(src).hexdigest() == "a01753d36275bfdab053fc26209ab14b8b5a90736f802726584be56d1a3b06f0"
pathlib.Path(sys.argv[1]).write_bytes(src)
PY
cargo build --release --locked --manifest-path "$scratch/control/Cargo.toml" --target-dir "$scratch/old"
cargo build --release --locked --manifest-path "$scratch/staged/rust/Cargo.toml" --target-dir "$scratch/new"
python3 -B benchmark/compare_readers.py "$scratch/old/release/rs_tile" "$scratch/new/release/rs_tile"
python3 -B benchmark/compare_mosaic.py
```

The test generates temporary LAS point formats 3 and 6 in LAZ files. It checks
decoded return order, borders, both rasters and the late-rounding path across
one and four threads, including partial blocks, overlap and withheld flags.
The mosaic check reverses two overlapping rasters and verifies the higher
canopy at a seam, zero height, missing cells, CRS and identical file bytes.

## Reproduce the dense trial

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
