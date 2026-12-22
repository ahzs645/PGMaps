export type LabelSide = 'right' | 'left' | 'hidden'

export interface LabelItem {
  id: string
  x: number
  y: number
  /** The pill and its leader, in CSS px. */
  width: number
}

interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

const BADGE = 14
const PILL = 15
const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/**
 * Which side of its badge each pill goes: where it had been, else right, else left, else hidden, so that it covers no
 * badge and no other pill and stays inside `area`. Earlier items choose first.
 */
export function placeLabels(
  items: readonly LabelItem[],
  area: Rect,
  previous: Readonly<Record<string, LabelSide>> = {},
): Record<string, LabelSide> {
  const badge = ({ x, y }: LabelItem): Rect => ({
    left: x - BADGE,
    right: x + BADGE,
    top: y - BADGE,
    bottom: y + BADGE,
  })
  const taken: Rect[] = []
  const sides: Record<string, LabelSide> = {}
  for (const item of items) {
    const others = [...taken, ...items.filter((other) => other !== item).map(badge)]
    const pill = (side: 'left' | 'right'): Rect => ({
      left: side === 'right' ? item.x + BADGE : item.x - BADGE - item.width,
      right: side === 'right' ? item.x + BADGE + item.width : item.x - BADGE,
      top: item.y - PILL,
      bottom: item.y + PILL,
    })
    const order = previous[item.id] === 'left' ? (['left', 'right'] as const) : (['right', 'left'] as const)
    const side = order.find((option) => {
      const rect = pill(option)
      return rect.left >= area.left && rect.right <= area.right && !others.some((other) => overlaps(rect, other))
    })
    sides[item.id] = side ?? 'hidden'
    if (side) taken.push(pill(side))
  }
  return sides
}
