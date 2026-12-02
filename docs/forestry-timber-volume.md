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

## An estimate

Every source produces a `VolumeEstimate`, never a bare number:

- **quantity**: net inventory volume, gross stem volume, gross merchantable volume, a biomass
  scenario or unknown. Different quantities sit side by side and are never added or averaged.
- **definition**: the utilization, live or dead, and what is deducted, in words.
- **evidence**: `imported` (your layer), `inventory` (VRI), `national` (NTEMS and other national
  maps) or `scenario` (biomass turned into volume on stated factors).
- **totalM3** over **supportedHa** only, with **missingHa** (no value: unmapped, a treed stand with
  no volume at the utilization, no-data cells, ground the raster does not reach) and **excluded**
  ground (known and left out on purpose: non-treed stands, stands under the minimum age), each with
  its hectares and any volume it recorded.
- **partial** notes (dead volume not reported, an assumed death year, a read that stopped at its
  limit) and **dates**.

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

A raster counts a cell when its centre is inside the area. Where the counted cells add up to more
ground than the polygon has (a ragged edge), each stands for its share, so the density is kept and
the support never passes the area.

## Best available

`bestAvailable` takes the estimates with a value covering at least half the area (coverage = all
but the missing ground) and leads with the strongest evidence: your layer, then VRI, then national,
then the scenario; coverage breaks a tie. It always says why. It is the best available figure, not
a validated one.

## Comparing sources

Two estimates are compared only on the ground both cover (`commonFootprint`): VRI pieces against a
raster's cells there, in m³/ha. When the quantities differ the gap is said to be partly definition.
Agreement between two estimates is a consistency check, never a validation: that needs independent
field plots.

## Method states

Every pathway in the package is listed with a state for the area: Ready, Partial, Reads for an
area, No values here, Needs a file, Needs a calibrated model (CHMv2, SCANFI, AlphaEarth and other
height or embedding models: they predict height or biomass, not merchantable volume, and need local
plots or LiDAR to become volume), Runs outside this page (VDYP, TIPSY, FAIBBase, plot or LiDAR
calibration) or Not available here.

## The heat map

The heat map is VRI m³/ha by stand over the whole view from zoom 12 (`readVriForView`, a BBOX read
capped at the stand limit), in the same classes as the area map. It is a scouting map: it is never
summed, and a total always comes from an area. A kernel heat map would blur stand edges and invent
values between stands, so it is not used.

## Export

**Save & export** writes a ZIP: `estimates.csv` (every estimate with its quantity, definition,
supported, missing and excluded ground), `vri-pieces.geojson` (the clipped pieces with their m³/ha)
and a `README.txt`.

## Not built yet

VDYP and TIPSY yield runs, plot and LiDAR calibration of the height models, LEFI discovery by
area, and a LiDAR product index. They are listed in the Methods pane as running outside this page.
