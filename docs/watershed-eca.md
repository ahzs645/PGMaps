# Watershed ECA

Open `/dev/forestry/eca/` for a 2026 screening scenario. In Block planning → Blocks, select a block and use **Check watershed ECA** to carry the shape displayed for the schedule. The scenario clears that footprint immediately, regardless of schedule year or prescribed treatment. In Road design → Drainage, **Assess upstream ECA** carries the selected upstream polygon from either existing ground or a current road run. A truncated delineation cannot be sent.

The lookup sends a bounding box to DataBC only on request. It checks actual overlap in BC Albers, including crossings of more than one unit. Review all returned matches. The named watershed search stops at stream order 5. A returned unit may be only part of the ordered watershed. In particular, DataBC does not always return a separate whole-basin polygon. A DEM catchment never inherits a legal limit by proximity. Live history is limited to 100,000 ha and the block planner's service limits. A failed read supplies no baseline.

## Order references

PGMaps already catalogues community and fisheries-sensitive watershed polygons and the need to retrieve orders and forest stewardship plan commitments in [ground instruments](../packages/legal-rules/ground/instruments.json). These additional figures are references for comparing a scenario, outside the versioned rule evaluator. No case evidence, applicability, allocation or compliance finding is created.

| Prince George district | Whole watershed | Combined headwaters | Individual units and percentages |
| --- | --- | --- | --- |
| F-7-001 Seebach | <25% | — | 2 and 3 each <30% |
| F-7-005 Chehischic | <25% | — | — |
| F-7-020 Missinka | ≤40% | 8–10 ≤41% | 2 ≤27, 3 ≤31, 4 ≤18, 5 ≤24, 6 ≤21, 7 ≤22, 9 ≤33, 10 ≤23 |
| F-7-021 Hominka | ≤49% | 6–8 ≤25% | 2–4 ≤21, 5 ≤27, 7 ≤23, 8 ≤32 |
| F-7-022 Table | ≤30% | — | 2 ≤20, 3 ≤21, 4 ≤24, 5 ≤18, 6 ≤23, 7 ≤20, 8 ≤27 |
| F-7-023 Anzac | ≤27% | 6–8 ≤23% | 2 ≤27, 3 ≤30, 4 ≤21, 5 ≤28, 7 ≤19, 8 ≤25, 9 ≤26 |

Read the [Seebach and Chehischic order](https://www.env.gov.bc.ca/wld/frpa/fsw/order/Order%20F7001%20and%20F7005.pdf), Schedule B, and the [four river order](https://www.env.gov.bc.ca/wld/frpa/fsw/order/f-7-020_to_f-7-023.pdf), Objective 1 and Tables 1–4, with their maps. Verify amendments, applicable dates, other objectives and the governing plan. Combined groups are listed for manual review only. The latter order's guidance includes private and protected land and refers to the Omineca monitoring methodology available from the regional research hydrologist. The calculator does not implement that methodology. No numerical objective has been verified here for the two Quesnel examples. A community water supply designation, documented fish presence, and a legal fisheries-sensitive designation are different questions.

## Reproducing the examples

The [snapshot](../src/pages/eca/basins.json) uses [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&request=GetCapabilities), retrieved 20 December 2026 Pacific time. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

1. Use EPSG:3005. Dissolve FSW_TAG f-7-001 from WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY, also retaining units 2 and 3 separately. Use Bouchie Creek near Quesnel from WHSE_BASEMAPPING.FWA_NAMED_WATERSHEDS_POLY and CW_CODE 100.087 from WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW for Troll.
2. Query WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP and WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP in each envelope. Clip by basin. Use harvest start calendar year and fire year from 1926 through 2026. Dissolve each year and type, subtract newer events, and prefer harvest on ties. Calculate hectares before simplifying to 12 m and rounding longitude and latitude to five decimal places. Use unsimplified live geometry for boundary-sensitive work.
3. For each year group, multiply area by its initial fraction and by max(0, 1 − age / recovery years). Divide the sum by total basin area. A mapped proposal replaces the residual contribution on its overlap. A manual entry assumes fully recovered ground. The editable defaults of 40 years and 100% initial fire effect are sensitivity assumptions. At those settings Seebach gives 10.42% and Bouchie 6.20%. Troll has no matched disturbances in these two layers, which does not establish zero disturbance.
4. Check actual regeneration, canopy height, species, severity, insects, roads, agriculture, retention and unmapped disturbance with a qualified professional. The projection assumes no additional events. Do not use the reference difference as available timber or an allowable cut.
