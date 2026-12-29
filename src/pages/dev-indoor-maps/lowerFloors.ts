import type { Campus, Place } from './campus'
import type { Destination } from './campusJourney'
import type { XY } from './walking'

// Same local metres as lower_levels.py. A branch ends on the corridor side
// of a door. Unlabelled turns only shape the path, never appear in search.
type Node = [x: number, y: number, parent?: string, label?: string]
type Transfer = {
  foot: string
  stairs?: string
  via: string
  /** The lift's name in the drawings, where there are no stairs. */
  lift?: string
  // From the upper landing to the visitor worker's actual route endpoint.
  upper: XY[]
}
export type Hall = {
  building: '05' | '09'
  nodes: Record<string, Node>
  transfers: Transfer[]
}

// The two Library stairs have separate lobbies. There is no evidenced
// public crossing through the intervening plant rooms.
export const lowerHalls: Hall[] = [
  {
    building: '05',
    nodes: {
      '05-003': [7.85, 8.42, undefined, 'East lobby'],
      east: [7.58, 8.42, '05-003'],
      lift: [7.58, 7.75, 'east'],
      turn: [7.58, 8.76, 'east'],
      '05-S001': [4.8, 8.76, 'turn', 'East stairs'],
      foot: [3.4, 8.76, '05-S001'],
      '05-002': [7.85, 14.05, '05-003', 'Corridor'],
      '05-014': [7.42, 14.05, '05-002', 'Door'],
      '05-012': [7.85, 18.25, '05-002', 'Door'],
      south: [10, 8.42, '05-003'],
      '05-005': [10, 9.1, 'south', 'Door'],
      corner: [10, 3.28, 'south'],
      '05-004': [9.55, 3.28, 'corner', 'Door'],
    },
    transfers: [
      {
        foot: 'lift',
        lift: 'Lift 05 Library East',
        via: '05-143',
        upper: [
          [7.52, 7.9],
          [7.52, 8.371],
          [5.485, 8.371],
        ],
      },
      {
        foot: 'foot',
        stairs: '05-S001',
        via: '05-143',
        upper: [
          [3.42, 7],
          [4.2, 7],
          [5.485, 8.371],
        ],
      },
    ],
  },
  {
    building: '05',
    nodes: {
      '05-010': [54.4, 21.41, undefined, 'West lobby'],
      bend: [52.95, 21.41, '05-010'],
      '05-009': [52.95, 19.2, 'bend', 'Door'],
      north: [55.69, 21.41, '05-010'],
      '05-013': [55.69, 21.85, 'north', 'Door'],
      west: [56.86, 21.41, 'north'],
      lift: [56.86, 20.8, 'west'],
      '05-S003': [59.8, 21.41, 'west', 'West stairs'],
      foot: [60.95, 21.41, '05-S003'],
    },
    transfers: [
      {
        foot: 'lift',
        lift: 'Lift Library',
        via: '05-130',
        upper: [
          [56.694, 21.356],
          [56.694, 23.1],
          [55.024, 23.1],
        ],
      },
      {
        foot: 'foot',
        stairs: '05-S003',
        via: '05-S103',
        upper: [
          [61, 19.55],
          [59.5, 19.55],
          [59.5, 21.602],
          [58.223, 21.602],
        ],
      },
    ],
  },
  {
    building: '09',
    nodes: {
      '09-104': [29.42, 14.95, undefined, 'Main corridor'],
      west: [26.96, 14.95, '09-104'],
      '09-130': [26.96, 14.52, 'west', 'Door'],
      '09-151': [17, 14.95, 'west', 'Corridor'],
      bend: [6.95, 14.95, '09-151'],
      '09-152': [6.95, 9, 'bend', 'Corridor'],
      turn: [6.95, 7, '09-152'],
      '09-141': [10, 7, 'turn', 'Corridor'],
      '09-153': [5.82, 7.4, 'turn', 'Door'],
      '09-140': [10, 7.55, '09-141', 'Door'],
      '09-142': [10.26, 6.54, '09-141', 'Door'],
      near: [13, 7, '09-141'],
      '09-138': [12.85, 7.55, 'near', 'Door'],
      '09-143': [13.23, 6.54, 'near', 'Door'],
      mid: [14.9, 7, 'near'],
      '09-136': [14.53, 7.55, 'mid', 'Door'],
      '09-144': [15.3, 6.54, 'mid', 'Door'],
      '09-132': [18.74, 7, 'mid', 'Corridor'],
      '09-135': [18.74, 7.55, '09-132', 'Door'],
      '09-145': [19.78, 6.54, '09-132', 'Door'],
      far: [20.95, 7, '09-132'],
      '09-133': [20.95, 7.55, 'far', 'Door'],
      '09-146': [21.95, 6.54, 'far', 'Door'],
      landing: [7.74, 6, 'turn'],
      '09-S101': [7.74, 4.55, 'landing', 'West stairs'],
      foot: [7.74, 4.15, '09-S101'],
      // The lower lift door is on the opposite side of the shaft.
      junction: [33.56, 14.95, '09-104'],
      northDoor: [33.56, 12.82, 'junction'],
      '09-118': [33.38, 12.82, 'northDoor', 'Door'],
      southDoor: [33.56, 11.02, 'northDoor'],
      '09-116': [34.07, 11.02, 'southDoor', 'Door'],
      southBend: [33.56, 9.2, 'southDoor'],
      '09-120': [33.44, 8.73, 'southBend', 'Door'],
      branch: [32.06, 9.2, 'southBend'],
      '09-126': [32.06, 7, 'branch', 'Corridor'],
      inner: [32.06, 5.27, '09-126'],
      '09-122': [31.56, 4.97, 'inner', 'Door'],
      '09-123': [32.37, 4.98, 'inner', 'Door'],
      innerTurn: [30.54, 5.27, 'inner'],
      '09-121': [30.22, 4.97, 'innerTurn', 'Door'],
      '09-119': [30.54, 5.62, 'innerTurn', 'Door'],
      '09-117': [29.42, 9.2, 'branch', 'Lift lobby'],
      lift: [29.42, 9.55, '09-117'],
      north: [34.4, 14.95, 'junction'],
      '09-101': [34.4, 16.05, 'north', 'Door'],
      centre: [37.92, 14.95, 'north'],
      '09-102': [37.92, 15.42, 'centre', 'Door'],
      east: [39.69, 14.95, 'centre'],
      '09-100': [39.69, 15.42, 'east', 'Door'],
      end: [48.15, 14.95, 'east'],
      '09-S102': [49.7, 14.95, 'end', 'East stairs'],
      straight: [50.2, 14.95, '09-S102'],
      corner: [48.15, 13.43, 'end'],
      '09-112': [47.9, 13.32, 'corner', 'Door'],
      '09-105': [50.5, 13.43, 'corner', 'East lobby'],
      // Round the west end of the lobby's south wall.
      wallEnd: [48.35, 11.99, 'corner'],
      alcove: [50.5, 11.55, 'wallEnd'],
      '09-107': [48.41, 10.65, 'wallEnd', 'Door'],
      door: [52.83, 11.55, 'alcove'],
      '09-106': [52.83, 10.55, 'door', 'Door'],
    },
    transfers: [
      {
        foot: 'lift',
        lift: 'Lift 09',
        via: '09-218-1',
        upper: [
          [29.36, 13.85],
          [29.359, 14.317],
        ],
      },
      {
        foot: 'foot',
        stairs: '09-S101',
        via: '09-S201',
        upper: [
          [6.73, 2.08],
          [6.73, 0.4],
          [6.729, -0.346],
        ],
      },
      {
        foot: 'straight',
        stairs: '09-S102',
        via: '09-S202',
        upper: [
          [50.35, 14.92],
          [48.11, 14.916],
        ],
      },
    ],
  },
]

export function onCampus(hall: Hall, [x, y]: XY): XY {
  const [u, v, a, b] =
    hall.building === '05' ? [56.756, 25.775, 0.27179, -0.962357] : [31.682, -62.076, 0.960151, -0.279482]
  return [u + a * x + b * y, v + b * x - a * y]
}

const places = new Map<string, { place: Place; hall: Hall }>()
for (const hall of lowerHalls) {
  for (const [name, [x, y, , label]] of Object.entries(hall.nodes)) {
    if (!label) continue
    const building = hall.building
    const key = 'lower-' + name
    const description =
      (building === '05' ? 'Library' : 'Building 09') + ' · Lower floor · ' + label + ' · Check access'
    places.set(key, { hall, place: { key, name, building, description, floor: 'B', local: onCampus(hall, [x, y]) } })
  }
}
export function lowerHall(item?: Destination) {
  return item && 'key' in item ? places.get(item.key)?.hall : undefined
}

export function withLowerFloors(campus: Campus): Campus {
  const { directory, manifest } = campus
  const buildings = manifest.buildings?.map((b) =>
    lowerHalls.some((h) => h.building === b.id) && !b.floors.includes('B')
      ? { ...b, floors: [...b.floors, 'B' as const] }
      : b,
  )
  return {
    ...campus,
    manifest: { ...manifest, buildings },
    directory: {
      count: directory.count + places.size,
      get: (key) => places.get(key)?.place ?? directory.get(key),
      pick: (number, floor) =>
        directory.pick(number, floor) ?? (floor === 'B' ? places.get('lower-' + number)?.place : undefined),
      search(query, limit) {
        const found = directory.search(query, limit)
        const q = query.trim().toLowerCase()
        const code = q.replace(/[\s-]/g, '')
        const lower = q.includes('lower') || q.includes('basement')
        if (!lower && !/^(05|09)[s01]/.test(code)) return found
        const matches = Array.from(places.values(), ({ place }) => place).filter((p) => {
          if (!lower) return p.name.toLowerCase().replace('-', '').startsWith(code)
          const text = (p.name + ' basement ' + p.description).toLowerCase()
          return q.split(/\s+/).every((word) => text.includes(word))
        })
        return [...matches, ...found].slice(0, limit)
      },
    },
  }
}
