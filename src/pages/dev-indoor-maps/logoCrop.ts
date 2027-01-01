import { roundBox, type Box } from './logoSizes'

// Moving and stretching the area of a logo that a small size shows. It stays inside `view`. No DOM.

export type Corner = 'nw' | 'ne' | 'sw' | 'se'
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
/** The smallest it can be, so that it can still be taken hold of. */
const least = (view: Box) => Math.max(view[2], view[3]) * 0.06

export function moveBox([x, y, width, height]: Box, [dx, dy]: readonly [number, number], view: Box): Box {
  return roundBox([
    clamp(x + dx, view[0], view[0] + view[2] - width),
    clamp(y + dy, view[1], view[1] + view[3] - height),
    width,
    height,
  ])
}

/** Moves one corner. The one across from it stays. */
export function stretchBox(
  [x, y, width, height]: Box,
  corner: Corner,
  [dx, dy]: readonly [number, number],
  square: boolean,
  view: Box,
): Box {
  const west = corner === 'nw' || corner === 'sw'
  const north = corner === 'nw' || corner === 'ne'
  // The corner that stays, and how far there is from it to the edge of the view.
  const fixed = [west ? x + width : x, north ? y + height : y]
  const most = [
    west ? fixed[0] - view[0] : view[0] + view[2] - fixed[0],
    north ? fixed[1] - view[1] : view[1] + view[3] - fixed[1],
  ]
  let w = clamp(width + (west ? -dx : dx), least(view), most[0])
  let h = clamp(height + (north ? -dy : dy), least(view), most[1])
  if (square) w = h = Math.min(Math.max(w, h), ...most)
  return roundBox([west ? fixed[0] - w : fixed[0], north ? fixed[1] - h : fixed[1], w, h])
}

/** Larger or smaller about its middle. */
export function resizeBox([x, y, width, height]: Box, by: number, view: Box): Box {
  // Both sides change alike until one of them cannot.
  const scale = clamp(by, least(view) / Math.min(width, height), Math.min(view[2] / width, view[3] / height))
  const [w, h] = [width * scale, height * scale]
  return moveBox([x + (width - w) / 2, y + (height - h) / 2, w, h], [0, 0], view)
}

/** A square with the same middle, as large as the longer side where there is room. */
export function squareBox([x, y, width, height]: Box, view: Box): Box {
  const side = Math.min(Math.max(width, height), view[2], view[3])
  return moveBox([x + (width - side) / 2, y + (height - side) / 2, side, side], [0, 0], view)
}

/** The same share of another picture, for when a logo's picture is replaced. */
export const carriedBox = ([x, y, width, height]: Box, from: Box, to: Box): Box =>
  roundBox([
    to[0] + ((x - from[0]) / from[2]) * to[2],
    to[1] + ((y - from[1]) / from[3]) * to[3],
    (width / from[2]) * to[2],
    (height / from[3]) * to[3],
  ])
