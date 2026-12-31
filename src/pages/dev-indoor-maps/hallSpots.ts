/**
 * Where to stand in the hallway in front of a place that has no stop of its own in the packaged network: a bank of
 * lockers, and the Good Earth Coffeehouse's front. Each is joined to points of the network that are in plain sight
 * of it with no door between. A trip that starts or ends there has them in its copy of the network
 * (`routeGraph.ts`), so every other trip stays as it was. No DOM.
 */
import type { XZ } from './areaShape'
import type { Floor, Place } from './campus'
import spots from './hall-spots.json'
import { feetOf, floorOf, planOf, type GraphEdge, type RouteGraph } from './routeGraph'

export interface HallSpot {
  /** The number or name of the place it is in front of. */
  place: string
  floor: Floor
  building: string
  /** Metres in the drawing's own x and z. */
  at: XZ
  /** Points of the network on the same floor. */
  joins: XZ[]
}
export const hallSpots = spots as HallSpot[]

const PREFIX = 'hall-'
const places = new Map(
  hallSpots.map(({ place, floor, building, at }): [string, Place] => [
    place,
    { key: PREFIX + place, name: place, description: 'The hallway in front', building, floor, local: at },
  ]),
)
/** The spot in front of a place, as directions know it. */
export const hallPlace = (name: string) => places.get(name)
export const isHallSpot = (key: string) => key.startsWith(PREFIX) && places.has(key.slice(PREFIX.length))
export const hallPlaceByKey = (key: string) => (isHallSpot(key) ? places.get(key.slice(PREFIX.length)) : undefined)

/** The points and the network's own must agree this well, in metres. */
const NEAR = 0.05
/** Beside the ids of the network's own edges and those of the added links. */
const FIRST = 2_000_000

/** What a network needs to know the spots among these keys. */
export function hallParts(graph: RouteGraph, keys: readonly string[]) {
  const asked = hallSpots.filter(({ place }) => keys.includes(PREFIX + place))
  const vertices: RouteGraph['v'] = []
  const buildings: string[] = []
  const edges: GraphEdge[] = []
  const stops: RouteGraph['places'] = []
  for (const { place, floor, building, at, joins } of asked) {
    const spot = graph.v.length + vertices.length
    const ends = joins.flatMap((join) => {
      const found = graph.v.findIndex((v, i) => {
        const [x, z] = planOf([v[0], -v[1]])
        return Math.hypot(x - join[0], z - join[1]) <= NEAR && floorOf(graph, i) === floor
      })
      return found < 0 ? [] : [found]
    })
    if (!ends.length) continue
    const [x, y] = feetOf(at)
    vertices.push([x, -y, graph.v[ends[0]][2]])
    buildings.push(building)
    for (const end of ends) {
      const [u, v] = graph.v[end]
      const m = Math.hypot(u - x, v + y) * 0.3048
      edges.push({ a: end, b: spot, m, k: 'walk', sourceIndex: FIRST + 100 * vertices.length + edges.length })
    }
    stops.push({ key: PREFIX + place, n: place, b: building, d: [spot], role: 'Hallway', status: 'Direct' })
  }
  return { vertices, buildings, edges, stops }
}
