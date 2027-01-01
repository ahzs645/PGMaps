import { SITE_CONFIG } from '../../lib/siteConfig'
import { INDOOR_PATH } from './path'
import { facilityPlace, isFacility, levels } from './facilityRoutes'
import { forestryNode, forestryStop, indoors, type CampusMapData, type Destination } from './campusJourney'
import { hallPlace, hallPlaceByKey } from './hallSpots'
import { sportRoom, sportStop } from './sportCentre'
import { floorName, type Profile } from './campus'
import { closureParam, readClosures } from './closureLink'
import type { TripClosure } from './closureLink'
import { entranceCandidates } from './entrances'
import { isStairNumber, rotunda, type ModelRoom } from './modelNumbers'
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
  stepRef?: string
  shelter?: boolean
  stop?: string
  /** When it is walked, in campus time. Now, when left out. */
  at?: string
  /** Lifts and stairs that the screen the link came from knew to be closed. */
  out?: TripClosure[]
}

/** The place a link names. */
export function destination({ directory, network, floors }: CampusMapData, id: string): Destination | undefined {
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
  const out = readClosures(params)
  const stop = params.get('stop')
  const allowed = new Set([...entranceCandidates(campus.network).map((e) => e.room), sportRoom])
  return {
    from,
    to,
    profile,
    lift: params.get('lift') === '1',
    via: params.get('via') === 'outside',
    ...(stop && /^[a-z\d-]{1,100}$/i.test(stop) && stop !== 'washroom' && { stop }),
    ...(params.get('shelter') === '1' && { shelter: true }),
    ...(params.has('stepRef') && { stepRef: params.get('stepRef')!.slice(0, 12) }),
    excluded: new Set(params.getAll('exclude').filter((room) => allowed.has(room))),
    at: readCampusTime(at) && at,
    ...(out.length && { out }),
    index: Number.isSafeInteger(step) && step > 0 ? step - 1 : undefined,
  }
}

export type Sign = { from: Destination; label: string }
const badSign = 'Use a room or path number, or a PGMaps campus sign link.'
const noStart = 'No verified starting point for that sign. Check the number and floor, or try another sign.'

/** Read exactly one public sign. A pasted URL cannot change the destination, profile or access rules. */
export function readSign(campus: CampusMapData, text: string, localPage?: string): Sign {
  let value = text.trim().toUpperCase()
  let floor: string | undefined
  if (!value || value.length > 512) throw Error(badSign)
  if (value.includes('?')) {
    const [page, query, ...rest] = text.trim().split('?')
    const path = page.replace(/\/$/, '')
    if (rest.length || (page && path !== SITE_CONFIG.origin + INDOOR_PATH && path !== localPage?.replace(/\/$/, ''))) {
      throw Error(badSign)
    }
    const params = new URLSearchParams(query)
    const starts = [...params.getAll('from'), ...params.getAll('room')]
    if (
      starts.length !== 1 ||
      params.getAll('floor').length > 1 ||
      [...params.keys()].some((k) => !['from', 'floor', 'room'].includes(k))
    )
      throw Error(badSign)
    value = starts[0].toUpperCase()
    floor = params.get('floor') ?? undefined
  }
  const id = value.replace(/^ROOM\s+/, '').replace(/^(\d{1,2})[\s-]+/, (_, n: string) => n.padStart(2, '0') + '-')
  if (!/^(?:\d{2}-[A-Z\d,-]{1,32}|[A-Z]\d{2,3})$/.test(id) || isStairNumber(id) || id === rotunda) throw Error(noStart)
  const level = campus.floors.find((f) => f === floor)
  const from = level ? campus.directory.pick(id, level) : destination(campus, id)
  if (!from || !matchesLevel(from, floor ?? null) || placeNumber(from) !== id) throw Error(noStart)
  const where = indoors(from) ? floorName(from.floor) : isFacility(from) ? levels[from.level] : 'Outdoors'
  const label = [id, from.name !== id && from.name.replace(id + ' · ', ''), where].filter(Boolean).join(' · ')
  return { from, label }
}

/** A supplied landing is part of the sign's address. Never fall back to a different floor. */
function matchesLevel(place: OfficePlace, level: string | null) {
  if (level === null) return true
  return 'floor' in place ? place.floor === level : isFacility(place) && place.level === level
}

/** Where a link leads when it does not give a whole route: a room's card, or a start with no end yet. */
export function readPlace(
  campus: CampusMapData & { modelRooms: ModelRoom[] },
  search: string,
): { room: OfficePlace } | { from: Destination } | undefined {
  const params = new URLSearchParams(search)
  // In a walking figure's link, readStatsLink owns the room. Opening its place card would close the walk.
  if (params.get('view') === 'stats') return
  if (params.getAll('floor').length > 1 || params.getAll('from').length + params.getAll('room').length !== 1) return
  const room = params.get('room')
  const level = params.get('floor')
  const floor = campus.floors.find((f) => f === level)
  if (room && room.length <= 64) {
    const place =
      (floor && campus.directory.pick(room, floor)) ??
      campus.modelRooms.find((other) => other.number === room && other.floor === floor) ??
      officePlace(campus, room) ??
      destination(campus, room)
    if (place && matchesLevel(place, level)) return { room: place }
    return
  }
  const start = params.get('from') ?? ''
  if (!start || start.length > 64 || params.has('to')) return
  const from = (floor && campus.directory.pick(start, floor)) ?? destination(campus, start)
  if (from && matchesLevel(from, level)) return { from }
}

// Only indoor directory keys and existing outdoor references go in the address bar.
// Always recalculate the route with the current provider and its access rules.
export function routeParams(search: string, trip?: SavedTrip) {
  const params = new URLSearchParams(search)
  // A floor is also a developer's view, unless it came with a room.
  if (params.has('room') || (params.has('from') && !params.has('to'))) params.delete('floor')
  for (const key of [
    'room',
    'from',
    'to',
    'via',
    'profile',
    'exclude',
    'lift',
    'instruction',
    'stepRef',
    'at',
    'out',
    'shelter',
    'stop',
  ])
    params.delete(key)
  if (trip) {
    params.delete('view')
    params.delete('studyFor')
    params.delete('arriveIn')
    const id = (p: Destination) => (indoors(p) ? p.key : p.id)
    params.set('from', id(trip.from))
    params.set('to', id(trip.to))
    params.set('profile', trip.profile)
    if (trip.lift) params.set('lift', '1')
    if (trip.stop) params.set('stop', trip.stop)
    if (trip.shelter) params.set('shelter', '1')
    if (trip.via) params.set('via', 'outside')
    for (const room of trip.excluded) params.append('exclude', room)
    if (trip.at) params.set('at', trip.at)
    for (const climb of trip.out ?? []) params.append('out', closureParam(climb))
    if (trip.index !== undefined) {
      params.set('instruction', String(trip.index + 1))
      if (trip.stepRef) params.set('stepRef', trip.stepRef)
    }
  }
  return params
}
