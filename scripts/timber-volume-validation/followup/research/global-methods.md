# Additional timber-volume methods for PGMaps

Research handoff: 2 December 2026 UTC. These are proposed methods and verified access findings, not fitted models or measured accuracy for the PGMaps area. The parent agent is independently auditing the plot dataset and running a model benchmark. No plot count, validation score, or benchmark result is assumed here.

## Recommended order

1. Test a VRI-plus-LiDAR residual model and a restrained set of alternative regressions against the existing LiDAR model, using the same geographically meaningful holdouts.
2. Ingest Canada's NTEMS 2022 gross stem volume as a direct national volume baseline; its downloadable archive is verified below.
3. If tree-level plot lists survive, test donor-tree-list or diameter-distribution prediction followed by BC taper calculations. This unlocks merchantability scenarios that a single total-volume model cannot identify.
4. Add satellite-feature regression as a separately validated lane for areas without local LiDAR.
5. Use model-assisted totals only after establishing the field sampling design. Use photogrammetry or terrestrial scanning when new acquisition is justified.

## 1. Correct VRI estimates with LiDAR and field residuals

**Proposed calculation:** for a harmonized volume definition and date, fit

\[
r_i=V_{\mathrm{field},i}-V_{\mathrm{VRI},i},\qquad
\widehat V_{\mathrm{hybrid}}(x)=V_{\mathrm{VRI}}(x)+\widehat f(x).
\]

Candidate residual predictors are height differences between LiDAR and VRI, canopy cover, gaps, species composition, age, ecological zone, and acquisition-date differences. Compare this with a joint model that treats VRI volume as one predictor rather than forcing its coefficient to one. The residual formulation is our proposed local experiment, not an already validated BC equation.

**Why useful:** existing inventory supplies composition and stand history while LiDAR supplies observed structure. A Canadian primary study demonstrates integration of photo-interpreted age/species and ALS attributes in a stand inventory over approximately 630,000 ha in Ontario. It supports the integration strategy, not a claim that this specific residual equation improves PGMaps.

**Required gates:** same gross/net and utilization definition; genuine field targets; dates aligned or disturbance handled; no old-stock offset carried through a clearcut. Compare against VRI-only, existing LiDAR-only, and joint alternatives on identical held-out stands/projects. Avoid training on residuals computed from a LiDAR prediction that already used the held-out plot.

Primary source: [Berman et al. (2024), Updating Forest Stand Inventories](https://doi.org/10.1080/07038992.2024.2391319).

## 2. Model-assisted AOI totals, with design-based residual correction

A map prediction and an estimate of total timber over an area are different statistical products. Given a suitable probability sample, use the generalized difference/GREG family:

\[
\widehat T=\sum_{i\in U}\widehat m_i+
\sum_{i\in s}\frac{y_i-\widehat m_i}{\pi_i}.
\]

Here population units, prediction support, and observed quantities must match; in this expression each `y_i` and `m_i` is a unit's volume in m³ and `π_i` is its inclusion probability. Under an appropriate equal-probability area-sampling design, the corresponding intuitive density estimator is the area-average map prediction plus the sample mean residual; multiply by hectares for total volume.

**What this adds:** a statistically defined correction to an AOI total, with uncertainty tied to the actual sampling design, rather than simply adding predicted pixels. An assisting model can be linear, penalized, or another suitable predictor. US Forest Service researchers provide an explicit tutorial and the `mase` R implementation.

**Critical restriction:** calibration plots, convenience samples, reconstructed database plots, and random train/test splits do not by themselves establish a probability sample. We need inclusion probabilities or a defensible sample design and domain coverage. A plot sample outside an AOI can help fit a prediction model but does not automatically support a design-based residual correction inside that AOI. A GREG estimator with estimated coefficients is generally approximately design-unbiased/design-consistent under its assumptions; do not promise exact unbiasedness for an arbitrary fitted machine-learning model.

Primary sources: [McConville, Moisen and Frescino (2020), tutorial](https://research.fs.usda.gov/treesearch/60328); [USFS `mase` software page](https://research.fs.usda.gov/rmrs/products/dataandtools/model-assisted-survey-estimation-mase); [GREGORY small-area method](https://www.frontiersin.org/journals/forests-and-global-change/articles/10.3389/ffgc.2021.763414/full).

## 3. Hierarchical, smooth, and regularized volume models

Fit a small number of scientifically distinct challengers, not an unrestricted algorithm search. A proposed positive-volume Gamma GAM with log link could use

\[
\log\mu_i=\beta_0+s_1(H_{95,i})+s_2(C_i)+\beta_{\mathrm{species},i}+b_{\mathrm{project},i}.
\]

Use a separate forest/zero-volume treatment where necessary. Height and cover are illustrative predictors; knots, interactions and random effects must be supported by the actual number and distribution of plots. A lognormal alternative requires an appropriate retransformation correction when predicting arithmetic-mean volume. Compare a parsimonious power model, ridge/elastic-net model, GAM, and restrained RF/boosting model with identical validation partitions.

**Why useful:** LiDAR metrics are highly correlated, and separate acquisition projects can have different measurement properties. Partial pooling may accommodate project or ecological differences without fitting an independent equation to every small stratum. This is a hypothesis to test, not a guarantee that random effects or machine learning improve a particular model.

A primary comparison of least squares, adaptive LASSO, RF and GAM selection found no single method significantly superior in its study. A Norwegian national-versus-local ALS study also found that adding local plots did not clearly improve an already effective national model. These are reasons to preserve simple baselines and test local calibration rather than assume it helps.

Primary sources: [Adhikari et al. (2023)](https://www.mdpi.com/2072-4292/15/5/1284); [Rahlf et al. (2021)](https://link.springer.com/article/10.1007/s13595-021-01061-4).

## 4. Predict tree lists or diameter distributions, then apply BC taper

Instead of deriving DBH from each detected crown, predict the species/diameter distribution per hectare. Candidate approaches are donor-plot tree-list imputation, a Weibull distribution, or mixtures when stand structure supports them. Then calculate utilization-specific volume:

\[
\widehat V_{\mathrm{merchantable}}/\mathrm{ha}
=\sum_s\sum_d\widehat N_{s,d}\,
v_{\mathrm{taper}}\{d,\widehat H_s(d),s,\mathrm{BEC};\mathrm{stump},\mathrm{top}\}.
\]

`N` is stems/ha in each species/diameter class. This separates the uncertain tree distribution from the explicit stem-volume/utilization calculation. Merchantability can then be changed using an explicit minimum tree DBH, stump height, top diameter and bark convention. Net deductions require additional defect/breakage/waste evidence.

**Evidence and limitation:** a coastal BC study modeled plot volume and a two-parameter Weibull tree-volume distribution from ALS, then derived tree counts and distributions. Performance was poorer in multilayered, multimodal stands. A separate southeastern BC study compared nearest-neighbour tree-list imputation for complex mixed stands. A unimodal distribution must not be imposed blindly on a mixed stand.

**Required inputs:** actual tree-level species, DBH, height or a defensible height-diameter relation, plot area/expansion factors, and contemporaneous predictors. If the existing calibration data contain only aggregate volume, they cannot identify a credible merchantable assortment distribution by themselves. Synthetic tree lists preserve donor information; they do not reveal the true location or identity of individual trees.

Primary sources: [Tompalski et al. (2015), coastal BC](https://www.mdpi.com/1999-4907/6/8/2608); [Temesgen et al. (2003), southeastern BC](https://www.sciencedirect.com/science/article/abs/pii/S0378112702003213); [Canadian tree-list forecasting example](https://www.mdpi.com/1999-4907/9/4/167).

## 5. Direct NTEMS 2022 gross stem volume, with a real ingestion route

NTEMS provides a direct 30 m gross stem volume map for 2022 in m³/ha. Its README describes species-specific tree gross volumes summed and divided by plot area, and a national Landsat/lidar-plot nearest-neighbour framework. It is intended for strategic assessment, not operational forest management. This avoids the additional biomass-to-stem-volume conversion required by an ESA biomass scenario, but it remains a modelled 2022 national product.

**AOI calculation after ingestion:**

\[
\widehat T_{\mathrm{GSV,2022}}=\sum_j
\widehat V_j\,a_j,
\]

where `a_j` is the intersection area in hectares of native raster cell `j` with the valid AOI. A complete 30 m projected cell is 0.09 ha. Use consistent area handling, distinguish missing cells from true zero, report covered area, and preserve a separate gross-volume result. This is not automatically comparable with VRI net merchantable volume.

### Access verified in this session

- [Official product catalogue](https://opendata.nfis.org/mapserver/nfis-change_eng.html).
- [Actual GSV ZIP](https://opendata.nfis.org/downloads/forest_change/CA_gross_stem_volume_2022.zip): HTTP 200 to HEAD; 9,632,755,234 bytes; `Accept-Ranges: bytes`; range requests returned HTTP 206.
- The ZIP64 central directory and small metadata members were retrieved without downloading the country raster. The main TIFF is ZIP-DEFLATE compressed: compressed size 7,220,204,116 bytes; uncompressed size 7,929,963,091 bytes. HTTP range support on this ZIP does not make its member an efficiently window-readable COG.
- README confirms 30 m, year 2022, m³/ha, Open Government Licence–Canada, and **zero means no tree cover under the 2022 land-cover map**. NoData and scale-factor tags have not been read from the actual TIFF.
- The [NFIS WMS](https://opendata.nfis.org/mapserver/cgi-bin/wms_change.cgi) advertises the layer `CA_gross_stem_volume_2022` as queryable. However, GetFeatureInfo returned only feature/location information in both tested formats, with no numeric volume attribute. The tested WCS 1.0.0 request reported WCS requests not enabled; WCS 2.0.1 returned HTTP 400.

**Recommendation:** ingest and unzip the national file once in a backend data-preparation job, inspect native tags and masks, crop/reproject as justified, and publish internal BC COG tiles. A subsequent AOI window read would target those prepared numeric tiles. Do not treat a WMS rendered image, or the successful metadata probe, as a calculated AOI volume. No numeric AOI volume was extracted during this research.

Evidence: `../evidence/ntems-access.json`. [Official Open Government record](https://open.canada.ca/data/en/dataset/659c4e3b-bd54-4685-ae54-3741b10c0c1e).

## 6. A locally trained satellite-feature volume model

Test volume regression using annual AlphaEarth embeddings, selected SCANFI structural/species covariates, terrain/site variables, and disturbance information. An optional second formulation models the residual against NTEMS GSV after matching dates and volume definitions. Hold out whole geographic groups and retain a simple national-map baseline.

AlphaEarth's annual 64-channel embeddings are downloadable COGs for 2017–2025, with a spatial index and CC-BY 4.0 licensing. They are features, not timber-volume predictions. The provider documents signed-integer dequantization and renormalization when aggregating embeddings; ordinary averaging of the encoded integer values is incorrect.

SCANFI v2 offers 30 m structural/species products at five-year intervals from 1985–2025. Its publisher explicitly warns that pixel-level time-series inconsistencies make the series unsuitable for plot-level temporal analyses. Treat a time-matched snapshot as an experimental auxiliary covariate, not local truth or a precise per-plot growth trajectory.

**Practical caution:** the current plot collection is small compared with dozens of embedding dimensions and all possible interactions. Use regularization or dimension reduction fitted inside each training fold. If training targets are LiDAR-model predictions, the result is a transferred/surrogate LiDAR model; independent field validation is still needed. Do not call satellite-only inference independent validation of the model that generated its training labels.

Primary sources: [Google AlphaEarth COG documentation](https://developers.google.com/earth-engine/guides/aef_on_gcs_readme); [SCANFI v2 official record](https://open.canada.ca/data/en/dataset/07653869-f303-46c2-a04e-9ab479b73cbf).

## 7. Update canopy structure with photogrammetry over an existing reliable terrain model

Use new aerial/UAV stereo imagery to reconstruct the canopy surface, normalize it with a reliable older LiDAR terrain model, and fit a DAP-specific plot-volume model:

\[
\mathrm{CHM}_{\mathrm{new}}=\mathrm{DSM}_{\mathrm{DAP,new}}-\mathrm{DTM}_{\mathrm{reliable}}.
\]

This is especially relevant where terrain is available but fresh ALS is not. A primary study near Williams Lake combined 2013 pre-harvest ALS and 2015 post-harvest UAV photogrammetry with field observations to estimate residual volume after selection harvesting. It established separate ALS and DAP volume models; its reported errors are study-specific and should not be transferred to PGMaps.

Dense vegetation limits photogrammetric ground recovery, as another central BC study directly demonstrated. New imagery therefore does not automatically solve the missing-terrain problem. DAP sees canopy surfaces differently from ALS: blindly applying an ALS model based on return-density/vertical metrics to DAP metrics is not justified. Terrain changes, georegistration, shadows, season and wind also require attention.

Primary sources: [Goodbody et al., online 2016 / journal issue 2017](https://doi.org/10.1080/01431161.2016.1219425); [Graham et al. (2019), BC terrain study](https://www.mdpi.com/2072-4292/11/1/84).

## 8. Terrestrial laser scanning and quantitative structure models for reference plots

Reconstruct woody stems from terrestrial scans, partition stems from branches, and sum segment geometry. For cylindrical QSM segments,

\[
V_{\mathrm{QSM}}=\sum_k\pi r_k^2L_k.
\]

With SI dimensions this yields m³. Select the required stem sections and report bark convention; full woody-tree volume is not merchantable stem volume. Repeated scans and manual QA can support reference measurements for difficult tree forms or comparisons with taper equations.

TreeQSM is an actual research implementation, currently documented as version 2.4.1, written in MATLAB, with a GPL-3.0-or-later licence. It expects an isolated tree point cloud and warns that foliage/noise can be interpreted as wood. Occluded upper stems, segmentation and reconstructed fine branches remain sources of error. This is a candidate for improving/validating plots, not a cost-free wall-to-wall map or automatic ground truth.

Primary sources: [TreeQSM repository and method references](https://github.com/InverseTampere/TreeQSM); [licence](https://github.com/InverseTampere/TreeQSM/blob/master/LICENSE.md).

## Validation and AOI uncertainty requirements for every lane

**Define the target first.** Keep live/dead status, gross/net, over/under-bark, minimum tree DBH, stump and top diameter, source year and units explicit. Compare two methods as direct alternatives only after reconciling these definitions. Inter-model spread is a disagreement measure, not automatically a confidence interval.

**Match validation to the intended task.** Random plot holdouts can be useful for interpolation among similar nearby stands, but they do not establish geographic transfer. Keep nearby plots, repeated measurements, overlapping support, acquisition projects and donor/training labels together where necessary. Use blocked or leave-project-out validation for prediction in new areas, with blocks chosen to reflect expected deployment. Tune predictors and hyperparameters inside training folds. Do not assume the existing model is flawed solely because its current split is undocumented.

Primary evidence: [Ploton et al. (2020)](https://www.nature.com/articles/s41467-020-18321-y) demonstrates overoptimistic nonspatial validation in its forest-biomass case. [Roberts et al. (2017)](https://nsojournals.onlinelibrary.wiley.com/doi/full/10.1111/ecog.02881) discusses choosing validation for structured data. Neither supplies a numerical correction factor for this BC dataset.

**Do not shrink AOI uncertainty as if every pixel were independent.** For cell volume-density errors with covariance `Cov(e_i,e_j)` and cell intersection areas `a_i` in hectares,

\[
\operatorname{Var}(\widehat T-T)
=\sum_i\sum_j a_i a_j\operatorname{Cov}(e_i,e_j).
\]

This equation explains why a plot RMSE divided by the square root of the number of map pixels can be seriously misleading. Shared model coefficients, spatial correlation, common inventory/allometry, and common satellite observations can create correlated errors. Use a sampling-design variance for a valid model-assisted estimator, or a clearly labelled model-based uncertainty method that preserves spatial/group dependence. A whole-stand/project bootstrap may assess some model-fitting variability but does not automatically cover all measurement, allometric and transfer errors.

**Useful benchmark outputs:** matched-target bias, RMSE and MAE in m³/ha; errors by species/height/volume/ecological group; prediction-interval coverage when an interval method is justified; field and imagery dates; extrapolation flags; and AOI covered area. Show source-map disagreement separately from empirical validation. Select improvements using held-out evidence, not model complexity or paper-level accuracy claims.
