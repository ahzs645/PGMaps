/** Where a map's middle goes when sheets cover part of it. Plain arithmetic for `useClearOfSheets`. */
export interface Padding {
  top: number
  right: number
  bottom: number
  left: number
}
export const NO_PADDING: Padding = { top: 0, right: 0, bottom: 0, left: 0 }
type Size = { width: number; height: number }

/** A strip lower than this is not worth moving the map for: the sheet is being read, not the map. */
export const LEAST_CLEAR_HEIGHT = 180
/** Pixels from the edge of the clear part before a point counts as hidden. */
const POINT_MARGIN = 28

const same = (a: Padding, b: Padding) =>
  Math.abs(a.top - b.top) < 1 &&
  Math.abs(a.right - b.right) < 1 &&
  Math.abs(a.bottom - b.bottom) < 1 &&
  Math.abs(a.left - b.left) < 1

/** The padding for what is covered now, or `now` itself when nothing should move. */
export function paddingForSheets(now: Padding, covered: Padding, { height }: Size): Padding {
  if (height - covered.top - covered.bottom < LEAST_CLEAR_HEIGHT || same(now, covered)) return now
  const { top, right, bottom, left } = covered
  return { top, right, bottom, left }
}

/** Where a point of the map lands once the padding has changed: the middle moves by half of it. */
export const shiftedPoint = (point: { x: number; y: number }, from: Padding, to: Padding) => ({
  x: point.x + (to.left - from.left - (to.right - from.right)) / 2,
  y: point.y + (to.top - from.top - (to.bottom - from.bottom)) / 2,
})

export const isClear = ({ x, y }: { x: number; y: number }, padding: Padding, { width, height }: Size) =>
  x >= padding.left + POINT_MARGIN &&
  x <= width - padding.right - POINT_MARGIN &&
  y >= padding.top + POINT_MARGIN &&
  y <= height - padding.bottom - POINT_MARGIN
