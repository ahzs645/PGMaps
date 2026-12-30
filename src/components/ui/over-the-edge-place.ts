/** Where a card goes that tells of a point on the screen. No DOM. */

interface Size {
  width: number
  height: number
}

/**
 * Over the point where there is room for it, else under it, else on the side that has more. It never lies on the point
 * unless the window is too small for both, and never goes out of the window. All in pixels.
 */
export function besideTip(tip: { x: number; y: number }, card: Size, room: Size, gap: number, edge: number) {
  const within = (at: number, size: number, most: number) => Math.max(edge, Math.min(at, most - size - edge))
  const left = within(tip.x - card.width / 2, card.width, room.width)
  const over = tip.y - gap - card.height
  if (over >= edge) return { left, top: over }
  const under = tip.y + gap
  if (under + card.height + edge <= room.height) return { left, top: under }
  const beside = tip.x < room.width / 2 ? tip.x + gap : tip.x - gap - card.width
  return {
    left: within(beside, card.width, room.width),
    top: within(tip.y - card.height / 2, card.height, room.height),
  }
}
