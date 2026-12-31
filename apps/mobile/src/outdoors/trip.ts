import { normaliseContent } from '@/lib/library/model'
import { planItems } from '@/maps/outdoors/planLibrary'
import { newWaypointKind, stagePlan, planStage, type PlanStage } from '@/maps/outdoors/planStages'
import {
  AREA_KIND_LABELS,
  ROUTE_KIND_LABELS,
  WAYPOINT_KIND_LABELS,
  type OutdoorsPlan,
  type PlanRoute,
  type PlanArea,
  type PlanWaypoint,
  MAX_PLAN_WAYPOINTS,
  createWaypointId,
  normalizeOutdoorsPlan,
  roundCoordinate,
} from '@/maps/outdoors/planModel'
import { libraryMapData } from '../library/mapData'

export const categories = {
  waypoints: WAYPOINT_KIND_LABELS,
  routes: ROUTE_KIND_LABELS,
  areas: AREA_KIND_LABELS,
}

export type Category = keyof typeof categories
type Entry = PlanWaypoint | PlanRoute | PlanArea

export function changeEntry(
  plan: OutdoorsPlan,
  group: Category,
  index: number,
  patch: Partial<Pick<Entry, 'name' | 'kind' | 'notes'>> | null,
) {
  const elements: Entry[] = plan[group]
  if (patch?.kind && !Object.hasOwn(categories[group], patch.kind)) throw Error('Unknown plan feature type.')
  return {
    ...plan,
    [group]: patch
      ? elements.map((item, i) => (i === index ? { ...item, ...patch } : item))
      : elements.filter((_, i) => i !== index),
  }
}

export function placeAtCentre(
  plan: OutdoorsPlan,
  centre: { lng: number; lat: number },
  stage?: PlanStage,
): OutdoorsPlan {
  if (plan.waypoints.length >= MAX_PLAN_WAYPOINTS) throw Error('The plan has reached the waypoint limit.')
  return {
    ...plan,
    waypoints: [
      ...plan.waypoints,
      {
        id: createWaypointId(),
        name: 'Waypoint ' + (plan.waypoints.length + 1),
        kind: newWaypointKind(stage),
        lng: roundCoordinate(centre.lng),
        lat: roundCoordinate(centre.lat),
      },
    ],
  }
}

export function checkedTrip(plan: OutdoorsPlan) {
  for (const date of [plan.startDate, plan.endDate]) {
    if (!date) continue
    const parsed = new Date(date + 'T00:00:00Z')
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
      throw Error('Enter a valid date in YYYY-MM-DD format.')
  }
  if (plan.startDate && plan.endDate && plan.endDate < plan.startDate)
    throw Error('Choose an end date on or after the start.')
  const clean = normalizeOutdoorsPlan(plan)
  if (!clean) throw Error('This plan cannot be read.')
  return clean
}

export function tripDrawing(plan: OutdoorsPlan, stage?: PlanStage) {
  const items = planItems(stagePlan(plan, stage)).map((item) => normaliseContent(item, Infinity))
  if (items.some((item) => item === null)) throw Error('A feature could not be drawn. Check the plan geometry.')
  return libraryMapData(
    items.filter((item) => item !== null),
    [plan.name || 'Outdoors plan', planStage(stage)?.shortLabel].filter(Boolean).join(' · '),
  )
}
