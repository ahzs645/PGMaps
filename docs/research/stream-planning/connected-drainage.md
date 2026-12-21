# Stream screening for BC forestry roads

**Plan the terrain analysis around the catchment. Make the classification decision on the reach.** A road designer needs both the water arriving at a crossing and the evidence for the stream class there. Those questions need different inputs.

## From a proposed road to a field decision

Start with the [Freshwater Atlas](https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network) (FWA) on every alignment. Add candidate channels from LiDAR bare earth wherever coverage allows. Keep the consultant plan and field observations visible separately so a discrepancy becomes a site to check.

| Question | Best starting evidence | What to carry into road review |
| --- | --- | --- |
| Where might water cross? | FWA, plan lines, terrain and culvert inventory | Each possible contact, its station and which sources agree |
| How much land drains here? | Connected elevations and a fixed outlet | Contributing area, gaps, outlet and sensitivity to corrections |
| Which stream class applies? | Channel evidence, width, fish-stream finding and community watershed designation | Source class, possible classes and dated review |
| Can fish pass the crossing? | Species, site survey, structure and hydraulic assessment | Passage concern, evidence gaps and design review |

### Why it matters

At **DK045**, the consultant plan showed two S6 crossings on DK1. The public lines showed zero. At **Marvin Creek**, enlarging the terrain changed a crossing from 2.42 to 5.10 ha. A 5 ha screen would give the designer different answers at the same station.

> Use a missing line, a changed crossing or an uncertain class to prioritize a site visit. Keep unresolved scope visible when comparing roads and costs.

### What is available

Open **Forestry → Stream evidence** at `/dev/forestry/streams`. DK045 and Marvin Creek open worked road projects. The reference index covers 1,240 entries across 15 map types. Reports and GIS contains the guide, field log, test results and QGIS archive. Five examples include road projects. See [pages 10–11](#what-we-have-and-what-a-new-road-needs) for the inputs a new road needs.

## How to connect drainage across tiles

PGMaps can already route across tiles held in one grid. The challenge is connecting jobs that run separately. If a road cell receives 0.4 ha from its own tile and 0.8 ha from upstream, it drains **1.2 ha**. Calculating the tiles separately can hide the crossing at a 1 ha threshold. Joining the finished lines cannot recover the missing area.

### Start with one complete basin

1. **Build a common elevation grid.** Use bare earth, check horizontal and vertical datums, align pixel centres and resolve overlapping survey dates. Keep a coverage mask. Extend beyond the suspected divide and include lake outlets. A missing cell is unknown ground.
2. **Resolve where water goes.** Check roads, culverts, bridges, lake outlets, flats and real depressions. Compare the original surface with documented corrections. Keep the evidence for each cut. Blindly cutting every mapped crossing can invent a connection.
3. **Route and accumulate.** D8 sends each draining cell to one of eight neighbours. Add its own area to all upstream contributions. A 1 ha threshold is 10,000 cells at 1 m or 2,500 at 2 m. PGMaps counts the receiving cell. Extract channels after accumulation, then cut the outputs into delivery tiles.

### When a basin exceeds memory

[GRASS r.watershed](https://grass.osgeo.org/grass-stable/manuals/r.watershed.html) can use disk storage with `-m`. Select `-s` for single flow. Expect differences from PGMaps in depression and flat treatment. For a distributed job there are two separate calculations.

- [Barnes, parallel Priority-Flood](https://arxiv.org/abs/1606.06204) links depressions through their boundary spill elevations. Solve that graph across tiles and apply the resulting levels locally. Resolve flats and ties consistently before fixing directions.
- [Barnes, parallel flow accumulation](https://arxiv.org/abs/1608.04431) summarizes where boundary inflows go, solves cross-tile contributions and applies the incoming areas inside each tile. Include diagonals and paths that leave and return. Count every cell once.

[TauDEM](https://hydrology.usu.edu/taudem/taudem5/help53/D8ContributingArea.html) can propagate unknown inflow downstream as NoData. PGMaps keeps the computed value with a warning. Withhold a final area wherever external inflow remains unresolved.

## Five tests on real LiDAR terrain

We joined five neighbouring pairs from eight [LiDARBC](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer) sheets near Prince George, acquired in 2024–25. Each pair used identical 1 m elevations in every test. We split the joined raster halfway along its longer dimension, independently conditioned and routed both halves, then scored each original half once. Padding means extra input on each side.

| Padding | Omitted cells | Added cells | Total changes | Disagreement |
| --- | ---: | ---: | ---: | ---: |
| 0 m | 10,049 | 3,826 | 13,875 | 8.54% |
| 100 m | 4,574 | 3,122 | 7,696 | 4.76% |
| 250 m | 3,396 | 3,472 | 6,868 | 4.23% |

A cell qualifies at **1 ha or more**. A change means it qualified in only one run. Disagreement divides changes by cells meeting the threshold in either run. The joined runs had 158,702 qualifying cells. These are raster comparisons. A single stream can contribute many changed cells.

### What the edge warning misses

At 250 m, **5,764 of 6,868** changed cells had no local edge warning. A route diverted elsewhere can leave the local path looking complete. Across two of the five pairs, 250 m produced more changes than 100 m. Increasing the buffer offers no guarantee.

### What did reproduce the joined calculation

With directions fixed from the joined surface, we accumulated each half using a separate queue. Each cell waited for all upstream donors. The test passed **4,960 contributions** across the splits. Every one of **23,395,156 valid cell evaluations** matched the joined area exactly. The sum at the outlets equalled the valid area.

> This proves the accumulation step for these fixed directions in memory. We still need to test a distributed solution for depressions and flow directions. Two sheets recur across pairs. The joined grids still had 308,985 edge-affected evaluations and are incomplete catchments.

See `scripts/watershed-atlas/stream-check/` for [inputs and checksums](../../../scripts/watershed-atlas/stream-check/seam-inputs.csv), [pair results](../../../scripts/watershed-atlas/stream-check/seams.csv) and [instructions](../../../scripts/watershed-atlas/stream-check/README.md).

## How BC practitioners handle gaps

The [Huu-ay-aht Alluvial Channel and Floodplain Mapping Estimate Project](https://huuayaht.org/wp-content/uploads/2020/11/Watershed-Renewal-Floodplains_2019.pdf) by Forest Ecosystem Solutions and MN Gaboury Associates documents three problems the road team can expect in BC.

| What happened in the Sarita study | How the team handled it |
| --- | --- |
| Road fills blocked drainage in the elevation model. | The team used supplied culvert locations and manual crossing review, cut paths through the fills and reran accumulation. See Figures 2–3. |
| The elevation survey cut off part of a lake. Water routed to the clipped corner. | They checked FWA, corrected the lake network manually and withheld stream order and magnitude from the incomplete LiDAR network. See Figures 9–10. |
| Existing classes and new channels did not line up. | They transferred classes manually, left new channels unclassified and flagged contradictions such as S3 upstream of S6. See the appendix, step 9. |

Their road correction used a line buffered 2 m on each side and the low elevation below the road. This was a project assumption. At a proposed crossing, collect the inlet and outlet locations and elevations, road profile and evidence for the downstream connection before relying on a cut.

### Why salmon access cannot settle fish status

[bcfishpass](https://smnorris.github.io/bcfishpass/02_model_access.html) models accessibility by species using the stream network, barriers and observations. A barrier may stop migrating salmon while resident trout live upstream. Fish passage at a proposed structure is a separate engineering and habitat question.

In a [Prince George comparison](../stream-class-methods-2026-12-17.md), a provincial salmon-access screen would have missed **189 of 883** listed-species records on streams of order 1–3 if used as an all-fish test. In the wider sample, 124 records lay above three falls. The survey sites without observations could not verify absence.

> Use a model to select reaches to investigate. A record used to correct the model cannot also serve as an independent test of that correction.

## What qualifies as a fish stream in BC?

**First establish that there is a stream.** Under the [Forest Planning and Practices Regulation (FPPR), s. 1](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004#section1), look for perennial or seasonal water and scour or observable mineral alluvium. The watercourse also needs a continuous bed at least 100 m long or direct flow into a fish stream, a fish-bearing lake or wetland, or a licensed waterworks. A short connected channel can qualify. A LiDAR flow path alone cannot establish these facts.

### Check both routes to fish-stream status

1. **Fish evidence.** Is the watercourse frequented by a species or group specified in s. 1? Check the full list, including at-risk and regionally important species. Record species, date, location, method and the link to this reach. Investigate contradictory records.
2. **Gradient.** A watercourse with slope **below 20%** also meets the fish-stream definition unless one of the following exceptions applies. Exactly 20% does not meet this gradient test. The fish evidence route still applies on steeper reaches.

| Exception to the gradient provision | Evidence to review |
| --- | --- |
| The watercourse contains none of the specified fish. | An adequate documented assessment for the relevant species, seasons and reach |
| It is above a barrier and all upstream reaches are simultaneously dry at some time during the year. | Confirm the barrier and simultaneous drying throughout the upstream network |
| It is above a barrier and there is no perennial fish habitat upstream. | Confirm the barrier and inspect the upstream habitat, including refuges |

> No record, one unsuccessful visit or a barrier by itself cannot establish absence. A measured reach gradient is different from hillside slope or one steep raster cell. The app does not automatically decide fish status from LiDAR.

Use **present**, **presumed**, **absent-assessed** or **unresolved** in the assessment. Record why. Keep a planning presumption separate from a positive observation. Check [designated community watersheds](https://catalogue.data.gov.bc.ca/dataset/bc57faf7-23e4-43fe-918a-e999936dbafa) independently. A designation affects class even when fish status is unknown.

## Stream classes and riparian widths

Under [FPPR s. 47](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004#section47), use S1–S4 for a fish stream **or** a stream in a community watershed. S5–S6 require both an assessed non-fish stream and a confirmed location outside a community watershed. Record width between channel banks. Check the 1 km criterion first for the S1–S4 group.

| Class | Width test | Reserve | Management | Total per side |
| --- | --- | ---: | ---: | ---: |
| S1-A | Stream or active floodplain averages ≥100 m over 1 km | 0 m | 100 m | 100 m |
| S1-B | >20 m, after excluding S1-A | 50 m | 20 m | 70 m |
| S2 | 5 to 20 m inclusive | 30 m | 20 m | 50 m |
| S3 | ≥1.5 and <5 m | 20 m | 20 m | 40 m |
| S4 | <1.5 m | 0 m | 30 m | 30 m |
| S5 | >3 m | 0 m | 30 m | 30 m |
| S6 | ≤3 m | 0 m | 20 m | 20 m |

These are base minimums on each bank. The reserve zone (RRZ) begins at the bank edge. The management zone (RMZ) starts outside the reserve, or at the bank if there is none. Apply the active floodplain extension in s. 47(5) and any minister-specified S1-A reserve. PGMaps draws horizontal centreline buffers. Verify banks, slope distances and site requirements on the ground.

### Example with a 2 m channel and uncertain fish status

Inside a designated community watershed, the usual width result is S3. Outside, carry **S3 or S6** pending the fish assessment. The base total could be 40 or 20 m per side, including a possible 20 m reserve. Do not route through the smaller footprint on the assumption that a later visit will confirm it.

**Regulatory check.** This guide used the [archived BC Laws text](../../../packages/legal-rules/catalogue/generated/bc.fppr.sections.json) retrieved 27 November 2026 and the [earlier source audit](source-audit-2026-11-07.md). The live consolidation was unavailable during this check. Verify the current regulation, applicable plans, orders and exceptions with the responsible professional. Review ss. 50–51 and 56–57 separately for road activity, passage and habitat.

## What to record in the field

Use one row in the [field log](../../../src/pages/dev-streams/reports/Stream-field-log.csv) per reach, crossing and visit. Repeat the IDs on later visits. Coordinates are decimal longitude and latitude in WGS84. Station is metres along the identified alignment. Attach the original notes, photos, measurements and reports. The CSV is a field worksheet. It does not import decisions into the app.

| Step | Record and check |
| --- | --- |
| Locate the channel | Walk upstream and downstream. Photograph banks, bed material, scour, seasonal water evidence, confluences, forks, ditches and the receiving feature. Mark reach changes. |
| Measure the reach | Record raw bankfull widths, indicators, survey length and gradient. Record wetted width separately. Check active floodplain extent and the 1 km averages where relevant. |
| Check fish evidence | Review the provincial Fisheries Information Summary System (FISS), local reports and dated observations. Verify tributary, direction, barriers and reach limits. Keep sample-site widths separate from fish detections. |
| Check the structure | Tie the provincial Stream Crossing Information System (PSCIS) ID to the actual crossing. Record inlet, outlet, invert datum, slope, outlet drop, substrate, scour and potential bypasses. |
| Resolve or refer | Record methods, effort, season, flow, species, life stage and limitations. Separate non-detection from an assessed finding. Assign an owner and follow-up date for missing evidence. |

### Field methods and follow-up

The [BC reconnaissance standard, §4.2.3.1](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/nr-laws-policy/risc/recce2c.pdf) describes at least six equally spaced channel-width measurements for that inventory method. Look for bank breaks, sediment changes and rooted vegetation. Include unvegetated gravel bars and exclude vegetated islands. Record any departures and use the protocol applicable to the project.

**Scope matters.** The 1:20,000 inventory describes watershed-scale distribution. An operational road crossing needs a site-specific fish-stream assessment. The [2009 errata](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/nr-laws-policy/risc/recon_errata.pdf) point to the Fish-stream Identification Guidebook for reach assessment and explain when additional seasons or methods may be necessary. The [follow-up standard, §3.1](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/nr-laws-policy/risc/followup_samp_stream_stand.pdf) calls for effort appropriate to sparse populations and a justified conclusion. Consult the [errata](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/nr-laws-policy/risc/followup_samp_stream_stand_errata01.pdf) and [current inventory catalogue](https://www2.gov.bc.ca/gov/content/environment/natural-resource-stewardship/laws-policies-standards-guidance/inventory-standards/aquatic-ecosystems). Have qualified personnel confirm required authorizations before sampling.

## How to review an alignment in PGMaps

1. **Open a trial.** From Stream evidence choose **Open in road design**. Each link opens its bundled example. Download the editable project to retain changes. For a real route, load terrain and mapped reaches into the road workspace.
2. **Compare alternatives.** The search screens each completed proposal before sorting. The designer screens the fitted centreline before costing. A contiguous run of road samples above the area threshold produces one contact at its largest contributing cell. A channel can touch a road several times.
3. **Inspect Terrain → Crossing checks.** Compare the corridor with **Check full terrain grid** on a supported projected raster. This checks only loaded cells. Try 0.5, 1, 2 and 5 ha. A 15 m proximity cue in plan and along the road helps locate discrepancies. It never merges records.
4. **Inspect Terrain → Riparian classes.** Record the source label and any review separately. The map prefers a current review, then the supplied class, then a provisional suggestion marked with a question mark. Revisit the decision when evidence changes. Export the riparian layers and the crossing GeoJSON.
5. **Test the drainage design.** Hold the downstream outlet fixed between existing ground, fill and pipe cases. Compare gained and lost area and trace the water from the original channel entry. Refer unstable crossings for review before relying on a cost comparison.

### Reading the symbols

Red groups S1–S4. Blue groups S5–S6. Dashed blue shows source codes NCD or NVC. Unresolved lines stay grey. Blue break points mark adjoining reaches of the same identified stream. Orange with end dots requires an explicitly mapped fish sensitive zone. A fish record alone cannot create that zone.

> The screen leaves prices unchanged. Keep an explicit allowance or outstanding item for unresolved crossings in the estimate review. It cannot select a pipe, approve fish passage or authorize work.

See [road inputs and limits](../../forestry-road-design/stream-screening.md) and the [shared watershed components and project comparison](../../watershed-analysis.md). Existing PGMaps functions cover portions of several external projects. A similar capability does not imply that a package has been integrated.

## How well the examples held up

| Test | Result | What to do with it |
| --- | --- | --- |
| [Forsite DK045](https://ecoreserves.bc.ca/wp-content/uploads/2013/07/A84612_i4_map_HP_BkDK045-.pdf) | DK1 had two plan crossings and zero FWA crossings. DK2 had one in each inventory about 44 m apart. | Check both station and identity. Equal counts can conceal different features. |
| DK045 map overlap | Combined southern reserve and management overlap rose from 91.8% to 92.2% after revising the trace. | This is shared area divided by union at 5 m mask closure. Both readings came from one printed plan. |
| Marvin Creek South | At station 172.8 m, the project crop gave 2.42 ha and the full 1 m tile gave 5.10 ha. Both touched an edge. | Inspect neighbouring terrain before design. |
| Graham Lake trial | Pipes at 97.22 and 100 m both gave about 99% catchment overlap. Only the first caught the modelled entry path. | Inspect the path as well as the basin area. Pipe positions were hypothetical. |

### Could the model predict bankfull width?

A [Prince George trial](../../forestry-road-design/stream-screening.md) paired 136 of 198 historical FISS widths from 1995–2002 with 80 mapped segments on 2024–25 terrain. Served widths were withheld. The [bcfishpass-based estimate](https://smnorris.github.io/bcfishpass/03_model_habitat_linear.html) in PGMaps uses upstream area A in hectares and upstream mean annual precipitation P in millimetres.

**Estimated width in metres** = exp(−5.117 + 0.456 ln A + 0.484 ln P)

| Area input or comparison | Correct S1–S4 width band | Measured ≥1.5 m but predicted <1.5 m |
| --- | ---: | ---: |
| FWA upstream area | 106 / 136 | 8 / 50 |
| One LiDAR sheet, D8 area | 86 / 136 | 49 / 50 |
| Assign every site S4 | 86 / 136 | 50 / 50 |

**114 of 136** terrain catchments touched an edge or gap. Keep FWA as the initial area estimate here. Flag widths within a factor of 1.5 of a class threshold for field measurement. The score measures conditional width bands only. Fish status and the final class need their own review.

## What we have and what a new road needs

**A preliminary width estimate can start without LiDAR.** Begin with a mapped reach and its width or the two inputs below. Terrain adds a separate check for missing channels. A drainage contact without a matched reach stays unclassified.

| Decision | Already available in PGMaps | Supply or check for this project |
| --- | --- | --- |
| Locate crossings | The road screen intersects loaded stream lines with each proposed alignment. | Load the alignment and local [Freshwater Atlas](https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network) or consultant lines. Split at changes in evidence. Keep reach IDs, dates and geometry sources. |
| Estimate channel width | The screen uses an assessment width first, then a reach width, then a model. | Enter a bankfull width and basis. If unavailable, provide a positive upstream area in hectares and upstream mean annual precipitation in mm for the same reach. |
| Estimate class | The shared rules return one candidate or two conditional classes. | Check fish-stream status and the designated community watershed separately. Check 1 km average channel or floodplain widths where relevant. |
| Find unmapped drainage | LiDAR examples, corridor routing, full raster checks and edge warnings are available. | Check bare-earth coverage upstream and verify ditches, lake outlets, missing terrain and culverts. |
| Resolve a crossing | Project files preserve source labels, reviewed decisions and field width points. | Link dated surveys, fish and habitat evidence, structure details and any site-specific riparian requirements. Assign unresolved items for follow-up. |

### Two examples from the road projects

| Freshwater Atlas reach | Area | Annual precipitation | Width estimate | Possible classes |
| --- | ---: | ---: | ---: | --- |
| Marvin Creek 700847951 | 118.24 ha | 599 mm | 1.17 m | S4 or S6 |
| Prince George 700824445 | 339.64 ha | 838 mm | 2.22 m | S3 or S6 |

Both examples leave fish and watershed status unresolved. The first class applies if either protective condition holds. S6 requires assessed non-fish status and a confirmed location outside a designated community watershed. Both width estimates are close enough to 1.5 m to warrant measurement. The areas come from the mapped reaches, independently of the LiDAR contacts.

## Preparing stream and LiDAR inputs

### 1. Bring the reaches into Road design

Use **Terrain → Streams → Import**. For GeoJSON, supply one LineString per reach with a distinct `name` and `kind` set to `stream`. Keep plan and public inventories separate to avoid double counting. The [stream import guide](../../forestry-road-design/stream-screening.md) lists the full assessment fields.

| Input | Where it goes |
| --- | --- |
| Assessed bankfull width | `streamAssessment.channelWidthM` and `widthBasis` within the assessment. Use `field` only for measurements. |
| Published reach width | `channel_width` in metres and `channel_width_source` |
| Model inputs if width is missing | `upstream_area_ha` and `map_upstream`. Storm rainfall intensity cannot substitute for annual precipitation. |

At a selected crossing, **Read at the crossing** requests watershed context. On an FWA reach, **Read fish access** retrieves species and barrier evidence when available. **Use estimate** explicitly saves a modelled width. Automatic screening uses loaded project data. A failed lookup leaves the question open.

### 2. Choose and check the ground

- **Public terrain.** Check survey dates with **Projects → Find BC cutblocks → Check LiDAR**. Use **Load 1 m DEM** for available CanElevation terrain or obtain [LiDARBC](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer) bare earth. Marvin Creek and Prince George include 1 m ground. DK045 uses a 30 m regional surface for context.
- **Existing canopy work.** The [PAVICS review](../lidar-pavics-recovery-2026-12-18.md) recorded usable canopy for 418 of 433 listed BCTS area IDs. Check retained `*_bem_chm.tif` tiles by area ID. Extract the bare-earth model (BEM) band and verify valid ground separately. Canopy coverage cannot establish terrain coverage.
- **Desktop preparation.** For full-grid screening, use a north-up, single-band GeoTIFF with square cells in a supported local metric projection. Record the vertical datum and preserve missing values. [Direct import](../../forestry-road-design.md#imported-geotiff) accepts up to 64 MB and 4,194,304 cells. For larger basins, resolve drainage before clipping results for the road workspace.

> The app can screen a loaded project today. Province-wide work still needs a verified ground inventory, connected processing across jobs and a way to distribute reviewed outputs with their sources and uncertainty.

## A province-wide run and the next pilot

Reuse the canopy pipeline’s **bare-earth elevations**, coverage catalogue, caching, retries and job scheduling where available. Canopy height describes vegetation above ground. It cannot supply drainage elevations. Check each terrain product’s date, grid and datum before combining surveys.

| Independent candidate extraction | One threshold | Four thresholds |
| --- | ---: | ---: |
| 21 cached sheets, one process | 51.03 s | 60.05 s |
| Indexed public terrain, serial estimate | 120 h | 142 h |
| Indexed terrain, canopy-sized allocation | 27–45 h | 31–52 h |
| Hypothetical complete BC coverage at 1 m | — | 68–113 h |

The [timing study](../stream-lidar-runtime.md) ran once per configuration on 50.8 million raster cells. It reused one routing pass for four thresholds. The index represents roughly 178,282 small 1 m sheet equivalents after removing duplicates and adjusting for resolution. Actual valid coverage varies. The estimate assumes 6–8 effective workers from 10 CPUs, a 1.5–2× operating allowance and transfer at 76 MB/s.

> These are planning estimates for independent candidate extraction. No provincial run was launched. Connected routing, missing terrain, runner development, field classification and design review need separate budgets.

### Pilot before scaling up

- **Choose contrasting basins.** Start with one steep basin and one low-gradient wetland or lake in a covered operating area such as Stuart–Nechako. Include a road fill, a verified culvert, a gap and a channel crossing several tile edges.
- **Check the calculations.** Run an entire basin as the control. Move the processing splits. Require identical D8 directions, areas, threshold masks and road contacts for identical inputs and tie rules. Test corners and re-entry. Reconcile outlet totals and flag unresolved external inflow.
- **Check against independent fieldwork.** Hold out whole watersheds and surveys used in neither fitting nor correction. Visit predicted and missed channels. Report crossing misses, false alarms, station error, width-band errors, known fish missed and unresolved cases separately.
- **Measure the connected job.** Log transfer, peak memory, spill resolution, accumulation, retries and elapsed hours per valid square kilometre. Publish reviewed basin results incrementally and revise the estimate from those measurements.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Contains information from BCFISHPASS, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
