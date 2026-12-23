/**
 * What takes ground away from a planner looking for the next block, as rows to switch on and off: the
 * layers a Prince George forester said they load, in the order they weigh them. `out` and `avoid` are
 * taken from the open ground while they are ticked. `care` and `reference` are only drawn.
 *
 * Every layer is public on DataBC. Archaeology sites and the yearly old growth report are not.
 */
export type GroupId = 'out' | 'avoid' | 'care' | 'reference'

export const GROUPS: { id: GroupId; label: string; about: string }[] = [
  { id: 'out', label: 'Taken out', about: 'Ground you cannot plan a block on. Shown in grey.' },
  {
    id: 'avoid',
    label: 'Stay out if you can',
    about: 'Harvest may be possible here with more work. Untick a row to count its ground as open.',
  },
  { id: 'care', label: 'Work with care', about: 'Drawn on the map. Its ground still counts as open.' },
  { id: 'reference', label: 'For reference', about: 'Drawn on the map only.' },
]

export interface Source {
  /** DataBC layer without the `pub:` workspace. */
  layer: string
  geometry: 'GEOMETRY' | 'SHAPE'
  where?: string
  /** The field a hover shows. No field that names a person or company is asked for. */
  name?: string
  /** DataBC took 30 s to sort this layer and 0.3 s without (23 December 2026). It fits in one page. */
  unsorted?: boolean
}
export interface GroundLayer {
  id: string
  label: string
  group: GroupId
  color: string
  kind: 'area' | 'line'
  /** On when the map opens. */
  on: boolean
  about?: string
  sources: Source[]
}

const GREY = '#6b7280'
/** A licence that can overlap a whole operating area, so the page says so whether or not it is ticked. */
export const WOODLAND = 'woodland'

export const LAYERS: GroundLayer[] = [
  {
    id: 'private',
    label: 'Private land',
    group: 'out',
    color: GREY,
    kind: 'area',
    on: true,
    sources: [{ layer: 'WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW', geometry: 'SHAPE', where: "OWNER_TYPE='Private'" }],
  },
  {
    id: 'parks',
    label: 'Parks and protected areas',
    group: 'out',
    color: GREY,
    kind: 'area',
    on: true,
    sources: [
      { layer: 'WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW', geometry: 'SHAPE', name: 'PROTECTED_LANDS_NAME' },
      {
        layer: 'WHSE_TANTALIS.TA_CONSERVANCY_AREAS_SVW',
        geometry: 'SHAPE',
        name: 'CONSERVANCY_AREA_NAME',
        unsorted: true,
      },
      { layer: 'WHSE_ADMIN_BOUNDARIES.CLAB_NATIONAL_PARKS', geometry: 'GEOMETRY', name: 'ENGLISH_NAME' },
    ],
  },
  {
    id: 'reserves',
    label: 'First Nations reserves',
    group: 'out',
    color: GREY,
    kind: 'area',
    on: true,
    sources: [{ layer: 'WHSE_ADMIN_BOUNDARIES.CLAB_INDIAN_RESERVES', geometry: 'GEOMETRY', name: 'ENGLISH_NAME' }],
  },
  {
    id: 'no-harvest',
    label: 'No-harvest wildlife areas',
    group: 'out',
    color: GREY,
    kind: 'area',
    on: true,
    about: 'Winter range and wildlife habitat areas whose order allows no harvest.',
    sources: [
      {
        layer: 'WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP',
        geometry: 'GEOMETRY',
        where: "TIMBER_HARVEST_CODE='NO HARVEST ZONE'",
        name: 'UWR_NUMBER',
      },
      {
        layer: 'WHSE_WILDLIFE_MANAGEMENT.WCP_WILDLIFE_HABITAT_AREA_POLY',
        geometry: 'GEOMETRY',
        where: "TIMBER_HARVEST_CODE='NO HARVEST ZONE'",
        name: 'COMMON_SPECIES_NAME',
      },
    ],
  },
  {
    id: 'water',
    label: 'Lakes and rivers',
    group: 'out',
    color: '#3b82c4',
    kind: 'area',
    on: true,
    sources: [
      { layer: 'WHSE_BASEMAPPING.FWA_LAKES_POLY', geometry: 'GEOMETRY', name: 'GNIS_NAME_1' },
      { layer: 'WHSE_BASEMAPPING.FWA_RIVERS_POLY', geometry: 'GEOMETRY', name: 'GNIS_NAME_1' },
    ],
  },
  {
    id: 'wetlands',
    label: 'Wetlands',
    group: 'out',
    color: '#5aa7a0',
    kind: 'area',
    on: true,
    about: 'Mapped wetlands only. Small wet spots show up on the ground, not here.',
    sources: [{ layer: 'WHSE_BASEMAPPING.FWA_WETLANDS_POLY', geometry: 'GEOMETRY' }],
  },
  {
    id: 'logged',
    label: 'Already logged',
    group: 'out',
    color: '#9ca3af',
    kind: 'area',
    on: true,
    about: 'Every mapped cutblock, however old. Untick it if you are looking at second growth.',
    sources: [
      {
        layer: 'WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP',
        geometry: 'SHAPE',
        name: 'HARVEST_START_YEAR_CALENDAR',
      },
    ],
  },
  {
    id: 'permitted',
    label: 'Blocks permitted or published',
    group: 'out',
    color: '#9ca3af',
    kind: 'area',
    on: true,
    about: 'Blocks on an active cutting authority, or published on a Forest Operations Map. Yours are included.',
    sources: [
      {
        layer: 'WHSE_FOREST_TENURE.FTEN_CUT_BLOCK_POLY_SVW',
        geometry: 'GEOMETRY',
        where: "LIFE_CYCLE_STATUS_CODE='ACTIVE'",
        name: 'CUT_BLOCK_ID',
      },
      { layer: 'WHSE_FOREST_TENURE.FOM_CUTBLOCK_SP', geometry: 'SHAPE', name: 'NAME' },
    ],
  },
  {
    id: 'managed',
    label: 'Woodlots and community forests',
    group: 'out',
    color: GREY,
    kind: 'area',
    on: true,
    sources: [
      {
        layer: 'WHSE_FOREST_TENURE.FTEN_MANAGED_LICENCE_POLY_SVW',
        geometry: 'GEOMETRY',
        where: "LIFE_CYCLE_STATUS_CODE='ACTIVE' AND (FOREST_FILE_ID LIKE 'W%' OR FOREST_FILE_ID LIKE 'K%')",
        name: 'FOREST_FILE_ID',
      },
    ],
  },
  {
    id: WOODLAND,
    label: 'First Nations woodland licences',
    group: 'avoid',
    color: '#8b5e34',
    kind: 'area',
    on: false,
    about: 'These can cover most of an operating area. Tick it to count that ground as not open.',
    sources: [
      {
        layer: 'WHSE_FOREST_TENURE.FTEN_MANAGED_LICENCE_POLY_SVW',
        geometry: 'GEOMETRY',
        where: "LIFE_CYCLE_STATUS_CODE='ACTIVE' AND FOREST_FILE_ID LIKE 'N%'",
        name: 'FOREST_FILE_ID',
      },
    ],
  },
  {
    id: 'ogma-legal',
    label: 'Legal old growth areas',
    group: 'avoid',
    color: '#166534',
    kind: 'area',
    on: true,
    sources: [
      {
        layer: 'WHSE_LAND_USE_PLANNING.RMP_OGMA_LEGAL_CURRENT_SVW',
        geometry: 'GEOMETRY',
        name: 'LEGAL_OGMA_PROVID',
      },
    ],
  },
  {
    id: 'ogma-other',
    label: 'Non-legal old growth areas',
    group: 'avoid',
    // Away from the greens of the timber classes, which it is drawn over.
    color: '#0f8b8d',
    kind: 'area',
    on: true,
    about: 'In Prince George these are the candidate old forest areas (COFA).',
    sources: [
      {
        layer: 'WHSE_LAND_USE_PLANNING.RMP_OGMA_NON_LEGAL_CURRENT_SVW',
        geometry: 'GEOMETRY',
        name: 'NON_LEGAL_OGMA_PROVID',
      },
    ],
  },
  {
    id: 'deferral',
    label: 'Ancient and remnant forest',
    group: 'avoid',
    color: '#7c3aed',
    kind: 'area',
    on: true,
    about: 'The old growth review’s ancient forest and remnant old ecosystems.',
    sources: [
      {
        layer: 'WHSE_FOREST_VEGETATION.OGSR_TAP_PRIORITY_DEF_AREA_SP',
        geometry: 'SHAPE',
        where: "(ANCIENT_FOREST_IND='Y' OR REMNANT_OLD_ECOSYS_IND='Y')",
      },
    ],
  },
  {
    id: 'big-treed',
    label: 'Big-treed old growth',
    group: 'avoid',
    color: '#c4a1f0',
    kind: 'area',
    on: false,
    about: 'Mapped by the old growth review for its big trees alone. Off unless you tick it.',
    sources: [
      {
        layer: 'WHSE_FOREST_VEGETATION.OGSR_TAP_PRIORITY_DEF_AREA_SP',
        geometry: 'SHAPE',
        where: "PRIORITY_BIG_TREED_OG_IND='Y' AND ANCIENT_FOREST_IND<>'Y' AND REMNANT_OLD_ECOSYS_IND<>'Y'",
      },
    ],
  },
  {
    id: 'views',
    label: 'Visual retention',
    group: 'avoid',
    color: '#d9722e',
    kind: 'area',
    on: true,
    about: 'Preservation, retention and partial retention.',
    sources: [
      {
        layer: 'WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY',
        geometry: 'GEOMETRY',
        where: "REC_EVQO_CODE IN ('P','R','PR')",
        name: 'REC_EVQO_CODE',
      },
    ],
  },
  {
    id: 'terrain',
    label: 'Unstable terrain',
    group: 'avoid',
    color: '#b4323c',
    kind: 'area',
    on: true,
    about:
      'Terrain stability class 4 and 5, or the older “potentially unstable” and “unstable”. Much of the province was never mapped for this, so none mapped does not mean stable.',
    sources: [
      {
        layer: 'WHSE_TERRESTRIAL_ECOLOGY.STE_TER_STABILITY_POLYS_SVW',
        geometry: 'GEOMETRY',
        where: "SLOPE_STABILITY_CLASS_TXT IN ('Potentially unstable','Unstable')",
        name: 'SLOPE_STABILITY_CLASS_TXT',
      },
    ],
  },
  {
    id: 'conditional',
    label: 'Conditional winter range and habitat',
    group: 'care',
    color: '#c9a227',
    kind: 'area',
    on: true,
    about: 'The order limits how a block is laid out, such as how wide an opening may be.',
    sources: [
      {
        layer: 'WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP',
        geometry: 'GEOMETRY',
        where: "TIMBER_HARVEST_CODE='CONDITIONAL HARVEST ZONE'",
        name: 'UWR_NUMBER',
      },
      {
        layer: 'WHSE_WILDLIFE_MANAGEMENT.WCP_WILDLIFE_HABITAT_AREA_POLY',
        geometry: 'GEOMETRY',
        where: "TIMBER_HARVEST_CODE='CONDITIONAL HARVEST ZONE'",
        name: 'COMMON_SPECIES_NAME',
      },
    ],
  },
  {
    id: 'streams',
    label: 'Streams',
    group: 'care',
    color: '#3b82c4',
    kind: 'line',
    on: true,
    about: 'Reserves along them are not taken out here. Their class is not known until someone looks.',
    sources: [{ layer: 'WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP', geometry: 'GEOMETRY', name: 'GNIS_NAME' }],
  },
  {
    id: 'tenures',
    label: 'Land tenures',
    group: 'reference',
    color: '#8a6d3b',
    kind: 'area',
    on: false,
    sources: [{ layer: 'WHSE_TANTALIS.TA_CROWN_TENURES_SVW', geometry: 'SHAPE', name: 'TENURE_PURPOSE' }],
  },
  {
    id: 'recreation',
    label: 'Recreation sites and trails',
    group: 'reference',
    color: '#0f9b8e',
    kind: 'area',
    on: false,
    sources: [
      {
        layer: 'WHSE_FOREST_TENURE.FTEN_RECREATION_POLY_SVW',
        geometry: 'GEOMETRY',
        where: 'RETIREMENT_DATE IS NULL',
        name: 'PROJECT_NAME',
      },
    ],
  },
  {
    id: 'utilities',
    label: 'Power, rail and pipelines',
    group: 'reference',
    color: '#374151',
    kind: 'line',
    on: false,
    sources: [
      { layer: 'WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP', geometry: 'SHAPE' },
      { layer: 'WHSE_BASEMAPPING.GBA_RAILWAY_TRACKS_SP', geometry: 'SHAPE' },
      { layer: 'WHSE_MINERAL_TENURE.OG_PIPELINE_SEGMENT_PERMIT_SP', geometry: 'SHAPE' },
    ],
  },
]

/** Layers whose ground is taken from the open ground while they are ticked. */
export const takesGround = ({ group }: Pick<GroundLayer, 'group'>) => group === 'out' || group === 'avoid'
