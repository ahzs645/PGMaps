# Timber volume

`/dev/forestry/timber-volume` answers one question for any area: which sources can estimate its
timber volume, what each one says, and which is the best available here, with why. It also maps
inventory volume per hectare over the view (the heat map), for scouting before there is an area.

It is built on the shared workspace kit ([workspace-interfaces.md](workspace-interfaces.md)) in a
Ribbon and a Guided mode, as road design and legal review are. The research behind it is the timber
volume research package (VRI baseline, enhanced inventory imports, LiDAR calibration, NTEMS
fallback, the satellite and canopy-height models as calibration inputs only).

## Files

| Part                                        | File                                               |
| ------------------------------------------- | -------------------------------------------------- |
| Estimate types, quantities, evidence        | `src/lib/forestry/timberVolume/types.ts`           |
| VRI over an area, and over the view         | `src/lib/forestry/timberVolume/vriArea.ts`         |
| Volume rasters (imported, biomass scenario) | `src/lib/forestry/timberVolume/rasterArea.ts`      |
| Volume polygon layers (eVRI/LEFI, licensee) | `src/lib/forestry/timberVolume/polygonArea.ts`     |
| Common-footprint comparison                 | `src/lib/forestry/timberVolume/compare.ts`         |
| Pathways, states, best available            | `src/lib/forestry/timberVolume/methods.ts`         |
| m³/ha classes for both maps                 | `src/lib/forestry/timberVolume/densityClasses.ts`  |
| Page state (areas, reads, estimates)        | `src/pages/dev-forestry-volume/useTimberVolume.ts` |
| Page, map, steps, panes, export             | `src/pages/dev-forestry-volume/`                   |
| Interfaces                                  | `public/timber-volume-layouts.json`, `interface/`  |

Everything under `src/lib/forestry/timberVolume/` is free of DOM and network access: readers take a
`fetch`, rasters come in as `RasterWindow`s from the shared raster sources
([raster-sources.md](raster-sources.md)).

Opened from a plan, the map starts on the plan's block. **Estimate volume** then adds it as an area.

## An estimate

Every source produces a `VolumeEstimate`, never a bare number:

- **quantity**: net merchantable volume (VRI's, and compiled plot NTWB), gross stem volume, gross
  merchantable volume, a biomass scenario or unknown. Different quantities sit side by side and are
  never added or averaged.
- **definition**: the utilization, live or dead, and what is deducted, in words.
- **evidence**: `field` (plots measured in the area), `imported` (your layer), `inventory` (VRI),
  `national` (NTEMS and other national maps) or `scenario` (biomass turned into volume on stated
  factors).
- **totalM3** over **supportedHa** only, with **missingHa** (no value: unmapped, a treed stand with
  no volume at the utilization, no-data cells, ground the raster does not reach) and **excluded**
  ground (known and left out on purpose: non-treed stands, stands under the minimum age), each with
  its hectares and any volume it recorded.
- **partial** notes (dead volume not reported, an assumed death year, a read that stopped at its
  limit) and **dates**.
- **uncertainty**, only for an estimate from field plots: the standard error and a 95% interval
  (Student's t), with the sampling design it assumes.

Missing ground is never zero. A total is Σ(piece area × piece density) in BC Albers hectares, as
the AVAST rule says; never a mean density × gross area.

## Sources

- **VRI** (live, DataBC WFS `VEG_COMP_LYR_R1_POLY`, read by POST with `INTERSECTS`): stands clipped
  to the area in BC Albers, each volumed by `inventoryDensity` under the settings (utilization 12.5,
  17.5 or 22.5 cm or by species, dead rule, minimum age). A layer with more than 6,000 stands stops
  and says so. The 093G086 example reproduces the package's figures: 228.17 ha, 30 pieces,
  36,795.9 m³ at 17.5 cm, 37,036.36 m³ at 12.5 cm, none at 22.5 cm (`timberVolume.test.ts`).
- **Your volume layer** (eVRI, LEFI, a licensee's LiDAR volume, imported): polygons with an m³/ha
  field. Overlap is counted once.
- **Your volume raster** (NTEMS gross stem volume, a LiDAR volume surface, imported): an m³/ha
  GeoTIFF. NFIS and the BC object store send no CORS headers, so NTEMS is a file import, never a
  live read.
- **ESA CCI biomass as stem volume** (scenario, live): biomass × stem fraction ÷ basic wood density,
  both editable (defaults 0.7 and 0.4 Mg/m³). Labelled a scenario everywhere it prints.

- **Field plots or measured trees** (CSV): section **Field plots** below.

A raster counts a cell when its centre is inside the area. Where the counted cells add up to more
ground than the polygon has (a ragged edge), each stands for its share, so the density is kept and
the support never passes the area. Where two brought windows overlap, a cell centre counts once.

## Best available

The best figure measures one stated quantity: Settings → **The best figure measures** (net
merchantable by default; gross merchantable or gross stem). `bestAvailable(estimates, { target })`
considers only estimates of that quantity with a value covering at least half the area (coverage =
all but the missing ground), and leads with the strongest evidence: field plots, then your layer,
then VRI, then a national map; coverage breaks a tie. A scenario is never chosen; a brought file is
ranked only once its volume definition is named in step 2; an estimate of another quantity is
listed and set aside. `setAsideReason` says why for each, and the page lists them under the best
figure. With none of the requested quantity, nothing is called best. It is the best available
figure, not a validated one.

## Comparing sources

Two estimates are compared only on the ground both cover (`commonFootprint`): VRI pieces against a
raster's cells there, in m³/ha. When the quantities differ the gap is said to be partly definition.
Agreement between two estimates is a consistency check, never a validation: that needs independent
field plots.

## Method states

Every pathway in the package is listed with a state for the area: Ready, Partial, Reads for an
area, No values here, Needs a file, Needs a calibrated model (CHMv2, SCANFI, AlphaEarth and other
height or embedding models: they predict height or biomass, not merchantable volume, and need local
plots or LiDAR to become volume), Runs outside this page (VDYP, TIPSY, plot or LiDAR calibration)
or Not available here.

## Field plots

A CSV brought with the area's files is read as field data when it has trees or plot volumes
(`fieldFile.ts`; column names are matched loosely, and FAIB's `faib_tree_detail.csv` reads as is):

- **Trees**: plot (or `CLSTR_ID` and `PLOT`), species, DBH (cm), height (m); optionally live/dead
  (`LV_D`), BEC zone, a per-tree expansion in trees/ha (`PHF_TREE`) and longitude/latitude. Each tree's
  volume comes from BC's Kozak (2002) BEC taper equations, ported from FAIBBase
  (`taper/treeVolume.ts`, `taper/NOTICE.md`): 10 cm slices from a 30 cm stump, merchantable to a 10 cm
  inside-bark top, no merchantable volume under one 3 m log. It matches FAIBBase's own
  `treeVolCalculator` to 10⁻⁹ m³ on 192 reference trees and FAIB's compiled `VOL_WSV`/`VOL_MER` on
  4,987 measured trees from the provincial plot data. Expansion is the file's `PHF_TREE` where
  given (so nested subplots and plot weights count as designed), else the plot design: fixed area
  (1 / area) or prism (BAF / basal area). A plot's figure is **gross merchantable** m³/ha of live
  trees at or above the chosen DBH: no decay, waste or breakage is deducted.
- **Missing heights** are, by default, estimated from a Curtis curve, ln(H − 1.3) = a + b / DBH,
  fitted to the file's own measured trees of the same species group (5 or more), or all its measured
  trees; each estimated height is counted on the page and marked in the export. Turned off, a tree
  without a height has no volume and its plot reads low, said on the page. Broken tops are not
  modelled. On ten FAIB VRI clusters near Prince George (36 subplots, 98 of 202 heights measured),
  the compiled subplot volumes are within −1.4% (median) of FAIB's own compilation, −3.8% in total;
  the gap is FAIB's own height models and broken tops.
- **Plot volumes**: a plot column and an m³/ha column, as their compiler defines them: name the
  quantity in step 2 (unknown until then, so never ranked best).

Plots outside the area are left out; plots without coordinates count as inside. Two estimates follow
(`fieldSample.ts`):

- **Plot mean**: area × mean plot m³/ha, with standard error area × s / √n and a t-based 95%
  interval.
- **A map corrected by the plots** (model-assisted difference estimator): area × (the map's mean
  over the area + the mean plot − map difference at the plots), with its standard error, for VRI
  (`vriValueAt`: the piece's density, 0 on ground the rules leave out) and each brought raster. Only
  when the map measures the plots' quantity and leaves under 1% of the area without a value; else
  the page says why.

Both assume the plots are a simple random or systematic sample of the area. Plots placed by choice
(the provincial plots are not a sample of any block) or a stratified cruise need their own design
weights, and the page says so. The export adds `field-trees.csv` (each tree's volumes, expansion,
estimated height flag and any problem) and `field-plots.csv`.

## The heat map

The heat map is VRI m³/ha by stand over the whole view from zoom 12 (`readVriForView`, a BBOX read
capped at the stand limit), in the same classes as the area map. It is a scouting map: it is never
summed, and a total always comes from an area. A kernel heat map would blur stand edges and invent
values between stands, so it is not used.

## Export

**Save & export** writes a ZIP: `estimates.csv` (every estimate with its quantity, definition,
supported, missing and excluded ground, and a field estimate's standard error and interval),
`vri-pieces.geojson` (the clipped pieces with their m³/ha), a `README.txt`, and with field data
`field-trees.csv` and `field-plots.csv`.

## Volume of any shape

`<MapVolumeTool />` (`src/components/forestry-volume/`) puts **Timber volume of an area…** in any
map's right-click menu: draw a polygon and a card gives its VRI volume under a utilization you
choose, with the hectares that carry volume, the ground left out and any with no value. **Every
source** hands the shape to this page (`handoff.ts`, kept in the browser for ten minutes and taken
once), which opens with it as an area. The card and the page read through the same hook
(`useAreaVolume`), so the two never disagree. Road design, block planning, legal review and AVAST
render it.

## Rules

Settings → **Rules** sets the VRI rules in one step: the inventory as published (17.5 cm, live, all
ages), **AVAST** (17.5 cm, live plus reported dead, stands 60 years and older, how AVAST derives
`CMM_m3ha`; `VRI_AVAST_RULES`) or the Prince George TSR scenario (pine-leading stands at 12.5 cm,
dead volume on the shelf-life curve, 60 years and older). Each field can then be changed.

## Provincial LiDAR files

FAIB's LiDAR forest products are in EPSG:3153 (NAD83(CSRS) BC Albers), which the shared raster
sources read. A LiDAR volume surface on that grid imports as a volume raster as it is.

## Validation

[forestry-timber-volume-validation.md](forestry-timber-volume-validation.md): the app's VRI
implementations against each other; VRI, the AVAST derivation, the CCI scenario and LiDAR models
against 147 BC field plots inside published LiDAR tiles; the follow-up benchmark of twelve model
variants and what PGMaps checked of it; and the sources.

## Not built yet

Broken tops, other sampling designs (clusters, strata, double and 3P sampling), NTEMS clips, gross
volume and losses as separate steps, tree lists predicted from LiDAR or inventory, and VDYP and
TIPSY: each is planned, with its inputs, method, build steps, checks and sources, in
[forestry-timber-volume-next-methods.md](forestry-timber-volume-next-methods.md). Until the cluster
design is built, a file of FAIB-style clusters (`CLSTR_ID` and `PLOT`) is compiled per subplot and
its interval is too narrow, because subplots of one cluster are not independent.
