/**
 * An outdoors plan as a private copy (docs/library-and-sharing.md, **A private copy**). The plan the
 * person keeps is never changed. Pure: no DOM.
 */
import { NOTHING_LEFT_OUT, isPrivate, shareableLine, type LeftOut, type SharePrivacy } from '@/lib/share/privacy'
import { roundCoordinate, type OutdoorsPlan, type PlanRoute } from './planModel'

const withoutNotes = <T extends { notes?: string }>({ notes: _notes, ...rest }: T) => rest as T

export function privatePlan(plan: OutdoorsPlan, privacy: SharePrivacy): { plan: OutdoorsPlan; left: LeftOut } {
  if (!isPrivate(privacy)) return { plan, left: NOTHING_LEFT_OUT }
  const left = { ...NOTHING_LEFT_OUT }
  const routesOnly = privacy.places === 'routes-only'
  const waypoints = plan.waypoints.filter((w) => !routesOnly && (privacy.places === 'all' || w.kind !== 'camp'))
  const kept = new Set(waypoints)
  const hidden = plan.waypoints.filter((w) => !kept.has(w)).map((w) => [w.lng, w.lat] as [number, number])
  left.places = hidden.length
  left.areas = routesOnly ? plan.areas.length : 0
  const routes: PlanRoute[] = []
  for (const route of plan.routes) {
    // The plan does not record which of its lines were walked, so the choice covers all of them.
    const { line, trimmed } = shareableLine(route.coordinates, hidden, privacy.trimEnds)
    if (!line) {
      left.short++
      continue
    }
    if (trimmed) left.trimmed++
    routes.push({
      ...route,
      coordinates: line.map(([lng, lat]) => [roundCoordinate(lng), roundCoordinate(lat)]),
    })
  }
  const areas = routesOnly ? [] : plan.areas
  const next: OutdoorsPlan = {
    ...plan,
    waypoints,
    routes,
    areas,
    // The management units say where the person hunts.
    wmus: routesOnly ? [] : plan.wmus,
  }
  // The last view is often centred on what was hidden; the reader opens on the province instead.
  delete next.viewport
  if (privacy.hideNotes) {
    left.notes = [plan, ...waypoints, ...routes, ...areas].filter((f) => f.notes).length
    next.notes = ''
    next.waypoints = waypoints.map(withoutNotes)
    next.routes = routes.map(withoutNotes)
    next.areas = areas.map(withoutNotes)
  }
  return { plan: next, left }
}
