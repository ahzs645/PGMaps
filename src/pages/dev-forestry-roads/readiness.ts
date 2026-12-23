/**
 * The readiness list: the checks a designer is responsible for before a road leaves the workspace.
 * Pure and derived, with no DOM or network access. It never edits the design.
 *
 * Every row is one check with one of three states. `met` means the check was made and nothing is
 * outstanding. `attention` means it was made and something is: a limit is broken (`limit`) or an
 * input is still to do (`todo`). `not-assessed` means the workspace could not make the check, because
 * a limit was not entered, a result is missing or out of date, or the subject is outside what it
 * models. A check that was not made never reads as met.
 *
 * Two things make a rule unable to judge, and each rule tests for both before it can read met: the
 * calculation it reads is absent (`calculated` is false when the analysis has no stations), or its
 * own input is empty (no streams, no limit, no culvert). `readiness.test.ts` holds one case per rule.
 *
 * None of this certifies a road standard: the limits are the project's own inputs.
 */
import { drainageSites, heldDrainageAllowance } from './foundRoadSearch'
import { labelStation, withStationing } from './roadStationing'
import { calculatedAlignment, hasCompleteCoverage } from './analysisResult'
import { MAX_CONNECTOR_SITE_TERRAIN_RESOLUTION_M } from './connectorCheckOptions'
import { CONSTRAINT_LABELS, resolveConstraint } from './constraints'
import { assessCostReadiness, type CostReadinessAssessment } from './costReadiness'
import { projectCurrency } from './costPlaces/projectLocation'
import { buildCrossingRegister, type CrossingRegister } from './crossingRegister'
import { buildCulvertSchedule } from './culverts/culvertSchedule'
import { culvertChannels } from './culverts/culvertChannels'
import { crossDrainSpacingGuidance, switchbackChainages, type CrossDrainStretch } from './culverts/crossDrainSpacing'
import { CROSS_DRAIN_PLACEMENT, CROSS_DRAIN_SPACING } from './culverts/engineeringManual'
import { curvePoints } from './profileAnnotations'
import {
  CROSSING_APPROACH_TANGENT_M,
  CROSSING_SKEW_SCREEN_DEG,
  crossingGeometry,
  crossingNeedsReview,
  riparianStretches,
} from './streamCrossingReview'
import { gradeRule, gradeRuleText, gradeSpanOf, reviewGrades, type DesignStandards } from './designStandards'
import type { DrainageEvidence } from './drainageEvidence'
import { DITCH_DETAIL_CELL_M } from './hydrology'
import { designProfileAt, horizontalCurveSummary, verticalCurveSummary } from './engine'
import { evaluateCurveCriteria } from './roadCriteria'
import { materialPlanMissing } from './engineeringTypes'
import { invalidInputMessages, type EngineeringInputList } from './inputErrors'
import { reviewRoadSight } from './sightDistance'
import { STREAM_STATUS_LABELS } from './streamClass'
import { reviewTurnoutSight, TURNOUT_MAX_SPACING_M } from './turnoutSight'
import type { SweptPathResult } from './sweptPath'
import { reviewRoadHaul, type RoadHaulReview } from './haulReview'
import { DEFAULT_TEMPLATE, terrainFromMetadata } from './terrain'
import {
  GROUND_LAYER_NAMES,
  effectiveGround,
  groundChoiceText,
  groundShares,
  groundStretches,
  readingOrder,
  regionalCellM,
} from './groundLayers'
import { terrainResolution } from './tinGround'
import { isContourTerrain } from './contourTerrain'
import type {
  Alignment,
  ContextFeature,
  RoadAnalysis,
  RoadProject,
  RoadSettings,
  RoadTemplate,
  TerrainMetadata,
} from './types'
import { readMinimumElevations, type VerticalCurveInfo } from './verticalStandards'
import { bestSlopeSheetCheck, SLOPE_SHEET_CHECK, slopeSheets, type SlopeSheetCheck } from './slopeSheetCheck'
import { ICESAT2_CHECK, icesat2Measured, type Icesat2CheckResult } from './canopy/icesat2Check'
import { footprintReach } from './footprintEncroachment'

export type ReadinessState = 'met' | 'attention' | 'not-assessed'
export type ReadinessGroup = 'inputs' | 'terrain' | 'alignment' | 'earthwork' | 'water' | 'cost'
/** Where a row's action leads. The interface maps each to the place the check is cleared. */
export type ReadinessTarget =
  | 'terrain'
  | 'station'
  | 'standards'
  | 'profile'
  | 'curves'
  | 'vehicle'
  | 'vertical-standards'
  | 'template'
  | 'templates'
  | 'materials'
  | 'haul'
  | 'rates'
  | 'culverts'
  | 'streams'
  | 'drainage'
  | 'constraints'
  | 'haul-destination'
  | 'cross-drain-guide'
  /** Widen a contour terrain to every road with the regional DEM (`fillBeyondContours`). */
  | 'regional-fill'
  /** Read more of the own large GeoTIFF the terrain was read from (`ownDem.ts`). */
  | 'own-dem'

export interface ReadinessRow {
  id: string
  group: ReadinessGroup
  /** The check as a statement a designer signs: "Grade within the standard". */
  check: string
  state: ReadinessState
  /** On a row that needs attention: a limit is broken, or an input is still to do. */
  severity?: 'limit' | 'todo'
  /** What was found, stated as a result: "Grade exceeds the standard in 2 places". */
  result: string
  /** The measured value the result rests on. */
  measured?: string
  /** The limit or rule it was judged on. */
  judgedOn?: string
  action?: { label: string; target: ReadinessTarget; chainage?: number }
}

export const READINESS_GROUP_LABELS: Record<ReadinessGroup, string> = {
  // Shown only while an input cannot be calculated; it leads because it qualifies every row after it.
  inputs: 'Inputs',
  terrain: 'Terrain',
  alignment: 'Alignment',
  earthwork: 'Section and earthwork',
  water: 'Water and constraints',
  cost: 'Cost',
}
export const READINESS_STATE_LABELS: Record<ReadinessState, string> = {
  met: 'Met',
  attention: 'Needs attention',
  'not-assessed': 'Not assessed',
}

/** A balance inside this share of the larger of fill and usable cut, or this volume, counts as balanced. */
export const BALANCE_TOLERANCE_FRACTION = 0.02
export const BALANCE_TOLERANCE_M3 = 10
/** A grade break smaller than this needs no vertical curve to be reported. */
export const MIN_GRADE_BREAK_PERCENT = 0.5

export interface VehicleFit {
  vehicleName: string
  clearanceM: number
  turns: number
  failingTurns: number
  /** Largest wheel-path widening any turn needs, 0 when everything fits. */
  worstWideningM: number
  worstChainage: number | null
  /** Turns that need more steering than the vehicle's lock; 0 when no lock is entered. */
  beyondLockTurns?: number
  steeringLockDeg?: number
}

/** The swept-path result reduced to what the readiness row states. */
export function vehicleFit(result: SweptPathResult): VehicleFit {
  const failing = result.maneuvers.filter((turn) => !turn.fits)
  const worst = failing.reduce<(typeof failing)[number] | null>(
    (best, turn) =>
      !best ||
      Math.max(turn.requiredLeftWideningM, turn.requiredRightWideningM) >
        Math.max(best.requiredLeftWideningM, best.requiredRightWideningM)
        ? turn
        : best,
    null,
  )
  return {
    vehicleName: result.check.vehicle.name,
    clearanceM: result.check.clearanceM,
    turns: result.maneuvers.length,
    failingTurns: failing.length,
    worstWideningM: worst ? Math.max(worst.requiredLeftWideningM, worst.requiredRightWideningM) : 0,
    worstChainage: worst?.worstChainage ?? null,
    ...(result.check.vehicle.steeringLockDeg === undefined
      ? {}
      : {
          beyondLockTurns: new Set(result.maneuvers.filter((turn) => turn.lockExceeded).map((turn) => turn.id)).size,
          steeringLockDeg: result.check.vehicle.steeringLockDeg,
        }),
  }
}

/** The ground the road reads beside its terrain, as the terrain row judges it. */
export interface ReadinessGround {
  /** How the project reads its ground (`groundChoiceText`). */
  text: string
  /** Percent of the road's length whose centreline ground comes from the regional DEM. */
  regionalPercent: number
  /** The regional DEM's cell size there, in metres. */
  regionalCellM: number
}

export interface ReadinessInput {
  settings: RoadSettings
  standards?: DesignStandards
  terrain: Pick<
    TerrainMetadata,
    | 'kind'
    | 'name'
    | 'resolutionM'
    | 'verticalReference'
    | 'fill'
    | 'relief'
    | 'preparation'
    | 'raster'
    | 'ownDem'
    | 'sha256'
  >
  /** How the road reads its ground, when it reads the regional DEM (`groundLayers.ts`). Absent: the terrain alone. */
  ground?: ReadinessGround
  context: readonly ContextFeature[]
  alignment: Alignment
  analysis: RoadAnalysis
  cost: CostReadinessAssessment
  drainage?: { record?: DrainageEvidence; stale: boolean }
  /** Null when no vehicle has been run on this road. */
  vehicle?: VehicleFit | null
  /** Built here when omitted; pass the one already on screen so both agree. */
  register?: CrossingRegister
  /** The haul review of this road (`haulReview.ts`). Absent leaves the junction-turn row out. */
  haul?: RoadHaulReview
  /**
   * The company slope sheet set beside the estimate's ground (`slopeSheetCheck.ts`). Absent when the
   * project has no slope sheet; null when it has one that does not reach this road.
   */
  slopeSheet?: SlopeSheetCheck | null
  /**
   * The terrain against ICESat-2 ground photons (`canopy/icesat2Check.ts`), when one has been run this
   * session on this terrain. Absent leaves the row out.
   */
  icesat2?: Icesat2CheckResult | null
}

const ICESAT2_JUDGED_ON = `The median of terrain − ICESat-2 ground over ${ICESAT2_CHECK.binM} m bins of snow-free passes, flagged past ±${ICESAT2_CHECK.offsetFlagM} m, from ${ICESAT2_CHECK.minBins} bins. A screen of the terrain's datum and source, not of any station: ICESat-2 ground matched airborne LiDAR to 0.05 m (spread 0.3 m) near Prince George, and its heights are on EGM2008, within a few centimetres of CGVD2013 there`

const SLOPE_SHEET_JUDGED_ON = `The sheet's share of ground at ${SLOPE_SHEET_CHECK.steepPercent}% or steeper in a ±${SLOPE_SHEET_CHECK.stripHalfWidthM} m strip, per ${SLOPE_SHEET_CHECK.intervalM} m, within ${SLOPE_SHEET_CHECK.flagPoints} points of the terrain's. The sheet's JPEG classes are area estimates (about 9–12%); it is evidence beside the estimate, never an input to it`
const EPS = 1e-6
const station = (chainage: number) => labelStation(chainage)
const num = (value: number, digits = 0) =>
  value.toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const trim = (value: number, digits = 1) => String(Math.round(value * 10 ** digits) / 10 ** digits)
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
/** "The 1 crossing has", "All 3 crossings have": a met row's subject, whatever the count. */
const every = (count: number, one: string, many: string) => (count === 1 ? `The 1 ${one}` : `All ${count} ${many}`)
const pct = (value: number) => `${Math.abs(value).toFixed(1)}%`
const money = (value: number) => `$${num(value, value % 1 ? 2 : 0)}`

/** Consecutive stations that satisfy `test`, as chainage ranges. */
function ranges<T extends { chainage: number }>(stations: readonly T[], test: (station: T) => boolean) {
  const out: { start: number; end: number; count: number }[] = []
  let open: (typeof out)[number] | null = null
  for (const item of stations) {
    if (!test(item)) {
      open = null
      continue
    }
    if (open) {
      open.end = item.chainage
      open.count++
    } else out.push((open = { start: item.chainage, end: item.chainage, count: 1 }))
  }
  return out
}
const span = (range: { start: number; end: number }) =>
  range.end - range.start < 0.05 ? station(range.start) : `${station(range.start)} to ${station(range.end)}`

const TEMPLATE_KEYS = [
  'leftWidth',
  'rightWidth',
  'crossfallPercent',
  'cutSlope',
  'fillSlope',
  'ditchWidth',
  'ditchDepth',
  'surfaceDepth',
] as const
/** True while the template is exactly the one a new road starts with. */
export function isStartingTemplate(template: RoadTemplate): boolean {
  const extras = Object.entries(template).filter(
    ([key, value]) => !(TEMPLATE_KEYS as readonly string[]).includes(key) && value !== undefined,
  )
  return (
    TEMPLATE_KEYS.every((key) => template[key] === DEFAULT_TEMPLATE[key]) &&
    extras.every(([, value]) => Array.isArray(value) && value.length === 0)
  )
}

/** Where each kind of engineering input is corrected. */
const INPUT_TARGETS: Record<EngineeringInputList, ReadinessTarget> = {
  template: 'template',
  templates: 'templates',
  assignments: 'templates',
  materials: 'materials',
  strata: 'materials',
  sitePreparation: 'materials',
  culverts: 'culverts',
  sites: 'haul',
  fillRequirements: 'haul',
  parameterOverrides: 'templates',
  directionRanges: 'haul',
  sidecastRanges: 'haul',
  haul: 'haul',
}

const COST_FLAG_OWNERS: Record<string, string> = {
  'partial-sections': 'terrain-coverage',
  'placeholder-rates': 'rates',
  'zero-work-rates': 'rates',
  'aggregate-source-evidence': 'rates',
  'unclassified-ground': 'materials',
  'haul-disabled': 'haul',
  'borrow-screening': 'earthwork-balance',
  'infeasible-material-plan': 'haul',
  'unsolved-material-plan': 'haul',
  'unallocated-haul': 'haul',
  'zero-supply-rates': 'haul',
  'zero-haul-rates': 'haul',
  'unassigned-crossings': 'crossing-structures',
  'drainage-inventory': 'crossing-structures',
  'incomplete-crossing-estimate': 'structure-costs',
  'zero-culvert-rates': 'structure-costs',
  'provisional-culvert-rates': 'structure-costs',
  'incomplete-culverts': 'structure-costs',
  'excluded-culverts': 'structure-costs',
  // A standing reminder of what no estimate here covers; the report prints it in full.
  'project-scope': 'none',
}

/**
 * The finished profile at or above every minimum elevation control (a crossing's floor), read on the
 * vertical curves as the engine applies them: a crossing inside a sag is judged on the curve, which
 * runs below the tangents through its PVI. No row when the road has no minimum control, so a road
 * without one reads as before. A level that could not be read is not assessed, never met.
 */
function crossingMinimumRow(
  alignment: Alignment,
  curves: readonly VerticalCurveInfo[] | null,
  length: number,
  noProfile: string,
): ReadinessRow | null {
  const minima = (alignment.verticalControls ?? []).filter((c) => c.bound === 'minimum' && c.elevation !== null)
  if (!minima.length) return null
  const base = {
    id: 'crossing-minimum',
    group: 'alignment' as const,
    check: 'Profile at or above each minimum crossing elevation',
    judgedOn: 'The finished formation, vertical curves included, against each minimum the designer entered',
  }
  if (!curves) return { ...base, state: 'not-assessed', result: noProfile }
  const readings = readMinimumElevations(
    minima,
    curves,
    (s) => {
      try {
        return designProfileAt(alignment, s)
      } catch {
        return null
      }
    },
    length,
  )
  const name = (r: (typeof readings)[number]) =>
    r.control.crossing ? `${r.control.crossing.name} (${station(r.control.chainage)})` : station(r.control.chainage)
  const onCurve = (r: (typeof readings)[number]) =>
    r.curveAt === null ? '' : `, on the vertical curve at ${station(r.curveAt)}`
  const below = readings.filter((r) => r.clearanceM !== null && r.clearanceM < -1e-6)
  if (below.length) {
    const worst = below.reduce((a, b) => (b.clearanceM! < a.clearanceM! ? b : a))
    return {
      ...base,
      state: 'attention',
      severity: 'limit',
      result: `${plural(below.length, 'crossing')} below the minimum elevation`,
      measured: `${name(worst)}: formation ${worst.elevation!.toFixed(2)} m, ${Math.abs(worst.clearanceM!).toFixed(2)} m below the minimum ${worst.control.elevation!.toFixed(2)} m${onCurve(worst)}`,
      action: {
        label: `Go to ${station(worst.control.chainage)}`,
        target: 'profile',
        chainage: worst.control.chainage,
      },
    }
  }
  const unread = readings.filter((r) => r.clearanceM === null)
  if (unread.length)
    return {
      ...base,
      state: 'not-assessed',
      result: `The profile could not be read at ${unread.map(name).join(', ')}`,
    }
  const closest = readings.reduce((a, b) => (b.clearanceM! < a.clearanceM! ? b : a))
  return {
    ...base,
    state: 'met',
    result:
      readings.length === 1
        ? 'The profile clears the minimum crossing elevation'
        : `The profile clears all ${readings.length} minimum crossing elevations`,
    measured: `Least clearance ${closest.clearanceM!.toFixed(2)} m at ${name(closest)}${onCurve(closest)}`,
  }
}

/**
 * Vertical curves and the tangents between them no shorter than the road's minimum lengths
 * (`VerticalStandards.minCurveLengthM`, `minTangentLengthM`). Not assessed until one is entered. The
 * tangents judged are those between two curves: the first and last run to the road's ends.
 */
function verticalLengthsRow(
  alignment: Alignment,
  analysis: Pick<RoadAnalysis, 'verticalChecks'>,
  curves: readonly VerticalCurveInfo[] | null,
  noProfile: string,
): ReadinessRow {
  const standards = alignment.verticalStandards
  const minCurve = standards?.minCurveLengthM ?? null,
    minTangent = standards?.minTangentLengthM ?? null
  const base = {
    id: 'vertical-lengths',
    group: 'alignment' as const,
    check: 'Vertical curves and tangents at least their minimum lengths',
  }
  const judgedOn = `Minimum curve ${minCurve === null ? 'not set' : `${trim(minCurve)} m`}, tangent ${minTangent === null ? 'not set' : `${trim(minTangent)} m`}, measured along the road`
  if (!curves) return { ...base, state: 'not-assessed', result: noProfile }
  const applied = curves.filter((c) => c.valid && c.length > 0).sort((a, b) => a.chainage - b.chainage)
  const shortestCurve = applied.reduce<VerticalCurveInfo | null>((x, c) => (!x || c.length < x.length ? c : x), null)
  let shortestTangent: { start: number; end: number } | null = null
  for (let k = 1; k < applied.length; k++) {
    const t = { start: applied[k - 1].end, end: applied[k].start }
    if (!shortestTangent || t.end - t.start < shortestTangent.end - shortestTangent.start) shortestTangent = t
  }
  const measured =
    [
      shortestCurve ? `Shortest curve ${trim(shortestCurve.length)} m at ${station(shortestCurve.chainage)}` : '',
      shortestTangent
        ? `shortest tangent between curves ${trim(Math.max(0, shortestTangent.end - shortestTangent.start))} m at ${station(shortestTangent.start)}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ') || (applied.length ? undefined : 'No vertical curve is applied')
  if (minCurve === null && minTangent === null)
    return {
      ...base,
      state: 'not-assessed',
      result: 'No minimum curve or tangent length is entered, so lengths are not checked',
      ...(measured ? { measured } : {}),
      judgedOn,
      action: { label: 'Set minimum lengths', target: 'vertical-standards' },
    }
  const failures = (analysis.verticalChecks ?? []).filter(
    (check) => check.kind === 'curve-length' || check.kind === 'tangent',
  )
  if (failures.length) {
    const curvesShort = failures.filter((f) => f.kind === 'curve-length').length,
      tangentsShort = failures.length - curvesShort
    return {
      ...base,
      state: 'attention',
      severity: 'limit',
      result: [
        curvesShort ? `${plural(curvesShort, 'curve')} shorter than ${trim(minCurve ?? 0)} m` : '',
        tangentsShort ? `${plural(tangentsShort, 'tangent')} shorter than ${trim(minTangent ?? 0)} m` : '',
      ]
        .filter(Boolean)
        .join('; '),
      measured: failures[0].message,
      judgedOn,
      action: { label: `Go to ${station(failures[0].chainage)}`, target: 'profile', chainage: failures[0].chainage },
    }
  }
  return {
    ...base,
    state: 'met',
    result: applied.length
      ? `Every ${[minCurve !== null ? 'curve' : '', minTangent !== null ? 'tangent between curves' : ''].filter(Boolean).join(' and ')} is at least its minimum length`
      : 'No vertical curve is applied, so there is no curve or tangent between curves to measure',
    ...(measured ? { measured } : {}),
    judgedOn,
  }
}

export function assessReadiness(input: ReadinessInput): ReadinessRow[] {
  // Rows name stations by the road's own start station and equations, on screen and in print.
  return withStationing(input.alignment.stationing, () => assessReadinessInChainage(input))
}

function assessReadinessInChainage(input: ReadinessInput): ReadinessRow[] {
  const { settings, standards, terrain, context, alignment, analysis, cost } = input
  const rows: ReadinessRow[] = []
  const add = (row: ReadinessRow) => rows.push(row)
  const stations = analysis.stations
  const engineering = alignment.engineering
  const result = analysis.engineering
  const mapped = !!alignment.mappedRoad
  const designed = alignment.vertical.length > 1
  const costFlags = (owner: string) => cost.flags.filter((flag) => COST_FLAG_OWNERS[flag.id] === owner)
  /** False when the analysis produced nothing: every rule that reads it is then not assessed. */
  const calculated = stations.length > 0

  // ---- Inputs --------------------------------------------------------------------------------
  // An input that cannot be calculated is left out of the results, so every row below is judged on
  // its last valid value. The list says so first, and cannot read as clear while it stands.
  const invalid = analysis.invalidInput
  if (invalid) {
    const messages = invalidInputMessages(invalid)
    add({
      id: 'invalid-input',
      group: 'inputs',
      check: 'Every input can be calculated',
      state: 'attention',
      severity: 'limit',
      result: !stations.length
        ? 'Nothing is calculated: an input is invalid'
        : invalid.leftOut === 'all'
          ? 'The results leave out every section and engineering edit since the inputs were last valid'
          : `The results leave out ${plural(messages.length, 'invalid input')}`,
      measured: `${messages.join(' ')}${
        !stations.length
          ? ''
          : invalid.leftOut === 'all'
            ? ' The checks below are judged on the last valid inputs.'
            : ` The checks below use ${messages.length === 1 ? 'its last valid value' : 'their last valid values'}.`
      }`,
      judgedOn: 'Every section and engineering input inside its allowed range',
      action: {
        label: 'Correct the input',
        target: invalid.target ? INPUT_TARGETS[invalid.target.list] : 'template',
      },
    })
  }

  // ---- Terrain -------------------------------------------------------------------------------
  // A RoadEng TIN is as fine as its points: sections read its facets, and the grid is only drawn.
  const resolution = terrainResolution(terrain)
  const resolutionText =
    resolution.kind === 'tin'
      ? `TIN, ${trim(resolution.spacingM, 2)} m median point spacing`
      : `${trim(terrain.resolutionM, 2)} m cells`
  const sourceText = `${terrain.name} · ${resolutionText} · ${terrain.verticalReference || 'no vertical datum'}`
  const siteLimit =
    resolution.kind === 'tin'
      ? `Points ${MAX_CONNECTOR_SITE_TERRAIN_RESOLUTION_M} m apart or closer (median TIN edge), from a survey you have checked`
      : `${MAX_CONNECTOR_SITE_TERRAIN_RESOLUTION_M} m cells or finer, from a survey you have checked`
  if (terrain.kind !== 'demo' && !(Number.isFinite(terrain.resolutionM) && terrain.resolutionM > 0))
    add({
      id: 'terrain-source',
      group: 'terrain',
      check: 'Terrain fit for site quantities',
      state: 'not-assessed',
      result: 'The terrain’s cell size is not recorded',
      measured: terrain.name,
      judgedOn: siteLimit,
      action: { label: 'Terrain', target: 'terrain' },
    })
  else if (terrain.kind === 'demo')
    add({
      id: 'terrain-source',
      group: 'terrain',
      check: 'Terrain fit for site quantities',
      state: 'attention',
      severity: 'limit',
      result: 'Synthetic training terrain: every quantity and location is illustrative',
      measured: sourceText,
      judgedOn: siteLimit,
      action: { label: 'Terrain', target: 'terrain' },
    })
  else if (
    input.ground &&
    input.ground.regionalPercent >= 0.05 &&
    input.ground.regionalCellM > MAX_CONNECTOR_SITE_TERRAIN_RESOLUTION_M + EPS
  )
    add({
      id: 'terrain-source',
      group: 'terrain',
      check: 'Terrain fit for site quantities',
      state: 'attention',
      severity: 'limit',
      result:
        input.ground.regionalPercent >= 99.95
          ? `Terrain is too coarse for earthworks: the road reads the regional DEM (about ${trim(input.ground.regionalCellM, 0)} m cells)`
          : `Terrain is too coarse for earthworks where ${trim(input.ground.regionalPercent, 0)}% of the road reads the regional DEM (about ${trim(input.ground.regionalCellM, 0)} m cells)`,
      measured: `${sourceText} · ${input.ground.text} · the regional DEM's vertical datum is unverified; expect a step where it meets the terrain`,
      judgedOn: siteLimit,
      action: { label: 'Terrain', target: 'terrain' },
    })
  else if (terrain.fill && terrain.fill.resolutionM > MAX_CONNECTOR_SITE_TERRAIN_RESOLUTION_M + EPS)
    add({
      id: 'terrain-source',
      group: 'terrain',
      check: 'Terrain fit for site quantities',
      state: 'attention',
      severity: 'limit',
      result: `Terrain is too coarse for earthworks where ${trim(terrain.fill.sharePercent, 0)}% of its cells come from ${terrain.fill.name} (about ${trim(terrain.fill.resolutionM, 0)} m)`,
      measured: sourceText,
      judgedOn: siteLimit,
      action: { label: 'Terrain', target: 'terrain' },
    })
  else if (terrain.kind === 'regional' || resolution.spacingM > MAX_CONNECTOR_SITE_TERRAIN_RESOLUTION_M + EPS)
    add({
      id: 'terrain-source',
      group: 'terrain',
      check: 'Terrain fit for site quantities',
      state: 'attention',
      severity: 'limit',
      result: `Terrain is too coarse for earthworks: ${resolutionText}`,
      measured: sourceText,
      judgedOn: siteLimit,
      action: { label: 'Terrain', target: 'terrain' },
    })
  else
    add({
      id: 'terrain-source',
      group: 'terrain',
      check: 'Terrain fit for site quantities',
      state: 'met',
      result: `Terrain resolves the road: ${resolutionText}`,
      // A contour surface refined from a hillshade: its cells are fine, its ground between contours an estimate.
      measured: terrain.relief
        ? `${sourceText} · between its contours the ground is an estimate read from ${terrain.relief.name}'s hillshade (${trim(terrain.relief.sharePercent, 0)}% of cells, moved ${trim(terrain.relief.medianChangeM, 2)} m at the median)`
        : sourceText,
      judgedOn: `${siteLimit}. Accuracy is the source's, not checked here`,
    })

  const gaps = ranges(stations, (s) => !s.complete)
  if (!stations.length)
    add({
      id: 'terrain-coverage',
      group: 'terrain',
      check: 'Ground and design known at every section',
      state: 'not-assessed',
      result: 'No sections were calculated',
      measured: analysis.warnings[0],
      action: { label: 'Design', target: 'profile' },
    })
  else if (hasCompleteCoverage(analysis))
    add({
      id: 'terrain-coverage',
      group: 'terrain',
      check: 'Ground and design known at every section',
      state: 'met',
      result: 'Every section is complete',
      measured: `${num(analysis.completeLength)} of ${num(analysis.length)} m · ${plural(stations.length, 'section')}`,
      judgedOn: '100% of the road length',
    })
  else
    add({
      id: 'terrain-coverage',
      group: 'terrain',
      check: 'Ground and design known at every section',
      state: 'attention',
      severity: 'limit',
      result: `${plural(gaps.length, 'gap')} in the sections: quantities and cost leave them out`,
      measured: `${analysis.coveragePercent.toFixed(1)}% covered · ${gaps
        .slice(0, 3)
        .map(span)
        .join(', ')}${gaps.length > 3 ? ` and ${gaps.length - 3} more` : ''}`,
      judgedOn: '100% of the road length',
      // A sheet's contours stop at its frame and its unlabelled ground: where that is why the road
      // has no ground, the regional DEM can fill it, as the import's own fill does.
      action:
        isContourTerrain(terrain.raster) &&
        stations.some((s) => s.groundElevation === null || s.section.some((p) => p.ground === null))
          ? { label: 'Fill from the regional DEM', target: 'regional-fill' }
          : // A window of the person's own large file, still as read: more of the file may reach the road.
            terrain.ownDem && terrain.sha256 === terrain.ownDem.readSha256 && gaps.length
            ? { label: `Read more of ${terrain.ownDem.name}`, target: 'own-dem' }
            : gaps.length
              ? { label: `Go to ${station(gaps[0].start)}`, target: 'station', chainage: gaps[0].start }
              : undefined,
    })

  const sheet = input.slopeSheet
  if (sheet === null)
    add({
      id: 'slope-sheet',
      group: 'terrain',
      check: 'Ground as steep as the slope sheet shows',
      state: 'not-assessed',
      result: 'The slope sheet does not reach this road',
      judgedOn: SLOPE_SHEET_JUDGED_ON,
    })
  else if (sheet) {
    const measured = `${sheet.sheet}: ${trim(sheet.sheetSteepPercent)}% of the strip at ${SLOPE_SHEET_CHECK.steepPercent}%+ against ${trim(sheet.terrainSteepPercent)}% on the terrain, over ${num(sheet.coveredLengthM)} of ${num(sheet.roadLengthM)} m · ${trim(sheet.exactPercent, 0)}% of the sheet's points exact, the rest JPEG estimates`
    const first = sheet.stretches[0]
    add(
      first
        ? {
            id: 'slope-sheet',
            group: 'terrain',
            check: 'Ground as steep as the slope sheet shows',
            state: 'attention',
            severity: 'todo',
            result: `The slope sheet shows more steep ground than the terrain on ${plural(sheet.stretches.length, 'stretch', 'stretches')}: full bench and end haul may be understated (${sheet.stretches
              .slice(0, 3)
              .map(
                (s) =>
                  `${station(s.from)}–${station(s.to)}, ${trim(s.sheetSteepPercent, 0)}% against ${trim(s.terrainSteepPercent, 0)}%`,
              )
              .join('; ')}${sheet.stretches.length > 3 ? ` and ${sheet.stretches.length - 3} more` : ''})`,
            measured,
            judgedOn: SLOPE_SHEET_JUDGED_ON,
            action: { label: `Go to ${station(first.from)}`, target: 'station', chainage: first.from },
          }
        : {
            id: 'slope-sheet',
            group: 'terrain',
            check: 'Ground as steep as the slope sheet shows',
            state: 'met',
            result: 'The terrain shows as much steep ground as the slope sheet',
            measured,
            judgedOn: SLOPE_SHEET_JUDGED_ON,
          },
    )
  }

  const laser = input.icesat2
  if (laser) {
    const all = laser.summary.all
    const measured = icesat2Measured(laser)
    if (!all || all.bins < ICESAT2_CHECK.minBins)
      add({
        id: 'icesat2-ground',
        group: 'terrain',
        check: 'Terrain at the height ICESat-2 measures',
        state: 'not-assessed',
        result: `Too few ICESat-2 ground bins on the terrain (${all?.bins ?? 0}) to judge${laser.unreadPasses.length ? `: SlideRule could not read ${laser.unreadPasses.length} of the ${laser.passesAsked} snow-free passes, so check again later` : ''}`,
        measured,
        judgedOn: ICESAT2_JUDGED_ON,
      })
    else if (Math.abs(all.medianM) > ICESAT2_CHECK.offsetFlagM)
      add({
        id: 'icesat2-ground',
        group: 'terrain',
        check: 'Terrain at the height ICESat-2 measures',
        state: 'attention',
        severity: 'todo',
        result: `The terrain reads ${trim(Math.abs(all.medianM), 1)} m ${all.medianM > 0 ? 'above' : 'below'} ICESat-2 ground: check its vertical datum and source before trusting cut and fill depths`,
        measured,
        judgedOn: ICESAT2_JUDGED_ON,
        action: { label: 'Terrain', target: 'terrain' },
      })
    else
      add({
        id: 'icesat2-ground',
        group: 'terrain',
        check: 'Terrain at the height ICESat-2 measures',
        state: 'met',
        result: `The terrain sits within ${ICESAT2_CHECK.offsetFlagM} m of ICESat-2 ground`,
        measured,
        judgedOn: ICESAT2_JUDGED_ON,
      })
  }

  // ---- Alignment -----------------------------------------------------------------------------
  const rule = gradeRule(settings, standards)
  const limitsText = `${gradeRuleText(rule)} grade · minimum radius ${trim(settings.minRadius)} m`
  add(
    standards?.confirmedOn
      ? {
          id: 'standards',
          group: 'alignment',
          check: 'Design standards confirmed for this job',
          state: 'met',
          result: `Standards confirmed ${standards.confirmedOn}`,
          measured: limitsText,
          judgedOn: standards.source ? `Source: ${standards.source}` : 'Entered by the designer; no source recorded',
        }
      : {
          id: 'standards',
          group: 'alignment',
          check: 'Design standards confirmed for this job',
          state: 'attention',
          severity: 'todo',
          result: 'The limits are the starting values, not this job’s',
          measured: limitsText,
          judgedOn: 'A person confirms the limits once per project',
          action: { label: 'Set standards', target: 'standards' },
        },
  )

  add(
    designed
      ? {
          id: 'profile',
          group: 'alignment',
          check: 'Profile designed',
          state: 'met',
          result: `Profile designed with ${plural(alignment.vertical.length, 'PVI')}`,
        }
      : mapped
        ? {
            id: 'profile',
            group: 'alignment',
            check: 'Profile designed',
            state: 'not-assessed',
            result: 'Mapped road: read as built, with the formation on the ground',
          }
        : {
            id: 'profile',
            group: 'alignment',
            check: 'Profile designed',
            state: 'attention',
            severity: 'todo',
            result: 'No profile: the formation follows the ground',
            judgedOn: 'At least two PVIs (points of vertical intersection)',
            action: { label: 'Design', target: 'profile' },
          },
  )

  const grades = reviewGrades(stations, rule, gradeSpanOf(alignment))
  const signedRanges = (analysis.verticalChecks ?? []).filter(
    (check) => check.kind === 'grade' || check.kind === 'control-grade',
  )
  if (!grades.steepest)
    add({
      id: 'grade',
      group: 'alignment',
      check: 'Grade within the standard',
      state: 'not-assessed',
      result: 'No grades were calculated',
      judgedOn: gradeRuleText(rule),
    })
  else {
    const steep = `Steepest ${pct(grades.steepest.percent)} at ${station(grades.steepest.chainage)}${designed ? '' : ' (ground grade)'}`
    const pitches = grades.pitches.length
      ? ` · ${plural(grades.pitches.length, 'short pitch', 'short pitches')} allowed, longest ${num(Math.max(...grades.pitches.map((run) => run.lengthM)))} m`
      : ''
    const worst = grades.breaches.reduce<(typeof grades.breaches)[number] | null>(
      (best, run) => (!best || Math.abs(run.worstPercent) > Math.abs(best.worstPercent) ? run : best),
      null,
    )
    if (worst)
      add({
        id: 'grade',
        group: 'alignment',
        check: 'Grade within the standard',
        state: 'attention',
        severity: 'limit',
        result: `Grade exceeds the standard in ${plural(grades.breaches.length, 'place')}`,
        measured: `${steep} · ${num(grades.breachLengthM)} m over at ${grades.breaches
          .slice(0, 3)
          .map(span)
          .join(', ')}${grades.breaches.length > 3 ? ` and ${grades.breaches.length - 3} more` : ''}${pitches}`,
        judgedOn: gradeRuleText(rule),
        action: { label: `Go to ${station(worst.worstChainage)}`, target: 'station', chainage: worst.worstChainage },
      })
    else if (signedRanges.length)
      add({
        id: 'grade',
        group: 'alignment',
        check: 'Grade within the standard',
        state: 'attention',
        severity: 'limit',
        result: `Grade is outside ${plural(signedRanges.length, 'station-range limit')}`,
        measured: signedRanges[0].message,
        judgedOn: `${gradeRuleText(rule)}, and the road’s grade ranges and control points`,
        action: {
          label: `Go to ${station(signedRanges[0].chainage)}`,
          target: 'station',
          chainage: signedRanges[0].chainage,
        },
      })
    else
      add({
        id: 'grade',
        group: 'alignment',
        check: 'Grade within the standard',
        state: 'met',
        result: 'Grade is within the standard',
        measured: `${steep}${pitches}`,
        judgedOn: gradeRuleText(rule),
      })
  }

  // The engine refuses a line it cannot read; the curve rows then have nothing to judge.
  const fittedCurves = (() => {
    try {
      return horizontalCurveSummary(alignment)
    } catch {
      return null
    }
  })()
  const curves = fittedCurves ?? []
  const sharp = ranges(stations, (s) => s.flags.some((flag) => /Sharp horizontal PI/i.test(flag)))
  const corners = Math.max(0, alignment.points.length - 2)
  add(
    !calculated
      ? {
          // A sharp corner is a flag on a calculated station: without stations none can be found.
          id: 'curves-fitted',
          group: 'alignment',
          check: 'Every corner fitted with a curve',
          state: 'not-assessed',
          result: 'No sections were calculated, so the corners were not checked',
          judgedOn: 'A curve at every IP (intersection point)',
        }
      : sharp.length
        ? {
            id: 'curves-fitted',
            group: 'alignment',
            check: 'Every corner fitted with a curve',
            state: 'attention',
            severity: 'limit',
            result: `${plural(sharp.length, 'corner has', 'corners have')} no curve`,
            measured: `${plural(curves.length, 'curve')} on ${plural(corners, 'corner')} · sharp at ${sharp
              .slice(0, 3)
              .map((range) => station(range.start))
              .join(', ')}`,
            judgedOn: 'A curve at every IP (intersection point)',
            action: { label: `Go to ${station(sharp[0].start)}`, target: 'curves', chainage: sharp[0].start },
          }
        : {
            id: 'curves-fitted',
            group: 'alignment',
            check: 'Every corner fitted with a curve',
            state: 'met',
            result: corners ? `${every(corners, 'corner has', 'corners have')} a curve` : 'Straight road: no corners',
            measured: corners ? plural(curves.length, 'curve') : undefined,
            judgedOn: 'A curve at every IP (intersection point)',
          },
  )

  const tight = curves.filter((curve) => curve.radius < settings.minRadius - EPS)
  const tightest = curves.reduce<(typeof curves)[number] | null>(
    (best, curve) => (!best || curve.radius < best.radius ? curve : best),
    null,
  )
  if (!fittedCurves)
    add({
      id: 'curve-radius',
      group: 'alignment',
      check: 'Curve radius at or above the minimum',
      state: 'not-assessed',
      result: 'The line could not be calculated',
      judgedOn: `Minimum radius ${trim(settings.minRadius)} m`,
    })
  else if (settings.minRadius <= 0)
    add({
      id: 'curve-radius',
      group: 'alignment',
      check: 'Curve radius at or above the minimum',
      state: 'not-assessed',
      result: 'No minimum radius is entered',
      measured: tightest ? `Tightest ${trim(tightest.radius)} m at ${station(tightest.start)}` : undefined,
      action: { label: 'Set standards', target: 'standards' },
    })
  else if (tight.length && tightest)
    add({
      id: 'curve-radius',
      group: 'alignment',
      check: 'Curve radius at or above the minimum',
      state: 'attention',
      severity: 'limit',
      result: `${tight.length} of ${plural(curves.length, 'curve')} ${tight.length === 1 ? 'is' : 'are'} tighter than ${trim(settings.minRadius)} m`,
      measured: `Tightest ${trim(tightest.radius)} m at ${station(tightest.start)} · below at ${tight
        .slice(0, 4)
        .map((curve) => station(curve.start))
        .join(', ')}${tight.length > 4 ? ` and ${tight.length - 4} more` : ''}`,
      judgedOn: `Minimum radius ${trim(settings.minRadius)} m`,
      action: {
        label: `Go to ${station(tightest.start)}`,
        target: 'curves',
        chainage: (tightest.start + tightest.end) / 2,
      },
    })
  else if (!curves.length && corners > 0)
    // Corners with no curve fitted are the corner row's finding; there is no radius here to pass.
    add({
      id: 'curve-radius',
      group: 'alignment',
      check: 'Curve radius at or above the minimum',
      state: 'not-assessed',
      result: 'No curve is fitted, so there is no radius to judge',
      judgedOn: `Minimum radius ${trim(settings.minRadius)} m`,
    })
  else
    add({
      id: 'curve-radius',
      group: 'alignment',
      check: 'Curve radius at or above the minimum',
      state: 'met',
      result: curves.length ? `Every curve is ${trim(settings.minRadius)} m or wider` : 'Straight road: no curves',
      measured: tightest ? `Tightest ${trim(tightest.radius)} m at ${station(tightest.start)}` : undefined,
      judgedOn: `Minimum radius ${trim(settings.minRadius)} m`,
    })
  const superelevation = fittedCurves ? superelevationRow(alignment, fittedCurves) : null
  if (superelevation) add(superelevation)

  const vehicle = input.vehicle
  if (!vehicle)
    add({
      id: 'vehicle-fit',
      group: 'alignment',
      check: 'Design vehicle stays on the running surface',
      state: 'not-assessed',
      result: standards?.designVehicle
        ? 'The design vehicle has not been run on this road'
        : 'No design vehicle is checked on this road',
      judgedOn: 'Swept path of the design vehicle against the formation width',
      action: { label: 'Check a vehicle', target: 'vehicle' },
    })
  else if (vehicle.failingTurns)
    add({
      id: 'vehicle-fit',
      group: 'alignment',
      check: 'Design vehicle stays on the running surface',
      state: 'attention',
      severity: 'limit',
      result: `The vehicle leaves the running surface at ${vehicle.failingTurns} of ${plural(vehicle.turns, 'turn')}`,
      measured: `${vehicle.vehicleName} · needs up to ${vehicle.worstWideningM.toFixed(2)} m more width${vehicle.worstChainage === null ? '' : ` at ${station(vehicle.worstChainage)}`}`,
      judgedOn: `Wheel paths inside the formation with ${vehicle.clearanceM.toFixed(2)} m clearance`,
      action: { label: 'Open check', target: 'vehicle', chainage: vehicle.worstChainage ?? undefined },
    })
  else if (vehicle.beyondLockTurns)
    add({
      id: 'vehicle-fit',
      group: 'alignment',
      check: 'Design vehicle stays on the running surface',
      state: 'attention',
      severity: 'limit',
      result: `The vehicle cannot steer ${vehicle.beyondLockTurns} of ${plural(vehicle.turns, 'turn')}`,
      measured: `${vehicle.vehicleName} · beyond its ${vehicle.steeringLockDeg}° steering lock`,
      judgedOn: `Steering angle within the vehicle's lock; wheel paths inside the formation with ${vehicle.clearanceM.toFixed(2)} m clearance`,
      action: { label: 'Open check', target: 'vehicle' },
    })
  else
    add({
      id: 'vehicle-fit',
      group: 'alignment',
      check: 'Design vehicle stays on the running surface',
      state: 'met',
      result: vehicle.turns ? `The vehicle fits all ${plural(vehicle.turns, 'turn')}` : 'The vehicle fits: no turns',
      measured: vehicle.vehicleName,
      judgedOn: `Wheel paths inside the formation with ${vehicle.clearanceM.toFixed(2)} m clearance`,
    })

  // Grade breaks from the PVIs themselves, so the row holds when no K limit is entered. A curve
  // counts only where the engine applied it: one that does not fit its tangents, or overlaps its
  // neighbour, is dropped there and leaves the break unrounded.
  const pvis = [...alignment.vertical].sort((a, b) => a.chainage - b.chainage)
  // The engine refuses PVIs it cannot order or read; the rows then have nothing to judge.
  const curveSummary = (() => {
    try {
      return verticalCurveSummary(alignment)
    } catch {
      return null
    }
  })()
  const profileRead = designed && curveSummary !== null
  const noProfile = designed ? 'The profile could not be calculated' : 'No designed profile to check'
  const enteredCurves = new Map((curveSummary ?? []).map((curve) => [curve.pviId, curve]))
  const breaks = pvis.slice(1, -1).flatMap((pvi, i) => {
    const before = pvis[i],
      after = pvis[i + 2]
    const run1 = pvi.chainage - before.chainage,
      run2 = after.chainage - pvi.chainage
    if (run1 <= EPS || run2 <= EPS) return []
    const g1 = ((pvi.elevation - before.elevation) / run1) * 100,
      g2 = ((after.elevation - pvi.elevation) / run2) * 100
    const change = Math.abs(g2 - g1)
    if (change < MIN_GRADE_BREAK_PERCENT) return []
    const curve = enteredCurves.get(pvi.id)
    const applied = !!curve?.valid
    return [
      {
        pvi,
        change,
        applied,
        /** Set when a curve was entered and the engine did not apply it. */
        dropped: curve && !applied ? curve : null,
        k: applied ? pvi.curveLength / change : 0,
      },
    ]
  })
  const unrounded = breaks.filter((item) => !item.applied)
  const droppedBreaks = unrounded.filter((item) => item.dropped)
  const bareBreaks = unrounded.filter((item) => !item.dropped)
  const stationList = <T>(items: readonly T[], text: (item: T) => string, limit = 4) =>
    `${items.slice(0, limit).map(text).join(', ')}${items.length > limit ? ` and ${items.length - limit} more` : ''}`
  const curveRule = `A curve at every PVI where the grade changes by ${MIN_GRADE_BREAK_PERCENT}% or more`
  if (!profileRead)
    add({
      id: 'vertical-curves',
      group: 'alignment',
      check: 'Vertical curve at every grade break',
      state: 'not-assessed',
      result: noProfile,
    })
  else if (unrounded.length) {
    const largest = unrounded.reduce((best, item) => (item.change > best.change ? item : best))
    const first = droppedBreaks[0] ?? largest
    add({
      id: 'vertical-curves',
      group: 'alignment',
      check: 'Vertical curve at every grade break',
      state: 'attention',
      // An entered curve the road does not have is a broken design, not an input still to make.
      severity: droppedBreaks.length ? 'limit' : 'todo',
      result: `${unrounded.length} of ${plural(breaks.length, 'grade break')} ${unrounded.length === 1 ? 'has' : 'have'} no vertical curve${
        droppedBreaks.length
          ? `: ${plural(droppedBreaks.length, 'entered curve does', 'entered curves do')} not fit and ${droppedBreaks.length === 1 ? 'is' : 'are'} not applied`
          : ''
      }`,
      measured: [
        droppedBreaks.length
          ? `Entered curve not applied at ${stationList(
              droppedBreaks,
              (item) =>
                `${station(item.pvi.chainage)} (${trim(item.pvi.curveLength)} m, ${item.dropped!.reason === 'overlap' ? 'overlaps its neighbour' : 'does not fit its tangents'})`,
            )}`
          : '',
        droppedBreaks.length && bareBreaks.length
          ? `no curve entered at ${stationList(bareBreaks, (item) => station(item.pvi.chainage))}`
          : '',
        `${droppedBreaks.length ? 'largest' : 'Largest'} unrounded break ${largest.change.toFixed(1)}% at ${station(largest.pvi.chainage)}`,
      ]
        .filter(Boolean)
        .join(' · '),
      judgedOn: droppedBreaks.length ? `${curveRule}; a curve counts only where it fits and is applied` : curveRule,
      action: { label: `Go to ${station(first.pvi.chainage)}`, target: 'profile', chainage: first.pvi.chainage },
    })
  } else
    add({
      id: 'vertical-curves',
      group: 'alignment',
      check: 'Vertical curve at every grade break',
      state: 'met',
      result: breaks.length
        ? `${every(breaks.length, 'grade break has', 'grade breaks have')} a vertical curve`
        : 'No grade breaks',
      judgedOn: curveRule,
    })

  const vertical = alignment.verticalStandards
  const kEntered =
    !!vertical &&
    (vertical.minSagK !== null ||
      vertical.minCrestK !== null ||
      !!vertical.curvatureRanges?.some((range) => range.minSagK !== null || range.minCrestK !== null))
  // Curve and tangent lengths are a row of their own (`vertical-lengths`).
  const kFailures = (analysis.verticalChecks ?? []).filter((check) => check.kind === 'k')
  // K is quoted for applied curves only: a dropped curve has no K to report.
  const smallestK = breaks
    .filter((item) => item.k > 0)
    .reduce<(typeof breaks)[number] | null>((best, item) => (!best || item.k < best.k ? item : best), null)
  const notApplied = droppedBreaks.length
    ? `${plural(droppedBreaks.length, 'entered curve')} not applied at ${stationList(droppedBreaks, (item) => station(item.pvi.chainage))}`
    : ''
  const kMeasured =
    [
      smallestK
        ? `Smallest K ${smallestK.k.toFixed(1)} at ${station(smallestK.pvi.chainage)}`
        : droppedBreaks.length
          ? 'No vertical curve is applied'
          : '',
      smallestK ? notApplied : '',
    ]
      .filter(Boolean)
      .join(' · ') || undefined
  const kLimit = `Minimum K: sag ${vertical?.minSagK ?? 'not set'}, crest ${vertical?.minCrestK ?? 'not set'}`
  if (!profileRead || !kEntered)
    add({
      id: 'vertical-k',
      group: 'alignment',
      check: 'Vertical curves long enough for sight distance (K)',
      state: 'not-assessed',
      result: profileRead ? 'No minimum K is entered, so curve length is not checked' : noProfile,
      measured: profileRead ? kMeasured : undefined,
      judgedOn: 'K is curve length divided by the grade change in percent',
      action: profileRead ? { label: 'Set minimum K', target: 'vertical-standards' } : undefined,
    })
  else if (kFailures.length)
    add({
      id: 'vertical-k',
      group: 'alignment',
      check: 'Vertical curves long enough for sight distance (K)',
      state: 'attention',
      severity: 'limit',
      result: `${plural(kFailures.length, 'vertical curve check')} failed`,
      measured: kFailures[0].message,
      judgedOn: kLimit,
      action: { label: `Go to ${station(kFailures[0].chainage)}`, target: 'profile', chainage: kFailures[0].chainage },
    })
  else
    add({
      id: 'vertical-k',
      group: 'alignment',
      check: 'Vertical curves long enough for sight distance (K)',
      state: 'met',
      // A dropped curve reaches here only where no minimum applies to its kind of break.
      result: droppedBreaks.length
        ? 'Every applied vertical curve meets the minimum K'
        : 'Every vertical curve meets the minimum K',
      measured: kMeasured,
      judgedOn: kLimit,
    })

  add(verticalLengthsRow(alignment, analysis, profileRead ? curveSummary! : null, noProfile))
  const minimumRow = crossingMinimumRow(
    alignment,
    profileRead ? curveSummary! : null,
    calculated ? analysis.length : Infinity,
    noProfile,
  )
  if (minimumRow) add(minimumRow)

  add(sightDistanceRow(input, calculated))
  const turnouts = mapped ? null : turnoutSightRow(input, calculated)
  if (turnouts) add(turnouts)

  if (input.haul) add(junctionTurnRow(input.haul))

  // ---- Section and earthwork -----------------------------------------------------------------
  const template = alignment.template
  const top = template.leftWidth + template.rightWidth
  const templateText = `${trim(top, 2)} m top · cut ${trim(template.cutSlope, 2)}:1 · fill ${trim(template.fillSlope, 2)}:1 · ditch ${trim(template.ditchWidth, 2)} × ${trim(template.ditchDepth, 2)} m · ${trim(template.surfaceDepth, 2)} m surfacing`
  const standardWidth = standards?.runningSurfaceWidthM ?? null
  if (mapped)
    add({
      id: 'template',
      group: 'earthwork',
      check: 'Cross-section template set for this road',
      state: 'not-assessed',
      result: 'Mapped road: no section is designed',
    })
  else if (standardWidth !== null && Math.abs(top - standardWidth) > 0.005)
    add({
      id: 'template',
      group: 'earthwork',
      check: 'Cross-section template set for this road',
      state: 'attention',
      severity: 'limit',
      result: `Running surface is ${trim(top, 2)} m; the standard is ${trim(standardWidth, 2)} m`,
      measured: templateText,
      judgedOn: `Running-surface width ${trim(standardWidth, 2)} m`,
      action: { label: 'Section', target: 'template' },
    })
  else if (isStartingTemplate(template) && !(standardWidth !== null && standards?.confirmedOn))
    add({
      id: 'template',
      group: 'earthwork',
      check: 'Cross-section template set for this road',
      state: 'attention',
      severity: 'todo',
      result: 'The template is still the starting one',
      measured: templateText,
      judgedOn: 'Widths, slopes, ditch and surfacing chosen for this road',
      action: { label: 'Section', target: 'template' },
    })
  else
    add({
      id: 'template',
      group: 'earthwork',
      check: 'Cross-section template set for this road',
      state: 'met',
      result:
        standardWidth !== null
          ? `Running surface matches the ${trim(standardWidth, 2)} m standard`
          : 'Template edited for this road',
      measured: templateText,
      judgedOn:
        standardWidth !== null
          ? `Running-surface width ${trim(standardWidth, 2)} m`
          : 'Differs from the starting template',
    })

  const unclassified = result
    ? (result.materials.find((material) => material.materialId === '__unclassified')?.bankCutM3 ?? 0)
    : analysis.cutVolumeM3
  // Earthwork exists only between complete sections: with none, zero cut is not "no cut".
  const earthworkKnown = calculated && analysis.completeLength > EPS
  if (analysis.cutVolumeM3 <= EPS)
    add({
      id: 'materials',
      group: 'earthwork',
      check: 'Ground materials entered for the cut',
      state: earthworkKnown ? 'met' : 'not-assessed',
      result: earthworkKnown ? 'No cut to classify' : 'No earthwork was calculated',
    })
  else if (unclassified > EPS)
    add({
      id: 'materials',
      group: 'earthwork',
      check: 'Ground materials entered for the cut',
      state: 'attention',
      severity: 'todo',
      result: `${num(unclassified)} m³ of cut has no material: rock and organics are not told apart`,
      measured: `${num(unclassified)} of ${num(analysis.cutVolumeM3)} bank m³ unclassified · reused at ${trim(settings.shrinkFactor, 2)}`,
      judgedOn: 'A material horizon under every cut',
      action: { label: 'Materials', target: 'materials' },
    })
  else
    add({
      id: 'materials',
      group: 'earthwork',
      check: 'Ground materials entered for the cut',
      state: 'met',
      result: 'All cut has a material',
      measured: `${plural(result?.materials.filter((m) => m.bankCutM3 > EPS).length ?? 0, 'material')} over ${num(analysis.cutVolumeM3)} bank m³`,
      judgedOn: 'A material horizon under every cut',
    })

  const usableCut = result?.usableCutM3 ?? analysis.cutVolumeM3 * settings.shrinkFactor
  const balance = usableCut - analysis.fillVolumeM3
  const tolerance = Math.max(
    BALANCE_TOLERANCE_M3,
    BALANCE_TOLERANCE_FRACTION * Math.max(usableCut, analysis.fillVolumeM3),
  )
  const balanceText = `${num(usableCut)} m³ usable cut − ${num(analysis.fillVolumeM3)} m³ fill = ${balance < 0 ? '−' : '+'}${num(Math.abs(balance))} m³${hasCompleteCoverage(analysis) ? '' : ' (covered sections only)'}`
  const balanceLimit = `Balanced within ${num(tolerance)} m³ (${BALANCE_TOLERANCE_FRACTION * 100}%), or every cubic metre given a source or site`
  const haul = result?.haul
  const sites = (kind: 'borrow' | 'waste') =>
    (engineering?.sites ?? []).filter((site) => site.kind === kind && site.enabled !== false).map((site) => site.name)
  if (analysis.cutVolumeM3 <= EPS && analysis.fillVolumeM3 <= EPS)
    add({
      id: 'earthwork-balance',
      group: 'earthwork',
      check: 'Earthwork balanced, or borrow and waste given a source',
      state: 'not-assessed',
      result: 'No earthwork was calculated',
    })
  else if (haul && materialPlanMissing(haul))
    // No allocation was adopted, so there is no borrow, waste or shortfall to state: the totals
    // are known, where they go is not.
    add(
      haul.optimizationStatus === 'unsolved'
        ? {
            id: 'earthwork-balance',
            group: 'earthwork',
            check: 'Earthwork balanced, or borrow and waste given a source',
            state: 'not-assessed',
            result: 'The material plan was not solved, so borrow and waste have no source or site yet',
            measured: balanceText,
            judgedOn: balanceLimit,
            action: { label: 'Haul', target: 'haul' },
          }
        : {
            id: 'earthwork-balance',
            group: 'earthwork',
            check: 'Earthwork balanced, or borrow and waste given a source',
            state: 'attention',
            severity: 'limit',
            result: 'The material plan is infeasible: the sites, capacities and rules entered cannot meet every demand',
            measured: balanceText,
            judgedOn: balanceLimit,
            action: { label: 'Haul', target: 'haul' },
          },
    )
  else if (haul?.enabled) {
    const open = haul.unallocatedBorrowM3 > EPS || haul.unallocatedWasteM3 > EPS
    const moved = `${num(haul.borrowCompactedM3)} m³ borrow${sites('borrow').length ? ` from ${sites('borrow').join(', ')}` : ''} · ${num(haul.wasteBankM3)} m³ waste${sites('waste').length ? ` to ${sites('waste').join(', ')}` : ''}`
    add(
      open
        ? {
            id: 'earthwork-balance',
            group: 'earthwork',
            check: 'Earthwork balanced, or borrow and waste given a source',
            state: 'attention',
            severity: 'limit',
            result: `${[
              haul.unallocatedBorrowM3 > EPS ? `${num(haul.unallocatedBorrowM3)} m³ of borrow has no source` : '',
              haul.unallocatedWasteM3 > EPS ? `${num(haul.unallocatedWasteM3)} m³ of waste has no site` : '',
            ]
              .filter(Boolean)
              .join(' and ')}`,
            measured: `${balanceText} · ${moved}`,
            judgedOn: balanceLimit,
            action: { label: 'Haul', target: 'haul' },
          }
        : {
            id: 'earthwork-balance',
            group: 'earthwork',
            check: 'Earthwork balanced, or borrow and waste given a source',
            state: 'met',
            result:
              haul.borrowCompactedM3 > EPS || haul.wasteBankM3 > EPS
                ? 'Borrow and waste are all allocated to sites'
                : 'Cut and fill balance along the road',
            measured: `${balanceText} · ${moved}`,
            judgedOn: balanceLimit,
          },
    )
  } else if (Math.abs(balance) <= tolerance)
    add({
      id: 'earthwork-balance',
      group: 'earthwork',
      check: 'Earthwork balanced, or borrow and waste given a source',
      state: 'met',
      result: 'Cut and fill balance within tolerance',
      measured: balanceText,
      judgedOn: balanceLimit,
    })
  else
    add({
      id: 'earthwork-balance',
      group: 'earthwork',
      check: 'Earthwork balanced, or borrow and waste given a source',
      state: 'attention',
      severity: 'limit',
      result:
        balance < 0
          ? `Fill is short by ${num(-balance)} m³ and no borrow source is set`
          : `${num(balance)} m³ of usable cut is left over and no waste site is set`,
      measured: balanceText,
      judgedOn: balanceLimit,
      action: { label: 'Haul', target: 'haul' },
    })

  const widths = stations
    .filter((s) => s.complete)
    .map((s) => ({ chainage: s.chainage, width: s.clearingWidthM ?? (s.leftDaylightM ?? 0) + (s.rightDaylightM ?? 0) }))
  const widest = widths.reduce<(typeof widths)[number] | null>(
    (best, item) => (!best || item.width > best.width ? item : best),
    null,
  )
  const clearingLimit = standards?.maxClearingWidthM ?? null
  const clearingText = widest
    ? `Widest ${widest.width.toFixed(1)} m at ${station(widest.chainage)} · average ${(analysis.completeLength > 0 ? analysis.clearingAreaM2 / analysis.completeLength : 0).toFixed(1)} m · ${num(analysis.clearingAreaM2)} m²`
    : undefined
  if (!widest || clearingLimit === null)
    add({
      id: 'clearing-width',
      group: 'earthwork',
      check: 'Clearing width within the limit',
      state: 'not-assessed',
      result: widest ? 'No clearing width limit is entered' : 'No sections to measure',
      measured: clearingText,
      judgedOn: 'Catch line to catch line, plus any preparation margin',
      action: widest ? { label: 'Set standards', target: 'standards' } : undefined,
    })
  else {
    const wide = ranges(
      stations.filter((s) => s.complete),
      (s) => (s.clearingWidthM ?? (s.leftDaylightM ?? 0) + (s.rightDaylightM ?? 0)) > clearingLimit + EPS,
    )
    add(
      wide.length
        ? {
            id: 'clearing-width',
            group: 'earthwork',
            check: 'Clearing width within the limit',
            state: 'attention',
            severity: 'limit',
            result: `Clearing is wider than ${trim(clearingLimit)} m in ${plural(wide.length, 'place')}`,
            measured: `${clearingText} · over at ${wide.slice(0, 3).map(span).join(', ')}${wide.length > 3 ? ` and ${wide.length - 3} more` : ''}`,
            judgedOn: `Clearing width limit ${trim(clearingLimit)} m`,
            action: { label: `Go to ${station(widest.chainage)}`, target: 'station', chainage: widest.chainage },
          }
        : {
            id: 'clearing-width',
            group: 'earthwork',
            check: 'Clearing width within the limit',
            state: 'met',
            result: `Clearing stays within ${trim(clearingLimit)} m`,
            measured: clearingText,
            judgedOn: `Clearing width limit ${trim(clearingLimit)} m`,
          },
    )
  }

  // ---- Water ---------------------------------------------------------------------------------
  const register = input.register ?? buildCrossingRegister({ alignment, analysis, context, drainage: input.drainage })
  const streams = context.filter((feature) => feature.kind === 'stream')
  const crossed = register.rows.filter((row) => row.mapped)
  const describe = (row: (typeof crossed)[number]) =>
    `${station(row.chainage)} ${row.name}: ${row.structure.kind === 'none' ? 'no structure' : `${row.structure.label}${row.structure.outstanding.length ? ` (${row.structure.outstanding.join(', ')})` : ''}`}`
  const sizedRule =
    'A structure at each crossing; a culvert counts as sized with both inverts and a current capacity check that passes'
  if (!streams.length)
    add({
      id: 'crossing-structures',
      group: 'water',
      check: 'Every stream crossing has a sized structure',
      state: 'not-assessed',
      result: 'No stream lines are in the project, so crossings cannot be found',
      judgedOn: sizedRule,
      action: { label: 'Add streams', target: 'streams' },
    })
  else if (!calculated)
    add({
      id: 'crossing-structures',
      group: 'water',
      check: 'Every stream crossing has a sized structure',
      state: 'not-assessed',
      result: 'No sections were calculated, so crossings were not found',
      judgedOn: sizedRule,
    })
  else if (!crossed.length)
    add({
      id: 'crossing-structures',
      group: 'water',
      check: 'Every stream crossing has a sized structure',
      state: 'met',
      result: `The road crosses none of the ${plural(streams.length, 'mapped stream')}`,
      judgedOn: sizedRule,
    })
  else {
    const bare = crossed.filter((row) => row.structure.kind === 'none')
    const unsized = crossed.filter((row) => row.structure.kind === 'culvert' && row.structure.sized === false)
    const external = crossed.filter((row) => row.structure.sized === null)
    const first = bare[0] ?? unsized[0]
    if (first)
      add({
        id: 'crossing-structures',
        group: 'water',
        check: 'Every stream crossing has a sized structure',
        state: 'attention',
        severity: 'limit',
        result: [
          bare.length ? `${plural(bare.length, 'crossing has', 'crossings have')} no structure` : '',
          unsized.length ? `${plural(unsized.length, 'culvert is', 'culverts are')} not sized` : '',
        ]
          .filter(Boolean)
          .join(' and '),
        measured: [...bare, ...unsized].slice(0, 3).map(describe).join(' · '),
        judgedOn: sizedRule,
        action: {
          label: bare.length ? 'Add culvert' : 'Size culvert',
          target: 'culverts',
          chainage: first.chainage,
        },
      })
    else if (external.length)
      add({
        id: 'crossing-structures',
        group: 'water',
        check: 'Every stream crossing has a sized structure',
        state: 'not-assessed',
        result: `${plural(external.length, 'crossing has', 'crossings have')} a recorded structure this workspace does not size`,
        measured: external.slice(0, 3).map(describe).join(' · '),
        judgedOn: sizedRule,
      })
    else
      add({
        id: 'crossing-structures',
        group: 'water',
        check: 'Every stream crossing has a sized structure',
        state: 'met',
        result: `${every(crossed.length, 'crossing has', 'crossings have')} a sized culvert`,
        measured: crossed.slice(0, 3).map(describe).join(' · '),
        judgedOn: sizedRule,
      })
  }

  const crossedStreams = [...new Map(crossed.map((row) => [row.mapped!.featureId, row])).values()]
  const unclassed = crossedStreams.filter((row) => row.classStatus !== 'reviewed')
  if (!streams.length)
    add({
      id: 'stream-class',
      group: 'water',
      check: 'Every crossed stream has a reviewed riparian class',
      state: 'not-assessed',
      result: 'No stream lines are in the project',
      action: { label: 'Add streams', target: 'streams' },
    })
  else if (!calculated)
    add({
      id: 'stream-class',
      group: 'water',
      check: 'Every crossed stream has a reviewed riparian class',
      state: 'not-assessed',
      result: 'No sections were calculated, so crossed streams were not found',
      judgedOn: 'A class S1 to S6 reviewed by a person (FPPR s. 47)',
    })
  else if (unclassed.length)
    add({
      id: 'stream-class',
      group: 'water',
      check: 'Every crossed stream has a reviewed riparian class',
      state: 'attention',
      severity: 'todo',
      result: `${unclassed.length} of ${plural(crossedStreams.length, 'crossed stream')} ${unclassed.length === 1 ? 'has' : 'have'} no reviewed class`,
      measured: unclassed
        .slice(0, 3)
        .map((row) => `${row.name}: ${STREAM_STATUS_LABELS[row.classStatus ?? 'unassessed'].toLowerCase()}`)
        .join(' · '),
      judgedOn: 'A class S1 to S6 reviewed by a person (FPPR s. 47)',
      action: { label: 'Classify', target: 'streams' },
    })
  else
    add({
      id: 'stream-class',
      group: 'water',
      check: 'Every crossed stream has a reviewed riparian class',
      state: 'met',
      result: crossedStreams.length
        ? `${every(crossedStreams.length, 'crossed stream has', 'crossed streams have')} a reviewed class`
        : 'No crossed streams',
      measured:
        crossedStreams
          .slice(0, 4)
          .map((row) => `${row.name}: ${row.riparianClass}`)
          .join(' · ') || undefined,
      judgedOn: 'A class S1 to S6 reviewed by a person (FPPR s. 47)',
    })

  // Crossings square to the stream with straight approaches (Engineering Manual §2.3.3.1), and the
  // road kept out of riparian areas away from them (FPPR s. 50). `streamCrossingReview.ts`.
  const mappedCrossings = crossed.map((row) => ({
    featureId: row.mapped!.featureId,
    name: row.mapped!.name,
    chainage: row.mapped!.chainage,
  }))
  const approachRule = `Engineering Manual §2.3.3.1: at right angles, with at least ${CROSSING_APPROACH_TANGENT_M} m of straight each side. No skew limit is published; more than ${CROSSING_SKEW_SCREEN_DEG}° off square is flagged as a screen`
  const squareCheck = 'Stream crossings square, with straight approaches'
  if (!streams.length || !calculated)
    add({
      id: 'crossing-approach',
      group: 'water',
      check: squareCheck,
      state: 'not-assessed',
      result: !streams.length
        ? 'No stream lines are in the project'
        : 'No sections were calculated, so crossings were not found',
      judgedOn: approachRule,
    })
  else if (!crossed.length)
    add({
      id: 'crossing-approach',
      group: 'water',
      check: squareCheck,
      state: 'met',
      result: `The road crosses none of the ${plural(streams.length, 'mapped stream')}`,
      judgedOn: approachRule,
    })
  else {
    const shapes = crossingGeometry(alignment, context, mappedCrossings)
    const describeShape = (c: (typeof shapes)[number]) =>
      `${station(c.chainage)} ${c.name}: ${c.skewDegrees === null ? 'angle unknown' : `${num(c.skewDegrees)}° off square`}, ${c.onCurve ? 'on a curve' : `${trim(c.backM)} m / ${trim(c.aheadM)} m straight`}`
    const short = shapes.filter(crossingNeedsReview)
    const unknown = shapes.filter((c) => c.skewDegrees === null)
    if (short.length)
      add({
        id: 'crossing-approach',
        group: 'water',
        check: squareCheck,
        state: 'attention',
        severity: 'todo',
        result: `${plural(short.length, 'crossing is', 'crossings are')} skewed or short of straight approach`,
        measured: short.slice(0, 3).map(describeShape).join(' · '),
        judgedOn: approachRule,
        action: { label: `Go to ${station(short[0].chainage)}`, target: 'streams', chainage: short[0].chainage },
      })
    else if (unknown.length || shapes.length < crossed.length)
      add({
        id: 'crossing-approach',
        group: 'water',
        check: squareCheck,
        state: 'not-assessed',
        result: `${plural(Math.max(unknown.length, crossed.length - shapes.length), 'crossing')} could not be measured against the stream line`,
        judgedOn: approachRule,
      })
    else
      add({
        id: 'crossing-approach',
        group: 'water',
        check: squareCheck,
        state: 'met',
        result: `${every(shapes.length, 'crossing is', 'crossings are')} within the screen with straight approaches`,
        measured: shapes.slice(0, 3).map(describeShape).join(' · '),
        judgedOn: approachRule,
      })
  }

  const riparianRule =
    'FPPR s. 50(1): no road in a riparian management area unless it is part of a crossing or a stated reason applies, judged on the preliminary horizontal screens (100 m where the class or channel width is unresolved)'
  const riparianCheck = 'Road kept out of riparian areas except at crossings'
  if (!streams.length || !calculated)
    add({
      id: 'riparian-areas',
      group: 'water',
      check: riparianCheck,
      state: 'not-assessed',
      result: !streams.length
        ? 'No stream lines are in the project'
        : 'No sections were calculated, so the areas were not tested',
      judgedOn: riparianRule,
      action: streams.length ? undefined : { label: 'Add streams', target: 'streams' },
    })
  else {
    const stretches = riparianStretches(stations, context, mappedCrossings)
    const alongside = stretches.filter((stretch) => !stretch.crossing)
    const open = alongside.filter((stretch) => !stretch.reviewed)
    const describeStretch = (stretch: (typeof stretches)[number]) =>
      `${stretch.name} (${stretch.uncertain ? 'unresolved, 100 m screen' : stretch.riparianClass}) at ${span(stretch)}`
    if (open.length)
      add({
        id: 'riparian-areas',
        group: 'water',
        check: riparianCheck,
        state: 'attention',
        // On an unresolved 100 m screen, classifying the stream may clear it; on a reviewed class it is the rule.
        severity: open.every((stretch) => stretch.uncertain) ? 'todo' : 'limit',
        result: `The road runs inside ${plural(new Set(open.map((stretch) => stretch.featureId)).size, 'riparian area')} away from a crossing`,
        measured: open.slice(0, 3).map(describeStretch).join(' · '),
        judgedOn: riparianRule,
        action: { label: `Go to ${station(open[0].start)}`, target: 'streams', chainage: open[0].start },
      })
    else
      add({
        id: 'riparian-areas',
        group: 'water',
        check: riparianCheck,
        state: 'met',
        result: alongside.length
          ? `The road is in riparian areas only at crossings or under a current recorded review`
          : stretches.length
            ? `The road enters riparian areas only at its ${plural(stretches.length, 'crossing')}`
            : 'The road stays outside every riparian screening area',
        measured: alongside.length ? alongside.slice(0, 3).map(describeStretch).join(' · ') : undefined,
        judgedOn: riparianRule,
      })
  }

  // Ditch relief and stream crossings are two rules (EM 3.5.5.6: a cross drain relieves the ditch
  // and is placed by spacing; a defined watercourse is a stream crossing designed on its own). The
  // modelled culvert capacity is evidence printed beside each, never what either row is judged on.
  const record = input.drainage?.record
  const ditchRelief = { id: 'ditch-relief', group: 'water', check: 'Cross-drain candidates relieved' } as const
  const streamCrossings = {
    id: 'stream-crossings',
    group: 'water',
    check: 'Modelled streams cross the road in a culvert',
  } as const
  const DITCH_RELIEF_JUDGED_ON = `A culvert at every modelled cross-drain candidate, on terrain of ${DITCH_DETAIL_CELL_M} m cells or finer`
  const STREAM_CROSSINGS_JUDGED_ON =
    'A culvert at every modelled stream, and no stream carried along the road. Modelled culvert capacity is evidence, not the rule'
  if (!record || input.drainage?.stale) {
    const held = heldDrainageAllowance(alignment)
    const screened = held
      ? `The route search counted ${drainageSites(held)} for its allowance. This check places and sizes them`
      : undefined
    const notRun = {
      state: 'not-assessed' as const,
      result: record ? 'The drainage check is out of date' : 'The drainage check has not been run',
      measured: record ? 'The road, its culverts, the terrain or a limit changed since it ran' : screened,
      action: { label: record ? 'Run again' : 'Run check', target: 'drainage' as const },
    }
    add({ ...ditchRelief, ...notRun, judgedOn: DITCH_RELIEF_JUDGED_ON })
    add({ ...streamCrossings, ...notRun, judgedOn: STREAM_CROSSINGS_JUDGED_ON })
  } else {
    const flowsBare = register.rows.filter((row) => row.modelled && row.structure.kind === 'none').length
    const summary = record.summary
    const action = { label: 'Open drainage', target: 'drainage' } as const
    const capacity = summary.culverts
      ? `Evidence: ${summary.undersized} of ${plural(summary.culverts, 'culvert')} below the modelled peak`
      : 'Evidence: no culvert to size'
    // Cells coarser than a ditch read flow leaving the road wherever the ground falls away, so
    // their cross-drain count is a screen: it neither flags the row nor lets it be met.
    const screening = record.grid.cellM > DITCH_DETAIL_CELL_M
    const reliefMeasured = `${plural(summary.lowPoints, 'cross-drain candidate')} without a culvert${screening ? ` (screening on ${num(record.grid.cellM)} m cells)` : ''} · ${num(summary.pondingAreaM2)} m² new ponding · ${capacity}`
    add(
      screening
        ? {
            ...ditchRelief,
            state: 'not-assessed',
            result: `Cross-drain candidates need terrain of ${DITCH_DETAIL_CELL_M} m cells or finer`,
            measured: reliefMeasured,
            judgedOn: DITCH_RELIEF_JUDGED_ON,
            action,
          }
        : summary.lowPoints
          ? {
              ...ditchRelief,
              state: 'attention',
              severity: 'limit',
              result: `${plural(summary.lowPoints, 'cross-drain candidate has', 'cross-drain candidates have')} no culvert`,
              measured: reliefMeasured,
              judgedOn: DITCH_RELIEF_JUDGED_ON,
              action,
            }
          : {
              ...ditchRelief,
              state: 'met',
              result: 'Every modelled cross-drain candidate has a culvert',
              measured: reliefMeasured,
              judgedOn: DITCH_RELIEF_JUDGED_ON,
            },
    )
    const streamIssues = [
      flowsBare ? `${plural(flowsBare, 'modelled stream has', 'modelled streams have')} no culvert` : '',
      summary.redirected ? `${plural(summary.redirected, 'stream is', 'streams are')} carried along the road` : '',
    ].filter(Boolean)
    const streamMeasured = `${summary.crossings} modelled ${summary.crossings === 1 ? 'stream' : 'streams'} · ${capacity}`
    add(
      streamIssues.length
        ? {
            ...streamCrossings,
            state: 'attention',
            severity: 'limit',
            result: streamIssues.join(' and '),
            measured: streamMeasured,
            judgedOn: STREAM_CROSSINGS_JUDGED_ON,
            action,
          }
        : {
            ...streamCrossings,
            state: 'met',
            result: summary.crossings
              ? `${every(summary.crossings, 'modelled stream crosses', 'modelled streams cross')} in a culvert`
              : 'No modelled stream crosses the road',
            measured: streamMeasured,
            judgedOn: STREAM_CROSSINGS_JUDGED_ON,
          },
    )
  }

  const drains = [...new Set((engineering?.culverts ?? []).map((c) => c.chainage))]
    .filter((chainage) => chainage >= -EPS && chainage <= analysis.length + EPS)
    .sort((a, b) => a - b)
  const edges = [0, ...drains, analysis.length]
  const runs = edges.slice(1).map((end, i) => ({ start: edges[i], end, length: end - edges[i] }))
  const longest = runs.reduce((best, run) => (run.length > best.length ? run : best), runs[0])
  const spacingLimit = standards?.maxCrossDrainSpacingM ?? null
  const spacingText = `Longest run without a culvert ${num(longest.length)} m (${span(longest)}) · ${plural(drains.length, 'culvert')}`
  if (analysis.length <= EPS || spacingLimit === null)
    add({
      id: 'cross-drain-spacing',
      group: 'water',
      check: 'Cross-drain spacing within the limit',
      state: 'not-assessed',
      result: analysis.length > EPS ? 'No maximum spacing is entered' : 'No road to measure',
      measured: analysis.length > EPS ? spacingText : undefined,
      judgedOn: 'Runs are measured between culverts and from each road end',
      action: analysis.length > EPS ? { label: 'Set standards', target: 'standards' } : undefined,
    })
  else {
    const long = runs.filter((run) => run.length > spacingLimit + EPS)
    add(
      long.length
        ? {
            id: 'cross-drain-spacing',
            group: 'water',
            check: 'Cross-drain spacing within the limit',
            state: 'attention',
            severity: 'limit',
            result: `${plural(long.length, 'run is', 'runs are')} longer than ${trim(spacingLimit)} m without a culvert`,
            measured: spacingText,
            judgedOn: `Maximum spacing ${trim(spacingLimit)} m, between culverts and from each road end`,
            action: { label: 'Add culvert', target: 'culverts', chainage: (longest.start + longest.end) / 2 },
          }
        : {
            id: 'cross-drain-spacing',
            group: 'water',
            check: 'Cross-drain spacing within the limit',
            state: 'met',
            result: `No run is longer than ${trim(spacingLimit)} m without a culvert`,
            measured: spacingText,
            judgedOn: `Maximum spacing ${trim(spacingLimit)} m, between culverts and from each road end`,
          },
    )
  }

  // The Engineering Manual's spacing table (EM 3.5.5.6, Table 3-14), read for each grade band of
  // each run. Optional: it needs the ditch soil's erosion hazard, which is only ever entered.
  const guidance = {
    id: 'cross-drain-guidance',
    group: 'water',
    check: 'Cross-drain spacing within the manual’s table',
  } as const
  const GUIDANCE_JUDGED_ON = `Maximum spacing by road grade and ditch-soil erosion hazard, the shortest limit of any grade band in the run, between culverts and from each road end (${CROSS_DRAIN_SPACING.locator}). Low points and switchbacks are placed by site (${CROSS_DRAIN_PLACEMENT.requiredLocator})`
  const hazard = standards?.ditchErosionHazard
  if (!hazard)
    add({
      ...guidance,
      state: 'not-assessed',
      result: 'The ditch soil’s erosion hazard is not entered',
      judgedOn: GUIDANCE_JUDGED_ON,
      action: { label: 'Enter soil class', target: 'cross-drain-guide' },
    })
  else if (analysis.length <= EPS || !stations.length)
    add({
      ...guidance,
      state: 'not-assessed',
      result: 'No sections were calculated, so the grade is not known',
      judgedOn: GUIDANCE_JUDGED_ON,
    })
  else {
    const read = crossDrainSpacingGuidance({
      stations,
      lengthM: analysis.length,
      culverts: engineering?.culverts ?? [],
      hazard,
      lowPoints: curvePoints(alignment, analysis.length, engineering?.culverts ?? [])
        .filter((point) => point.kind === 'low')
        .map((point) => point.chainage),
      switchbacks: switchbackChainages(stations),
    })
    const hazardLabel = CROSS_DRAIN_SPACING.hazards.find((h) => h.value === hazard)?.label.toLowerCase()
    const describe = (run: CrossDrainStretch) =>
      `${span(run)} ${num(run.lengthM)} m${run.governing ? ` against ${num(run.governing.limitM)} m at ${run.governing.label}` : ''}${
        run.governing && run.steepestOnlyLimitM !== null && run.steepestOnlyLimitM !== run.governing.limitM
          ? ` (the steepest grade alone reads ${num(run.steepestOnlyLimitM)} m)`
          : ''
      }`
    const sites = [
      ...read.stretches.flatMap((run) => run.lowPoints.map((c) => `low point ${station(c)}`)),
      ...read.stretches.flatMap((run) => run.switchbacks.map((c) => `switchback ${station(c)}`)),
    ]
    const rock = read.stretches.reduce((sum, run) => sum + run.rockLineDitchM, 0)
    const notes = [
      sites.length
        ? `Place by site: ${sites.slice(0, 4).join(', ')}${sites.length > 4 ? ` and ${sites.length - 4} more` : ''}`
        : '',
      rock > EPS
        ? `Rock-line the ditch over ${num(rock)} m above ${CROSS_DRAIN_SPACING.rockLineDitchAbovePercent}%`
        : '',
    ].filter(Boolean)
    const shown = read.over.length ? read.over : read.notDetermined.length ? read.notDetermined : read.stretches
    const measured = [
      `${hazardLabel} erosion hazard · ${plural(read.stretches.length, 'run')}: ${shown.slice(0, 3).map(describe).join(' · ')}${shown.length > 3 ? ` · and ${shown.length - 3} more` : ''}`,
      ...notes,
    ].join(' · ')
    const worst = read.over.reduce<CrossDrainStretch | null>(
      (best, run) =>
        !best || run.lengthM - (run.governing?.limitM ?? 0) > best.lengthM - (best.governing?.limitM ?? 0) ? run : best,
      null,
    )
    add(
      worst
        ? {
            ...guidance,
            state: 'attention',
            severity: 'limit',
            result: `${plural(read.over.length, 'run is', 'runs are')} longer than the manual’s table allows`,
            measured,
            judgedOn: GUIDANCE_JUDGED_ON,
            action: { label: 'Add culvert', target: 'culverts', chainage: (worst.start + worst.end) / 2 },
          }
        : read.notDetermined.length
          ? {
              ...guidance,
              state: 'not-assessed',
              result: `${plural(read.notDetermined.length, 'run has', 'runs have')} no design grade over part of ${read.notDetermined.length === 1 ? 'its' : 'their'} length`,
              measured,
              judgedOn: GUIDANCE_JUDGED_ON,
              action: { label: 'Open guide', target: 'cross-drain-guide' },
            }
          : {
              ...guidance,
              state: 'met',
              result: 'No run is longer than the manual’s table allows for its grades',
              measured,
              judgedOn: GUIDANCE_JUDGED_ON,
            },
    )
  }

  // Culverts against the Engineering Manual's own rules (`culverts/culvertChecks.ts`): the same
  // checks the culvert editor and the culvert schedule print. Capacity stays with the rows above.
  const CULVERT_RULES_JUDGED_ON =
    'Cover, pipe gradient, embedment, inlet and governing headwater and the road over it by the Engineering Manual, HDS-5 and the Fish-stream Crossing Guidebook; stream width ratio where a channel width is recorded; major culverts named'
  const culvertRule = { id: 'culvert-standards', group: 'water', check: 'Culverts meet the manual’s rules' } as const
  const scheduled = buildCulvertSchedule({
    alignment,
    analysis,
    place: undefined,
    drainage: input.drainage,
    channels: culvertChannels({
      culverts: alignment.engineering?.culverts ?? [],
      crossings: analysis?.crossings,
      context,
    }),
  }).rows.filter((row) => row.cost.installedCad !== null)
  if (!scheduled.length)
    add({
      ...culvertRule,
      state: 'not-assessed',
      result: stations.length
        ? 'No culverts are entered, so there is nothing to check'
        : 'No sections were calculated, so culverts were not checked',
      judgedOn: CULVERT_RULES_JUDGED_ON,
    })
  else {
    const judged = (row: (typeof scheduled)[number]) =>
      row.checks.filter((check) =>
        [
          'cover',
          'gradient',
          'embedment',
          'headwater',
          'governing-headwater',
          'overtopping',
          'bankfull-area',
          'stream-width-ratio',
        ].includes(check.id),
      )
    const failing = scheduled.filter((row) => judged(row).some((check) => check.state === 'not-met'))
    const majors = scheduled.filter((row) => row.class.major)
    // Cover and gradient need both inverts; a culvert without them has not been checked at all.
    const unchecked = scheduled.filter((row) =>
      judged(row).some((check) => (check.id === 'cover' || check.id === 'gradient') && check.state === 'not-assessed'),
    )
    const lines = [
      ...failing.flatMap((row) =>
        judged(row)
          .filter((check) => check.state === 'not-met')
          .map((check) => `${row.name}: ${check.result.charAt(0).toLowerCase()}${check.result.slice(1)}`),
      ),
      ...majors.map((row) => `${row.name}: ${row.class.summary.charAt(0).toLowerCase()}${row.class.summary.slice(1)}`),
      unchecked.length
        ? `${plural(unchecked.length, 'culvert has', 'culverts have')} cover or gradient not checked`
        : '',
    ].filter(Boolean)
    const first = failing[0] ?? majors[0] ?? unchecked[0]
    const action = first ? { label: 'Open culvert', target: 'culverts' as const, chainage: first.chainage } : undefined
    add(
      failing.length
        ? {
            ...culvertRule,
            state: 'attention',
            severity: 'limit',
            result: `${plural(failing.length, 'culvert does', 'culverts do')} not meet the manual’s rules`,
            measured: lines.join(' · '),
            judgedOn: CULVERT_RULES_JUDGED_ON,
            action,
          }
        : majors.length
          ? {
              ...culvertRule,
              state: 'attention',
              severity: 'todo',
              result: `${plural(majors.length, 'major culvert needs', 'major culverts need')} a professional engineer’s design`,
              measured: lines.join(' · '),
              judgedOn: CULVERT_RULES_JUDGED_ON,
              action,
            }
          : unchecked.length
            ? {
                ...culvertRule,
                state: 'not-assessed',
                result: `${plural(unchecked.length, 'culvert has', 'culverts have')} cover or gradient not checked`,
                measured: 'Enter both inverts on resolved ground',
                judgedOn: CULVERT_RULES_JUDGED_ON,
                action,
              }
            : {
                ...culvertRule,
                state: 'met',
                result: `${every(scheduled.length, 'culvert meets', 'culverts meet')} the cover and gradient rules`,
                measured: (() => {
                  const open = scheduled.filter((row) =>
                    row.checks.some((check) => check.id === 'headwater' && check.state === 'not-assessed'),
                  ).length
                  return open ? `Inlet headwater not assessed for ${plural(open, 'culvert')}` : undefined
                })(),
                judgedOn: CULVERT_RULES_JUDGED_ON,
              },
    )
  }

  const areas = context.filter((feature) => feature.kind === 'avoid' && feature.geometry.type === 'Polygon')
  const entered = new Map<string, { start: number; end: number }>()
  for (const s of stations)
    for (const flag of s.flags) {
      if (!flag.startsWith('Avoidance area: ')) continue
      const name = flag.slice('Avoidance area: '.length)
      const seen = entered.get(name)
      if (seen) seen.end = s.chainage
      else entered.set(name, { start: s.chainage, end: s.chainage })
    }
  // The built footprint between stations (batters, ditches, clearing), not only the centreline at them.
  const footprint = calculated
    ? footprintReach(
        stations,
        areas.map((area) => ({
          id: area.id,
          name: area.name,
          rings: (area.geometry as GeoJSON.Polygon).coordinates,
        })),
        settings.crossSectionHalfWidth,
      )
    : { hits: [], untested: [] }
  const footprintOnly = new Map<string, { start: number; end: number }>()
  for (const hit of footprint.hits) {
    if (entered.has(hit.name)) continue
    const seen = footprintOnly.get(hit.name)
    if (seen) seen.end = Math.max(seen.end, hit.end)
    else footprintOnly.set(hit.name, { start: hit.start, end: hit.end })
  }
  const CONSTRAINTS_JUDGED_ON =
    'The clearing footprint between sampled stations (the catch points where no clearing margin is entered), and the centreline at every station, outside each excluded or unreviewed area'
  if (!areas.length)
    add({
      id: 'constraints',
      group: 'water',
      check: 'Excluded and conditional areas kept clear',
      state: 'not-assessed',
      result: 'No constraint areas are in the project',
      judgedOn: CONSTRAINTS_JUDGED_ON,
      action: { label: 'Constraints', target: 'constraints' },
    })
  else if (!calculated)
    add({
      id: 'constraints',
      group: 'water',
      check: 'Excluded and conditional areas kept clear',
      state: 'not-assessed',
      result: 'No sections were calculated, so the areas were not tested',
      judgedOn: CONSTRAINTS_JUDGED_ON,
    })
  else if (entered.size || footprintOnly.size) {
    const hits = [
      ...[...entered.entries()].map(([name, range]) => ({ name, range, footprint: false })),
      ...[...footprintOnly.entries()].map(([name, range]) => ({ name, range, footprint: true })),
    ]
      .map((hit) => {
        // Several areas can share a name; judge on the most restrictive.
        const resolved = areas.filter((area) => area.name === hit.name).map(resolveConstraint)
        const blocked = resolved.some((item) => item.blocked) || !resolved.length
        const treatment = resolved.find((item) => item.blocked)?.policy.treatment ?? resolved[0]?.policy.treatment
        return { ...hit, blocked, treatment }
      })
      .sort((a, b) => a.range.start - b.range.start)
    const blocked = hits.filter((hit) => hit.blocked)
    const onlyFootprint = hits.every((hit) => hit.footprint)
    const what = onlyFootprint ? "The road's footprint reaches" : 'The road enters'
    add({
      id: 'constraints',
      group: 'water',
      check: 'Excluded and conditional areas kept clear',
      state: 'attention',
      severity: blocked.length ? 'limit' : 'todo',
      result: blocked.length
        ? `${what} ${plural(blocked.length, 'excluded or unreviewed area')}`
        : `${what} ${plural(hits.length, 'area')} that ${hits.length === 1 ? 'carries' : 'carry'} a cost or condition`,
      measured: hits
        .slice(0, 3)
        .map(
          (hit) =>
            `${hit.name} (${hit.treatment ? CONSTRAINT_LABELS[hit.treatment].toLowerCase() : 'excluded'}${hit.footprint ? ', batter, ditch or clearing only' : ''}) at ${span(hit.range)}`,
        )
        .join(' · '),
      judgedOn: CONSTRAINTS_JUDGED_ON,
      action: { label: `Go to ${station(hits[0].range.start)}`, target: 'constraints', chainage: hits[0].range.start },
    })
  } else if (footprint.untested.length) {
    const first = footprint.untested.reduce((a, b) => (b.start < a.start ? b : a))
    const names = [...new Set(footprint.untested.map((item) => item.name))]
    add({
      id: 'constraints',
      group: 'water',
      check: 'Excluded and conditional areas kept clear',
      state: 'not-assessed',
      result: `The centreline is clear, but the footprint near ${names.length === 1 ? names[0] : `${names.length} areas`} was not tested`,
      measured: `Sections do not close from ${station(first.start)}; their batters and clearing have no edge to test`,
      judgedOn: CONSTRAINTS_JUDGED_ON,
      action: { label: `Go to ${station(first.start)}`, target: 'constraints', chainage: first.start },
    })
  } else
    add({
      id: 'constraints',
      group: 'water',
      check: 'Excluded and conditional areas kept clear',
      state: 'met',
      result:
        areas.length === 1
          ? 'The footprint is clear of the 1 constraint area'
          : `The footprint is clear of all ${areas.length} constraint areas`,
      judgedOn: CONSTRAINTS_JUDGED_ON,
    })

  // ---- Cost ----------------------------------------------------------------------------------
  const rateFlags = costFlags('rates')
  const ratesText = `Cut ${money(settings.cutRate)}/m³ · fill ${money(settings.fillRate)}/m³ · surfacing ${money(settings.surfacingRate)}/m³ · clearing ${money(settings.clearingRate)}/m²`
  const RATE_NAMES = { cutRate: 'cut', fillRate: 'fill', surfacingRate: 'surfacing', clearingRate: 'clearing' }
  const rateNotes = [
    cost.placeholderRates.length
      ? `Still the starting value: ${cost.placeholderRates.map((key) => RATE_NAMES[key]).join(', ')}`
      : '',
    ...rateFlags
      .filter((flag) => flag.id !== 'placeholder-rates')
      .map((flag) => `${flag.label}: ${flag.detail.split('. ')[0]}`),
  ].filter(Boolean)
  // The button leads to where the outstanding rate is edited. The four base rates are under Unit
  // rates; a ground material's excavation rate is with the material; the aggregate source's rates
  // and its evidence are in the haul view.
  const unpricedWork = cost.unpriced.filter((item) => /^(material-|cut$|fill$|surfacing|clearing$)/.test(item.rowId))
  // Unclassified excavation takes the base cut rate, and course placement the base fill rate.
  const ofGroundMaterial = (rowId: string) => /^material-(?!course-placement$|__unclassified$)/.test(rowId)
  const baseRateOpen =
    cost.placeholderRates.length > 0 ||
    unpricedWork.some((item) => !ofGroundMaterial(item.rowId) && item.rowId !== 'surfacing-source')
  const rateAction: NonNullable<ReadinessRow['action']> = baseRateOpen
    ? { label: 'Enter rates', target: 'rates' }
    : unpricedWork.some((item) => ofGroundMaterial(item.rowId))
      ? { label: 'Materials', target: 'materials' }
      : { label: 'Aggregate source', target: 'haul' }
  // A rate is judged where it prices something: with no quantity, none is in use.
  const quantities =
    analysis.cutVolumeM3 + analysis.fillVolumeM3 + analysis.surfaceVolumeM3 + analysis.clearingAreaM2 > EPS
  add(
    !quantities
      ? {
          id: 'rates',
          group: 'cost',
          check: 'Unit rates entered for the work',
          state: 'not-assessed',
          result: 'No quantities were calculated, so no rate is in use',
          measured: ratesText,
          judgedOn: 'A rate that differs from the starting value, and no positive quantity priced at $0',
        }
      : rateFlags.length
        ? {
            id: 'rates',
            group: 'cost',
            check: 'Unit rates entered for the work',
            state: 'attention',
            severity: 'todo',
            result: cost.placeholderRates.length
              ? `${plural(cost.placeholderRates.length, 'rate is', 'rates are')} still the starting value`
              : rateFlags[0].label,
            measured: `${ratesText} · ${rateNotes.join(' · ')}`,
            judgedOn: 'A rate that differs from the starting value, and no positive quantity priced at $0',
            action: rateAction,
          }
        : {
            id: 'rates',
            group: 'cost',
            check: 'Unit rates entered for the work',
            state: 'met',
            result: 'Every base rate with a quantity has been entered',
            measured: ratesText,
            judgedOn: 'A rate that differs from the starting value, and no positive quantity priced at $0',
          },
  )

  const haulFlags = costFlags('haul')
  const hasEarthwork = analysis.cutVolumeM3 > EPS || analysis.fillVolumeM3 > EPS
  add(
    !hasEarthwork
      ? {
          id: 'haul',
          group: 'cost',
          check: 'Haul, borrow and waste priced',
          state: 'not-assessed',
          result: 'No earthwork was calculated',
        }
      : !engineering?.haul.enabled
        ? {
            id: 'haul',
            group: 'cost',
            check: 'Haul, borrow and waste priced',
            state: 'attention',
            severity: 'todo',
            result: 'Haul allocation is off: haul, borrow and waste add $0 to the estimate',
            measured: `${num(analysis.cutVolumeM3)} m³ cut and ${num(analysis.fillVolumeM3)} m³ fill are priced for excavation and placing only`,
            judgedOn: 'Haul allocation on, with sites, distances and rates',
            action: { label: 'Haul', target: 'haul' },
          }
        : haul?.optimizationStatus === 'unsolved'
          ? {
              id: 'haul',
              group: 'cost',
              check: 'Haul, borrow and waste priced',
              state: 'not-assessed',
              result: 'The material plan was not solved, so haul, borrow and waste are not priced',
              // The engine's own reason: which limit the allocation reached.
              measured:
                result?.warnings
                  .find((warning) => warning.startsWith('Material plan not solved: '))
                  ?.split(' The road, ')[0] ?? 'The allocation did not finish',
              judgedOn: 'Every movement beyond free haul and every borrow or waste volume has a price',
              action: { label: 'Haul', target: 'haul' },
            }
          : haulFlags.length
            ? {
                id: 'haul',
                group: 'cost',
                check: 'Haul, borrow and waste priced',
                state: 'attention',
                severity: 'todo',
                result: haulFlags[0].label,
                measured: haulFlags.map((flag) => flag.detail.split('. ')[0]).join(' · '),
                judgedOn: 'Every movement beyond free haul and every borrow or waste volume has a price',
                action: { label: 'Haul', target: 'haul' },
              }
            : {
                id: 'haul',
                group: 'cost',
                check: 'Haul, borrow and waste priced',
                state: 'met',
                result: 'Haul, borrow and waste are allocated and priced',
                measured: result
                  ? `Haul ${money(result.costs.haul)} · borrow ${money(result.costs.borrow)} · waste ${money(result.costs.waste)}`
                  : undefined,
                judgedOn: 'Every movement beyond free haul and every borrow or waste volume has a price',
              },
  )

  const culverts = engineering?.culverts ?? []
  const structureFlags = costFlags('structure-costs')
  // Counted and named from the records, never from the prompt's sentence: a name can hold a comma.
  const unpricedNames = cost.unpricedCulverts.map((culvert) => culvert.name)
  const firstProvisional = culverts.find(
    (culvert) =>
      culvert.costDefault &&
      result?.culverts.some((item) => item.id === culvert.id) &&
      !analysis.crossingEstimate?.replacedLegacyIds.includes(culvert.id),
  )
  add(
    culverts.length && !(calculated && result)
      ? {
          // Entered culverts are priced by the calculation; without one there is no cost to read.
          id: 'structure-costs',
          group: 'cost',
          check: 'Structures priced',
          state: 'not-assessed',
          result: 'No structure cost was calculated',
          judgedOn: 'An installed price on every culvert and current crossing record',
        }
      : structureFlags.length
        ? {
            id: 'structure-costs',
            group: 'cost',
            check: 'Structures priced',
            state: 'attention',
            severity: 'todo',
            result: unpricedNames.length
              ? `${plural(unpricedNames.length, 'culvert has', 'culverts have')} no price`
              : structureFlags[0].label,
            measured:
              [
                unpricedNames.length ? `No price: ${unpricedNames.join('; ')}` : '',
                // The first prompt is the result when no culvert is unpriced; do not print it twice.
                ...structureFlags
                  .filter((flag) => flag.id !== 'zero-culvert-rates')
                  .slice(unpricedNames.length ? 0 : 1)
                  .map((flag) => flag.label),
              ]
                .filter(Boolean)
                .join(' · ') || undefined,
            judgedOn: 'An installed price on every culvert and current crossing record',
            // The first culvert with no price, where there is one; else the first entered.
            action: {
              label: structureFlags.some((flag) => flag.id === 'provisional-culvert-rates')
                ? 'Review culvert rates'
                : 'Set price',
              target: 'culverts',
              chainage: (cost.unpricedCulverts[0] ?? firstProvisional ?? culverts[0])?.chainage,
            },
          }
        : culverts.length
          ? {
              id: 'structure-costs',
              group: 'cost',
              check: 'Structures priced',
              state: 'met',
              result: `${every(culverts.length, 'culvert has', 'culverts have')} a price`,
              measured: result ? `Structures ${money(result.costs.structures)}` : undefined,
              judgedOn: 'An installed price on every culvert and current crossing record',
            }
          : {
              id: 'structure-costs',
              group: 'cost',
              check: 'Structures priced',
              state: 'not-assessed',
              result: 'No structures are entered, so there is nothing to price',
              judgedOn: 'An installed price on every culvert and current crossing record',
            },
  )

  const mobilization = engineering?.haul.mobilizationCost ?? 0,
    contingency = engineering?.haul.contingencyPercent ?? 0
  add({
    id: 'allowances',
    group: 'cost',
    check: 'Mobilization and contingency set',
    ...(mobilization === 0 && contingency === 0
      ? {
          state: 'attention' as const,
          severity: 'todo' as const,
          result: 'Mobilization is $0 and contingency is 0%',
          action: { label: 'Haul & cost', target: 'haul' as const },
        }
      : { state: 'met' as const, result: 'Mobilization or contingency is entered' }),
    measured: `Mobilization ${money(mobilization)} · contingency ${trim(contingency)}%`,
    judgedOn: 'At least one of the two entered; zero for both is taken as not yet considered',
  })

  // A cost prompt this list has no row for still shows, so a new prompt is never silently dropped.
  for (const flag of cost.flags)
    if (!(flag.id in COST_FLAG_OWNERS))
      add({
        id: `cost-${flag.id}`,
        group: 'cost',
        check: flag.label,
        state: 'attention',
        severity: 'todo',
        result: flag.label,
        measured: flag.detail,
        // Material and haul settings are all one tab; the haul view holds allocation and its sites.
        action: { label: 'Engineering', target: 'haul' },
      })
  return rows
}

const JUNCTION_CHECK = 'Junction turns loaded trucks toward the destination'

/**
 * The loaded truck's turn where the road joins the loaded roads, toward the haul destination. Not
 * assessed without a destination, a junction, or a known way to the destination from it.
 */
const SUPERELEVATION_CHECK = 'Curves superelevated within their limits'

/**
 * Each curve's superelevation at its own design speed (`evaluateCurveCriteria`): within its e max,
 * found in the superelevation table (table mode: not outside it, not on a blank, unsafe, cell) and,
 * with a side friction table, the friction the curve demands within that table's limit. Only on a
 * road with curve criteria and at least one fitted curve; null otherwise, so other roads keep their rows.
 */
export function superelevationRow(
  alignment: Alignment,
  curves: ReturnType<typeof horizontalCurveSummary>,
): ReadinessRow | null {
  const design = alignment.curveDesign
  if (!design || !curves.length) return null
  const table = design.superelevationMode === 'table'
  const judgedOn = [
    table
      ? 'Superelevation from the lookup table at each curve’s radius and design speed'
      : design.superelevationMode === 'sideFriction'
        ? `e / e max = f / f max with e + f = V²/(9.81 R)${design.sideFrictionTable ? '' : `, f max ${trim(design.sideFrictionFactor, 3)} unless a curve states its own`}`
        : `e = V²/(127 R) − ${trim(design.sideFrictionFactor, 3)}`,
    `e max ${trim(design.maxSuperelevationPercent, 2)} % unless a curve states its own`,
    design.sideFrictionTable
      ? `side friction within the side friction table${design.superelevationMode === 'sideFriction' ? ', its f max' : ''}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const findings = curves.map((curve) => {
    const own = alignment.points.find((p) => p.id === curve.pointId)?.curve
    let c: ReturnType<typeof evaluateCurveCriteria> | null = null
    try {
      c = evaluateCurveCriteria(design, curve.radius, curve.deflectionDegrees, own)
    } catch {
      c = null
    }
    const problems: string[] = []
    if (!c) problems.push('criteria could not be read')
    else {
      if (c.tableStatus === 'outside') problems.push('outside the superelevation table')
      if (c.tableStatus === 'unsafe') problems.push('a blank (unsafe) table cell')
      if (c.requiredSuperelevationPercent > c.maxSuperelevationPercent + 1e-6)
        problems.push(
          `needs ${trim(c.requiredSuperelevationPercent, 2)} % over ${trim(c.maxSuperelevationPercent, 2)} %`,
        )
      if (c.appliedSuperelevationPercent > c.maxSuperelevationPercent + 1e-6)
        problems.push(
          `stated ${trim(c.appliedSuperelevationPercent, 2)} % over ${trim(c.maxSuperelevationPercent, 2)} %`,
        )
      if (c.sideFrictionLimit !== null && c.sideFrictionDemand > c.sideFrictionLimit + 1e-6)
        problems.push(`side friction ${trim(c.sideFrictionDemand, 3)} over ${trim(c.sideFrictionLimit, 3)}`)
    }
    return { curve, criteria: c, problems }
  })
  const failing = findings.filter((f) => f.problems.length)
  const highest = findings.reduce<(typeof findings)[number] | null>(
    (best, f) =>
      f.criteria &&
      (!best?.criteria || f.criteria.appliedSuperelevationPercent > best.criteria.appliedSuperelevationPercent)
        ? f
        : best,
    null,
  )
  if (failing.length) {
    const first = failing[0]
    return {
      id: 'superelevation',
      group: 'alignment',
      check: SUPERELEVATION_CHECK,
      state: 'attention',
      severity: 'limit',
      result: `${failing.length} of ${plural(curves.length, 'curve')} ${failing.length === 1 ? 'is' : 'are'} outside the superelevation limits`,
      measured: failing
        .slice(0, 4)
        .map((f) => `${station(f.curve.start)}: ${f.problems.join(', ')}`)
        .concat(failing.length > 4 ? [`and ${failing.length - 4} more`] : [])
        .join(' · '),
      judgedOn,
      action: {
        label: `Go to ${station(first.curve.start)}`,
        target: 'curves',
        chainage: (first.curve.start + first.curve.end) / 2,
      },
    }
  }
  return {
    id: 'superelevation',
    group: 'alignment',
    check: SUPERELEVATION_CHECK,
    state: 'met',
    result: `Every curve's superelevation is within its limits`,
    measured: highest?.criteria
      ? `Highest ${trim(highest.criteria.appliedSuperelevationPercent, 2)} % at ${station(highest.curve.start)}`
      : undefined,
    judgedOn,
  }
}

/**
 * Stopping sight distance along the road (`sightDistance.ts`): every eye station, both ways, on the
 * surface the road leaves. A sightline that crosses missing elevation is unknown, never clear, so
 * unknown stations hold the row at not-assessed unless a shortfall is already proven elsewhere.
 */
export function sightDistanceRow(
  input: Pick<ReadinessInput, 'alignment' | 'analysis' | 'standards' | 'settings'>,
  calculated = input.analysis.stations.length > 0,
): ReadinessRow {
  const { alignment, analysis } = input
  const check = 'Stopping sight distance along the road'
  const id = 'sight-distance'
  if (!calculated)
    return { id, group: 'alignment', check, state: 'not-assessed', result: 'No calculated stations to look along' }
  const review = reviewRoadSight({
    analysis,
    alignment,
    standards: input.standards,
    stationIntervalM: input.settings.stationInterval,
  })
  if (review.status === 'no-speed')
    return {
      id,
      group: 'alignment',
      check,
      state: 'not-assessed',
      result: 'No design speed is entered, so the distance needed is not known',
      judgedOn: 'Stopping sight distance from design speed, reaction time and braking friction',
      action: { label: 'Set design speed', target: 'standards' },
    }
  const s = review.settings
  const judgedOn = `${review.singleLane ? 'Both vehicles stop (single lane)' : 'Stopping sight distance'}: ${trim(review.levelRequiredM ?? 0)} m on the level at ${trim(review.speedKmh ?? 0)} km/h · reaction ${trim(s.reactionTimeS, 2)} s · friction ${trim(review.friction ?? 0, 2)} · eye ${trim(s.eyeHeightM, 2)} m · ${review.singleLane ? 'oncoming vehicle' : 'object'} ${trim(review.targetHeightM, 2)} m${s.vegetationHeightM ? ` · trees ${trim(s.vegetationHeightM)} m beyond the clearing` : ''}; measured along the road every ${trim(review.eyeSpacingM)} m, both ways`
  const where = (eye: (typeof review.eyes)[number]) => `${station(eye.chainage)} looking ${eye.direction}`
  const ends = review.nearEnd.length ? `${plural(review.nearEnd.length, 'look')} toward a road end not judged` : ''
  if (review.short.length) {
    const worst = review.short.reduce((best, eye) =>
      eye.availableM - (eye.requiredM ?? 0) < best.availableM - (best.requiredM ?? 0) ? eye : best,
    )
    return {
      id,
      group: 'alignment',
      check,
      state: 'attention',
      severity: 'limit',
      result: `Sight distance is short at ${plural(new Set(review.short.map((eye) => eye.chainage)).size, 'station')}`,
      measured: [
        `Least ${trim(worst.availableM)} m of ${trim(worst.requiredM ?? 0)} m needed at ${where(worst)}, limited by ${worst.limitedBy === 'vegetation' ? 'trees beyond the clearing' : 'the road surface or ground'}`,
        review.unknown.length ? `unknown at ${plural(review.unknown.length, 'look')}` : '',
        ends,
      ]
        .filter(Boolean)
        .join(' · '),
      judgedOn,
      action: { label: `Go to ${station(worst.chainage)}`, target: 'profile', chainage: worst.chainage },
    }
  }
  if (review.unknown.length) {
    const first = review.unknown[0]
    return {
      id,
      group: 'alignment',
      check,
      state: 'not-assessed',
      result: `Sight distance is unknown at ${plural(review.unknown.length, 'look')}: a sightline crosses missing terrain`,
      measured: [`First at ${where(first)}`, ends].filter(Boolean).join(' · '),
      judgedOn,
      action: { label: `Go to ${station(first.chainage)}`, target: 'profile', chainage: first.chainage },
    }
  }
  if (review.nearEnd.length === review.eyes.length)
    return {
      id,
      group: 'alignment',
      check,
      state: 'not-assessed',
      result: 'The road is shorter than the distance needed, so no look could be judged',
      judgedOn,
    }
  return {
    id,
    group: 'alignment',
    check,
    state: 'met',
    result: 'Every station sees the distance it needs, both ways',
    measured: ends || undefined,
    judgedOn,
  }
}

const TURNOUT_CHECK = 'Turnouts intervisible and within 300 m'

/**
 * Consecutive turnouts on a single-lane road see each other and stand no more than 300 m apart
 * (`turnoutSight.ts`; BC Engineering Manual §3.5.2.6). Left out on a two-lane road and on one with
 * fewer than two turnouts, where there is no pair to check. Unknown looks hold it at not-assessed
 * unless a pair already fails.
 */
export function turnoutSightRow(
  input: Pick<ReadinessInput, 'alignment' | 'analysis'>,
  calculated = input.analysis.stations.length > 0,
): ReadinessRow | null {
  const id = 'turnout-intervisibility'
  const check = TURNOUT_CHECK
  if (!calculated) return null
  const review = reviewTurnoutSight({ analysis: input.analysis, alignment: input.alignment })
  if (review.status !== 'checked') return null
  const judgedOn = `BC Engineering Manual §3.5.2.6: turnouts intervisible and no more than ${TURNOUT_MAX_SPACING_M} m apart, centre to centre · eye ${trim(review.eyeHeightM, 2)} m to a vehicle ${trim(review.targetHeightM, 2)} m high, both ways, on the road's own surface`
  const pairText = (pair: (typeof review.pairs)[number]) =>
    `${pair.from.name} ${station(pair.from.chainage)} to ${pair.to.name} ${station(pair.to.chainage)}`
  const blocked = review.pairs.filter((pair) => pair.intervisible === false)
  const far = review.pairs.filter((pair) => !pair.spacingMet)
  const unknown = review.pairs.filter((pair) => pair.intervisible === null)
  if (blocked.length || far.length) {
    const first = [...blocked, ...far].sort((a, b) => a.from.chainage - b.from.chainage)[0]
    return {
      id,
      group: 'alignment',
      check,
      state: 'attention',
      severity: 'limit',
      result: [
        blocked.length ? `${plural(blocked.length, 'pair')} of turnouts cannot see each other` : '',
        far.length ? `${plural(far.length, 'pair')} more than ${TURNOUT_MAX_SPACING_M} m apart` : '',
      ]
        .filter(Boolean)
        .join('; '),
      measured: [
        blocked[0] &&
          `${pairText(blocked[0])}: ${blocked[0].blocking ? `${blocked[0].blocking.vegetation ? 'trees' : 'the surface'} stand ${trim(blocked[0].blocking.aboveLineM, 2)} m above the sightline at ${station(blocked[0].blocking.chainage)}` : 'blocked'}`,
        far[0] && `${pairText(far[0])}: ${trim(far[0].spacingM)} m apart`,
        unknown.length ? `unknown for ${plural(unknown.length, 'pair')}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      judgedOn,
      action: { label: `Go to ${station(first.from.chainage)}`, target: 'profile', chainage: first.from.chainage },
    }
  }
  if (unknown.length)
    return {
      id,
      group: 'alignment',
      check,
      state: 'not-assessed',
      result: `Intervisibility is unknown for ${plural(unknown.length, 'pair')} of turnouts: a sightline crosses missing terrain`,
      measured: `First ${pairText(unknown[0])}`,
      judgedOn,
      action: {
        label: `Go to ${station(unknown[0].from.chainage)}`,
        target: 'profile',
        chainage: unknown[0].from.chainage,
      },
    }
  return {
    id,
    group: 'alignment',
    check,
    state: 'met',
    result: `${every(review.turnouts.length, 'turnout', 'turnouts')} see the next one and are within ${TURNOUT_MAX_SPACING_M} m`,
    measured: `Widest spacing ${trim(Math.max(...review.pairs.map((pair) => pair.spacingM)))} m`,
    judgedOn,
  }
}

export function junctionTurnRow(haul: RoadHaulReview): ReadinessRow {
  const base = { id: 'junction-turn', group: 'alignment' as const, check: JUNCTION_CHECK }
  const action = { label: 'Haul destination', target: 'haul-destination' as const }
  if (haul.status === 'no-destination')
    return {
      ...base,
      state: 'not-assessed',
      result: 'No haul destination is chosen, so the way loaded trucks turn is not known',
      judgedOn: 'The loaded turn onto the host road, toward the destination',
      action: { label: 'Choose a destination', target: 'haul-destination' },
    }
  if (haul.status === 'no-junction')
    return {
      ...base,
      state: 'not-assessed',
      result: 'The road has no junction with a loaded road',
      measured: haul.reason,
      action,
    }
  if (haul.status === 'unavailable')
    return { ...base, state: 'not-assessed', result: 'The haul could not be traced', measured: haul.reason, action }
  const { junction, rule, destination } = haul
  const judgedOn = `Loaded turn at most ${rule.maxTurnDeg}°, preferably ${rule.preferredTurnDeg}° or less (0° is straight on, 90° a right-angle tee)`
  const where = `${junction.end === 'start' ? 'Start' : 'End'} of the road, on ${junction.route.joinedRoad ?? 'a loaded road'}`
  if (!junction.measure)
    return {
      ...base,
      state: 'not-assessed',
      result: `The way to ${destination.name} from the junction is not known`,
      measured: `${where}. ${junction.route.reason}`,
      judgedOn,
      action,
    }
  const m = junction.measure
  const measured = `${where}: arrives on ${Math.round(m.arrivalBearing)}°, leaves toward ${destination.name} on ${Math.round(m.departureBearing)}°; ${Math.round(m.acuteDeg)}° to the host line.${haul.bothEndsJoin ? ' Both ends meet loaded roads; this is the end with the faster haul.' : ''}`
  if (m.state === 'sharp')
    return {
      ...base,
      state: 'attention',
      severity: 'limit',
      result: `Loaded trucks turn ${Math.round(m.turnDeg)}° toward ${destination.name}, over the ${rule.maxTurnDeg}° limit`,
      measured,
      judgedOn,
      action,
    }
  return {
    ...base,
    state: 'met',
    result: `Loaded trucks turn ${Math.round(m.turnDeg)}° toward ${destination.name}${m.state === 'preferred' ? '' : `, above the preferred ${rule.preferredTurnDeg}°`}`,
    measured,
    judgedOn,
  }
}

/**
 * How much of the road reads the regional DEM, for the terrain row: from the terrain's own source alone
 * (`groundStretches`), so the Review step, the report and the station jumps agree.
 */
function readinessGroundOf(
  project: Pick<RoadProject, 'terrain'> & Partial<Pick<RoadProject, 'ground'>>,
  analysis: RoadAnalysis,
): { ground?: ReadinessGround } {
  const choice = effectiveGround(project.ground, project.terrain)
  if (!choice.read.includes('regional') || !analysis.stations.length) return {}
  const latitudes = analysis.stations.map((s) => s.coordinate[1])
  const regionalCell = regionalCellM((Math.min(...latitudes) + Math.max(...latitudes)) / 2)
  const resolution = terrainResolution(project.terrain)
  const order = readingOrder(choice, {
    terrain: resolution.kind === 'tin' ? resolution.spacingM : project.terrain.resolutionM,
    regional: regionalCell,
  })
  const stretches = groundStretches(analysis.stations, order, terrainFromMetadata(project.terrain))
  return {
    ground: {
      text: groundChoiceText(choice, GROUND_LAYER_NAMES),
      regionalPercent: groundShares(stretches, analysis.length).regional ?? 0,
      regionalCellM: regionalCell,
    },
  }
}

/**
 * The list and the crossing register for one road of a project, as the Review step shows them and the
 * report prints them. `drainageStale` comes from the caller, which knows whether a live run matches.
 */
export function projectReadiness(
  project: Pick<RoadProject, 'settings' | 'standards' | 'terrain' | 'context' | 'drainage'> &
    Partial<Pick<RoadProject, 'alignments' | 'haulDestination' | 'reference' | 'costLocation' | 'ground'>>,
  alignment: Alignment,
  analysis: RoadAnalysis,
  options: { drainageStale: boolean; vehicle?: VehicleFit | null; icesat2?: Icesat2CheckResult | null },
): { rows: ReadinessRow[]; register: CrossingRegister } {
  const drainage = {
    record: project.drainage?.records.find((record) => record.alignmentId === alignment.id),
    stale: options.drainageStale,
  }
  // Rows that quote an input (the template, a culvert price) quote the one the results used.
  alignment = calculatedAlignment(alignment, analysis)
  const register = buildCrossingRegister({ alignment, analysis, context: project.context, drainage })
  const sheets = slopeSheets(project.reference)
  return {
    register,
    rows: assessReadiness({
      settings: project.settings,
      standards: project.standards,
      terrain: project.terrain,
      ...readinessGroundOf(project, analysis),
      context: project.context,
      alignment,
      analysis,
      cost: assessCostReadiness(analysis, alignment, project.settings, projectCurrency(project.costLocation)),
      drainage,
      vehicle: options.vehicle,
      register,
      haul: reviewRoadHaul(
        {
          context: project.context,
          alignments: project.alignments ?? [alignment],
          haulDestination: project.haulDestination,
        },
        alignment,
        analysis.stations.map((s) => s.coordinate),
      ),
      ...(sheets.length ? { slopeSheet: bestSlopeSheetCheck(analysis.stations, sheets) } : {}),
      ...(options.icesat2 ? { icesat2: options.icesat2 } : {}),
    }),
  }
}

export function readinessCounts(rows: readonly ReadinessRow[]) {
  const count = (state: ReadinessState) => rows.filter((row) => row.state === state).length
  return {
    met: count('met'),
    attention: count('attention'),
    notAssessed: count('not-assessed'),
    limits: rows.filter((row) => row.state === 'attention' && row.severity === 'limit').length,
  }
}

/**
 * The rows as the Review step lays them out: what needs attention first, a broken limit before an
 * input still to do, then the checks that were not made, then the ones that are met. Every row is
 * in exactly one part, and each part keeps the list's own order.
 */
export function readinessParts(rows: readonly ReadinessRow[]) {
  const attention = rows.filter((row) => row.state === 'attention')
  return {
    attention: [
      ...attention.filter((row) => row.severity === 'limit'),
      ...attention.filter((row) => row.severity !== 'limit'),
    ],
    notAssessed: rows.filter((row) => row.state === 'not-assessed'),
    met: rows.filter((row) => row.state === 'met'),
  }
}

/**
 * What the list says as a whole. It reads clear only when every check was made and met: a broken
 * limit, an input still to do and a check that was not made each stop it, in that order.
 */
export function readinessVerdict(rows: readonly ReadinessRow[]): {
  tone: 'danger' | 'warning' | 'neutral' | 'success'
  text: string
} {
  const counts = readinessCounts(rows)
  const todo = counts.attention - counts.limits
  if (counts.limits)
    return { tone: 'danger', text: `Not ready: ${counts.limits} outside a limit${todo ? `, ${todo} to do` : ''}` }
  if (todo) return { tone: 'warning', text: `Not ready: ${todo} to do` }
  if (counts.notAssessed)
    return {
      tone: 'neutral',
      text: `Nothing needs attention, but ${plural(counts.notAssessed, 'check was', 'checks were')} not made`,
    }
  return { tone: 'success', text: rows.length === 1 ? 'The 1 check is met' : `All ${rows.length} checks are met` }
}

/** "5 need attention · 4 not assessed · 14 met". */
export function readinessSummary(rows: readonly ReadinessRow[]): string {
  const counts = readinessCounts(rows)
  return `${counts.attention} need${counts.attention === 1 ? 's' : ''} attention · ${counts.notAssessed} not assessed · ${counts.met} met`
}

const html = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )

/** The same list for the printed report, so the document says what was and was not checked. */
export function readinessReportHtml(rows: readonly ReadinessRow[]): string {
  if (!rows.length) return ''
  const body = (Object.keys(READINESS_GROUP_LABELS) as ReadinessGroup[])
    .flatMap((group) => {
      const members = rows.filter((row) => row.group === group)
      return members.length
        ? [
            `<tr><th colspan="4" style="text-align:left">${html(READINESS_GROUP_LABELS[group])}</th></tr>`,
            ...members.map(
              (row) =>
                `<tr><td style="text-align:left">${html(row.check)}</td><td style="text-align:left"><strong>${html(
                  row.state === 'attention' && row.severity === 'limit'
                    ? 'Needs attention: limit'
                    : READINESS_STATE_LABELS[row.state],
                )}</strong></td><td style="text-align:left">${html(row.result)}${row.measured ? `<br><span class="muted">${html(row.measured)}</span>` : ''}</td><td>${html(row.judgedOn ?? '')}</td></tr>`,
            ),
          ]
        : []
    })
    .join('')
  return `<h2>Readiness checks</h2><p>${html(readinessSummary(rows))}. Each check is judged on the project's own limits, listed in the last column. Met means the check was made and nothing is outstanding. Not assessed means the workspace could not make the check; it is not a pass. None of these certifies a road standard.</p><table><thead><tr><th style="text-align:left">Check</th><th style="text-align:left">State</th><th style="text-align:left">Result and measured value</th><th>Judged on</th></tr></thead><tbody>${body}</tbody></table>`
}
