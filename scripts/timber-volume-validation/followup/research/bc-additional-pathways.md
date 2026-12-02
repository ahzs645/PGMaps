# Further BC timber-volume pathways and evidence

Research checked 2 December 2026 UTC. This note records additional methods and source readiness; it does not establish a new operational model or field validation.

## 1. The temporal benchmark needs a strict cohort

The official FAIB **LEFI Product Delivery Specifications, May 2025**, section 4.4, PDF page 11 (printed page 6), says:

> The ground measurements must be located over the lidar area and measured within ±3 years of lidar acquisition.

Primary document: https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/lidar_efi_product_delivery_specifications_june2025.pdf#page=11

Search reference: `turn205994790search33`. The primary document was indexed and returned as full paragraph text; direct PDF retrieval returned HTTP 502/503 in this session. The successful search included the exact query `"lidar_efi_product_delivery_specifications_june2025" "3"` using system2.

The same specification distinguishes Tier 1 height updates from Tier 2 empirical area-based models. Tier 2 target outputs include basal area, stem density, diameter and volume, and calibration and validation use distinct plots. Its preferred CMI-L support is an 11.28 m radius plot, approximately matched by 20 m raster cells; sampling spans BEC, height and canopy-gap conditions.

**Application to PGMaps:** an uncorrected −10 to +2 year plot/sensor cohort is exploratory rather than a conforming Tier 2 calibration cohort. Report the strict ±3 result separately, alongside sample losses, dates, support type and site distribution. Matching a field measurement to lidar does not also match that measurement to a VRI volume projected to 2025. Sensor date, plot date, inventory reference date and projection date must remain separate.

To compare broad-window versus strict-window training, evaluate both on the same held-out strict-date plots with the same spatial/cluster folds. Comparing scores on different test cohorts confounds model quality with dropping difficult observations. Report cohort attrition separately.

An older sensor can still be useful for a different task. McRoberts et al. (2018) found that 12-year-old ALS could improve model-assisted population-mean inference. This involved current field observations correcting an auxiliary map; it does not establish that an uncorrected old plot volume is a valid current pixel label.

Primary paper: https://doi.org/10.1016/j.rse.2017.12.017 ; https://www.sciencedirect.com/science/article/pii/S0034425717305928 . References: `turn140549039search0`, `turn205994790search27`.

## 2. A real additional BC benchmark is now extracted

Kelley, Trofymow and Bone (2022), *Combining Area-Based and Individual Tree Metrics for Improving Merchantable and Non-Merchantable Wood Volume Estimates in Coastal Douglas-Fir Forests*, provides numeric target and predictor tables for 38 plots: Oyster River 14, Sooke/Victoria Watershed South 12, North 12. The downloadable supplement was retrieved and parsed into the accompanying CSV and JSON. Target units are m³/ha. Shared predictor values in the six transposed tables agree exactly; no numeric fields are missing.

These targets have specific utilization rules: 0.3 m stump, 10 cm top, 10 m minimum log length, 12.5 cm DBH except two old-growth blocks at 17.5 cm. Standing dead trees move to the nonmerchantable pool, as does a custom 6% conifer/9% deciduous reduction. They are incompatible with a generic FAIB net125 target. Plot areas are 0.03 or 0.04 ha. Field-minus-lidar lag is +1 year at Oyster River and +2 at Sooke. The paper reports approximately 35% merchantable and 38% nonmerchantable plot RMSE, with separate block comparisons; this is not a province-wide accuracy claim.

Article: https://www.mdpi.com/2072-4292/14/9/2204

Primary university mirror: https://dspace.library.uvic.ca/bitstreams/ef2a2ce5-1d2a-479e-b991-fd434a5c783c/download

Download: https://www.mdpi.com/article/10.3390/rs14092204/s1

References: `turn286587883search0`, `turn286587883search5`, `turn348377115search0`.

Files in this directory:

- `coastal-hybrid-38plots.csv`: tidy numeric benchmark, one row per plot.
- `coastal-hybrid-38plots.json`: same records with explicit JSON types.
- `coastal-hybrid-38plots-metadata.json`: target definitions, column units, checksums, temporal support and evaluation caveats.
- `coastal-hybrid-supplement.txt`: extracted source tables for review.
- `extract_coastal_hybrid.py`: extraction logic; the original PDF and ZIP remain in `work/bc-extension-evidence/` and `work/coastal-hybrid-supplement.bin` respectively.

**Suggested experiment, not yet run:** use this as an external method comparison only. Hold out Oyster River versus Sooke as two geographic families, with optional three-way OR/SWS/SWN evaluation. Keep Sooke block plots together. Do not append these rows to the BC net125 test. All plots come from one published study, so 38 plots are not 38 independent forest regions. The supplement contains already-selected predictors, not all 40 original candidates; a new test cannot independently reproduce the original feature selection. High-volume old-growth cases and mixed DBH thresholds deserve separate reporting. The numeric values are rounded to one decimal.

## 3. Direct products: distinguish downloadable volume from structural inputs

| Product | What is actually established | Practical next action |
|---|---|---|
| NTEMS Canada forest structure 2022 | Official federal portal links a 30 m gross-stem-volume raster, plus basal area and Lorey height. ZIP endpoints returned `application/zip`; national rasters were not downloaded or inspected in this subtask. | Ingest as a strategic gross-volume baseline with year and source preserved. Verify raster scale/no-data/CRS from actual files before computing AOI totals. |
| Boundary TSA Predictive Forest Inventory | February 2026 provincial TSR documentation describes area-based 20 m structural products, including whole-stem volume, and species imputation. It warns that improvements at 20 m may not directly carry to the generalized 1 ha TSR product. | A regional direct-volume adapter is a research candidate until an authorized public raster/vector asset and its metadata are actually obtained. A report naming a product is not a verified download. |
| NorthForM 2023 lidar plots | A March 2026 data paper releases GeoPackages of 30 m lidar-cell metrics, including northern BC examples; the paper reports full and reduced metric sets. | Useful training covariates and a future satellite-to-structure bridge, not ready-made measured merchantable volume. Obtain linked field targets and assess sampling design before training a volume model. |

NTEMS official portal: https://opendata.nfis.org/mapserver/nfis-change_eng.html

Direct published downloads:

- https://opendata.nfis.org/downloads/forest_change/CA_gross_stem_volume_2022.zip
- https://opendata.nfis.org/downloads/forest_change/CA_basal_area_2022.zip
- https://opendata.nfis.org/downloads/forest_change/CA_loreys_height_2022.zip

Catalogue: https://open.canada.ca/data/en/dataset/659c4e3b-bd54-4685-ae54-3741b10c0c1e

The source explicitly limits the national structure products to strategic monitoring rather than operational management. Gross volume cannot be relabelled merchantable net125 or ranked against that target without conversion and independent checks. The portal also advertises annual 1984–2024 biomass, but biomass is not a direct timber-volume update.

References: `turn497095020view1`, `turn548485963search0`, `turn240058297view0`.

Boundary primary source: https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/tsr-annual-allowable-cut/02ts_dp_2026_final.pdf#page=27 ; references `turn545957465search38`, `turn548485963search7`.

NorthForM paper: https://essd.copernicus.org/articles/18/2075/2026/essd-18-2075-2026.html ; dataset DOI: https://doi.org/10.5281/zenodo.16782860 ; reference `turn463396755view2`. The DOI is documented by the paper; the Zenodo files themselves were not downloaded here.

## 4. Model-assisted AOI totals are a separate estimation pathway

For an AOI with a genuine probability sample of current field plots, combine a complete prediction map with a sampling-weighted residual correction:

`estimated total = sum(cell area × predicted m³/ha) + sum(sample expansion area × observed-minus-predicted m³/ha)`

This is conceptually a generalized regression estimator. Exact weights and variance estimation depend on the sampling design, strata, plot support and domain. It produces an area total and sampling uncertainty; a pixel model's random-CV RMSE is not the same quantity. The auxiliary map could be lidar-derived, satellite-derived or an existing inventory prediction.

Strunk et al. (2012) demonstrated this in Pacific Northwest forests using accurately located random field plots and wall-to-wall lidar; their target included total stem volume. Andersen et al. (2024) provides estimators for domain totals, areas and densities with two-stage field-plus-lidar-strip sampling, relevant where wall-to-wall lidar is unavailable. Neither study licenses treating a convenience collection of historical plots as a probability sample.

Primary sources:

- https://research.fs.usda.gov/treesearch/42619 and https://research.fs.usda.gov/download/treesearch/42619.pdf (`turn463396755view1`, `turn669238417view1`).
- https://www.fs.usda.gov/pnw/pubs/journals/pnw_2024_andersen001.pdf ; DOI https://doi.org/10.1139/cjfr-2024-0039 (`turn669238417view2`).

**Gate for existing BC plot inputs:** the official PSP catalogue says plots are subjectively located. Without documented inclusion probabilities, the present collection supports model development and held-out prediction checks, not a design-based claim for an arbitrary AOI. A future upload schema should capture sampling frame, stratum areas, inclusion probabilities/expansion weights, cluster IDs, inaccessible plots and actual plot support. Variable-radius plots need their own support/expansion treatment.

Primary BC metadata: https://open.canada.ca/data/dataset/6d6d115f-4cc2-4141-909e-3344b3a72bcf (`turn638346413search2`).

## 5. Basal-area and tree-list pathways can expose calculations clearly

### Basal area plus measured heights

An interpretable field pathway uses measured species/DBH and heights, plus established taper equations, then expands trees with the plot design. A stand shortcut such as `V ≈ G × Lorey height × form factor` is only a calibrated approximation: the form factor depends on stem shape, species and utilization. Canopy cover is not basal area, and point-height RMS is not quadratic mean diameter.

The downloaded FAIB summaries already contain basal area, density, QMD and multiple volume quantities by utilization. These support a controlled comparison of (a) an empirically fitted stand shortcut and (b) a tree-list/taper sum once individual-tree records and expansion weights are available. Predicting basal area and then volume introduces two stages of error; it is not independent validation if both labels came from the same compilation.

### Nearest-neighbour tree-list imputation

Temesgen et al. (2003) directly tested tree-list imputation for 96 complex southeastern BC stands. The approach preserves observed species-size combinations and accommodates multimodal stands that a single Weibull distribution may represent poorly. However, a credible average distribution can still give a poor volume for an individual stand. A PGMaps candidate would match local ground plots using stand/site/spectral/structural descriptors, carry the donor tree list, and recompile every utilization threshold through the same taper engine.

Primary paper: https://www.sciencedirect.com/science/article/abs/pii/S0378112702003213 ; reference `turn314943245search0`.

**Model test design:** compare empirical donor-tree lists with a fitted diameter distribution on the same spatial holdout. Inputs must include species proportions, density or basal area, height information and a representative local donor library. A height-only relation cannot determine how much wood is in suppressed or missing stems. The existing 38-plot supplement does not include tree lists; it cannot run this pathway by itself.

## 6. Two useful research candidates, with limited scope

**Historical-plot structural bridge.** Leboeuf et al. (2022), in Quebec, used near-synchronous lidar/field calibration for relative density and dominant height, then related those structural attributes to volume using a much larger historical-plot collection. This offers a better rationale for reusing old plots than pairing historical volume directly with current lidar. The published independent check used large harvested blocks, so its 13.7 m³/ha RMSE is not a 10 m pixel accuracy figure. BC needs its own calibration and volume rules.

Primary source: https://www.mdpi.com/1999-4907/13/7/985 ; DOI https://doi.org/10.3390/f13070985 (`turn532030416view1`, `turn995065150search22`).

**Critical-height sampling.** Lo and Lam (2025), UBC researchers working in Taiwan, evaluated a field sampling technique that estimates volume without a fitted tree-volume/taper model. The study found lower precision and efficiency than conventional horizontal point sampling despite consistency advantages. It is a potential field workflow for testing missing or unreliable allometry, not a remote desktop estimate and not a BC validation result.

Primary article: https://www.sciopen.com/article/10.1016/j.fecs.2025.100298 (`turn768349365view0`). Study geography was confirmed separately in the authors' 2025 conference abstract; do not infer BC study location from the UBC affiliation.

## Suggested priorities

1. Establish the strict date/support cohort and explain changes from the earlier exploratory result.
2. Use the extracted coastal dataset for a separately labelled external method check with geographic holdouts.
3. Add the direct national gross-volume baseline as a distinct output type after file-level verification.
4. Build a sampling-design-aware field estimator and a tree-list import/compilation pathway.
5. Treat regional LEFI volume, historical-plot bridging and transferred models as candidates until inputs, definitions and independent local performance are verified.
