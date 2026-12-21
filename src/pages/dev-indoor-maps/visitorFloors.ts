import type { DrawingFloor, DrawingPoint } from './interiorDrawing'
import { connections, destinations, levels, type FacilityLevel } from './facilityRoutes'

// Decimetre plan primitives only. Rebuild the display heights in the viewer.
type Plan = {
  id: FacilityLevel
  walls: number[]
  doors: number[]
  stairs: number[]
  treads: number[]
  fill: number[]
}
export type VisitorFloors = { format: 'visitor-floors'; version: 1; floors: Plan[] }

function expand(plan: Plan): DrawingFloor {
  function points(values: number[], stride: number) {
    if (!Array.isArray(values) || values.length % stride || !values.every(Number.isSafeInteger))
      throw Error('Invalid floor geometry')
    const pts: DrawingPoint[] = []
    for (let i = 0; i < values.length; i += 2) pts.push([values[i] / 10, values[i + 1] / 10])
    return pts
  }
  const xyz = ([x, z]: DrawingPoint, height: number) => [x, height, z]
  const walls: number[] = [],
    strokes: number[] = [],
    doors: number[] = []
  function side(out: number[], a: DrawingPoint, b: DrawingPoint, h: number) {
    out.push(...xyz(a, 0), ...xyz(b, 0), ...xyz(b, h), ...xyz(a, 0), ...xyz(b, h), ...xyz(a, h))
  }
  const corners = points(plan.walls, 8)
  for (let i = 0; i < corners.length; i += 4) {
    const rect = corners.slice(i, i + 4)
    for (const j of [0, 1, 2, 2, 3, 0]) walls.push(...xyz(rect[j], 2.7))
    rect.forEach((a, j) => {
      const b = rect[(j + 1) % 4]
      side(walls, a, b, 2.7)
      strokes.push(...xyz(a, 0.04), ...xyz(b, 0.04))
    })
  }
  const gaps = points(plan.doors, 4)
  for (let i = 0; i < gaps.length; i += 2) side(doors, gaps[i], gaps[i + 1], 2.1)
  const id = plan.id
  return {
    id,
    name: levels[id],
    walls,
    strokes,
    doors,
    treads: points(plan.treads, 4).flatMap((p) => xyz(p, 0.05)),
    stairs: points(plan.stairs, 6).flatMap((p) => xyz(p, 0.02)),
    regions: [{ room: -1, shared: false, positions: points(plan.fill, 6).flatMap((p) => xyz(p, 0)) }],
    rooms: destinations
      .filter((d) => d.level === id)
      .map((d) => ({ number: d.id, name: d.name, at: d.at, boundary: 'point' })),
    connections: connections(id),
    traces: [],
  }
}
export function readVisitorFloors(data: VisitorFloors) {
  if (data.format !== 'visitor-floors' || data.version !== 1 || data.floors.length !== Object.keys(levels).length)
    throw Error('Invalid visitor floor set')
  const floors = Object.keys(levels).map((id) => {
    const plan = data.floors.find((p) => p.id === id)
    if (!plan?.walls.length) throw Error('Missing visitor floor')
    return expand(plan)
  })
  return {
    buildings: ['14', '11'].map((code) => ({ code, floors: floors.filter((f) => f.id.startsWith(code + '-')) })),
  }
}
