# Canopy height models: LidarBC methods, FAIB's provincial CHM and the open maps (3 December 2026)

Which canopy height model to take from a LidarBC point cloud, how the published maps (Meta CHM v1
and v2, ETH 2020, SCANFI) compare with it, and what BC's LiDAR-enhanced inventory (eVRI / LEFI) has
published so far. Every figure here was measured on a Google Colab VM with
`scripts/lidar/chm-compare/` (README there); the point clouds never left the VM.

## Short version

_Pending: the Colab run of both sites is in progress._

## What BC's own CHM is

FAIB's _Provincial Lidar Forest Information Product Specifications_ (version 4.0, §3.2) make the
provincial CHM with LAStools: heights above a ground TIN (`lasheight -replace_z`), then the highest
return per 1 m cell (`lasgrid -highest`), noise (class 7) and withheld points dropped, heights clamped
below 0 and dropped above 80 m. That is a point-to-raster maximum at 1 m: lidR's `p2r()` at 1 m, run
here as `p2r_1m`. It is the reference every other figure in this note is measured against.

The same specification delivers, for each 1:2,500 map tile:

| Product                                 | Grid           | Contents                                                                                                                                                                                                                                         |
| --------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BEM/CHM (`_bem_chm_*.tif`)              | 1 m, BC Albers | band 1 bare earth (class 2 TIN, `blast2dem`), band 2 CHM                                                                                                                                                                                         |
| Canopy structure metrics (`_csm_*.tif`) | 20 m           | 59 bands: cover above 17 height fractions, return counts, mean, max, min, quadratic mean, skewness, kurtosis, SD, gap fractions (first and all returns under 1.3 m), percentiles 2–98, treetop statistics, Shannon entropy at 1, 5 and 10 m bins |
| Treetops (`_treetops_*.shp`)            | points         | local maxima ≥ 4 m on a smoothed CHM (3 × 3 window), with CHM, BEM and DSM heights; dropped on terrain over 70° and within 20 m of transmission lines                                                                                            |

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
- **UMD/GLAD 2019:** `Forest_height_2019_NAM.tif` answered 404 on 3 December 2026.
- **NTEMS 2022:** NFIS serves it as WMS only.
- **Earth Engine copies:** the Earth Engine copies of Meta v1 and ETH are the same rasters the run
  reads directly, and Earth Engine needs a registered Cloud project.

## Results

### First round: what it showed before the second

Kimberley (083D047, 28.06 million returns, 19.4 per m²) finished in every lane but lidR's whole-tile
catalogue run, which was still running when this was written. Quesnel (093B097, about seven times the
returns) finished in PDAL; Whitebox failed on it (below), and the GPU lane was stopped after 17
minutes to free the VM for the second round's timing lane, since the GPU lane's time on Kimberley was
already known to be almost all CPU triangulation.

Pairwise on Kimberley, over cells both rasters fill:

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
- **Whitebox's TIN reaches far past the survey.** A third of Kimberley's tile box lies outside the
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
  the 25 and 30 m layers are empty), and lasR's fixture and window steps run again (`lasr-redo`).
  Its whole-tile canopy timing ran with the ignored filters; its matched p2r timing did not.
- **Whitebox anchors its grid on the returns, not on whole metres.** On the fixture its rasters start at
  x = 500,000.104 m, the westernmost return, and its values sit about a cell from where their stated
  corner puts them: shifted one row and one column, 22 of 34 of its 1 m cells match the expected p2r,
  against none unshifted. Only 2 of 400 of its 0.5 m cells match under either boundary rule. Placing
  Whitebox's rasters by their header is therefore not enough to compare them cell for cell.

## How fast

_Pending: the Colab run of both sites is in progress._
