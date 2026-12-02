# PGMaps timber volume: additional calculations and a new benchmark

Research continuation, 1 December 2026, Vancouver time. Source retrieval timestamps use UTC.

## Decision

PGMaps can support a useful comparison of volume methods across very different data situations. The next version should make the calculation, target definition, data support and validation visible together. The most valuable additions are a properly matched local LiDAR calibration, measured-tree and tree-list calculations through BC taper equations, a direct national gross-volume baseline, and an area-total estimator that can use an appropriate field sample.

This continuation did more than assemble references. It reviewed PGMaps commit `b40aed7`, reconstructed its public plot inputs, reproduced its headline linear-model numbers, ran twelve benchmark variants, tested geographic holdouts, and obtained a second BC dataset with 38 coastal plots. The frozen data, code, predictions, verification and literature notes are included in this package. These are research outputs; no PGMaps deployment, merge or production model replacement was performed.

The main empirical finding is qualified: the existing linear LiDAR form remains a strong baseline across the broad cohort. Random forests and the particular VRI–LiDAR combinations tested did not consistently improve it. A log-volume model is promising on a smaller, recent, single-plot cohort, but performs poorly when fitted across the broad cohort. It needs further geographically independent validation before deployment.

## 1. What was reproduced and what changed

The starting point is [the validation document at b40aed7](https://github.com/ahzs645/PGMaps/blob/b40aed7/docs/forestry-timber-volume-validation.md) and its [study scripts](https://github.com/ahzs645/PGMaps/tree/b40aed7/scripts/timber-volume-validation).

The public [FAIB ground compilations](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/) and the provincial LiDAR product index reproduced the original selection of 150 observations. Applying the original harvest rule and excluding missing LiDAR metrics leaves 147. There are 150 unique sites before these exclusions: repeated measurements of one site are not leaking across the original folds. Nearby sites and shared inventory polygons still create spatial dependence.

Using the original coordinate treatment, original nine-cell features and original split seed reproduces the report:

| Original linear model, 147 observations | Recomputed RMSE, m³/ha | Published rounded RMSE |
| --- | ---: | ---: |
| Random five-fold validation | 75.519 | 76 |
| Leave one timber supply area out | 81.543 | 82 |

This confirms the arithmetic behind those results. It does not establish the accuracy of a future harvest-block total. The complete replay is in `results/original-reproduction.json` and `research/reproduce_original.py`.

### Cohorts in the new comparison

| Stage | Observations | Interpretation |
| --- | ---: | --- |
| Selected public records | 150 | Closest suitable visit within the original date window |
| After original exclusion rules and usable LiDAR | 147 | Reconstructed study cohort |
| Known VRI under the original forest-mask rule | 142 | Non-treed records can be assigned zero by the declared rule |
| Numeric raw VRI and observed volume, with usable LiDAR | 134 | Common cohort used for all twelve new benchmark variants |
| Recent observations in that common cohort | 51 | Within three years of flight; all are single fixed-area plots |

Thirteen of the 147 records have no numeric raw VRI volume: five are classified treed and eight non-treed. The 134-record comparison therefore differs from the original 142-record VRI comparison. This is a deliberate complete-case comparison, not a claimed improvement caused by changing the VRI calculation.

The 51 recent observations contain 50 permanent plots and one supplementary plot. Date filtering also changes sampling program, geography and field support. Only two observations in the common cohort are in the Prince George TSA. Neither the original study nor this continuation establishes accuracy specifically around Prince George.

### Corrections needed before operational calibration

**Field support is more varied than the report suggests.** Of the 150 selected records, 89 are single fixed-area plots, 58 are five-subplot variable-radius samples, and three are five-subplot fixed-area samples. Fixed main-plot areas range from approximately 0.01 to 0.2023 ha. A cluster's compiled volume is not automatically represented by LiDAR around its one published coordinate. Variable-radius plots also have tree-size-dependent inclusion areas. Actual subplot locations, weights and measurement designs must be respected.

**Training and mapping support differ.** The original fit uses averages of nine 20 m cells, nominally 0.36 ha; `tile_volume.py` applies that fit to individual 0.04 ha cells. A mean of cell percentiles is not the percentile of all returns pooled over the larger area. The new benchmark refits each model separately for nine-cell and single-cell predictors. Single-cell refitting still does not resolve mismatched plot geometry or cluster support. The [lidR area-based workflow](https://r-lidar.github.io/lidRbook/modelling.html) explicitly calculates plot metrics over the field plot and matches the prediction-cell area to plot support.

**Coordinates must be transformed before sampling.** The published plot coordinates are EPSG:3005, while the raster products use the NAD83(CSRS) Albers variant. The reconstruction transforms the coordinates into each raster's CRS. Fourteen of the 150 observations change sampled cell. Corrected nine-cell RMSE barely changes, but the original single-cell TSA RMSE changes from 102.605 to 93.871 m³/ha. Both legacy and transformed extractions are preserved.

**The time window is exploratory.** The [FAIB LEFI specification, §4.4](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/lidar_efi_product_delivery_specifications_june2025.pdf#page=11) requires ground measurements within ±3 years of acquisition for Tier 2 calibration. The original window allows ten years before to two years after; the actual selected records have lags from −10 to zero years. Growth, mortality and disturbance do not affect every comparison equally. Matching dates or explicitly modelling the change is necessary.

**The targets have different compilation conventions.** Both PSP and non-PSP references represent net merchantable live volume at a 12.5 cm threshold, with 0.3 m stump and 10 cm top definitions in the dictionaries. PSP net volume uses BEC-based loss factors, while non-PSP net volume uses cruiser-called loss information. They should retain their separate provenance. LiDAR structure alone does not directly observe internal decay.

**Block uncertainty has not been measured.** The three demonstration tiles are applications of a model trained using the study's interior observations; the chosen tiles contain training plots. Agreement with rasterio verifies numerical integration. It is not independent field validation of those block totals. Spatially correlated residuals and shared model errors can persist when cells are summed.

The tile table's −32%, +11% and −5% comparisons are explicitly over common support. They need not equal percentages calculated from the two displayed source-specific mean densities. That denominator distinction should be kept and made visible with the common hectares and totals.

## 2. New model results

Models were specified before inspecting their results. Calibration coefficients, scaling and log retransformation were estimated inside each training fold. The tests include the original random split, holding each TSA out, and grouped 50 km spatial blocks with a 2 km exclusion buffer around test observations. These are exploratory spatial tests, not proof that 2 km removes every source of dependence.

The table below uses **single 20 m predictor cells**, with a separate fit for that support, and identical records for every method within each column. RMSE% means RMSE divided by mean observed volume. It is not a statement that any particular plot or block is within that percentage.

| Method | Broad cohort, 134 records: TSA RMSE% | Recent cohort, 51 records: TSA RMSE% | Recent cohort: spatial RMSE% |
| --- | ---: | ---: | ---: |
| VRI numeric published value | 66.8 | 67.3 | 67.3 |
| VRI with original forest-mask rule | 67.1 | 67.3 | 67.3 |
| Existing linear LiDAR form | 56.9 | 49.6 | 47.2 |
| Height × cover regression | 71.2 | 47.4 | 50.9 |
| Regularized LiDAR regression | 64.1 | 53.7 | 52.6 |
| Log-volume LiDAR regression | 81.0 | 38.7 | 43.0 |
| LiDAR random forest | 64.3 | 55.9 | 60.3 |
| VRI ratio calibration | 69.1 | 71.7 | 72.0 |
| VRI additive calibration | 68.4 | 70.2 | 69.7 |
| VRI plus LiDAR residual correction | 64.3 | 68.0 | 68.3 |
| Joint VRI–LiDAR regression | 58.1 | 55.1 | 54.3 |
| Joint VRI–LiDAR random forest | 61.7 | 56.4 | 60.2 |

![Comparison of exploratory volume models](results/model-comparison.png)

The broad and recent columns contain different test populations and different training samples. To avoid attributing all differences to the time window, a second calculation scores models trained on broad and recent data on the **same 51 recent held-out sites**, excluding the full test TSA from both training sets:

| Method on the identical 51 recent test sites | Broad-data training RMSE% | Recent-only training RMSE% |
| --- | ---: | ---: |
| Existing linear LiDAR form | 42.6 | 49.6 |
| LiDAR random forest | 42.1 | 55.9 |
| Log-volume LiDAR regression | 75.5 | 38.7 |
| Joint VRI–LiDAR random forest | 42.9 | 56.4 |

More training data help some algorithms here. The promising recent-only log model is about four RMSE percentage points better than the broad-trained linear model on this particular common test set, rather than the much larger improvement suggested by comparing unrelated columns. Its poor broad-cohort result makes extrapolation a major concern. Choosing a model based on these results also means a fresh final holdout is still needed.

### The promising log calculation

The tested form is:

\[
\log(1+V)=\beta_0+\beta_1\log(1+H_{95})+\beta_2C+\beta_3\log(1+\sigma_H).
\]

Here `V` is the compiled live net volume per hectare, `H95` is the defined return-height percentile, `C` is the first-return cover metric and `σH` is height spread. Predictions return to volume using a training-fold residual smearing factor and are constrained to nonnegative values. This is a fitted empirical relationship; its coefficients are not a universal forestry equation. The source metric's return filtering and height thresholds must accompany the model.

### Verification

An independent review recomputed all 246 saved metric records from 23,874 predictions and checked identical scored sites and folds across methods. Representative linear, log and joint-regression refits matched the saved predictions. All 24 common-holdout comparisons use the same 51 sites and hold out the full TSA. The recent and recent-single-fixed subsets are identical; their duplicate table entries are not independent evidence. See `evidence/benchmark-verification.json`.

## 3. Additional calculation pathways

The machine-readable registry `research/next-methods.json` describes twelve candidates, their required inputs, output definitions, formulas, validation needs and priorities. Existing NTEMS, VDYP, TIPSY and satellite entries in PGMaps should gain usable workflows rather than simply more names in the menu.

### A. Measured trees and conventional plots, without LiDAR or VRI

A modest local inventory can produce a direct volume estimate from species, measured DBH, measured or locally modelled height, and sampling information. Use the [BC FAIBBase taper implementation](https://github.com/bcgov/FAIBBase/blob/master/R/treeVolCalculator.R), with an explicit BEC/FIZ model and utilization settings, to calculate each tree's stem volume.

For a fixed-area plot of `a` hectares:

\[
\widehat V_{plot}/ha=\frac{1}{a}\sum_i v_i.
\]

For an angle-count/prism point with basal-area factor `BAF`:

\[
\widehat V/ha=BAF\sum_i\frac{v_i}{g_i},\qquad
g_i=\frac{\pi D_{i,cm}^2}{40000}.
\]

Tree inclusion, slope correction, boundary handling, plot weights and the sampling design still matter. A tree list from a convenience walk is not automatically an unbiased block cruise. The product feature would be a plot/tree import and field-entry calculator returning volume, sample support and sampling uncertainty where justified.

### B. Predict diameter distributions or donor tree lists, then run taper

This offers more flexibility than one total-volume regression. Estimate stems per hectare by species and diameter class, or impute an actual donor plot's tree list from matched stand characteristics. Then compile:

\[
\widehat V_{merch}/ha=\sum_s\sum_k\widehat N_{s,k}\,v_s(D_k,H_{s,k};\text{stump, top, bark}).
\]

This can respond to 12.5, 17.5 or 22.5 cm thresholds and different top diameters because it represents the size distribution. A canopy-height estimate alone cannot determine that distribution. A single Weibull distribution can be inadequate for multiple canopy layers; donor lists or mixtures may preserve complex species-size combinations better.

BC evidence includes [tree-list imputation in complex southeastern stands](https://www.sciencedirect.com/science/article/abs/pii/S0378112702003213) and [coastal LiDAR volume-distribution downscaling](https://www.mdpi.com/1999-4907/6/8/2608). Their coefficients or reported errors are not transferable accuracy guarantees. Tree-level reference data and meaningful donor coverage are prerequisites.

### C. Separate gross structure, merchantability and net losses

Build separate compatible components: whole-stem volume, the fraction meeting the utilization specification, and decay/waste/breakage deductions. Schematically:

\[
V_{net,merch}=V_{gross,merch}(1-L),
\]

where the loss fraction is measured or calibrated for the relevant species, age, damage and compilation convention. Do not apply this to a mismatched gross definition or invent one fixed province-wide loss fraction. This structure makes it easier to see whether a discrepancy comes from tree size, utilization or net-down. The observed 17.5 cm gross/net fields in the reconstructed data provide a starting point for studying the loss component.

### D. VRI calibration and VRI–LiDAR hybrid models

A local ratio adjustment is easy to explain:

\[
k=\frac{\sum w_iV_{field,i}}{\sum w_iV_{inventory,i}},\qquad
\widehat V_{adjusted}=kV_{inventory}.
\]

An additive correction uses mean residuals. A more flexible hybrid predicts `field − VRI` using LiDAR, height disagreement, species, age and ecological information. A joint model lets the VRI coefficient vary instead of fixing it at one.

The simple ratio, offset and particular four-feature hybrids tested here did not beat the broad linear LiDAR baseline. That does not rule out useful local calibration or richer, carefully validated hybrid predictors. [Independent Norwegian experiments](https://www.silvafennica.fi/article/10695/select) demonstrate calibration strategies, while also requiring representative calibration data and separate validation. A constant correction cannot repair opposing biases among forest types or carry old stock through a clearcut.

### E. Model-assisted totals for an area

An area total is a separate statistical task from predicting a cell. With an appropriate probability sample, a map can assist a field-based estimator. Under an equal-probability area-sampling design, the intuitive form is:

\[
\widehat T_A=A\left[\overline V_{map,A}+\overline{(V_{field}-V_{map})}_{sample}\right].
\]

Unequal-probability and stratified designs require the corresponding weights and variance estimators. This can work with a LiDAR map, a satellite map or another suitable auxiliary inventory. It creates a path to defensible AOI totals and uncertainty; the current opportunistic mixture of public plots does not by itself satisfy the required design. See the [USFS model-assisted estimation tutorial](https://research.fs.usda.gov/treesearch/60328) and [forest-volume RF estimation research](https://www.mdpi.com/2072-4292/11/16/1944).

For map integration, cell-error covariance matters:

\[
\mathrm{Var}(\widehat T-T)=\sum_i\sum_j a_i a_j\mathrm{Cov}(e_i,e_j).
\]

This is why dividing plot error by the square root of the number of raster cells does not generally give block uncertainty. Model disagreement is also not a confidence interval.

### F. Direct national volume where local inventory is absent

[NRCan NTEMS](https://opendata.nfis.org/mapserver/nfis-change_eng.html) publishes a 30 m **gross stem volume** product for 2022. PGMaps already lists this source; the next addition is a practical numeric clip service or prepared regional files. Preserve its gross-volume quantity and source year. Compare it with compatible whole-stem targets, not the net125 leaderboard above.

The [actual national archive](https://opendata.nfis.org/downloads/forest_change/CA_gross_stem_volume_2022.zip) was verified: 9,632,755,234 bytes, with readable ZIP metadata and README. The main TIFF is deflated inside the ZIP. Range support on the archive does not make the TIFF a directly window-readable COG. The tested WCS was disabled and WMS feature information did not return numeric volume. No national raster or numeric AOI total was extracted in this session.

A practical implementation is a one-time backend ingest, validation of native scale/NoData/masks, and publication of BC COG tiles. A whole 30 m projected cell represents 0.09 ha; AOI totals use the valid intersection area. The publisher describes strategic use, so this should remain distinct from a local operational inventory. Full access evidence is in `evidence/ntems-access.json`.

### G. Satellite features trained on volume references

Where local LiDAR is absent, fit a restrained model to field volume using annual [AlphaEarth embeddings](https://developers.google.com/earth-engine/guides/aef_on_gcs_readme), [SCANFI](https://open.canada.ca/data/en/dataset/07653869-f303-46c2-a04e-9ab479b73cbf) structure/species variables, imagery, terrain and disturbance information. Start with regularization and geographic holdouts rather than a large deep-learning model on a small sample.

These products provide features, not automatically merchantable volume. Training against VRI produces a VRI emulator; training against predicted LiDAR volume produces a transferred LiDAR model. Both still need independent field validation. Date-matched observations and disturbance handling matter, and SCANFI's own documentation cautions against plot-level interpretation of its temporal series. No satellite-volume model was fitted in this continuation.

### H. Use historical plots through structural variables

An alternative to assigning an old plot volume directly to a new flight is to estimate common biological structure, such as dominant height and relative density, then relate that structure to volume using historical ground data. A [Québec provincial study](https://www.mdpi.com/1999-4907/13/7/985) demonstrates this bridge with a near-synchronous calibration subset and a larger historical plot collection.

This is a method to adapt, not a reason to copy the Québec coefficients. Its species, utilization definitions, growth correction and predictors differ. Its reported low error for large harvested validation blocks must not be presented as 10 m pixel accuracy or a BC performance expectation.

### I. New photographs over an existing terrain model

With an adequate older terrain model, new UAV or aerial photogrammetry can update canopy structure:

\[
CHM_{new}=DSM_{photos,new}-DTM_{terrain}.
\]

Then calibrate a photogrammetry-specific volume relationship. A [Williams Lake research study](https://doi.org/10.1080/01431161.2016.1219425) used this approach for residual stand volume following selection harvest. Optical reconstruction does not reliably expose forest ground under dense canopy, and its surface metrics are not interchangeable with LiDAR return-density metrics. This route can avoid a new airborne LiDAR acquisition; it does not eliminate the need for terrain and calibration.

### J. Hybrid crown and area models, and terrestrial measurements

Combining individual-tree information with area-based structure can support merchantable and residue estimates. The [Kelley–Trofymow–Bone coastal study](https://www.mdpi.com/2072-4292/14/9/2204) provides a second usable dataset. Its supplement was downloaded and 38 plot rows extracted, with attribution and full metadata in `research/coastal-hybrid-38plots-metadata.json`.

The targets have specific log length, diameter thresholds, dead-tree treatment and net-downs, including different DBH limits for two old-growth blocks. They must not be pooled with FAIB net125. The data can test methods within their own definition and geographic holdouts. No new coastal model was fitted here.

Terrestrial or mobile laser scanning can also supply stem geometry for reference plots. [TreeQSM](https://github.com/InverseTampere/TreeQSM) fits woody geometric segments; summing cylinder volumes is a physical volume calculation. Stem/branch separation, bark, occlusion and utilization remain necessary. This is a plot-measurement pathway rather than an automatic wall-to-wall timber product.

### K. International process models for growth scenarios

[3-PG/r3PG](https://github.com/trotsiuk/r3PG) is a substantive international alternative for simulating stand development from climate, site and stand inputs. A [coastal Douglas-fir study in BC](https://academic.oup.com/forestscience/article-abstract/61/3/586/4583922) compared physiological and LiDAR volume modelling.

Use it for productivity and future-volume scenarios where initialization and species parameters are defensible. Without an adequate starting stand description it is not a measurement of current timber. For BC natural or managed stands, VDYP and TIPSY remain important jurisdiction-specific comparators; those output definitions still need alignment before comparison.

## 4. What PGMaps should show

Each calculation should report the requested quantity, input values, formula/model version, source dates, supported and missing hectares, applicability, and validation evidence. A suggested comparison card has:

- A clear target: for example live net merchantable volume, DBH ≥17.5 cm, stated stump/top/bark convention, target year.
- The calculation and coefficients, with units and calibration provenance.
- Result in m³/ha and integrated m³ over explicit support.
- Training support and date range, species/region coverage, and an extrapolation flag.
- Held-out errors and sample count, separated from numerical/import checks.
- Uncertainty labelled according to what was actually estimated.

Two existing chooser details need attention. At b40aed7, `bestAvailable()` can choose a biomass scenario when it is the only usable result, despite the validation write-up's contrary wording. It also ranks an imported file above inventory based on transport category. Importing a layer does not establish its definition, date or validation quality. The selector should first require compatibility with the requested volume target, then use documented evidence and coverage. Unknown-definition layers and biomass scenarios should remain inspectable without becoming the operational net-volume result.

## 5. Recommended implementation sequence

1. **Repair the calibration dataset contract.** Record site/visit/subplot identity, design, coordinates, plot support, metric definitions, date lag, volume convention and missing values. Preserve raw and transformed coordinates. Extract metrics over matched field support before fitting a deployable model.
2. **Add an explicit benchmark panel.** Keep the current linear form as baseline, compare a small number of alternatives, and export held-out predictions. The log model is a candidate requiring new validation, not a new default.
3. **Implement measured-tree and tree-list/taper calculation.** This supplies a useful route without VRI or LiDAR and enables genuine utilization changes.
4. **Deliver NTEMS clips and compatible gross-volume comparisons.** Verify source encoding before publishing regional numeric files.
5. **Add field-assisted AOI totals and sampling design.** A sampling tool can identify underrepresented structure using [sgsR](https://tgoodbody.github.io/sgsR/), while keeping model-training selection distinct from probability sampling for inference.
6. **Test satellite transfer and growth scenarios on appropriately larger datasets.** Reserve an independent final region or acquisition project before selecting a production model.

The immediate scientific priority is better-matched reference data and a local Prince George validation set. The current results justify a broader methods workbench, but do not justify a universal LiDAR equation or a claimed ±5% harvest-block accuracy.

## Reproducibility and package contents

Run `compare_models.py` on `evidence/plots_all_reconstructed.json`, then run `summarise_results.py`. `README.md` contains commands and environment versions. The frozen matrix SHA-256 is `331cdd1a290f81bb48945d775f024472084a3d6f6c1a29e1551a6e5d08f4cd03`.

The package includes the full benchmark results, every saved out-of-fold prediction, original-model replay, common-holdout comparison, figure, independent verification, method registry, research notes, coastal dataset, source manifests and reconstruction code. It excludes the large national raster and raw provincial point clouds. The fresh public-source reconstruction cannot establish byte identity with the original author's uncommitted cache, but its legacy metrics reproduce the published principal results.
