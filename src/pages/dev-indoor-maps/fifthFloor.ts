/** The three review plans in the same frame as the main campus. No visitor stops or paths. */
import ground from './campus-ground.json'
import alignment from './fifth-alignment.json'
import { openingFaces, type DrawingFloor, type DrawingPacket, type DrawingPoint } from './interiorDrawing'
import {
  facilityFloorScene,
  floorPaint,
  storeyElevation,
  type DoorDisplay,
  type FloorScene,
  type DisplayFloor,
  type Frame,
} from './mapFloors'
import { drawnRgb } from './presentation'
import { containsPoint } from './roomAreas'

export const fifthCentres = {
  '04': [-38, -46],
  '08': [-4, -86],
  '10': [11, -162],
} satisfies Record<string, DrawingPoint>

export type FifthBuilding = keyof typeof fifthCentres
export function fifthBuilding(code: string | null): code is FifthBuilding {
  return code === '04' || code === '08' || code === '10'
}

// The original 10 sheet places the two wings side by side, each on its own axes.
// The break falls in empty space between all spans, runs and triangles (fifth_alignment.py).
function project(code: FifthBuilding, x: number, z: number): DrawingPoint {
  const key = code === '10' ? (z > 3.2 || (x > 6.7 && z > 0) ? '10E' : '10W') : code
  const [a, b, c, d, e, f] = alignment[key]
  return [a * x + b * z + c, d * x + e * z + f]
}

type Flight = { number: string; faces: number[]; boundary: number[]; inferred: boolean }
export interface FifthPlan {
  floor: DrawingFloor
  flights: Flight[]
}

export function registerFifth(plans: DrawingPacket, { stairs }: { stairs: Flight[] }): FifthPlan {
  const wells = new Set(stairs.map((s) => s.number))
  if (
    stairs.length !== 5 ||
    !['04-S501', '08-S501', '08-S502', '10-S501', '10-S502'].every((id) => wells.has(id)) ||
    stairs.some(
      ({ faces, boundary, inferred }) =>
        !faces.length ||
        faces.length % 12 ||
        !faces.every(Number.isFinite) ||
        !boundary ||
        boundary.length < 6 ||
        boundary.length % 2 ||
        !boundary.every(Number.isFinite) ||
        typeof inferred !== 'boolean',
    )
  )
    throw Error('Invalid Floor 5 stair drawing')
  const floor: DrawingFloor = {
    id: '5',
    name: 'Floor 5',
    rooms: [],
    regions: [],
    walls: [],
    doors: [],
    roomDoors: [],
    stairs: [],
    treads: [],
    strokes: [],
    traces: [],
  }
  for (const {
    code,
    floors: [sheet],
  } of plans.buildings) {
    if (!fifthBuilding(code) || sheet.id !== code + '-5') throw Error('Unexpected Floor 5 plan')
    const transform = (points: number[]) => {
      const out: number[] = []
      for (let i = 0; i < points.length; i += 3) {
        const [x, z] = project(code, points[i], points[i + 2])
        out.push(x, points[i + 1], z)
      }
      return out
    }
    const offset = floor.rooms.length
    for (const room of sheet.rooms) floor.rooms.push({ ...room, at: project(code, ...room.at) })
    for (const region of sheet.regions) {
      if (!wells.has(sheet.rooms[region.room].number))
        floor.regions.push({ ...region, room: region.room + offset, positions: transform(region.positions) })
    }
    floor.walls.push(...transform(sheet.walls))
    floor.doors.push(...transform(openingFaces(sheet, false, false)))
    const roomDoors = transform(openingFaces(sheet, false, true))
    for (let i = 0; i < roomDoors.length; i += 18) floor.roomDoors!.push((floor.doors.length + i) / 18)
    floor.doors.push(...roomDoors)
  }
  return { floor, flights: stairs }
}

/** Single depth buffer so the upper slab hides the floor below, except through the wells. */
export function fifthFloorScene(
  { floor, flights }: FifthPlan,
  frame: Frame,
  dark: boolean,
  doors: DoorDisplay,
  below?: FloorScene,
): DisplayFloor & { storey: '5' } {
  const plan = facilityFloorScene('5', floor, frame, dark, doors)
  const steps = flights.reduce((total, f) => total + f.faces.length / 4, 0)
  const upper = plan.positions.length / 3 + steps
  const positions = new Float32Array(3 * upper + (below?.positions.length ?? 0))
  const colours = new Uint8Array(positions.length)
  const depthOrder = new Int8Array(positions.length / 3)
  positions.set(plan.positions)
  colours.set(plan.colours)
  depthOrder.set(plan.depthOrder)
  const rgb = new Uint8Array(steps * 3)
  let v = 0
  for (const { faces } of flights) {
    for (let i = 0; i < faces.length; i += 4) {
      frame.write(positions, plan.positions.length + v, faces[i], faces[i + 2], ground.floor1 + faces[i + 1])
      const colour = faces[i + 3]
      rgb[v++] = colour >> 16
      rgb[v++] = colour >> 8
      rgb[v++] = colour
    }
  }
  const paint = floorPaint(rgb, dark)
  colours.set(paint.colours, plan.positions.length)
  depthOrder.set(paint.depthOrder, plan.depthOrder.length)
  const indices = new Uint32Array(upper + (below?.plain ?? 0))
  for (let i = 0; i < upper; i++) indices[i] = i
  for (const label of plan.labels) {
    label.caption = true
    const stair = flights.find((f) => f.number === label.id)
    label.rank = stair ? 'landmark' : 'room'
    label.text = stair?.inferred ? label.id + '\nEstimated' : label.id
  }
  let count = upper
  if (below) {
    positions.set(below.positions, 3 * upper)
    depthOrder.set(below.depthOrder, upper)
    colours.set(below.colours, 3 * upper)
    // Floor 4 already shows the first few steps up. Retire only those
    // treads, risers and guards. Wall triangles can extend outside a well
    // even when their centres fall inside it.
    const ascending = new Set(
      [0xbdd5c9, 0xc8ded2, 0x9fb3a9, 0xa8bbb1, 0x305465, 0x517485].map((colour) => {
        const [r, g, b] = drawnRgb([colour >> 16, (colour >> 8) & 255, colour & 255], dark)
        return (r << 16) | (g << 8) | b
      }),
    )
    const wells = flights.map(({ boundary }) => {
      const ring = []
      for (let i = 0; i < boundary.length; i += 2) ring.push(frame.put(boundary[i], boundary[i + 1], 0))
      return [ring]
    })
    const deck = (storeyElevation('4') + 0.05) * frame.metre
    const { positions: p, colours: tint } = below
    for (let i = 0; i < below.plain; i += 3) {
      const a = below.indices[i],
        b = below.indices[i + 1],
        c = below.indices[i + 2]
      const material = (tint[3 * a] << 16) | (tint[3 * a + 1] << 8) | tint[3 * a + 2]
      if (ascending.has(material) && Math.max(p[3 * a + 2], p[3 * b + 2], p[3 * c + 2]) > deck) {
        const x = (p[3 * a] + p[3 * b] + p[3 * c]) / 3
        const y = (p[3 * a + 1] + p[3 * b + 1] + p[3 * c + 1]) / 3
        if (wells.some((rings) => containsPoint(rings, x, y))) continue
      }
      indices[count++] = upper + a
      indices[count++] = upper + b
      indices[count++] = upper + c
    }
    for (const lift of below.lifts) {
      if (/^Lift (04|10)|^Teaching Lab lift/.test(lift.name))
        plan.labels.push({ id: lift.name, at: lift.at, caption: true, text: 'Lift · Floor 4', rank: 'landmark' })
    }
  }
  return { ...plan, positions, colours, depthOrder, indices: indices.subarray(0, count), common: count, plain: count }
}
