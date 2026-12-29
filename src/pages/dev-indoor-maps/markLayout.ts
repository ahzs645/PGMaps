import { clearBoxes, type LabelBox, type Point } from './campusLabels'
import { markKinds, onFloor, type CampusMark } from './campusMarks'

const groups = ['safety', 'service', 'feature'] as const

/** A selected place wins even in a crowd. The next priority is a safety point. */
export function markOrder<T extends CampusMark>(marks: readonly T[], chosen?: string) {
  const rank = (mark: T) => (mark.id === chosen ? -1 : groups.indexOf(markKinds[mark.kind].group))
  return [...marks].sort((a, b) => rank(a) - rank(b))
}

export const markSize = (own: boolean) => (own ? 32 : 24)
export const markName = (mark: CampusMark, own: boolean) =>
  own || (markKinds[mark.kind].landmark && !onFloor(mark)) ? mark.name : undefined

/** The icon stays on its point. Reserve the label under it, and a second line on long names. */
function markBox(mark: CampusMark, own: boolean, { x, y }: Point, size: number): LabelBox {
  const name = markName(mark, own)
  if (!name) return { x, y, width: size, height: size }
  const text = name.length * 6.5 + 10
  const under = text > 170 ? 34 : 20
  return { x, y: y + under / 2, width: Math.max(size, Math.min(170, text)), height: size + under }
}

/** In priority order from markOrder. A number or a selected room comes before other amenities.
 * Return only the IDs, so camera changes do not redraw a list that still fits. */
export function clearMarks<T extends CampusMark>(
  marks: readonly T[],
  chosen: string | undefined,
  project: (mark: T) => Point,
  reserved: readonly LabelBox[] = [],
  size: (mark: T, own: boolean) => number = (_, own) => markSize(own),
) {
  if (!marks.length) return ''
  const boxes = marks.map((mark) => markBox(mark, mark.id === chosen, project(mark), size(mark, mark.id === chosen)))
  const clear =
    marks[0].id === chosen
      ? [true, ...clearBoxes(boxes.slice(1), [...reserved, boxes[0]])]
      : clearBoxes(boxes, reserved)
  return marks.flatMap((mark, i) => (clear[i] ? [mark.id] : [])).join(' ')
}

/** Leave space for the number's offset from the building. */
export const numberBox = ({ x, y }: Point): LabelBox => ({ x, y, width: 40, height: 32 })
