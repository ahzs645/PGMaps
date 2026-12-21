# Watershed ECA

Open `/dev/forestry/eca/` for a 2026 screening scenario. In Block planning → Blocks, select a block and use **Check watershed ECA** to carry the shape displayed for the schedule. The scenario clears that footprint immediately, regardless of schedule year or prescribed treatment. In Road design → Drainage, **Assess upstream ECA** carries the selected upstream polygon from either existing ground or a current road run. A truncated delineation cannot be sent.

The lookup sends a bounding box and any relevant forestry watershed identifiers to DataBC only on request. It checks actual overlap in BC Albers, including crossings of more than one unit. Review all returned matches. The named watershed search stops at stream order 5. Only FRPA polygons qualify for the ECA order lookup. For a partitioned watershed, PGMaps requests all units by tag and builds combined reporting areas only after confirming the complete unit set. A DEM catchment never inherits a legal limit by proximity. Live history is limited to 110,000 ha and the block planner's service limits. A failed read supplies no baseline.

## Block planning and the order catalogue

In **Review → On this ground**, run the layer read for the selected block and schedule. Watershed checks use the same footprint as the review. The assessment JSON and printed summary include the same reading notes. Each signed order opens through the shared legal provision viewer. Look for the seven sources in the [coverage book](legal-coverage-book.md) and their short excerpts in [the order catalogue](../packages/legal-rules/catalogue/orders/). The coverage records describe selected provisions. They leave applicability, compliance and exceptions to review.

1. Mark no-harvest areas and check riparian boundaries, road access, sediment, stream passage and unstable terrain before optimizing a footprint. Check roads outside the block separately.
2. Select **Check watershed ECA → Find overlapping watersheds**. Use **Read history** on each applicable boundary. The same proposed block is clipped separately to each area. Never divide the disturbance by the area of the proposed block or add percentages from different boundaries.
3. Verify the legal map, effective date, amendments, tenure, governing plan and exceptions. Request cumulative disturbance and recovery records from all relevant operators. Use the required professional method and reporting area before relying on a comparison.
4. Rerun the ground read after changing the shape or assessment date. The screen withholds matches for a stale shape or date, failed or truncated instruments and slivers. Missing units and unknown orders require manual resolution. No numeric limit is inferred from a fish observation, community designation, stream name or district alone.

### Reproduce two live overlay checks

Use **Blocks → Import blocks** in a practice plan, one file at a time. The rectangles are synthetic and the underlying mapped features are real. They do not identify active or proposed cutblocks. The following checks used public DataBC WFS geometries on 20 December 2026.

| Test footprint | What to look for |
| --- | --- |
| [Prince George, Anzac Unit 7](../public/examples/eca/anzac-unit-7.geojson) | 0.714 ha in F-7-023 Unit 7, feature 255374. Inspect three separate denominators of about 6,230 ha (unit), 18,372 ha (Units 6–8) and 104,365 ha (watershed). |
| [Quesnel, fish habitat](../public/examples/eca/quesnel-fish-habitat.geojson) | 0.475 ha in Map 4 feature CAR_27_5764. Check objectives 12 and 13. The same rectangle also touches mapped moose and grizzly objectives. Review those independently. |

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
- [Fort St. James, Schedule 2](https://www.env.gov.bc.ca/wld/frpa/fsw/order/f-7-006_to_f-7-008_AND_f-7-010_to_f-7-018.pdf). Table 1 limits apply to all units combined in each named watershed. Gluskie, Forfar and Kynoch (O’Ne-ell) have 25%, Van Decar 19%, Sidney and Paula 17%, Sandpoint 21% and Narrows 20%. Bivouac's 30% comparison is withheld because Table 1 prints F-7-009 while Schedule 1 identifies F-7-010. Confirm with the district. For the nine Table 1 watersheds, exclude Unit 1 from harvesting and document the necessity and lack of practicable alternatives for any new access to timber beyond it. Table 2 instead covers whole Frypan and Lovell (19% each) and Ankwill (20%) watersheds.

### Quesnel and plan-specific checks

- [Cariboo–Chilcotin Land Use Objectives, Map 4 and objectives 12–13](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/cariboo-region/cariboochilcotin-rlup/legal-direction/cariboochilcotin_rlup_luor_24jun2010.pdf). Use the legal land-use objective named Critical Habitat for Fish. Exclude mapped habitat from harvest. Verify the narrow insect-control or road/fence siting conditions in objective 13. The query on RMP_PLAN_LEGAL_POLY_SVW found 999 records under this plan and objective, of which 291 intersected the Quesnel district by area in BC Albers. District edges can create small intersections. The federal critical habitat layer and the fisheries-sensitive watershed layer answer different questions.
- [BCTS Cariboo–Chilcotin FSP 828](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/cariboo-chilcotin/bcts_cariboo-chilcotin_fsp_828_final.pdf). For Quesnel, confirm FDU, holder, version and Appendix H. Under §5.5 a key reporting unit in the Cariboo, Cottonwood or Horsefly watersheds outside F-5-001 reaching **≥25% ECA** triggers a qualified professional's hydrological assessment before authorizing or carrying out primary forest activities. Site plans must follow the recommendations. This provision does not establish a universal harvest ceiling. Check §5.6 for critical fish habitat, §5.9 for Horsefly and §5.10 for community watersheds including the five-year assessment check. Obtain the signed Horsefly order and Table 2 before assessing combined disturbance across operators. The signed PDF could not be verified here, so F-5-001 comparisons remain unavailable.
- [BCTS Prince George FSP 24, amendment 26](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/prince-george/pg_fsp_24_amd_26_fdu2.pdf#page=49). Verify the monitoring and crossing commitments for the relevant FDU. For Seebach in FDU 2 obtain the adopted Canfor §5.15 strategy. Resolve differences in comparator wording with the district.
- FDU overlaps supply reading leads only. PGMaps does not establish the controlling plan or spatially match Appendix H reporting units. Neither Bouchie nor Troll is assigned a numeric legal limit here. A named watershed and a designated drinking-water catchment need separate checks.

## Reproducing the examples

The [snapshot](../src/pages/eca/basins.json) uses [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&request=GetCapabilities), retrieved 20 December 2026 Pacific time. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

1. Use EPSG:3005. Dissolve FSW_TAG f-7-001 from WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY, also retaining units 2 and 3 separately. Use Bouchie Creek near Quesnel from WHSE_BASEMAPPING.FWA_NAMED_WATERSHEDS_POLY and CW_CODE 100.087 from WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW for Troll.
2. Query WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP and WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP in each envelope. Clip by basin. Use harvest start calendar year and fire year from 1926 through 2026. Dissolve each year and type, subtract newer events, and prefer harvest on ties. Calculate hectares before simplifying to 12 m and rounding longitude and latitude to five decimal places. Use unsimplified live geometry for boundary-sensitive work.
3. For each year group, multiply area by its initial fraction and by max(0, 1 − age / recovery years). Divide the sum by total basin area. A mapped proposal replaces the residual contribution on its overlap. A manual entry assumes fully recovered ground. The editable defaults of 40 years and 100% initial fire effect are sensitivity assumptions. At those settings Seebach gives 10.42% and Bouchie 6.20%. Troll has no matched disturbances in these two layers, which does not establish zero disturbance.
4. Check actual regeneration, canopy height, species, severity, insects, roads, agriculture, retention and unmapped disturbance with a qualified professional. The projection assumes no additional events. Do not use the reference difference as available timber or an allowable cut.
