/** Horizontal alignment and harvest schedule for Field. The web engines own
 * edits, fitting, field issue geometry and the reopenable file formats. */
import { geometryError } from '@/lib/fieldNotes/geometry'
import { sketchPolygon, type LngLat } from '@/lib/geo/mapSketch'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import {
  addBlock,
  addSchedule,
  emptyPlan,
  parseShape,
  periodYears,
  scheduleHarvests,
  setEntry,
} from '@/pages/block-planning/fieldPlan'
import type { Plan } from '@/pages/block-planning/plan'
import { horizontalCurveSummary } from '@/pages/dev-forestry-roads/engine'
import { checkPlanEdit } from '@/pages/dev-forestry-roads/planEditCheck'
import {
  DEFAULT_ROAD_SETTINGS,
  DEFAULT_TEMPLATE,
  MAX_ROAD_POINTS,
  validateControlLine,
} from '@/pages/dev-forestry-roads/roadDefaults'
import {
  fieldPackKml,
  issueRoad,
  nextIssueLabel,
  roadCentreline,
  type CheckDraft,
} from '@/pages/dev-forestry-roads/fieldReview'
import { FIELD_REVIEW_LIMITS, type FieldIssue } from '@/pages/dev-forestry-roads/fieldReviewRules'
import { isoDate } from '@/pages/dev-forestry-roads/projectIssue'
import { formatStationLabel } from '@/pages/dev-forestry-roads/roadStationing'
import { regionalBox, REGIONAL_GROUND_MARGIN_M } from '@/pages/dev-forestry-roads/groundLayers'
import { regionalTerrainSpec } from '@/pages/dev-forestry-roads/regionalTerrainSpec'
import type { Alignment, RoadProject } from '@/pages/dev-forestry-roads/types'

export type FieldRoad = {
  alignment: Alignment
  minRadius: number
  centre: ReturnType<typeof roadCentreline>
  curves: ReturnType<typeof horizontalCurveSummary>
  checks: CheckDraft[]
  issues: FieldIssue[]
}
export type Draft = {
  plan: Plan
  prior: Plan[]
  boundary: LngLat[]
  road: FieldRoad
}
export function newRoad(id: string): FieldRoad {
  return {
    alignment: {
      id,
      name: 'Field road',
      color: '#d97706',
      points: [],
      vertical: [],
      template: { ...DEFAULT_TEMPLATE },
      overrides: [],
    },
    minRadius: DEFAULT_ROAD_SETTINGS.minRadius,
    centre: null,
    curves: [],
    checks: [],
    issues: [],
  }
}
export function newDraft(id: string, year: number): Draft {
  return { plan: emptyPlan(year), prior: [], boundary: [], road: newRoad(id) }
}

export function blockFromBoundary(plan: Plan, points: LngLat[], name: string) {
  const boundary = sketchPolygon(points)
  if (!boundary) throw Error('Place at least three corners to draw the boundary.')
  const invalid = geometryError({ points, kind: 'polygon' })
  if (invalid) throw Error(invalid)
  const shape = parseShape(boundary, 'Block boundary')
  if (!(blockAreaHa(shape) > 0)) throw Error('Choose corners that enclose an area.')
  return addBlock(plan, name, shape).plan
}
export function scheduleCut(plan: Plan, id: string, year: number | null) {
  if (year !== null && !periodYears(plan.area.startYear).includes(year)) throw Error('Choose a projection year.')
  return setEntry(plan, plan.reviewSchedule, id, { year })
}
export function defer(plan: Plan, years: number) {
  return addSchedule(plan, { kind: 'follow', name: 'Deferred ' + years + ' years', from: plan.reviewSchedule, years })
    .plan
}
export function cutSummary(plan: Plan, schedule: string, through: number) {
  const cuts = scheduleHarvests(plan, schedule).filter((entry) => entry.year <= through)
  return { count: cuts.length, grossHa: cuts.reduce((sum, cut) => sum + blockAreaHa(cut.shape.geometry), 0) }
}

/** Only checked changes reach the draft. Changing a line with checks would
 * silently move a station, so retain issued copies and freeze current pegs
 * until the pending checks are explicitly cleared. */
export function pegRoad(road: FieldRoad, points: LngLat[], minRadius = road.minRadius): FieldRoad {
  if (road.checks.length) throw Error('Remove pending checks before changing this road. Issued packs stay unchanged.')
  if (points.length > MAX_ROAD_POINTS) throw Error('Split the road into shorter alignments.')
  if (points.some(([lng, lat]) => !Number.isFinite(lng + lat) || Math.abs(lng) > 180 || Math.abs(lat) >= 85))
    throw Error('Choose points inside the map.')
  const before = road.alignment
  const alignment: Alignment = {
    ...before,
    points: points.map((coordinate, i) => ({
      coordinate,
      id: before.id + '-p' + i,
      radiusM: i === 0 || i === points.length - 1 ? 0 : minRadius,
    })),
  }
  validateControlLine(alignment.points)
  if (points.length < 2) return { ...road, alignment, minRadius, centre: null, curves: [] }
  // Assess the full candidate when starting or changing the project minimum.
  const prior =
    before.points.length < 2 || minRadius !== road.minRadius
      ? { ...alignment, points: alignment.points.slice(0, 2) }
      : before
  const refusal = checkPlanEdit(prior, alignment, minRadius, { context: [] })
  if (refusal) throw Error(refusal.message)
  const centre = roadCentreline(alignment)
  if (!centre) throw Error('The designer could not fit this centreline.')
  // Never issue a line too large for the project that must accompany it.
  regionalTerrainSpec(regionalBox(points, REGIONAL_GROUND_MARGIN_M)!)
  const curves = horizontalCurveSummary(alignment)
  return { ...road, alignment, minRadius, centre, curves }
}

export function addCheck(road: FieldRoad, draft: CheckDraft) {
  if (!road.centre || !Number.isFinite(draft.chainage) || draft.chainage < 0 || draft.chainage > road.centre.length)
    throw Error('Choose a station on the fitted road.')
  if (road.checks.length >= FIELD_REVIEW_LIMITS.checks) throw Error('The pack has reached its field check limit.')
  return { ...road, checks: [...road.checks, draft] }
}

/** A project references the designer's regional DEM for loading when opened.
 * Field only issues horizontal geometry. No ground is claimed on that issue. */
export function roadProject(road: FieldRoad): RoadProject {
  const { alignment, centre } = road
  if (!centre) throw Error('Peg a road first.')
  const bounds = regionalBox(
    alignment.points.map((p) => p.coordinate),
    REGIONAL_GROUND_MARGIN_M,
  )!
  return {
    schema: 'pgmaps-road-project-v1',
    name: alignment.name,
    activeAlignmentId: alignment.id,
    alignments: [alignment],
    terrain: regionalTerrainSpec(bounds).metadata(),
    settings: { ...DEFAULT_ROAD_SETTINGS, minRadius: road.minRadius },
    context: [],
    cables: [],
    fieldReview: { issues: road.issues, observations: [] },
  }
}

export function issueDraft(road: FieldRoad, held: FieldIssue[], now: Date, id: () => string) {
  if (!road.centre) throw Error('Peg a road first.')
  if (road.issues.length >= FIELD_REVIEW_LIMITS.issues)
    throw Error('Start another road before issuing another field pack.')
  const issue = issueRoad({
    id,
    alignment: road.alignment,
    checks: road.checks,
    label: nextIssueLabel({ issues: [...road.issues, ...held], observations: [] }),
    issuedOn: isoDate(now),
    revision: '',
    terrain: { name: 'Horizontal alignment only', verticalReference: 'No ground read in Field' },
    station: (s) => formatStationLabel(s, road.alignment.stationing),
  })
  return { issue, kml: fieldPackKml(issue), road: { ...road, checks: [], issues: [...road.issues, issue] } }
}
