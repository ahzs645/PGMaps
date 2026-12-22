# Watershed ECA

Open `/dev/forestry/eca/` for a 2026 screening scenario. In Block planning → Blocks, select a block and use **Check watershed ECA** to carry the shape displayed for the schedule. The scenario clears that footprint immediately, regardless of schedule year or prescribed treatment. In Road design → Drainage, **Assess upstream ECA** carries the selected upstream polygon from either existing ground or a current road run. A truncated delineation cannot be sent.

The lookup sends a bounding box and any relevant forestry watershed identifiers to DataBC only on request. It checks actual overlap in BC Albers, including crossings of more than one unit. Review all returned matches. The named watershed search stops at stream order 5. Only FRPA polygons qualify for the ECA order lookup. For a partitioned watershed, PGMaps requests all units by tag and builds combined reporting areas only after confirming the complete unit set. A DEM catchment never inherits a legal limit by proximity. Live history is limited to 110,000 ha and the block planner's service limits. A failed read supplies no baseline.

The tool uses the shared ribbon ([workspace-interfaces.md](workspace-interfaces.md)): **Watershed**, **Scenario**, **Orders** and **About** open beside the map and the recovery figures. **Save & export** downloads the assessment.

### Reading the harvest and fire by time

The buttons on the map’s title bar choose what its colours stand for.

- **Type** separates harvest from fire.
- **When** colours each area by decade and opens a timeline. Its bars are the hectares harvested or burned. It opens on everything **Up to** today. Step back through the decades, press play, or choose **One decade** in its options.
- **Still counts** colours each area by the share that still counts as clearcut in the block’s year, from the recovery period and fire effect set under **Scenario**.

In the last two, fires keep a red edge. Point at an area for its year, that year’s hectares in the watershed and what still counts. Only the latest year is kept where ground was cut or burned more than once, so earlier decades can look emptier than they were.

Beside the map, **Years ahead** shows the recovery with no further disturbance, on a scale that fits it, and a red line at the order’s percentage where the order counts the whole watershed the same way. **By decade** lists the harvested and burned hectares, what still counts and its part of the ECA.

### Room left under a limit

Where an order's percentage counts the whole area the same way, **Room left** gives the hectares of recovered ground that could still be cleared in the block's year with the figure inside the limit then and in every later year, the plan's later cuts included (`roomUnder` in `room.ts`). A clearing that does not fit shows the hectares over and the first year it would fit. It is arithmetic on this scenario. The province's guidance defines no such figure and cautions that a benchmark is not a development capacity, so never present it as available timber or an authorization. Other operators' plans are not in it.

### Schedules side by side

A watershed opened from a plan draws each schedule's ECA by year on one chart, against the order's percentage when there is one, with the year each peaks (`compareSchedules`, `Schedules.tsx`). Each cut is clipped to the watershed and recovers from its own year.

### Roads and snow

Read on a click, in a worker, for the watershed shown (`ground.ts`, `RoadsAndSnow.tsx`).

- **Roads and stream crossings.** Digital Road Atlas roads, plus the forest tenure roads the atlas does not already trace, measured in BC Albers against the Freshwater Atlas streams: road density, roads within 100 m of a stream, and crossings, each per square kilometre. A road broken at a stream counts one crossing. The classes are the interior ones of the province's 2020 Cumulative Effects Framework protocol (pp. 12–16): 1.5 and 2.1 km/km² for roads, or 0.6 and 1.2 in a sensitive watershed; 0.12 and 0.3 beside streams; 0.24 and 0.6 for crossings. The Omineca splits crossings at 0.32 and 0.6 (protocol p. 48), and a 2022 Omineca report uses 0.4 for the lower one, so check the district's own. Mapped roads miss some trails and include closed ones, and a mapped crossing is not a surveyed one.
- **High ground.** The line above which 60% of the watershed lies (H60), read from terrain heights. Clearing above it counts 1.5 times in the weighted ECA (`snowWeighted`). That weight is the 1995 Interior Watershed Assessment Procedure guidebook's (appendices 4 and 8). The 1999 edition and the 2020 protocol dropped it and leave the weighting to a hydrologist. No order counts this way: never compare the weighted figure with an order's limit. A watershed with little relief is not split.

On 21 December 2026 an independent Shapely measurement of Seebach Unit 3 gave 261.6 km of road, 85.6 km beside streams and 207 crossings, against the tool's 261.9, 85.7 and 207.

## Block planning and the order catalogue

In **Review → Land → On this ground**, run the layer read for the selected block and schedule. Watershed checks use the same footprint as the review. The assessment JSON and printed summary include the same reading notes. Each signed order opens through the shared legal provision viewer. Look for the eight sources in the [coverage book](legal-coverage-book.md) and their short excerpts in [the order catalogue](../packages/legal-rules/catalogue/orders/). The coverage records describe selected provisions. They leave applicability, compliance and exceptions to review.

1. Mark no-harvest areas and check riparian boundaries, road access, sediment, stream passage and unstable terrain before optimizing a footprint. Check roads outside the block separately.
2. Select **Check watershed ECA → Find overlapping watersheds**. Use **Read history** on each applicable boundary. The same proposed block is clipped separately to each area. Never divide the disturbance by the area of the proposed block or add percentages from different boundaries.
3. Verify the legal map, effective date, amendments, tenure, governing plan and exceptions. Request cumulative disturbance and recovery records from all relevant operators. Use the required professional method and reporting area before relying on a comparison.
4. Rerun the ground read after changing the shape or assessment date. The screen withholds matches for a stale shape or date, failed or truncated instruments and slivers. Missing units and unknown orders require manual resolution. No numeric limit is inferred from a fish observation, community designation, stream name or district alone.

### Reproduce four live overlay checks

Use **Blocks → Import blocks** in a practice plan, one file at a time. The rectangles are synthetic and the underlying mapped features are real. They do not identify active or proposed cutblocks. The following checks used public DataBC WFS geometries on 20 December 2026.

| Test footprint | What to look for |
| --- | --- |
| [Prince George, Anzac Unit 7](../public/examples/eca/anzac-unit-7.geojson) | 0.714 ha in F-7-023 Unit 7, feature 255374. Inspect three separate denominators of about 6,230 ha (unit), 18,372 ha (Units 6–8) and 104,365 ha (watershed). |
| [Quesnel, fish habitat](../public/examples/eca/quesnel-fish-habitat.geojson) | 0.475 ha in Map 4 feature CAR_27_5764. Check objectives 12 and 13. The same rectangle also touches mapped moose and grizzly objectives. Review those independently. |
| [Horsefly, Molybdenite Creek](../public/examples/eca/horsefly-molybdenite.geojson) | 0.762 ha inside Unit 15 and McKinley Unit 12. Check both 20% targets independently and the additional recommendation for Unit 15. |
| [Bivouac Creek, Unit 1](../public/examples/eca/bivouac-unit-1.geojson) | 0.711 ha in Unit 1. Check the harvest exclusion even if the ECA of the combined 4,181 ha area is low. |

### Prince George and Fort St. James

The [provincial register](https://www.env.gov.bc.ca/wld/frpa/fsw/approved.html) lists six Omineca instruments under Government Actions Regulation s. 14. The three 2013 orders took effect on 19 April 2013 and the three 2018 orders on 22 March 2018 according to the register. The catalogue follows its decision dates. Verify dates directly where the schedule signatures and register differ. Check for replacements and amendments before use. The calculator preserves the strict 2013 comparisons and the inclusive 2018 ceilings.

| Prince George district | Whole watershed | Combined headwaters | Individual units and percentages |
| --- | --- | --- | --- |
| F-7-001 Seebach | <25% | — | 2 and 3 each <30% |
| F-7-002 Framstead | — | — | 2–11 each <25% |
| F-7-003 Milk | — | — | 8, 9, 11, 13, 14, 16, 18, 20, 22, 24 each <25% |
| F-7-004 Goat | — | — | 5, 7, 14, 16, 18, 20, 22, 24, 26 each <25% |
| F-7-005 Chehischic | <25% subject to clause 5 | — | — |
| F-7-019 Walker | ≤13% | — | — |
| F-7-020 Missinka | ≤40% | 8–10 ≤41% | 2 ≤27, 3 ≤31, 4 ≤18, 5 ≤24, 6 ≤21, 7 ≤22, 9 ≤33, 10 ≤23 |
| F-7-021 Hominka | ≤49% | 6–8 ≤25% | 2–4 ≤21, 5 ≤27, 7 ≤23, 8 ≤32 |
| F-7-022 Table | ≤30% | — | 2 ≤20, 3 ≤21, 4 ≤24, 5 ≤18, 6 ≤23, 7 ≤20, 8 ≤27 |
| F-7-023 Anzac | ≤27% | 6–8 ≤23% | 2 ≤27, 3 ≤30, 4 ≤21, 5 ≤28, 7 ≤19, 8 ≤25, 9 ≤26 |

- [Seebach and Chehischic, Schedule B and clause 5](https://www.env.gov.bc.ca/wld/frpa/fsw/order/Order%20F7001%20and%20F7005.pdf). Check 90% riparian retention, sediment and channel form. Check gentle-over-steep terrain in Seebach. In Chehischic the objective 4 exception concerns primary forest activities on W1724, W1725 and W617 only.
- [Framstead, Schedule B](https://www.env.gov.bc.ca/wld/frpa/fsw/order/Order%20F7002.pdf). Check the 90% undisturbed riparian requirement in each sensitive site 12–44. Review road crossings throughout the watershed.
- [Milk and Goat, Schedule B](https://www.env.gov.bc.ca/wld/frpa/fsw/order/Order%20F7003%20and%20F7004.pdf). Objective 2 identifies separate sensitive sites for riparian, sediment and crossing checks. Goat River's DataBC polygon has a small overlap of about 4.75 ha with the Quesnel district. Verify the boundary before relying on the district classification.
- [Walker, Schedule 2](https://www.env.gov.bc.ca/wld/frpa/fsw/order/f-7-019.pdf) and [four rivers, Schedule 2, Tables 1–4](https://www.env.gov.bc.ca/wld/frpa/fsw/order/f-7-020_to_f-7-023.pdf). Test route alternatives around lacustrine soils, check fans, floodplains, coupled slopes and road density. Confirm permissible riparian disturbance by order. The four-river guidance includes private and protected land and refers to the Omineca monitoring method. This scenario does not implement that method.
- [Fort St. James, Schedule 2](https://www.env.gov.bc.ca/wld/frpa/fsw/order/f-7-006_to_f-7-008_AND_f-7-010_to_f-7-018.pdf). Table 1 limits apply to all units combined in each named watershed. Gluskie, Forfar and Kynoch (O’Ne-ell) have 25%, Van Decar 19%, Sidney and Paula 17%, Sandpoint 21% and Narrows 20%. For Bivouac, compare **Units 1 and 2 together at ≤30%**. The [Gazette](https://www.bclaws.gov.bc.ca/civix/document/id/bcgaz1/bcgaz1/285033319), Schedule 1 and the mapped FRPA polygons identify F-7-010. Table 1 prints F-7-009. A [BCTS review copy](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/fort-st-james/2022_bcts_replacement_fsp_fsj_review.pdf#page=16) corroborates the combined figure. The discrepancy remains flagged for district confirmation. No correction instrument was located. Never assign the figure to F-7-009 or a single unit. For the nine Table 1 watersheds, exclude Unit 1 from harvesting and document the necessity and lack of practicable alternatives for any new access to timber beyond it. Table 2 instead covers whole Frypan and Lovell (19% each) and Ankwill (20%) watersheds.

### Horsefly River

The [signed F-5-001 order](https://www.env.gov.bc.ca/wld/frpa/fsw/order/fsw_5_001.pdf#page=7) was signed 7 June 2018 and the register and map show 21 June 2018 as the effective date. The approved spatial layer takes precedence over a differing Schedule A outline. Schedule B objective 8 and Table 2.0 set 33 maximum percentages. Unit 1 has no watershed-wide figure. The [crosswalk](../src/lib/legal/horsefly.ts) requires both unit and local name and matches all 34 forestry polygons. Above the Tisdall Lake outlet use 22a (30%) and below use 22b (20%).

Compare the cumulative ECA of **all holders** in each affected basin and sub-basin using forest land and hydrologic recovery. The exploratory ECA graph divides by total polygon area, so it displays the Horsefly target separately. Use the block or legal review worksheet for a documented professional percentage. Footnote a recommends no further forest cover loss in Molybdenite until a qualified professional confirms recovery to low streamflow hazard and restoration of channel stability and riparian function.

Document the full objective 8 conditions for any exception. Insect control must be essential to avert severe damage at landscape scale in a beetle management unit classified for suppression of the insect. For salvage, a qualified assessment must address hydrologic recovery risk from the specified high-mortality stands. Check terrain, roads, sediment, fish passage, active fluvial units, livestock access and snow-sensitive runoff timing under objectives 1–7 and 9.

### Quesnel and plan-specific checks

- [Cariboo–Chilcotin Land Use Objectives, Map 4 and objectives 12–13](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/cariboo-region/cariboochilcotin-rlup/legal-direction/cariboochilcotin_rlup_luor_24jun2010.pdf). Use the legal land-use objective named Critical Habitat for Fish. Exclude mapped habitat from harvest. Verify the narrow insect-control or road/fence siting conditions in objective 13. The query on RMP_PLAN_LEGAL_POLY_SVW found 999 records under this plan and objective, of which 291 intersected the Quesnel district by area in BC Albers. District edges can create small intersections. The federal critical habitat layer and the fisheries-sensitive watershed layer answer different questions.
- [BCTS Cariboo–Chilcotin FSP 828](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/cariboo-chilcotin/bcts_cariboo-chilcotin_fsp_828_final.pdf). For Quesnel, confirm FDU, holder, version and Appendix H. Under §5.5 a key reporting unit in the Cariboo, Cottonwood or Horsefly watersheds outside F-5-001 reaching **≥25% ECA** triggers a qualified professional's hydrological assessment before authorizing or carrying out primary forest activities. Site plans must follow the recommendations. This provision does not establish a universal harvest ceiling. Check §5.6 for critical fish habitat, §5.9 for Horsefly and §5.10 for community watersheds including the five-year assessment check. For snow-sensitive parts of Horsefly, verify the professional assessment and recommendations before authorizing or carrying out work.
- [Historical BCTS Prince George FSP 24, amendment 26](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/prince-george/pg_fsp_24_amd26_ct_final_2024_01_24.pdf#page=30). Verify the monitoring and crossing commitments for the relevant FDU. For Seebach in FDU 2 obtain the adopted Canfor §5.15 strategy. Resolve differences in comparator wording with the district.
- FDU overlaps supply reading leads only. PGMaps does not establish the controlling plan or spatially match Appendix H reporting units. Neither Bouchie nor Troll is assigned a numeric legal limit here. A named watershed and a designated drinking-water catchment need separate checks.

### Automated screening and LegalKit

Both **Block planning → Review → Land → On this ground** and **Legal review → Ground** use the same readings. The screen checks the mapped plan, unit ID, amendment, approval, term, date and available permit record. It flags conflicts, missing evidence and unmatched editions. A geographic overlap alone cannot establish the governing holder. For a block split across units, confirm that the concerned activity falls in the specific intersection.

#### Choosing the amendment

In **Block planning → Review → Records → Forest stewardship plan**, read the units over the block. The viewer selects the mapped approved edition for a new block. Read the amendments to check the plan-wide history. **Fill in latest approved amendment** is available when the current map and history agree and there is no saved plan, permit date or dated ground read. Check the evidence before choosing **Keep this**. Re-read for a new assessment. A stored read reflects its retrieval date.

Dated ground reads and explicitly recorded editions retain their own version. For a timber sale licence, verify the applicable advertisement date. A draft, submitted edition, boundary sliver or conflicting map cannot supply the current wording. The viewer keeps earlier PDF links for reference. When the selected edition lacks verified text, PGMaps withholds the previous edition’s provisions, exception quotes and worksheet. Independent watershed orders still appear.

The [DataBC approved-unit query](https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=pub%3AWHSE_FOREST_TENURE.FSP_FDU_POLY_SPG&outputFormat=application%2Fjson&count=400&CQL_FILTER=FSP_ID+IN+%2824%2C828%29+AND+LIFE_CYCLE_STATUS_CODE%3D%27APPROVED%27&propertyName=FSP_ID%2CFDU_ID%2CFSP_AMENDMENT_NUMBER%2CLIFE_CYCLE_STATUS_CODE%2CPLAN_DECISION_DATE%2CAMENDMENT_APPROVAL_DATE%2CPLAN_START_DATE%2CPLAN_END_DATE) returned six Prince George units (25016–25021) under amendment 27, approved 28 April 2025 with a recorded end of 2 February 2028. It returned two Cariboo–Chilcotin units (22051–22052) under amendment 4. A separate all-status read on 20 December 2026 showed amendment 5 in draft for both units.

The [BCTS Prince George publications page](https://www2.gov.bc.ca/gov/content/industry/forestry/bc-timber-sales/fsp/prince-george) still linked amendment 26 when checked. Ask the planning forester at Forests.PrinceGeorgeTimberSalesOffice@gov.bc.ca for the approved FSP 24 amendment 27 consolidation, decision, change summary and replacement maps. Confirm any changes affecting §5.1.3.4 and the strategy adopted for FDU 2. The provincial map alone cannot establish whether these provisions changed.

| Plan | Verified text and date screen | What the worksheet checks |
| --- | --- | --- |
| Prince George 24 | Amendment 26, 14 March through 27 April 2025. Approval letter dated 24 February, provincial FDU approval dated 14 March. Amendment 27 appears in the map on 28 April. Its operative watershed text remains unverified. | §5.1.3.4, FDU 1 mapped orders. Prompts for review-year ECA records and compares documented total riparian disturbance with 10%. Review crossings and sediment plans. FDU 2 Seebach requires the adopted strategy. A date in the review year alone cannot prove annual monitoring. |
| Cariboo–Chilcotin 828 | Amendment 4, FDUs 1–2. Use the later extension start of 1 June 2025 despite the map approval of 23 May. The extension ends 31 May 2030, subject to later changes. | §5.5 requires reviewer confirmation of Appendix H and the assessed percentage. A Horsefly designation switches to §5.9. Separate any outside portion first. Check §5.6 mapped habitat and §5.10 community assessment age, absence and scope. Exactly five years does not exceed five. Check the actual ADV declaration date. |

The **Download watershed references · LegalKit** action includes the current worksheet calculations with the supplied evidence reference. These entries are temporary. The ordinary review record, printed summary and Legal Review findings export include map-based readings only. The catalogue indexes the FSP editions separately from the reviewed excerpts. Every watershed finding is a reference. No case answer, statutory rule release or authorization is created.

### Historical replay

[Aggregate results by area](watershed-replay.json) from the 20 December 2026 public DataBC read. Of 1,040 unique consolidated harvest records, 16 lacked a full start date. In the remaining 1,024, 197 returned a fisheries-sensitive reading, 74 had a Horsefly numeric target, and five returned the Map 4 fish objective. The 17 historical footprints overlapping the current Bivouac map all predated the order. Re-evaluating those shapes on the map read date produced 17 combined references and three Unit 1 warnings.

| Mapped plan | Dated footprints | Matched reviewed edition | Withheld |
| --- | ---: | ---: | ---: |
| 24 | 108 | 11 | 97 |
| 828 | 236 | 140 | 96 |

A footprint can intersect multiple plans. In 130 cases the Quesnel worksheet requested Appendix H confirmation. No historical example exercised the annual or community prompt. Three separate controls intersected actual FDU polygons with Anzac Unit 7, Seebach Unit 2 and Troll. They exercised the annual, adopted-strategy and community prompts at specified review dates. The 449 nonempty historical reports passed LegalKit encoding and decoding, retaining the entry counts and reference status.

At both the Anzac and Seebach controls, the 27 April 2025 replay selected amendment 26. On 28 April both selected amendment 27 and withheld the earlier worksheet and PDF from the LegalKit references. This tests spatial routing and effective-date selection. Harvest starts are proxies for review dates. The sample uses modern maps with recorded dates and incomplete amendment history. It cannot establish prior permit conditions, holder identity, historic ECA, assessment contents or whether decisions were correct. The main windows cover 2010–2025 around Anzac, Seebach, Moffat and Quesnel. Bivouac includes older records. Additional 2025 observations target the two reviewed editions. These selected areas cannot estimate province-wide performance.

Reproduce from the repository root with Python 3, Shapely 2 and the project dependencies. Use an empty cache for a fresh public read and supply its date. Keep individual records out of version control. Layers and counts may change. Data © Province of British Columbia, [Open Government Licence – BC](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

```sh
python3 scripts/legal-rules/watershed_overlays.py /tmp/pgmaps-watershed-cache |
  node --import tsx scripts/legal-rules/watershed-replay.mts 2026-12-20
```

## Reproducing the examples

The [snapshot](../src/pages/eca/basins.json) uses [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&request=GetCapabilities), retrieved 20 December 2026 Pacific time. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

1. Use EPSG:3005. Dissolve FSW_TAG f-7-001 from WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY, also retaining units 2 and 3 separately. Use Bouchie Creek near Quesnel from WHSE_BASEMAPPING.FWA_NAMED_WATERSHEDS_POLY and CW_CODE 100.087 from WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW for Troll.
2. Query WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP and WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP in each envelope. Clip by basin. Use harvest start calendar year and fire year from 1926 through 2026. Dissolve each year and type, subtract newer events, and prefer harvest on ties. Calculate hectares before simplifying to 12 m and rounding longitude and latitude to five decimal places. Use unsimplified live geometry for boundary-sensitive work.
3. For each year group, multiply area by its initial fraction and by max(0, 1 − age / recovery years). Divide the sum by total basin area. A mapped proposal replaces the residual contribution on its overlap. A manual entry assumes fully recovered ground. The editable defaults of 40 years and 100% initial fire effect are sensitivity assumptions. At those settings Seebach gives 10.42% and Bouchie 6.20%. Troll has no matched disturbances in these two layers, which does not establish zero disturbance.
4. Check actual regeneration, canopy height, species, severity, insects, roads, agriculture, retention and unmapped disturbance with a qualified professional. The projection assumes no additional events. Do not use the reference difference as available timber or an allowable cut.
