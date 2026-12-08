/**
 * The plan legend's sections and rows as data: one row for each layer the plan draws now, grouped by where it came
 * from. The legend (`PlanMapLegend`) and the plan's Layers pane both draw these, so a row hidden in one is hidden in
 * the other (the page's `planShow.hidden`), and a new plan layer gets its row in both by being added here once.
 *
 * Kept free of DOM access.
 */
import { MASK_LABELS } from './assessmentMasks'
import {
  ASSESSMENT_VIEWPOINT_COLOR,
  EXPOSURE_STOPS,
  FACE_CANDIDATE_COLOR,
  INVENTORY_COLORS,
  LANDFORM_CLUE_COLORS,
  MASK_COLORS,
  OTHER_RIDGE_LAYER_COLOR,
  ROAD_COLOR,
  SCENE_ROAD_COLORS,
  SCREENED_COLOR,
  SENSITIVITY_UNIT_COLORS,
  STAND_TREE_COLORS,
  TERRAIN_CANDIDATE_COLOR,
  TREE_FREE_COLOR,
  UNKNOWN_COLOR,
  VIEW_OF_INTEREST_COLORS,
  VISIBLE_COLOR,
  VISIBLE_FACE_CANDIDATE_COLOR,
} from './planMapStyle'
import type { PhotoPlanSymbolId } from './photoPlanStyle'
import { photoLegendRows, type PhotoLegendShown, type PlanLegendKey } from './planLayers'
import { ROLE_COLORS } from './scene'
import type { AssessmentMaskKind } from './types'
import { EVQO_COLORS, EVQO_NAMES, type EvqoCode } from './visualsNarrative'
import { VISUAL_QUALITY_CLASSES, type VisualQualityClassId } from './vqo'

/** What the plan draws now, for its legend rows. */
export type PlanLegendInput = {
  /** Blocks drawn; `customColors` when any carries its own colour. */
  blocks: { count: number; customColors: boolean }
  landform: boolean
  existingOpenings: boolean
  road: 'corridor' | 'spot' | null
  /** A visibility run is drawn: sample points, the graded road and the assessment viewpoint. */
  run: boolean
  /** "Which roads see the block" drew graded roads. */
  reverseRoads: boolean
  /** The objectives among the sensitivity units drawn (null: none established). */
  sensitivityUnits: ReadonlyArray<VisualQualityClassId | null>
  /** The terrain readings drawn: the ridge layer, the face, or both. */
  terrainCandidates: ReadonlyArray<'ridge-layer' | 'facing' | 'visible-face'>
  otherRidgeLayers: boolean
  landformClues: boolean
  inventory: { viewpoints: boolean; arrows: boolean; recSites: boolean; screenings: boolean } | null
  masks: ReadonlyArray<AssessmentMaskKind>
  /** ParcelMap BC's private parcels found round the landform and not yet added. */
  privateParcels?: boolean
  /** Tree-free areas drawn for the road view's timber. */
  treeFreeAreas?: boolean
  /** Roads the road view keeps its timber off (`sceneRoads.ts`), by kind; absent: none drawn. */
  sceneRoads?: { mapped: boolean; added: boolean; tenure: boolean }
  /** A stand prescription's trees drawn: kept, taken and protected (`stand/`). */
  standTrees?: boolean
  /** The stand profile's strip drawn while the prescription dialog shows it. */
  standStrip?: boolean
  /** The established VQO classes drawn, while the Layers pane has EVQO on. */
  evqo: ReadonlyArray<EvqoCode>
  /** Views of interest drawn (`ViewsOfInterestLayers`), and the inventory arrows they or the finder's row face along. */
  viewsOfInterest?: { views: boolean; arrows: boolean }
  /** What of the own photos the plan draws now (`PhotoDrapeLayer`, `PhotoCamerasLayer`); absent: none. */
  photo?: PhotoLegendShown | null
}

/** How a row's swatch is drawn: a dot (the default), a line, an outlined area or one of the plan's own marks. */
export type PlanLegendSwatch =
  | { kind: 'dot' }
  | { kind: 'line' }
  | { kind: 'area'; line?: string; dashed?: boolean }
  | { kind: 'arrow' }
  | { kind: 'view' }
  | { kind: 'chosen-arrow' }
  | { kind: 'ramp' }
  | { kind: 'photo'; symbol: PhotoPlanSymbolId }

export type PlanLegendRow = {
  id: PlanLegendKey
  label: string
  color: string
  swatch: PlanLegendSwatch
  /** A second line under the row, while it is shown. */
  note?: string
}

export type PlanLegendSectionId = 'proposal' | 'road' | 'views-of-interest' | 'photo' | 'terrain' | 'inventory' | 'evqo'

export type PlanLegendSection = { id: PlanLegendSectionId; title: string; rows: PlanLegendRow[] }

const EVQO_ORDER: ReadonlyArray<EvqoCode> = ['P', 'R', 'PR', 'M', 'MM']

const dot = { kind: 'dot' } as const
const line = { kind: 'line' } as const
const area = (extra: { line?: string; dashed?: boolean } = {}): PlanLegendSwatch => ({ kind: 'area', ...extra })

/** The legend's sections in the order it lists them, each with only the rows for what the plan draws now. */
export function planLegendSections(input: PlanLegendInput): PlanLegendSection[] {
  const sections: PlanLegendSection[] = []
  const add = (id: PlanLegendSectionId, title: string, rows: PlanLegendRow[]) => {
    if (rows.length) sections.push({ id, title, rows })
  }

  const proposal: PlanLegendRow[] = []
  if (input.blocks.count > 0)
    proposal.push({
      id: 'block',
      color: ROLE_COLORS.block,
      swatch: area(),
      label: input.blocks.customColors ? 'Cutblock (or its chosen colour)' : 'Cutblock',
    })
  if (input.landform) proposal.push({ id: 'landform', color: ROLE_COLORS.landscape, swatch: area(), label: 'Landform' })
  if (input.existingOpenings)
    proposal.push({ id: 'opening', color: ROLE_COLORS.harvested, swatch: area(), label: 'Existing opening' })
  if (input.treeFreeAreas)
    proposal.push({
      id: 'tree-free',
      color: TREE_FREE_COLOR,
      swatch: area({ dashed: true }),
      label: 'Tree-free area (road view)',
    })
  if (input.sceneRoads?.mapped)
    proposal.push({
      id: 'scene-road:mapped',
      color: SCENE_ROAD_COLORS.mapped,
      swatch: line,
      label: 'Mapped road kept clear (road view)',
    })
  if (input.sceneRoads?.added)
    proposal.push({
      id: 'scene-road:added',
      color: SCENE_ROAD_COLORS.added,
      swatch: line,
      label: 'Road you added (road view)',
    })
  if (input.sceneRoads?.tenure)
    proposal.push({
      id: 'scene-road:tenure',
      color: SCENE_ROAD_COLORS.tenure,
      swatch: line,
      label: 'Tenure road found: click to add',
    })
  if (input.standTrees) {
    proposal.push(
      { id: 'stand:kept', color: STAND_TREE_COLORS.kept, swatch: dot, label: 'Tree kept (prescription)' },
      { id: 'stand:removed', color: STAND_TREE_COLORS.removed, swatch: dot, label: 'Tree cut (prescription)' },
      { id: 'stand:protected', color: STAND_TREE_COLORS.protected, swatch: dot, label: 'Tree protected' },
    )
    if (input.standStrip)
      proposal.push({ id: 'stand:strip', color: STAND_TREE_COLORS.strip, swatch: line, label: 'Stand profile strip' })
  }
  for (const kind of input.masks)
    proposal.push({
      id: `mask:${kind}`,
      color: MASK_COLORS[kind],
      swatch: area({ line: '#475569' }),
      label: MASK_LABELS[kind],
    })
  add('proposal', 'Proposal', proposal)

  const road: PlanLegendRow[] = []
  if (input.road)
    road.push({
      id: 'road',
      color: ROAD_COLOR,
      swatch: input.road === 'corridor' ? line : dot,
      label: input.road === 'corridor' ? 'Road to assess' : 'Viewpoint',
    })
  if (input.run)
    road.push(
      { id: 'samples:visible', color: VISIBLE_COLOR, swatch: dot, label: 'Visible ground' },
      { id: 'samples:hidden', color: SCREENED_COLOR, swatch: dot, label: 'Hidden, or past the analysis range' },
      { id: 'samples:unknown', color: UNKNOWN_COLOR, swatch: dot, label: 'Unknown (missing data)' },
      { id: 'viewpoint', color: ASSESSMENT_VIEWPOINT_COLOR, swatch: dot, label: 'Assessment viewpoint' },
    )
  if (input.run || input.reverseRoads)
    road.push({
      id: 'exposure',
      color: EXPOSURE_STOPS[0][1],
      swatch: { kind: 'ramp' },
      label: 'Share of the block in view',
    })
  add('road', input.run ? 'Seen from the road' : 'Road', road)

  const views: PlanLegendRow[] = []
  if (input.viewsOfInterest?.views)
    views.push({
      id: 'view-of-interest',
      color: VIEW_OF_INTEREST_COLORS.view,
      swatch: { kind: 'view' },
      label: 'View of interest · its lens',
    })
  if (input.viewsOfInterest?.arrows)
    views.push({
      id: 'view-arrow',
      color: VIEW_OF_INTEREST_COLORS.arrow,
      swatch: { kind: 'chosen-arrow' },
      label: 'Arrow a view faces along',
    })
  add('views-of-interest', 'Views of interest', views)

  if (input.photo)
    add(
      'photo',
      'Own photo',
      photoLegendRows(input.photo).map((row) => ({
        id: row.key,
        label: row.label,
        color: '',
        swatch: { kind: 'photo', symbol: row.symbol },
        note: row.note,
      })),
    )

  const terrain: PlanLegendRow[] = []
  if (input.terrainCandidates.includes('ridge-layer'))
    terrain.push({
      id: 'candidate:ridge-layer',
      color: TERRAIN_CANDIDATE_COLOR,
      swatch: area({ dashed: true }),
      label: 'Landform candidate · ridge layer seen',
    })
  if (input.terrainCandidates.includes('facing'))
    terrain.push({
      id: 'candidate:facing',
      color: FACE_CANDIDATE_COLOR,
      swatch: area({ dashed: true }),
      label: 'Landform candidate · face turned to the view',
    })
  if (input.terrainCandidates.includes('visible-face'))
    terrain.push({
      id: 'candidate:visible-face',
      color: VISIBLE_FACE_CANDIDATE_COLOR,
      swatch: area({ dashed: true }),
      label: 'Landform candidate · visible face from the viewpoint',
    })
  if (input.otherRidgeLayers)
    terrain.push({
      id: 'other-ridge-layers',
      color: OTHER_RIDGE_LAYER_COLOR,
      swatch: line,
      label: 'Other ridge layers seen',
    })
  if (input.landformClues)
    terrain.push(
      { id: 'clue:ridge', color: LANDFORM_CLUE_COLORS.ridge, swatch: dot, label: 'Ridge' },
      { id: 'clue:hollow', color: LANDFORM_CLUE_COLORS.hollow, swatch: dot, label: 'Hollow' },
      { id: 'clue:other', color: LANDFORM_CLUE_COLORS.other, swatch: dot, label: 'Other landform clue' },
    )
  add('terrain', 'Read from the terrain', terrain)

  const inventory: PlanLegendRow[] = []
  if (input.privateParcels)
    inventory.push({
      id: 'candidate:private',
      color: MASK_COLORS.private,
      swatch: area({ dashed: true }),
      label: 'Private parcel found · filled when ticked to add',
    })
  for (const entry of VISUAL_QUALITY_CLASSES)
    if (input.sensitivityUnits.includes(entry.id))
      inventory.push({
        id: `unit:${entry.id}`,
        color: entry.color,
        swatch: area(),
        label: `Sensitivity unit · ${entry.label}`,
      })
  if (input.sensitivityUnits.includes(null))
    inventory.push({
      id: 'unit:none',
      color: SENSITIVITY_UNIT_COLORS.unrated,
      swatch: area(),
      label: 'Sensitivity unit · no objective',
    })
  if (input.inventory?.viewpoints)
    inventory.push({ id: 'vli-viewpoint', color: INVENTORY_COLORS.viewpoint, swatch: dot, label: 'VLI viewpoint' })
  if (input.inventory?.arrows)
    inventory.push({
      id: 'arrow',
      color: INVENTORY_COLORS.viewpoint,
      swatch: { kind: 'arrow' },
      label: 'Viewing direction',
    })
  if (input.inventory?.recSites)
    inventory.push({ id: 'rec-site', color: INVENTORY_COLORS.recSite, swatch: dot, label: 'Recreation site' })
  if (input.inventory?.screenings)
    inventory.push({ id: 'screening', color: INVENTORY_COLORS.screening, swatch: area(), label: 'Recorded screening' })
  add('inventory', 'BC inventories', inventory)

  add(
    'evqo',
    'Established VQO',
    EVQO_ORDER.filter((code) => input.evqo.includes(code)).map((code) => ({
      id: `evqo:${code}` as PlanLegendKey,
      color: EVQO_COLORS[code],
      swatch: area(),
      label: `${EVQO_NAMES[code]} (${code})`,
    })),
  )
  return sections
}
