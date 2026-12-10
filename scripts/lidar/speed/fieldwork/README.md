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

## Getting closer to FAIB (9 December 2026)

- Positions on FAIB's centimetre lattice (`QUANTIZE`, default 0.01), overlap returns left out
  (`DROP_OVERLAP`, default on), a return on a row's edge in the row above (`CELL_EDGE`, default up)
  and only the tile's own returns in the CHM (`NEIGHBOUR_CHM`, default off) are now `rs_tile`'s
  defaults. On the 21 tiles the CHM is FAIB's to the centimetre on a median 98.9 % of the cells both
  fill (98.0–99.5 %, was 74–95 %), within 10 cm on 99.91 %; the bare earth 97.4 % (was 95.2 %).
- The three tiles that stayed at 78–82 % were water: FAIB masks sea, lakes and open wetland water out
  of its CHM, which we fill (373,000–436,000 cells a tile). Neither `-kill` on long triangles nor any
  threshold read from the returns (`water_probe.py`) reproduces it. Not adopted.
- Not kept: leaving ground returns out of the CHM (FAIB keeps them), keeping a position on its own side
  of the metre (no change), heights read before rounding (`ROUND_AFTER`, worse), single-precision TIN
  positions (`TIN_F32_ABS`, far worse). Exact storage (`EXACT`, `QUANTIZE_Z`) and another
  triangulation (`tin_variance.py`) change nothing.
- Left: 1 cm of height where FAIB's returns sit about 0.2 mm south of ours. `ALBERS_SHIFT=0,-0.0002`
  (metres) or `TM=snyder ALBERS_SHIFT=0,-0.0001` (Snyder's inverse UTM, two thirds of the offset)
  raise the median tile to 99.4–99.5 %; kept as settings for comparing with FAIB, not the default.
- `closer_job.py --variants` names every rule tried (`nows…` shifts, `nowtm…` Snyder, `nowk…` kill).
- `faib_sample_job.sh` sets the old rules explicitly, so the 8 December figures stay reproducible.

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
- `area_products_job.py OUT --shp FILE --field F --value V`: the bare earth and CHM of every LidarBC
  tile under one polygon of a shapefile (the latest flight of each tile, neighbours' 20 m borders for
  the ground), each tile written to OUT as it finishes, then mosaics clipped to the polygon plus
  `--buffer-m`. `--part I/N` makes one N-th of the tiles, so N machines share a run and a lost machine
  loses one tile; tiles already in OUT are skipped. `--only FILE --label L` makes only the listed tiles of a part, so idle
  machines can take a slow part's last tiles (each under its own label). `--mosaic-only` joins the parts' `tiles_part*.csv`
  and `run_part*.json` (download, read and product seconds per tile, the machine) into `tiles.csv`,
  `run.json` and a README, and builds `bem.tif` and `chm.tif`. Keep the shapefile, its values and OUT
  outside the repository.
  `--format` sets how the measured rasters are stored (LERC + DEFLATE within 5 mm by default),
  `--plan` lists the tiles still to make. The whole pathway is `docs/lidar-area-products.md`.
- `run_area_products.py --shp FILE --field F --value V [--value ...] --drive FOLDER`: the launcher
  for that pathway: starts the VMs, builds the engine on each, waits for Drive consent, hands out
  each area's tiles and shares a slow machine's, then the mosaics and records. Resumable from its
  state folder (keep it outside the repository).
- `compare_tile_dirs.py A B OUT.json`: the same tiles made two ways (the GPU and the CPU path, say),
  compared as written: the share exactly equal, within 0.5, 1 and 10 cm, and cells one fills and the
  other leaves empty.
- `storage_formats.py TILES OUT.json`: each tile's bare earth and CHM written again with every
  open-source GeoTIFF codec GDAL offers (PackBits, LZW, DEFLATE, ZSTD at three levels, LZMA, LERC
  lossless and with a 5 mm bound, JPEG-XL), as float32 metres and as whole centimetres with a 0.01
  scale; the bytes against today's, the seconds to write and read, the largest difference read
  back, and whether empty cells stay empty.
- `closer_job.py OUT --centres A,B --variants ... --trace NAME`: each rule above on and off for the
  named tiles (with their borders where a variant needs them), against FAIB; `--trace` runs
  `trace_faib.py` on one variant.
- `trace_faib.py`: each CHM cell that still differs, traced to the returns under it (FAIB's top return
  left out, on a cell's edge, in the next cell, or no return that matches).
- `closer_summary.py OUT`: Markdown tables from `closer_job.py`'s files.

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
