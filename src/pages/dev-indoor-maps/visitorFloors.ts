import type { DrawingCell, DrawingFloor } from './interiorDrawing'
import { connections, destinations, levels, type FacilityLevel } from './facilityRoutes'

/** A shape of the plan in millimetres, with holes. The triangles are by the corners' places in its rings, one after another. */
export type PlanShape = { rings: number[][]; faces: number[] }
/** Prepared on the registered CAD plans. All step dimensions in millimetres. */
type FacilitySteps = {
  thickness: number // depth of the exposed flights above this level
  tops: number[][] // height and four corners in plan
  sides: number[][] // lower and upper heights, then two ends in plan
  edges: number[][] // tread height and the two ends of its nosing
}
/** A level of the Northern Sport Centre or the Forestry Laboratory, from `facility_rooms.py`. */
export type FacilityPlan = {
  /** The floor, up to the walls and through the doorways. */
  floor: PlanShape[]
  walls: PlanShape[]
  counters: PlanShape[]
  /** The two jambs of each door, one after another. */
  doors: number[]
  roomDoors: number[]
  cells: DrawingCell[]
  steps: FacilitySteps
}
export type FacilityPlans = Record<FacilityLevel, FacilityPlan>

/** The heights of a wall, a door and a counter in the drawing, metres. */
const [WALL, DOOR, COUNTER] = [2.7, 2.1, 1.05]
type Point = readonly [x: number, z: number]
const pairs = (ring: readonly number[]) =>
  Array.from({ length: ring.length / 2 }, (_, i): Point => [ring[2 * i] / 1000, ring[2 * i + 1] / 1000])
const upright = ([x, z]: Point, [u, w]: Point, h: number) => [x, 0, z, u, 0, w, u, h, w, x, 0, z, u, h, w, x, h, z]
function level(shapes: readonly PlanShape[], h: number) {
  return shapes.flatMap(({ rings, faces }) => {
    const corners = pairs(rings.flat())
    if (faces.length % 3 || !faces.every((i) => i in corners)) throw Error('Invalid floor geometry')
    return faces.flatMap((i) => [corners[i][0], h, corners[i][1]])
  })
}
const outlines = (shapes: readonly PlanShape[]) =>
  shapes.flatMap(({ rings }) =>
    rings.flatMap((ring) => {
      const corners = pairs(ring)
      return corners.map((a, i) => [a, corners[(i + 1) % corners.length]] as const)
    }),
  )
const solid = (shapes: readonly PlanShape[], h: number) => [
  ...level(shapes, h),
  ...outlines(shapes).flatMap(([a, b]) => upright(a, b, h)),
]

function flights({ thickness, tops, sides, edges }: FacilitySteps) {
  const stairs: number[] = []
  const point = (x: number, z: number, y: number) => [x / 1000, y / 1000, z / 1000]
  function quad(a: number[], b: number[], c: number[], d: number[]) {
    stairs.push(...a, ...b, ...c, ...c, ...d, ...a)
  }
  for (const [h, x0, z0, x1, z1, x2, z2, x3, z3] of tops) {
    quad(point(x0, z0, h), point(x1, z1, h), point(x2, z2, h), point(x3, z3, h))
    const bottom = h - thickness
    if (bottom > 0) quad(point(x3, z3, bottom), point(x2, z2, bottom), point(x1, z1, bottom), point(x0, z0, bottom))
  }
  for (const [lo, hi, x, z, u, v] of sides) quad(point(x, z, lo), point(u, v, lo), point(u, v, hi), point(x, z, hi))
  const treads = edges.flatMap(([h, x, z, u, v]) => [...point(x, z, h + 5), ...point(u, v, h + 5)])
  return { stairs, treads }
}

function expand(id: FacilityLevel, plan: FacilityPlan): DrawingFloor {
  const { floor, walls, counters, doors, roomDoors, cells, steps } = plan
  const rooms = destinations
    .filter((d) => d.level === id)
    .map((d) => ({ number: d.id, name: d.name, at: d.at, boundary: 'point' as const }))
  if (cells.some(({ number }) => number && !rooms.some((room) => room.number === number)))
    throw Error('Recheck the facility room against the visitor directory.')
  const jambs = pairs(doors)
  return {
    id,
    name: levels[id],
    walls: solid(walls, WALL),
    counters: solid(counters, COUNTER),
    strokes: outlines([...walls, ...counters]).flatMap(([a, b]) => [a[0], 0.04, a[1], b[0], 0.04, b[1]]),
    doors: jambs.flatMap((a, i) => (i % 2 ? [] : upright(a, jambs[i + 1], DOOR))),
    ...flights(steps),
    regions: [{ room: -1, shared: false, positions: level(floor, 0) }],
    rooms,
    cells,
    roomDoors,
    connections: connections(id),
    traces: [],
  }
}

export function readFacilityFloors(plans: FacilityPlans) {
  const floors = (Object.keys(levels) as FacilityLevel[]).map((id) => {
    if (!plans[id]?.walls.length) throw Error('Missing visitor floor')
    return expand(id, plans[id])
  })
  return {
    buildings: ['14', '11'].map((code) => ({ code, floors: floors.filter((f) => f.id.startsWith(code + '-')) })),
  }
}
