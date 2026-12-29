/**
 * The floor drawings as the campus map draws them: each floor's triangles, names and lifts in metres
 * turned into map coordinates, at the height the LiDAR gives the building (`floor-placement.json`,
 * `scripts/indoor-maps/place-floors.py`). No DOM and no map: `floorLayer.ts` draws the result.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import type { FittedTransformation } from '../dev-georeference/transforms'
import { runToCompletion } from '../dev-forestry-roads/cooperative'
import { pixel } from './alignment'
import { floorName, type Campus, type Floor, type Outline } from './campus'
import ground from './campus-ground.json'
import entrances from './entrances.json'
import { facilityUses } from './facilityPalette'
import { levels, type Facility, type FacilityLevel } from './facilityRoutes'
import { lngLat, mercator } from './mercator'
import { exteriorVestibules, printingOffice, rotunda } from './modelNumbers'
import placement from './floor-placement.json'
import { carRing, liftCar } from './liftCars'
import type { FloorLook } from './floorMesh'
import type { DrawingFloor } from './interiorDrawing'
import { PAUSE } from './pause'
import { drawingColours, drawnRgb } from './presentation'
import { roomLabel, type RoomLabel } from './roomLabels'
import { roomArea, mainAreaSteps, type FloorDetails, type RoomAreas } from './roomAreas'
import { stepFrontSteps } from './stepFronts'
import raisedWalls from './raised-walls.json'
import type { XY } from './walking'

/** A floor of the main building, or a level of the Sport Centre or the Forestry Laboratory. */
export type Storey = Floor | FacilityLevel
/** The developer drawing is never a visitor stop or part of a route. */
export type DisplayStorey = Storey | '5'
export type Venue = 'main' | Facility
export const venues: readonly Venue[] = ['main', '14', '11']
export const venueNames: Record<Venue, string> = {
  main: 'Main building',
  '14': '14 · Northern Sport Centre',
  '11': '11 · Enhanced Forestry Laboratory',
}
const isLevel = (storey: DisplayStorey): storey is FacilityLevel => storey in levels
export const venueOf = (storey: DisplayStorey): Venue => (isLevel(storey) ? (storey.slice(0, 2) as Facility) : 'main')
export const storeyName = (storey: DisplayStorey) =>
  storey === '5'
    ? 'Floor 5'
    : !isLevel(storey)
      ? floorName(storey)
      : levels[storey] + (venueOf(storey) === '14' ? ' level' : '')
/** What stands for the floor on a badge one or two characters wide. */
export const storeyBadge = (storey: DisplayStorey) =>
  !isLevel(storey) ? storey : storey.startsWith('11') ? storey[3] : levels[storey][0]
/** A venue's floors, highest first, as a building is read. */
export function storeysOf(venue: Venue, floors: readonly Floor[], showFifth = false): DisplayStorey[] {
  if (venue !== 'main') return (Object.keys(levels) as FacilityLevel[]).filter((l) => l.startsWith(venue)).reverse()
  const height = (floor: Floor) => (floor === 'B' ? 0 : Number(floor))
  const sorted = [...floors].sort((a, b) => height(b) - height(a))
  return showFifth ? ['5', ...sorted] : sorted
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
  // MapLibre uses mean Earth radius for Mercator altitude. EPSG:3857's
  // equatorial radius put the main model 85 cm below the terrain at UNBC.
  // The other venues retain the scale of their prepared roof meshes.
  const circumference = venue === 'main' ? 2 * Math.PI * 6371008.8 : CIRCUMFERENCE
  const metre = 1 / (circumference * Math.cos((lat * Math.PI) / 180))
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
export const storeyElevation = (storey: DisplayStorey): number =>
  storey === '5'
    ? ground.floor1 + 13.4
    : isLevel(storey)
      ? (placement.facilities[venueOf(storey) as Facility].elevations as Partial<Record<Storey, number>>)[storey]!
      : placement.main[storey].elevation

export interface FloorLabel extends RoomLabel {
  /** Orientation only. These labels have no room target on this floor. */
  caption?: boolean
  id: string
  at: [number, number, number]
}
export interface FloorLift {
  name: string
  uncertain: boolean
  at: [number, number, number]
}
export type FloorScene = DisplayFloor & { storey: Storey }
export interface DisplayFloor {
  storey: DisplayStorey
  frame: Frame
  positions: Float32Array
  colours: Uint8Array
  /** Signed priority for coincident faces, assigned before night colours are applied. */
  depthOrder: Int8Array
  indices: Uint32Array
  /** Initial indices that restore the deck's depth without drawing over outdoor paths. */
  depth?: number
  /** Up to `common` always; then the plain floor to `plain`, or the theatre steps from `plain` on. */
  common: number
  plain: number
  labels: FloorLabel[]
  rooms: RoomAreas
  lifts: FloorLift[]
  /** What of it says itself what it is made of. */
  own?: OwnMaterials
  /** Its real materials, in place of plain colours. */
  look?: FloorLook
}
/** The materials of the vertices from `first` on, by name. An empty name is for one that its colour stands for. */
export interface OwnMaterials {
  first: number
  materials: string[]
}

export function floorColours(colours: Uint8Array, dark: boolean) {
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

// Static overlaps are cut in surface_depth.py. A panel, vestibule or row
// switched on at runtime can still share a plane with another surface.
// Use the drawing's original material codes on both clients. A wall wins
// at a jamb and the door remains visible across the actual opening.
const WALL_SIDE = 2

function materialOrder(rgb: number) {
  switch (rgb) {
    case 0xa3a3a0: // wall side, including the return against the auditorium
      return WALL_SIDE
    case 0xdeded9: // wall cap
    case 0xdab069: // auditorium edge against an optional vestibule
    case 0xc9b9ed: // office top beside the theatre
      return 1
    case 0x83b9eb: // exterior doors
    case 0x9ecbf1: // sills
    case 0x84abcb: // passage sides
    case 0x85abca: // facility door sides
    case 0xaac3ce: // lower slab below stepped seating
    case 0xd49b50: // alternate riser shades in the stepped theatre
    case 0xd6a661:
    case 0xd8b070:
      return -1
    default:
      return 0
  }
}

export function floorPaint(colours: Uint8Array, dark: boolean) {
  const depthOrder = new Int8Array(colours.length / 3)
  for (let i = 0; i < colours.length; i += 3)
    depthOrder[i / 3] = materialOrder((colours[i] << 16) | (colours[i + 1] << 8) | colours[i + 2])
  return { colours: floorColours(colours, dark), depthOrder }
}

// Local ground samples at the proposed doors estimate the drawing's zero. Leave a skirt below the
// basement until the map's terrain is available, including on the low side of Building 10.
const SKIRT = 2
export const fallbackGround = { base: ground.floor1, foot: storeyElevation('B') - SKIRT }

export const deckElevation = (base = ground.floor1) => base + (storeyElevation('2') - ground.floor1)

/** Cut the main shell at the corresponding slab. Floor 1's drawing
 * includes a one-metre local offset. Around the basement the open buildings
 * are cut at Floor 1's slab. Other venues already use surveyed absolute heights. */
export function exteriorCut(storey: DisplayStorey | undefined, base = ground.floor1) {
  if (!storey) return undefined
  const height = storey === '1' || storey === 'B' ? ground.floor1 : storeyElevation(storey)
  // A small tolerance retains a coplanar terrace through GPU interpolation.
  return height + (venueOf(storey) === 'main' ? base - ground.floor1 : 0) + 0.005
}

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

/** Keep the Revit heights relative to Floor 1 and extend the wall bases into the terrain. */
export function shellVertices(drawing: Outline, frame: Frame, dark: boolean, { base, foot } = fallbackGround) {
  const { positions, indices } = drawing
  const colours = floorColours(drawing.colors, dark)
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

/** Buildings 08 and 10 have a Floor 1 this many metres above the rest of the campus's. */
export const RAISED_FLOOR = 1

/** The strip of outside wall between the height the campus is cut at and the part of Floor 1 above it, from
 * `raised-walls.json`: x, z, x, z in millimetres. The rest of the exterior stops at the cut. */
export function raisedWallVertices(walls: number[][], frame: Frame, dark: boolean, base = ground.floor1) {
  const [r, g, b] = floorColours(Uint8Array.of(0x75, 0x8c, 0x9c), dark)
  const out = new Float32Array(walls.length * 36)
  let at = 0
  for (const [ax, az, bx, bz] of walls)
    for (const [x, z, up] of [
      [ax, az, 0],
      [bx, bz, 0],
      [bx, bz, 1],
      [ax, az, 0],
      [bx, bz, 1],
      [ax, az, 1],
    ]) {
      // Down past the cut and up into the slab, so no line of ground shows at either edge.
      frame.write(out, at, x / 1000, z / 1000, base + (up ? RAISED_FLOOR + 0.02 : -0.02))
      out.set([r / 255, g / 255, b / 255], at + 3)
      at += 6
    }
  return out
}

// Only the perimeter bands from prepare-exterior.py. Roof supports extend
// through open galleries and the stair and railing faces belong outside.
const wallBands = new Set([0x758c9c, 0x7895a5, 0x8a9da9, 0x96abb4])

/** Vertical shell faces below the active slab, in the floor's own depth
 * space. Reusing the prepared exterior keeps the courtyards open. */
export const exteriorWalls = (...from: Parameters<typeof exteriorWallSteps>) =>
  runToCompletion(exteriorWallSteps(...from))
export function* exteriorWallSteps(
  shell: Outline,
  frame: Frame,
  storey: DisplayStorey,
  floor?: Pick<FloorScene, 'positions' | 'indices' | 'common' | 'depthOrder'>,
): Generator<void, Float32Array<ArrayBuffer>> {
  if (storey === 'B') return new Float32Array()
  const venue = venueOf(storey)
  const base = venue === 'main' ? ground.floor1 : storeyElevation(venue === '14' ? '14-1' : '11-1')
  const foot = venue === 'main' ? fallbackGround.foot : base - SKIRT
  // Floor 1 has local slabs a metre below the upper entry. Stop below
  // the lowest slab so the wall cannot cover a doorway at the cut.
  const ceiling = storeyElevation(storey) - 0.01
  const { indices, positions: p, colors } = shell
  const vertices: number[] = []
  const height = (i: number) => (p[i + 1] === 0 ? foot : base + p[i + 1])
  const same = (a: number, b: number) => p[a] === p[b] && p[a + 2] === p[b + 2]
  const point = (i: number) => vertices.push(p[i], p[i + 2], Math.min(height(i), ceiling))
  for (let i = 0; i < indices.length; i += 3) {
    if (i % PAUSE === 0) yield
    const a = 3 * indices[i]
    if (venue === 'main' && !wallBands.has((colors[a] << 16) | (colors[a + 1] << 8) | colors[a + 2])) continue
    const b = 3 * indices[i + 1]
    const c = 3 * indices[i + 2]
    // Each vertical wall quad has two plan coordinates. Do not flatten
    // a sloping roof onto the stair underneath it.
    if (!same(a, b) && !same(b, c) && !same(c, a)) continue
    const low = Math.min(height(a), height(b), height(c))
    if (low >= ceiling || Math.max(height(a), height(b), height(c)) - low < 1.1) continue
    point(a)
    point(b)
    point(c)
  }
  // Under the raised part of Floor 1, the strip from there down to the cut: what stands in its rooms showed through it.
  if (storey === '1')
    for (const wall of raisedWalls) {
      const [ax, az, bx, bz] = wall.map((v) => v / 1000)
      const [low, high] = [base - 0.02, base + RAISED_FLOOR - 0.01]
      vertices.push(ax, az, low, bx, bz, low, bx, bz, high, ax, az, low, bx, bz, high, ax, az, high)
    }
  // The shell follows the outside of the cladding. At an angle, the
  // gap to the inside face of the cut wall can reveal a strip of railing
  // below the slab. Continue the wall down through the slab thickness.
  // Only use standing walls on this level, never a lower gallery or door.
  const edges: number[] = []
  if (floor) {
    const { positions, indices, common, depthOrder } = floor
    // In the comparison, the full-height wells start on Floor 4.
    // Seal the sill there, including the cuts around the lower flights.
    const top = storeyElevation(storey === '5' ? '4' : storey) * frame.metre
    // The Sport Centre lobby sits over a lower roof. Its upper cut
    // and the lab wells need a full depth return behind the waist-high
    // walls wherever the simplified outer shell steps back from them.
    const bottom = venue === 'main' ? top - 0.2 * frame.metre : Math.min(top - 0.2 * frame.metre, base * frame.metre)
    const planMetre = Math.hypot(...frame.put(1, 0, 0))
    const length = (a: number, b: number) =>
      Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1])
    for (let i = 0; i < common; i += 3) {
      if (i % PAUSE === 0) yield
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3
      // At the windows only the 200 mm strip under the mullions
      // continues across the opening. Its 5 mm plate is lowered by
      // 10 mm in mainFloorScene. Extend the long leg of each half.
      const sill = positions[a + 2]
      if (
        venue === 'main' &&
        Math.abs((top - sill) / frame.metre - 0.005) < 0.001 &&
        sill === positions[b + 2] &&
        sill === positions[c + 2]
      ) {
        const ab = length(a, b),
          bc = length(b, c),
          ca = length(c, a)
        if (Math.abs(Math.min(ab, bc, ca) / planMetre - 0.2) >= 0.002) continue
        const [[width], [run, x, y], [diagonal]] = [
          [ab, a, b],
          [bc, b, c],
          [ca, c, a],
        ].sort((u, v) => u[0] - v[0])
        if (Math.abs(Math.hypot(width, run) - diagonal) > 0.002 * planMetre) continue
        const p = positions[x],
          q = positions[x + 1],
          r = positions[y],
          s = positions[y + 1]
        edges.push(p, q, sill, r, s, sill, p, q, bottom, p, q, bottom, r, s, sill, r, s, bottom)
        continue
      }
      if (depthOrder[indices[i]] !== WALL_SIDE) continue
      const z = Math.min(positions[a + 2], positions[b + 2], positions[c + 2])
      if (Math.abs(z - top) > 0.001 * frame.metre) continue
      for (const j of [a, b, c]) edges.push(positions[j], positions[j + 1], positions[j + 2] === z ? bottom : top)
    }
  }
  const result = new Float32Array(vertices.length + edges.length)
  for (let i = 0; i < vertices.length; i += 3) {
    if (i % PAUSE === 0) yield
    frame.write(result, i, vertices[i], vertices[i + 1], vertices[i + 2])
  }
  result.set(edges, vertices.length)
  return result
}

export type VestibuleMode = 'plan' | 'separate' | 'joined'

/** The drawing is cached across views. Keep overrides local to this scene,
 * including the picking plane, so search and routing keep each entrance ID. */
function vestibuleSurfaces(details: FloorDetails | undefined, mode: VestibuleMode) {
  const indices: number[] = []
  const groups = new Map<string, string[]>()
  if (mode === 'plan' || !details?.vestibules || !details.mesh) return { details, indices, groups }
  const rooms = { ...details.rooms }
  for (const [id, area] of Object.entries(details.vestibules)) {
    // In joined mode a shared entry stays on the circulation surface.
    // Raising the entire vestibule would put a block over stairs or a lobby.
    const link = mode === 'joined' ? area.joined : undefined
    if (link || mode === 'separate') {
      const [height, rings, anchor] = rooms[id]
      rooms[id] = [height + 575, link?.rings ?? rings, anchor]
      indices.push(...(link ?? area).indices)
    }
    const parent = link?.parent ?? area.passage
    if (mode === 'joined' && parent) {
      const members = groups.get(parent) ?? [parent]
      members.push(id)
      groups.set(parent, members)
    }
  }
  return { details: { ...details, rooms }, indices, groups }
}

/** Drawing controls only. Callers without a door menu keep the original sill view. */
export interface DoorDisplay {
  showRooms: boolean
  framePassages: boolean
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** The same rectangle serves the cutaway, plan, and hit testing.
 * A range is one bank, with no assumed partitions or number order. */
function lockerSurfaces(rooms: RoomAreas) {
  const positions: number[] = []
  const colours: number[] = []
  const indices: number[] = []
  const top = channels(drawingColours.lockers)
  const side = channels(drawingColours.lockerSide)
  for (const room of rooms.values()) {
    if (!room.locker || room.bottom === undefined) continue
    const ring = room.rings[0]
    const offset = positions.length / 3
    for (const point of ring) {
      positions.push(...point)
      colours.push(...top)
    }
    indices.push(offset, offset + 1, offset + 2, offset + 2, offset + 3, offset)
    for (const [i, [x, z, height]] of ring.entries()) {
      const a = offset + 4 + i * 2
      const b = offset + 4 + ((i + 1) % 4) * 2
      positions.push(x, z, height, x, z, room.bottom)
      colours.push(...side, ...side)
      indices.push(a, a + 1, b + 1, b + 1, b, a)
    }
  }
  return { positions, colours, indices }
}

/** Each lift's badge in the middle of its car, and the car's floor for the badge to stand on. */
function liftSurfaces(floor: Floor, frame: Frame, base: number) {
  const positions: number[] = []
  const colours: number[] = []
  const indices: number[] = []
  const lifts = placement.main[floor].lifts.map(([lift, x, y, z, unsure]): FloorLift => {
    const name = String(lift)
    const uncertain = !!unsure
    const known = liftCar(name, floor)
    const height = base + Number(y)
    if (!known) return { name, uncertain, at: frame.put(Number(x), Number(z), height) }
    const offset = positions.length / 3
    const fill = channels(uncertain ? drawingColours.liftCarUnsure : drawingColours.liftCar)
    for (const [u, v] of carRing(known)) {
      // Clear of a floor plate that runs on under the car.
      positions.push(...frame.put(u, v, height + 0.03))
      colours.push(...fill)
    }
    indices.push(offset, offset + 1, offset + 2, offset + 2, offset + 3, offset)
    return { name, uncertain, at: frame.put(known.car.at[0], known.car.at[1], height + 0.03) }
  })
  return { lifts, positions, colours, indices }
}

export const mainFloorScene = (...from: Parameters<typeof mainFloorSteps>) => runToCompletion(mainFloorSteps(...from))
export function* mainFloorSteps(
  floor: Floor,
  drawing: IndoorDrawing & { details?: FloorDetails },
  directory: Campus['directory'],
  frame: Frame,
  dark: boolean,
  doors?: DoorDisplay,
  vestibuleMode: VestibuleMode = 'plan',
  own?: OwnMaterials,
): Generator<void, FloorScene> {
  const base = storeyElevation(floor)
  const { positions: source, colors } = drawing
  const { details, indices: entryIndices, groups } = vestibuleSurfaces(drawing.details, vestibuleMode)
  const mesh = details?.mesh
  const { rooms, labels, visitorCount } = yield* mainAreaSteps(frame, base, { ...drawing, details })
  const lockers = lockerSurfaces(rooms)
  const lockerOffset = source.length + (mesh?.positions.length ?? 0)
  const cars = liftSurfaces(floor, frame, base)
  const carOffset = lockerOffset + lockers.positions.length
  const positions = new Float32Array(carOffset + cars.positions.length)
  const colours = new Uint8Array(positions.length)
  colours.set(colors)
  positions.set(lockers.positions, lockerOffset)
  colours.set(lockers.colours, lockerOffset)
  positions.set(cars.positions, carOffset)
  colours.set(cars.colours, carOffset)
  // The visitor's horizontal door faces share the exact depth of the
  // walkway. Give the plate, walking tint and threshold distinct heights.
  const steps = yield* stepFrontSteps(drawing)
  for (let i = 0; i < source.length; i += 3) {
    if (i % PAUSE === 0) yield
    const rgb = (colors[i] << 16) | (colors[i + 1] << 8) | colors[i + 2]
    const offset = rgb === 0x9ecbf1 ? 0.018 : rgb === 0xf7f7f5 ? -0.01 : 0
    const [x, y, z] = steps.corners.get(i) ?? [source[i], source[i + 1], source[i + 2]]
    frame.write(positions, i, x, z, base + y + offset)
  }
  yield
  trimThresholds(drawing, frame, base, positions)
  if (mesh) {
    const p = mesh.positions
    colours.set(mesh.colors, source.length)
    for (let i = 0; i < p.length; i += 3) {
      if (i % PAUSE === 0) yield
      frame.write(positions, source.length + i, p[i], p[i + 2], ground.floor1 + p[i + 1])
    }
  }
  yield
  // Merge like ranges so flat aisles and stepped seating stay mutually
  // exclusive. The depth-only deck remains at the start of the shared pass.
  // Copy runs between retired triangles. The GPU and the native contour
  // builder can then skip the old room edges, stairs and walls entirely.
  const hidden = new Set(details?.overhead)
  for (const offset of steps.unseen) hidden.add(offset)
  if (doors && !doors.showRooms) for (const offset of details?.roomDoors ?? []) hidden.add(offset)
  const sills = doors && !doors.showRooms ? [] : (details?.roomSills ?? [])
  const panels = doors?.framePassages ? details?.passageDoors : undefined
  if (panels) for (const offset of panels.offsets) hidden.add(offset)
  // Leave only the outer doors when the entrance and its destination share a top.
  const panelEnd = (vestibuleMode === 'joined' ? panels?.joinedEnd : undefined) ?? panels?.indices.length ?? 0
  const omit = [...hidden].sort((a, b) => a - b)
  const indices = new Uint32Array(
    drawing.indices.length +
      (mesh?.indices.length ?? 0) +
      lockers.indices.length +
      cars.indices.length +
      entryIndices.length +
      sills.length +
      panelEnd -
      3 * omit.length,
  )
  let write = 0
  let next = 0
  let skip = 0
  const copyTo = (end: number) => {
    if (end > next) indices.set(drawing.indices.subarray(next, end), write)
    write += end - next
    next = end
  }
  const visitorRange = (end: number) => {
    while (skip < omit.length && omit[skip] < end) {
      copyTo(omit[skip++])
      next += 3
    }
    copyTo(end)
  }
  const extraRange = (start: number, end: number) => {
    if (!mesh) return
    for (let i = start; i < end; i++) indices[write++] = mesh.indices[i] + source.length / 3
  }
  extraRange(0, mesh?.common ?? 0)
  for (const index of sills) indices[write++] = index + source.length / 3
  for (const index of entryIndices) indices[write++] = index + source.length / 3
  if (panels) for (let i = 0; i < panelEnd; i++) indices[write++] = panels.indices[i] + source.length / 3
  visitorRange(drawing.common)
  for (const index of lockers.indices) indices[write++] = index + lockerOffset / 3
  for (const index of cars.indices) indices[write++] = index + carOffset / 3
  const common = write
  visitorRange(drawing.solidEnd)
  extraRange(mesh?.common ?? 0, mesh?.solidEnd ?? 0)
  const plain = write
  visitorRange(drawing.indices.length)
  extraRange(mesh?.solidEnd ?? 0, mesh?.indices.length ?? 0)
  yield
  for (const members of groups.values()) {
    const rings = members.flatMap((id) => rooms.get(id)?.rings ?? [])
    for (const id of members) {
      const area = rooms.get(id)
      if (area) area.groupRings = rings
    }
  }
  function mapLabel(id: string, i: number): RoomLabel {
    if (floor === '1' && exteriorVestibules.includes(id)) return { rank: 'detail', text: 'Entrance / exit' }
    if (vestibuleMode === 'separate' && details?.vestibules?.[id]) return { rank: 'number', text: id }
    if (i < visitorCount) return roomLabel(id, directory.pick(id, floor)?.description ?? '')
    if (id === printingOffice.label) return { rank: 'room', text: printingOffice.name + '\n' + id }
    if (rooms.get(id)?.locker) return { rank: 'number', text: 'Lockers', omitId: true }
    return { rank: 'number', text: id }
  }
  const names = labels.map<FloorLabel>(([id, x, y, z], i) => ({
    ...mapLabel(id, i),
    id,
    caption: id === rotunda,
    at: frame.put(x / 1000, z / 1000, base + y / 1000),
  }))
  // 07-220 is under 07-S201. Keep it searchable at its actual door,
  // without putting a label or a room hit target on the seating above.
  if (floor === '1' && mesh) {
    const below = names.find((l) => l.id === '07-220')
    if (below) {
      rooms.delete(below.id)
      below.rank = 'never'
      below.text = '07-220\nUnder stairs'
      below.at = frame.put(-11.749, 74.369, ground.floor1 + 0.043)
    }
  }
  // Centre each caption behind its pair of upper vestibules, leaving the
  // four doors visible. The theatre directory entries belong to Floor 1.
  if (floor === '2' && mesh) {
    names.push({
      id: '07-276',
      caption: true,
      rank: 'detail',
      text: '07-276\nUpper entry',
      at: frame.put(-20.784, 74.122, base + 0.028),
    })
    for (const [room, x, z] of [
      ['07-212', -12, 55.9],
      ['07-238', -3.6, 84.8],
    ] as const) {
      names.push({
        id: room + ' upper',
        caption: true,
        rank: 'room',
        text: room + '\nUpper entrances',
        at: frame.put(x, z, ground.floor1 + 3),
      })
    }
  }
  yield
  return {
    storey: floor,
    frame,
    positions,
    ...floorPaint(colours, dark),
    indices,
    depth: details?.depth,
    common,
    plain,
    rooms,
    labels: names,
    lifts: cars.lifts,
    own,
  }
}

/** The visitor encodes openings as pairs of triangles. Some span a deep
 * recess. Preserve the opening width and draw a 16 cm threshold through it. */
function trimThresholds(
  drawing: IndoorDrawing & { details?: FloorDetails },
  frame: Frame,
  base: number,
  out: Float32Array,
) {
  // A deep recess can be longer than the door is wide. The model's jamb
  // direction decides which edge to shorten for those openings.
  const deep = new Set(drawing.details?.deepThresholds)
  const { positions: p, colors, indices } = drawing
  for (let i = 0; i + 5 < indices.length; i += 3) {
    const a = indices[i] * 3
    if (colors[a] !== 0x9e || colors[a + 1] !== 0xcb || colors[a + 2] !== 0xf1) continue
    if (indices[i + 2] !== indices[i + 3] || indices[i] !== indices[i + 5]) continue
    const b = indices[i + 1] * 3
    const c = indices[i + 2] * 3
    const d = indices[i + 4] * 3
    if (p[a + 1] !== p[b + 1] || p[a + 1] !== p[c + 1] || p[a + 1] !== p[d + 1]) continue
    const length = (j: number) => Math.hypot(p[j] - p[a], p[j + 2] - p[a + 2])
    const across = length(b) < length(d) !== deep.has(i) ? b : d
    const depth = length(across)
    if (depth <= 0.16) continue
    const inset = (1 - 0.16 / depth) / 2
    for (const j of [a, b, c, d]) {
      const t = j === c || j === across ? -inset : inset
      const x = p[j] + t * (p[across] - p[a])
      const z = p[j + 2] + t * (p[across + 2] - p[a + 2])
      frame.write(out, j, x, z, base + p[j + 1] + 0.018)
    }
    i += 3
  }
}

export { washroomColour } from './facilityPalette'

/** A CAD plan, in the colours the main building's drawing uses. */
export function facilityFloorScene<L extends FacilityLevel | '5'>(
  level: L,
  floor: DrawingFloor,
  frame: Frame,
  dark: boolean,
  doors?: DoorDisplay,
): DisplayFloor & { storey: L } {
  const base = storeyElevation(level)
  const positions: number[] = []
  const colours: number[] = []
  const add = (points: readonly number[], colour: (triangle: number) => number[], lift = 0) => {
    for (let i = 0; i < points.length; i += 3) {
      positions.push(...frame.put(points[i], points[i + 2], base + points[i + 1] + lift))
      colours.push(...colour(Math.floor(i / 9)))
    }
  }
  const [walkway, stairs, treads, opening, top, side] = [
    drawingColours.walkway,
    drawingColours.stairs,
    drawingColours.treads,
    drawingColours.opening,
    drawingColours.wallTop,
    drawingColours.wallSide,
  ].map(channels)
  for (const region of floor.regions) add(region.positions, () => walkway)
  const riser = stairs.map((c) => Math.round(c * 0.84))
  add(
    floor.stairs,
    (t) => {
      const i = t * 9
      return floor.stairs[i + 1] === floor.stairs[i + 4] && floor.stairs[i + 1] === floor.stairs[i + 7] ? stairs : riser
    },
    level === '5' ? 0.02 : 0,
  )
  const block = (faces: readonly number[], top: number[], side: number[], height: number) =>
    add(
      faces.map((v, i) => (i % 3 === 1 ? Math.min(v, height) : v)),
      (t) => (faces[t * 9 + 1] === faces[t * 9 + 4] && faces[t * 9 + 1] === faces[t * 9 + 7] ? top : side),
    )
  // Cut at waist height like the main building's, so rooms show over the near wall.
  block(floor.walls, top, side, WALL)
  block(floor.counters ?? [], channels(drawingColours.counter), channels(drawingColours.counterSide), WALL)
  // A vertical door panel disappears in plan. Draw the threshold between
  // its two jambs, above the walking surface, like the main floor drawing.
  function strip(
    segments: number[],
    stride: number,
    halfWidth: number,
    at: number | undefined,
    colour: number[],
    openings?: Set<number>,
  ) {
    for (let i = 0; i < segments.length; i += stride) {
      const [x, y, z, u, , v] = segments.slice(i, i + 6)
      const room = openings?.has(i / stride)
      if (room && doors && !doors.showRooms) continue
      const panel = openings && !room && doors?.framePassages
      const h = panel ? WALL : (at ?? y + 0.01)
      const length = Math.hypot(u - x, v - z)
      if (!length) continue
      const dx = (halfWidth * (v - z)) / length
      const dz = (halfWidth * (x - u)) / length
      const a = [x - dx, h, z - dz],
        b = [u - dx, h, v - dz]
      const c = [x + dx, h, z + dz],
        d = [u + dx, h, v + dz]
      add([...a, ...b, ...c, ...c, ...b, ...d], () => colour)
      if (panel) {
        // The CAD wall quads already end at the jambs. Raise only the span between them.
        const shade = colour.map((v) => Math.round(v * 0.84))
        for (const [p, q] of [
          [a, b],
          [b, d],
          [d, c],
          [c, a],
        ]) {
          const start = [p[0], 0, p[2]],
            end = [q[0], 0, q[2]]
          add([...start, ...end, ...p, ...p, ...end, ...q], () => shade)
        }
      }
    }
  }
  // Match the 95 mm CAD reveal plus its 10 mm grid clearance. Keep the
  // marker above the entrance landing and below the first raised tread.
  strip(floor.doors, 18, 0.105, 0.045, opening, new Set(floor.roomDoors))
  strip(floor.treads, 6, 0.035, undefined, treads)
  const rooms: RoomAreas = new Map()
  for (const { rings, number, use, faces, at, markings, yellowMarkings } of floor.cells ?? []) {
    // The lower playing surfaces and the upper training deck carry walks.
    // Squash courts are enclosed rooms, unlike the two open halls.
    const raised =
      use !== 'walkway' &&
      use !== 'field' &&
      use !== 'gym' &&
      use !== 'track' &&
      !(level === '14-3' && use === 'fitness')
    const height = base + (raised ? WALL : 0.015)
    const area = roomArea(frame, rings, height, raised ? WALL : 0)
    const anchor = frame.put(...at, height)
    rooms.set(number ?? 'cell-' + rooms.size, {
      ...area,
      anchor,
      unlisted: number || use === 'walkway' ? undefined : facilityUses[use][1],
    })
    if (use === 'walkway') continue
    if (markings) strip(markings, 6, 0.08, 0.035, channels(drawingColours.label))
    if (yellowMarkings) strip(yellowMarkings, 6, 0.08, 0.033, channels('#e5b04a'))
    const rgb = channels(facilityUses[use][0])
    const vertices = area.rings.flat()
    for (const index of faces) {
      positions.push(...vertices[index])
      colours.push(...rgb)
    }
    if (!raised) continue
    const shade = rgb.map((c) => Math.round(c * 0.85))
    for (const ring of area.rings) {
      let a = ring[ring.length - 1]
      const foot = base * frame.metre
      for (const b of ring) {
        positions.push(...a, ...b, a[0], a[1], foot, a[0], a[1], foot, ...b, b[0], b[1], foot)
        for (let j = 0; j < 6; j++) colours.push(...shade)
        a = b
      }
    }
  }
  const count = positions.length / 3
  return {
    storey: level,
    frame,
    positions: new Float32Array(positions),
    ...floorPaint(new Uint8Array(colours), dark),
    indices: Uint32Array.from({ length: count }, (_, i) => i),
    common: count,
    plain: count,
    rooms,
    labels: floor.rooms.map((room) => ({
      ...roomLabel(room.number, room.name, true),
      id: room.number,
      at: rooms.get(room.number)?.anchor ?? frame.put(...room.at, base + 0.1),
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
