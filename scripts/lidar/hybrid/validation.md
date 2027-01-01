# External validation

The public inventories in this review lack independently tagged crown identities and mill output linked to harvested stems. Generate empty headers with the template command below. No field or mill result in this folder is simulated as observed evidence. Work in a copy. All IDs should be pseudonyms. Keep the private linkage key with the data owner.

Run from scripts/lidar/hybrid after repository setup. Use Python 3.12 with numpy, pandas, scipy, plus Node 24 for log checks. Keep the intake folder outside the repository. Run python validation.py test for two synthetic plumbing checks. Run python validation.py template /private/path-to-folder to create fresh headers. Process survey and mill inputs separately.

## Surveyed identities

Run python validation.py survey /private/path-to-folder

* crowns.csv must contain the complete detected candidates, including extras. Use one unique crown_id per plot. Coordinates must share a projected system in metres with the field stems. Height is ground relative.
* controls.csv requires survey RMSE in metres, independently established crown and stem IDs, and roles fit or test assigned before reviewing model output. Supply at least three spatially distributed fit pairs and a separate test pair per plot. Include more than these numerical minima for a meaningful study. Record reference date, projection, epoch, survey method and who checked the crown associations in the project record. A plausible nearest neighbour is insufficient evidence.
* checked_controls.csv tests a robust median horizontal translation. Fit crowns are excluded from evaluation. Test records are paired one to one within 2 m and 3 m height using minimum-cost assignment. An incorrect candidate counts as incorrect even if close. Compare correct counts, residuals and unmatched rows. Only known crown identities can be scored here. Keep an independent complete census, including trees with no visible crown, for omission and recall tests. Survey RMSE is recorded for stratification. It is not a model weight.

## Complete field census

Run `python validation.py census /private/path-to-folder` when the crew has counted every eligible tree and independently checked all crown associations. Use the same crowns.csv and replace the sparse control sample with census.csv. Keep all files private. Assign unique IDs within each plot. Agree on a common footprint, acquisition dates, edge rule and height threshold first. Use live standing trees above 10 m for a comparison with the hybrid example.

- Include every fit tree with its verified ID. Mark all remaining stems as test. Use status linked and one confirmed crown ID or status missed with a blank crown ID. Never treat unresolved associations as omissions. Reconcile split and merged crowns to a single primary association before scoring. Leave extra detections in crowns.csv.
- Use field-observed species codes and yes or no for suppressed. Classify suppression in the field independently of whether the crown is visible.
- checked_census.csv shows the picks, wrong neighbours and unmatched stems. checked_plots.csv counts omissions, extra candidates and suppressed stems. Detection F1 uses the verified links and is independent of the fitted translation. Identity recall counts correct assignments over all test stems. Both exclude fit stems and their candidates. A fully missed plot has no fit controls and needs a separate census-only assessment.

## Compare local imagery

Run `python survey_species.py /private/path-to-folder /private/results` with the complete census. Use imagery.csv to map each plot to its ecological zone and a unique simple chip name. Use one non-repeated plot per chip. Supply these registered GeoTIFFs under imagery/CHIP/. Use a common projected metre CRS, the same extent and north-up grids. Confirm alignment on independent features. A matching raster grid cannot establish correct geolocation.

- chm.tif contains one band of normalized heights on a 1 m grid. rgb.tif contains red, green and blue at a single native resolution of 5, 10, 20, 25 or 50 cm.
- labels.tif is an integer raster aligned to RGB. Use positive numeric crown IDs without leading zeros and zero for background. Delineate the crowns before checking field IDs. Resolve overlapping pixels consistently. Inspect shadow, date differences and partial crowns.
- An optional bands.tif contains two or more co-registered spectral bands at 1 m. Supply all chips with the same radiometric processing and band order. Never synthesize extra bands by enlarging RGB.

Check imagery_coverage.csv for omissions and missing pixels. The species comparison uses all verified usable crowns, including fit trees, with whole spatial groups held out from training. Chips closer than 10 m stay together. Supply at least five independent groups. No repeated stems may occur across chips. Compare the native image with its 1 m average and the optional spectra, all with canopy features. Inspect species_scores.csv and differences.csv for macro F1 and paired uncertainty. Keep independent regions for final validation. Crown footprint peak counts are a separate diagnostic.

## Cruise, scale and mill records

Run python validation.py mill /private/path-to-folder

* stems.csv takes one record per harvested stem with block and stem keys, BC species and ecological zone codes, field dimensions, separately compiled gross and net merchantable cubic metres and a verified number of actual logs including zero. This should be an independent validation block held out from model selection. Record bark basis, stump, top, minimum lengths, DWB deductions, grade and scale conventions, measurement dates and field protocol separately. Compare only on the same merchantability and scaling basis.
* logs.csv takes one observed cut per stem and log ID. Use actual physical length, small-end diameter inside bark, product sort, scaled log m³ and optional attributable lumber m³. Leave lumber blank when unavailable. Do not allocate batch totals to stems by guesswork. Avoid joining per-log and stem totals by approximate positions. If only batch data exist, obtain batch-to-block reconciliations and use a separate aggregate validation design.
* Replace intake/sorts.json with the matching schedule before scoring. The supplied rates are illustrative CAD per m³. Supported lengths and trims are on 0.1 m increments, minimum length 3 m, minimum end diameter 10 cm. The model assumes contiguous cuts and no defect exclusions. Add mill rules and grade constraints before interpreting differences as avoidable loss.
* checked_stems.csv gives signed predicted minus observed errors. checked_blocks.csv aggregates errors and absolute errors by block. checked_sorts.csv compares count and scaled m³ by sort. Length and small end are retained as observed inputs for review. The check does not pair individual predicted cuts to real logs. Observed lumber recovery is reported only for stems with complete positive log volume and attributed lumber data. Predicted paid volume is a log volume, never a prediction of lumber output. No independent lumber yield function is fitted.
* The checks reject duplicated keys, unmatched observed logs, missing required fields and incomplete log counts. Do not represent an incomplete delivery as a zero-log stem.
