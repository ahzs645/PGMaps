import { createOutdoorRouter } from '@pgmaps/geo-toolkit/indoor'
import { sportRoom, sportStop } from './sportCentre'
import { isSportArea } from './roomLabels'
import type { DrawingConnection } from './interiorDrawing'
import type { Profile } from './campus'
import { distanceText, type XY, type Stop, type Walking } from './walking'

export const levels = {
  '14-1': 'Lower',
  '14-2': 'Main',
  '14-3': 'Upper',
  '11-1': 'Level 1',
  '11-2': 'Level 2',
}
export type FacilityLevel = keyof typeof levels
export type Facility = '14' | '11'
export const forestryNode = 'n0295'
export function forestryStop(network: Walking): Stop {
  return {
    id: forestryNode,
    node: forestryNode,
    name: 'Enhanced Forestry Laboratory · L16 path',
    coordinate: network.point(forestryNode),
  }
}

// The front door, at the end of the greenhouse aisle by Campus Ring Road.
// This is separate from the end of L16. Neither stop grants entry.
export const labDoor: XY = [-122.8156345, 53.8932276]
export const facilityName = (code: Facility) =>
  code === '14' ? 'Northern Sport Centre' : 'Enhanced Forestry Laboratory'
export const accessNote = (code: Facility) =>
  code === '14' ? 'Check in at reception. Some areas require a fob.' : 'Arrange lab access before visiting.'
export type FacilityStop = Stop & { facility: Facility; level: FacilityLevel }
export function isFacility(value: unknown): value is FacilityStop {
  return !!value && typeof value === 'object' && 'facility' in value
}
type FacilityPath = {
  level: FacilityLevel
  points: XY[]
  /** Heights relative to this cutaway, independent of the travel distance. */
  rise?: number[]
}
export type FacilitySection = FacilityPath & { transfer?: string; arrival?: FacilityPath }
type Vertex = { level: FacilityLevel; at: XY; name?: string }
type Edge = {
  id: string
  from: string
  to: string
  lengthMetres: number
  points: XY[]
  transfer?: DrawingConnection
  flights?: [FacilityPath, FacilityPath]
}
const nodes = new Map<string, Vertex>()
const edges: Edge[] = []
function level(floor: FacilityLevel) {
  return (key: string, x: number, z: number, name?: string) => nodes.set(key, { level: floor, at: [x, z], name })
}
function walk(from: string, to: string, ...bends: XY[]) {
  const a = nodes.get(from)!,
    b = nodes.get(to)!
  if (a.level !== b.level) throw Error('Missing floor connection')
  const points = [a.at, ...bends, b.at]
  const lengthMetres = points.slice(1).reduce((m, [x, y], i) => m + Math.hypot(x - points[i][0], y - points[i][1]), 0)
  edges.push({ id: from + '-' + to, from, to, points, lengthMetres })
}
function connect(id: string, from: string, to: string, title: string, kind: DrawingConnection['kind'] = 'stairs') {
  const a = nodes.get(from)!,
    b = nodes.get(to)!
  // Approximate travel between landings. Court stairs span two levels.
  const lengthMetres = Math.abs(+a.level[3] - +b.level[3]) * (kind === 'stairs' ? 8 : 4)
  const edge: Edge = {
    id,
    from,
    to,
    lengthMetres,
    points: [],
    transfer: { id, title, kind, at: a.at, to: b.level, reason: 'Estimated landing positions.' },
  }
  edges.push(edge)
  return edge
}

// The diagonal break on Lower cuts the left return flight. Both plans
// show that flight. Join their lines on the same tread beyond the break,
// turning around opposite ends of the divider. There is no Main door.
function courtStair(id: string, from: string, to: string, title: string, left: number, right: number) {
  const low = nodes.get(from)!.at
  const high = nodes.get(to)!.at
  const shared: XY = [left, 6.25]
  const edge = connect(id, from, to, title)
  // At the east doors, cross the level landing to reach the right flight.
  const approach = (door: XY): XY[] => (door[0] === right ? [door] : [door, [right, door[1]]])
  const entry = approach(low)
  const exit = approach(high)
  // Three flights span the two 4 m storeys. Allow one riser for the
  // straight lines to clear the nosings. Meet at the same absolute height.
  const rise = 8 / 3
  const step = rise / 10
  const sharedHeight = rise + step + (rise * (8.6 - shared[1])) / (8.6 - 5.4)
  edge.flights = [
    {
      level: '14-1',
      points: [...entry, [right, 5.4], [right, 8.6], [right, 9.1], [left, 9.1], [left, 8.6], shared],
      rise: [...entry.map(() => 0), step, rise + step, rise, rise, rise + step, sharedHeight],
    },
    {
      level: '14-3',
      points: [...exit, [right, 8.6], [right, 5.4], [right, 4.75], [left, 4.75], [left, 5.4], shared],
      rise: [...exit.map(() => 0), step, step - rise, -rise, -rise, step - rise, sharedHeight - 8],
    },
  ]
}

function transferSection(edge: Edge, start: Vertex): FacilitySection {
  const transfer = edge.id
  if (!edge.flights) return { level: start.level, points: [], transfer }
  const [lower, upper] = edge.flights
  const [leave, reach] = start.level === lower.level ? [lower, upper] : [upper, lower]
  return {
    ...leave,
    transfer,
    arrival: { level: reach.level, points: [...reach.points].reverse(), rise: reach.rise?.slice().reverse() },
  }
}

// Local metres. Only explicitly listed destinations have a public label.
// The main entrance has exactly one way in, through the check-in point.
const main = level('14-2')
main(sportRoom, -15.2, 63.5)
main('14-204', -5.9, 59.8, 'Entrance lobby')
// Meet the front of the counter. Its label sits on the staff side.
main('14-206', -1.7, 55.9, 'Reception and ticket desk')
// July 2024 NSC brochure, Ground Level. These keys identify public
// areas, without assigning room numbers to individual offices or bays.
main('junction', 3.7, 49.5)
main('14-STUDIO', 4.6, 52.65, 'Workout studio')
main('14-CIRCUIT', 7.5, 44.1, 'Weights and circuit training')
main('officeJunction', 22.4, 53.4)
main('14-OFFICES', 19.8, 63.5, 'Offices')
main('14-PHYSIO', 27, 54, 'Physiotherapy and sport medicine')
main('14-WEIGHTS', 5.5, 31.4, 'Weight room')
main('14-WC-EAST', 7.7, -14, 'Washroom · Gymnasium side')
main('14-WC-WEST', -7.1, -14, 'Washroom · Field house side')
main('hall', 5.7, 39)
main('central', 3.5, 38.5)
main('lift', 7.5, 38.7)
main('west', -11.5, 38.2)
main('east', 8.5, 34.8)
main('westHall', -7.8, 35)
main('westSquash', -7.8, 0.5)
main('squash', 8.4, 0.5)
main('eastCourtDoor', 3.8, 0.5)
main('westCourtDoor', -2.7, 0.5)
main('14-270', 3.8, 1.3, 'Squash court')
main('14-268', -2.7, 1.3, 'Squash court')
main('north', -3.9, -24.6)
// The north stair enclosure is cut away. End the floor walks at its
// approaches and leave the travel inside the enclosure to the transfer.
main('northHigh', 4.75, -19.6)
main('northWestHall', -7.8, -18.8)
main('northEastHall', 4.75, -18.8)
main('weightDoor', 8.5, 31.4)
main('eastAisle', 8.4, -14)
main('westAisle', -7.8, -14)
walk(sportRoom, '14-204', [-11.8, 64.4], [-10.8, 64.7])
walk('14-204', '14-206')
walk('14-206', 'junction', [0.5, 56.4], [1.4, 55.9], [2.6, 53.3])
walk('junction', 'hall', [4.4, 44])
walk('junction', '14-STUDIO', [4.6, 51])
walk('junction', '14-CIRCUIT', [5.7, 48.3], [7.3, 47.4])
walk('junction', 'officeJunction', [5.3, 49.4], [7.2, 49.4], [20, 52.8])
walk('officeJunction', '14-OFFICES')
walk('officeJunction', '14-PHYSIO')
walk('hall', 'central')
walk('hall', 'lift')
walk('hall', 'east', [6, 35])
walk('hall', 'westHall', [5, 35])
walk('westHall', 'west', [-7.3, 37.3], [-7.3, 38], [-10, 38])
walk('westHall', 'westSquash')
walk('east', 'weightDoor')
walk('weightDoor', '14-WEIGHTS')
walk('weightDoor', 'squash')
// The three cross corridors link both side aisles. Use the centre of
// the viewing aisle for through traffic, with short spurs to each court.
walk('squash', 'eastCourtDoor')
walk('eastCourtDoor', '14-270')
walk('eastCourtDoor', 'westCourtDoor')
walk('westCourtDoor', '14-268')
walk('westCourtDoor', 'westSquash')
walk('squash', 'eastAisle')
walk('eastAisle', '14-WC-EAST')
walk('eastAisle', 'northEastHall', [8.4, -18.8])
walk('northEastHall', 'northHigh')
walk('northEastHall', 'northWestHall')
walk('westSquash', 'westAisle')
walk('westAisle', '14-WC-WEST')
walk('westAisle', 'northWestHall')
walk('northWestHall', 'north', [-7.8, -24.6])

const lower = level('14-1')
lower('westLow', -9.8, 38.5)
lower('centralLow', 1.7, 38.6)
lower('northLow', -3.9, -24.6)
lower('liftLow', 7.5, 38.7)
lower('14-142', 5.5, 38.8, 'Elevator lobby')
lower('cross', 2.2, 36)
lower('courtAisle', 2.2, 19.8)
lower('14-CHANGE', 2.2, 4.5, 'Change rooms')
lower('14-102', 10.5, 19.8, 'Gymnasium')
lower('14-104', -8, 34, 'Field house')
lower('westCourt', -70, 4.8)
lower('eastCourt', 45.1, 4.8)
walk('centralLow', '14-142', [2.4, 38.8])
walk('liftLow', '14-142')
walk('14-142', 'cross', [2.2, 37.2])
walk('cross', 'courtAisle')
walk('courtAisle', '14-102')
walk('courtAisle', '14-CHANGE')
walk('cross', '14-104', [-6.8, 36])
// Enter the west stair by the double doors beside the field house.
walk('14-104', 'westLow', [-8.35, 37.3], [-8.35, 38.5])
walk('14-104', 'northLow', [-8, -19], [-8.3, -22.6], [-8.3, -24.6])
walk('14-104', 'westCourt', [-12, 34], [-67, 4.8])
walk('14-102', 'eastCourt', [42, 4.8])

const upper = level('14-3')
upper('centralHigh', 2.6, 40.95)
upper('northTop', 4.8, -22)
upper('northTrack', 4.8, -20)
upper('liftHigh', 7.5, 38.7)
upper('14-302', 5, 39.7, 'Elevator lobby')
upper('lobbyTurn', 3.75, 39.7)
upper('14-304', -1.8, 34, 'Training track')
upper('14-306', -59.7, 33, 'Cardio equipment · Field house end')
upper('14-308', 38.7, 33, 'Cardio equipment · Gymnasium end')
upper('14-310', 40.4, -12.5, 'Multipurpose gym')
upper('14-312', -65, -12.4, 'Multipurpose gym')
upper('westTop', -70, 9)
upper('eastTop', 45.1, 9)
// The return flight opens into the lift lobby. Both approaches leave
// through the same double doors, never through the side of the flight.
walk('centralHigh', 'lobbyTurn', [3.75, 40.95])
walk('liftHigh', '14-302')
walk('14-302', 'lobbyTurn')
walk('lobbyTurn', '14-304', [3.75, 35])
walk('14-304', '14-306', [-49, 34])
walk('14-304', '14-308', [30, 34])
walk('14-306', 'westTop', [-60, 28], [-66, 20], [-67, 9])
walk('14-308', 'eastTop', [42, 25], [42, 9])
walk('14-310', 'eastTop', [42, 0], [42, 9])
walk('14-312', 'westTop', [-67, 0], [-67, 9])
walk('14-312', 'northTrack', [-55, -19], [-43, -20])
walk('14-310', 'northTrack', [31, -19], [21, -20])
walk('northTrack', 'northTop')
connect('west', 'westLow', 'west', 'West stair')
connect('central-lower', 'centralLow', 'central', 'Central stair')
connect('central-upper', 'central', 'centralHigh', 'Central stair')
connect('north-lower', 'northLow', 'north', 'North stair')
connect('north-upper', 'northHigh', 'northTop', 'North stair')
courtStair('court-west', 'westCourt', 'westTop', 'West court stair', -71.35, -70)
courtStair('court-east', 'eastCourt', 'eastTop', 'East court stair', 45.1, 46.5)
connect('lift-lower', 'liftLow', 'lift', 'Lobby elevator', 'elevator')
connect('lift-upper', 'lift', 'liftHigh', 'Lobby elevator', 'elevator')

// Stay on the corridor side of the offices. Never route through labs.
const first = level('11-1')
first('entry', -5.7, 20.4)
first('11-121', 0.5, -15.9, 'Lobby')
first('11-120', 0.6, -12, 'Corridor')
first('11-101A', 3, -5.9, 'Foyer')
first('11-110', 4.15, -5.5, 'Washroom')
first('labLow', -1.65, -14.95)
first('corridor', 0.6, -5.6)
walk('entry', 'corridor', [-5.7, -5.6])
walk('corridor', '11-101A', [3, -5.6])
walk('corridor', '11-120')
walk('11-120', '11-121')
walk('11-101A', '11-110')
// The stair doors are perpendicular. Start and finish the transfer at
// the landings, rather than drawing level walks along the stair flights.
walk('11-121', 'labLow', [0.1, -14.95])
const second = level('11-2')
second('labHigh', -0.1, -16.1)
// A separate approach at each door keeps passing trips in the corridor.
function office(id: string, x: number, z: number, name = 'Office entrance') {
  const hall = 'by-' + id
  second(hall, 0.65, z)
  second(id, x, z, name)
  walk(hall, id)
  return hall
}
const by202 = office('11-202', 1.1, -14.05)
second('11-201', 0.65, -12.6, 'Upper corridor')
const by207 = office('11-207', 0.2, -11.45, 'Research office entrance')
const by203 = office('11-203', 1.1, -10.75)
const by206 = office('11-206', 0.2, -10.15)
const by204 = office('11-204', 1.1, -9.4)
second('11-205', 0.75, -9.05, 'Washroom')
walk('labHigh', by202, [0.75, -16.1], [0.75, -14.8])
walk(by202, '11-201')
walk('11-201', by207)
walk(by207, by203)
walk(by203, by206)
walk(by206, by204)
walk(by204, '11-205')
connect('lab-stair', 'labLow', 'labHigh', 'Lab stair')

export const destinations = [...nodes.entries()].flatMap(([id, v]) =>
  v.name ? [{ id, level: v.level, at: v.at, name: v.name }] : [],
)
export function facilityPlace(network: Walking, id: string): FacilityStop | undefined {
  const item = destinations.find((p) => p.id === id.toUpperCase())
  if (!item) return
  const facility = item.level.startsWith('14') ? '14' : '11'
  return {
    ...(facility === '14' ? sportStop : forestryStop(network)),
    id: item.id,
    name: isSportArea(item.id) ? item.name : item.id + ' · ' + item.name,
    facility,
    level: item.level,
  }
}
export function connections(level: FacilityLevel) {
  return edges.flatMap(({ transfer, from, to }) => {
    if (!transfer) return []
    const a = nodes.get(from)!,
      b = nodes.get(to)!
    if (a.level === level) return [transfer]
    if (b.level === level) return [{ ...transfer, at: b.at, to: a.level }]
    return []
  })
}
/** The lift and stairs of these two buildings, once for each floor that one stops at. */
export const facilityPlaces = () =>
  edges.flatMap(({ transfer, from, to }) =>
    transfer ? [from, to].map((id) => ({ transfer, level: nodes.get(id)!.level, at: nodes.get(id)!.at })) : [],
  )
const route = createOutdoorRouter(edges, () => 'provisional')
const stairs = new Set(edges.filter((e) => e.transfer?.kind === 'stairs').map((e) => e.id))
const elevators = new Set(edges.filter((e) => e.transfer?.kind === 'elevator').map((e) => e.id))
export const entranceKey = (code: Facility) => (code === '14' ? sportRoom : 'entry')
/** How a lift or stair of these two buildings is written where it is marked as out of service. */
export const facilityClimb = (level: FacilityLevel, { kind, title }: Pick<DrawingConnection, 'kind' | 'title'>) =>
  kind === 'elevator' ? { lift: title } : { stairs: level.slice(0, 2) + ' ' + title }
export function facilityJourney(
  code: Facility,
  from: string,
  to: string,
  profile: Profile,
  lift: boolean,
  out?: (climb: { lift: string } | { stairs: string }) => boolean,
) {
  if (profile === 'strict') throw Error('These floor routes are estimates. No verified accessible route is available.')
  if (from === to) throw Error('Choose a different starting point or destination.')
  const broken = edges.flatMap(({ id, from, transfer }) =>
    transfer && out?.(facilityClimb(nodes.get(from)!.level, transfer)) ? [id] : [],
  )
  const go = (closed: ReadonlySet<string>) =>
    route({ node: from }, { node: to }, { includeProvisional: true, closed: new Set([...closed, ...broken]) })
  const result =
    go(profile === 'nosteps' || (lift && code === '14') ? stairs : elevators) ??
    // With its usual stairs or lift out of service, a person who can take either takes the other.
    (broken.length && profile === 'walk' ? go(new Set()) : undefined)
  if (!result && broken.length) throw Error('The lift or stairs between these levels are out of service.')
  if (!result)
    throw Error('No stair-free connection is mapped between these levels. Contact the facility before visiting.')
  const steps: { facility: FacilitySection; message: string; metres?: number }[] = []
  let points: XY[] = [],
    metres = 0,
    current = from
  function flush(title: string) {
    if (points.length > 1)
      steps.push({
        facility: { level: nodes.get(current)!.level, points },
        message: title + ' · ' + distanceText(metres),
        metres,
      })
    points = []
    metres = 0
  }
  for (const { edge, to: next } of result.links) {
    const a = nodes.get(current)!,
      b = nodes.get(next)!
    if (edge.transfer) {
      const { title } = edge.transfer
      flush('Walk to the ' + title.toLowerCase())
      steps.push({
        facility: transferSection(edge, a),
        message:
          'Take the ' + title.toLowerCase() + ' to ' + levels[b.level] + (edge.flights ? ' via the landings' : ''),
      })
    } else {
      const line = edge.to === next ? edge.points : [...edge.points].reverse()
      points.push(...line.slice(points.length ? 1 : 0))
      metres += edge.lengthMetres
    }
    current = next
    if (next === '14-206' && from !== sportRoom && to === sportRoom) flush('Pass reception')
    else if (next === '14-206') flush('Check in at reception · 14-206')
  }
  flush(
    to === entranceKey(code)
      ? 'Exit to the campus path'
      : 'Continue to ' + nodes.get(to)!.name + (isSportArea(to) ? '' : ' · ' + to),
  )
  if (code === '11' && from === 'entry') steps[0].message = 'Enter only with permission · ' + steps[0].message
  return {
    metres: result.metres,
    steps,
    warnings: [accessNote(code)],
  }
}

/** Expose the same bends and split flights the facility router uses for directions. */
export function facilityPaths(): (FacilityPath & { kind?: 'doors' | 'entrances' })[] {
  const degree = new Map<string, number>()
  for (const { from, to } of edges) for (const id of [from, to]) degree.set(id, (degree.get(id) ?? 0) + 1)
  const terminal = (id: string) => nodes.get(id)?.name && degree.get(id) === 1
  return edges.flatMap((edge) => {
    if (edge.flights)
      return edge.flights.flatMap((flight) => [
        flight,
        { level: flight.level, points: flight.points.slice(-1), rise: flight.rise?.slice(-1) },
      ])
    const a = nodes.get(edge.from)!
    if (!edge.transfer) {
      const kind =
        edge.from === sportRoom || edge.from === 'entry'
          ? ('entrances' as const)
          : terminal(edge.from) || terminal(edge.to)
            ? ('doors' as const)
            : undefined
      return [{ level: a.level, points: edge.points, kind }]
    }
    return [a, nodes.get(edge.to)!].map(({ level, at }) => ({ level, points: [at] }))
  })
}
