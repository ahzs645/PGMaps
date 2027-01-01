/**
 * The outdoors plan and the personal library (docs/library-and-sharing.md): a plan waypoint, route
 * or area saved as a library item, and library items opened as plan items. The plan kind rides as
 * a tag (`camp`, `access-route`, `closure`), so an item saved from the planner comes back as the
 * same kind; anything else gets the plan's general kind. Pure: no DOM, no storage.
 */
import { restrictedReturn } from '@/lib/library/trailItems'
import { itemLabel, type LibraryItem, type LibraryItemInput } from '@/lib/library/model'
import {
  AREA_COLORS,
  ROUTE_COLORS,
  WAYPOINT_COLORS,
  AREA_KINDS,
  MAX_PLAN_AREAS,
  MAX_PLAN_ROUTES,
  MAX_PLAN_WAYPOINTS,
  ROUTE_KINDS,
  WAYPOINT_KINDS,
  createWaypointId,
  normalizeOutdoorsPlan,
  type AreaKind,
  type OutdoorsPlan,
  type PlanArea,
  type PlanRoute,
  type PlanWaypoint,
  type RouteKind,
  type WaypointKind,
} from './planModel'

const source = { name: 'Outdoors planner' }

export type PlanFeature =
  | { type: 'waypoint'; feature: PlanWaypoint }
  | { type: 'route'; feature: PlanRoute }
  | { type: 'area'; feature: PlanArea }

export function planFeatureItem({ type, feature }: PlanFeature): LibraryItemInput {
  const colour =
    type === 'waypoint'
      ? WAYPOINT_COLORS[feature.kind]
      : type === 'route'
        ? ROUTE_COLORS[feature.kind]
        : AREA_COLORS[feature.kind]
  const base = { colour, title: feature.name, notes: feature.notes ?? '', tags: [feature.kind], source }
  if (type === 'waypoint')
    return {
      ...base,
      kind: feature.kind === 'note' ? 'note' : 'waypoint',
      geometry: { type: 'Point', coordinates: [feature.lng, feature.lat] },
    }
  if (type === 'route')
    return {
      ...base,
      trail: feature.oneWay ? { oneWay: feature.oneWay } : undefined,
      kind: 'route',
      geometry: { type: 'LineString', coordinates: feature.coordinates },
    }
  return { ...base, kind: 'area', geometry: { type: 'Polygon', coordinates: feature.rings } }
}

/** Every waypoint, route and area of a plan, in the plan's order. */
export function planItems(plan: OutdoorsPlan): LibraryItemInput[] {
  return [
    ...plan.waypoints.map((feature) => planFeatureItem({ type: 'waypoint', feature })),
    ...plan.routes.map((feature) => planFeatureItem({ type: 'route', feature })),
    ...plan.areas.map((feature) => planFeatureItem({ type: 'area', feature })),
  ]
}

const tagged = <K extends string>(kinds: readonly K[], item: LibraryItem, fallback: K): K =>
  (item.tags.find((tag) => (kinds as readonly string[]).includes(tag)) as K | undefined) ?? fallback

/**
 * The plan with library items added as plan items (within the plan's budgets: `MAX_PLAN_*`, and
 * lines thinned to the plan's `MAX_VERTICES_PER_LINE` by its own normaliser). An item already in the
 * plan (same kind, name and place) is not added twice.
 */
export function addItemsToPlan(
  plan: OutdoorsPlan,
  items: readonly LibraryItem[],
): { plan: OutdoorsPlan; added: number; skipped: number } {
  const next: OutdoorsPlan = {
    ...plan,
    waypoints: [...plan.waypoints],
    routes: [...plan.routes],
    areas: [...plan.areas],
  }
  const key = (kind: string, name: string, coordinates: unknown) =>
    kind + '|' + name + '|' + JSON.stringify(coordinates)
  const have = new Set([
    ...plan.waypoints.map((w) => key('waypoint', w.name, [w.lng, w.lat])),
    ...plan.routes.map((r) => key('route', r.name, r.coordinates)),
    ...plan.areas.map((a) => key('area', a.name, a.rings)),
  ])
  let added = 0
  let skipped = 0
  for (const item of items) {
    const g = item.geometry
    const name = itemLabel(item)
    const notes = item.notes ? { notes: item.notes } : {}
    if (g?.type === 'Point') {
      const coordinates = [g.coordinates[0], g.coordinates[1]]
      if (have.has(key('waypoint', name, coordinates)) || next.waypoints.length >= MAX_PLAN_WAYPOINTS) {
        skipped++
        continue
      }
      have.add(key('waypoint', name, coordinates))
      next.waypoints.push({
        id: createWaypointId(),
        name,
        kind: tagged<WaypointKind>(WAYPOINT_KINDS, item, item.kind === 'note' ? 'note' : 'site'),
        lng: g.coordinates[0],
        lat: g.coordinates[1],
        ...notes,
      })
    } else if (g?.type === 'LineString') {
      const coordinates = g.coordinates.map(([lng, lat]) => [lng, lat] as [number, number])
      if (have.has(key('route', name, coordinates)) || next.routes.length >= MAX_PLAN_ROUTES) {
        skipped++
        continue
      }
      have.add(key('route', name, coordinates))
      next.routes.push({
        id: createWaypointId(),
        name,
        kind: tagged<RouteKind>(ROUTE_KINDS, item, 'route'),
        coordinates,
        fullLine: true,
        oneWay: restrictedReturn(item),
        ...notes,
      })
    } else if (g?.type === 'Polygon') {
      const rings = g.coordinates.map((ring) => ring.map(([lng, lat]) => [lng, lat] as [number, number]))
      if (have.has(key('area', name, rings)) || next.areas.length >= MAX_PLAN_AREAS) {
        skipped++
        continue
      }
      have.add(key('area', name, rings))
      next.areas.push({
        id: createWaypointId(),
        name,
        kind: tagged<AreaKind>(AREA_KINDS, item, 'area'),
        rings,
        ...notes,
      })
    } else {
      skipped++
      continue
    }
    added++
  }
  // The plan's own normaliser applies its vertex budget and checks.
  const normal = normalizeOutdoorsPlan(next) ?? plan
  return { plan: normal, added, skipped }
}
