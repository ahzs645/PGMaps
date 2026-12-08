# Meeting FAIB's standard, faster: the field tests

Ten tests of whether the Rust tile engine (`../rs_tile/`) makes FAIB's products as FAIB makes them,
on more than FAIB's two reference tiles, and how fast a whole area can go. Every test runs on a GPU
VM (a T4 or an L4) or a CPU-only VM; point clouds, FAIB's files and results stay on the VM, and only
summary figures come back. The results are written up in
`docs/research/lidar-pipeline-speed-2026-12-06.md`, **Field tests**.

| Test                  | What it asks                                                                                                       | Script                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| 1. Wider FAIB sample  | Do bare earth and CHM agree with FAIB's on 24 finished tiles across flight years, densities, canopy and BEC zones? | `pick_tiles.py`, then `faib_sample_job.sh sample`            |
| 2. Residual CHM cells | Why is about one cell in ten not FAIB's?                                                                           | `residuals.py` (run by `faib_sample_job.sh sample`)          |
| 3. Every product      | FAIB's 60 metric bands on 20 m cells and its treetops, band by band, and their time                                | `rs_tile --metrics` (`../rs_tile/src/metrics.rs`)            |
| 4. File format        | Our files written as FAIB's are, property by property                                                              | `products_to_tif.py`, `compare_products.py`                  |
| 5. VRI summary        | The CHM summarised to VRI polygons for `PROJ_HT1`, each candidate statistic against the inventory                  | `vri_summary.py`                                             |
| 6. Largest tiles      | Peak memory on the province's largest tiles, before and after reading in pieces                                    | `faib_sample_job.sh largest`                                 |
| 7. Hide decompression | Decode the next tile while the last one's products are made                                                        | `area_rs_job.py` (`--read-only --dump-returns`, `--returns`) |
| 8. Cost per tile      | The same six tiles on a T4, an L4 and a CPU-only VM                                                                | `faib_sample_job.sh timing`                                  |
| 9. Border hand-over   | Pass each neighbour only its 20 m border (`--border-out`, `.border` neighbours), never the whole tile              | `area_rs_job.py --sequential N`                              |
| 10. Real area run     | About 120 finished tiles, downloads included                                                                       | `area_rs_job.py OUT --tiles 120`                             |

## What they found (8 December 2026)

- Tests 1–2: on 21 finished tiles the CHM is FAIB's to the centimetre in a median 89.5 % of cells,
  the bare earth in 95.2 %; positions on FAIB's centimetre lattice (`QUANTIZE=1`) and leaving out
  overlap returns (`DROP_OVERLAP=1`) take the median tile to 95.6 %.
- Test 3: height, share and summary bands agree in a median 98–99 % of cells; 96 % of FAIB's treetops
  are found.
- Test 4: every layout property matches; the CHM is now written to the centimetre, as FAIB's is.
- Test 5: the 95th percentile of the CHM over each treed VRI polygon is +0.3 m from `PROJ_HEIGHT_1`
  on average (mean absolute difference 3.7 m, 331 polygons).
- Test 6: the largest tile seen (487 million returns) peaks at 8.1 GB.
- Tests 7, 9, 10: borders cut the centre tile's time from 55 s to 14 s with the same products; 120
  tiles took 77 minutes on one L4, held by downloads.
- Test 8: per 100 million returns, 17 s on an L4, 30 s on 8 vCPUs (the cheapest), 65 s on a T4 with
  2 vCPUs.

## Files

- `pick_tiles.py OUT_DIR`: the province's tile sizes from a sample of LAS headers (`sizes.json`),
  the largest files (`largest.csv`) and a stratified pick of FAIB's finished sheets
  (`faib_pick.csv`). It reads only `map_tile`, `status`, `file` and the summary columns of FAIB's
  index, never its staff fields. Keep OUT_DIR outside the repository.
- `faib_sample_job.sh [largest|sample|all|timing]`: builds the engine and runs tests 6, 1–4 and 8.
  Needs `rs_tile/` (and `rs_tile_before/`, the engine before reading in pieces, for test 6),
  `fieldwork/` and the pick in `/content/pipe/out/pick/`.
- `products_to_tif.py`: `rs_tile`'s products as FAIB's two GeoTIFFs and treetops shapefile, the
  layout copied from FAIB's own files (`--like`) or FAIB's measured defaults.
- `compare_products.py`: our files against FAIB's: layout, bare earth and CHM by cell, the 60 bands,
  the treetops.
- `residuals.py`: each CHM cell that is not FAIB's, put down to the first cause that explains it
  (positions and heights on FAIB's centimetre lattice, overlap returns, the bare earth, a cell filled
  in one only).
- `vri_summary.py`: the CHM summarised to the treed VRI polygons inside a tile, read live from
  DataBC's WFS, each candidate statistic beside the inventory's `PROJ_HEIGHT_1`.
- `area_rs_job.py OUT`: an area run with downloads, decoding and products overlapped and borders
  handed over, against FAIB on every tile; `--sequential N` first times N tiles the plain way and
  the centre tile with whole neighbours against borders.

## Running them

Copy `rs_tile/`, `fieldwork/` and the pick to `/content/pipe` on the VM, start each job under `nohup`
from a short command, and read its log back. Each job deletes a LAZ once its tile is done.

```bash
python3 -I pick_tiles.py /content/pipe/out/pick
```

```bash
nohup bash /content/pipe/fieldwork/faib_sample_job.sh all > /content/fw.log 2>&1 &
```

```bash
nohup python3 -u /content/pipe/fieldwork/area_rs_job.py /content/pipe/out/area --tiles 120 --sequential 8 > /content/area.log 2>&1 &
```

The GPU path needs EGL on the VM: `faib_sample_job.sh` writes NVIDIA's vendor file and sets
`WGPU_BACKEND=gl`. Each run's peak memory is in its `rs_tile.json` (`memory`, after each step) and,
for test 6, from GNU `time -v` (installed by the job when missing).
