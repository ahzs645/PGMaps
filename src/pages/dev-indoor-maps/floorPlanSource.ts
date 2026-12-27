/** What the floor plan pages draw, from the campus map's own data. No DOM. */
import rawForestry from './unbc-187629.geojson?raw'
import rawSport from './unbc-187677.geojson?raw'
import type { FittedTransformation } from '../dev-georeference/transforms'
import { city } from './alignment'
import type { Floor } from './campus'
import { entranceCandidates } from './entrances'
import { facilityDoors } from './facilityDoors'
import { facilityPaths } from './facilityRoutes'
import type { PlanExit, PlanSymbol, Site } from './floorPlan'
import type { Point } from '@/lib/mapSheet/drawOps'
import { storeyName, venueFrame, venueNames, venueOf } from './mapFloors'
import type { ModelRoom } from './modelNumbers'
import type { Walking, XY } from './walking'

/** Each door outdoors, from its room to the sill. */
export function planExits(network: Walking, waysOut = true): PlanExit[] {
  return [
    ...entranceCandidates(network).flatMap(({ floor, x, z, via, sill }): PlanExit[] =>
      via && sill ? [{ floor: floor as Floor, points: [[x, z], ...(via.slice(0, sill) as XY[])] }] : [],
    ),
    ...facilityPaths()
      .filter((path) => path.kind === 'entrances')
      .map(({ level, points }): PlanExit => ({ floor: level, points: [...points].reverse() })),
    ...facilityDoors
      .filter(({ exit }) => waysOut || !exit)
      .map(({ level, inside, sill }): PlanExit => ({ floor: level, points: [inside, sill] })),
  ]
}

/** The ways in on the ground, as longitudes and latitudes: each sill, and a point on the way in from it. */
export const outsideDoors = (network: Walking, fit: FittedTransformation) =>
  planExits(network, false).map(({ floor, points }) => {
    const frame = venueFrame(venueOf(floor), fit)
    const [inside, at] = points.slice(-2).map(([x, z]) => frame.at(x, z))
    return { floor, at, inside }
  })

type RoadPacket = GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Polygon, { category: string }>

export function planSite(
  { network, modelRooms }: { network: Walking; modelRooms: readonly ModelRoom[] },
  fit: FittedTransformation,
  roads: RoadPacket,
  symbols: readonly PlanSymbol[] = [],
): Site {
  const frame = venueFrame('main', fit)
  const [lng, lat] = frame.at(0, 0)
  const north = 111320
  const east = north * Math.cos((lat * Math.PI) / 180)
  const local = ([x, y]: readonly number[]): Point => [(x - lng) * east, (lat - y) * north]
  const middle = (ring: Point[]): Point => {
    const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])]
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  }
  const others = [
    [rawSport, venueNames['14']],
    [rawForestry, venueNames['11']],
  ].map(([raw, name]) => {
    const feature = JSON.parse(raw) as GeoJSON.Feature<GeoJSON.Polygon>
    return { name, rings: feature.geometry.coordinates.map((ring) => ring.map(local)) }
  })
  const doors = entranceCandidates(network).filter((door) => door.via && door.sill)
  // Some doors have the room's number there, or the building's.
  const called = new Map(
    doors.filter(({ building }) => /[a-z]{3}/i.test(building)).map((door) => [door.room.slice(0, 2), door.building]),
  )
  // The room nearest the middle of all of them, which is inside however the building bends.
  const rooms = new Map<string, ModelRoom[]>()
  for (const room of modelRooms) {
    const id = room.number.slice(0, 2)
    rooms.set(id, [...(rooms.get(id) ?? []), room])
  }
  const centres = [...rooms].flatMap(([id, all]) => {
    if (!/^\d\d$/.test(id) || id === '14' || id === '11') return []
    const mean = [0, 1].map((i) => all.reduce((sum, room) => sum + room.at[i], 0) / all.length)
    const away = (room: ModelRoom) => Math.hypot(room.at[0] - mean[0], room.at[1] - mean[1])
    return [{ id, at: all.reduce((a, b) => (away(b) < away(a) ? b : a)).at }]
  })
  return {
    buildings: [{ rings: city.geometry.coordinates.map((ring) => ring.map(local)) }, ...others],
    names: [
      ...centres.map(({ id, at }) => ({ text: id, note: called.get(id), at: local(frame.at(...at)) })),
      ...others.map(({ name, rings }) => {
        const [text, note] = name.split(' · ')
        return { text, note, at: middle(rings[0]) }
      }),
    ],
    paths: network.walks.edges
      .filter((edge) => edge.sourceRoute)
      .map((edge) =>
        (network.drawnSection(edge.id, 0, 1) ?? [network.point(edge.from), network.point(edge.to)]).map(local),
      ),
    roads: roads.features
      .filter((road) => road.geometry.type === 'LineString' && ['road', 'loop'].includes(road.properties.category))
      .map((road) => (road.geometry as GeoJSON.LineString).coordinates.map(local)),
    exits: [
      ...doors.map(({ room, floor, via, sill }) => {
        const [x, z] = via![sill! - 1]
        return { name: room + ', floor ' + floor, at: local(frame.at(x, z)) }
      }),
      // The front doors of the Sport Centre and the Forestry Laboratory, as there is a name at each one.
      ...outsideDoors(network, fit)
        .filter(({ floor }, i, all) => venueOf(floor) !== 'main' && all.findIndex((d) => d.floor === floor) === i)
        .map(({ floor, at }) => ({ name: venueOf(floor) + ', ' + storeyName(floor).toLowerCase(), at: local(at) })),
    ],
    symbols: symbols.flatMap((symbol) =>
      symbol.floor === 'outdoors' ? [{ ...symbol, position: local(symbol.position) as XY }] : [],
    ),
  }
}
