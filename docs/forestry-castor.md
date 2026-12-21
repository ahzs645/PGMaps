# Forestry Castor in the browser

`/dev/forestry/castor` is a local forest-management scenario workbench adapted
from the Province of British Columbia's forestryCastor and growingStockCastor
modules. A pure TypeScript worker performs the simulation. SQLite Wasm reads
local legacy databases; it is not a remote database connection. The same page
can be built as a standalone static application for the forestryCastor fork.

This document is the implementation contract. The [source audit](forestry-castor-source-audit.md)
maps every upstream function, declared output and missing dependency to the
browser implementation. The [reference checks](../scripts/forestry-castor/reference/README.md)
define what has been compared independently with the original SQL. The
[native R/SpaDES comparison](../scripts/forestry-castor/native-reference/README.md)
additionally executes 13 synthetic, three-period cases and records both numerical
agreement and explicit browser differences. It is not operational equivalence.

## Start a scenario

1. Open **Forestry → Castor forest scenarios**.
2. Load the synthetic demonstration, load the original dataCastor example, or
   import local inputs. The two examples are explicitly illustrative.
3. Review the inventory, source notes, period length and horizon. Harvest targets
   are **cubic metres per period**, not annual cubic metres. A five-year target
   of 220,000 m³ corresponds to 44,000 m³/year.
4. Set compartments/partitions, priority, constraints, adjacency, retained stock,
   and optional treatments or a prescribed schedule.
5. Run the scenario. The worker reports progress and can be cancelled. Changing
   an input invalidates the displayed result; old worker replies cannot restore it.
6. Review reports, before/after constraint attainment and maps. Keep a baseline
   to compare another scenario, then export the report or a recoverable session.

The browser saves the most recent valid inputs/settings in a dedicated IndexedDB
store. A storage failure is visible. A downloaded session contains the inputs
and settings, written compactly; results are exported separately as
`result.json` in the report bundle, so the session size does not grow with the
number of periods. Import restores the inputs/settings and requires a fresh
calculation; a result embedded by an older export is ignored rather than treated
as a verified current run. An older model version is recorded in provenance when
importing it.

## Used by the visual quality tool

`/dev/forestry/visual-quality` reads a Castor `yields.csv`, session or project for
step 3's recovery timeline, keeping each curve's height by age as given, and writes
a landform's objective as a `constraints.csv` row (`le` on `height`) with the
landform as a `zone:vqo` zone. See [the visual quality contract](forestry-visual-quality.md)
(**Save & export** and **Assessment workspace tools**).

## Implemented workflows

| Workflow | Browser behavior |
| --- | --- |
| Growth and yield | Interpolates supplied volume, height, ECA and other stand attributes by age; supports natural/managed curves and post-harvest transitions. |
| Harvest flow | One or more live/salvage targets per compartment and period, with structured partition conditions. |
| Priority | Ordered block attributes and optional zone priority with an explicit refresh interval. |
| Harvest unit | Pixel selection or complete eligible block units; an oversized priority unit can leave a shortfall. This is a priority queue, not a global optimizer. |
| Cover constraints | `ge`, `le`, no-harvest zones, structured multiple conditions, explicit denominator predicates and start/stop windows. |
| ECA | Aggregate equivalent clearcut area by zone, with an incremental budget check on proposed harvest. |
| Disturbance distance | Constraints on imported distance and optional proximity updates from newly harvested cells. Road recovery and disturbanceCastor's time windows are reported afterwards, not fed back into the run (see Disturbance indicators). |
| Adjacency | Supplied block adjacency and a height-based green-up threshold; relationships must be supplied for actual blocks. |
| Growing stock | Retains the configured fraction of initial merchantable stock and checks the current compartment's remaining reserve before removal. |
| Salvage | Dead-volume targets, selected cells/blocks, and per-period available/harvested/remaining balances. |
| Partial cuts | Explicit entry rules, removed fraction or post-treatment curve, age retention/reset, and subsequent curve/treatment transitions. Removed-volume accounting completes an upstream TODO. |
| Prescribed schedule | Local JSON schedules or an aligned harvest-period/schedule GeoTIFF; the browser keeps its constraint and reserve checks. |
| Sensitivity | Seeded fixed-plan lognormal yield sensitivity, percentile range and probability of achieving a target. This is a browser extension, not the absent upstream gamma calibration. |
| Scenario comparison | Keeps a completed baseline for comparison while input changes require a fresh run. Importing a different project clears the baseline. |

## Outputs

Every report is available in the interface and as a complete CSV; table previews
may show fewer rows. Display limits never truncate the downloaded CSV or event
ledger. The final report bundle includes a printable HTML report; browser printing
can save that report as PDF without a server. The bundle is built in its own
worker (`castorReport.worker.ts`), which reports progress and can be cancelled;
the page stays responsive while it serialises, rasterises and compresses.

| Upstream object / requested output | Web equivalent |
| --- | --- |
| `compartment_list` | Inventory compartments and the compartment fields on all relevant reports. |
| `harvestPeriod` | Explicit period, elapsed years and calendar year in event/report rows. |
| `harvestReport` | Target/effective target, actual volume, annualized volume/area, average age, block count/size, available THLB, transition totals and shortfall. |
| Companion growing-stock report | Initial, before-harvest and after-harvest standing volume and salvage stock by compartment. |
| `harvestPixelList` | Complete harvest/treatment event ledger across every period, including partial-cut fractions. |
| `harvestBlockList` | Per-period harvested block summaries with area, volume and height. |
| `landings` | Provided planning landing pixels or explicitly identified candidate harvest-cell locations; CSV and GeoJSON. These are not road designs. |
| `harvestBlocks` | Most recent harvest year by selected snapshot; earlier harvests remain in the event ledger. |
| `harvestBlocksVolume` | Cumulative harvested m³ per cell, explicitly labelled; this extends the upstream last-written volume raster. |
| `ras.zoneConstraint` | Current constraint state, cumulative constrained periods, and cumulative constrained years as separate map/export choices. |
| `zoneManagement` | Before/after actual percentage, denominator, protected area, target and attainment. |
| `salvageReport` | Completed salvage balance reports rather than the upstream initialized-but-unfilled table. |
| Yield uncertainty | 5th/50th/95th percentiles and target probability under the chosen sensitivity assumptions. |

### Spatial outputs

Map choices are harvest year, cumulative harvested volume, constrained state,
constrained periods, constrained years, stand age, standing volume, height and
ECA. The user selects the period. MapLibre renders actual imported/generated
features on a neutral background; synthetic data are not overlaid as if they were
an operational forest inventory.

GeoJSON uses WGS84 longitude/latitude. Grid polygons preserve the original cell
footprint after projection. Irregular imported GeoJSON geometry is retained.
An inventory with no spatial metadata still supports numerical reports; no
location is invented for it. Projected x/y require an explicit projected CRS.

GeoTIFF requires a regular, north-up grid, an EPSG identifier, metre cell size,
and an explicit zero-based `gridIndex` for each inventory cell. Output is one
Float64 band with the original origin/resolution/CRS and `-9999` NoData. Zeros are
preserved as zeros. The encoder has independent read-back checks because the
installed geotiff.js writer only writes 8-bit image values.

The ZIP contains all reports, original normalized inputs, run configuration,
all-period result snapshots and final-period GeoJSON/GeoTIFF views. The manifest
states that spatial files represent the final period; individual other periods
can be downloaded from the map. It also lists omitted spatial products when the
input lacks a grid or coordinates.

## Data loading and CORS

The only example-data request is a bundled, same-origin SQLite asset:

```text
<Vite BASE_URL>data/forestry-castor/simple_castordb.sqlite?v=<SHA-256>
```

The loader verifies its exact bytes before opening it. The versioned query avoids
reusing an older unversioned service-worker data cache. The worker JavaScript and
SQLite Wasm are compiled asset URLs on the same origin. The standalone build uses
`/forestryCastor/` as its base and includes only Castor data, not PGMaps' unrelated
scraper data.

Local imports use browser file reads. The simulation, data preparation described
below, charts and downloads stay local. No input file is uploaded. No PostgreSQL,
R, ClimateBC, ECCC, GitHub raw-content or remote calculation request is made by a
run. Upstream links in the Methods tab are informational, not data dependencies.
Serving over HTTPS (or localhost for development) supplies the secure context
needed for source checksum verification. This design needs no CORS proxy.

## Original example database

The unchanged public example comes from dataCastor at
`884ce9d726942b3d2eae7b88120bd1b7ad863a19`:

- 696,320 bytes; SHA-256
  `8d19a48acba51de568d6994b8b41c0d9b6d3533aa6ea8c7a0e3cd95afe23535d`.
- 10,000 one-hectare cells in a 100 × 100 EPSG:3005 grid.
- 26 yield knots, ages 0–250; one zone, five silvicultural definitions and one
  transition.
- No blocks, block adjacency, harvest-flow targets or yield-error calibration.
- Initial volume is NULL and must be initialized from the yield curves.

The importer assigns separate pixel planning-unit identifiers when block IDs are
absent and records that assumption. They are not operational cutblocks. Targets
added through the interface are scenario assumptions, not published sample
results. The sample's coordinates do not establish that its forest attributes
describe a real stand at that location.

Apache-2.0 licence, NOTICE, schema and source checksums accompany the example in
`public/data/forestry-castor`. That directory is app-owned and explicitly preserved
by the clean scraper-data synchronization script.

## Input contracts

### Normalized project JSON

`src/features/forestry-castor/types.ts` defines the complete versioned contract;
`validation.ts` validates untrusted nested input before a worker runs. Start from
the downloadable demonstration/session rather than reconstructing the schema.

Required top-level fields are `schema: "pgmaps-castor-project-v1"`, `name`,
`description`, `provenance`, `pixels`, `yieldCurves`, `constraints`, `harvestFlows`,
`adjacency` and `landings`. Optional fields include `grid`, `crs`, `treatments`,
`schedule` and `config`.

Each inventory pixel has:

| Field | Meaning |
| --- | --- |
| `id`, `blockId`, `compartment` | Unique numeric cell ID; string block and compartment IDs. |
| `areaHa` | Full represented ground area in hectares. |
| `thlbHa` | Timber-harvesting land-base hectares, from zero to `areaHa`. |
| `owned` | Whether the model may select the cell for harvesting. |
| `age`, `height` | Years and metres. |
| `volume`, `salvageVolume` | Live/dead merchantable volume densities in m³/ha of THLB. |
| `eca` | Equivalent clearcut area fraction, 0–1. |
| `distance` | Metres from the imported disturbance basis. |
| `curveId`, `managedCurveId` | Existing and post-clearcut yield curves where supplied. |
| `zones` | Zone-name → string zone-ID mapping. |
| `nullFields` | Optional. Source fields that were SQL NULL (`compartment`, `thlbHa`, `age`, `volume`, `height`, `eca`); the numeric field holds 0. |

### Real castordb files: NULL cells and ownership

`dataCastor` writes every raster cell into `pixels`. Cells outside the area of
interest or off the forest land base keep NULL `compartid`, `thlb`, `age`,
`yieldid` and often `height`; the ownership raster can leave `own` NULL. The
importer keeps these cells, because they belong to their zones, and records the
NULL fields in `nullFields`. The engine then follows forestryCastor's SQL:

- A NULL compartment, THLB or age is never harvested, and a NULL age is never
  grown (`NULL + n` stays NULL) and never meets an age or height condition
  (`ge` or `le`).
- Sums skip NULL (growing stock, ECA), mean age uses only known ages, and a
  block whose heights are all NULL has no average height for the adjacency rule.
- When a reservation is filled, cells meeting the condition come first; among
  the rest, `ORDER BY thlb` puts NULL before every number, so non-forest cells
  are reserved before timber cells.
- A zone's area (`t_area`) counts every in-zone cell that satisfies the optional
  denominator predicate, owned or not, as `dataCastor` computes it. Reservations
  draw only from `own = 1` cells, and reported percentages use owned numerators
  over that full area. A NULL `own` is not owned; a table with no `own` column
  defaults to owned.
- Snapshots and `result.json` report NULL source values as `null`; cells with a
  NULL compartment belong to no compartment and cannot take a harvest target.

A missing column (rather than a NULL value) is still an error, and a forested
THLB cell with no volume and no yield curve is still rejected. The bundled
tutorial database has no NULL compartment, THLB, age or ownership, so its
results are unchanged.
| `x`, `y`, `gridIndex`, `geometry` | Optional explicit spatial placement; geometry is WGS84. |
| `attributes` | Extra scalar attributes; cannot shadow normalized model fields. |

Yield points have an age, m³/ha volume and height; ECA, basal area, crown closure,
deciduous percentage and quadratic mean diameter are optional. Ages must be
strictly increasing. Curve IDs and transition references are checked. If no growth
curve is supplied, volume/height/ECA are held while age advances, with a visible
warning; this is not an inferred growth model.

A structured partition/constraint condition, for example:

```json
{
  "all": [
    { "field": "age", "op": "ge", "value": 80 },
    { "field": "volume", "op": "gt", "value": 110 }
  ]
}
```

Supported comparisons are `eq`, `ne`, `gt`, `ge`, `lt`, `le`; compound conditions
use `all`, `any` or `not`. Ordered comparisons require numeric values. Field names,
depth, node count and scalar types are checked. Neither SQL nor JavaScript from
an input file is executed.

Constraint `startYear`/`stopYear` are **elapsed simulation years**, distinct from
configuration `startYear`, which is the calendar-year label. For ordinary cover
constraints, `threshold` is the stand-attribute threshold and `percentage` is the
zone share. For `variable: "eca"`, `type` must be `le` and `threshold` is the
allowed zone ECA **percentage**, from 0 to 100.

### CSV tables and GeoJSON inventory

Select related CSV files together. Names identify the table:

| File | Required content |
| --- | --- |
| `inventory.csv` / `pixels.csv` | Normalized inventory columns; explicit `areaHa` and `thlbHa` unless an aligned grid supplies cell area. |
| `yields.csv` | `curveId,age,volume,height` plus optional yield attributes. |
| `harvest-flow.csv` | `id,compartment,period,targetM3,type`; optional legacy `partition` text. |
| `constraints.csv` | `id,zone,zoneId,type,variable,threshold,percentage` plus optional time windows/conditions. |
| `adjacency.csv` | `blockId,adjblockid`, or `from,to`. |
| `landings.csv` | `blockId,pixelId`. |
| `grid.csv` | `width,height,originX,originY,cellSize,crs`. |

An optional JSON manifest with schema `pgmaps-castor-tables-v1` can supply the grid,
name, description and configuration alongside CSVs. A complete project/session
JSON is imported on its own to avoid ambiguous merging.

Inventory GeoJSON is a FeatureCollection of valid WGS84 points, polygons or
multipolygons. Properties use the normalized inventory columns; explicit area
and THLB inputs remain required. The importer preserves geometry and does not
replace assessed forest area with an implicit polygon-area estimate. Related
yield/constraint CSVs may be selected with it.

Quoted CSV fields, escaped quotes, BOMs and embedded line breaks are supported.
Duplicate headers, missing required numbers, invalid IDs and broken references
are rejected. Text cells in CSV downloads are escaped to prevent spreadsheet
formula execution.

### Original SQLite castordb

Import `.sqlite`, `.sqlite3` or `.db` on its own. The reader checks the SQLite
header, opens the database locally in query-only mode and reads known tables with
row limits. It translates `pixels`, `yields`, `zone`, `zoneConstraints`,
`raster_info`, blocks/adjacency, landings, flows and active silvicultural
transitions into the normalized model.

Legacy area arithmetic is only accepted with the original **100 m, one-hectare
projected grid**. Upstream computes area with cell counts/THLB sums without a
general cell-area multiplier. For other resolutions, prepare normalized inputs
with explicit hectares; the importer will not guess that a THLB fraction is an
area.

Legacy conditions support literal comparisons, parentheses, AND/OR/NOT, IN and
BETWEEN through a restricted parser. Unsupported functions, subqueries and SQL
statements fail explicitly. Partitions are not passed to the SQLite engine.

Active partial-cut systems require unambiguous entry rules and supplied
post-treatment curves. The importer translates those into explicit browser
treatments and records its completed volume-accounting assumption. Ambiguous
multi-stage transitions require normalized JSON instead of an arbitrary choice.

### Aligned GeoTIFF overlays

After loading a project with a grid, import one of these roles:

- **Salvage:** one band of nonnegative m³/ha dead-volume density.
- **Blocks:** one band of positive integer block IDs. Replacing blocks removes
  old adjacency/landing relationships; those cannot be reused for different blocks.
- **Zone:** one integer categorical band and an explicit zone name.
- **Harvest period:** one band of one-based period numbers; zero explicitly
  means no scheduled harvest.
- **Harvest schedule:** one band per period; positive values select cells.
  Existing inventory block IDs are retained in reports. Import a block raster
  separately if source labels are meant to define block grouping.

Projection, dimensions, origin, cell size and pixel-area convention must match.
NoData within an inventory cell is rejected rather than treated as zero. There
is no silent reprojection, interpolation, downsampling or coastline masking.
An explicit raster schedule changes the run mode to `schedule` and extends the
horizon if needed; it does not shorten an existing horizon.

## Disturbance indicators

The Reports tab's **Cumulative disturbance** section recomputes disturbanceCastor's
`distAnalysis` for every period of a finished run, in a worker
(`src/features/forestry-castor/disturbance.ts`, `disturbanceReport.ts`; source
disturbanceCastor `d3201b5`, Apache-2.0). Per compartment and critical-habitat zone
it counts treed cells and hectares in 22 indicators: `road50`..`road750` (within
0/250/500/750 m of a road), `cut20`, `cut40`, `cut80`, `cut10_40` (cutblocks by age)
and their unions with the road buffers (`c20r50`..`c80r750`, `c10_40r*`). A road
counts while `elapsed - roadstatus < recovery` (40 years, upstream's default) or
when it is permanent (`roadtype = 0`). Distances are exact nearest neighbours, as
upstream's `RANN::nn2`.

Columns read from the pixels: `treed`, `roadtype`, `roadstatus`, `perm_dist` and the
chosen zone column. Without `treed`, cells with an age count as treed (a note says
so); without road columns there are no roads (roadCastor is not ported) and only
cutblock indicators are non-zero.

Kept upstream quirks, with switches: `c20r250`..`c20r750` use a strict `<` where the
other buffers use `<=` (**Buffer rule**: consistent); `perm_dist` is selected but
never counted (option `countPermanent`); cutblocks are `blockid > 0` (**Cutblocks**:
or harvested in this run, since the example's blocks are placeholders). Changed:
a group with no cells in an indicator is 0 (upstream NA); with no road or block at
all the distance is infinite (upstream's `nn2` errors).

**Ignition escape** (fireCastor `010df7e`, `fireEscape.ts`, `fireExposure.ts`): the
logistic escape model of fireCastor's escape event with its embedded coefficients,
training means and standard deviations, and its vegetation classes (conifer, mixed,
deciduous by deciduous share, height >= 4 m and basal area >= 8 m2/ha; young/open;
vegetated; non-vegetated scores 0). Inputs per cell: distance to the nearest road
(from the indicators above), age, the yield curve's basal area and deciduous share,
the fire regime type (`frt` column or the panel's choice) and climate anomalies
(cmi_min, cmi_04_05_diff, ppt_06_diff), which default to the model's training means:
ClimateBC is not read. Reported as the mean probability over cells with a road
distance; without roads it is blank. Upstream quirks: a NULL vegetation class scores
as conifer; there is no spread model for FRT 15 and FRT 9's uses a misnamed column.
Spread, occurrence (lavaf3r) and fire size are not ported.

Verification: `scripts/forestry-castor/disturbance-reference/generate.py` runs the
SQL extracted from the pinned R in SQLite with brute-force distances (16x16 grid,
three times; 264 counts and 1536 distances, matched exactly by
`disturbance.test.ts`), and `fire-reference/generate.py` evaluates the R escape
expression on 117 cases and the vegetation SQL on 135 stands (matched to 1e-10).
Neither repo publishes output numbers to compare with.

## Deliberate model differences

The source is a collection of SpaDES events and SQL, with several incomplete or
inconsistent branches. This browser version is named `pgmaps-castor-1`; it must
not be presented as an interchangeable R execution.

- Default growth timing retains the R midpoint convention, including ties-to-even
  rounding: a five-year interval initially advances two years, then five years
  on subsequent growth events. Period-end timing is an explicit alternative.
- Yield interpolation holds the last supplied endpoint. Upstream can leave a
  NULL or stale value when the next ten-year knot is absent. This correction is
  tested separately from the matching interior-knot cases.
- Constraints use consistent represented hectares and whole-cell retention,
  avoiding a silent mix of area fractions and rounded cell counts. SQL ranking
  order is checked independently where the assumptions match.
- The arbitrary upstream candidate limit `target / 50` is removed. Priority and
  indivisible-unit/prefix behavior still explain possible shortfalls; there is
  no claim of an optimal global harvest schedule.
- Before/after constraint reports, complete multi-period event histories,
  partial-cut removal accounting and salvage balances fill upstream reporting
  gaps. Prescribed schedules retain the browser's constraints/reserve checks,
  whereas the original follow-schedule event bypasses normal constraints.
- Sensitivity assumes one mean-one lognormal multiplier shared by all periods
  within a replicate, representing systematic yield error in the already chosen
  plan. It does not recalibrate the growth curves, rerun scheduling or implement
  a fitted gamma model.
- Optional distance updating uses proximity to new clearcuts and the supplied
  starting distances. disturbanceCastor's indicators are a report on the run's
  snapshots (below), not a constraint input; fireCastor's spread and occurrence
  models, caribouSurvivalCastor and roadCastor are not ported.

The optional `runCoCela` hook calls an external Java class that is not bundled
with forestryCastor and is not scheduled by its normal event dispatcher. It is
not represented as a working browser feature. Private PostgreSQL raster
preparation and locally calibrated growth/uncertainty data remain input tasks.

## Limits and verification

Limits are enforced by `CASTOR_LIMITS` in `validation.ts` and the import adapters:

| Budget | Limit |
| --- | --- |
| Inventory | 50,000 cells |
| Horizon | 100 periods |
| Cell × period combinations | 2,000,000 |
| Constraint cell-period work | 40,000,000 |
| Harvest events | 250,000 |
| Flow candidate visits | 40,000,000 |
| Spatial coordinates | 500,000 |
| Local input batch | 20 files, 64 MB total |
| Regular grid | 2,000,000 cells |
| Raster import | 100 bands and 2,000,000 cell-band combinations |

Measured at the cell × period limit (headless Chrome for Testing 153 on a 4-vCPU
2.1 GHz Xeon Linux container, standalone production build, synthetic regular-grid
projects with three constraints and two compartments; numbers are single runs):

| Scenario | Run (worker) | Report export | Longest main-thread task, run / export | Peak JS heap, page / workers | Peak renderer RSS |
| --- | --- | --- | --- | --- | --- |
| 50,000 cells × 40 periods, 112,646 harvested-cell events | 5.4–6.0 s | 21 s, 31 MB ZIP | 0.20 / 0.10 s | 0.32 / 0.76 GB | 1.6–1.9 GB |
| 20,000 cells × 100 periods, 105,135 events | 4.8 s | 12 s, 15 MB ZIP | 0.24 / 0.06 s | 0.24 / 0.47 GB | 1.1 GB |
| Upstream SQLite example, default settings | 0.65 s | 4 s, 6 MB ZIP | 0.09 / <0.05 s | 0.05 / 0.11 GB | 0.5 GB |

Before the export moved to a worker and results crossed the worker boundary in
small messages with transferred snapshot buffers, the 50,000 × 40 case blocked
the page for up to 2.8 s after the run and 2.0 s during export, and an
un-memoised whole-project JSON editor froze the page for about 15 s after import
(renderer RSS 5.8 GB). The limits are unchanged: every measured run completed
without a freeze or memory failure on this desktop. Phones and low-memory devices
were not measured; a run near the limit needs roughly 2 GB of browser memory
while exporting. Province-wide rasters should be prepared as bounded study areas.
Large source preprocessing is distinct from browser scenario calculation.

Run the relevant checks from PGMaps:

```sh
python scripts/forestry-castor/reference/generate.py --check
npx vitest run src/features/forestry-castor
npx tsc -b
npx eslint src/features/forestry-castor src/pages/forestry-castor src/pages/DevForestryCastor.tsx
npx vite build
```

The dedicated `forestry-castor.yml` workflow serves the actual production build
and tests the compiled worker, original same-origin SQLite bytes, SQLite Wasm,
actual rendered map features, period selection, complete downloads, GeoTIFF
read-back/reimport, stale-result handling, scenario comparison, local recovery,
malformed input handling and phone layout. It repeats the same acceptance suite
against the standalone subpath build. Sample responses and calculation results
are not intercepted by fixtures.

Reference fixtures execute SQL extracted from the pinned R source and resolved
source ordering templates using Python's independent SQLite runtime. They do not
load R/SpaDES or prove complete end-to-end parity. Operational model validation
requires an agreed inventory, the full relevant dependency chain, calibration
inputs and reference R simulations.
