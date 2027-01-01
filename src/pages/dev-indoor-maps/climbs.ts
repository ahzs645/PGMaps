/**
 * The lifts, stairs and ramps that directions can take, for marking one as out of service. Those of the main
 * building come from the walking network, the others from the basements and the two buildings with plans of their
 * own. No DOM.
 */
import type { XZ } from './areaShape'
import type { OutOfService } from './campusRules'
import { facilityClimb, facilityPlaces } from './facilityRoutes'
import { liftCars } from './liftCars'
import { lowerHalls, onCampus } from './lowerFloors'
import type { Storey } from './mapFloors'
import { floorOf, planOf, type RouteGraph } from './routeGraph'

export interface Climb {
  at: OutOfService['at']
  kind: 'lift' | 'stairs' | 'ramp'
  label: string
  /** Where it is on each floor it reaches, lowest first. */
  stops: { floor: Storey; at: XZ }[]
}
export const climbKey = (at: OutOfService['at']) => Object.entries(at)[0].join(':')

const order = 'B 1 2 3 4 11-1 11-2 14-1 14-2 14-3'.split(' ')
const kinds: Record<string, Climb['kind']> = { elevator: 'lift', ramp: 'ramp' }

export function campusClimbs(graph: RouteGraph): Climb[] {
  const found = new Map<string, Climb>()
  const add = (at: Climb['at'], kind: Climb['kind'], label: string, floor: Storey, place: XZ) => {
    const key = climbKey(at)
    const climb = found.get(key) ?? { at, kind, label, stops: [] }
    found.set(key, climb)
    if (!climb.stops.some((s) => s.floor === floor)) climb.stops.push({ floor, at: place })
  }
  for (const { a, b, change } of graph.e) {
    const climb = change === undefined ? undefined : graph.t[change]
    if (!climb) continue
    const lift = climb.k === 'elevator'
    for (const vertex of [a, b]) {
      const [x, y] = graph.v[vertex]
      add(
        lift ? { lift: climb.name } : { stairs: climb.id },
        kinds[climb.k] ?? 'stairs',
        climb.name,
        floorOf(graph, vertex),
        planOf([x, -y]),
      )
    }
  }
  for (const hall of lowerHalls)
    for (const { lift, stairs, foot, upper } of hall.transfers) {
      const [x, y] = hall.nodes[foot]
      const at = stairs ? { stairs } : { lift: lift! }
      const label = stairs ? 'Stairs ' + stairs : lift!
      add(at, stairs ? 'stairs' : 'lift', label, 'B', onCampus(hall, [x, y]))
      if (stairs) add(at, 'stairs', label, '1', onCampus(hall, upper[0]))
    }
  for (const { level, at, transfer } of facilityPlaces()) {
    const label = 'Building ' + level.slice(0, 2) + ' · ' + transfer.title
    add(facilityClimb(level, transfer), kinds[transfer.kind] ?? 'stairs', label, level, at)
  }
  // The badge on the map stands in the car, so that is where a lift is tapped.
  for (const { at, stops } of found.values()) {
    stops.sort((a, b) => order.indexOf(a.floor) - order.indexOf(b.floor))
    if ('lift' in at)
      for (const stop of stops) {
        const car = liftCars.find((l) => l.lift === at.lift && l.floors.includes(stop.floor))?.car.at
        if (car) stop.at = [car[0], car[1]]
      }
  }
  const rank = { lift: 0, stairs: 1, ramp: 2 }
  return [...found.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.label.localeCompare(b.label))
}
