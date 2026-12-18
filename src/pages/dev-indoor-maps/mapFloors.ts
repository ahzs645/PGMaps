/**
 * The floor drawings as the campus map draws them: each floor's triangles, names and lifts in metres
 * turned into map coordinates, at the height the LiDAR gives the building (`floor-placement.json`,
 * `scripts/indoor-maps/place-floors.py`). No DOM and no map: `floorLayer.ts` draws the result.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import type { FittedTransformation } from '../dev-georeference/transforms'
import { pixel } from './alignment'
import { floorName, type Campus, type Floor, type Outline } from './campus'
import ground from './campus-ground.json'
import entrances from './entrances.json'
import { levels, type Facility, type FacilityLevel } from './facilityRoutes'
import { lngLat, mercator } from './mercator'
import placement from './floor-placement.json'
import type { DrawingFloor } from './interiorDrawing'
import { drawingColours, drawnRgb } from './presentation'
import { roomLabel, type RoomLabel } from './roomLabels'
import type { XY } from './walking'

/** A floor of the main building, or a level of the Sport Centre or the Forestry Laboratory. */
export type Storey = Floor | FacilityLevel
export type Venue = 'main' | Facility
export const venues: readonly Venue[] = ['main', '14', '11']
export const venueNames: Record<Venue, string> = {
  main: 'Main building',
  '14': '14 · Northern Sport Centre',
  '11': '11 · Enhanced Forestry Laboratory',
}
const isLevel = (storey: Storey): storey is FacilityLevel => storey in levels
export const venueOf = (storey: Storey): Venue => (isLevel(storey) ? (storey.slice(0, 2) as Facility) : 'main')
export const storeyName = (storey: Storey) =>
  !isLevel(storey) ? floorName(storey) : levels[storey] + (venueOf(storey) === '14' ? ' level' : '')
/** What stands for the floor on a badge one or two characters wide. */
export const storeyBadge = (storey: Storey) =>
  !isLevel(storey) ? storey : storey.startsWith('11') ? storey[3] : levels[storey][0]
/** A venue's floors, highest first, as a building is read. */
export function storeysOf(venue: Venue, floors: readonly Floor[]): Storey[] {
  if (venue !== 'main') return (Object.keys(levels) as FacilityLevel[]).filter((l) => l.startsWith(venue)).reverse()
  const height = (floor: Floor) => (floor === 'B' ? 0 : Number(floor))
  return [...floors].sort((a, b) => height(b) - height(a))
}

const CIRCUMFERENCE = 40075016.68557849

/** Places a venue's own metres (x right, y up, z down the plan) on the map. */
export interface Frame {
  /** The 0–1 square's position everything is measured from, kept apart for precision. */
  origin: XY
  /** One metre of height, in the same units. */
  metre: number
  /** From the venue's metres; `height` is above the datum. */
  put: (x: number, z: number, height: number) => [number, number, number]
  /** Same projection directly into a mesh buffer, without temporary arrays per vertex. */
  write: (out: Float32Array, offset: number, x: number, z: number, height: number) => void
  /** From longitude and latitude, for what is already on the map. */
  locate: (at: XY, height: number) => [number, number, number]
  at: (x: number, z: number) => XY
}
export function venueFrame(venue: Venue, fit: FittedTransformation): Frame {
  let origin: XY, right: XY, down: XY, lat: number, zero: XY
  if (venue === 'main') {
    // The alignment is a similarity in Web Mercator, so two axes give every other point.
    const centre = fit.forward(pixel(0, 0)) as XY
    origin = mercator(centre)
    const axis = (x: number, z: number): XY => {
      const [a, b] = mercator(fit.forward(pixel(x, z)) as XY)
      return [(a - origin[0]) / 100, (b - origin[1]) / 100]
    }
    right = axis(100, 0)
    down = axis(0, 100)
    lat = centre[1]
    zero = [0, 0]
  } else {
    const { center, angle, anchor } = placement.facilities[venue]
    origin = mercator(center as XY)
    lat = center[1]
    const unit = 1 / (CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180))
    const [c, s] = [Math.cos(angle) * unit, Math.sin(angle) * unit]
    right = [c, -s]
    down = [s, c]
    zero = anchor as XY
  }
  const metre = 1 / (CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180))
  const write = (out: Float32Array | number[], offset: number, x: number, z: number, height: number) => {
    const dx = x - zero[0]
    const dz = z - zero[1]
    out[offset] = dx * right[0] + dz * down[0]
    out[offset + 1] = dx * right[1] + dz * down[1]
    out[offset + 2] = height * metre
  }
  const put = (x: number, z: number, height: number) => {
    const point: [number, number, number] = [0, 0, 0]
    write(point, 0, x, z, height)
    return point
  }
  return {
    origin,
    metre,
    put,
    write,
    locate(at, height) {
      const [x, y] = mercator(at)
      return [x - origin[0], y - origin[1], height * metre]
    },
    at(x, z) {
      const [a, b] = put(x, z, 0)
      return lngLat([a + origin[0], b + origin[1]])
    },
  }
}

/** The height of a floor drawing's own zero, in metres above the datum. */
export const storeyElevation = (storey: Storey): number =>
  isLevel(storey)
    ? (placement.facilities[venueOf(storey) as Facility].elevations as Partial<Record<Storey, number>>)[storey]!
    : placement.main[storey].elevation

export interface FloorLabel extends RoomLabel {
  id: string
  at: [number, number, number]
}
export interface FloorLift {
  name: string
  uncertain: boolean
  at: [number, number, number]
}
export interface FloorScene {
  storey: Storey
  frame: Frame
  positions: Float32Array
  colours: Uint8Array
  indices: Uint32Array
  /** Up to `common` always; then the plain floor to `plain`, or the theatre steps from `plain` on. */
  common: number
  plain: number
  labels: FloorLabel[]
  lifts: FloorLift[]
}

function tint(colours: Uint8Array, dark: boolean) {
  if (!dark) return colours
  // A drawing uses a few dozen colours over tens of thousands of points.
  const seen = new Map<number, [number, number, number]>()
  const out = new Uint8Array(colours.length)
  for (let i = 0; i < colours.length; i += 3) {
    const key = (colours[i] << 16) | (colours[i + 1] << 8) | colours[i + 2]
    let rgb = seen.get(key)
    if (!rgb) seen.set(key, (rgb = drawnRgb([colours[i], colours[i + 1], colours[i + 2]], true)))
    out.set(rgb, i)
  }
  return out
}

// Local ground samples at the proposed doors estimate the drawing's zero. Leave a skirt below the
// basement until the map's terrain is available, including on the low side of Building 10.
const SKIRT = 2
const fallbackGround = { base: ground.floor1, foot: storeyElevation('B') - SKIRT }

/** Without terrain the map and its camera are at sea level. Bring each building and its
 * floor labels down together until the DEM arrives. Never move a model with the camera on hills. */
export function terrainOffset(venue: Venue, centreElevation: number) {
  if (centreElevation !== 0) return 0
  return venue === 'main' ? -ground.floor1 : -storeyElevation(venue === '14' ? '14-2' : '11-1')
}

/** Keep the shell rigid. The three doors with an indoor edge tie the same model zero to
 * different parts of the slope. The Agora area stop is a storey off and has no door edge. */
export function shellGround(drawing: Outline, frame: Frame, elevation: (point: XY) => number | null) {
  const zeros: number[] = []
  for (const door of entrances.candidates) {
    if (door.indoorDoor === null) continue
    const value = elevation(frame.at(door.x, door.z))
    // MapLibre returns zero for missing DEM tiles. This campus is well above sea level.
    if (!value || !Number.isFinite(value)) return
    zeros.push(value - door.height)
  }
  zeros.sort((a, b) => a - b)
  const base = zeros[Math.floor(zeros.length / 2)]
  // Extend the wall band below the lowest grade. The terrain depth buffer then cuts it
  // at the actual ground at every pixel, even between vertices on a long straight wall.
  let lowest = base
  const { positions } = drawing
  for (let i = 0; i < positions.length; i += 3) {
    if (positions[i + 1] !== 0) continue
    const value = elevation(frame.at(positions[i], positions[i + 2]))
    if (!value || !Number.isFinite(value)) return
    lowest = Math.min(lowest, value)
  }
  return { base, foot: lowest - SKIRT }
}

/** Only the exterior uses the illustrative storey heights. Occupied floors keep their own datums. */
export function shellVertices(drawing: Outline, frame: Frame, dark: boolean, { base, foot } = fallbackGround) {
  const { positions, indices } = drawing
  const colours = tint(drawing.colors, dark)
  const out = new Float32Array(indices.length * 6)
  let at = 0
  for (const index of indices) {
    const i = index * 3
    const height = positions[i + 1]
    frame.write(out, at, positions[i], positions[i + 2], height === 0 ? foot : base + height)
    for (let c = 0; c < 3; c++) out[at + 3 + c] = colours[i + c] / 255
    at += 6
  }
  return out
}

export function mainFloorScene(
  floor: Floor,
  drawing: IndoorDrawing,
  directory: Campus['directory'],
  frame: Frame,
  dark: boolean,
): FloorScene {
  const base = storeyElevation(floor)
  const positions = new Float32Array(drawing.positions.length)
  for (let i = 0; i < positions.length; i += 3)
    frame.write(positions, i, drawing.positions[i], drawing.positions[i + 2], base + drawing.positions[i + 1])
  return {
    storey: floor,
    frame,
    positions,
    colours: tint(drawing.colors, dark),
    indices: drawing.indices,
    common: drawing.common,
    plain: drawing.solidEnd,
    labels: drawing.labels.map(([id, x, y, z]) => ({
      ...roomLabel(id, directory.pick(id, floor)?.description ?? ''),
      id,
      at: frame.put(x / 1000, z / 1000, base + y / 1000),
    })),
    lifts: placement.main[floor].lifts.map(([name, x, y, z, uncertain]) => ({
      name: String(name),
      uncertain: !!uncertain,
      at: frame.put(Number(x), Number(z), base + Number(y)),
    })),
  }
}

/** A Sport Centre or Forestry Laboratory level, in the colours the main building's drawing uses. */
export function facilityFloorScene(level: FacilityLevel, floor: DrawingFloor, frame: Frame, dark: boolean): FloorScene {
  const base = storeyElevation(level)
  const positions: number[] = []
  const colours: number[] = []
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const add = (points: readonly number[], colour: (triangle: number) => number[], lift = 0) => {
    for (let i = 0; i < points.length; i += 3) {
      positions.push(...frame.put(points[i], points[i + 2], base + points[i + 1] + lift))
      colours.push(...colour(Math.floor(i / 9)))
    }
  }
  const [walkway, stairs, opening, top, side] = [
    drawingColours.walkway,
    drawingColours.stairs,
    drawingColours.opening,
    drawingColours.wallTop,
    drawingColours.wallSide,
  ].map(channels)
  for (const region of floor.regions) add(region.positions, () => walkway)
  add(floor.stairs, () => stairs, 0.02)
  const { walls } = floor
  // Cut at waist height like the main building's, so rooms show over the near wall.
  const low = walls.map((v, i) => (i % 3 === 1 ? Math.min(v, WALL) : v))
  add(low, (t) => (walls[t * 9 + 1] === walls[t * 9 + 4] && walls[t * 9 + 1] === walls[t * 9 + 7] ? top : side))
  add(
    floor.doors.map((v, i) => (i % 3 === 1 ? Math.min(v, 0.04) : v)),
    () => opening,
  )
  const count = positions.length / 3
  return {
    storey: level,
    frame,
    positions: new Float32Array(positions),
    colours: tint(new Uint8Array(colours), dark),
    indices: Uint32Array.from({ length: count }, (_, i) => i),
    common: count,
    plain: count,
    labels: floor.rooms.map((room) => ({
      ...roomLabel(room.number, room.name, true),
      id: room.number,
      at: frame.put(room.at[0], room.at[1], base + 0.1),
    })),
    lifts: (floor.connections ?? [])
      .filter((c) => c.kind === 'elevator')
      // One shaft with a link up and a link down is one lift.
      .filter((c, i, all) => all.findIndex((d) => d.title === c.title) === i)
      .map((c) => ({ name: c.title, uncertain: true, at: frame.put(c.at[0], c.at[1], base + 0.1) })),
  }
}
/** How high a visitor building's walls are drawn, as the main building's drawing cuts its own. */
const WALL = 0.6

/** Part of a trip on one floor: longitude, latitude and metres above the floor drawing's zero. */
export interface FloorLine {
  storey: Storey
  points: [number, number, number][]
}
