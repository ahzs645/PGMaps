/**
 * The doors that can have times: the entrances, the doorways inside, the rooms' own doors and the links we added,
 * each with what to call it and where it is. No DOM.
 */
import type { XZ } from './areaShape'
import type { AddedLink, DoorPlace } from './campusRules'
import { openingAt, type Opening } from './doorOpenings'
import type { Candidate } from './entrances'
import type { Storey } from './mapFloors'
import { floorOf, lineOf, planOf, type RouteGraph } from './routeGraph'

export type DoorKind = 'entrance' | 'inside' | 'room' | 'link'
export interface DoorSpot {
  key: string
  place: DoorPlace
  kind: DoorKind
  /** For a list. */
  label: string
  /** As a rule names it: "the door by 05-185". */
  name: string
  floor: Storey
  at: XZ
}
/** For a line of its own. Nothing typed yet stays nothing. */
export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
export const doorKey = (place: DoorPlace) => Object.entries(place)[0].join(':')
/** The doors are drawn this near the place that directions know them by. */
const reach: Record<DoorKind, number> = { entrance: 0.6, inside: 1.2, room: 2, link: 1.2 }

const middle = (points: readonly XZ[]): XZ => {
  const [a, b] = [points[0], points[points.length - 1]]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}
export const entranceSpots = (entrances: readonly Candidate[]): DoorSpot[] =>
  entrances.map(({ room, floor, x, z, via, sill }) => {
    const [u, v] = (sill && via?.[sill - 1]) || [x, z]
    return {
      key: 'entrance:' + room,
      place: { entrance: room },
      kind: 'entrance',
      label: 'Entrance ' + room,
      name: 'entrance ' + room,
      floor: floor as Storey,
      at: [u, v],
    }
  })
export const linkSpots = (links: readonly AddedLink[]): DoorSpot[] =>
  links.map(({ id, name, floor, from, to }) => ({
    key: 'link:' + id,
    place: { link: id },
    kind: 'link',
    label: capital(name || 'a link with no name'),
    name,
    floor,
    at: middle([from, to]),
  }))

const numbered = /^(?:\d\d|[A-Z])[\w]*-\w/
/** The doorways and rooms of the walking network. An inner door of an entrance is called after it. */
export function networkSpots(graph: RouteGraph, entrances: readonly Candidate[]): DoorSpot[] {
  const place = (vertex: number): XZ => planOf([graph.v[vertex][0], -graph.v[vertex][1]])
  const rooms = new Map<string, DoorSpot>()
  for (const { n, d } of graph.places) {
    if (!d.length || rooms.has(n) || !numbered.test(n)) continue
    rooms.set(n, {
      key: 'room:' + n,
      place: { room: n },
      kind: 'room',
      label: 'Room ' + n,
      name: 'the door of ' + n,
      floor: floorOf(graph, d[0]),
      at: place(d[0]),
    })
  }
  const inner = new Map(entrances.flatMap((e) => (e.indoorDoor === null ? [] : [[e.indoorDoor, e.room]])))
  const doors = new Map<number, { floor: Storey; at: XZ; own: boolean }>()
  for (const edge of graph.e)
    for (const tag of [edge.door, edge.gateEnd]) {
      if (typeof tag !== 'number' || doors.get(tag)?.own) continue
      doors.set(tag, { floor: floorOf(graph, edge.a), at: middle(lineOf(graph, edge)), own: tag === edge.door })
    }
  const list = [...rooms.values()]
  const inside = [...doors].map(([door, { floor, at }]): DoorSpot => {
    const entrance = inner.get(door)
    let [near, away] = ['', 25]
    if (!entrance)
      for (const room of list) {
        const metres = room.floor === floor ? Math.hypot(room.at[0] - at[0], room.at[1] - at[1]) : Infinity
        if (metres < away) [near, away] = [room.label.slice(5), metres]
      }
    const by = entrance ? 'inside entrance ' + entrance : near ? 'by ' + near : String(door)
    return {
      key: 'door:' + door,
      place: { door },
      kind: 'inside',
      label: 'Door ' + by,
      name: 'the door ' + by,
      floor,
      at,
    }
  })
  return [...inside, ...list]
}

/** The doorway as it is drawn, or nothing where the drawings leave it out. */
export const openingOf = (openings: readonly Opening[], { at, kind }: Pick<DoorSpot, 'at' | 'kind'>) =>
  openingAt(openings, at, reach[kind])
