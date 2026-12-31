/**
 * What a tap on the map means to the Access editor, and how its drawings turn into rules. Places on a floor are
 * the drawing's metres; outdoors they are longitude and latitude, measured in metres by `ground`. No DOM.
 */
import { freshId, putItem } from './accessDraft'
import type { AccessRules } from './accessFiles'
import { hallwayPiece, outlineProblem, shapeAt, type Wall } from './areaDraw'
import type { XZ } from './areaShape'
import type { AreaFence, CampusFloor, ClosedArea } from './campusRules'
import type { DoorSpot } from './doorPlaces'
import type { FloorShapes } from './floorShapes'
import { plural } from './EditorChanges'
import { storeyName, venueOf, type Storey } from './mapFloors'
import type { AccessDraw } from './state/access'
import { ground, outdoorWalls } from './outdoorWalls'

export type Surface = ClosedArea['floor']
export const surfaceName = (surface: Surface) => (surface === 'outdoors' ? 'Outdoors' : storeyName(surface))
export const onMain = (surface: Surface): surface is CampusFloor =>
  surface !== 'outdoors' && venueOf(surface) === 'main'

const same = (at: XZ) => at
/** To the metres that areas are drawn in, and back to what the file holds. */
export const measureOf = (surface: Surface) => (surface === 'outdoors' ? ground : { to: same, from: same })
export const wallsOf = (surface: Surface, shapes?: FloorShapes): readonly Wall[] =>
  surface === 'outdoors' ? outdoorWalls : (shapes?.walls ?? [])

/** A millimetre indoors and a centimetre outdoors is as fine as anyone can draw. */
export const rounded = (surface: Surface, ring: readonly XZ[]): XZ[] => {
  const digits = surface === 'outdoors' ? 7 : 3
  return ring.map(([x, z]) => [Number(x.toFixed(digits)), Number(z.toFixed(digits))])
}

/** An area with another outline. When the whole of it moved, its gates move as well. */
export function withRing(area: ClosedArea, ring: readonly XZ[]): ClosedArea {
  const by = ring[0].map((n, i) => n - area.ring[0][i])
  const { fence } = area
  const whole =
    ring.length === area.ring.length &&
    ring.every((p, k) => p.every((n, i) => Math.abs(n - area.ring[k][i] - by[i]) < 3e-7))
  if (!fence?.gates || !whole) return { ...area, ring: [...ring] }
  const gates = fence.gates.map((gate) => ({
    ...gate,
    at: rounded(area.floor, [[gate.at[0] + by[0], gate.at[1] + by[1]]])[0],
  }))
  return { ...area, ring: [...ring], fence: { ...fence, gates } }
}

/** A new closed area. Throws in words when the outline cannot be one. */
export function addArea(
  rules: AccessRules,
  surface: Surface,
  ring: readonly XZ[],
  name = 'New area',
  fence?: AreaFence,
) {
  const wrong =
    fence && surface !== 'outdoors'
      ? 'A fence goes outdoors. Show the campus from outside to draw one.'
      : outlineProblem(ring.map(measureOf(surface).to))
  if (wrong) throw Error(wrong)
  const id = freshId(rules.areas, name)
  const area: ClosedArea = {
    id,
    name,
    floor: surface,
    ring: rounded(surface, ring),
    mode: 'closed',
    ...(fence && { fence }),
  }
  return { id, rules: putItem(rules, 'areas', area) }
}

/** Nobody walks through less than this, in metres. */
const NARROW = 0.6
const away = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** The room at a place, or from wall to wall across the hallway there. */
export function roomOrHallway(shapes: FloorShapes, at: XZ, length: number) {
  const room = shapeAt(shapes.rooms, at)
  if (room) return { ring: room.ring, name: room.id ? 'Room ' + room.id : 'New area' }
  const ring = hallwayPiece([...shapes.walls, ...shapes.openings], at, length)
  // Between the two faces of a wall is no hallway.
  if (!ring || Math.min(away(ring[0], ring[1]), away(ring[1], ring[2])) < NARROW) return undefined
  return { ring, name: 'Part of the hallway' }
}

/** With the last corner taken back. Without any, the area can start on another floor. */
export function withoutLast<D extends Extract<AccessDraw, { corners: XZ[] }>>(draw: D): D {
  const corners = draw.corners.slice(0, -1)
  return { ...draw, corners, surface: corners.length ? draw.surface : undefined }
}

/** What to do next while something is drawn. */
export function drawHint(draw: AccessDraw) {
  if (draw.how === 'link') return draw.from ? 'Tap the point at its other end.' : 'Tap the point where it starts.'
  if (draw.how === 'room') return 'Tap a room, or a hallway to block that piece of it.'
  const count = draw.corners.length
  if (draw.how === 'rectangle')
    return count ? 'Tap the corner across from it.' : 'Drag across the area, or tap two corners.'
  if (!count) return 'Tap each corner on the map.'
  return plural(count, 'corner') + (count > 2 ? ' · Tap the first one again to finish.' : ' · Tap the next one.')
}

/** The nearest of some places on the screen, within reach of a tap. */
export function nearest<T>(
  items: readonly T[],
  screen: (item: T) => readonly [number, number] | undefined,
  { x, y }: { x: number; y: number },
  reach: number,
): T | undefined {
  let best: T | undefined
  for (const item of items) {
    const at = screen(item)
    const away = at ? Math.hypot(at[0] - x, at[1] - y) : Infinity
    if (away < reach) [best, reach] = [item, away]
  }
  return best
}

/** The room's own door, for a tap inside a room. */
export function doorOfRoom(
  spots: ReadonlyMap<string, DoorSpot>,
  shapes: FloorShapes | undefined,
  floor: Storey,
  at: XZ,
) {
  const room = shapes && shapeAt(shapes.rooms, at)?.id
  const spot = room ? spots.get('room:' + room) : undefined
  return spot?.floor === floor ? spot : undefined
}
