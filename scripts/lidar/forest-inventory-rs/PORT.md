# Rust API crosswalk for FAIBBase 2.0.0

Scope is the [34 named exports at the pinned revision](https://github.com/bcgov/FAIBBase/blob/84b789542116ceb72110f7b173f661149402580c/NAMESPACE). The two S4 method exports repeat existing function names. Use this as a computational library. A caller converting an R workflow must adapt the data structures, missing values, factor coding, grouping and output formats.

| R export | Rust entry point | Evidence and limits |
| --- | --- | --- |
| BEC2IC | inventory::region | Coastal and interior lookup. Unknown returns None. |
| DBHClassifier | inventory::dbh_class | R fixtures include a custom cap. The smallest half-class maps to zero in the tested R code. |
| DIB_ICalculator | Stem::new, Stem::dib | 1,024 keys × four heights. DBH in cm, height in m. |
| HegyiCICalculator | inventory::hegyi | Spatial index. Previous pilot checked 1,140 crowns at two radii. |
| PHFCalculator | inventory::per_ha | R fixed and variable area cases. Pass basal area only for variable sampling. |
| SIInBC | gis::si_in_bc | GDAL, local Site_Prod_*.tif, 22 species names. Tests include nodata, exterior, lines, point and simple polygon. |
| UTM_Convertor | gis::utm, gis::reproject | x,y order. Supply source EPSG for NAD83. utm uses northern WGS84. |
| annualGrowthRateCalculator | inventory::annual_growth | Increment and bark in mm. R reference cases. |
| appendedCat | tables::append_text | Compose strings. Caller handles output. |
| areaProportion | survey::area_proportion, survey::circular_area_proportion | 359-sided focal polygon clipped to a convex base. Analytic test cases. |
| biomassCalculator | forestry::biomass | 176 R totals on fixed dimensions including the two published sources, with and without height. Generic height equations are flagged. |
| boundaryTreeFlag_mirage | survey::boundary_flags with Correction::Mirage | Reflect the plot centre across each line. Synthetic geometry. |
| boundaryTreeFlag_walkthrough | survey::boundary_flags with Correction::WalkThrough | Project a doubled stem vector. Synthetic geometry. |
| checkLD_remeas | tables::check_ld | One subject per call, true means dead. Tests include a reversal. |
| checkMissing_remeas | tables::missing | Explicit measurement schedule, middle and tail gaps, optional death cutoff. |
| checkSize_remeas | tables::sizes | Ordered deltas, direction, four tolerance modes and optional annual rate cap. |
| convertSI2SI | forestry::site_index | 152 ordered rules. 800 single-input R comparisons and 400 multi-input comparisons in SBS and CWH. |
| getSpatial | gis::spatial | Exact point intersections. BEC, TSA, FIZ, TFL and ownership on a synthetic vector layer. A Gaffney point also returned SBS mk 1. |
| heightEstimateForBTOP_D | forestry::broken_height | Four break cases with each of two searches. Break diameter inside bark in cm. |
| heightEstimateForBTOP_H | forestry::projected_height | Validate projected height or preserve missing. |
| lm_group | tables::lm_group | Householder QR. Caller supplies full-rank numeric design matrix including intercept if wanted. Returns coefficients, n and residual sum of squares. |
| merge_dupUpdate | tables::merge_update | Keyed nullable string rows. Inner, left, right and outer joins. Explicit missing updates propagate. |
| randomStemMapping | survey::random_stems | Seeded resampling by size groups. Test checks extent, repeatability and count. |
| standardizeSpeciesName | forestry::species_name | R and Rust check 207 code mappings. Exact source, genus and code. |
| stemMapping | survey::stem_map, survey::plot_svg | Numeric stem IDs. Survey metre coordinates. North-up SVG or points. |
| stemMappingExtension | survey::extend with Shape::Circle | Hexagonal tiling and optional rotation. |
| stemMappingExtension_square | survey::extend with Shape::Rectangle | Square tiling. Target area in hectares for both variants. |
| taperCoeffsGenerator | taper_coefficients | Five form tables exported offline, 325 distinct within-form rows. |
| taperImplementor | Stem::with_coefficients, Stem::dib | Explicit coefficient input uses the order of src/coeff.csv, padded to eleven entries. |
| treeProfile | Stem::profile, Stem::account | Intact decimetre profiles or explicit section details including stump and break. |
| treeVolCalculator | Stem::account | Height or diameter break, log segments, PSP and whole-stem sums. Three R cases include all log columns. |
| treeVolume | Stem::tree_volumes | Completed slices with strict break cutoff. Return stump, whole and merchantable volumes. |
| walkThroughFlag_field | survey::field_flags, survey::plot_svg | Field pins, classification and optional visual review. |
| walkThroughPins | survey::Boundary::pins | 25 R boundary cases at the default radius of 11.28 m. |

## Compatibility limits

- There are no R objects, recycled vectors, S4 dispatch, formula parsing, ggplot objects or sp/sf return types. Use explicit conversions, one subject or plot at a time when indicated. The internal season helper is available as survey::grow_season.
- Rust uses exact planar boundary tests, a single flag per stem, user radius throughout, and normalized azimuths. R can use rounded polygons and a fixed 11.28 in some expressions. Touching lines, intersections and multiple boundaries require review. Seeds reproduce Rust results only. Support for arbitrary GIS polygon holes, multiparts and rotated site grids is outside the site raster API. Split coverage into simple parts and reconcile shared cells before aggregating.
- GIS requires local GDAL. The fixtures are synthetic. Only the BEC lookup was also exercised with an existing provincial layer. Source schema, CRS, missing records and effective dates must be checked against a production extract. TSA dates require comparable year-first formatting.
- Rust uses Result for invalid inputs and Option for missing outputs. Per-log available cells sum into psp_merchantable. Use psp_reported to retain absence when a required merchantable log cell was unfilled. Inspect individual sections when zero and missing must be distinguished. Do not silently substitute the optimized product tally for this upstream measure.
- Numeric reference cases establish agreement on specific paths. Sampling, table reconstruction, maps and edge handling have narrower evidence. No claim of package-wide bit-for-bit parity, provincial acceptance or operational deployment follows from passing these tests.
