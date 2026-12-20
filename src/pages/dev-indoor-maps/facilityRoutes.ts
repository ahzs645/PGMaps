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

// The candidate lobby door is on the east face of City outline 187629.
// This is separate from the end of L16. Neither stop grants entry.
export const labDoor: XY = [-122.8156345, 53.8932276]
export const facilityName = (code: Facility) =>
  code === '14' ? 'Northern Sport Centre' : 'Enhanced Forestry Laboratory'
export const accessNote = (code: Facility) =>
  code === '14'
    ? 'Check in at reception. Some areas require a fob.'
    : 'Arrange lab access before visiting. No elevator has been confirmed.'
export type FacilityStop = Stop & { facility: Facility; level: FacilityLevel }
export function isFacility(value: unknown): value is FacilityStop {
  return !!value && typeof value === 'object' && 'facility' in value
}
export type FacilitySection = { level: FacilityLevel; points: XY[]; transfer?: string }
type Vertex = { level: FacilityLevel; at: XY; name?: string }
type Edge = { id: string; from: string; to: string; lengthMetres: number; points: XY[]; transfer?: DrawingConnection }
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
  edges.push({
    id,
    from,
    to,
    lengthMetres,
    points: [],
    transfer: { id, title, kind, at: a.at, to: b.level, reason: 'Estimated landing positions.' },
  })
}

// Local metres. Only explicitly listed destinations have a public label.
// The main entrance has exactly one way in, through the check-in point.
const main = level('14-2')
main(sportRoom, -15.2, 63.5)
main('14-204', -5.9, 59.8, 'Entrance lobby')
main('14-206', -1.9, 55.8, 'Reception and ticket desk')
// July 2024 NSC brochure, Ground Level. These keys identify public
// areas, without assigning room numbers to individual offices or bays.
main('junction', 3.7, 49.5)
main('14-STUDIO', 5.1, 52.5, 'Workout studio')
main('14-CIRCUIT', 7.5, 44.1, 'Weights and circuit training')
main('officeJunction', 22.4, 53.4)
main('14-OFFICES', 19.8, 63.5, 'Offices')
main('14-PHYSIO', 27, 54, 'Physiotherapy and sport medicine')
main('14-WEIGHTS', 5.5, 31.4, 'Weight room')
main('14-WC-EAST', 7.7, -14, 'Washroom · Gymnasium side')
main('14-WC-WEST', -7.1, -14, 'Washroom · Field house side')
main('hall', 5.7, 39)
main('central', 0.4, 38.6)
main('lift', 7.5, 38.7)
main('west', -11.5, 38.2)
main('east', 8.5, 34.8)
main('squash', 8.4, 1.3)
main('14-270', 3.8, 1.3, 'Squash court')
main('14-268', -2.7, 1.3, 'Squash court')
main('north', -3.1, -24.7)
main('northHigh', 0.3, -24.7)
main('weightDoor', 8.5, 31.4)
main('eastAisle', 8.4, -14)
main('westAisle', -7.8, -14)
walk(sportRoom, '14-204', [-11.8, 64.4], [-10.8, 64.7])
walk('14-204', '14-206')
walk('14-206', 'junction', [1, 56.2])
walk('junction', 'hall', [4.4, 44])
walk('junction', '14-STUDIO', [4.6, 51])
walk('junction', '14-CIRCUIT', [5.7, 48.3], [7.3, 47.4])
walk('junction', 'officeJunction', [5.3, 49.4], [7.2, 49.4], [20, 52.8])
walk('officeJunction', '14-OFFICES')
walk('officeJunction', '14-PHYSIO')
walk('hall', 'central', [2.8, 39.5])
walk('hall', 'lift')
walk('hall', 'east', [6, 35])
walk('hall', 'west', [5, 35], [-7, 35], [-7.3, 38], [-10, 38])
walk('east', 'weightDoor')
walk('weightDoor', '14-WEIGHTS')
walk('weightDoor', 'squash')
walk('squash', '14-270')
walk('14-270', '14-268')
walk('squash', 'eastAisle')
walk('eastAisle', '14-WC-EAST')
walk('eastAisle', 'northHigh', [8.4, -18.8], [4.8, -18.8], [4.8, -24.7])
walk('14-268', 'westAisle', [-7.8, 1.3])
walk('westAisle', '14-WC-WEST')
walk('westAisle', 'north', [-7.8, -24.7])

const lower = level('14-1')
lower('westLow', -11.9, 36.5)
lower('centralLow', 0.4, 38.6)
lower('northLow', -3.1, -24.7)
lower('liftLow', 7.5, 38.7)
lower('14-142', 5.5, 38.8, 'Elevator lobby')
lower('cross', 2.2, 34)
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
walk('cross', '14-104', [2.2, 36], [-6.8, 36])
walk('14-104', 'westLow', [-11.9, 34])
walk('14-104', 'northLow', [-8, -23], [-8, -24.7])
walk('14-104', 'westCourt', [-12, 34], [-67, 4.8])
walk('14-102', 'eastCourt', [42, 4.8])

const upper = level('14-3')
upper('centralHigh', 0.4, 38.6)
upper('northTop', 0.3, -24.7)
upper('liftHigh', 7.5, 38.7)
upper('14-302', 5, 39.7, 'Elevator lobby')
upper('14-304', -1.8, 34, 'Training track')
upper('14-306', -59.7, 33, 'Cardio equipment · Field house end')
upper('14-308', 38.7, 33, 'Cardio equipment · Gymnasium end')
upper('14-310', 40.4, -12.5, 'Multipurpose gym')
upper('14-312', -65, -12.4, 'Multipurpose gym')
upper('westTop', -70, 9)
upper('eastTop', 45.1, 9)
walk('centralHigh', '14-304', [0.3, 36.5])
walk('liftHigh', '14-302')
walk('14-302', '14-304', [3.3, 35])
walk('14-304', '14-306', [-49, 34])
walk('14-304', '14-308', [30, 34])
walk('14-306', 'westTop', [-60, 28], [-66, 20], [-67, 9])
walk('14-308', 'eastTop', [42, 25], [42, 9])
walk('14-310', 'eastTop', [42, 0], [42, 9])
walk('14-312', 'westTop', [-67, 0], [-67, 9])
walk('14-312', 'northTop', [-55, -19], [-43, -20], [4.7, -20], [4.7, -24.6])
walk('14-310', 'northTop', [31, -19], [21, -20], [4.7, -20], [4.7, -24.6])
connect('west', 'westLow', 'west', 'West stair')
connect('central-lower', 'centralLow', 'central', 'Central stair')
connect('central-upper', 'central', 'centralHigh', 'Central stair')
connect('north-lower', 'northLow', 'north', 'North stair')
connect('north-upper', 'northHigh', 'northTop', 'North stair')
connect('court-west', 'westCourt', 'westTop', 'West court stair')
connect('court-east', 'eastCourt', 'eastTop', 'East court stair')
connect('lift-lower', 'liftLow', 'lift', 'Lobby elevator', 'elevator')
connect('lift-upper', 'lift', 'liftHigh', 'Lobby elevator', 'elevator')

// Stay on the corridor side of the offices. Never route through labs.
const first = level('11-1')
first('entry', 0.5, -16.8)
first('11-121', 0.5, -15.9, 'Lobby')
first('11-120', 0.6, -12, 'Corridor')
first('11-101A', 3, -5.9, 'Foyer')
first('11-110', 4.2, -5.6, 'Washroom')
first('labLow', -3.8, -15.6)
walk('entry', '11-121')
walk('11-121', '11-120')
walk('11-120', '11-101A', [0.6, -5.9])
walk('11-101A', '11-110')
walk('11-121', 'labLow', [-1.2, -15.1], [-3.8, -15.1])
const second = level('11-2')
second('labHigh', -3.8, -15.6)
second('11-202', 0.9, -14.2, 'Office entrance')
second('11-201', 0.6, -12.6, 'Upper corridor')
second('11-203', 0.9, -10.9, 'Office entrance')
second('11-204', 0.9, -9.4, 'Office entrance')
second('11-205', 0.6, -9, 'Washroom')
second('11-206', 0, -9.5, 'Office entrance')
second('11-207', 0, -11.3, 'Research office entrance')
walk('labHigh', '11-202', [-3.8, -16.1], [0.9, -16.1])
walk('11-202', '11-201')
walk('11-201', '11-203')
walk('11-201', '11-207', [0.6, -11.3])
walk('11-203', '11-204')
walk('11-204', '11-205')
walk('11-204', '11-206')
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
const route = createOutdoorRouter(edges, () => 'provisional')
const stairs = new Set(edges.filter((e) => e.transfer?.kind === 'stairs').map((e) => e.id))
const elevators = new Set(edges.filter((e) => e.transfer?.kind === 'elevator').map((e) => e.id))
export const entranceKey = (code: Facility) => (code === '14' ? sportRoom : 'entry')
export function facilityJourney(code: Facility, from: string, to: string, profile: Profile, lift: boolean) {
  if (profile === 'strict') throw Error('These floor routes are estimates. No verified accessible route is available.')
  if (from === to) throw Error('Choose a different starting point or destination.')
  const result = route(
    { node: from },
    { node: to },
    { includeProvisional: true, closed: profile === 'nosteps' || (lift && code === '14') ? stairs : elevators },
  )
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
      const { title, id } = edge.transfer
      flush('Walk to the ' + title.toLowerCase())
      steps.push({
        facility: { level: a.level, points: [], transfer: id },
        message: 'Take the ' + title.toLowerCase() + ' to ' + levels[b.level],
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
