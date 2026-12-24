import { decodeOpenIndoorDrawing, type IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { isStairNumber, rotunda, type LockerBank, type ModelRoom } from './modelNumbers'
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
  /** Optional replacement for the flat passage sills, using the cutaway vertex table. */
  passageDoors?: { offsets: number[]; indices: number[]; joinedEnd?: number }
  /** Triangle offsets for the room threshold plates. */
  roomDoors?: number[]
  /** Both caps of each threshold whose recess is deeper than the opening is wide. */
  deepThresholds?: number[]
  /** Supplemental threshold triangles in the cutaway vertex table. */
  roomSills?: number[]
  /** Original floor paint covered by visible rooms, including theatre landings. */
  coveredCells?: number[]
  /** Alternate triangle lists use the same vertex table as the cutaway. */
  vestibules?: Record<
    string,
    {
      indices: number[]
      passage?: string
      joined?: { parent: string; rings: number[][]; indices: number[] }
    }
  >
}

/** Written by wall_posts.py. Every list holds the difference from one number to the next. */
interface PostPatch {
  /** Triangles to leave out of the visitor's drawing and of the cutaway. */
  omit: number[]
  hide: number[]
  /** Added vertices in millimetres (x, height, z, colour) and their triangles. */
  points: [number[], number[], number[], number[]]
  indices: number[]
  /** New outlines of the rooms and cells that reach into a post's place. */
  rooms: Record<string, number[][]>
  cells: Record<string, number[][]>
  /** Rooms the visitor numbers but leaves as bare floor, from open_rooms.py. */
  added?: FloorDetails['rooms']
}

const running = (steps: number[]) => {
  let sum = 0
  return steps.map((step) => (sum += step))
}

/** Plain walls in place of posts and boxed columns. New vertices follow the old ones, so the doors'
 * and vestibules' own triangle lists still point at the right corners. */
function plainWalls(details: FloorDetails, patch: PostPatch): FloorDetails {
  const { mesh, depth = 0 } = details
  if (!mesh) throw Error('Rebuild the plain walls with this cutaway.')
  const [x, y, z, colour] = patch.points.map(running)
  const count = mesh.positions.length / 3
  const positions = new Float32Array(mesh.positions.length + 3 * x.length)
  const colors = new Uint8Array(positions.length)
  positions.set(mesh.positions)
  colors.set(mesh.colors)
  for (let i = 0; i < x.length; i++) {
    const at = 3 * (count + i)
    positions.set([x[i] / 1000, y[i] / 1000, z[i] / 1000], at)
    colors.set([colour[i] >> 16, (colour[i] >> 8) & 255, colour[i] & 255], at)
  }
  const hidden = running(patch.hide)
  const added = running(patch.indices)
  if (hidden.some((triangle) => 3 * triangle < depth || 3 * triangle >= mesh.common))
    throw Error('Rebuild the plain walls with this cutaway.')
  const change = added.length - 3 * hidden.length
  const indices = new Uint32Array(mesh.indices.length + change)
  let write = 0
  let read = 0
  const copyTo = (end: number) => {
    indices.set(mesh.indices.subarray(read, end), write)
    write += end - read
  }
  for (const triangle of hidden) {
    copyTo(3 * triangle)
    read = 3 * triangle + 3
  }
  copyTo(mesh.common)
  for (const index of added) indices[write++] = index + count
  indices.set(mesh.indices.subarray(mesh.common), write)
  const rooms = { ...details.rooms, ...patch.added }
  for (const [id, rings] of Object.entries(patch.rooms)) {
    const [height, , ...anchor] = rooms[id]
    rooms[id] = [height, rings, ...anchor]
  }
  const cells = details.cells.map<FloorDetails['cells'][number]>((cell, i) =>
    patch.cells[i] ? [cell[0], cell[1], cell[2], cell[3], patch.cells[i]] : cell,
  )
  return {
    ...details,
    rooms,
    cells,
    overhead: details.overhead.concat(running(patch.omit).map((triangle) => 3 * triangle)),
    mesh: {
      ...mesh,
      positions,
      colors,
      indices,
      common: mesh.common + change,
      solidEnd: mesh.solidEnd + change,
    },
  }
}

/** `posts` keeps the columns as the building drawing has them, for reviewing what was simplified. */
export function readDetails(
  bytes: Uint8Array,
  expected: string,
  numbers: ModelRoom[] = [],
  { posts = false } = {},
): FloorDetails {
  const raw = gunzipSync(bytes)
  const end = 4 + new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(0, true)
  const {
    tile,
    rooms,
    cells,
    overhead,
    roomDoors,
    deepThresholds,
    roomSills,
    passageDoors,
    depth,
    vestibules,
    coveredCells,
    posts: patch,
  } = JSON.parse(new TextDecoder().decode(raw.subarray(end)))
  if (tile !== expected) throw Error('Rebuild the cutaway for this visitor floor.')
  const details: FloorDetails = {
    rooms,
    cells,
    overhead,
    roomDoors,
    deepThresholds,
    roomSills,
    passageDoors,
    vestibules,
    coveredCells,
    depth,
    numbers,
    mesh: end > 4 ? decodeOpenIndoorDrawing(raw.subarray(4, end)) : undefined,
  }
  return patch && !posts ? plainWalls(details, patch) : details
}

type Vertex = [number, number, number]
export type RoomAreas = Map<
  string,
  {
    rings: Vertex[][]
    bounds: number[]
    height: number
    /** Bottom of a raised room's visible sides, in the same units as height. */
    bottom?: number
    anchor?: Vertex
    unlisted?: string
    locker?: LockerBank
    /** Combined selection surface, with separate destinations for picking. */
    groupRings?: Vertex[][]
  }
>

/** Even-odd across all rings, including columns and holes in the floor. */
export function containsPoint(rings: readonly (readonly number[])[][], x: number, y: number) {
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

const corners = (ring: number[]): XY[] =>
  Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2], ring[i * 2 + 1]])
/** The point of a room furthest from its walls, near enough, in the millimetres of its rings. */
function middleOf(shape: number[][]): XY {
  const rings = shape.map(corners)
  const [xs, zs] = [0, 1].map((axis) => rings[0].map((corner) => corner[axis]))
  const [west, north] = [Math.min(...xs), Math.min(...zs)]
  const [width, depth] = [Math.max(...xs) - west, Math.max(...zs) - north]
  let [best, room]: [XY, number] = [rings[0][0], 0]
  for (let i = 0.5; i < 30; i++)
    for (let j = 0.5; j < 30; j++) {
      const [x, z] = [west + (width * i) / 30, north + (depth * j) / 30]
      if (!containsPoint(rings, x, z)) continue
      let least = Infinity
      for (const ring of rings)
        ring.forEach(([ax, az], k) => {
          const [bx, bz] = ring[(k + 1) % ring.length]
          const [dx, dz] = [bx - ax, bz - az]
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
          least = Math.min(least, Math.hypot(ax + t * dx - x, az + t * dz - z))
        })
      if (least > room) [best, room] = [[Math.round(x), Math.round(z)], least]
    }
  return best
}

const pairs = (ring: number[]): XY[] =>
  Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2] / 1000, ring[i * 2 + 1] / 1000])

export function roomArea(frame: Frame, shape: number[][], at: number, rise = 0) {
  const rings = shape.map((ring) => pairs(ring).map(([x, z]) => frame.put(x, z, at)))
  const xs = rings[0].map((v) => v[0])
  const ys = rings[0].map((v) => v[1])
  return {
    rings,
    bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    height: at * frame.metre,
    bottom: rise ? (at - rise) * frame.metre : undefined,
  }
}

/** A 300 mm deep bank, including the diagonal section beside 05-177. */
function lockerFootprint({ a: [x, z], b: [u, v] }: LockerBank) {
  const scale = 0.15 / Math.hypot(u - x, v - z)
  const dx = (v - z) * scale
  const dz = (x - u) * scale
  return [[x - dx, z - dz, u - dx, v - dz, u + dx, v + dz, x + dx, z + dz].map((m) => 1000 * m)]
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
  // A label alone also creates a point target, even when hidden at this zoom.
  const labels = drawing.labels.filter(([id]) => !isStairNumber(id))
  const visitorCount = labels.length
  const rooms: RoomAreas = new Map()
  // Raised room tops sit at 600 mm and floor tints at 25 mm above
  // each local slab. All slab offsets are multiples of 100 mm.
  const surfaceAt = (shape: number[][], y: number) => roomArea(frame, shape, base + y / 1000, y % 100 === 0 ? 0.575 : 0)
  for (const [index, [id, originalX, y, originalZ]] of labels.entries()) {
    const surface = drawing.details?.rooms[id]
    if (!surface) continue
    // A cutaway can put the visitor label outside its corrected display ring.
    const [height, shape, given] = surface
    // Or beside the room it names, on a wall or in the hallway.
    const anchor = given ?? (containsPoint(shape.map(corners), originalX, originalZ) ? undefined : middleOf(shape))
    const [x, z] = anchor ?? [originalX, originalZ]
    if (anchor || y !== height) labels[index] = [id, x, height, z]
    const at = base + height / 1000
    rooms.set(id, { ...surfaceAt(shape, height), anchor: frame.put(x / 1000, z / 1000, at) })
  }
  const covered = new Set(drawing.details?.coveredCells)
  for (const [index, [x, y, z, tint, shape]] of (drawing.details?.cells ?? []).entries()) {
    if (covered.has(index)) continue
    const at = base + y / 1000
    const area = { ...surfaceAt(shape, y), anchor: frame.put(x / 1000, z / 1000, at) }
    rooms.set('cell-' + rooms.size, { ...area, unlisted: byColour.get(tint) ?? 'Room' })
  }
  // A model number belongs to the visible top at this height. Several
  // numbers may share a suite. A point on bare floor never owns the slab.
  for (const {
    number,
    at: [x, z],
    height: originalHeight,
    locker,
  } of drawing.details?.numbers ?? []) {
    const surface = drawing.details?.rooms[number]
    const height = surface ? surface[0] / 1000 : originalHeight
    labels.push([number, Math.round(x * 1000), Math.round(height * 1000), Math.round(z * 1000)])
    const anchor = frame.put(x, z, base + height)
    if (locker) {
      rooms.set(number, { ...roomArea(frame, lockerFootprint(locker), base + height, 0.575), anchor, locker })
      continue
    }
    if (surface) {
      rooms.set(number, { ...surfaceAt(surface[1], surface[0]), anchor })
      continue
    }
    const id = roomAt(rooms, (h) => (h === anchor[2] ? [anchor[0], anchor[1]] : null))
    if (!id) continue
    const area = rooms.get(id)!
    if (area.unlisted) rooms.delete(id)
    rooms.set(number, { ...area, unlisted: undefined, anchor })
  }
  rooms.delete(rotunda)
  return { rooms, labels, visitorCount }
}

/** Prepared on the registered CAD plans. All step dimensions in millimetres. */
type FacilitySteps = {
  thickness: number // depth of the exposed flights above this level
  tops: number[][] // height and four corners in plan
  sides: number[][] // lower and upper heights, then two ends in plan
  edges: number[][] // tread height and the two ends of its nosing
  omit: number[] // original slab triangles crossing stair wells
  fill: number[] // replacements around those openings
}
export type FacilityDetails = Record<
  string,
  {
    walls: number[]
    doors: number[]
    roomDoors?: number[]
    /** Additional floor triangles at reviewed passage gaps, in millimetres. */
    passages?: number[]
    cells: DrawingCell[]
    steps: FacilitySteps
    /** Source quads crossing corrected doorways or representing CAD tread symbols. */
    omitWalls?: number[]
  }
>

function addSteps(floor: DrawingFloor, steps: FacilitySteps) {
  const point = (x: number, z: number, y: number) => [x / 1000, y / 1000, z / 1000]
  function quad(a: number[], b: number[], c: number[], d: number[]) {
    floor.stairs.push(...a, ...b, ...c, ...c, ...d, ...a)
  }
  for (const [h, x0, z0, x1, z1, x2, z2, x3, z3] of steps.tops) {
    quad(point(x0, z0, h), point(x1, z1, h), point(x2, z2, h), point(x3, z3, h))
    const bottom = h - steps.thickness
    if (bottom > 0) quad(point(x3, z3, bottom), point(x2, z2, bottom), point(x1, z1, bottom), point(x0, z0, bottom))
  }
  for (const [lo, hi, x, z, u, v] of steps.sides)
    quad(point(x, z, lo), point(u, v, lo), point(u, v, hi), point(x, z, hi))
  for (const [h, x, z, u, v] of steps.edges) floor.treads.push(...point(x, z, h + 5), ...point(u, v, h + 5))
}

/** Expand the visitor drawings with the same grid corrections used to
 * polygonize the rooms. Keep route endpoints independent of room anchors. */
export function readFacilityFloors(data: VisitorFloors, details: FacilityDetails) {
  const floors = data.floors.map((plan) => {
    const { walls, doors, steps, omitWalls } = details[plan.id]
    const cuts = new Set(steps.omit)
    const omit = new Set(omitWalls)
    const kept = omit.size ? plan.walls.filter((_, i) => !omit.has(Math.floor(i / 8))) : plan.walls
    return {
      ...plan,
      walls: kept.concat(walls),
      doors: plan.doors.concat(doors),
      fill: cuts.size ? plan.fill.filter((_, i) => !cuts.has(Math.floor(i / 6))) : plan.fill,
      stairs: [],
      treads: [],
    }
  })
  const packet = readVisitorFloors({ ...data, floors })
  for (const { floors } of packet.buildings) {
    for (const floor of floors) {
      const { passages = [], steps } = details[floor.id]
      for (const fill of [passages, steps.fill]) {
        for (let i = 0; i < fill.length; i += 2) floor.regions[0].positions.push(fill[i] / 1000, 0, fill[i + 1] / 1000)
      }
      floor.cells = details[floor.id].cells
      floor.roomDoors = details[floor.id].roomDoors
      addSteps(floor, steps)
      if (floor.cells.some((cell) => cell.number && !floor.rooms.some((room) => room.number === cell.number)))
        throw Error('Recheck the facility room against the visitor directory.')
    }
  }
  return packet
}

/** First crossing of an extruded edge along the camera ray, including
 * hole boundaries. The ray is linear between the top and bottom planes. */
function sideHit(rings: Vertex[][], a: XY, b: XY) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  if (!dx && !dy) return
  let first = Infinity
  for (const ring of rings) {
    let start = ring[ring.length - 1]
    for (const end of ring) {
      const ex = end[0] - start[0]
      const ey = end[1] - start[1]
      const x = start[0] - a[0]
      const y = start[1] - a[1]
      start = end
      const det = dx * ey - dy * ex
      if (!det) continue
      const t = (x * ey - y * ex) / det
      const s = (x * dy - y * dx) / det
      if (t >= 0 && t <= 1 && s >= 0 && s <= 1 && t < first) first = t
    }
  }
  if (first <= 1) return first
}

/** Intersect the pointer with each distinct height once. A single floor can
 * have a split level, flat public spaces and raised rooms on both sides. */
export function roomAt(rooms: RoomAreas, onPlane: (height: number) => XY | null) {
  const planes = new Map<number, XY | null>()
  function plane(h: number) {
    if (!planes.has(h)) planes.set(h, onPlane(h))
    return planes.get(h)
  }
  let highest = -Infinity
  let nearest = Infinity
  let result: string | undefined
  for (const [id, { rings, height, bottom, bounds, anchor }] of rooms) {
    if (height < highest) continue
    const p = plane(height)
    if (!p) continue
    const q = bottom === undefined ? p : (plane(bottom) ?? p)
    if (
      Math.max(p[0], q[0]) < bounds[0] ||
      Math.min(p[0], q[0]) > bounds[2] ||
      Math.max(p[1], q[1]) < bounds[1] ||
      Math.min(p[1], q[1]) > bounds[3]
    )
      continue
    let hit = height
    if (!containsPoint(rings, ...p)) {
      if (bottom === undefined) continue
      const fraction = sideHit(rings, p, q)
      if (fraction === undefined) continue
      hit -= fraction * (height - bottom)
      if (hit < highest) continue
    }
    // Shared suites have more than one public destination on the same fill.
    const distance = anchor ? Math.hypot(p[0] - anchor[0], p[1] - anchor[1]) : 0
    if (hit === highest && distance >= nearest) continue
    nearest = distance
    highest = hit
    result = id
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
