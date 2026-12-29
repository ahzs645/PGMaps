# Canopy height models: LidarBC methods, FAIB's provincial CHM and the open maps (3 December 2026)

Which canopy height model to take from a LidarBC point cloud, how the published maps (Meta CHM v1
and v2, ETH 2020, SCANFI, ECHOSAT, UMD/GLAD 2020, NTEMS 2022) compare with it, and what BC's LiDAR-enhanced inventory (eVRI / LEFI) has
published so far. Every figure here was measured on a Google Colab VM with
`scripts/lidar/chm-compare/` (README there); the point clouds never left the VM.

## Short version

- **FAIB's CHM is a highest-return (p2r) raster at 1 m**, and lidR's p2r of the same LidarBC returns
  on FAIB's own Albers grid matches it on 90 % of cells exactly and within 10 cm on 97–99 %. Where FAIB
  has published nothing, PGMaps can make the same product from LidarBC's point cloud.
- **For a smoother canopy surface, take lidR's or lasR's pit-free or locally adaptive spike-free
  (`lspikefree()`).** Adaptive spike-free leaves the fewest within-crown dips and holds its mean height
  within 0.16 m down to a tenth of the pulses; p2r at 0.5 m needs the full density.
- **lidR, lasR and PDAL make the same canopy from the same heights** (within a centimetre for TIN
  and pit-free, and for lasR's spike-free; cell for cell for lasR's p2r). Their differences come from the ground
  step (up to 0.8 m on steep ground with few ground returns) and from defaults: lidR's `dsmtin()`
  and `pitfree()` take only the highest return per cell unless told otherwise, which alone moves a
  TIN by up to 4.7 m.
- **WhiteboxTools 2.4 is not interchangeable.** Its rasters carry no CRS, are anchored on the
  westernmost return and sit about a cell off; its pit-free measures edges in 3D. It also failed on a
  126-million-return tile without an error.
- **lasR 0.22 silently ignores filters written LAStools-style** (`"-keep_first"`); only its conditions
  (`keep_first()`, `"Z >= 2"`) work.
- **Speed:** p2r at 1 m from a 28-million-return tile on a 2-CPU VM took 28 s on a T4 GPU (PGMaps' own
  CuPy code), 76 s in lasR, 89 s in Whitebox, 106 s in lidR and 265 s in PDAL. The ground
  triangulation is the cost; the GPU's Delaunay does it in 8–10 s against 52–54 s in SciPy.
- **Process in 200 m chunks with a 20 m buffer**: boundary cells then agree with a whole-tile run to
  3 cm; a 10 m buffer does not.
- **Meta CHM v2 flattens the canopy**: about right on average (−1.3 to −1.6 m), but 8–10 m low on trees
  over 25 m and 3–10 m high on ground cover. Use it as a stand-mean height at 10 m, not a top height.
  ETH 2020 behaves as a top height at 10 m.
- **ECHOSAT is the closest open top height**: against the LiDAR's 95th percentile in 30 m blocks it
  is 2.5–3.2 m low with r 0.86–0.92 on all three tiles, where ETH 2020 manages r 0.60–0.64 and
  NTEMS 2022 and UMD/GLAD 2020 run 6–11 m low (**Third round: more maps**, below). None of the three
  sends CORS headers, so they are compared on Colab only.
- **In the app**, `/dev/lidar/maps/` sets the viewer's own Prince George tile beside Meta CHM v2 and
  ETH 2020, read live, with the same figures measured in the browser (**In the app**, below).
- **Omineca** holds 26,880 LidarBC point-cloud files on 22,935 map sheets, roughly a third of the
  region (**How many tiles in Omineca**, below).

## What BC's own CHM is

FAIB's _Provincial Lidar Forest Information Product Specifications_ (version 4.0, §3.2) make the
provincial CHM with LAStools: heights above a ground TIN (`lasheight -replace_z`), then the highest
return per 1 m cell (`lasgrid -highest`), noise (class 7) and withheld points dropped, heights clamped
below 0 and dropped above 80 m. That is a point-to-raster maximum at 1 m: lidR's `p2r()` at 1 m, run
here as `p2r_1m`. It is the reference every other figure in this note is measured against.

The same specification delivers, for each 1:2,500 map tile:

| Product                                 | Grid           | Contents                                                                                                                                                                                                                                             |
| --------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BEM/CHM (`_bem_chm_*.tif`)              | 1 m, BC Albers | band 1 bare earth (class 2 TIN, `blast2dem`), band 2 CHM                                                                                                                                                                                             |
| Canopy structure metrics (`_csm_*.tif`) | 20 m           | 60 bands: cover above 17 height fractions, return counts, mean, max, min, quadratic mean, skewness, kurtosis, SD, gap fractions (first and all returns under 1.3 m), percentiles 2–98, treetop statistics, Shannon entropy at 1, 5, 10 and 15 m bins |
| Treetops (`_treetops_*.shp`)            | points         | local maxima ≥ 4 m on a smoothed CHM (3 × 3 window), with CHM, BEM and DSM heights; dropped on terrain over 70° and within 20 m of transmission lines                                                                                                |

### FAIB's tile ZIP, file by file

Checked on 4 December 2026 against `bc_092K004211_xli_bcalb_20240203_20240203_FAIB.zip` (LidarBC
092K004 2.1.1, flown 3 February 2024, 18.5 MB). The ZIP holds seven files: two GeoTIFFs, a
treetop shapefile and a CSV describing the 60 metric bands.

**Names.** `bc_<sheet>_xli_bcalb_<first flight day>_<last flight day>_<product>_<made>`:

- `<sheet>` is the 1:2,500 map sheet in ten characters (`092K004211`).
- The two flight days are those of the source LAZ, which the index's `file` column names.
- `<made>` is when FAIB made that product, to the second (here 18 August 2026).
- The CSV's own timestamp is when its table was made.

**Grid.** The files cover the whole map sheet (1,807 × 1,409 m, 255 ha here), not a 1 km tile:

- Coordinates are NAD83(CSRS) BC Albers, with CGVD2013 heights written into the CRS as a compound system.
- Files are tiled 512 × 512 and deflate-compressed, `float32`, with NaN as no-data.
- There is no licence, author or processing record in any file's metadata.

| File                       | Grid                                                                                                                                                     | Contents (this tile)                                                                                                                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_bem_chm_*.tif` (16.8 MB) | 1 m, 1,807 × 1,409, overviews at 2 and 4                                                                                                                 | Band 1 `BEM`: ground 41.0–108.7 m, no-data on 50,131 cells (2.0 %, ground with no returns). Band 2 `CHM`: 0–54.7 m, no-data on 53,602 cells, 3,471 of them where there is ground; 0.04 % of cells are exactly 0 |
| `_csm_*.tif` (1.2 MB)      | 20 m, 90 × 70, on whole multiples of 20 m: its edges sit 8 m inside the sheet to the west and south, 1 m inside to the north and 1 m past it to the east | The 60 bands below. The 17 cover, 4 moment, 2 gap, 17 percentile and 4 entropy bands fill every cell. The 12 treetop bands are no-data on the 728 cells (12 %) with no treetop                                  |
| `_treetops_*.shp`          | 2D points, same CRS                                                                                                                                      | 33,031 treetops (130 per ha over the whole sheet), each at a 1 m cell centre. Fields `CHM` (4.0–54.1 m), `BEM` and `DSM`, in metres                                                                             |
| `CSM_stack_*_names.csv`    |                                                                                                                                                          | One row per band: number, name, source (point cloud or treetops), range and a description                                                                                                                       |

**The 60 bands, as the CSV names them:**

- **1–17** `chm_b02`…`chm_b98`. FAIB describes these as the "proportion of points … within the first 2 % of the height distribution", then 5 %, 10 % and so on up to 98 %. The values rise from a mean of 0.33 to 0.999. That matches LAStools' bincentiles: the share of returns below that fraction of the cell's highest return.
- **18** `chm_all`: returns per cell (1,999–31,762 here).
- **19–25** `chm_avg`, `chm_kur`, `chm_max`, `chm_min`, `chm_qav`, `chm_ske`, `chm_std`.
- **26–27** `cov_gap` and `dns_gap`: the share of first returns and of all returns under 1.3 m,
  says the CSV; the files match 1.37 m (below).
- **28–44** `chm_p02`…`chm_p98`: height percentiles.
- **45–56** `TTall`, `TTavg`, `TTkur`, `TTmax`, `TTmin`, `TTp25`, `TTp50`, `TTp75`, `TTp85`, `TTqav`, `TTske`, `TTstd`: statistics of the treetops in the cell.
- **57–60** `chm_vc0`…`chm_vc3`: Shannon entropy over 1, 5, 10 and 15 m height bins, from 0 to 1.

**What to know before using them:**

- **The two `qav` bands hold the mean of squared heights, in m², not a quadratic mean in metres.**
  They equal mean² + SD² to within 0.04 % (`chm_qav`) and 0.4 % (`TTqav`). `TTqav`'s minimum is
  16.08 = 4.01², which is why the CSV gives its range as 16–inf. Take the square root for the
  quadratic mean height.
- **Two errors in the CSV.** `TTp25`'s description says "below which 2 % …"; it is the 25th
  percentile. The ranges also do not always hold: `chm_ske` is listed as 0–inf but runs −6.35 to
  5.58, and `TTske` is listed only as "inf".
- **The treetops' `CHM` and `BEM`** are exactly the raster values at the treetop's cell, on every
  treetop. **`DSM` is not exactly `BEM` + `CHM`.** It differs by up to 0.63 m (by 0.21 m or less on
  99 %), so it comes from a surface of its own, which the specification does not name.
- **The 20 m grid counts more trees than the shapefile holds.** Its `TTall` adds up to 33,277
  treetops, 246 more than the shapefile, even though the grid covers slightly less of the sheet.
  The cause is not known. The metrics may count treetops from the 20 m buffer, or before the
  shapefile's 70° slope and transmission-line rules drop some. The extra treetops sit in 2 % of
  the cells; on the other 98 % the 12 treetop bands are made again exactly (below).
- **The index's summary columns** (`chmavg`, `chmmax`, `chmp85`, `covgap`, `TTavg` and `TTmax`,
  each with `_mu` and `_sd`) are the mean and SD of that band over the tile's 20 m cells. On this
  tile they agree with the file to within 0.04.

**How the metrics are made.** The specification (§5.3.1) prints the four `lascanopy` commands.
All four share the same settings:

- `-keep_class 1 3 4 5`: unclassified and vegetation returns only, so ground (class 2) is left out.
- `-drop_withheld`, `-clamp_z_below 0` and `-drop_z_above 90`, on 20 m cells with `-grid_ll 0 0`.

Each command then makes one group of bands:

| Command | Bands                                                                           |
| ------- | ------------------------------------------------------------------------------- |
| 1       | `-all -min -max -avg -std -ske -kur -qav`                                       |
| 2       | `-cov -dns -gap -p 2 5 10 15 20 25 30 40 50 60 70 75 80 85 90 95 98 -fractions` |
| 3       | `-height_cutoff 0 -b 2 5 … 98 -fractions`                                       |
| 4       | `-vci 1 5 10 15`                                                                |

Commands 1, 2 and 4 state no `-height_cutoff`, so they take LAStools' default of 1.37 m, which
lascanopy's README applies to every statistic ("All these statistical metrics only consider the
points above the height cutoff") but not to `-all` ("including those that are below the cutoff").
The 12 treetop bands (45–56) come from no printed command.

**Made again band by band (4 December 2026).** The 48 point-cloud bands were made from the raw
LidarBC point cloud on a T4 GPU in every reading the specification leaves open (point set, cutoff,
percentile rule, moment forms, gap cutoff, VCI bins and normalisation: 1,279 readings a tile,
`scripts/lidar/basics/metrics_gpu.py`), on FAIB's own grid, and each band compared with FAIB's
file (`compare_metrics.py`) on the cells one in from the tile's edge. FAIB rounds heights to
0.01 m and fractions to 0.001; "within one step" is within that. The treetop bands were made from
FAIB's treetops shapefile (`faib_treetop_bands.py`).

| Bands                   | The reading FAIB's file holds                                                                                                                  | Within one step, 092K004 2.1.1 / 093B097 4.3.3                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `chm_b02`…`b98`         | FAIB's classes from 0 m: the share of returns below each percentage of the cell's maximum                                                      | 74–99.7 % (mean 94.7 %) / 94–99.9 % (97.5 %)                                                                          |
| `chm_all`               | Every return of FAIB's classes, those under the cutoff too                                                                                     | 98.6 % / 97.0 % within 0.1 %                                                                                          |
| `chm_avg`, `min`, `max` | Returns at or above 1.37 m                                                                                                                     | 97.5, 97.1, 97.4 % / 95.7, 99.2, 97.8 %                                                                               |
| `chm_std`               | Above 1.37 m, the sample SD (n − 1)                                                                                                            | 99.3 % / 97.6 %                                                                                                       |
| `chm_ske`, `chm_kur`    | Above 1.37 m, m3 / (var × SD sample) and m4 / (var × var sample), var the population variance; kurtosis not the excess                         | 97.9, 93.5 % / 97.2, 95.1 %                                                                                           |
| `chm_qav`               | Above 1.37 m, the mean of squared heights                                                                                                      | 78.5 % / 82.1 % within 0.1 %                                                                                          |
| `cov_gap`, `dns_gap`    | First returns and all returns below 1.37 m (not the CSV's 1.3 m), over all of them                                                             | 98.5, 99.0 % / 97.8, 97.9 %                                                                                           |
| `chm_p02`…`p98`         | Above 1.37 m; linear, lower and inverted-CDF percentiles cannot be told apart with thousands of returns a cell                                 | 92–96 % / 91–96 %                                                                                                     |
| `chm_vc0`…`vc3`         | Shannon entropy of the returns above 1.37 m in 1, 5, 10 and 15 m bins counted from 1.37 m, over ln of the number of bins holding returns       | 92.6, 93.9, 96.5, 96.5 % / 95.2, 95.5, 94.3, 94.1 %                                                                   |
| `TTall`…`TTstd`         | FAIB's treetops (`CHM`): linear percentiles, sample SD, the same skewness and kurtosis forms; 0 for SD, skewness and kurtosis with one treetop | Every band exact on the 98 % of cells whose treetops are the shapefile's (092K004 2.1.1), but for `TTqav` on one cell |

The cells that miss by more than a step are close misses (correlation 0.99 or better, mean error
under 0.02 m): our heights are above a ground TIN read on a 0.25 m grid, LAStools' above the TIN at
each return, which moves a return near a bin edge or the cutoff. `chm_b02`, which turns on returns
within about half a metre of the ground, is hit hardest. The `chm_all` counts on 093B097 4.3.3 are
FAIB's on 97 % of cells, but FAIB's are higher by 114 returns a cell on average; nothing in the
LidarBC file is withheld, so the cause is not traced. All 1,279 readings took 61 s and 89 s of the
GPU's time; each tile in all 2.7 and 3.9 minutes, half of it reading the LAZ and moving it to BC
Albers on the CPU.

**How the treetops are made.** The specification (§5.2.1) gives the method:

- smooth the CHM;
- keep each cell that is the tallest of its 3 × 3 window and 4 m or more on the unsmoothed CHM;
- drop treetops on terrain over 70°, or within 20 m of a mapped BC transmission line.

It names the smoothing only as "a smoothed version of the CHM", and points to the lidR tutorial,
which uses a 3 × 3 median. Made again from FAIB's own CHM (`scripts/lidar/basics/faib_treetops.py`),
the smoothings give quite different results:

- **A 3 × 3 mean that skips empty cells** finds 99.3 % of FAIB's 33,031 treetops on 092K004 2.1.1,
  with 45 extra.
- **A 3 × 3 median** finds 20.7 %.
- **A Gaussian of one cell** finds 62.9 %.
- **No smoothing** finds 40.6 %.

The transmission lines are the public layer _BC Transmission Lines_
(`WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP`, Open Government Licence – BC). None comes within 1 km
of this sheet, so the 20 m rule is untested here.

FAIB's _Lidar Enhanced Forest Inventory_ delivery specification (May 2025, v2.1.4) names three tiers:

- Tier 1: the CHM at 5 m or finer updates leading-species height (`PROJ_HT1`).
- Tier 2: area-based models predict attributes at 20 m.
- Tier 3: adds species and stand delineation.

## What eVRI has published so far

There is no layer of LEFI project areas. The provincial LiDAR forest products are listed in the
_Provincial Lidar Forest Information Product Index_ (`FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip`
on `nrs.objectstore.gov.bc.ca/sihgte/`), read on 2 December 2026:

| Status                                  | 1:2,500 tiles |
| --------------------------------------- | ------------- |
| `faib_complete` (product ZIP published) | 20,390        |
| `faib_qa`                               | 9,670         |
| `analysis_ready`                        | 78,637        |
| `received_complete`                     | 8,779         |
| `water`                                 | 14,639        |
| All                                     | 132,115       |

- **Flight years:** every complete tile was flown in 2023 (7,179), 2024 (12,804) or 2025 (407). The
  2020 BCTS flights round Valemount (083D) have no products.
- **Where:** the most complete sheets are 094A, 093B, 092P, 093P and 093C.
- **Size:** a tile's ZIP is 7.8–19.1 MB (median 16.4 MB, 150 sampled), so the complete set is about
  313 GB. The index itself is a 13 MB shapefile.
- **Per-tile summary:** each index record carries the tile's CHM mean, max and 85th percentile, gap
  fraction and treetop heights (mean and SD), enough for a province-wide map without opening a ZIP.
- **Personal names:** the index names the processing and QA staff by IDIR. A copy for PGMaps keeps
  neither field.
- **Browsers cannot read it:** neither the index nor the ZIPs send CORS headers. A page can show them
  only from a copy (a bcdatamapper scraper), and per-tile products are read by a script.
- **Licence:** no licence is stated on the product pages; LidarBC itself is Open Government Licence –
  BC. Until FAIB states one, PGMaps republishes figures measured from the products, not the rasters.

## Methods compared

| Name              | Method                                                                    | Reference                                       |
| ----------------- | ------------------------------------------------------------------------- | ----------------------------------------------- |
| `p2r_1m`          | Highest return per 1 m cell                                               | FAIB spec v4.0 §3.2                             |
| `p2r_050`         | Highest return per 0.5 m cell                                             | lidR `p2r()`                                    |
| `p2r_050_sub`     | Each return a 0.15 m disc, then highest per cell                          | Khosravipour et al. 2014, lidR `p2r(subcircle)` |
| `p2r_050_fill`    | p2r with empty cells filled by a TIN                                      | lidR `p2r(na.fill = tin())`                     |
| `tin_050`         | Delaunay TIN of first returns                                             | lidR `dsmtin()`                                 |
| `pitfree_050`     | First-return TINs above 0–30 m, long edges dropped, maximum of the layers | Khosravipour et al. 2014, lidR `pitfree()`      |
| `pitfree_050_sub` | Pit-free with a 0.15 m subcircle                                          | as above                                        |
| `p95_20m`         | 95th percentile of first returns per 20 m cell                            | area-based approach (White et al. 2013)         |

Spike-free (Khosravipour et al. 2016) is not only LAStools' licensed `las2dem -spike_free`: lidR
4.3.3 has `spikefree()` and a locally adaptive `lspikefree()`, and lasR 0.22.0 has `spikefree`. Both
are in the second round.

## The libraries compared

Each library made the CHMs above from the same LidarBC tile on its own Colab VM of one shape (2 CPUs,
12.7 GB), in parallel lanes:

| Library                   | Version     | Ground (heights above it)                                                      | Canopy products                                  |
| ------------------------- | ----------- | ------------------------------------------------------------------------------ | ------------------------------------------------ |
| lidR                      | 4.3.3       | ground TIN interpolated at each return, 200 m chunks with a 20 m buffer        | every method above                               |
| lasR                      | 0.22.0      | ground TIN, heights transformed at each return                                 | p2r, TIN, pit-free                               |
| PDAL                      | conda-forge | `filters.hag_delaunay`: a local triangulation of the 10 nearest ground returns | p2r (`binmode`), a radius maximum                |
| WhiteboxTools             | 2.4.0       | ground TIN gridded at 0.5 m, each return read from its cell (`NormalizeLidar`) | block maximum, TIN, pit-free layers, its own DSM |
| GPU (PGMaps, CuPy 14.0.1) |             | ground TIN gridded at 0.25 m on the GPU, read bilinearly                       | p2r, subcircle, TIN, pit-free                    |

None of the libraries uses a GPU. The GPU lane is PGMaps' own implementation, written for this
comparison: the first round triangulated on the CPU (SciPy) and rasterised on the GPU.

## What the first round could not answer, and why

A review of the first round's scripts (2 December 2026) raised the points below. Each was checked
against the installed versions and the libraries' own source before being written here.

- **Different ground, different canopy.** The five lanes normalise heights five ways (table above),
  so a difference between two CHMs mixes the ground model with the canopy method. The second round
  separates them: every library's canopy step on the same normalised points, and the ground step
  measured on its own.
- **Same name, different input.** lidR's `dsmtin()` and `pitfree()` default to `highest = TRUE`:
  only the highest first return in each output cell is triangulated (`R/algorithm-dsm.R`). The other
  lanes triangulated every first return. The second round runs lidR both ways and compares the other
  libraries with `highest = FALSE`.
- **Whitebox's edge limit is 3D.** `LidarTINGridding` drops a triangle when its longest edge,
  measured with the heights (`max_distance_squared` over x, y and z), passes the limit; lidR
  measures edges in x and y only (`src/C_delaunay.cpp`). A 1 m edge rising 2 m is 2.24 m long to
  Whitebox and 1 m to lidR, so Whitebox's 1.5 m pit-free is a different method, not a copy.
- **Whitebox gives unknown returns a height of zero.** `NormalizeLidar` writes 0 for withheld and noise
  returns, and for a return whose ground cell and its eight neighbours are all empty
  (`whitebox-plugins/src/normalize_lidar/main.rs`). A cell with no canopy information can then read
  as 0 m. Its block maximum also skipped the 80 m cut the other lanes apply.
- **A failed run was recorded as done.** `engines_job.py` archived a run whatever its return code, and
  a later start skipped any site with an archive.
- **Timings were whole runs.** Each lane makes a different set of products, so its total time is not the
  time of any one method. The second round times one matched product (p2r at 1 m from the raw LAZ)
  with three repeats on one VM, beside each library's whole run.
- **Peak memory.** `ru_maxrss` of the children is the largest single process, not the tree's total,
  and the first round recorded no GPU memory.
- **The pit share** counted a dip only where the centre cell kept a height, so a hole that went to 0 m
  or to no data read as no pit. The second round reports within-crown dips, canopy gaps and missing
  cells separately.
- **Grid checks** compared the grids' origin and resolution, not their CRS or full transform.
- **GPU triangulation exists.** CuPy 14.0.1 has `cupyx.scipy.spatial.Delaunay`. The second round
  compares it with the first round's CPU triangulation.

The review also suggested PDAL's TIN (`filters.delaunay`, `filters.faceraster`, `writers.raster`),
which is in the second round, and lasR's Python interface (`pylasr` 0.17.4 is on PyPI), which is not:
it drives the same C++ engine as the R package the second round runs, so it would measure the same
code.

## Sources that are not in the comparison

- **NEON's CHM** (Earth Engine `projects/neon-prod-earthengine/assets/CHM/001`): NEON's airborne
  surveys of its US field sites only; nothing in BC.
- **UMD/GLAD 2019** (`Forest_height_2019_NAM.tif`) answered 404 on 3 December 2026; GLAD's 2020
  forest height (GLCLUC 2000–2020) is in the third round instead.
- **Pauls et al. 2024** (ICML, 10 m, 2020): no download found; the same group's ECHOSAT (third round)
  replaces it.
- **Canada's 250 m GEDI and ICESat-2 map** (2020, 4TU.ResearchData): a 250 m cell is wider than the
  comparison's blocks and about a tenth of a tile.
- **The Global Canopy Atlas** (University of Bristol, November 2026): 3,458 airborne LiDAR surveys
  gathered as 1 m canopy and ground models. A collection of references, like NEON, not a map; whether
  it holds any BC survey was not checked.
- **Earth Engine copies:** the Earth Engine copies of Meta v1, ETH and ECHOSAT are the same rasters the
  run reads directly, and Earth Engine needs a registered Cloud project.

## Results

### First round: what it showed before the second

Albreda (083D047, 28.06 million returns, 19.4 per m²) finished in every lane. Quesnel (093B097,
126.6 million returns, 53.8 per m²) finished in lidR and PDAL; Whitebox failed on it (below), and the
GPU lane was stopped after 17 minutes to free the VM for the second round's timing lane, since the GPU
lane's time on Albreda was already known to be almost all CPU triangulation.

Pairwise on Albreda, over cells both rasters fill:

| Product        | Pair             | Mean abs. difference | 99th percentile | Within 10 cm |
| -------------- | ---------------- | -------------------- | --------------- | ------------ |
| p2r 1 m        | PDAL vs GPU      | 0.50 m               | 4.5 m           | 51 %         |
| p2r 1 m        | PDAL vs Whitebox | 4.18 m               | 31.4 m          | 6 %          |
| p2r 0.5 m      | PDAL vs GPU      | 0.52 m               | 4.8 m           | 52 %         |
| p2r 0.5 m      | PDAL vs Whitebox | 3.50 m               | 30.5 m          | 8 %          |
| TIN 0.5 m      | GPU vs Whitebox  | 1.49 m               | 15.5 m          | 20 %         |
| pit-free 0.5 m | GPU vs Whitebox  | 1.74 m (−1.19 bias)  | 22.0 m          | 21 %         |

- **PDAL and the GPU agree to half a metre on a highest-return raster.** Both take the highest return
  in a cell; the half metre is their two grounds (PDAL's local triangulation of the 10 nearest ground
  returns against a 0.25 m gridded TIN read bilinearly). The second round's window A, with every
  library on the same normalised points, is what isolates the canopy step.
- **Whitebox's rasters are placed about a cell off.** Its p2r agrees best with PDAL's when shifted one
  cell down and one right (mean difference 1.7 m against 4.2 m unshifted), so the 4 m is mostly
  placement, not height. Its rasters also carry no CRS: they read as an unnamed engineering CRS, which
  the comparison now accepts only on an identical grid and records as `no crs`. The second round's
  fixture, a dozen returns with known cells, says where Whitebox puts each one.
- **Whitebox's TIN reaches far past the survey.** A third of Albreda's tile box lies outside the
  survey's footprint. Inside it every TIN product fills all but 0.03 % of cells; outside it, Whitebox's
  TIN draws heights over 37 % of the empty area and the GPU's over 14 %: long triangles bridged from
  the footprint's edge, which a TIN without an edge limit makes and a pit-free's 1.5 m limit should
  stop. Whitebox's pit-free also reads 1.2 m lower on average.
- **Whitebox failed on Quesnel without an error.** `LidarDigitalSurfaceModel` returned 0 (success) after
  1,427 s but wrote no file; every other product had been written. The run peaked at 11.4 GB of the
  VM's 12.7 GB. The first round's script then archived the run as done; the second round's records it
  as failed with the missing products named.
- **The pit-free method does what it claims.** On the GPU lane, pit-free cut within-crown dips that kept
  a height from 2,490 per hectare (TIN) to 1,250, and the number of separate canopy gaps under 2 m from
  63,900 to 12,700; the TIN's mean height was 1.8 m under the pit-free's.
- **A highest-return raster at 0.5 m leaves 6.3 % of the footprint's cells empty** at 19 returns per
  m² (PDAL, GPU and Whitebox alike), where the TIN products leave none. That is the case for a TIN,
  pit-free or a fill at 0.5 m at this density, or for p2r at 1 m.

### Second round: the fixture

`fixture.py` writes two small LAS files on a 10 m square whose correct rasters are known: 137 returns
placed in chosen cells, some exactly on cell boundaries, and 902 random first returns (9 per m², 25 of
them deep in the crown, and a 1 m pair that rises 2 m). Every library ran its canopy step on both.

- **lidR, lasR and PDAL make the same TIN.** All three agree with each other on every one of 377 cells
  and with the expected TIN on 370; the other 7 are within 8 cm.
- **The fixture's own answer was wrong at first.** SciPy's Delaunay, run at UTM coordinates (5,000,000
  m), lost enough precision to pick the wrong triangle and put the expected TIN metres off while the
  three libraries agreed to the millimetre. In local coordinates it matches lidR within 0.5 mm. The
  GPU lane already triangulated in local coordinates, so the first round's GPU products are not
  affected; any SciPy triangulation of LiDAR must subtract an origin first.
- **A return on a cell boundary goes to a different cell in PDAL.** lidR and lasR put it in the cell
  above (rows counted from the top), PDAL's `writers.gdal` in the cell below. With coordinates stored to the
  millimetre, about one return in 500 lies on a 0.5 m boundary in each direction, one in 250 on either.
- **lidR's and PDAL's pit-free are lidR's method exactly**: all 377 cells equal the pit-free built
  with edges measured in plan, and 9 differ by up to 10 m from one built with edges measured in 3D.
- **lasR 0.22 ignored every filter written LAStools-style.** Its filters are conditions (`"Z >= 20"`,
  or `keep_z_above(20)`), one per vector element, all of which must hold. A string such as
  `"-keep_z_above 20"` or `"-keep_first"` is accepted without a warning and keeps every point (902 of
  902 instead of 214), while a malformed condition fails; and `"Z >= 20 && ReturnNumber == 1"` as one
  string keeps none. So the first round's lasR script and the first pass of the second round's kept
  noise and withheld returns, never applied the 80 m cut, triangulated every return rather than first
  returns, and made every pit-free layer the same as the TIN with an edge limit. The fixture showed it:
  lasR's pit-free equalled its plain TIN on 31 cells where the layers above 2 m should have lifted it.
  The scripts now use lasR's conditions, checked on the fixture (each layer keeps only its returns;
  the 25 and 30 m layers are empty), and lasR's fixture and window steps ran again (`lasr-redo`): its pit-free now equals lidR's on all
  377 fixture cells. Its matched p2r timing never used the filters that were ignored.
- **Whitebox anchors its grid on the returns, not on whole metres.** On the fixture its rasters start at
  x = 500,000.104 m, the westernmost return, and its values sit about a cell from where their stated
  corner puts them: shifted one row and one column, 22 of 34 of its 1 m cells match the expected p2r,
  against none unshifted. Only 2 of 400 of its 0.5 m cells match under either boundary rule. Placing
  Whitebox's rasters by their header is therefore not enough to compare them cell for cell.

### First round: lidR against the others, and the open maps

lidR's whole-tile runs finished after the first round's other lanes (1,722 s on Albreda, 3,769 s on
Quesnel, all eight methods). Against lidR, the GPU lane's p2r at 1 m differs by 0.011 m on average
(99.5 % of cells within 10 cm); PDAL's by 0.49 m on Albreda and 0.036 m on Quesnel, the difference
being its ground, not its canopy step (second round, below). The GPU's TIN read 1.36 m lower than
lidR's and its pit-free 0.19 m lower, because lidR's `dsmtin()` and `pitfree()` default to
`highest = TRUE` (above) and the GPU lane triangulated every first return.

The published maps, against lidR's p2r on the same tile (heights in m; bias is map less LiDAR):

| Map                  | Compared at   | Albreda bias / MAE / r | Quesnel bias / MAE / r |
| -------------------- | ------------- | ---------------------- | ---------------------- |
| Meta CHM v2 (0.7 m)  | 1 m           | −1.26 / 7.71 / 0.56    | −1.61 / 4.41 / 0.74    |
| Meta CHM v2          | 10 m, maximum | −12.99 / 13.48 / 0.75  | −10.18 / 10.25 / 0.75  |
| Meta CHM v2          | 10 m, mean    | −1.26 / 5.32 / 0.72    | −1.60 / 2.49 / 0.90    |
| Meta CHM v1 (1 m)    | 1 m           | −5.45 / 9.20 / 0.57    | −2.29 / 5.24 / 0.64    |
| ETH 2020 (10 m)      | 10 m, maximum | −2.78 / 9.15 / 0.54    | +1.15 / 4.74 / 0.55    |
| FAIB CHM (1 m, 2023) | 1 m           | (no FAIB product)      | −0.01 / 1.05 / 0.95    |

- **Meta v2 flattens the canopy.** Its average height is about right (−1.3 to −1.6 m), but it reads
  short ground cover 3–10 m too high and tall trees too low: by LiDAR height class its bias runs from
  +10.2 m (0–2 m) to −10.3 m (25–80 m) on Albreda and from +3.0 m to −8.4 m on Quesnel. It is a
  usable stand-mean height at 10 m (r 0.90 on Quesnel's flatter, more even stands) and a poor
  top height (10–13 m low as a 10 m maximum). Meta v1 is the same pattern, 2–5 m lower again.
- **ETH 2020 is a canopy top height, not a mean.** It sits between the 10 m maximum and the 95th
  percentile of the LiDAR (+1.2 to −2.8 m against the maximum) and 9–10 m above the mean, with r near
  0.55 at both sites.
- **FAIB's CHM matches lidR's p2r** on Quesnel's tile (bias −0.01 m; the 1 m MAE is mostly the
  different grid, Albers against UTM, which the second round removes), and FAIB's bare earth matches
  lidR's DTM to 0.045 m MAE (RMSE 0.067 m).
- **SCANFI** (2020 and 2025, 30 m) was read on both tiles but has no figure here: the comparison
  reports at 1 m and 10 m only.

### Second round: the windows

Eight windows, four on each tile, chosen from the tile's own points by `select_windows.py` (150 m cores,
each read with a 30 m buffer): the tallest closed canopy (`dense`), the widest spread of heights
(`edge`), the steepest treed ground (`steep`) and the fewest ground returns under trees
(`sparse_ground`). Albreda's are old, very tall stands (mean top heights 27–44 m) on 27–41° slopes
with 13–20 first returns but only 0.8–1.9 ground returns per m²; Quesnel's are 12–27 m stands on
6–16° slopes with 22–32 first and 3.2–6.2 ground returns per m².

**Comparison A, the canopy step alone.** Every library read the same normalised returns (lidR's
ground TIN, noise and withheld dropped). Mean absolute difference from lidR, over the eight windows:

| Library  | p2r 1 m       | p2r 0.5 m     | TIN 0.5 m     | Pit-free 0.5 m            | Other                                            |
| -------- | ------------- | ------------- | ------------- | ------------------------- | ------------------------------------------------ |
| lasR     | 0.000         | 0.000         | 0.001–0.011 m | 0.000–0.001 m             | spike-free 0.003–0.012 m, adaptive 0.007–0.018 m |
| PDAL     | 0.016–0.045 m | 0.023–0.080 m | 0.002–0.012 m | 0.001–0.002 m             | radius max 0.13–0.38 m low (vs. subcircle)       |
| Whitebox | 1.8–4.3 m     | 1.2–3.9 m     | 1.0–4.6 m     | 1.0–3.7 m (0.6–3.0 m low) | its DSM 0.7–2.0 m from lidR's pit-free           |
| GPU      | 0.000         | 0.000         | 0.001–0.012 m | 0.000–0.002 m             | subcircle 0.005–0.016 m; GPU Delaunay ≤ 0.018 m  |

- **lidR, lasR and PDAL are interchangeable for p2r, TIN and pit-free.** lasR's p2r is lidR's cell for
  cell. PDAL's TIN and pit-free are within a centimetre; its p2r differs only at the cell-boundary
  returns the fixture found (3–8 cm on average, none of it bias).
- **PGMaps' GPU lane is lidR's method.** Its p2r is lidR's cell for cell, its TIN and pit-free
  within 2 cm, whether CuPy or SciPy triangulates (the GPU's Delaunay differs from the CPU's by at
  most 1.8 cm on average, and leaves the same within-crown dips). Its ground, a TIN gridded at
  0.25 m and read bilinearly, moves p2r by under a centimetre from lidR's TIN read at each return
  (comparison B). On the whole Albreda tile its timed p2r at 1 m differs from lidR's by 0.01 m on
  average (99.6 % within 10 cm), as does lasR's (0.003 m); PDAL's by 0.49 m, its ground.
- **Whitebox is not.** Its values are placed about a cell off (fixture, above), which on a tall
  canopy is metres, and its pit-free is a different method (3D edge lengths, above): it reads 0.6–3.0 m
  lower than lidR's and keeps twice the within-crown dips (4,355 a hectare against 2,134).
- **lasR is lidR, faster.** With its filters written as conditions, every lasR product agrees with
  lidR's to about a centimetre on all eight windows, from the raw points too (comparison B), since it
  builds the same ground TIN. With the filters it silently ignored, its pit-free had read 2.9–9.2 m
  low.

**Comparison B, each library from the raw points.** With its own ground, a library's p2r differs from
the same library's p2r on lidR's ground by:

| Library  | Albreda (steep, sparse ground) | Quesnel       |
| -------- | ------------------------------ | ------------- |
| lasR     | 0.00 m                         | 0.00 m        |
| PDAL     | 0.31–0.82 m                    | 0.03–0.09 m   |
| Whitebox | 0.16–0.28 m                    | 0.03–0.08 m   |
| GPU      | 0.005–0.007 m                  | 0.003–0.004 m |

The ground model matters only where ground returns are few and slopes steep: on Albreda's windows
PDAL's local triangulation of the ten nearest ground returns moves the canopy by up to 0.8 m on
average, on Quesnel's by under 0.1 m. lasR builds lidR's ground TIN, so its heights are lidR's.

**lidR's own options.** Against lidR's base product on the same window:

| Option                                           | Bias against the base product | Within-crown dips a hectare (mean) |
| ------------------------------------------------ | ----------------------------- | ---------------------------------- |
| TIN, every first return (`highest = FALSE`)      | base                          | 5,224                              |
| TIN, highest per cell (`dsmtin()` default)       | +1.1 to +4.7 m                | 3,037                              |
| Pit-free, every first return                     | base                          | 2,134                              |
| Pit-free, highest per cell (`pitfree()` default) | +0.26 to +0.57 m              | 1,948                              |
| p2r 0.5 m                                        | base                          | 3,219                              |
| p2r with a 0.15 m subcircle                      | +0.56 to +1.76 m              | 2,365                              |
| Spike-free (freeze 3 × pulse spacing)            | −0.6 to −3.0 m from pit-free  | 3,468                              |
| Locally adaptive spike-free (`lspikefree()`)     | +0.2 to +1.0 m from pit-free  | 1,445                              |

The defaults matter more than the library: lidR's `dsmtin()` with its default is up to 4.7 m higher
than the same call with `highest = FALSE`, more than any difference between libraries but Whitebox's.
Locally adaptive spike-free leaves the fewest within-crown dips of any method; fixed spike-free, with
the freeze distance the method's paper suggests, leaves more than pit-free and reads lower.

**Chunks and buffers.** lidR's catalogue cuts a tile into chunks, each read with a buffer. On a 400 m
box at Albreda's centre, chunked runs against the whole box at once, on cells within 5 m of a chunk
boundary:

| Buffer | Mean abs. difference (p2r / pit-free) | Cells identical | Interior cells identical |
| ------ | ------------------------------------- | --------------- | ------------------------ |
| 10 m   | 0.09–0.11 m                           | 92–94 %         | 98.5–99.5 %              |
| 20 m   | 0.03 m                                | 97–99 %         | 99.6–100 %               |
| 40 m   | 0.01 m                                | 99.3 %          | 99.8–100 %               |

The differences come from the ground TIN, which a chunk builds from its own buffer: 100 m and 200 m
chunks behave alike. A 20 m buffer is enough; 10 m is not on Albreda's sparse ground. The same 200 m
chunks moved 50 m off the box's corner (c200_b20_s50) did worse than aligned ones: 93–94 % of
boundary cells identical, and 1,082 left empty in pit-free.

**Pulse density.** On Albreda's dense and edge windows, every pulse kept or dropped whole (seeded),
each run from the ground up, against the full run:

| Pulses kept (first returns per m²) | p2r 0.5 m: bias, empty cells | Pit-free bias  | Spike-free bias  | Adaptive spike-free bias |
| ---------------------------------- | ---------------------------- | -------------- | ---------------- | ------------------------ |
| 50 % (about 8–10)                  | −1.1 to −1.2 m, 11–13 %      | −0.2 to −0.3 m | +0.03 to +0.07 m | −0.05 to +0.01 m         |
| 25 % (about 4–5)                   | −2.4 to −2.5 m, 30–34 %      | −0.6 to −0.7 m | +0.15 to +0.21 m | −0.08 to +0.02 m         |
| 10 % (about 1.6–2)                 | −3.5 m, 59–63 %              | −1.2 to −1.5 m | +0.44 m          | −0.16 to −0.08 m         |

p2r at 0.5 m needs the full density: at half the pulses an eighth of its cells are empty and it finds
two to three times as many treetops, most of them false (dips read as crowns). Pit-free sinks slowly
as density falls. Adaptive spike-free holds its mean height within 0.16 m down to a tenth of the
pulses, and still finds 73 % of the full run's treetops there. For older or sparser LidarBC surveys,
`lspikefree()` is the method to prefer.

**FAIB's method, on FAIB's grid.** lidR's p2r at 1 m of the same returns, moved to BC Albers and
gridded on FAIB's own cells, against band 2 of FAIB's CHM on two Quesnel windows: identical on 90 % of
cells, within 10 cm on 97–99 %, mean absolute difference 0.02–0.05 m and no bias. FAIB's CHM is a
highest-return raster at 1 m, as its specification says, and PGMaps can reproduce it from LidarBC's
point cloud wherever FAIB has not published one.

### Third round: more maps

ECHOSAT, UMD/GLAD's 2020 forest height and NTEMS 2022 were added to `compare_chm.py` and run on the
two first-round tiles and on the app's Prince George tile (093G086 4.4.4, flown 13 July 2024), with
`CHM_REFERENCE_ONLY=1`: lidR's p2r at 1 m (FAIB's method) is the only CHM made from the LiDAR, and
every map is measured against it (3 December 2026).

| Map                          | Cell | What it is                                                                         | Read on the VM                                                                                    |
| ---------------------------- | ---- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ECHOSAT (Pauls et al. 2026)  | 10 m | A vision transformer on Sentinel-1/2 and ALOS-2, trained on GEDI; 2018–2024        | The flight year's band, by byte range, from a 195 GB BigTIFF per Sentinel-2 zone (`T10U`, `T11U`) |
| UMD/GLAD 2020 (Potapov 2022) | 30 m | Landsat, calibrated to GEDI; metres, 0 where it maps no forest                     | One 10° tile by byte range (479 MB, uint8, no no-data value)                                      |
| NTEMS 2022 (Matasci 2018)    | 30 m | Landsat imputation from airborne LiDAR plots: the 95th percentile of first returns | NFIS's 10.3 GB ZIP, deflated, so downloaded once (38 min at about 5 MB/s) and unpacked on the VM  |

ECHOSAT stores centimetres in int16 with −9999 as no data and states no scale: the run divides by
100 and records the band, type and grid (`notes` in `summary.json`). All three cover every cell of all
three tiles. ECHOSAT's licence is CC BY 4.0, NTEMS's the Open Government Licence – Canada; none sends
CORS headers, so `/dev/lidar/maps/` cannot read them.

Each map's mean in a 30 m block against the LiDAR's 95th percentile in the same block, the height
NTEMS states it maps and the nearest to what ETH and ECHOSAT call canopy top height (bias / MAE / r in
m, map less LiDAR):

| Map                  | Albreda (2020)        | Quesnel (2023)      | Prince George (2024)  |
| -------------------- | --------------------- | ------------------- | --------------------- |
| ECHOSAT, flight year | −3.17 / 5.13 / 0.87   | −2.47 / 3.14 / 0.86 | −2.83 / 3.69 / 0.92   |
| ETH 2020             | −3.76 / 8.07 / 0.64   | +0.58 / 3.86 / 0.60 | −1.06 / 4.12 / 0.62   |
| SCANFI 2020          | −5.05 / 9.72 / 0.46   | −0.50 / 4.43 / 0.67 | −3.89 / 5.86 / 0.76   |
| UMD/GLAD 2020        | −10.89 / 12.49 / 0.51 | −6.90 / 7.30 / 0.61 | −11.26 / 11.43 / 0.70 |
| NTEMS 2022           | −6.89 / 12.02 / 0.23  | −5.78 / 7.50 / 0.48 | −10.07 / 10.58 / 0.69 |

And against the LiDAR's mean in the block, where Meta CHM v2 belongs:

| Map                  | Albreda             | Quesnel             | Prince George       |
| -------------------- | ------------------- | ------------------- | ------------------- |
| Meta CHM v2          | −1.24 / 4.12 / 0.81 | −1.60 / 1.97 / 0.95 | −4.30 / 4.41 / 0.96 |
| ECHOSAT, flight year | +9.63 / 9.93 / 0.70 | +6.74 / 6.77 / 0.86 | +5.28 / 5.34 / 0.92 |
| UMD/GLAD 2020        | +1.91 / 7.05 / 0.45 | +2.31 / 4.02 / 0.69 | −3.15 / 4.63 / 0.79 |
| NTEMS 2022           | +5.91 / 9.60 / 0.30 | +3.43 / 5.90 / 0.53 | −1.96 / 5.04 / 0.73 |

- **ECHOSAT is a top height, and the closest one.** It follows the LiDAR's 95th percentile with r
  0.86–0.92 and MAE 3.1–5.1 m, and against the 10 m highest it is −1.7 to −2.2 m (r 0.79–0.89) where
  ETH 2020 is −2.8 to +1.2 m (r 0.54–0.63). Like Meta it still compresses the range: by LiDAR height
  class it runs 2–6 m high on 0–5 m ground and 3–5 m low over 25 m. Its band is the flight year's,
  which ETH's 2020 and Meta's 2016–2020 imagery cannot match on the 2023 and 2024 tiles.
- **UMD/GLAD 2020 is low.** 7–11 m under the LiDAR's 95th percentile; GLAD's own page says the model
  saturates above 30 m, and Albreda's and Prince George's tallest stands are well above that.
- **NTEMS 2022 is the weakest at 30 m.** 6–10 m low against the 95th percentile it maps, r 0.23 on
  Albreda's steep old stands. Its cells are speckled (the quicklook shows single 30 m cells at 5 m
  beside cells at 35 m), as nearest-neighbour imputation from plots is; the README itself says it is for
  strategic monitoring, not operational management. The speckle runs across the whole Albreda tile,
  not only its cutblocks, so the two years between the flight and the map do not explain it.
- **Meta CHM v2's place is unchanged.** As a block mean it stays the closest (r 0.81–0.96); as a top
  height it is 11–14 m low (a 1 m map's block mean against the LiDAR's 95th percentile, which is not
  its own measure). On the Prince George tile the Colab figures repeat the app's (**In the app**,
  below): Meta v2 at 1 m −4.29 / 5.26 / 0.87 here against −4.19 / 5.18 / 0.87 there, the difference
  being lidR's ground against `process.py`'s.
- **Cost.** lidR's ground and p2r took 12 to 28 minutes a tile on the 2-CPU VM; every map read in
  under 6 s except NTEMS's first download.

## How fast

**One matched product.** Raw LAZ to heights to p2r at 1 m, the whole Albreda tile (28.06 million
returns), three runs each in turn on one Colab VM (2 vCPUs of an Intel Xeon at 2.0 GHz, 12.7 GB, a
Tesla T4). Each library uses its own ground step, so this is the time a person would wait for FAIB's
product from a LidarBC tile:

| Library                          | Runs (s)              | Median  | Peak memory                |
| -------------------------------- | --------------------- | ------- | -------------------------- |
| GPU (PGMaps, CuPy)               | 29.5 / 28.4 / 27.3    | 28.4 s  | 1.8 GB, 1.55 GB on the GPU |
| GPU with the CPU's triangulation | 73.1 / 73.5 / 71.5    | 73.1 s  | 1.7 GB, 1.09 GB on the GPU |
| lasR                             | 75.6 / 74.1 / 83.7    | 75.6 s  | 3.1 GB                     |
| WhiteboxTools                    | 88.0 / 88.8 / 91.5    | 88.8 s  | 1.9 GB                     |
| lidR                             | 104.2 / 105.7 / 112.3 | 105.7 s | 6.1 GB                     |
| PDAL                             | 269.8 / 264.7 / 265.1 | 265.1 s | 2.2 GB                     |

- **The ground triangulation is the cost.** On the GPU lane the ground Delaunay took 7.8–9.8 s on the
  T4 against 51.7–53.7 s in SciPy on the CPU; everything else (reading, gridding, normalising, the
  p2r) is a few seconds. CuPy's Delaunay refuses some near-collinear chunks ("extreme points close to
  coplanar"); the lane falls back to SciPy for those (3 of 35 chunks here) and records how many.
- **lasR is lidR's code made streaming.** The same ground TIN and the same p2r (cell for cell, above)
  in 72 % of the time and half the memory.
- **PDAL's `filters.hag_delaunay` is slow**: a triangulation per return, of its ten nearest ground
  returns. It is the one ground step here that does not build a TIN once.
- Memory is the peak resident size of the whole process tree, sampled every 0.5 s; the GPU's is the
  peak `nvidia-smi` reported above what was in use before the run.

**A whole area, three products.** `scripts/lidar/area-run` made the CHM, bare earth and slope for
all 122 tiles of the Eaglet operating area (BCTS Prince George, 14.71 billion returns, flown 2024–25)
on one Colab L4 VM (12 vCPUs, 53 GB): 3,188 s of processing, 0.217 s per million returns, with no
tile failed. Reading the LAZ was 39 minutes of the 53, the ground triangulation 6. Its median tile
(093J010 3.3.1, 107.86 million returns) took 34.8 s on the L4 and 93.1 s on a T4 VM with 2 vCPUs:
most of the difference is decompressing LAZ on the CPU. With downloads (three tiles at a time from
LidarBC's object store) the run took 5,394 s, so downloading, not the GPU, set the pace
(`docs/lidar-area-run.md`).

**The same method against FAIB's own files.** `scripts/lidar/basics` makes the bare earth, CHM and
slope class on FAIB's grid and compares them cell by cell with FAIB's file. It was run on two tiles
FAIB has finished, 092K004 2.1.1 and 093B097 4.3.3, on a T4 VM:

- **Bare earth:** within 5 cm of FAIB's on 99.95 % and 99.98 % of interior cells, 2.6 mm apart on
  average.
- **CHM:** within 5 cm on 97.1 % and 96.7 % of cells.
- **Slope class**, from both bare earths by the same code: the same class on 99.99 % and 99.97 % of
  cells once averaged over 11 m, and never more than one class apart.

The figures and timings are in `scripts/lidar/basics/README.md`.

**The whole province.** `area_estimate.py province` read the LAS header of every file in LidarBC's
index on 4 December 2026:

- **The province:** 143,488 map sheets (newest flight on each), 70.79 TB and 11,772 billion
  returns. 15 files could not be read.
- **FAIB's progress:** FAIB has finished 16 % of those returns.
- **The BCTS Prince George operating areas:** 1.94 % of the returns, none of them finished by FAIB.

At the area run's rates, the basics for the whole province take about 1,199 hours on one L4 VM with
downloads, or about 150 hours on eight. The eight-VM figure is untested, since it assumes LidarBC's
store keeps up with eight VMs downloading at once.

**Many products from one set of heights.** Each library's canopy products (p2r at 1 and 0.5 m, TIN,
pit-free and its layers, and its own extras) from the same normalised whole tile, after lidR's
normalisation (101 s): PDAL 379 s (5.1 GB), Whitebox 399 s (3.6 GB). lidR's and lasR's in-memory
canopy runs were killed by the VM at 11.3 GB (the whole tile and eight 0.5 m products at once), lasR's
again with its corrected filters; lidR's catalogue, which processes 200 m chunks, does the same work
in the first round's 1,722 s, and lasR would need the same.

The GPU lane made every product twice, triangulating once with SciPy and once with CuPy (4.2 GB, 1.2
GB on the GPU, 1,592 s in all):

| Step                          | SciPy (CPU) | CuPy (T4) | Chunks CuPy refused |
| ----------------------------- | ----------- | --------- | ------------------- |
| TIN of first returns          | 300 s       | 40 s      | 4 of 35             |
| Pit-free, eight layers        | 1,097 s     | 77 s      | 1–4 of 33–35 each   |
| Reading, p2r, every rasterise | 9 s         | 9 s       |                     |

With the GPU's triangulation the whole set of canopy products took about 125 s, a third of PDAL's or
Whitebox's; with SciPy's, 1,400 s. Chunks CuPy refuses go to SciPy, so the
GPU's time depends on how many it refuses.

**Whole runs, first round** (each library's full set of products, so not comparable product for
product):

| Library  | Albreda (28.1 M returns) | Quesnel (126.6 M returns)         |
| -------- | ------------------------ | --------------------------------- |
| lidR     | 1,722 s                  | 3,769 s                           |
| PDAL     | 322 s, 2.3 GB            | 1,412 s, 9.4 GB                   |
| Whitebox | 585 s, 3.7 GB            | failed (DSM not written), 11.4 GB |
| GPU      | 1,429 s, 3.5 GB          | stopped (CPU triangulation)       |

The first round's GPU time was almost all CPU triangulation (SciPy) of the TIN and the eight pit-free
layers, which the second round's GPU Delaunay replaces.

## In the app: the bundled tile against the maps

`/dev/lidar/maps/` (_Canopy vs maps_, `src/pages/dev-lidar/chmMaps/`) sets the LiDAR viewer's own
tile (LidarBC 093G086 4.4.4 near Prince George, flown 13 July 2024, 84.6 million returns) beside the
published maps over the same ground, on four linked maps with one crosshair. It runs in the browser
and reads nothing new from LidarBC:

- **The LiDAR** is the tile's `height-1m.tif`, which `scripts/lidar/process.py` makes as the highest
  return in each 1 m cell less the ground, the product FAIB publishes (above), masked as the canopy
  tool masks it.
- **Meta CHM v2 and ETH 2020** are read live over the tile through the shared raster readers
  (`src/lib/rasterSources/`) and drawn on their own cells in the block sheet's canopy classes.
  **Meta CHM v1** is listed but not read: its bucket sends no CORS headers, so the panel says so and
  points to its Colab figures, which the sidebar repeats.
- **The figures** come from `src/lib/lidar/chmMapComparison.ts`, which measures as `compare_chm.py`
  does: each map sampled at every LiDAR cell centre (nearest cell), cell for cell where the map is
  finer than 2 m, and in 10 m blocks as the map's mean against the LiDAR's mean and highest, a block
  counting when 90 % of its cells hold a value. A _Difference at 10 m_ view draws map less LiDAR by
  block.

On that tile (read 3 December 2026; bias / MAE / r in m, map less LiDAR):

| Map                  | Compared at         | Bias / MAE / r        |
| -------------------- | ------------------- | --------------------- |
| Meta CHM v2 (0.7 m)  | 1 m                 | −4.19 / 5.18 / 0.87   |
| Meta CHM v2          | 10 m, LiDAR mean    | −4.19 / 4.41 / 0.95   |
| Meta CHM v2          | 10 m, LiDAR highest | −11.31 / 11.36 / 0.85 |
| ETH 2020 (as served) | 10 m, LiDAR mean    | +6.77 / 7.57 / 0.70   |
| ETH 2020             | 10 m, LiDAR highest | −0.34 / 5.11 / 0.76   |

- **The same two behaviours as on Colab.** Meta CHM v2 runs low on tall trees (−0.1 m on 0–2 m
  ground to −8.4 m over 25 m, by the LiDAR's 10 m mean) and is closest as a stand mean; ETH 2020 is a
  top height (−0.3 m against the 10 m highest, +4.8 to +12.5 m above the mean below 25 m).
- **Part of Meta's low bias here is growth.** Its imagery under the tile is dated 30 September 2016 to
  9 May 2020 (its per-tile table), four to eight years before the LiDAR (Albreda's reached its 2020 flight; Quesnel's
  ended four years before its 2023 one). The view states each map's dates beside its panel.
- ETH 2020 arrives from Esri's tiled image service at about 5.5 m cells over this tile, finer than its
  own 10 m; it is compared in blocks only.

## In the browser: a folder of tiles

`/dev/lidar/tiles/` (_Canopy from your tiles_, guide `docs/lidar-tile-chm.md`) makes lidR's `p2r_1m`
from a folder of LidarBC tiles the person has downloaded, one tile at a time in a worker, decoding each
file chunk by chunk. On the Albreda tile it equals lidR 4.3.3's product in 99.75 % of cells (2.6 mm
mean difference; the rest at the survey's edge and on lidR's chunk lines). In headless Chrome on 4
vCPUs of a 2.1 GHz Xeon it made three 2020 tiles of 083D047 (107 million returns) in 318 s with their
edges joined; the Albreda tile took 58 s, against lasR's 76 s and WhiteboxTools' 89 s on the 2-vCPU
Colab VM above (a different machine, so a guide, not a race). Each worker holds about 0.9 GB.

## How many tiles in Omineca

LidarBC's tile index, counted 3 December 2026 against the Omineca Natural Resource Region's polygon
(`WHSE_ADMIN_BOUNDARIES.ADM_NR_REGIONS_SPG`), a tile counting when it touches the region
(`scripts/lidar/lidarbc_region_tiles.py`; the index grows as LidarBC publishes):

| Product                     | Files  | Map sheets | Boundary 1 km in / out |
| --------------------------- | ------ | ---------- | ---------------------- |
| Point clouds (LAZ, 1:2,500) | 26,880 | 22,935     | 26,487 / 27,243        |
| DEM, 1:2,500                | 19,740 | 19,739     | 19,449 / 20,058        |
| DSM, 1:2,500                | 19,740 | 19,739     | 19,449 / 20,058        |
| DEM, 1:20,000               | 240    | 222        | 239 / 242              |
| DSM, 1:20,000               | 57     | 57         | 57 / 58                |
| DSM, 1:10,000               | 0      | 0          | 0 / 0                  |

Point-cloud files by year flown: 2017 290, 2018 21, 2019 3,154, 2020 2,016, 2021 1,659, 2023 1,
2024 12,566, 2025 7,173; 3,945 sheets were flown more than once.

- **Area.** 22,935 sheets of 2.56 km² are about 58,700 km², an upper bound since edge sheets reach past
  the boundary, against the region's 157,500 km²: roughly a third of Omineca has LiDAR.
- **Size.** The index lists no sizes. At the 574 MB median of 093G's 2024 tiles
  (`LIDAR_BC_PRODUCTS`), the point clouds are about 15 TB, or 13 TB keeping one file per sheet;
  2019 tiles ran smaller (261 MB) and 2025 tiles larger (693 MB).
- **A canopy height model of all of it.** At the GPU lane's 28 s for a 1 m p2r of one tile (above),
  one pass over the 22,935 sheets is about 180 GPU-hours on a T4, before downloading.
