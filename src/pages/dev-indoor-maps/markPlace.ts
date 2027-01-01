/** Where a mark is on the map, and where it goes when it moves. No DOM. */
import { fitCampus, original } from './alignment'
import { buildingOf, onFloor, type CampusMark, type MarkFloor } from './campusMarks'
import { destinations } from './facilityRoutes'
import { venueFrame, venueOf, type Storey, type Venue } from './mapFloors'
import type { MarkSpot } from './marksDraft'
import type { ModelRoom } from './modelNumbers'
import type { XY } from './walking'

const fit = fitCampus(original)
const frames = new Map<Venue, ReturnType<typeof venueFrame>>()
function frameOf(venue: Venue) {
  let frame = frames.get(venue)
  if (!frame) frames.set(venue, (frame = venueFrame(venue, fit)))
  return frame
}

/** Longitude and latitude of a place on a floor or outdoors. */
export const onMap = ({ floor, at }: Pick<CampusMark, 'floor' | 'at'>): XY =>
  floor === 'outdoors' ? at : frameOf(venueOf(floor)).at(...at)

/** The floor's own metres straight above or below a place on the map. */
export function onDrawing(storey: Storey, at: XY): XY {
  const frame = frameOf(venueOf(storey))
  const [ox, oy] = frame.put(0, 0, 0)
  const [ax, ay] = frame.put(1, 0, 0)
  const [bx, by] = frame.put(0, 1, 0)
  const [gx, gy] = frame.locate(at, 0)
  const [a, b, c, d, e, f] = [ax - ox, bx - ox, ay - oy, by - oy, gx - ox, gy - oy]
  const det = a * d - b * c
  return [(d * e - b * f) / det, (a * f - c * e) / det]
}

export interface FloorRoom {
  number: string
  at: XY
}
/** The numbered rooms of a floor, each of which a mark can belong to. */
export function roomsOn(storey: Storey, modelRooms: readonly ModelRoom[]): FloorRoom[] {
  if (venueOf(storey) !== 'main')
    return destinations.flatMap(({ id, level, at }) =>
      level === storey && /^\d\d-/.test(id) ? { number: id, at } : [],
    )
  return modelRooms.filter(({ floor, number }) => floor === storey && /^\d\d-/.test(number))
}
/** The one whose number is closest, in a straight line. */
export function roomNear(rooms: readonly FloorRoom[], [x, z]: XY) {
  let best: FloorRoom | undefined
  let least = Infinity
  for (const room of rooms) {
    const away = Math.hypot(room.at[0] - x, room.at[1] - z)
    if (away < least) [best, least] = [room, away]
  }
  return best && { ...best, metres: least }
}

/** A spot on a floor with the building it is in: that of the closest room, as the buildings share their floors. */
export const spotOn = (storey: Storey, at: XY, modelRooms: readonly ModelRoom[]): MarkSpot => ({
  floor: storey,
  at,
  building: buildingOf(storey) ?? roomNear(roomsOn(storey, modelRooms), at)?.number.slice(0, 2) ?? '07',
})

/**
 * The same mark on another floor, or outdoors. Within a building it stays straight above or below, and
 * so it does going out. In a building somewhere else it starts at that building's closest room.
 */
export function spotAcross(mark: CampusMark, floor: MarkFloor, modelRooms: readonly ModelRoom[]): MarkSpot {
  if (floor === 'outdoors') return { floor, at: onMap(mark) }
  const venue = venueOf(floor)
  if (onFloor(mark) && venueOf(mark.floor) === venue) return spotOn(floor, mark.at, modelRooms)
  const at = onDrawing(floor, onMap(mark))
  const near = roomNear(roomsOn(floor, modelRooms), at)
  return spotOn(floor, near && near.metres > 15 ? near.at : at, modelRooms)
}

/** Metres a degree of latitude is. */
const DEGREE = 111_320
/** A mark some metres to the right and up on the screen, whichever way the map is turned. */
export function nudged(mark: CampusMark, right: number, up: number, bearing: number): XY {
  const turn = (bearing * Math.PI) / 180
  const east = right * Math.cos(turn) + up * Math.sin(turn)
  const north = up * Math.cos(turn) - right * Math.sin(turn)
  const [lng, lat] = onMap(mark)
  const there: XY = [lng + east / (DEGREE * Math.cos((lat * Math.PI) / 180)), lat + north / DEGREE]
  if (!onFloor(mark)) return there
  // The step is measured on the drawing, whose metres are the map's to within its fit.
  const [x, z] = onDrawing(mark.floor, there)
  const [dx, dz] = [x - mark.at[0], z - mark.at[1]]
  const scale = Math.hypot(right, up) / (Math.hypot(dx, dz) || 1)
  return [mark.at[0] + dx * scale, mark.at[1] + dz * scale]
}
