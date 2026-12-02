# Timber volume: how the estimates compare

Checked 2026-12-02. Three questions: do PGMaps' own volume implementations agree with each other; how
do VRI, the AVAST derivation, the ESA CCI biomass scenario and LiDAR compare with measured field
plots; and what does each give over whole areas where BC has published LiDAR products. Scripts:
`scripts/timber-volume-validation/` (see its README).

## 1. PGMaps against itself

The 093G086 stands near Prince George through every VRI volume implementation in the app
(`src/lib/forestry/timberVolume/crossCheck.test.ts`, run in CI):

| Implementation                                                                    | 17.5 cm, live  | 12.5 cm, live  | AVAST rules |
| --------------------------------------------------------------------------------- | -------------- | -------------- | ----------- |
| Timber volume core (`src/lib/forestry/timberVolume/`)                             | 36,795.9 m³    | 37,036.4 m³    | 36,316.6 m³ |
| AVAST tool's VRI fill (`src/pages/dev-avast/vriFill.ts`, its own Albers geometry) | within 0.1%    | within 0.1%    | within 0.1% |
| LiDAR volume page (`src/pages/dev-lidar/volume/vri.ts`)                           | same to the m³ | same to the m³ | –           |

AVAST's `CMM_m3ha` is VRI at 17.5 cm, live plus reported dead, on stands 60 years and older. The
shared rules reproduce it stand by stand (`VRI_AVAST_RULES`; **Rules → AVAST** in the page's
Settings). The one difference in method: AVAST counts a missing value as 0 m³/ha, the shared rules
keep it missing and say so. AVAST's own `TimberAnalysis_Base` geodatabase is a licensee file, not
public, so these tests use the derivation, not the file. Bring a block's AVAST export as a volume
layer (`CMM_m3ha`) to compare it directly.

## 2. Against measured plots

**Plots.** FAIB's ground plot compilations publish real coordinates for permanent (PSP), VRI and
supplementary plots; CMI, YSM and NFI plots are generalized and were not used. 1,046 such plots lie
inside the 20,386 LiDAR tiles with a published FAIB product archive. 150 were measured within 10 years
before to 2 years after the tile's flight; 2 harvested since and 1 without LiDAR metrics were
dropped, leaving **147** (Williams Lake, 100 Mile House, Quesnel, Dawson Creek, Fort St. John,
Mackenzie, Arrowsmith, North Island and others). The reference is each plot's compiled net
merchantable live volume (`VHA_NTWB_LS`, PSP `VHA_DWB_LIV`) at 12.5 cm, which is the quantity VRI
reports.

**LiDAR.** FAIB's products are a 1 m CHM, treetops and a 20 m canopy-structure stack (60 bands:
height percentiles, cover, skewness, treetop statistics). None is a volume layer. The stack's 3×3
cells round each plot were read straight from the tile archives.

| Estimate at the plot (m³/ha)                                     | n   | Bias        | RMSE       | R²   |
| ---------------------------------------------------------------- | --- | ----------- | ---------- | ---- |
| VRI `LIVE_STAND_VOLUME_125` (projected 2025)                     | 142 | −7 (−5%)    | 115 (70%)  | 0.61 |
| VRI under AVAST rules, against plot live + dead at 17.5 cm       | 147 | −28 (−16%)  | 161 (91%)  | 0.39 |
| ESA CCI biomass × 0.7 ÷ 0.4 (scenario), against net merchantable | 147 | +142 (+86%) | 249 (152%) | < 0  |
| ESA CCI scenario, against whole-stem volume                      | 147 | +94 (+44%)  | 251 (119%) | < 0  |
| Québec (Montmorency) LiDAR model transferred, uncalibrated       | 147 | +67 (+41%)  | 135 (83%)  | 0.49 |
| LiDAR model calibrated on these plots, 5-fold cross-validation   | 147 | +2 (+1%)    | 76 (46%)   | 0.84 |
| LiDAR model calibrated on these plots, leaving each TSA out      | 147 | +1 (+1%)    | 82 (50%)   | 0.81 |

The calibrated model is `m³/ha = b0 + b1·p95 + b2·p95·cover + b3·cover + b4·σ` on the stack's
`chm_p95`, `1 − cov_gap` and `chm_std`. Robustness:

| Subset                                                        | LiDAR (calibrated, held out) | VRI 12.5          |
| ------------------------------------------------------------- | ---------------------------- | ----------------- |
| Interior plots only (n = 128)                                 | RMSE 55%, R² 0.60            | RMSE 78%, R² 0.20 |
| Measured within 6 years before to 2 after the flight (n = 93) | RMSE 46%, R² 0.82            | RMSE 76%, R² 0.50 |
| One 20 m cell instead of 3×3                                  | RMSE 63%, R² 0.71            | –                 |

VRI's bias by TSA ranges from −143 m³/ha (North Island) to +71 m³/ha (Dawson Creek). Small samples:
these describe these plots, not the TSAs.

**What this says.**

- VRI is close to unbiased on average here, but any one stand can be far off. Its errors are those
  of a polygon average applied to a point.
- The AVAST derivation is lower still against live + dead plot volume: it drops stands under 60
  years and dead volume VRI does not report.
- The CCI biomass scenario overestimates merchantable volume by 40–90% with no skill at the plot.
  It stays a labelled scenario, never a fallback for VRI.
- A model carried over from elsewhere is biased (+41%). LiDAR beats VRI only once it is calibrated
  on local plots, and then clearly: about half VRI's error held out by TSA.
- Plot error is the worst case. Over a block, random errors average down and the bias is what
  remains: both VRI and the calibrated LiDAR model are within ±5% on average here.
- Caveats: plots are 0.04–0.1 ha against a 0.36 ha window, PSPs are not a random sample, plots
  were measured up to 10 years before the flight, and VRI is projected to 2025. All of these push
  errors up, for every method alike.

## 3. Over whole tiles

The calibrated model (interior plots only) made a 20 m volume GeoTIFF for the three tiles holding
the most plots. Each was imported into `/dev/forestry/timber-volume` with the tile's footprint,
exactly as a user would. The page's totals match rasterio's to the m³
(`lidarTile.test.ts`).

| Tile       | Near                    | VRI                   | LiDAR model           | On ground both cover | CCI scenario |
| ---------- | ----------------------- | --------------------- | --------------------- | -------------------- | ------------ |
| 093N040214 | north of Fort St. James | 202 m³/ha (37,979 m³) | 128 m³/ha (27,248 m³) | −32%                 | 362 m³/ha    |
| 092I093344 | Clinton                 | 45 m³/ha (8,320 m³)   | 52 m³/ha (12,054 m³)  | +11%                 | 46 m³/ha     |
| 093B030122 | Williams Lake           | 208 m³/ha (49,002 m³) | 187 m³/ha (45,050 m³) | −5%                  | 422 m³/ha    |

Two tiles agree within the plot model's own error. Where they part (093N040214), the LiDAR surface
sees less volume than the inventory claims, the pattern of a stand changed since VRI's last update or
an inventory label that is high. That is what a local LiDAR layer is for. The CCI scenario doubles
VRI wherever stands are tall.

## 4. What changed because of this

- **EPSG:3153** (NAD83(CSRS) BC Albers), the grid of every FAIB LiDAR product, now reads in the
  shared raster sources (`src/lib/geo/projectedCrs.ts`). Before, an imported provincial LiDAR
  surface failed with "not a CRS PGMaps reads".
- **Rules presets** in the timber volume page: as published, AVAST, Prince George TSR.
- **Coverage** counts only ground with no value as missing. Non-treed ground the rules leave out on
  purpose is known.

## Is there published LiDAR volume to test against?

Not in a form that can be read today.

- The provincial LiDAR forest product index (132,115 tiles; 20,390 `faib_complete`) delivers
  CHM, treetops and the structure stack, not volume. The nearest finished tiles to Prince George
  are about 100 km south (093B). The tiles over the 093G086 example are `analysis_ready` with no
  archive yet.
- FAIB's LEFI delivery specification (June 2025) describes Tier 2 area-based 20 m rasters,
  including whole stem and net merchantable volume, to be "made publicly available through FAIB".
  No such layer was found in the object store or the BC Data Catalogue.
- Licensee LEFI products (for example Boundary TSA) are not public.

When a Tier 2 volume raster appears, it imports as is: a 20 m GeoTIFF of m³/ha in EPSG:3153 or 3005.
