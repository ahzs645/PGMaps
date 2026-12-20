import { decodeOpenIndoorDrawing, type IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import type { ModelRoom } from './modelNumbers'
import { drawingColours } from './presentation'
import type { Frame } from './mapFloors'
import type { DrawingCell, DrawingFloor } from './interiorDrawing'
import { readVisitorFloors, type VisitorFloors } from './visitorFloors'
import type { XY } from './walking'

/** Visitor room tops and cutaway details in millimetres, prepared by floor_details.py. */
export interface FloorDetails {
  numbers: ModelRoom[]
  rooms: Record<string, [height: number, rings: number[][], anchor?: XY]>
  cells: [x: number, height: number, z: number, tint: number, rings: number[][]][]
  mesh?: IndoorDrawing
  depth?: number
  overhead: number[]
  /** Triangle offsets for threshold plates on raised room edges. */
  roomDoors?: number[]
  /** Alternate triangle lists use the same vertex table as the cutaway. */
  vestibules?: Record<
    string,
    {
      indices: number[]
      joined?: { parent: string; rings: number[][]; indices: number[] }
    }
  >
}

export function readDetails(bytes: Uint8Array, expected: string, numbers: ModelRoom[] = []): FloorDetails {
  const raw = gunzipSync(bytes)
  const end = 4 + new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(0, true)
  const { tile, rooms, cells, overhead, roomDoors, depth, vestibules } = JSON.parse(
    new TextDecoder().decode(raw.subarray(end)),
  )
  if (tile !== expected) throw Error('Rebuild the cutaway for this visitor floor.')
  return {
    rooms,
    cells,
    overhead,
    roomDoors,
    vestibules,
    depth,
    numbers,
    mesh: end > 4 ? decodeOpenIndoorDrawing(raw.subarray(4, end)) : undefined,
  }
}

type Vertex = [number, number, number]
export type RoomAreas = Map<
  string,
  {
    rings: Vertex[][]
    bounds: number[]
    height: number
    anchor?: Vertex
    unlisted?: string
    /** Combined selection surface, with separate destinations for picking. */
    groupRings?: Vertex[][]
  }
>

/** Even-odd across all rings, including columns and holes in the floor. */
function contains(rings: readonly (readonly number[])[][], x: number, y: number) {
  let inside = false
  for (const ring of rings) {
    let a = ring[ring.length - 1]
    for (const b of ring) {
      if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside
      a = b
    }
  }
  return inside
}

const pairs = (ring: number[]): XY[] =>
  Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2] / 1000, ring[i * 2 + 1] / 1000])

export function roomArea(frame: Frame, shape: number[][], at: number) {
  const rings = shape.map((ring) => pairs(ring).map(([x, z]) => frame.put(x, z, at)))
  const xs = rings[0].map((v) => v[0])
  const ys = rings[0].map((v) => v[1])
  return {
    rings,
    bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    height: at * frame.metre,
  }
}

const roomUses: Record<keyof typeof drawingColours.rooms, string> = {
  teaching: 'Classroom',
  lab: 'Lab',
  study: 'Study area',
  meeting: 'Meeting space',
  office: 'Office',
  retail: 'Retail',
  dining: 'Dining',
  suite: 'Shared suite',
  other: 'Room',
}
const byColour = new Map<number, string>([[0xbce7f1, 'Washroom']])
for (const [key, name] of Object.entries(roomUses))
  byColour.set(parseInt(drawingColours.rooms[key as keyof typeof roomUses].slice(1), 16), name)

export function mainAreas(frame: Frame, base: number, drawing: IndoorDrawing & { details?: FloorDetails }) {
  const labels = [...drawing.labels]
  const rooms: RoomAreas = new Map()
  for (const [index, [id, originalX, y, originalZ]] of labels.entries()) {
    const surface = drawing.details?.rooms[id]
    if (!surface) continue
    // A cutaway can put the visitor label outside its corrected display ring.
    const [height, shape, anchor] = surface
    const [x, z] = anchor ?? [originalX, originalZ]
    const labelHeight = drawing.details?.vestibules?.[id] ? height : y
    if (anchor || y !== labelHeight) labels[index] = [id, x, labelHeight, z]
    const at = base + height / 1000
    rooms.set(id, { ...roomArea(frame, shape, at), anchor: frame.put(x / 1000, z / 1000, at) })
  }
  for (const [x, y, z, tint, shape] of drawing.details?.cells ?? []) {
    const at = base + y / 1000
    const area = { ...roomArea(frame, shape, at), anchor: frame.put(x / 1000, z / 1000, at) }
    rooms.set('cell-' + rooms.size, { ...area, unlisted: byColour.get(tint) ?? 'Room' })
  }
  // A model number belongs to the visible top at this height. Several
  // numbers may share a suite. A point on bare floor never owns the slab.
  for (const {
    number,
    at: [x, z],
    height: originalHeight,
  } of drawing.details?.numbers ?? []) {
    const surface = drawing.details?.rooms[number]
    const height = surface ? surface[0] / 1000 : originalHeight
    labels.push([number, Math.round(x * 1000), Math.round(height * 1000), Math.round(z * 1000)])
    const anchor = frame.put(x, z, base + height)
    if (surface) {
      rooms.set(number, { ...roomArea(frame, surface[1], base + height), anchor })
      continue
    }
    const id = roomAt(rooms, (h) => (h === anchor[2] ? [anchor[0], anchor[1]] : null))
    if (!id) continue
    const area = rooms.get(id)!
    if (area.unlisted) rooms.delete(id)
    rooms.set(number, { rings: area.rings, bounds: area.bounds, height: area.height, anchor })
  }
  return { rooms, labels }
}

// A CAD tread or landing in plan decimetres, with its cutaway rise in mm.
type StairBlock = [x0: number, z0: number, x1: number, z1: number, top: number]
export type FacilityDetails = Record<
  string,
  {
    walls: number[]
    doors: number[]
    cells: DrawingCell[]
    stairs?: number[]
    treads?: number[]
    flights?: StairBlock[]
    /** Indices of source wall quads replaced by corrected jambs. */
    omitWalls?: number[]
  }
>

function addFlight(floor: DrawingFloor, blocks: StairBlock[]) {
  for (const [x0, z0, x1, z1, height] of blocks) {
    const h = height / 1000
    const a = [x0 / 10, h, z0 / 10],
      b = [x1 / 10, h, z0 / 10]
    const c = [x1 / 10, h, z1 / 10],
      d = [x0 / 10, h, z1 / 10]
    floor.stairs.push(...a, ...b, ...c, ...c, ...d, ...a)
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ]) {
      const low = [u[0], 0, u[2]],
        end = [v[0], 0, v[2]]
      floor.stairs.push(...low, ...end, ...u, ...u, ...end, ...v)
    }
    // Draw transverse tread edges only. Leave the broad landings clear.
    if (Math.min(x1 - x0, z1 - z0) <= 5) {
      const edge = x1 - x0 > z1 - z0 ? b : d
      floor.treads.push(a[0], h + 0.03, a[2], edge[0], h + 0.03, edge[2])
    }
  }
}

/** Expand the visitor drawings with the same grid corrections used to
 * polygonize the rooms. Keep route endpoints independent of room anchors. */
export function readFacilityFloors(data: VisitorFloors, details: FacilityDetails) {
  const floors = data.floors.map((plan) => {
    const { walls, doors, stairs, treads, omitWalls } = details[plan.id]
    const omit = new Set(omitWalls)
    const kept = omit.size ? plan.walls.filter((_, i) => !omit.has(Math.floor(i / 8))) : plan.walls
    return {
      ...plan,
      walls: kept.concat(walls),
      doors: plan.doors.concat(doors),
      stairs: stairs ?? plan.stairs,
      treads: treads ?? plan.treads,
    }
  })
  const packet = readVisitorFloors({ ...data, floors })
  for (const { floors } of packet.buildings) {
    for (const floor of floors) {
      floor.cells = details[floor.id].cells
      addFlight(floor, details[floor.id].flights ?? [])
      if (floor.cells.some((cell) => cell.number && !floor.rooms.some((room) => room.number === cell.number)))
        throw Error('Recheck the facility room against the visitor directory.')
    }
  }
  return packet
}

/** Intersect the pointer with each distinct height once. A single floor can
 * have a split level, flat public spaces and raised rooms on both sides. */
export function roomAt(rooms: RoomAreas, onPlane: (height: number) => XY | null) {
  const planes = new Map<number, XY | null>()
  let highest = -Infinity
  let nearest = Infinity
  let result: string | undefined
  for (const [id, { rings, height, bounds, anchor }] of rooms) {
    if (height < highest) continue
    if (!planes.has(height)) planes.set(height, onPlane(height))
    const p = planes.get(height)
    if (!p || p[0] < bounds[0] || p[0] > bounds[2] || p[1] < bounds[1] || p[1] > bounds[3]) continue
    if (contains(rings, ...p)) {
      // Shared suites have more than one public destination on the same fill.
      const distance = anchor ? Math.hypot(p[0] - anchor[0], p[1] - anchor[1]) : 0
      if (height === highest && distance >= nearest) continue
      nearest = distance
      highest = height
      result = id
    }
  }
  return result
}

/** Invert the same perspective projection the floor just drew. MapLibre
 * unproject would intersect terrain several metres above or below it. */
export function floorPoint(matrix: Float32Array, u: number, v: number, height: number): XY | null {
  const a = matrix[0] - u * matrix[3]
  const b = matrix[4] - u * matrix[7]
  const c = matrix[1] - v * matrix[3]
  const d = matrix[5] - v * matrix[7]
  const det = a * d - b * c
  if (!det) return null
  const w = matrix[11] * height + matrix[15]
  const dx = u * w - matrix[8] * height - matrix[12]
  const dy = v * w - matrix[9] * height - matrix[13]
  const x = (d * dx - b * dy) / det
  const y = (a * dy - c * dx) / det
  return matrix[3] * x + matrix[7] * y + w > 0 ? [x, y] : null
}
