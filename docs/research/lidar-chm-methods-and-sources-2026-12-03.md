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

Spike-free (Khosravipour et al. 2016) is LAStools' licensed `las2dem -spike_free` and is not run.

## Sources that are not in the comparison

- **NEON's CHM** (Earth Engine `projects/neon-prod-earthengine/assets/CHM/001`): NEON's airborne
  surveys of its US field sites only; nothing in BC.
- **UMD/GLAD 2019:** `Forest_height_2019_NAM.tif` answered 404 on 3 December 2026.
- **NTEMS 2022:** NFIS serves it as WMS only.
- **Earth Engine copies:** the Earth Engine copies of Meta v1 and ETH are the same rasters the run
  reads directly, and Earth Engine needs a registered Cloud project.

## Results

_Pending: the Colab run of both sites is in progress._

## How fast

_Pending: the Colab run of both sites is in progress._
