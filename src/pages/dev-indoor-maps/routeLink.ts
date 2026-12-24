import { facilityPlace } from './facilityRoutes'
import { forestryNode, forestryStop, indoors, type CampusMapData, type Destination } from './campusJourney'
import { hallPlace, hallPlaceByKey } from './hallSpots'
import { sportRoom, sportStop } from './sportCentre'
import type { Profile } from './campus'
import { entranceCandidates } from './entrances'
import type { ModelRoom } from './modelNumbers'
import { officePlace, placeNumber, type OfficePlace } from './offices'
import { readCampusTime } from './openHours'

type SavedTrip = {
  from: Destination
  to: Destination
  profile: Profile
  lift?: boolean
  via: boolean
  excluded: ReadonlySet<string>
  index?: number
  /** When it is walked, in campus time. Now, when left out. */
  at?: string
}

function destination({ directory, network, floors }: CampusMapData, id: string): Destination | undefined {
  if (!id || id.length > 128) return
  const facility = facilityPlace(network, id)
  if (facility) return facility
  if (id === sportRoom) return sportStop
  if (id === forestryNode && network.walks.nodes[id]) return forestryStop(network)
  if (network.choices.includes(id)) return network.anchor(id)
  const point = (node: string) => ({ id: node, node, name: 'Trail point ' + node, coordinate: network.point(node) })
  if (/^n\d+$/.test(id)) {
    const node = network.redirects.get(id) ?? id
    if (network.walks.nodes[node]) return point(node)
  }
  // For a tap partway along a path, reconstruct only on the specified edge.
  const partial = /^(e\d+)@([\d.e-]+)$/.exec(id)
  if (partial) {
    const t = Number(partial[2])
    if (!(t > 0 && t < 1)) return
    const junction = network.redirects.get(partial[1])
    if (junction) return point(junction)
    const edge = network.walks.edges.find((e) => e.id === partial[1])
    if (!edge) return network.moved(partial[1], t)
    const [x, y] = network.point(edge.from),
      [u, v] = network.point(edge.to)
    return network.onEdge(edge.id, [x + t * (u - x), y + t * (v - y)])
  }
  // A spot in the hallway is known by its key, or by the number of what it is in front of.
  const exact = directory.get(id) ?? hallPlaceByKey(id) ?? hallPlace(id)
  if (exact) return exact
  const matches = floors.flatMap((f) => directory.pick(id, f) ?? [])
  return matches.length === 1 ? matches[0] : undefined
}

export function readRoute(campus: CampusMapData, search: string): SavedTrip | undefined {
  const params = new URLSearchParams(search)
  const from = destination(campus, params.get('from') ?? ''),
    to = destination(campus, params.get('to') ?? '')
  const profile = params.get('profile') ?? 'walk'
  if (!from || !to || (profile !== 'walk' && profile !== 'strict' && profile !== 'nosteps')) return
  const step = Number(params.get('instruction'))
  const at = params.get('at') ?? ''
  const allowed = new Set([...entranceCandidates(campus.network).map((e) => e.room), sportRoom])
  return {
    from,
    to,
    profile,
    lift: params.get('lift') === '1',
    via: params.get('via') === 'outside',
    excluded: new Set(params.getAll('exclude').filter((room) => allowed.has(room))),
    at: readCampusTime(at) && at,
    index: Number.isSafeInteger(step) && step > 0 ? step - 1 : undefined,
  }
}

/** The address of a place: its card, or a start there, as a "You are here" sign has it. */
export function placeParams(place: OfficePlace, start = false) {
  return new URLSearchParams({
    // By its number, which outlasts the drawing's own ids: a printed code cannot be corrected.
    [start && !('number' in place) ? 'from' : 'room']: placeNumber(place),
    // A number may be on two floors.
    ...(('number' in place || indoors(place)) && { floor: place.floor }),
  })
}

/** Where a link leads when it does not give a whole route: a room's card, or a start with no end yet. */
export function readPlace(
  campus: CampusMapData & { modelRooms: ModelRoom[] },
  search: string,
): { room: OfficePlace } | { from: Destination } | undefined {
  const params = new URLSearchParams(search)
  const room = params.get('room')
  const floor = campus.floors.find((f) => f === params.get('floor'))
  if (room && room.length <= 64) {
    const place =
      (floor && campus.directory.pick(room, floor)) ??
      campus.modelRooms.find((other) => other.number === room && other.floor === floor) ??
      officePlace(campus, room) ??
      destination(campus, room)
    return place && { room: place }
  }
  const start = params.get('from') ?? ''
  if (!start || start.length > 64 || params.has('to')) return
  const from = (floor && campus.directory.pick(start, floor)) ?? destination(campus, start)
  return from && { from }
}

// Only indoor directory keys and existing outdoor references go in the address bar.
// Always recalculate the route with the current provider and its access rules.
export function routeParams(search: string, trip?: SavedTrip) {
  const params = new URLSearchParams(search)
  // A floor is also a developer's view, unless it came with a room.
  if (params.has('room') || (params.has('from') && !params.has('to'))) params.delete('floor')
  for (const key of ['room', 'from', 'to', 'via', 'profile', 'exclude', 'lift', 'instruction', 'at']) params.delete(key)
  if (trip) {
    params.delete('view')
    const id = (p: Destination) => (indoors(p) ? p.key : p.id)
    params.set('from', id(trip.from))
    params.set('to', id(trip.to))
    params.set('profile', trip.profile)
    if (trip.lift) params.set('lift', '1')
    if (trip.via) params.set('via', 'outside')
    for (const room of trip.excluded) params.append('exclude', room)
    if (trip.at) params.set('at', trip.at)
    if (trip.index !== undefined) params.set('instruction', String(trip.index + 1))
  }
  return params
}
