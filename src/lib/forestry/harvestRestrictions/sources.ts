/**
 * The land designations of the Generalized Forest Harvesting Restrictions, in their order of
 * precedence: a port of `sources.json` from bcgov/harvest-restrictions (Apache-2.0, Province of
 * British Columbia; see `NOTICE-HARVEST-RESTRICTIONS.md` beside this file), read at commit
 * `main` on 20 December 2026. Where two designations overlap, the one listed first (lowest `rank`)
 * decides the hectare's class; every one that applies is kept in the overlap list.
 *
 * Changes from the source, each stated:
 * - `rank` is the entry's 1-based position, as `parse_sources` numbers it (`index`).
 * - `classRank` is the entry's `data.harvest_restriction`; the class names are `setup.sql`'s.
 * - `geometryField` is the DataBC layer's geometry column (DescribeFeatureType, 20 December 2026):
 *   the WFS read needs it, the Python reads it through `bcdata`.
 * - `primaryKey`: where `sources.json` leaves it null, `bcdata` looks it up in its own table; here it
 *   is the layer's id column chosen by PGMaps from the same DescribeFeatureType. It orders a
 *   source's own overlapping records only, never an area.
 * - `read: 'file'` entries come from files in the province's private bucket (`$BUCKET`); they are not
 *   on DataBC's WFS, so a browser cannot read them and they are reported as *Not read*. The last of
 *   them, `no_special_restriction`, is BC's terrestrial boundary, the land base: a footprint read here
 *   stands in for it (ground inside the footprint and under no designation is class 6).
 *
 * DOM- and network-free.
 */

export type HarvestClassRank = 1 | 2 | 3 | 4 | 5 | 6

/** `setup.sql`'s `harvest_restriction_class_rank_name_xref`. */
export const HARVEST_CLASS_NAMES: Record<HarvestClassRank, string> = {
  1: 'Protected',
  2: 'Prohibited',
  3: 'High Restricted',
  4: 'Medium Restricted',
  5: 'Low Restricted',
  6: 'No Special Restriction',
}

interface SourceBase {
  /** 1-based position in `sources.json`: the designation type's rank. */
  rank: number
  alias: string
  description: string
  classRank: HarvestClassRank
  /** ECQL for a WFS source, OGR SQL for a file: the query asked, amended where `AMENDED_QUERIES` says. */
  query: string | null
  /** Why PGMaps asks with a query other than `sources.json`'s, with that query; absent when it is the same. */
  amended?: { sourceQuery: string | null; reason: string }
  nameField: string | null
  primaryKey: string | null
}

export interface WfsSource extends SourceBase {
  read: 'wfs'
  /** DataBC layer (BCGW table) name, without the `pub:` workspace. */
  layer: string
  geometryField: string
}

export interface FileSource extends SourceBase {
  read: 'file'
  /** The file in the province's bucket, named for the record only. */
  file: string
}

export type HarvestRestrictionSource = WfsSource | FileSource

/**
 * `sources.json`, one entry a line, in its order: rank | alias | class | DataBC layer (or `file:` and
 * the bucket file's name) | geometry column | name field | primary key | description | query (`-`
 * for none). Kept as text so the 48 entries read as the source's own table.
 */
const TABLE = `
1 | park_national | 1 | WHSE_ADMIN_BOUNDARIES.CLAB_NATIONAL_PARKS | GEOMETRY | ENGLISH_NAME | NATIONAL_PARK_ID | National Park | -
2 | park_er | 1 | WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW | SHAPE | PROTECTED_LANDS_NAME | ADMIN_AREA_SID | Ecological Reserve | PROTECTED_LANDS_DESIGNATION = 'ECOLOGICAL RESERVE'
3 | park_provincial | 1 | WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW | SHAPE | PROTECTED_LANDS_NAME | ADMIN_AREA_SID | Provincial Park | PROTECTED_LANDS_DESIGNATION = 'PROVINCIAL PARK'
4 | park_conservancy | 1 | WHSE_TANTALIS.TA_CONSERVANCY_AREAS_SVW | SHAPE | CONSERVANCY_AREA_NAME | ADMIN_AREA_SID | Conservancy | -
5 | park_protectedarea | 1 | WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW | SHAPE | PROTECTED_LANDS_NAME | ADMIN_AREA_SID | Protected Area | PROTECTED_LANDS_DESIGNATION = 'PROTECTED AREA'
6 | heritage_site | 1 | WHSE_HUMAN_CULTURAL_ECONOMIC.HIST_HISTORIC_ENVIRONMNT_PA_SV | SHAPE | COMMON_SITE_NAME | HIST_HEF_SYSID | Heritage Site | -
7 | park_recreationarea | 1 | WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW | SHAPE | PROTECTED_LANDS_NAME | ADMIN_AREA_SID | Recreation Area | PROTECTED_LANDS_DESIGNATION = 'RECREATION AREA'
8 | park_regional | 1 | WHSE_BASEMAPPING.GBA_LOCAL_REG_GREENSPACES_SP | SHAPE | PARK_NAME | LOCAL_REG_GREENSPACE_ID | Regional Park | PARK_TYPE LIKE 'Regional%'
9 | uwr_no_harvest | 2 | WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP | GEOMETRY | UWR_NUMBER | UNGULATE_WINTER_RANGE_ID | Ungulate Winter Range: No harvest | TIMBER_HARVEST_CODE = 'NO HARVEST ZONE'
10 | wha_no_harvest | 2 | WHSE_WILDLIFE_MANAGEMENT.WCP_WILDLIFE_HABITAT_AREA_POLY | GEOMETRY | COMMON_SPECIES_NAME | HABITAT_AREA_ID | Wildlife Habitat Area: No harvest | (TIMBER_HARVEST_CODE = 'NO HARVEST ZONE' AND FEATURE_NOTES NOT LIKE '%not a legal boundary%') OR(TIMBER_HARVEST_CODE = 'NO HARVEST ZONE' AND FEATURE_NOTES IS NULL)
11 | biodiv_mining_tourism_areas | 2 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ATRB_1_VALUE | LEGAL_FEAT_ID | Biodiversity Mining and Tourism Area | LEGAL_FEAT_OBJECTIVE = 'Biodiversity, Mining and Tourism Areas (BMTA)'
12 | sea_to_sky_wildland | 2 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ATRB_4_VALUE | LEGAL_FEAT_ID | Sea to Sky Wildland Zone | STRGC_LAND_RSRCE_PLAN_NAME = 'Sea to Sky Land and Resource Management Plan' AND LEGAL_FEAT_OBJECTIVE = 'Wildland Area'
13 | mk_wildland | 2 | WHSE_LAND_USE_PLANNING.RMP_PLAN_NON_LEGAL_POLY_SVW | GEOMETRY | NON_LEGAL_FEAT_ATRB_4_VALUE | NON_LEGAL_FEAT_ID | Special Wildland RMZ in Muskwa Kechia MA | NON_LEGAL_FEAT_ID IN (65488,65490,65491,65492,65497,65501,65508)
14 | n_c_wildland | 2 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ATRB_4_VALUE | LEGAL_FEAT_ID | Nlhaxten/Cayoosh Wildland Area | STRGC_LAND_RSRCE_PLAN_NAME = 'Lillooet Land and Resource Management Plan' AND LEGAL_FEAT_OBJECTIVE = 'Wildland Area'
15 | s_cayoosh_wildland | 2 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ATRB_4_VALUE | LEGAL_FEAT_ID | South Chilcotin Mountains Mining and Tourism Areas | STRGC_LAND_RSRCE_PLAN_NAME = 'Lillooet Land and Resource Management Plan' AND LEGAL_FEAT_OBJECTIVE = 'Mining and Tourism Area'
16 | ngo_fee_simple | 2 | WHSE_LEGAL_ADMIN_BOUNDARIES.WCL_CONSERVATION_AREAS_NGO_SP | SHAPE | CONSERVATION_AREAS_NGO_ID | CONSERVATION_AREAS_NGO_ID | NGO Fee Simple Conservation Lands | -
17 | great_bear_sfma | 2 | WHSE_ADMIN_BOUNDARIES.FADM_SPECIAL_PROTECTION_AREA | GEOMETRY | PROTECTED_AREA_TYPE | FEATURE_ID | Great Bear Rainforest (GBR) Special Forest Management Areas | PROTECTED_AREA_TYPE = 'SFMA'
18 | great_bear_lrd | 2 | WHSE_LAND_USE_PLANNING.RMP_LANDSCAPE_RSRV_DESIGN_SP | SHAPE | LU_NAME | RMP_LRD_SYSID | Great Bear Rainforest (GBR) Landscape Reserve Design (LRD) | LRD_STATUS = 'current'
19 | ogma_legal | 2 | WHSE_LAND_USE_PLANNING.RMP_OGMA_LEGAL_CURRENT_SVW | GEOMETRY | LEGAL_OGMA_PROVID | LEGAL_OGMA_INTERNAL_ID | Old Growth Management Area (OGMA): Legal | -
20 | great_bear_grizzly_class1 | 2 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ATRB_1_NAME | LEGAL_FEAT_ID | Class1 Coast Grizzly Bear Habitat (Coast LUP) | LEGAL_FEAT_ATRB_1_NAME = 'GRIZZLY_BEAR_HABITAT_CLASS' AND LEGAL_FEAT_ATRB_1_VALUE = '1'
21 | ogma_nonlegal | 2 | WHSE_LAND_USE_PLANNING.RMP_OGMA_NON_LEGAL_CURRENT_SVW | GEOMETRY | - | NON_LEGAL_OGMA_INTERNAL_ID | Old Growth Management Area (OGMA): Non-Legal | -
22 | private_conservation_lands_admin | 3 | WHSE_LEGAL_ADMIN_BOUNDARIES.WCL_CONSERVATION_LANDS_SP | GEOMETRY | SITE_NAME | CONSERVATION_LAND_ID | Private Conservation Land: Administered Land | CONSERVATION_LAND_TYPE = 'Administered Lands'
23 | crd_water_supply_area | 3 | file:CRD.gdb.zip | - | Name | OBJECTID | CRD Water Supply Area | -
24 | gvrd_water_supply_area | 3 | file:GVRD_watershed.gdb.zip | - | Name | GlobalID | Greater Vancouver Water District | -
25 | wildlife_management_area | 3 | WHSE_TANTALIS.TA_WILDLIFE_MGMT_AREAS_SVW | SHAPE | WILDLIFE_MANAGEMENT_AREA_NAME | ADMIN_AREA_SID | Wildlife Management Area (WMA) | -
26 | creston_v_wma | 3 | WHSE_TANTALIS.TA_WILDLIFE_MGMT_AREAS_SVW | SHAPE | ADMIN_AREA_SID | ADMIN_AREA_SID | Creston Valley Wildlife Management Area | ADMIN_AREA_SID = 5364
27 | vqo_preserve | 3 | WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY | GEOMETRY | PROJECT_NAME | VLI_POLYGON_ID | Visual Quality Objective (VQO): Preservation | REC_MADE_KNOWN_CODE = 'Y' AND REC_EVQO_CODE = 'P'
28 | vqo_retain | 3 | WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY | GEOMETRY | PROJECT_NAME | VLI_POLYGON_ID | Visual Quality Objective (VQO): Retention | REC_MADE_KNOWN_CODE = 'Y' AND REC_EVQO_CODE = 'R'
29 | designated_area | 3 | WHSE_ADMIN_BOUNDARIES.FADM_DESIGNATED_AREAS | GEOMETRY | DESIGNATED_AREA_NAME | FEATURE_ID | FADM Designated Area | EXPIRED_OR_CANCELLED = 'N'
30 | atlin_taku_fra | 3 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ID | LEGAL_FEAT_ID | Atlin-Taku Forest Retention Areas | STRGC_LAND_RSRCE_PLAN_NAME = 'Atlin - Taku Strategic Land and Resource Plan' AND LEGAL_FEAT_OBJECTIVE = 'Forest Retention Area'
31 | migratory_bird_sanctuaries | 3 | file:ProtectedConservedArea_2024.gdb.zip | - | NAME_E | PARENT_ID | Migratory Bird Sanctuaries | LOC = 2 And BIOME = 'T' And TYPE_E = 'Migratory Bird Sanctuary'
32 | private_conservation_lands_reserve | 4 | WHSE_LEGAL_ADMIN_BOUNDARIES.WCL_CONSERVATION_LANDS_SP | GEOMETRY | SITE_NAME | CONSERVATION_LAND_ID | Private Conservation Land: Reserve Land | CONSERVATION_LAND_TYPE = 'Reserve Lands'
33 | uwr_conditional_harvest | 4 | WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP | GEOMETRY | UWR_NUMBER | UNGULATE_WINTER_RANGE_ID | Ungulate Winter Range: Conditional harvest | TIMBER_HARVEST_CODE = 'CONDITIONAL HARVEST ZONE'
34 | wha_conditional_harvest | 4 | WHSE_WILDLIFE_MANAGEMENT.WCP_WILDLIFE_HABITAT_AREA_POLY | GEOMETRY | COMMON_SPECIES_NAME | HABITAT_AREA_ID | Wildlife Habitat Area: Conditional harvest | (TIMBER_HARVEST_CODE = 'CONDITIONAL HARVEST ZONE' AND FEATURE_NOTES NOT LIKE '%not a legal boundary%') OR (TIMBER_HARVEST_CODE = 'CONDITIONAL HARVEST ZONE' AND FEATURE_NOTES IS NULL)
35 | vqo_partretain | 4 | WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY | GEOMETRY | PROJECT_NAME | VLI_POLYGON_ID | Visual Quality Objective (VQO): Partial Retention | REC_MADE_KNOWN_CODE = 'Y' AND REC_RVQC_CODE = 'pr'
36 | vqo_modify | 4 | WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY | GEOMETRY | PROJECT_NAME | VLI_POLYGON_ID | Visual Quality Objective (VQO): Modification | REC_MADE_KNOWN_CODE = 'Y' AND REC_RVQC_CODE = 'm'
37 | community_watershed | 4 | WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW | SHAPE | CW_NAME | WLS_CW_SYSID | Community Watershed | -
38 | national_wildlife_area | 4 | file:ProtectedConservedArea_2024.gdb.zip | - | NAME_E | PARENT_ID | National Wildlife Areas | LOC = 2 AND BIOME = 'T' AND TYPE_E = 'National Wildlife Area'
39 | for_rec_site | 4 | WHSE_FOREST_TENURE.FTEN_RECREATION_POLY_SVW | GEOMETRY | PROJECT_NAME | FOREST_FILE_ID | Forest Recreation Site | PROJECT_TYPE in ('Recreation Site', 'Recreation Trail','Recreation Reserve', 'Interpretative Forest') and FILE_STATUS_CODE = 'HI' and RETIREMENT_DATE IS NULL
40 | lakes_corridors | 4 | WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW | GEOMETRY | LEGAL_FEAT_ID | LEGAL_FEAT_ID | Lakes South Landscape Corridor | STRGC_LAND_RSRCE_PLAN_NAME = 'Lakes South Sustainable Resource Management Plan' AND LEGAL_FEAT_OBJECTIVE = 'Landscape Corridors'
41 | great_bear_fisheries_watersheds | 4 | file:GBRO_Schedules_20160120.gdb.zip | - | WS_NUM | WS_NUM | Important Fisheries Watersheds (Great Bear Rainforest LUO) | -
42 | great_bear_ebm_area | 5 | WHSE_ADMIN_BOUNDARIES.FADM_SPECIAL_PROTECTION_AREA | GEOMETRY | PROTECTED_AREA_NAME | FEATURE_ID | Great Bear Rainforest (GBR) Ecosystem-based Management (EBM) Area | PROTECTED_AREA_NAME = 'Great Bear Rainforest'
43 | muskwa_kechika | 5 | WHSE_LAND_USE_PLANNING.RMP_PLAN_NON_LEGAL_POLY_SVW | GEOMETRY | NON_LEGAL_FEAT_ID | NON_LEGAL_FEAT_ID | Muskwa Kechika Management Area | NON_LEGAL_FEAT_ID IN (65244,65246,65251,65265,65274,219519,219520,219521,219522,219523,219524,219525,219526,219527,219528,219529,219530,219531,219532,219534,219535,219552,65494,65495)
44 | fsw | 5 | WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY | GEOMETRY | - | FISH_SENSITIVE_WS_POLY_ID | Fisheries Sensitive Watersheds | -
45 | vqo_maxmodify | 5 | WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY | GEOMETRY | PROJECT_NAME | VLI_POLYGON_ID | Visual Quality Objective (VQO): Maximum Modification | REC_MADE_KNOWN_CODE = 'Y' AND REC_EVQO_CODE = 'MM'
46 | lrmp_cc_nc_hg | 5 | WHSE_LAND_USE_PLANNING.RMP_STRGC_LAND_RSRCE_PLAN_SVW | GEOMETRY | STRGC_LAND_RSRCE_PLAN_NAME | STRGC_LAND_RSRCE_PLAN_ID | Haida Gwaii, Central Coast, North Coast Planning Areas | STRGC_LAND_RSRCE_PLAN_NAME = 'Haida Gwaii Land Use Objectives Order'
47 | great_bear_grizzly_class2 | 5 | file:GBRO_Schedules_20160120.gdb.zip | - | GB_CLASS | - | Class2 Coast Grizzly Bear Habitat | GB_CLASS = 2
48 | no_special_restriction | 6 | file:BC_Boundary_Terrestrial.gpkg.zip | - | - | - | No Special Restriction | -
`

const none = (v: string) => (v === '-' ? null : v)

function parseRow(line: string): HarvestRestrictionSource {
  const [rank, alias, classRank, where, geometryField, nameField, primaryKey, description, ...query] = line.split(' | ')
  const base = {
    rank: Number(rank),
    alias,
    description,
    classRank: Number(classRank) as HarvestClassRank,
    // A query never holds ' | '; rejoining keeps the parse exact if one ever did.
    query: none(query.join(' | ')),
    nameField: none(nameField),
    primaryKey: none(primaryKey),
  }
  return where.startsWith('file:')
    ? { ...base, read: 'file', file: where.slice('file:'.length) }
    : { ...base, read: 'wfs', layer: where, geometryField }
}

/**
 * Queries PGMaps asks with in place of `sources.json`'s, each with its evidence. Found by comparing
 * this port with the September 2026 release (`docs/research/bcgov-restrictions.md`).
 */
export const AMENDED_QUERIES: Readonly<Record<string, { query: string; reason: string }>> = {
  for_rec_site: {
    query:
      "PROJECT_TYPE in ('Recreation Site', 'Recreation Trail','Recreation Reserve', 'Interpretative Forest', 'Recreation site', 'Recreation reserve', 'Interpretive forest') and FILE_STATUS_CODE = 'HI' and RETIREMENT_DATE IS NULL",
    reason:
      "DataBC's recreation layer now spells its project types in sentence case ('Recreation site', 'Recreation reserve', 'Interpretive forest'; read 20 December 2026), so the source's query matched no record. Both spellings are asked.",
  },
}

function amend(source: HarvestRestrictionSource): HarvestRestrictionSource {
  const amendment = AMENDED_QUERIES[source.alias]
  return amendment
    ? { ...source, query: amendment.query, amended: { sourceQuery: source.query, reason: amendment.reason } }
    : source
}

export const HARVEST_RESTRICTION_SOURCES: readonly HarvestRestrictionSource[] = TABLE.trim()
  .split('\n')
  .map(parseRow)
  .map(amend)

/** The land base entry (`no_special_restriction`, class 6): stood in for by the footprint. */
export const LAND_BASE_ALIAS = 'no_special_restriction'

export const isWfsSource = (s: HarvestRestrictionSource): s is WfsSource => s.read === 'wfs'
