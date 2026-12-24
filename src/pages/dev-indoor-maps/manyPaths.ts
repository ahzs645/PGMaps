import {
  metresOf,
  pathHeld,
  pathLinesNow,
  placeOf,
  removePath,
  describePath,
  current,
  nearestOn,
  allPaths,
  type PathDesk,
} from './pathDraft'
import type { PathEdit, PathEdits } from './pathEditsFile'
import type { XY } from './walking'

// Several paths at once: choosing them, and changing them as one step. No DOM.

/** Adds a path to those chosen, or takes it out. */
export const togglePath = (chosen: readonly string[], id: string) =>
  chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id]

/** The fields that can be set for several. A name belongs to one path. */
export type SharedFields = Pick<PathEdit, 'kind' | 'closed' | 'note'>
/** Said of a field that is not the same in all of them. */
export const MIXED = 'mixed'

/** What the paths have in common, field by field. */
export function sharedFields({ edits }: PathDesk, ids: readonly string[]) {
  const same = <K extends keyof SharedFields>(key: K): SharedFields[K] | typeof MIXED => {
    const [first, ...rest] = ids.map((id) => edits.paths[id]?.[key])
    return rest.every((value) => value === first) ? first : MIXED
  }
  return { kind: same('kind'), closed: same('closed'), note: same('note') }
}

/** Sets a field on all of them as one change. A path that has to stay open is left open. */
export function describeMany(desk: PathDesk, ids: readonly string[], patch: SharedFields): PathEdits {
  return ids.reduce(
    (edits, id) =>
      !pathLinesNow({ ...desk, edits }, id).length || (patch.closed && pathHeld({ ...desk, edits }, id))
        ? edits
        : describePath({ ...desk, edits }, id, patch),
    desk.edits,
  )
}
/** Takes all of them out as one change, but for those a door or a bridge needs. */
export const removeMany = (desk: PathDesk, ids: readonly string[]): PathEdits =>
  ids.reduce((edits, id) => removePath({ ...desk, edits }, id), desk.edits)
/** Those that cannot be closed or taken out. */
export const heldOf = (desk: PathDesk, ids: readonly string[]) => ids.filter((id) => pathHeld(desk, id))
export const metresOfMany = (desk: PathDesk, ids: readonly string[]) =>
  ids.reduce((sum, id) => sum + metresOf(desk, pathLinesNow(desk, id)), 0)

/** Whether a stretch comes into a ring, such as a box on a turned map. */
export function touches([a, b]: readonly [XY, XY], ring: readonly XY[]) {
  const inside = ([x, y]: XY) => {
    let within = false
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within
    })
    return within
  }
  const side = ([px, py]: XY, [qx, qy]: XY, [rx, ry]: XY) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
  return (
    inside(a) ||
    inside(b) ||
    ring.some((c, i) => {
      const d = ring[(i + 1) % ring.length]
      return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)
    })
  )
}
const placesOf = (desk: PathDesk, id: string) =>
  pathLinesNow(desk, id).map((line) => line.map((node) => placeOf(desk, node)!))
/** Every path with any part in a ring of places on the map. */
export const pathsIn = (desk: PathDesk, ring: readonly XY[]) =>
  allPaths(desk).filter((id) =>
    placesOf(desk, id).some((line) => line.slice(1).some((to, i) => touches([line[i], to], ring))),
  )

/** The paths a tap may have meant: those within `reach` metres that are hardly further than the nearest. */
export function pathsAt(desk: PathDesk, at: XY, reach: number, close: number) {
  const near = allPaths(desk)
    .flatMap((id) => {
      const away = Math.min(
        ...placesOf(desk, id).flatMap((line) => line.slice(1).map((to, i) => nearestOn(desk, at, line[i], to).away)),
      )
      return away <= reach ? [{ id, away }] : []
    })
    .sort((a, b) => a.away - b.away)
  return near.filter(({ away }) => away <= near[0].away + close).map(({ id }) => id)
}
/** The stretch of a path nearest a place, while the path is open. */
export function stretchAt(desk: PathDesk, id: string, at: XY): string | undefined {
  const { edges, nodes } = current(desk)
  let best: { id: string; away: number } | undefined
  for (const edge of edges) {
    if (edge.sourceRoute !== id) continue
    const { away } = nearestOn(desk, at, nodes[edge.from].coordinate, nodes[edge.to].coordinate)
    if (!best || away < best.away) best = { id: edge.id, away }
  }
  return best?.id
}
