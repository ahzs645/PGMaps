import type { AssessmentMaskKind } from './types'
import { VISUAL_QUALITY_CLASSES } from './vqo'

/**
 * The plan map's colours, read by both the layers in `DevForestryVisuals.tsx`
 * and `PlanMapLegend.tsx`, so a layer and its legend row cannot drift apart.
 */

/** Ground the road can see, and the hot end of the road ramp. */
export const VISIBLE_COLOR = '#ef4444'
/** Ground hidden from the road, or past the analysis range. */
export const SCREENED_COLOR = '#0f766e'
/** No terrain or canopy data to decide. */
export const UNKNOWN_COLOR = '#71717a'
export const ASSESSMENT_VIEWPOINT_COLOR = '#facc15'
export const ROAD_COLOR = '#1d4ed8'
/** Tree-free areas: ground the road view draws without timber. */
export const TREE_FREE_COLOR = '#65a30d'
/**
 * Roads the road view keeps its timber off (`sceneRoads.ts`): the mapped roads, the reviewer's own, and the tenure
 * sections found that the reviewer may add (dashed).
 */
export const SCENE_ROAD_COLORS = { mapped: '#78716c', added: '#b45309', tenure: '#c2410c' } as const
/**
 * A stand prescription's trees on the plan: kept, cut and protected. The same hues the road view's
 * *Tree colours: by treatment* draws them in (`TREATMENT_TINTS`, `stand/prescribedCells.ts`).
 */
export const STAND_TREE_COLORS = {
  kept: '#59b3ff',
  removed: '#ff734d',
  protected: '#ffd140',
  /** The stand profile's strip outline. */
  strip: '#7c3aed',
} as const

/**
 * Exposure along a road, by the share of the block in view from it (%), cold
 * to hot. One hue family from slate through amber to the visible-ground red, so
 * a hot road and red ground read as the same thing.
 */
export const EXPOSURE_STOPS: ReadonlyArray<readonly [number, string]> = [
  [0, '#94a3b8'],
  [1, '#fcd34d'],
  [15, '#f59e0b'],
  [40, '#ea580c'],
  [70, VISIBLE_COLOR],
]
export const EXPOSURE_RAMP = ['interpolate', ['linear'], ['get', 'visiblePercent'], ...EXPOSURE_STOPS.flat()] as const

/**
 * Visual sensitivity units, in their established objective's colour (the
 * colour the sidebar's unit rows use); a unit with none is grey.
 */
export const SENSITIVITY_UNIT_COLORS = { unrated: '#94a3b8' } as const
export const SENSITIVITY_UNIT_COLOR = [
  'match',
  ['get', 'objectiveId'],
  ...VISUAL_QUALITY_CLASSES.flatMap((entry) => [entry.id, entry.color]),
  SENSITIVITY_UNIT_COLORS.unrated,
] as const
/** A landform read from the terrain, and the other ridge layers it found. */
export const TERRAIN_CANDIDATE_COLOR = '#15803d'
export const OTHER_RIDGE_LAYER_COLOR = '#7c3aed'
/** The face turned to the view, beside the ridge layer, when both readings are on the map. */
export const FACE_CANDIDATE_COLOR = '#c2410c'
/** The visible face read from one viewpoint (`visibleFaceLandform`), beside the other two readings. */
export const VISIBLE_FACE_CANDIDATE_COLOR = '#0e7490'
export const LANDFORM_METHOD_COLORS = {
  'ridge-layer': TERRAIN_CANDIDATE_COLOR,
  facing: FACE_CANDIDATE_COLOR,
  'visible-face': VISIBLE_FACE_CANDIDATE_COLOR,
} as const
/** Landform clues from the run: ridges, hollows and the rest. */
export const LANDFORM_CLUE_COLORS = { ridge: '#ea580c', hollow: '#0284c7', other: '#9333ea' } as const

/** BC's Visual Landscape Inventory viewpoints and their arrows, rec sites and screenings. */
export const INVENTORY_COLORS = {
  viewpoint: '#db2777',
  arrowOutline: '#be185d',
  recSite: '#16a34a',
  screening: '#0f766e',
} as const

/**
 * The planned views of interest (`viewsOfInterest.ts`): their numbered points and lens cones, and the inventory
 * arrows they face along drawn over the inventory's own in a heavier outline. Indigo, apart from the inventory's
 * pink, the road view's red viewer cone and the assessment viewpoint's yellow.
 */
export const VIEW_OF_INTEREST_COLORS = { view: '#4338ca', arrow: '#4338ca' } as const

/** Assessment masks by kind; their labels are `MASK_LABELS` in `assessmentMasks.ts`. */
export const MASK_COLORS: Record<AssessmentMaskKind, string> = {
  natural: '#64748b',
  private: '#a855f7',
  permanent: '#eab308',
  retained: '#16a34a',
}
