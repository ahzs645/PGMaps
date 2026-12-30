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

/** What the labels take up on screen, each kept by those who draw it for the others: all move with the map. */
export interface LabelRoom {
  /** The building numbers and names. Undefined while there are none. */
  boxes: readonly LabelBox[] | undefined
  set(boxes: readonly LabelBox[] | undefined): void
  /** The chosen place on an open floor, with its label. */
  chosen: LabelBox | undefined
  choose(box: LabelBox | undefined): void
  /** The marks outdoors with their names. */
  marks: readonly LabelBox[]
  /** Calls back after every change, until the function that it returns is called. */
  follow(changed: () => void): () => void
}
export function labelRoom(): LabelRoom {
  const followers = new Set<() => void>()
  const tell = () => {
    for (const changed of followers) changed()
  }
  const same = (a: LabelBox | undefined, b: LabelBox | undefined) =>
    a?.x === b?.x && a?.y === b?.y && a?.width === b?.width && a?.height === b?.height
  return {
    boxes: undefined,
    set(boxes) {
      this.boxes = boxes
      tell()
    },
    chosen: undefined,
    choose(box) {
      if (same(box, this.chosen)) return
      this.chosen = box
      tell()
    },
    marks: [],
    follow(changed) {
      followers.add(changed)
      return () => void followers.delete(changed)
    },
  }
}

type Side = 'up' | 'down' | 'left' | 'right'
/** Where a mark is drawn: its offset from its place in pixels, and on which side of it its name stands, if any. */
export interface PlacedMark {
  id: string
  x: number
  y: number
  side?: Side
  name?: 'above' | 'under'
}
/** A new place needs this much more room than the one already shown, so nothing blinks while the map moves. */
const ROOM = 4
/** How far a pin may stand from its place for a building's label, as a number may from its building. */
const ASIDE = 16
/** The chosen one always shows, so it may go further. */
const OWN_ASIDE = 48
/** Between a label and the pin beside it. */
const BESIDE = 2
const NAME_GAP = 3
const NAME_LINE = 18

const covers = (a: LabelBox, b: LabelBox, room: number) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 + room && Math.abs(a.y - b.y) < (a.height + b.height) / 2 + room

/** How far to go one way until none of these covers a box. */
function wayOut(box: LabelBox, from: readonly LabelBox[], side: Side): Point {
  const [across, way] = [side === 'left' || side === 'right', side === 'left' || side === 'up' ? -1 : 1]
  const far = from.map((label) =>
    across
      ? way * (label.x - box.x) + (label.width + box.width) / 2
      : way * (label.y - box.y) + (label.height + box.height) / 2,
  )
  const step = (Math.ceil(Math.max(...far)) + BESIDE) * way
  return across ? { x: step, y: 0 } : { x: 0, y: step }
}

/**
 * Which marks outdoors show, in priority order from `markOrder`, and where. The buildings' labels come first. A pin that
 * one of them would cover stands a little aside, or waits until the map comes closer; the chosen one always shows. A name goes
 * to the other side of its pin or hides, and its pin stays. `boxes` are what the marks and names cover.
 */
export function layMarks<T extends CampusMark>(
  marks: readonly T[],
  chosen: string | undefined,
  {
    project,
    size,
    labels = [],
    reserved = [],
    shown = [],
  }: {
    project: (mark: T) => Point
    size: (mark: T, own: boolean) => { width: number; height: number }
    /** The buildings' numbers and names, and the chosen place on a floor. */
    labels?: readonly LabelBox[]
    /** The map's controls and what else stands there. */
    reserved?: readonly LabelBox[]
    /** What this gave last. */
    shown?: readonly PlacedMark[]
  },
): { marks: PlacedMark[]; boxes: LabelBox[] } {
  const before = new Map(shown.map((mark) => [mark.id, mark]))
  const taken = [...labels, ...reserved]
  const clear = (box: LabelBox, room: number, pin?: LabelBox) =>
    !taken.some((other) => other !== pin && covers(box, other, room))
  const placed: PlacedMark[] = []
  const pins: { mark: T; at: PlacedMark; box: LabelBox }[] = []
  const nameOf = (mark: T, at: PlacedMark, pin: LabelBox) => {
    const own = mark.id === chosen
    const name = markName(mark, own)
    if (!name) return
    const text = name.length * 6.6 + 14
    const width = own ? text : Math.min(170, text)
    const height = !own && text > 170 ? 2 * NAME_LINE - 2 : NAME_LINE
    const last = before.get(mark.id)?.name
    const sides = own ? (['above', 'under'] as const) : (['under', 'above'] as const)
    for (const side of last ? [last, ...sides.filter((s) => s !== last)] : sides) {
      const y = pin.y + (side === 'under' ? 1 : -1) * ((pin.height + height) / 2 + NAME_GAP)
      const box = { x: pin.x, y, width, height }
      if (!clear(box, side === last ? 0 : ROOM, pin)) continue
      taken.push(box)
      at.name = side
      return
    }
  }
  for (const mark of marks) {
    const own = mark.id === chosen
    const { x, y } = project(mark)
    const home: LabelBox = { x, y, ...size(mark, own) }
    const last = before.get(mark.id)
    let at: PlacedMark | undefined
    if (clear(home, last && !last.side ? 0 : ROOM)) at = { id: mark.id, x: 0, y: 0 }
    else {
      // One that already stands aside goes back only when there is room for it.
      const over = labels.filter((label) => covers(home, label, last?.side ? ROOM : 0))
      const far = (way: Point) => Math.abs(way.x + way.y)
      const ways = (over.length ? (['up', 'down', 'left', 'right'] as const) : [])
        .map((side) => ({ side, ...wayOut(home, over, side) }))
        .filter((way) => far(way) <= (own ? OWN_ASIDE : ASIDE))
        .sort((a, b) => far(a) - far(b))
      const way = [...ways.filter(({ side }) => side === last?.side), ...ways].find((w) =>
        clear({ ...home, x: x + w.x, y: y + w.y }, w.side === last?.side ? 0 : BESIDE),
      )
      if (way) at = { id: mark.id, ...way }
      // Too close to something, but not on it.
      else if (own || (!over.length && clear(home, 0) && last)) at = { id: mark.id, x: 0, y: 0 }
    }
    if (!at) continue
    const box = { ...home, x: x + at.x, y: y + at.y }
    taken.push(box)
    placed.push(at)
    if (own) nameOf(mark, at, box)
    else pins.push({ mark, at, box })
  }
  // After all the pins: a name never takes the place of one.
  for (const { mark, at, box } of pins) nameOf(mark, at, box)
  return { marks: placed, boxes: taken.slice(labels.length + reserved.length) }
}
