/**
 * Notes on a picture: the shared note (`MapNote`) with its points as shares of the picture from its left and top. What
 * their shapes need that a map's do not, as a picture is not as wide as it is high. No DOM.
 */
import { simplifyPath, type MapNote, type MapNoteKind } from '@/lib/fieldNotes/mapNotes'

export type PicturePoint = [number, number]
export type PictureNote = Pick<MapNote, 'id' | 'kind' | 'text' | 'color' | 'arrow'> & { points: PicturePoint[] }

export const LEAST_POINTS: Record<MapNoteKind, number> = { sketch: 2, pin: 1, line: 2, area: 3 }

/** Where a note's number and words sit: off an arrow's tip, which points at the thing, and in an area's middle. */
export function pictureAnchor({ kind, points }: Pick<PictureNote, 'kind' | 'points'>): PicturePoint {
  if (kind === 'line') return points[0]
  if (kind !== 'area') return points.at(-1)!
  const [x, y] = points.reduce(([a, b], point) => [a + point[0], b + point[1]], [0, 0])
  return [x / points.length, y / points.length]
}

/** The barbs of an arrow at a line's end, as long as this share of the picture's width. `shape` is width over height. */
export function pictureArrow(points: readonly PicturePoint[], shape: number, size = 0.025): PicturePoint[] | undefined {
  const tip = points.at(-1)
  const before = tip && points.findLast(([x, y]) => Math.hypot(x - tip[0], (y - tip[1]) / shape) > 0.002)
  if (!tip || !before) return
  const [dx, dy] = [before[0] - tip[0], (before[1] - tip[1]) / shape]
  const far = Math.hypot(dx, dy)
  const spread = Math.tan((28 * Math.PI) / 180)
  const barb = (side: 1 | -1): PicturePoint => [
    tip[0] + (size * (dx - side * spread * dy)) / far,
    tip[1] + ((size * (dy + side * spread * dx)) / far) * shape,
  ]
  return [barb(1), tip, barb(-1)]
}

/** Metres in a degree, as `simplifyPath` has them. */
const DEGREE = 111_195
/** A stroke without the points that do not change its shape by more than a share of the picture's width. */
export function thinned(points: readonly PicturePoint[], shape: number, by: number): PicturePoint[] {
  // It thins places on the earth: a picture a degree wide at the equator is flat enough.
  return simplifyPath(
    points.map(([x, y]) => [x, y / shape]),
    by * DEGREE,
  ).map(([x, y]) => [x, y * shape])
}
