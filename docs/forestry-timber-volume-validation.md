# Timber volume: how the estimates compare

First pass 2026-12-02 (`b40aed7`); corrected the same day after an independent audit and follow-up
benchmark (`scripts/timber-volume-validation/followup/`), which PGMaps re-ran and checked. Four
questions: do PGMaps' own volume implementations agree; how do VRI, the AVAST derivation, the ESA CCI
biomass scenario and LiDAR models compare with compiled field-plot volume; what does each give over
whole tiles; and what the app changed because of it. Sources are listed at the end.

Read every figure here as research evidence about these plots, not as an accuracy guarantee for a
block. A unit test of imports, projection or arithmetic is a software result; a held-out comparison
against compiled plot volume is a scientific one. Neither alone validates a block or a provincial
total.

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
Settings). The one difference: AVAST counts a missing value as 0 m³/ha, the shared rules keep it
missing. AVAST's `TimberAnalysis_Base` is a licensee geodatabase, not public, so these tests use the
derivation, not the file. Bring a block's AVAST export as a volume layer (`CMM_m3ha`) to compare it.

## 2. Against compiled plot volume

**Plots.** FAIB's ground plot compilations publish real coordinates for permanent (PSP), VRI and
supplementary plots; CMI, YSM and NFI coordinates are generalized and were not used. 1,046 such plots
lie inside the 20,386 LiDAR tiles with a published FAIB product archive. 150 had a visit from 10 years
before to 2 years after the flight (in practice −10 to 0); 3 were dropped (two by the rule "VRI
harvest year at or after the year before measurement", which is not the same as harvested since the
plot; one without LiDAR metrics), leaving **147**. This is an availability sample inside published
tiles, not a probability sample: 70 PSP_G, 15 PSP_R, 60 supplementary and 2 VRI plots across 11 TSAs,
only 2 of them in Prince George TSA.

**Reference.** Each plot's compiled net merchantable live volume at 12.5 cm (non-PSP `VHA_NTWB_LS`,
PSP `VHA_DWB_LIV`; 30 cm stump, 10 cm inside-bark top). These are compilation estimates, and their loss
adjustments differ: PSP uses BEC-based decay, waste and breakage factors, non-PSP cruiser-called
losses. A model trained on them inherits that target.

**Support.** The references mix single fixed-area plots (main areas above and below 0.04–0.1 ha),
five-subplot fixed-area clusters and five-subplot variable-radius (prism) clusters. A cluster's
compiled volume does not correspond to LiDAR sampled round its one published coordinate. The first
pass averaged nine 20 m cells of each metric (a mean of percentiles is not the percentile of the
pooled returns) and then applied the model to single cells.

**LiDAR.** FAIB's products are a 1 m CHM, treetops and a 20 m canopy-structure stack (60 bands; the
`chm_p95`, `chm_ske`, `chm_std` bands are point-cloud return statistics despite the prefix). None is a
volume layer.

### First pass (corrected statements)

| Estimate at the plot (m³/ha)                                     | n   | Bias        | RMSE       | R²   |
| ---------------------------------------------------------------- | --- | ----------- | ---------- | ---- |
| VRI `LIVE_STAND_VOLUME_125` (projected 2025)                     | 142 | −7 (−5%)    | 115 (70%)  | 0.61 |
| VRI under AVAST rules, against plot live + dead at 17.5 cm       | 147 | −28 (−16%)  | 161 (91%)  | 0.39 |
| ESA CCI biomass × 0.7 ÷ 0.4 (scenario), against net merchantable | 147 | +142 (+86%) | 249 (152%) | < 0  |
| ESA CCI scenario, against whole-stem volume                      | 147 | +94 (+44%)  | 251 (119%) | < 0  |
| Québec (Montmorency) LiDAR model transferred, uncalibrated       | 147 | +67 (+41%)  | 135 (83%)  | 0.49 |
| LiDAR linear model, random 5-fold (a replication check only)     | 147 | +2 (+1%)    | 76 (46%)   | 0.84 |
| LiDAR linear model, leaving each TSA out                         | 147 | +1 (+1%)    | 82 (50%)   | 0.81 |

Percentages divide by the cohort's mean reference volume (not MAPE); R² is `1 − SSE/SST` on held-out
predictions and can be negative. The linear model is `b0 + b1·p95 + b2·p95·cover + b3·cover + b4·σ`.
Corrections to what the first pass said:

- **The VRI and LiDAR rows are different cohorts** (142 and 147). On them, 82 against 115 m³/ha is
  about **29% lower**, not "about half". The paired comparison below is the one to quote.
- **Block error does not reduce to bias.** Spatially correlated and shared model errors persist when
  cells are summed. Near-zero mean bias on these plots is not a ±5% block guarantee.
- **The coordinates were off by 1.28 m.** Plot coordinates (EPSG:3005) sampled the EPSG:3153 rasters
  directly, moving 14 of 150 plots into a neighbouring cell (confirmed independently;
  `csm_at_plots.py` now transforms). It changes the nine-cell results by under 0.4 m³/ha and the
  single-cell TSA result by 8.7 m³/ha.
- `robust.py` turned a missing VRI value into zero; it now drops it, as `analyse.py` does.
- The CCI result tests one fixed conversion (0.7 ÷ 0.4), not every biomass product or a locally
  calibrated conversion. The transferred-model result tests one adaptation: FAIB's `1 − dns_gap` is
  cover above 1.3 m where the Québec model used 2 m.

### The follow-up benchmark (paired cohort)

The follow-up package reconstructed the 150 observations from public sources with corrected
coordinates and full plot-design metadata, reproduced the first pass (75.5 and 81.5 m³/ha), and ran
twelve model variants on 20 m cells. On the **134 observations with a published VRI value**,
leaving each TSA out:

| Calculation                                            | RMSE, % of mean |
| ------------------------------------------------------ | --------------- |
| VRI as published                                       | 66.8%           |
| Linear LiDAR (first-pass form)                         | **56.9%**       |
| VRI–LiDAR joint ridge                                  | 58.1%           |
| LiDAR random forest                                    | 64.3%           |
| VRI plus a LiDAR residual correction                   | 64.3%           |
| VRI with a ratio correction                            | 69.1%           |
| Height × cover regression                              | 71.2%           |
| Log-volume LiDAR (`log(1+V)` on log p95, cover, log σ) | 81.0%           |

On the **51 recent observations** (within 3 years of the flight, all single fixed-area plots): VRI
67.3%, linear 49.6%, random forest 55.9%, log-volume **38.7%**. On exactly those 51 held-out sites,
the linear form trained on the broad cohort gives 42.6%. So the log model is a candidate, about four
points better there, and fails across the broad cohort. The recent subset also changes plot design,
geography and program, so the gain cannot be put down to the date gap alone.

**Checked in PGMaps.**

- The package's checksums match. Re-run with scikit-learn 1.8.0 (the version it records), all 246
  metric records reproduce exactly.
- With scikit-learn 1.9.1, every 50 km spatial-block figure changes (up to 199 m³/ha), because
  `GroupKFold` assigns blocks to folds differently. The leave-one-TSA-out and random results are
  unaffected. The package now pins 1.8.0.
- Over 20 random block-to-fold assignments (`followup/fold_spread.py`), on the paired cohort: VRI
  66.8% throughout; linear LiDAR 51.8–58.7%; random forest 59.3–72.8%; log-volume 77.7–115.3%. On the
  recent 51: linear 43.5–56.5%, log-volume 35.8–43.5%. The conclusions hold under every assignment:
  the linear form beats VRI on the broad cohort, and the log model is only promising on the recent
  fixed plots.

**What this says.** VRI is close to unbiased on average here but often far off at a plot. A model
carried over from elsewhere, or a fixed biomass conversion, is biased. A LiDAR model fitted on local
plots beats VRI held out by TSA (57% against 67% on the same 134 plots). No model is validated for
deployment: the one picked after seeing these results needs an independent confirmation set, plot
support and dates must be matched (the LEFI specification asks for ground plots within ±3 years of
acquisition), and Prince George has two paired plots.

## 3. Over whole tiles

The linear model fitted to all 128 interior plots made 20 m volume GeoTIFFs for the three tiles
holding the most plots, imported into `/dev/forestry/timber-volume` with each tile's footprint. These
demonstrate model application and the app's arithmetic. They are not validation: the tiles hold the
training plots, and no independent tile volume exists. The page matches rasterio to the m³
(`lidarTile.test.ts`, Williams Lake tile).

| Tile       | Near                    | VRI (17.5 cm, own support) | LiDAR model (own support) | Ground both cover | VRI : LiDAR there | CCI scenario |
| ---------- | ----------------------- | -------------------------- | ------------------------- | ----------------- | ----------------- | ------------ |
| 093N040214 | north of Fort St. James | 202 m³/ha (37,979 m³)      | 128 m³/ha (27,248 m³)     | 186.80 ha         | 203 : 138 (−32%)  | 362 m³/ha    |
| 092I093344 | Clinton                 | 45 m³/ha (8,320 m³)        | 52 m³/ha (12,054 m³)      | 174.32 ha         | 46 : 51 (+11%)    | 46 m³/ha     |
| 093B030122 | Williams Lake           | 208 m³/ha (49,002 m³)      | 187 m³/ha (45,050 m³)     | 225.40 ha         | 207 : 195 (−5%)   | 422 m³/ha    |

The m³/ha in the VRI and LiDAR columns are over each source's own supported ground; the percentages
are on the ground both cover. VRI is at 17.5 cm (the page default) while the LiDAR model's target is
12.5 cm net, so part of each gap is definition.

## 4. What changed in PGMaps

- **EPSG:3153** (NAD83(CSRS) BC Albers), the grid of every FAIB LiDAR product, reads in the shared
  raster sources (`src/lib/geo/projectedCrs.ts`).
- **The best figure measures one stated quantity** (Settings → _The best figure measures_, default
  net merchantable). A scenario is never chosen, a brought file ranks only once its volume definition
  is named, and every estimate set aside says why (`setAsideReason`, `methods.ts`). The first pass let
  the biomass scenario be "best" when it was the only figure.
- **Overlapping raster windows** count shared cells once (`cellsInside`).
- **Rules presets** (as published, AVAST, Prince George TSR) and **coverage** that counts only
  ground with no value as missing.
- **Field plots and measured trees** (section 5 of `forestry-timber-volume.md`).

## Is there published LiDAR volume to test against?

Not in a form that can be read today. The provincial LiDAR forest product index (132,115 tiles;
20,390 `faib_complete`) delivers CHM, treetops and the structure stack, not volume; the nearest
finished tiles to Prince George are about 100 km south (093B), and those over the 093G086 example
are `analysis_ready` with no archive. FAIB's LEFI delivery specification (June 2025) describes Tier
2 area-based 20 m rasters including whole stem and net merchantable volume, to be made public through
FAIB; none was found. Licensee LEFI products (for example the Boundary TSA) are not public. NTEMS
gross stem volume 2022 is national: a 9.63 GB archive with no numeric clip service (follow-up
`evidence/ntems-access.json`). A Tier 2 or NTEMS clip imports as is: a GeoTIFF of m³/ha in EPSG:3153,
3005 or another CRS PGMaps reads.

## Sources

Data and products used:

- FAIB ground plot compilations (PSP and non-PSP headers, visits, compiled summaries, data
  dictionaries): <https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/>;
  catalogue record [Forest Inventory Ground Plot Data and Interactive Map](https://catalogue.data.gov.bc.ca/dataset/824e684b-4114-4a05-a490-aa56332b57f4);
  [FAIB ground sample map](https://bcgov-env.shinyapps.io/FAIB_GROUND_SAMPLE/). Open Government
  Licence – British Columbia.
- FAIB provincial LiDAR forest products and their index:
  <https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip>,
  one archive per BCGS 1:2,500 tile in the same folder; [Provincial LiDAR Forest Information Product
  Specifications](https://nrs.objectstore.gov.bc.ca/pfifor/Provincial_Lidar_Forest_Information_Product_Specifications.pdf).
- VRI rank-1 (`WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY`), DataBC WFS
  <https://openmaps.gov.bc.ca/geo/pub/wfs>; [catalogue record](https://catalogue.data.gov.bc.ca/dataset/2ebb35d8-c82f-4a17-9c96-612ac3532d55).
- ESA CCI Biomass v7.0 above-ground biomass, CEDA:
  <https://catalogue.ceda.ac.uk/uuid/6429d1aafe1e43b9b414e4a5a7f8b903>.
- Montmorency LiDAR area-based model (transferred-model test): 2026 lidR tutorial, UBC Integrated
  Remote Sensing Studio (Irwin, Murray, Russell and workshop contributors),
  <https://james-f-mcglade.github.io/2026_lidRtutorial/07_aba.html>.

Programme and specifications:

- [LiDAR Enhanced Forest Inventory product delivery specifications (FAIB, June 2025)](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/lidar_efi_product_delivery_specifications_june2025.pdf)
  (20 m Tier 2 rasters; ground plots within ±3 years of acquisition).
- [BC LiDAR forest inventory programme](https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/forest-cover-inventories/light-detection-and-ranging).
- NRCan NTEMS (gross stem volume 2022): <https://opendata.nfis.org/mapserver/nfis-change_eng.html>.

Cited by the follow-up package for the next methods (see its `research/` notes; listed here so they
are on record, not each re-read in PGMaps):

- FAIBBase tree volume calculator (BC taper):
  <https://github.com/bcgov/FAIBBase/blob/master/R/treeVolCalculator.R>.
- Kelley, Trofymow and Bone (2022), hybrid individual-tree and area-based coastal volume, 38 plots:
  <https://doi.org/10.3390/rs14092204> (extracted in `followup/research/coastal-hybrid-38plots.*`).
- Model-assisted estimation of area totals: <https://research.fs.usda.gov/treesearch/60328>.
- Inventory calibration with field data: <https://www.silvafennica.fi/article/10695>.
- LiDAR-based diameter distributions in BC: <https://www.mdpi.com/1999-4907/6/8/2608>.
- Historical plots linked through structure (Québec): <https://www.mdpi.com/1999-4907/13/7/985>.
- Photogrammetric canopy update over LiDAR terrain (Williams Lake): <https://doi.org/10.1080/01431161.2016.1219425>;
  photogrammetry limits under dense canopy: <https://www.mdpi.com/2072-4292/11/1/84>.
- Area-based modelling workflow: <https://r-lidar.github.io/lidRbook/modelling.html>.
- AlphaEarth embeddings: <https://developers.google.com/earth-engine/guides/aef_on_gcs_readme>.
- TreeQSM: <https://github.com/InverseTampere/TreeQSM>; r3PG: <https://github.com/trotsiuk/r3PG>.
