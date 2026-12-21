import type { AreaKind, OutdoorsPlan, RouteKind, WaypointKind } from './planModel'

export const PLAN_STAGES = [
  {
    id: 'eligibility',
    shortLabel: '1 · Hunt',
    title: 'Can I hunt here?',
    description: 'Set the trip context, select management units, and review hunt-area geometry.',
  },
  {
    id: 'access',
    shortLabel: '2 · Access',
    title: 'How can I reach it?',
    description: 'Review closures, corridors, water routes, launches, and candidate access.',
  },
  {
    id: 'field-plan',
    shortLabel: '3 · Field',
    title: 'What is my field plan?',
    description: 'Keep camps, personal routes, travel ranges, notes, and shareable trip details.',
  },
] as const
export type PlanStage = (typeof PLAN_STAGES)[number]['id']
export const PLAN_STAGE_TABS = PLAN_STAGES.map((stage) => ({ value: stage.id, label: stage.shortLabel }))

export const stageFor: Record<AreaKind | RouteKind | WaypointKind, PlanStage> = {
  'hunt-area': 'eligibility',
  access: 'access',
  launch: 'access',
  site: 'access',
  hazard: 'access',
  corridor: 'access',
  'access-route': 'access',
  'water-route': 'access',
  closure: 'access',
  water: 'access',
  camp: 'field-plan',
  note: 'field-plan',
  travel: 'field-plan',
  route: 'field-plan',
  area: 'field-plan',
}

/** Filter only the map and list. The editable plan and its exports keep every feature. */
export function stageFeatures<T extends { kind: keyof typeof stageFor }>(items: T[], stage?: PlanStage) {
  return stage ? items.filter((item) => stageFor[item.kind] === stage) : items
}
export function stagePlan(plan: OutdoorsPlan, stage?: PlanStage) {
  return {
    ...plan,
    waypoints: stageFeatures(plan.waypoints, stage),
    routes: stageFeatures(plan.routes, stage),
    areas: stageFeatures(plan.areas, stage),
  }
}
export function newWaypointKind(stage?: PlanStage): WaypointKind {
  return stage === 'access' ? 'access' : stage === 'field-plan' ? 'note' : 'site'
}
export function planStage(value: unknown) {
  return PLAN_STAGES.find((item) => item.id === value)
}
/** A planner handoff carries only a recognised step, never the plan, position or notes. */
export function outdoorsPath(stage?: PlanStage) {
  const step = planStage(stage)
  return '/dev/outdoors' + (step ? '?stage=' + step.id : '')
}
