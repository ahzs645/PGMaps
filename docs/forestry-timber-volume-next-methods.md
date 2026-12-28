# Timber volume: what is not built yet

Written 2026-12-02. Six pieces the timber volume page (`/dev/forestry/timber-volume`,
[forestry-timber-volume.md](forestry-timber-volume.md)) does not do yet, each with what it would add,
what it needs, how to build it on what PGMaps already has, the checks that would make it done, and its
sources. The follow-up research package's registry (`scripts/timber-volume-validation/followup/
research/next-methods.json`) holds twelve candidate methods in machine-readable form; this page
covers the six that matter most for the page and says where each sits in that registry.

Nothing here is built. Where a figure is quoted it is from the work already done
([forestry-timber-volume-validation.md](forestry-timber-volume-validation.md)), not from these
methods.

| #   | Piece                                                      | Works without LiDAR | Works without VRI               | Registry id                                   | Order                                              |
| --- | ---------------------------------------------------------- | ------------------- | ------------------------------- | --------------------------------------------- | -------------------------------------------------- |
| 1   | Broken tops                                                | yes                 | yes                             | (part of `extension_field_tree_sampling`)     | first: small, finishes field trees                 |
| 2   | Other sampling designs                                     | yes                 | yes                             | `extension_model_assisted_aoi`                | second: makes field totals honest for real cruises |
| 3   | NTEMS clips                                                | yes                 | yes                             | (national baseline, section F of the package) | third: one ingest, then a raster source            |
| 4   | Gross volume, merchantability and losses as separate steps | yes                 | yes                             | `extension_gross_to_net_components`           | fourth: explains gaps between sources              |
| 5   | Tree lists predicted from LiDAR or inventory               | yes (from VRI)      | yes (from LiDAR)                | `extension_tree_list_taper`                   | fifth: needs 1 and 4                               |
| 6   | VDYP and TIPSY                                             | VDYP: yes           | no (VDYP starts from inventory) | (BC growth-model lane)                        | last: needs a server or imported tables            |

## 1. Broken tops

**What it adds.** A tree whose top is broken carries no volume above the break. Today the page
compiles every tree to its full height, so a broken-top tree is over-counted. On ten FAIB VRI
clusters near Prince George this, with FAIB's own height models, is most of the −1.4% (median)
difference between the page and FAIB's compiled subplot volumes.

**Inputs.** Per tree: a broken-top flag and either the height at the break or the inside-bark
diameter at the break, plus the estimated full height (the stem the taper equation describes). FAIB's
tree detail flags broken tops in `BROKEN_TOP_IND`; take the break-height and diameter columns from the
non-PSP data dictionary (`non_PSP_data_dictionary_2026Apr20.xlsx`) before mapping them.

**Method.** FAIBBase's `treeVolCalculator` already does this (`BTOPEstimateType`): type 1 or 3 splits
each 10 cm slice into below and above a given break height, type 2 splits at the slice where the
inside-bark diameter falls below a given break diameter. It returns `VOL_BELOW_BTOP` and
`VOL_ABOVE_BTOP`, and merchantable volume stops at whichever comes first, the merchantable top or the
break.

**Build.**

1. Port the broken-top branch into `src/lib/forestry/timberVolume/taper/treeVolume.ts` (same loop,
   same fuzzy comparisons), adding `brokenTop?: { kind: 'height'; heightM } | { kind: 'diameter';
dibCm }` to `TreeVolumeInput` and `belowBreakM3`/`aboveBreakM3` to the result.
2. Extend `faibbase_reference.R` with broken-top trees of each type and regenerate the fixture.
3. Read the flag and break columns in `fieldFile.ts`; carry them through `compileTrees`.
4. Exclude broken-top trees from the Curtis height fit (their measured height is to the break).

**Done when.** The port matches FAIBBase's broken-top output to 10⁻⁹ m³ on the reference trees, and
the ten-cluster comparison against FAIB's compiled subplots narrows.

**Limits.** Dead tops, forks and other defects are not breaks; they are losses (section 4).

**Sources.** FAIBBase `treeVolCalculator.R`
(<https://github.com/bcgov/FAIBBase/blob/master/R/treeVolCalculator.R>, Apache 2.0); FAIB ground
plot compilations and dictionaries
(<https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/>).

## 2. Other sampling designs

**What it adds.** Today a field total assumes a simple random or systematic sample of single plots.
Real cruises are stratified by timber type, use clusters, prism (variable) plots, and measure-and-count
plots, and BC's Cruising Manual sets the sampling error a cruise must meet. Without the design, the
interval is wrong, usually too narrow.

**A known gap today.** A file with `CLSTR_ID` and `PLOT` (FAIB's VRI clusters: five subplots round
one point) is compiled per subplot, and the page then treats each subplot as an independent plot.
Subplots of one cluster are not independent, so the standard error is understated. The first step
below fixes that.

**Inputs.** The design: strata with their areas (ha), the cluster each plot belongs to, plot weights,
measure versus count plots, and for unequal-probability designs each unit's inclusion probability.

**Methods.**

- **Clusters (two-stage)**: compile each subplot, combine them into the cluster's value with the plot
  weights (FAIB's `PLOT_WT`), and treat clusters as the sample units: n is the number of clusters.
- **Stratified random**: total = Σₕ Aₕ ȳₕ, with variance Σₕ Aₕ² sₕ² / nₕ (with a finite-population
  correction where the sampling fraction is not small), degrees of freedom by Satterthwaite.
- **Measure and count plots (double sampling)**: a ratio of measured volume to basal area on the
  measure plots, applied to the basal area of all plots, with the ratio estimator's variance.
- **Unequal probability** (3P, list sampling, PPS): Horvitz–Thompson total Σ yᵢ/πᵢ with its
  variance; the Cruising Manual's 2025 amendment pilots 3P sampling on the Sunshine Coast.
- **Model-assisted with any of the above**: the map-corrected total (already built for simple random
  samples) with the design's weights in the mean difference and its variance.

**Build.**

1. `fieldSample.ts`: a `SampleDesign` (`srs` | `cluster` | `stratified` with strata | `double`), and
   one estimator per design returning the same `VolumeEstimate` with `uncertainty`. Keep `srs`
   exactly as it is.
2. `fieldFile.ts`: read stratum and cluster columns; a strata file (stratum, area ha) or strata drawn
   on the map.
3. The field section: choose the design; show n per stratum or the number of clusters; say which
   estimator ran.

**Done when.** Each estimator reproduces a worked example from a sampling text or the Cruising Manual
to the published digits, a simulation (sampling a synthetic stand many times) shows the 95% interval
covers the true total about 95% of the time for each design, and the FAIB cluster file gives a wider,
honest interval than today.

**Limits.** No design rescues plots placed by choice. Provincial PSPs are subjectively located, so
they support model checking, not design-based totals for a block.

**Sources.** BC Timber Pricing Branch, Cruising Manual (2020 with amendments; fixed-area,
variable-plot and double sampling; the 2025 3P pilot):
<https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/timber-pricing/timber-cruising/2020_cruise_master.pdf>,
amendment 5
<https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/timber-pricing/cruising-manual/2020_cruise_amend_5.pdf>;
model-assisted estimation: <https://research.fs.usda.gov/treesearch/60328>,
<https://research.fs.usda.gov/download/treesearch/42619.pdf>.

## 3. NTEMS clips

**What it adds.** A national gross stem volume for 2022 at 30 m everywhere in BC: the one numeric
volume layer that exists where there is neither inventory nor LiDAR. Today it can only be imported as
a clip someone made elsewhere.

**Why it is not a live read.** The product is one 9.63 GB ZIP. The 7.93 GB GeoTIFF inside it is
DEFLATE-compressed as a ZIP member (7.22 GB compressed), so it cannot be read by byte range: a reader
must inflate the stream from the start. The provider's map service answers WMS (pictures) but has
WCS (numbers) switched off, and NFIS sends no CORS headers. All of this was checked
(`followup/evidence/ntems-access.json`).

**Facts from its metadata.** Reference year 2022; 30 m cells (0.09 ha); gross stem volume density in
m³/ha; individual-tree gross volumes by species allometry summed per plot, mapped from Landsat with a
LiDAR-plot framework by nearest-neighbour imputation; provider statistics 0 to 2,352.6 m³/ha; the
provider positions it for strategic monitoring, not operational use. Its grid is the national
Lambert projection (world file origin −2,660,895.5, 2,998,833.1), which PGMaps does not read, so the
clip must be reprojected.

**Build.**

1. A one-time ingest script (`scripts/ntems/ingest.sh`, run by hand, not in CI): download the ZIP
   once, unzip the TIFF, `gdalwarp` the BC extent to EPSG:3005 at 30 m (nearest neighbour: these are
   densities, not to be smoothed), write a Cloud Optimized GeoTIFF with internal overviews (Float32
   with predictor 3, or UInt16 at 0.1 m³/ha, which holds the 2,352.6 maximum), and record the source
   ETag, size and SHA-256.
2. Publish it on the project's data host (`docs/agent-rules/data.md`, **Data hosts**) and add a raster source file
   `src/lib/rasterSources/sources/ntems-gsv-2022.json` (`access: cog`, unit m³/ha, the density
   classes), so the shared raster reader, the save-for-GIS path and the page all read it like ESA CCI.
3. In the page: NTEMS becomes a live national estimate (`quantity: gross-stem`,
   `evidence: national`), its method state Ready, and it is compared with VRI on common ground. It is
   never the best figure when the target is net merchantable volume.

**Done when.** Values read by the page at 50 random points match GDAL on the original national TIFF
(nearest cell, after the reprojection's tolerance), no-data and the non-forest mask behave as the
README says, and a clip's area total matches GDAL's zonal sum on a test polygon.

**Limits.** Gross stem volume, not merchantable and not net: it will read above VRI wherever stands
are large. A 2022 snapshot. Storage and egress for a BC-wide COG of several hundred MB to a few GB.

**Sources.** NTEMS portal <https://opendata.nfis.org/mapserver/nfis-change_eng.html>; Open
Government record
<https://open.canada.ca/data/en/dataset/659c4e3b-bd54-4685-ae54-3741b10c0c1e>; archive
<https://opendata.nfis.org/downloads/forest_change/CA_gross_stem_volume_2022.zip> (Open Government
Licence – Canada).

## 4. Gross volume, merchantability and losses as separate steps

**What it adds.** Sources disagree partly because they measure different things: whole-stem gross
(NTEMS), gross merchantable (measured trees on the page), net merchantable (VRI, compiled plots). A
chain of three visible steps, each with its own rule and source, would show where a gap comes from:

> whole-stem gross → (stump, top, minimum DBH, minimum log) → gross merchantable → (decay, waste,
> breakage) → net merchantable

**What exists.** The first step is already exact for measured trees: the taper port gives whole
stem, merchantable and stump volume per tree, and utilization is a setting. What is missing is the
loss step and, for maps, the first step.

**Inputs.** For losses: matched gross and net merchantable volumes. FAIB's tree detail carries both
per tree (`VOL_MER`, `VOL_NTWB`) for hundreds of thousands of trees; PSP compilations use BEC-based
loss factors and non-PSP ones cruiser-called losses, so the two must not be pooled blindly. For maps:
the species and size structure behind the map (from VRI or a tree list, section 5).

**Method.** Loss fraction L = 1 − Σ net / Σ gross, fitted by species group, BEC zone, age or size
class and damage where the data support it, with its uncertainty; net = gross merchantable × (1 −
L). A loss already deducted in an input is never deducted again (VRI's volumes are net already).

**Build.**

1. `src/lib/forestry/timberVolume/losses.ts` (DOM-free): a loss table with each class, its fraction,
   n and source, and `applyLosses(estimate, table)` returning a new estimate whose quantity is net
   merchantable and whose definition names the table.
2. A script that builds the table from FAIB's non-PSP tree detail (and, separately, PSP), with the
   class counts, committed as JSON with its source hashes.
3. The page: a **Losses** row under a gross merchantable estimate (field plots, imported gross
   layers), shown as its own step, with the net result labelled derived.

**Done when.** On held-out FAIB plots the derived net matches FAIB's compiled net within a stated
tolerance by class, and the page never applies a loss table to an estimate that is already net.

**Limits.** No universal deduction: a loss fraction from provincial plots is a provincial average.
Local decay can be far off it. A biomass or gross-stem map needs the first step (structure) before
any loss can apply.

**Sources.** FAIBBase (<https://github.com/bcgov/FAIBBase>); VRI data dictionary
<https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/data-management/standards/vegcomp_poly_rank1_data_dictionaryv5_2019.pdf>;
FAIB ground plot compilations (above); Kelley, Trofymow and Bone (2022)
<https://doi.org/10.3390/rs14092204>.

## 5. Tree lists predicted from LiDAR or inventory

**What it adds.** A single regression predicts one total and cannot answer "how much at 17.5 cm
instead of 12.5 cm", "how much spruce", or "how much small wood". A tree list per stand (stems per
hectare by species and diameter class, with heights) can: run it through the taper port at any
utilization. The page's field compiler (`compileTrees`) already takes a tree list, so a predicted list
plugs in unchanged.

**Two routes.**

- **Donor tree lists (nearest-neighbour imputation).** For each target stand or LiDAR cell, find
  the most similar measured plots by auxiliary variables (VRI: leading species and percentage, age,
  height, basal area, stems/ha, site index, BEC; LiDAR: p95 height, cover, height spread), and take
  their measured tree lists, optionally scaled to the target's basal area. FAIB's tree detail
  (367,096 non-PSP tree records, plus PSPs) is the donor pool.
- **Diameter distributions.** Recover a Weibull (or a mixture, for layered stands) from stand
  attributes: VRI gives basal area and stems/ha, so the quadratic mean diameter is
  √(BA / (0.00007854 × N)); parameter recovery matches the distribution to those moments; heights
  from a height–diameter curve.

**Build.**

1. `src/lib/forestry/timberVolume/treeLists.ts` (DOM-free): `imputeTreeList(target, donors, k)` and
   `recoverWeibull(ba, n, minDbh)`, both returning `FieldTree[]` marked predicted.
2. A donor library built by script from FAIB plots (compact: per plot its auxiliary variables and
   tree list), served as data, never bundled.
3. The page: a **Predicted tree list** estimate per VRI piece or LiDAR cell, compiled by the taper
   port, labelled a prediction, with its utilization following Settings.

**Done when.** On FAIB plots held out by TSA and by 50 km blocks (the benchmark harness in
`followup/compare_models.py`), predicted volume at 12.5, 17.5 and 22.5 cm and the species-size
distribution are each compared with the measured ones, against VRI and the linear LiDAR model on the
same plots.

**Limits.** Imputed diameters and heights are predictions, not measured trees, and must stay labelled
so. Donors from elsewhere carry their region's stand structure. One unimodal distribution
misrepresents layered stands.

**Sources.** Package registry `extension_tree_list_taper`; BC LiDAR-based diameter distributions
<https://www.mdpi.com/1999-4907/6/8/2608>; tree-list imputation
<https://www.sciencedirect.com/science/article/abs/pii/S0378112702003213>; FAIBBase; FAIB ground plot
compilations.

## 6. VDYP and TIPSY

**What it adds.** Volume at another year (the inventory is projected to 2025) and growth scenarios:
VDYP for unmanaged stands, TIPSY for managed ones, the models BC uses in timber supply analysis.

**What to know first.** VRI's published volumes are themselves VDYP projections, so rerunning VDYP on
VRI polygons agrees with VRI by construction: agreement is not validation. Neither model runs in a
browser:

- **VDYP**: the province's model for unmanaged stands. VDYP7 runs as a console program; the
  open-source `bcgov/nr-vdyp` repository (Java) is the current code. Its inputs are VRI's polygon and
  layer attributes (species composition, age, height, site index, crown closure, basal area,
  stems/ha).
- **TIPSY** 4.x: a Windows program for managed-stand yield tables from TASS, with BatchTIPSY
  Composer for batches, under a ministry use policy. Its "gross" can include dead and thinned trees,
  which is not VRI's standing quantity.

**Build.**

1. **TIPSY first, by import.** Read a TIPSY or BatchTIPSY yield table (CSV) as a yield curve: volume
   by age under its stated utilization. Apply it to a stand of known age as a labelled managed-stand
   scenario, never as a measurement.
2. **VDYP by service.** A small server job (outside the static site) that runs `nr-vdyp` on VRI
   polygon and layer records for an area and a target year, returning per-polygon volume by
   utilization. Then the page shows **VRI projected to year Y** beside the published 2025 figure.
   Until that exists, document how to run VDYP7 console on an export and import its output.
3. In both cases record the model version, inputs and settings with the estimate.

**Done when.** VDYP run on a sample of VRI polygons at their projection year reproduces the published
VRI volumes within the model's rounding (proving the inputs are read right), and a TIPSY table
imported for a known stand reproduces TIPSY's own volume at that age.

**Limits.** VDYP is for unmanaged stands, TIPSY and TASS for managed ones within their supported
species and regions. A model run is a scenario. The page must not present it as current measured
volume.

**Sources.** VDYP:
<https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/growth-and-yield-modelling/variable-density-yield-projection-vdyp>,
<https://github.com/bcgov/nr-vdyp>, VDYP7 console instructions
<https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/growth-yield/vdyp7console_instruction.pdf>.
TIPSY:
<https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/growth-and-yield-modelling/table-interpolation-program-for-stand-yields-tipsy>,
use policy
<https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/software/tipsy_use_policy_jan_2023.pdf>,
software download
<https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/field-forms-and-software/software-download>.

## Not in this list

The package's registry has eight more candidates, not planned here: stratum ratio calibration of VRI,
VRI with a LiDAR residual correction, regularized or nonlinear LiDAR models (the log-volume candidate),
satellite upscaling (AlphaEarth, SCANFI), historical plots through a structural bridge, photogrammetric
canopy over existing terrain, 3-PG scenarios, and hybrid area-based and crown models. The benchmark
results for the first three are in the validation write-up.
