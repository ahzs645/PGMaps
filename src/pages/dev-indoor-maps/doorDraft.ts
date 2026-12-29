import { city, fitCampus, modelMetres, original, pixel } from './alignment'
import type { Campus, Floor, Place } from './campus'
import { maxEntranceGap } from './entrances'
import type { ModelRoom } from './modelNumbers'
import {
  apart,
  current,
  pathLinesNow,
  placeOf,
  reachPoint,
  type PathDesk,
  type PathProblem,
  type Spot,
} from './pathDraft'
import type { DoorLink, PathEdits } from './pathEditsFile'
import type { XY } from './walking'

// Doors and the path point each one meets. Indoor places are in the drawing's own metres.

const fit = fitCampus(original)
export const onMap = ([x, z]: XY): XY => fit.forward(pixel(x, z)) as XY
const inDrawing = (at: XY): XY => {
  const [x, z] = modelMetres(fit.inverse(at)!)
  return [Number(x.toFixed(3)), Number(z.toFixed(3))]
}

export type DoorRow = {
  room: string
  floor: Floor
  /** The room's own stop, and the doorway, on the map. */
  at: XY
  door: XY
  /** The path and the point it meets. The bus loop door is on a stretch, so it has no point. */
  path?: string
  to?: string
  state: 'reviewed' | 'moved' | 'added' | 'off'
}
/** Every door between the paths and the buildings, and those taken out. */
export function doorRows(desk: PathDesk): DoorRow[] {
  const { held, edits } = desk
  const { edges } = current(desk)
  const pathAt = (node: string) =>
    edges.find((e) => e.sourceRoute && (e.from === node || e.to === node))?.sourceRoute ?? undefined
  const reviewed = held.entrances.map(({ room, floor, x, z, via, sill, trail, target }): DoorRow => {
    const link = edits.doors?.[room]
    const own = {
      room,
      floor: floor as Floor,
      at: onMap([x, z]),
      door: onMap((via?.[(sill ?? 1) - 1] ?? [x, z]) as XY),
    }
    if (link === null) return { ...own, state: 'off' }
    if (link) return { ...own, path: pathAt(link.to), to: link.to, state: 'moved' }
    return { ...own, path: trail, to: desk.walks.nodes[target] && target, state: 'reviewed' }
  })
  const known = new Set(held.entrances.map((e) => e.room))
  const added = Object.entries(edits.doors ?? {}).flatMap(([room, link]): DoorRow[] =>
    link?.floor && link.at && link.door && !known.has(room)
      ? [
          {
            room,
            floor: link.floor,
            at: onMap(link.at),
            door: onMap(link.door),
            path: pathAt(link.to),
            to: link.to,
            state: 'added',
          },
        ]
      : [],
  )
  return [...reviewed, ...added].sort((a, b) => a.room.localeCompare(b.room))
}

/** From the room's stop through the doorway to the path. */
export function doorMetres(desk: PathDesk, { at, door, to }: Pick<DoorRow, 'at' | 'door' | 'to'>) {
  const end = to && placeOf(desk, to)
  return end ? apart(desk, at, door) + apart(desk, door, end) : undefined
}

/** Where a straight line from the path to the room first meets the building. */
function doorway(at: XY, from: XY): XY {
  let first = 1
  for (const ring of city.geometry.coordinates)
    ring.slice(1).forEach(([u, v], i) => {
      const [x, y] = ring[i]
      const [dx, dy, ex, ey] = [at[0] - from[0], at[1] - from[1], u - x, v - y]
      const cross = dx * ey - dy * ex
      if (!cross) return
      const t = ((x - from[0]) * ey - (y - from[1]) * ex) / cross
      const s = ((x - from[0]) * dy - (y - from[1]) * dx) / cross
      if (t >= 0 && t < first && s >= 0 && s <= 1) first = t
    })
  // Under an overhang the path can already be inside the outline. Halfway is a start to drag from.
  const t = first < 1 ? first : 0.5
  return [from[0] + t * (at[0] - from[0]), from[1] + t * (at[1] - from[1])]
}

const withDoors = (desk: PathDesk, room: string, link: DoorLink | null | undefined): PathEdits => {
  const doors = { ...desk.edits.doors }
  if (link === undefined) delete doors[room]
  else doors[room] = link
  return { ...desk.edits, doors: Object.keys(doors).length ? doors : undefined }
}
/** Joins a door, or any room directions can reach, to a point of a path. */
export function linkDoor(desk: PathDesk, place: Pick<Place, 'name' | 'floor' | 'local'>, node: string): PathEdits {
  const end = placeOf(desk, node)
  if (!end) return desk.edits
  const reviewed = desk.held.entrances.find((e) => e.room === place.name)
  if (reviewed) return withDoors(desk, place.name, reviewed.target === node ? undefined : { to: node })
  return withDoors(desk, place.name, {
    to: node,
    floor: place.floor,
    at: [Number(place.local[0].toFixed(3)), Number(place.local[1].toFixed(3))],
    door: inDrawing(doorway(onMap(place.local), end)),
  })
}
/** The same for a door that is already on the map. */
export function linkDoorRow(desk: PathDesk, { room, floor, state }: DoorRow, node: string): PathEdits {
  const link = desk.edits.doors?.[room]
  if (state === 'added' && link?.at) return withDoors(desk, room, { ...link, to: node })
  return linkDoor(desk, { name: room, floor, local: [0, 0] }, node)
}
/** The doorway that a point let go here would land on. The bus loop door meets the middle of a
 * measured stretch, so it stays there. */
export function doorwayNear(desk: PathDesk, at: XY, reach: number): Extract<Spot, { door?: string }> | undefined {
  const [near] = doorRows(desk)
    .filter((row) => !row.path || row.to)
    .map((row) => ({ row, metres: apart(desk, at, row.door) }))
    .filter(({ metres }) => metres <= reach)
    .sort((a, b) => a.metres - b.metres)
  return near && { at: near.row.door, door: near.row.room }
}
/** Makes a path point on a doorway the place where that door meets the paths. The path that the door met
 * before is carried on to it, so directions keep both. */
export function meetDoor(desk: PathDesk, room: string, node: string): PathEdits {
  const row = doorRows(desk).find((d) => d.room === room)
  if (!row || row.to === node || !placeOf(desk, node)) return desk.edits
  const edits = linkDoorRow(desk, row, node)
  const { path, to } = row
  if (!path || !to || pathLinesNow(desk, path).some((line) => line.includes(node))) return edits
  return reachPoint({ ...desk, edits }, path, to, node)
}
/** Takes a door out of directions. A reviewed one stays on the list, to put back. */
export const unlinkDoor = (desk: PathDesk, room: string): PathEdits =>
  withDoors(desk, room, desk.held.entrances.some((e) => e.room === room) ? null : undefined)
/** Puts a reviewed door back where it met the paths. */
export const revertDoor = (desk: PathDesk, room: string): PathEdits => withDoors(desk, room, undefined)
/** Moves the doorway of an added door. A reviewed one was measured. */
export function moveDoor(desk: PathDesk, room: string, to: XY): PathEdits {
  const link = desk.edits.doors?.[room]
  return link?.door ? withDoors(desk, room, { ...link, door: inDrawing(to) }) : desk.edits
}

/** What has to be put right with the doors before the changes can be saved. */
export function doorProblems(desk: PathDesk): PathProblem[] {
  const rows = new Map(doorRows(desk).map((row) => [row.room, row]))
  return Object.entries(desk.edits.doors ?? {}).flatMap(([room, link]): PathProblem[] => {
    if (!link) return []
    const row = rows.get(room)
    if (!row) return [{ door: room, message: 'There is no door ' + room + ' here.' }]
    if (!row.path) return [{ door: room, message: 'The path point this door met is gone. Connect it again.' }]
    const metres = doorMetres(desk, row)!
    return metres > maxEntranceGap
      ? [
          {
            door: room,
            message: `This door is ${Math.ceil(metres)} m from its path. Bring the path to within ${maxEntranceGap} m.`,
          },
        ]
      : []
  })
}
export const differentDoors = ({ edits }: PathDesk, other: PathEdits) =>
  [...new Set([...Object.keys(edits.doors ?? {}), ...Object.keys(other.doors ?? {})])].filter(
    (room) => JSON.stringify(edits.doors?.[room]) !== JSON.stringify(other.doors?.[room]),
  )
/** Every room and stair that directions can reach. The directory itself only answers searches. */
export function doorPlaces({ directory, modelRooms }: Pick<Campus, 'directory'> & { modelRooms: ModelRoom[] }) {
  const rooms = modelRooms.flatMap((room) => (room.listed && directory.pick(room.number, room.floor)) || [])
  const buildings = new Set(rooms.map((place) => place.name.slice(0, 2)))
  const stairs = [...buildings].flatMap((building) => directory.search(building + '-S', 99))
  return [...new Map([...rooms, ...stairs].map((place) => [place.key, place])).values()]
}
/** Places close enough to a path point to be its door, nearest first. */
export function placesNear(desk: PathDesk, node: string, places: readonly Place[]) {
  const end = placeOf(desk, node)
  if (!end) return []
  return places
    .map((place) => ({ place, metres: apart(desk, onMap(place.local), end) }))
    .filter(({ metres }) => metres <= maxEntranceGap)
    .sort((a, b) => a.metres - b.metres)
}
