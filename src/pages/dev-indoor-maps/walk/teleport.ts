/** Where a click on the walk's map sets someone down: which building it is on, and whether the floor is there. No DOM. */
import { pointInPolygons } from '@/lib/geo/pointInRing'
import type { FloorOnMap } from '../floorOnMap'
import type { Storey } from '../mapFloors'

/** The floor that opens first for a building. The others have no drawing of their inside. */
const firstFloors: Readonly<Record<string, Storey>> = {
  '03': '1',
  '04': '1',
  '05': '1',
  '06': '2',
  '07': '1',
  '08': '1',
  '09': '1',
  '10': '1',
  '11': '11-1',
  '14': '14-1',
}
export const firstFloor = (building: string): Storey | undefined => firstFloors[building]

type Outlines = GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { id: string }>
export const buildingAt = ({ features }: Outlines, lng: number, lat: number) =>
  features.find(({ geometry }) => pointInPolygons(lng, lat, geometry.coordinates))?.properties.id

/** Whether there is a floor to stand on: a room, a hall or stairs. */
export const standsOn = ({ areas }: Pick<FloorOnMap, 'areas'>, lng: number, lat: number) =>
  areas.features.some(
    ({ properties: { part }, geometry }) =>
      (part === 'room' || part === 'hall' || part === 'stairs') && pointInPolygons(lng, lat, geometry.coordinates),
  )

/** Metres in a degree of longitude and of latitude here. */
const DEGREE = [111320 * Math.cos((53.893 * Math.PI) / 180), 111250] as const
/** Degrees between two of the ways that are looked, and metres past which a view is as good as any. */
const TURN = 15
const FAR = 30
/** With less than this ahead, metres, someone who arrives turns to where there is more. */
const NEAR = 4
/** A wall is no nearer than this to someone set down by chance, metres. */
const ROOM = 0.7

/** How far it is to the first wall, each `TURN` degrees round from north, metres. */
function clearRound({ areas }: Pick<FloorOnMap, 'areas'>, lng: number, lat: number) {
  const ways = Array.from({ length: 360 / TURN }, (_, i) => {
    const turn = (i * TURN * Math.PI) / 180
    return { x: Math.sin(turn), y: Math.cos(turn), far: FAR }
  })
  for (const { properties, geometry } of areas.features) {
    if (properties.part !== 'wall') continue
    for (const ring of geometry.coordinates.flat())
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = [(ring[i - 1][0] - lng) * DEGREE[0], (ring[i - 1][1] - lat) * DEGREE[1]]
        const [bx, by] = [(ring[i][0] - lng) * DEGREE[0], (ring[i][1] - lat) * DEGREE[1]]
        if (Math.min(ax, bx) > FAR || Math.max(ax, bx) < -FAR || Math.min(ay, by) > FAR || Math.max(ay, by) < -FAR)
          continue
        for (const way of ways) {
          const [a, b] = [ax * way.y - ay * way.x, bx * way.y - by * way.x]
          if (a > 0 === b > 0) continue
          const share = a / (a - b)
          const far = (ax + (bx - ax) * share) * way.x + (ay + (by - ay) * share) * way.y
          if (far >= 0 && far < way.far) way.far = far
        }
      }
  }
  return ways.map(({ far }) => far)
}

/** The way to look for someone set down on a floor: as they did, or where a wall is near, to where it is furthest. */
export function lookFrom(floor: Pick<FloorOnMap, 'areas'>, lng: number, lat: number, bearing: number) {
  const round = clearRound(floor, lng, lat)
  const count = round.length
  // As far as the ways on both sides of it too, so that it is not through the crack of a door.
  const open = round.map((far, i) => Math.min(far, round[(i + 1) % count], round[(i + count - 1) % count]))
  const now = open[Math.round(bearing / TURN + count) % count]
  return now >= NEAR ? bearing : open.indexOf(Math.max(...open)) * TURN
}

type At = { lng: number; lat: number; bearing: number }
const shoelace = (ring: readonly GeoJSON.Position[]) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [u, v] = ring[(i + 1) % ring.length]
      return sum + (x - ring[0][0]) * (v - ring[0][1]) - (u - ring[0][0]) * (y - ring[0][1])
    }, 0),
  ) / 2

/** Somewhere on a floor, in a hall or a room and clear of its walls. A large one is as much more likely as it is larger. */
export function chanceOn(floor: Pick<FloorOnMap, 'areas'>, random: () => number): At | undefined {
  const places = floor.areas.features.flatMap(({ properties: { part }, geometry }) =>
    part === 'room' || part === 'hall'
      ? geometry.coordinates.map((rings) => ({ rings, size: shoelace(rings[0]) }))
      : [],
  )
  const all = places.reduce((sum, { size }) => sum + size, 0)
  for (let tries = 0; tries < 60 && all; tries++) {
    let left = random() * all
    const { rings } = places.find(({ size }) => (left -= size) <= 0) ?? places[0]
    const [west, east, south, north] = [0, 1].flatMap((k) => {
      const those = rings[0].map((at) => at[k])
      return [Math.min(...those), Math.max(...those)]
    })
    const [lng, lat] = [west + random() * (east - west), south + random() * (north - south)]
    if (!pointInPolygons(lng, lat, [rings])) continue
    if (Math.min(...clearRound(floor, lng, lat)) < ROOM) continue
    return { lng, lat, bearing: lookFrom(floor, lng, lat, random() * 360) }
  }
}

/** Somewhere outdoors beside a building, looking at it. */
export function chanceOutdoors(outlines: Outlines, random: () => number): At | undefined {
  const some = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
  for (let tries = 0; tries < 60 && outlines.features.length; tries++) {
    const [x, y] = some(some(some(outlines.features).geometry.coordinates)[0])
    const [way, far] = [random() * 2 * Math.PI, 10 + random() * 25]
    const [lng, lat] = [x + (Math.sin(way) * far) / DEGREE[0], y + (Math.cos(way) * far) / DEGREE[1]]
    if (!buildingAt(outlines, lng, lat)) return { lng, lat, bearing: ((way * 180) / Math.PI + 180) % 360 }
  }
}

/** One time in three it is outdoors. */
const OUT = 1 / 3
export const chanceFloor = (storeys: readonly Storey[], random: () => number): Storey | undefined =>
  random() < OUT ? undefined : storeys[Math.floor(random() * storeys.length)]
