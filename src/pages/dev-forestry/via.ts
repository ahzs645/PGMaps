/**
 * The *Visual Impact Assessment Handbook* (BC Ministry of Forests, 2022)
 * procedure, as far as a desk run can carry it.
 *
 * A VIA is five steps (handbook Figure 2): identify the VQO and potential
 * viewpoints (3.1), visit them and photograph (3.2), develop design options and
 * simulate them (3.3), assess the simulation against the VQO (3.4), and settle
 * a final rating (3.5). This module holds the handbook's tables for step 4 and
 * 5 and the bookkeeping that says which step a scene has reached. It knows
 * nothing about the DOM or the network, so every rule here is unit-tested.
 *
 * The handbook assesses each view two independent ways and ranks them:
 * - **Ocular** (3.4.1): the reviewer describes how the alteration looks — ease
 *   of seeing, scale, shape — against the FPPR s.1.1 definitions (Table 1).
 *   This is the primary measure. A model cannot make it, so it is always an
 *   input here, never a computed value.
 * - **Numerical** (3.4.2–3.4.3): percent alteration in perspective view (the
 *   run's figure), adjusted for design, roads and retention by
 *   `X * (1 + 0.14 * Y)`, then read against Table 2.
 *
 * Table 7 combines the two into the final rating, with the ocular class
 * deciding where they disagree.
 */

import { parseReviewCase, type ReviewCase } from '@/lib/legal/review/reviewCase'
import { parseRouteCardReview, type RouteCardReview } from '@/lib/forestry/routeCard/review'
import type { DesignSource, FormReview } from './pdf/fs1252'
import { runFigures } from './runFigures'
import type { AlterationBreakdown, AnalysisResult, TargetPolygon } from './types'
import { designDistanceScore, visibleProposalCentre } from './vqe'
import { haversineMeters } from './visibility'
import { parseReportEdits } from './viaReport/edits'
import { assessmentMaskSampler } from './assessmentMasks'
import { parseFieldChecklist, parseLayoutStage, type FieldChecklist, type LayoutStage } from './fieldChecklist'
import {
  DEFAULT_VISUAL_QUALITY_THRESHOLDS,
  partialCutEquivalentPercent,
  classifyAlteration,
  rangeFloorFor,
  thresholdFor,
  visualQualityClass,
  VISUAL_QUALITY_CLASSES,
  type VisualQualityClass,
  type VisualQualityClassId,
} from './vqo'

// ---------------------------------------------------------------------------
// The five steps

export type ViaStepId = 'identify' | 'visit' | 'design' | 'assess' | 'rate'

export type ViaStep = {
  id: ViaStepId
  number: 1 | 2 | 3 | 4 | 5
  /** Handbook section the step follows. */
  section: string
  title: string
  /** What the step is for, in the handbook's terms. */
  purpose: string
}

export const VIA_STEPS: readonly ViaStep[] = [
  {
    id: 'identify',
    number: 1,
    section: '3.1',
    title: 'Identify the VQO and viewpoints',
    purpose: 'Locate the proposal, find the established objective, and pick the public viewpoints it may be seen from.',
  },
  {
    id: 'visit',
    number: 2,
    section: '3.2',
    title: 'Visit the viewpoints',
    purpose: 'Travel the road the way a visitor would, confirm the best views, and record each one.',
  },
  {
    id: 'design',
    number: 3,
    section: '3.3',
    title: 'Design and simulate',
    purpose: 'Delineate the landform, review the design against its terrain, and simulate what the road sees.',
  },
  {
    id: 'assess',
    number: 4,
    section: '3.4',
    title: 'Assess against the VQO',
    purpose: 'Judge the simulation by eye against the FPPR definitions, then measure and adjust percent alteration.',
  },
  {
    id: 'rate',
    number: 5,
    section: '3.5',
    title: 'Final rating and package',
    purpose: 'Combine the two measures into the Table 7 rating, write the rationale, and export the package.',
  },
] as const

export type ViaStepStatus = 'done' | 'current' | 'todo'

export type ViaProgressInput = {
  hasViewpoint: boolean
  blockCount: number
  hasLandform: boolean
  /** A current (not stale) run exists. */
  hasResult: boolean
  /** The road has been viewed from eye level, or a view saved, for this run. */
  visited: boolean
  numericalReady: boolean
  assessment: ViaAssessment | null
}

/**
 * Where each step stands. A step is done when the handbook's output for it
 * exists; the first one that is not is current. Later steps can be done out of
 * order (a run can exist before the road has been driven), which is why each
 * is judged on its own rather than by position.
 */
export function viaStepStatuses(input: ViaProgressInput): Record<ViaStepId, ViaStepStatus> {
  const done: Record<ViaStepId, boolean> = {
    identify: input.hasViewpoint && input.blockCount > 0 && input.hasLandform,
    visit: input.hasResult && input.visited,
    design: input.hasResult && input.numericalReady,
    assess: !!input.assessment?.ocular && !!input.assessment.adjusted,
    rate: !!input.assessment?.rating && !!input.assessment.rationaleWritten,
  }
  const current = VIA_STEPS.find((step) => !done[step.id])?.id ?? null
  return Object.fromEntries(
    VIA_STEPS.map((step) => [step.id, done[step.id] ? 'done' : step.id === current ? 'current' : 'todo']),
  ) as Record<ViaStepId, ViaStepStatus>
}

// ---------------------------------------------------------------------------
// 3.2.1 Viewpoint type

export type ViewpointTypeId = 1 | 2 | 3 | 4 | 5

/** Handbook 3.2.1, roughly ordered by viewing duration and angle. */
export const VIEWPOINT_TYPES: ReadonlyArray<{ id: ViewpointTypeId; label: string }> = [
  { id: 1, label: 'Glimpse view, less than 10 seconds' },
  { id: 2, label: 'Sustained side view' },
  { id: 3, label: 'Sustained focal view, or travelling toward the alteration for more than one minute' },
  { id: 4, label: 'Rest stop, campsite, or other static short-term view' },
  { id: 5, label: 'Community, tourism enterprise, or other static long-term view' },
]

// ---------------------------------------------------------------------------
// 3.4.1 Ocular assessment (Table 1)

export type Visibleness = 'not-easily-distinguishable' | 'difficult' | 'easy' | 'very-easy'
export type ScaleTerm = 'very-small' | 'small' | 'medium' | 'large' | 'very-large'
export type ShapeTerm = 'natural' | 'angular' | 'rectilinear' | 'geometric'

/** The phrases the summary form asks the reviewer to circle, with the glossary's meaning. */
export const VISIBLENESS_TERMS: ReadonlyArray<{ id: Visibleness; label: string; meaning: string }> = [
  { id: 'not-easily-distinguishable', label: 'Not easily distinguishable', meaning: 'Not visually apparent.' },
  {
    id: 'difficult',
    label: 'Difficult to see',
    meaning: 'Takes effort to discern. Peripheral, obscured, or very distant.',
  },
  { id: 'easy', label: 'Easy to see', meaning: 'Seen without great effort. Directly in sight or unobscured.' },
  { id: 'very-easy', label: 'Very easy to see', meaning: 'Immediately identifiable. A visually dominant feature.' },
]

export const SCALE_TERMS: ReadonlyArray<{ id: ScaleTerm; label: string }> = [
  { id: 'very-small', label: 'Very small' },
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
  { id: 'very-large', label: 'Very large' },
]

export const SHAPE_TERMS: ReadonlyArray<{ id: ShapeTerm; label: string; meaning: string }> = [
  {
    id: 'natural',
    label: 'Natural in appearance',
    meaning: 'Irregular organic shapes, curvilinear lines, diffuse pattern.',
  },
  { id: 'angular', label: 'Angular', meaning: 'Angles or sharp corners, such as right-angle corners.' },
  { id: 'rectilinear', label: 'Rectilinear', meaning: 'Straight boundary lines and roads.' },
  { id: 'geometric', label: 'Geometric', meaning: 'Regular shapes: squares, rectangles, triangles, circles.' },
]

export type OcularInput = {
  visibleness?: Visibleness | null
  scale?: ScaleTerm | null
  shape?: ShapeTerm | null
  /**
   * The reviewer places the alteration on the boundary between the objective
   * and the next more-altered class. Table 7 rates that Inconclusive.
   */
  onBoundary?: boolean
}

const CLASS_ORDER: readonly VisualQualityClassId[] = VISUAL_QUALITY_CLASSES.map((entry) => entry.id)

function rank(id: VisualQualityClassId): number {
  return CLASS_ORDER.indexOf(id)
}

/**
 * The least-altered class each phrase is compatible with, read off Table 1.
 * "Very easy to see" appears only in modification and maximum modification;
 * "angular" only in modification (ii)(B); "rectilinear" and "geometric" only in
 * maximum modification (ii)(B).
 */
const VISIBLENESS_CLASS: Record<Visibleness, VisualQualityClassId> = {
  'not-easily-distinguishable': 'preservation',
  difficult: 'retention',
  easy: 'partial-retention',
  'very-easy': 'modification',
}
const SCALE_CLASS: Record<ScaleTerm, VisualQualityClassId> = {
  'very-small': 'preservation',
  small: 'retention',
  medium: 'partial-retention',
  large: 'modification',
  'very-large': 'maximum-modification',
}
const SHAPE_CLASS: Record<ShapeTerm, VisualQualityClassId> = {
  natural: 'preservation',
  angular: 'modification',
  rectilinear: 'maximum-modification',
  geometric: 'maximum-modification',
}

export type OcularResult = {
  classId: VisualQualityClassId
  /** The three criteria point at different classes (handbook 3.4.1's "do not line up exactly"). */
  mixed: boolean
  /** When mixed, the class the other criteria lean toward — the boundary to consider. */
  leansTowardId: VisualQualityClassId | null
  onBoundary: boolean
}

/**
 * The visual quality class a described alteration achieves.
 *
 * Each FPPR definition is a conjunction, so an alteration achieves a class
 * only if every criterion fits it; the class circled is therefore the most
 * altered one any criterion calls for. That is the handbook's own worked case:
 * easy to see and medium in scale fit partial retention, but angular
 * characteristics place it in modification — "circle M, but perhaps closer to
 * the boundary with PR". Returns null until all three criteria are described.
 */
export function ocularClass(input: OcularInput | null | undefined): OcularResult | null {
  if (!input?.visibleness || !input.scale || !input.shape) return null
  const ranks = [VISIBLENESS_CLASS[input.visibleness], SCALE_CLASS[input.scale], SHAPE_CLASS[input.shape]].map(rank)
  const worst = Math.max(...ranks)
  // Natural shape is compatible with every class, so it does not pull the
  // result either way and is left out of the "do they agree" question.
  const telling = input.shape === 'natural' ? ranks.slice(0, 2) : ranks
  const mixed = new Set(telling).size > 1
  const next = telling.filter((value) => value < worst)
  return {
    classId: CLASS_ORDER[worst],
    mixed,
    leansTowardId: mixed && next.length ? CLASS_ORDER[Math.max(...next)] : null,
    onBoundary: input.onBoundary === true,
  }
}

// ---------------------------------------------------------------------------
// 3.4.2 Numerical assessment (Table 2)

/**
 * Table 2's scale term for a percent alteration, alongside the class. The
 * handbook's ranges are fixed (P 0, R 0–1.5, PR 1.6–7, M 7.1–18, MM 18.1–30);
 * the tool's editable planning thresholds are a separate concern and do not
 * move them. Upper bounds are inclusive, so 1.55% reads as partial retention.
 */
export function table2Class(percent: number): VisualQualityClass | null {
  return classifyAlteration(percent, 'perspective', DEFAULT_VISUAL_QUALITY_THRESHOLDS)
}

/** Table 2's "most probable % landform alteration" column, as printed. */
const TABLE2_PRINTED: Record<VisualQualityClassId, string> = {
  preservation: '0%',
  retention: '0–1.5%',
  'partial-retention': '1.6–7%',
  modification: '7.1–18%',
  'maximum-modification': '18.1–30%',
}

/**
 * The Table 2 range of a class. `floor` is where the class below stops (1.5 for
 * partial retention, which the handbook prints as 1.6 to one decimal place),
 * so the ranges meet with no gap; `label` is the range as printed.
 */
export function table2Range(id: VisualQualityClassId): { floor: number; max: number; label: string } {
  return {
    floor: rangeFloorFor(id, 'perspective', DEFAULT_VISUAL_QUALITY_THRESHOLDS),
    max: thresholdFor(id, 'perspective', DEFAULT_VISUAL_QUALITY_THRESHOLDS),
    label: TABLE2_PRINTED[id],
  }
}

/**
 * What an older opening that has partly greened up still adds (3.4.2): its
 * share of the landform times the share not yet recovered. The handbook's
 * example: 15% of the landform, 70% greened up, contributes 4.5%.
 */
export function existingOpeningContribution(openingPercent: number, greenedUpPercent: number): number {
  const recovered = Math.max(0, Math.min(100, greenedUpPercent)) / 100
  return Math.max(0, openingPercent) * (1 - recovered)
}

/**
 * X on the summary form: (a) proposed openings, (b) roads and site
 * disturbance outside them, and (c) the non-greened-up share of existing
 * openings. The run already reports those three in perspective view.
 */
export function initialAlterationPercent(breakdown: AlterationBreakdown | null): number | null {
  if (!breakdown) return null
  const total = breakdown.proposedPercent + breakdown.disturbancePercent + breakdown.existingPercent
  return Number.isFinite(total) ? total : null
}

// ---------------------------------------------------------------------------
// 3.4.3 Adjustments (Tables 3, 4 and 5)

export type DesignElementId =
  | 'force-lines'
  | 'natural-character'
  | 'edge-treatment'
  | 'distance'
  | 'position'
  | 'number-size-spacing'

export type DesignRating = -1 | 0 | 1

export type DesignElement = {
  id: DesignElementId
  label: string
  question: string
  good: string
  moderate: string
  poor: string
}

/**
 * Table 3. The handbook's prose says "the sum of the five components", a
 * leftover from the five-element FS1252 form; its table lists six, adding
 * number, size and spacing, and so does this.
 */
export const DESIGN_ELEMENTS: readonly DesignElement[] = [
  {
    id: 'force-lines',
    label: 'Response to visual force lines',
    question: 'Do boundaries push up in hollows and drop down on ridges?',
    good: 'Strong',
    moderate: 'Force lines not apparent',
    poor: 'Weak or no response',
  },
  {
    id: 'natural-character',
    label: 'Borrows from natural character',
    question: 'Does the shape echo the shapes and openings already in this landscape?',
    good: 'Fully',
    moderate: 'Partially',
    poor: 'Isolated or not at all',
  },
  {
    id: 'edge-treatment',
    label: 'Incorporates edge treatments',
    question: 'Feathered edges, and irregular or interlocking boundaries?',
    good: 'Feathering and irregular boundaries',
    moderate: 'One of the two',
    poor: 'Neither',
  },
  {
    id: 'distance',
    label: 'Distance from the viewpoint',
    question: 'How far is the alteration from the viewpoint?',
    good: 'Over 8 km',
    moderate: '1 to 8 km',
    poor: 'Under 1 km',
  },
  {
    id: 'position',
    label: 'Position on the landform',
    question: 'Where does the opening sit on the landform?',
    good: 'Lower down and to one side',
    moderate: 'Small and near the centre',
    poor: 'High, or large near the centre',
  },
  {
    id: 'number-size-spacing',
    label: 'Number, size and spacing',
    question: 'Counting existing openings not yet greened up, how do they sit together?',
    good: 'Three or more, varied size and spacing',
    moderate: 'One or two, or limited variety',
    poor: 'Three or more, similar size and spacing',
  },
]

export type RoadsVisibility = 0 | 1 | 2 | 3

/** Table 4. */
export const ROADS_VISIBILITY: ReadonlyArray<{ value: RoadsVisibility; label: string }> = [
  { value: 0, label: 'No roads or sidecast visible' },
  { value: 1, label: 'Visible, but subordinate in the scene' },
  { value: 2, label: 'Significantly visible, but small in scale' },
  { value: 3, label: 'Roads or sidecast dominate the scene' },
]

export type RetentionLevel = 'low' | 'moderate' | 'high'

/** Table 5. */
export const RETENTION_LEVELS: ReadonlyArray<{ id: RetentionLevel; label: string; factor: 0 | -1 | -2 }> = [
  { id: 'low', label: 'Under 15% retention (low)', factor: 0 },
  { id: 'moderate', label: '15–22% retention (moderate)', factor: -1 },
  { id: 'high', label: 'Over 22% retention (high)', factor: -2 },
]

/** Table 5 from a measured retention percentage. */
export function retentionLevelFor(percent: number): RetentionLevel | null {
  if (!Number.isFinite(percent) || percent < 0) return null
  if (percent < 15) return 'low'
  if (percent <= 22) return 'moderate'
  return 'high'
}

/** A proposed block's cutting system, as the scene records it. */
export type BlockHarvest = Pick<
  TargetPolygon,
  'id' | 'name' | 'harvestSystem' | 'retentionPercent' | 'volumeRemovedPercent' | 'residualHeightMeters'
>

/**
 * Table 5 from the blocks themselves: the share of the proposed stand left
 * standing, weighted by block area. Clearcut blocks count as 0% retained;
 * partial cuts are left out, since Table 6 already accounts for what they
 * leave. Null unless at least one block records dispersed retention.
 */
export function measuredRetention(
  blocks: ReadonlyArray<BlockHarvest>,
  areaOf: (id: string) => number | null,
): { percent: number; level: RetentionLevel } | null {
  let area = 0
  let kept = 0
  let recorded = false
  for (const block of blocks) {
    if (block.harvestSystem === 'partial') continue
    const blockArea = areaOf(block.id)
    if (!blockArea || !(blockArea > 0)) continue
    const retained = block.harvestSystem === 'retention' ? (block.retentionPercent ?? null) : 0
    if (retained === null) return null
    if (block.harvestSystem === 'retention') recorded = true
    area += blockArea
    kept += blockArea * retained
  }
  if (!recorded || !(area > 0)) return null
  const percent = kept / area
  const level = retentionLevelFor(percent)
  return level ? { percent, level } : null
}

/**
 * 3.4.4: a partial cut is not measured as cleared ground. Table 6 reads its
 * volume removed against the mean height of the trees left to give a
 * clearcut-equivalent percent alteration, which "the simplest procedure" adds
 * to the clearcut figure before the adjustments. Only a partial cut the run
 * sees from the viewpoint is added; one it cannot see alters nothing here.
 */
export type PartialCutEntry = {
  id: string
  name: string
  visible: boolean
  /** Table 6's figure, or null until volume removed and residual height are both entered. */
  equivalentPercent: number | null
}

export function partialCutEntries(
  blocks: ReadonlyArray<BlockHarvest>,
  result: AnalysisResult | null,
): PartialCutEntry[] {
  const masks = result?.inputSnapshot?.masks ?? []
  const sampleMask = assessmentMaskSampler(masks)
  return blocks
    .filter((block) => block.harvestSystem === 'partial')
    .map((block) => {
      const target = result?.targets.find((entry) => entry.targetId === block.id)
      const equivalent =
        block.volumeRemovedPercent != null && block.residualHeightMeters != null
          ? partialCutEquivalentPercent(block.volumeRemovedPercent, block.residualHeightMeters)
          : null
      // Raw target visibility includes retained and excluded ground. Table 6
      // applies only when the run sees ground where this partial cut occurs.
      const visible =
        !!target &&
        target.visibleAreaMeters > 0 &&
        (!masks.length ||
          Array.from(target.anyVisible).some((status, i) => {
            if (status !== 1) return false
            const mask = sampleMask(target.positions[i * 2], target.positions[i * 2 + 1])
            return !mask.excludeGreen && !mask.excludeAlteration && !mask.retained
          }))
      return {
        id: block.id,
        name: block.name,
        visible,
        // Under 10% removed the table does not start: it reads as no alteration.
        equivalentPercent:
          equivalent ??
          (block.volumeRemovedPercent != null && block.volumeRemovedPercent < 10 && block.residualHeightMeters != null
            ? 0
            : null),
      }
    })
}

/**
 * The adjusted percent alteration, `X * (1 + 0.14 * Y)` (3.4.3). With six
 * design elements Y runs from −8 to +9, and below Y ≈ −7.1 the factor turns
 * negative; an alteration cannot be less than none, so the result is held at 0.
 */
export function adjustedPercent(initialPercent: number, y: number): number {
  return Math.max(0, initialPercent * (1 + 0.14 * y))
}

// ---------------------------------------------------------------------------
// 3.5.1 Final rating (Table 7)

export type ViaRatingId = 'well-met' | 'met' | 'inconclusive' | 'not-met' | 'clearly-not-met'

export const VIA_RATINGS: Record<
  ViaRatingId,
  { label: string; meaning: string; tone: 'success' | 'warning' | 'danger' }
> = {
  'well-met': {
    label: 'Well met',
    meaning: 'Definition achieved and % alteration well within the VQO range.',
    tone: 'success',
  },
  met: {
    label: 'Met',
    meaning: 'Definition achieved; % alteration near the boundary or somewhat over the VQO range.',
    tone: 'success',
  },
  inconclusive: {
    label: 'Inconclusive',
    meaning: 'Definition on the class boundary; % alteration may be over the VQO range.',
    tone: 'warning',
  },
  'not-met': {
    label: 'Not met',
    meaning: 'Definition not achieved; % alteration near the boundary or within range.',
    tone: 'danger',
  },
  'clearly-not-met': {
    label: 'Clearly not met',
    meaning: 'Definition not achieved and % alteration over the VQO range.',
    tone: 'danger',
  },
}

/**
 * How far into its range a percentage can go and still be "well within" it.
 * Table 7 does not put a number on "well within" or "near boundary"; this tool
 * calls the top fifth of the objective's Table 2 range "near the boundary",
 * and says so wherever the rating is shown.
 */
export const WELL_WITHIN_SHARE = 0.8

export type PercentStanding = 'well-within' | 'near-boundary' | 'over'

export function percentStanding(percent: number, objectiveId: VisualQualityClassId): PercentStanding {
  const { floor, max } = table2Range(objectiveId)
  if (percent > max) return 'over'
  return percent <= floor + WELL_WITHIN_SHARE * (max - floor) ? 'well-within' : 'near-boundary'
}

export type ViaRating = {
  id: ViaRatingId
  label: string
  meaning: string
  tone: 'success' | 'warning' | 'danger'
  definitionAchieved: boolean
  standing: PercentStanding
  /** The two measures point different ways; 3.5.1 lets the ocular class decide. */
  measuresDisagree: boolean
}

export function finalRating(input: {
  objectiveId: VisualQualityClassId
  ocular: OcularResult
  adjustedPercent: number
}): ViaRating {
  const standing = percentStanding(input.adjustedPercent, input.objectiveId)
  const definitionAchieved = !input.ocular.onBoundary && rank(input.ocular.classId) <= rank(input.objectiveId)
  const id: ViaRatingId = input.ocular.onBoundary
    ? 'inconclusive'
    : definitionAchieved
      ? standing === 'well-within'
        ? 'well-met'
        : 'met'
      : standing === 'over'
        ? 'clearly-not-met'
        : 'not-met'
  const measuresDisagree = input.ocular.onBoundary ? false : definitionAchieved === (standing === 'over')
  return { id, ...VIA_RATINGS[id], definitionAchieved, standing, measuresDisagree }
}

// ---------------------------------------------------------------------------
// The reviewer's record, and the whole assessment

/** Table 3's viewpoint significance on the MOF 2005 five-point scale, stored as printed (`significanceScore` reads it). */
export const VIEWPOINT_SIGNIFICANCE = [
  'Low (1)',
  'Low to Moderate (2)',
  'Moderate (3)',
  'Moderate to High (4)',
  'High (5)',
] as const
export type ViewpointSignificance = (typeof VIEWPOINT_SIGNIFICANCE)[number]

/** One saved view's Table 3 entry (22, 23): facts the reviewer gives per viewpoint, not step 4 judgements. */
export type ViewpointRecord = {
  significance?: ViewpointSignificance
  /** Why the viewpoint was chosen ("high boat traffic"). */
  reason?: string
  /** What viewing from it is like ("sustained focal and side views from watercraft"). */
  experience?: string
  /** How long the proposal stays in view ("sustained", "under 10 seconds"). */
  duration?: string
  /**
   * Handbook 3.2.1's viewpoint type for this view. Step 4 and the reports read the assessment station's view's type,
   * and fall back to the review's own `viewpointType` (recorded before types were kept per view).
   */
  type?: ViewpointTypeId
  /** Whether the viewpoint is an established one (a district's or an inventory's) or added for this assessment. */
  standing?: ViewpointStanding
  /**
   * A post-harvest check's comparison (30): the earlier assessment's viewpoint nearest this one, as that report names
   * it, and whether it shows the same view. The reviewer's, read from the earlier report; never matched by PGMaps.
   */
  earlierViewpoint?: string
  sameAsEarlier?: SameView
}

/** Whether a viewpoint is an established one or one added for this assessment (28, 29 Table 3). */
export const VIEWPOINT_STANDINGS = { established: 'Established', supplemental: 'Supplemental' } as const
export type ViewpointStanding = keyof typeof VIEWPOINT_STANDINGS

/** Whether a viewpoint shows the same view as the earlier assessment's (30's baseline). */
export const SAME_VIEW = {
  yes: 'Yes, the same place and view',
  partly: 'Partly: nearby, or a different direction',
  no: 'No',
} as const
export type SameView = keyof typeof SAME_VIEW

/** A key viewpoint the reviewer chose for the report: a saved view's name, and why. */
export type KeyViewpointRecord = { view: string; reason?: string }

/**
 * What the reviewer says the landform they assessed is, against the visual landscape inventory (`assessmentScope.ts`):
 * the whole unit, a face or sub-landform inside one, parts of several joined, or a landform the inventory does not hold.
 */
export const REVIEWED_EXTENTS = {
  'whole-unit': 'The whole inventory unit',
  'part-of-unit': 'Part of one inventory unit (a face or sub-landform)',
  'several-units': 'Parts of several inventory units, joined',
  'not-from-inventory': 'A landform not read from the inventory',
} as const
export type ReviewedExtent = keyof typeof REVIEWED_EXTENTS

/**
 * Where a sub-landform sits: the landform it is part of, and what divides it from the rest (a draw, a creek). And the
 * reviewed scope (`assessmentScope.ts`): what the landform is against the inventory (`reviewedAs`) and the reviewer's
 * own note on what was assessed (`scopeNote`). A record of review: never a run input.
 */
export type LandformRecord = { parent?: string; divider?: string; reviewedAs?: ReviewedExtent; scopeNote?: string }

export type ViaReview = {
  ocular?: OcularInput
  design?: Partial<Record<DesignElementId, DesignRating | null>>
  roads?: RoadsVisibility | null
  retention?: RetentionLevel | null
  /** Aggregated retention was already netted out of the geometry (3.4.3.3), so it is not counted twice. */
  retentionNetted?: boolean
  /**
   * 3.2.1 for the assessment as a whole: what was recorded before each view kept its own type
   * (`ViewpointRecord.type`), and the type of a road assessed with no view of interest stood at.
   */
  viewpointType?: ViewpointTypeId | null
  /** 3.5.2 — landscape character, constraints, design strategies. */
  rationale?: string
  /**
   * The planning note's Visuals paragraph as the reviewer signed it. Drafted
   * from the run (`visualsNarrative.ts`); once written here the reviewer's text
   * is kept and the draft only offered beside it.
   */
  visualsNote?: string
  /**
   * The visual measures for the Site Plan and Logging Plan as the reviewer
   * signed them, one per line. Drafted by `visualMeasures.ts`; kept once written.
   */
  visualMeasures?: string
  /** Before or after field layout; absent reads as pre-layout (`layoutStageOf`, `fieldChecklist.ts`). */
  layoutStage?: LayoutStage | null
  /** What the layout crew found, answered back from the field brief (`fieldChecklist.ts`). */
  fieldChecklist?: FieldChecklist
  /** Table 3 per saved view, by the view's name (step 2's Saved views). */
  viewpointRecords?: Record<string, ViewpointRecord>
  /**
   * Values of the VIA report the reviewer changed by hand in its draft (`viaReport/edits.ts`), by the value's key:
   * its part and its place in the part. Printed as the reviewer's, in place of what the part filled.
   */
  reportEdits?: Record<string, string>
  /**
   * The key viewpoints the reviewer chose for the VIA report, overriding the run's (`chooseKeyViewpoints`): per block,
   * by block name, and for the blocks as a group.
   */
  keyViewpoints?: { blocks?: Record<string, KeyViewpointRecord>; group?: KeyViewpointRecord | null }
  /** Sub-landforms by landform name: what each is part of and where it is divided (step 1). */
  landformRecords?: Record<string, LandformRecord>
  /**
   * Step 4 per group of views of interest, by the id of the view leading the group (`viewGroups.ts`): the ocular
   * class, the design adjustments and the rationale made from that group's perspective. Assessing from a view reads
   * and writes its group's record (`reviewAtStation`, `routeStep4Patch`); a road, or a place that is not a view of
   * interest, keeps them at the top of the review, as before groups.
   */
  stations?: Record<string, StationJudgement>
  /**
   * The route card (`src/lib/forestry/routeCard/`): the preset, and per block what the reviewer entered for rows no
   * public layer answers, their own Other Considerations paragraphs and the figures those ask for. A record of review.
   */
  routeCard?: RouteCardReview
  /**
   * The legal check of the visual quality objective (`legalCheck.ts`, scope `view`): the releases, the date and the
   * reviewer's answers. The run's perspective figure reaches it as a measurement, never written here. A record of
   * review: never a run input.
   */
  legal?: ReviewCase
}

/** The fields step 4 records: kept per group of views (`ViaReview.stations`) or, on a road, at the top. */
export const STEP4_KEYS = ['ocular', 'design', 'roads', 'retention', 'retentionNetted', 'rationale'] as const
export type StationJudgement = Pick<ViaReview, (typeof STEP4_KEYS)[number]>

const isStep4Key = (key: string): key is (typeof STEP4_KEYS)[number] => (STEP4_KEYS as readonly string[]).includes(key)

/**
 * The review as step 4 reads it when assessing from a group of views: its own record's judgements in place of the
 * top-level ones (none yet: nothing recorded). With no group, the review as it is.
 */
export function reviewAtStation(review: ViaReview | null | undefined, stationId: string | null): ViaReview {
  if (!stationId) return review ?? {}
  const rest = Object.fromEntries(Object.entries(review ?? {}).filter(([key]) => !isStep4Key(key))) as ViaReview
  return { ...rest, ...(review?.stations?.[stationId] ?? {}) }
}

/** A patch from step 4, sent to the group's record when assessing from one; other fields go to the review as given. */
export function routeStep4Patch(
  review: ViaReview | null | undefined,
  stationId: string | null,
  patch: Partial<ViaReview>,
): Partial<ViaReview> {
  if (!stationId) return patch
  const own = Object.fromEntries(Object.entries(patch).filter(([key]) => isStep4Key(key))) as StationJudgement
  if (!Object.keys(own).length) return patch
  const rest = Object.fromEntries(Object.entries(patch).filter(([key]) => !isStep4Key(key))) as Partial<ViaReview>
  return {
    ...rest,
    stations: { ...review?.stations, [stationId]: { ...review?.stations?.[stationId], ...own } },
  }
}

/** Whether a step 4 record holds anything the reviewer gave: a term, a rating, a level or the rationale. */
export function hasStep4(judgement: StationJudgement | null | undefined): boolean {
  if (!judgement) return false
  return (
    !!(judgement.ocular?.visibleness || judgement.ocular?.scale || judgement.ocular?.shape) ||
    Object.values(judgement.design ?? {}).some((value) => value !== null && value !== undefined) ||
    judgement.roads != null ||
    !!judgement.retention ||
    !!judgement.rationale?.trim()
  )
}

/** The top-level step 4 fields, as recorded before groups (or on a road). */
export function topLevelStep4(review: ViaReview | null | undefined): StationJudgement {
  return Object.fromEntries(STEP4_KEYS.flatMap((key) => (review?.[key] !== undefined ? [[key, review[key]]] : [])))
}

/** Moves a group's step 4 record to the view that now leads it; null when there was none or the target has one. */
export function movedStation(
  review: ViaReview | null | undefined,
  from: string,
  to: string,
): Partial<ViaReview> | null {
  const record = review?.stations?.[from]
  if (!record || from === to || review?.stations?.[to]) return null
  const stations = { ...review!.stations }
  delete stations[from]
  stations[to] = record
  return { stations }
}

/**
 * A view's 3.2.1 type: its own record's, else, at the assessment station, the review's whole-assessment type (recorded
 * before each view kept one, or for a road assessed with no view of interest stood at).
 */
export function viewpointTypeOf(
  review: ViaReview | null | undefined,
  viewName: string | null,
  atAssessmentStation: boolean,
): ViewpointTypeId | null {
  const own = viewName ? review?.viewpointRecords?.[viewName]?.type : undefined
  return own ?? (atAssessmentStation ? (review?.viewpointType ?? null) : null)
}

export type DesignSuggestion = {
  rating: DesignRating
  basis: string
  /** The distance measured, for the distance element: to the centre of the visible proposal (FS1252 Table 2 row 4). */
  distance?: { meters: number; band: string }
}

/** What the modelled distance is measured between, as the FS1252 appendix states it. */
export const MODELLED_DISTANCE_MEASURED_TO = 'the centre of the visible proposal, from the assessment station'

/**
 * The design elements a run can measure rather than judge. Distance is a
 * measurement in Table 3, taken to the centre of the visible proposal from the
 * assessment station. Number, size and spacing is a judgement except in the
 * one-or-two-openings case, which Table 3 rates Moderate outright.
 */
/** Distance from the assessment station to the centre of what is visible of the proposal. */
export function alterationDistanceMeters(result: AnalysisResult | null): number | null {
  if (!result) return null
  const station = result.stations[result.assessmentStationIndex]
  const centre = visibleProposalCentre(result)
  return station && centre ? haversineMeters(station, centre) : null
}

/**
 * Handbook 3.0: the criteria "have not been calibrated to assess foreground
 * views of alterations generally less than 1 km from the viewpoint", and such
 * views need additional interpretation — advice from the district office.
 */
export const FOREGROUND_LIMIT_METERS = 1000

export function measuredDesignRatings(
  result: AnalysisResult | null,
): Partial<Record<DesignElementId, DesignSuggestion>> {
  if (!result) return {}
  const out: Partial<Record<DesignElementId, DesignSuggestion>> = {}
  const distance = alterationDistanceMeters(result)
  if (distance !== null) {
    const score = designDistanceScore(distance)
    if (score)
      out.distance = {
        rating: score.score,
        basis: `${(distance / 1000).toFixed(1)} km to the visible proposal (${score.band})`,
        distance: { meters: distance, band: score.band },
      }
  }
  const openings = result.targets.filter(
    (target) => (target.role === 'block' || target.role === 'harvested') && target.visibleAreaMeters > 0,
  ).length
  if (openings > 0 && openings <= 2) {
    out['number-size-spacing'] = { rating: 0, basis: `${openings} visible opening${openings === 1 ? '' : 's'}` }
  }
  return out
}

export type ViaAssessment = {
  objective: VisualQualityClass
  /** X, or null until a run with a delineated landform gives one. Includes visible partial cuts' Table 6 figures. */
  initialPercent: number | null
  /** X's part measured as cleared ground, before any partial cut is added. */
  clearedPercent: number | null
  partialCuts: PartialCutEntry[]
  /** Table 5 read from the blocks' recorded retention, used when the reviewer has not chosen a level. */
  retentionMeasured: { percent: number; level: RetentionLevel } | null
  initialClass: VisualQualityClass | null
  /** The run flagged its numerical figures as provisional. */
  numericalProvisional: boolean
  ocular: OcularResult | null
  /** Each element's rating as used: the reviewer's, else a measured one. */
  design: Record<DesignElementId, { rating: DesignRating | null; measured: DesignSuggestion | null }>
  designTotal: number | null
  roads: RoadsVisibility | null
  retentionFactor: 0 | -1 | -2 | null
  /** Y, once every factor is in. */
  y: number | null
  adjusted: { percent: number; classId: VisualQualityClassId | null } | null
  rating: ViaRating | null
  rationaleWritten: boolean
  /** The visible proposal sits under 1 km away, where the handbook's criteria are not calibrated. */
  foreground: boolean
  /** The reviewer has recorded something in step 4, whether or not a run exists to rate it against. */
  reviewStarted: boolean
  /** What is still needed before a final rating, in handbook order. */
  missing: string[]
}

export function assessVia(input: {
  objectiveId: VisualQualityClassId
  result: AnalysisResult | null
  review: ViaReview | null | undefined
  /** The proposed blocks' cutting systems; absent means every block is a clearcut. */
  blocks?: ReadonlyArray<BlockHarvest>
}): ViaAssessment {
  const review = input.review ?? {}
  const objective = visualQualityClass(input.objectiveId)
  const numericalReady = !!input.result?.quality?.numericalReady
  const clearedPercent = numericalReady ? initialAlterationPercent(runFigures(input.result).perspective) : null
  const blocks = input.blocks ?? []
  const partialCuts = partialCutEntries(blocks, input.result)
  const partialsMissing = partialCuts.some((cut) => cut.visible && cut.equivalentPercent === null)
  const initialPercent =
    clearedPercent !== null && !partialsMissing
      ? clearedPercent + partialCuts.reduce((sum, cut) => sum + (cut.visible ? (cut.equivalentPercent ?? 0) : 0), 0)
      : null
  const retentionMeasured = measuredRetention(
    blocks,
    (id) => input.result?.targets.find((t) => t.targetId === id)?.areaMeters ?? null,
  )
  const ocular = ocularClass(review.ocular)

  const measured = measuredDesignRatings(input.result)
  const design = Object.fromEntries(
    DESIGN_ELEMENTS.map((element) => {
      const own = review.design?.[element.id]
      const suggestion = measured[element.id] ?? null
      return [element.id, { rating: own ?? suggestion?.rating ?? null, measured: suggestion }]
    }),
  ) as ViaAssessment['design']
  const ratings = DESIGN_ELEMENTS.map((element) => design[element.id].rating)
  const designTotal = ratings.every((value) => value !== null)
    ? ratings.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null
  const roads = review.roads ?? null
  const retentionLevel = review.retention ?? retentionMeasured?.level ?? null
  const retentionFactor =
    review.retentionNetted === true || input.result?.inputSnapshot?.masks?.some((m) => m.kind === 'retained')
      ? 0
      : retentionLevel
        ? (RETENTION_LEVELS.find((level) => level.id === retentionLevel)?.factor ?? null)
        : null
  const y =
    designTotal !== null && roads !== null && retentionFactor !== null ? designTotal + roads + retentionFactor : null
  const adjustedValue = initialPercent !== null && y !== null ? adjustedPercent(initialPercent, y) : null
  const adjusted =
    adjustedValue !== null ? { percent: adjustedValue, classId: table2Class(adjustedValue)?.id ?? null } : null
  const rating =
    ocular && adjusted
      ? finalRating({ objectiveId: input.objectiveId, ocular, adjustedPercent: adjusted.percent })
      : null

  const missing: string[] = []
  if (!input.result) missing.push('Run the simulation')
  else if (!numericalReady) missing.push('Resolve the run’s provisional warnings')
  if (partialsMissing) missing.push('Enter each visible partial cut’s volume removed and residual height')
  if (!ocular) missing.push('Describe the alteration by eye')
  if (designTotal === null) missing.push('Rate every design element')
  if (roads === null) missing.push('Rate road visibility')
  if (retentionFactor === null) missing.push('Rate tree retention')
  const rationaleWritten = !!review.rationale?.trim()
  const distance = alterationDistanceMeters(input.result)
  if (rating && !rationaleWritten) missing.push('Write the rationale')

  return {
    objective,
    initialPercent,
    clearedPercent,
    partialCuts,
    retentionMeasured,
    initialClass: initialPercent !== null ? table2Class(initialPercent) : null,
    numericalProvisional: !!input.result && !numericalReady,
    ocular,
    design,
    designTotal,
    roads,
    retentionFactor,
    y,
    adjusted,
    rating,
    rationaleWritten,
    foreground: distance !== null && distance < FOREGROUND_LIMIT_METERS,
    reviewStarted:
      !!(review.ocular?.visibleness || review.ocular?.scale || review.ocular?.shape) ||
      Object.values(review.design ?? {}).some((value) => value !== null && value !== undefined) ||
      review.roads != null ||
      !!review.retention,
    missing,
  }
}

/**
 * A group's step 4 read on one of its captured views rather than on the run: X is the view's own sightline figure
 * (`capturedSightline`: the run's perspective alteration at its station when it was captured, null when the
 * run was provisional then or the save predates the readiness record) and the measured distance its own. What only a run gives is left to the reviewer: no number-size-spacing suggestion, no
 * partial cut's Table 6 figure (a view that sees one gives no adjusted figure), and retention from the review alone.
 */
export function assessAtCapture(input: {
  objectiveId: VisualQualityClassId
  review: StationJudgement | null | undefined
  xPercent: number | null
  distanceMeters: number | null
  /** The view sees a partial cut, whose Table 6 figure only the run adds to X. */
  seesPartialCut?: boolean
}): Pick<
  ViaAssessment,
  'ocular' | 'design' | 'designTotal' | 'roads' | 'retentionFactor' | 'y' | 'adjusted' | 'rating'
> {
  const review = input.review ?? {}
  const ocular = ocularClass(review.ocular)
  const distance = designDistanceScore(input.distanceMeters)
  const design = Object.fromEntries(
    DESIGN_ELEMENTS.map((element) => {
      const suggestion: DesignSuggestion | null =
        element.id === 'distance' && distance
          ? {
              rating: distance.score,
              basis: `${((input.distanceMeters ?? 0) / 1000).toFixed(1)} km (${distance.band})`,
            }
          : null
      return [element.id, { rating: review.design?.[element.id] ?? suggestion?.rating ?? null, measured: suggestion }]
    }),
  ) as ViaAssessment['design']
  const ratings = DESIGN_ELEMENTS.map((element) => design[element.id].rating)
  const designTotal = ratings.every((value) => value !== null)
    ? ratings.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null
  const roads = review.roads ?? null
  const retentionFactor =
    review.retentionNetted === true
      ? 0
      : review.retention
        ? (RETENTION_LEVELS.find((level) => level.id === review.retention)?.factor ?? null)
        : null
  const y =
    designTotal !== null && roads !== null && retentionFactor !== null ? designTotal + roads + retentionFactor : null
  const x = input.seesPartialCut ? null : input.xPercent
  const adjustedValue = x !== null && y !== null ? adjustedPercent(x, y) : null
  const adjusted =
    adjustedValue !== null ? { percent: adjustedValue, classId: table2Class(adjustedValue)?.id ?? null } : null
  const rating =
    ocular && adjusted
      ? finalRating({ objectiveId: input.objectiveId, ocular, adjustedPercent: adjusted.percent })
      : null
  return { ocular, design, designTotal, roads, retentionFactor, y, adjusted, rating }
}

// ---------------------------------------------------------------------------
// Scene storage and the FS1252 hand-off

const VISIBLENESS_IDS = new Set(VISIBLENESS_TERMS.map((term) => term.id))
const SCALE_IDS = new Set(SCALE_TERMS.map((term) => term.id))
const SHAPE_IDS = new Set(SHAPE_TERMS.map((term) => term.id))
const RETENTION_IDS = new Set(RETENTION_LEVELS.map((level) => level.id))

function member<T extends string>(set: Set<T>, value: unknown): T | null {
  return typeof value === 'string' && set.has(value as T) ? (value as T) : null
}

const SIGNIFICANCE_SET = new Set<string>(VIEWPOINT_SIGNIFICANCE)
const text = (value: unknown, max = 2000) =>
  typeof value === 'string' && value.trim() ? value.slice(0, max) : undefined
/** A record keyed by name, each entry parsed by `entry`; empty entries and names are dropped, at most 200 kept. */
function namedRecords<T extends object>(
  raw: unknown,
  entry: (value: Record<string, unknown>) => T,
): Record<string, T> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, T> = {}
  for (const [name, value] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
    if (!name.trim() || !value || typeof value !== 'object') continue
    const parsed = entry(value as Record<string, unknown>)
    if (Object.keys(parsed).length) out[name.slice(0, 200)] = parsed
  }
  return Object.keys(out).length ? out : undefined
}
const strip = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T
function parseViewpointRecord(value: Record<string, unknown>): ViewpointRecord {
  return strip({
    significance:
      typeof value.significance === 'string' && SIGNIFICANCE_SET.has(value.significance)
        ? (value.significance as ViewpointSignificance)
        : undefined,
    reason: text(value.reason),
    experience: text(value.experience),
    duration: text(value.duration, 200),
    type:
      typeof value.type === 'number' && [1, 2, 3, 4, 5].includes(value.type)
        ? (value.type as ViewpointTypeId)
        : undefined,
    standing:
      typeof value.standing === 'string' && value.standing in VIEWPOINT_STANDINGS
        ? (value.standing as ViewpointStanding)
        : undefined,
    earlierViewpoint: text(value.earlierViewpoint, 200),
    sameAsEarlier:
      typeof value.sameAsEarlier === 'string' && value.sameAsEarlier in SAME_VIEW
        ? (value.sameAsEarlier as SameView)
        : undefined,
  })
}
function parseKeyViewpoint(value: unknown): KeyViewpointRecord | undefined {
  if (!value || typeof value !== 'object') return undefined
  const view = text((value as Record<string, unknown>).view, 200)
  return view ? strip({ view, reason: text((value as Record<string, unknown>).reason) }) : undefined
}
function parseKeyViewpoints(raw: unknown): ViaReview['keyViewpoints'] {
  if (!raw || typeof raw !== 'object') return undefined
  const value = raw as Record<string, unknown>
  const blocks = namedRecords(value.blocks, (entry) => parseKeyViewpoint(entry) ?? {}) as
    | Record<string, KeyViewpointRecord>
    | undefined
  const group = parseKeyViewpoint(value.group)
  return blocks || group ? strip({ blocks, group }) : undefined
}

/** A review read back from storage or an imported scene; anything unrecognised is dropped. */
export function parseViaReview(raw: unknown): ViaReview | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const value = raw as Record<string, unknown>
  const ocularRaw = (value.ocular && typeof value.ocular === 'object' ? value.ocular : {}) as Record<string, unknown>
  const designRaw = (value.design && typeof value.design === 'object' ? value.design : {}) as Record<string, unknown>
  const design: ViaReview['design'] = {}
  for (const element of DESIGN_ELEMENTS) {
    const rating = designRaw[element.id]
    if (rating === -1 || rating === 0 || rating === 1) design[element.id] = rating
  }
  const roads = value.roads
  const viewpointType = value.viewpointType
  const layoutStage = parseLayoutStage(value.layoutStage)
  const fieldChecklist = parseFieldChecklist(value.fieldChecklist)
  const viewpointRecords = namedRecords(value.viewpointRecords, parseViewpointRecord)
  const keyViewpoints = parseKeyViewpoints(value.keyViewpoints)
  const reportEdits = parseReportEdits(value.reportEdits)
  const landformRecords = namedRecords(value.landformRecords, (entry) =>
    strip<LandformRecord>({
      parent: text(entry.parent, 200),
      divider: text(entry.divider),
      reviewedAs:
        typeof entry.reviewedAs === 'string' && Object.prototype.hasOwnProperty.call(REVIEWED_EXTENTS, entry.reviewedAs)
          ? (entry.reviewedAs as ReviewedExtent)
          : undefined,
      scopeNote: text(entry.scopeNote, 4000),
    }),
  )
  // Each group's step 4 is read as a review's own would be, keeping only its step 4 fields.
  const routeCard = parseRouteCardReview(value.routeCard)
  const legal = parseReviewCase(value.legal)
  const stations = namedRecords(value.stations, (entry) => {
    const read = parseViaReview(entry)
    return read ? topLevelStep4(read) : {}
  })
  return {
    ocular: {
      visibleness: member(VISIBLENESS_IDS, ocularRaw.visibleness),
      scale: member(SCALE_IDS, ocularRaw.scale),
      shape: member(SHAPE_IDS, ocularRaw.shape),
      onBoundary: ocularRaw.onBoundary === true,
    },
    design,
    roads: roads === 0 || roads === 1 || roads === 2 || roads === 3 ? roads : null,
    retention: member(RETENTION_IDS, value.retention),
    retentionNetted: value.retentionNetted === true,
    viewpointType:
      typeof viewpointType === 'number' && [1, 2, 3, 4, 5].includes(viewpointType)
        ? (viewpointType as ViewpointTypeId)
        : null,
    rationale: typeof value.rationale === 'string' ? value.rationale.slice(0, 4000) : '',
    visualsNote: typeof value.visualsNote === 'string' ? value.visualsNote.slice(0, 4000) : '',
    ...(typeof value.visualMeasures === 'string' && value.visualMeasures
      ? { visualMeasures: value.visualMeasures.slice(0, 4000) }
      : {}),
    // Only when recorded, so a review saved before them reads back unchanged.
    ...(layoutStage ? { layoutStage } : {}),
    ...(fieldChecklist ? { fieldChecklist } : {}),
    ...(viewpointRecords ? { viewpointRecords } : {}),
    ...(keyViewpoints ? { keyViewpoints } : {}),
    ...(reportEdits ? { reportEdits } : {}),
    ...(landformRecords ? { landformRecords } : {}),
    ...(stations ? { stations } : {}),
    ...(routeCard ? { routeCard } : {}),
    ...(legal ? { legal } : {}),
  }
}

/**
 * The FS1252 (2008) form has five design rows — it predates number, size and
 * spacing — so that element stays on the VIA record and out of the PDF's rows.
 * Each row says whose it is: the reviewer's step 4 entry, or the model's
 * suggestion standing in for one (only distance is ever measured), and a
 * modelled distance carries what it was measured to, so the form never marks a
 * measurement as an observation.
 */
export function fs1252ReviewFromVia(assessment: ViaAssessment, review: ViaReview | null | undefined): FormReview {
  const order: DesignElementId[] = ['force-lines', 'natural-character', 'edge-treatment', 'distance', 'position']
  const retention = review?.retention
    ? (RETENTION_LEVELS.find((level) => level.id === review.retention)?.factor ?? null)
    : null
  const sourceOf = (id: DesignElementId): DesignSource | null =>
    review?.design?.[id] != null ? 'reviewer' : assessment.design[id].rating !== null ? 'modelled' : null
  const measured = assessment.design.distance.measured?.distance
  return {
    design: order.map((id) => assessment.design[id].rating),
    designSource: order.map(sourceOf),
    modelledDistance: measured
      ? { km: measured.meters / 1000, band: measured.band, measuredTo: MODELLED_DISTANCE_MEASURED_TO }
      : null,
    roads: assessment.roads,
    // FS1252 needs a Table 5 row even when netting makes it irrelevant.
    retention: review?.retentionNetted ? (retention ?? 0) : retention,
    retentionAlreadyNetted: review?.retentionNetted === true,
    notes: review?.rationale?.trim() || undefined,
  }
}
