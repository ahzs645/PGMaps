/**
 * Changes to campus-marks.json before they are saved: the steps for Undo, what differs from the file,
 * and what looks wrong. The page calls the marks places. No DOM.
 */
import {
  buildingOf,
  canFace,
  isPaint,
  markKinds,
  markProblems,
  onFloor,
  type CampusMark,
  type MarkFloor,
} from './campusMarks'
import type { XY } from './walking'

export type Marks = readonly CampusMark[]

const fields = [
  'kind',
  'name',
  'floor',
  'building',
  'at',
  'room',
  'note',
  'faces',
  'bothSides',
  'shape',
  'flag',
  'paint',
  'booth',
  'height',
  'width',
  'searchOnly',
  'logo',
  'source',
  'checked',
] as const
type Field = (typeof fields)[number]
const fieldNames: Record<Field, string> = {
  kind: 'kind',
  name: 'name',
  floor: 'floor',
  building: 'building',
  at: 'position',
  room: 'room',
  note: 'note',
  faces: 'way it faces',
  bothSides: 'sides to read',
  shape: 'look in 3D',
  flag: 'flag',
  paint: 'colours',
  booth: 'number inside',
  height: 'height',
  width: 'width',
  searchOnly: 'when it shows',
  logo: 'logo',
  source: 'source',
  checked: 'last checked',
}
/** What differs between two versions of a mark, the position last. */
function differs(a: CampusMark, b: CampusMark): Field[] {
  return fields.filter((key) =>
    key === 'at' ? a.at[0] !== b.at[0] || a.at[1] !== b.at[1] : (a[key] ?? '') !== (b[key] ?? ''),
  )
}
const moves: readonly Field[] = ['at', 'floor', 'building']

export interface MarkChange {
  id: string
  /** The project's own, unless it was added. */
  was?: CampusMark
  /** Unless it was removed. */
  now?: CampusMark
  did: 'added' | 'moved' | 'edited' | 'removed'
  /** Such as "position and note". */
  parts: string
}
const listed = (parts: string[]) =>
  parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : (parts[0] ?? '')

/** What differs from the project's file, in the file's order and then the new ones. */
export function markChanges(file: Marks, now: Marks): MarkChange[] {
  const before = new Map(file.map((mark) => [mark.id, mark]))
  const after = new Map(now.map((mark) => [mark.id, mark]))
  const changes: MarkChange[] = []
  for (const was of file) {
    const mark = after.get(was.id)
    if (!mark) changes.push({ id: was.id, was, did: 'removed', parts: '' })
    else {
      const parts = differs(was, mark)
      if (!parts.length) continue
      const did = parts.every((part) => moves.includes(part)) ? 'moved' : 'edited'
      // A building follows its floor or its position, so it is named only alone.
      const said = parts.filter((part) => part !== 'building' || parts.length === 1)
      changes.push({ id: was.id, was, now: mark, did, parts: listed(said.map((part) => fieldNames[part])) })
    }
  }
  for (const mark of now) if (!before.has(mark.id)) changes.push({ id: mark.id, now: mark, did: 'added', parts: '' })
  return changes
}

/** Every version the draft has had, so that a step can be taken back and done again. */
export interface MarkHistory {
  past: readonly Marks[]
  now: Marks
  future: readonly Marks[]
  /** What is being typed or nudged. The next change to it belongs to the same step. */
  field?: string
}
const STEPS = 200
export const startMarks = (now: Marks): MarkHistory => ({ past: [], now, future: [] })
export function changeMarks(history: MarkHistory, next: Marks, field?: string): MarkHistory {
  if (!markChanges(history.now, next).length) return history
  if (field && field === history.field && history.past.length) return { ...history, now: next, future: [] }
  return { past: [...history.past, history.now].slice(-STEPS), now: next, future: [], field }
}
export function undoMarks({ past, now, future }: MarkHistory): MarkHistory {
  const last = past.at(-1)
  return last ? { past: past.slice(0, -1), now: last, future: [now, ...future] } : { past, now, future }
}
export function redoMarks({ past, now, future }: MarkHistory): MarkHistory {
  const [next, ...rest] = future
  return next ? { past: [...past, now], now: next, future: rest } : { past, now, future }
}

/** The step between two versions in words, such as "move ATM". */
export function markStep(before: Marks | undefined, after: Marks | undefined): string | undefined {
  if (!before || !after) return undefined
  const changes = markChanges(before, after)
  const [first] = changes
  if (!first) return undefined
  if (changes.length > 1) return `change ${changes.length} places`
  const name = (first.now ?? first.was)!.name.trim() || 'place'
  if (first.did === 'added') return 'add ' + name
  if (first.did === 'removed') return 'remove ' + name
  return first.did === 'moved' ? 'move ' + name : 'change ' + first.parts
}
/** What Undo would take back, and what Redo would do again. */
export const undoesMarks = ({ past, now }: MarkHistory) => markStep(past.at(-1), now)
export const redoesMarks = ({ now, future }: MarkHistory) => markStep(now, future[0])

/** Two decimals of a metre indoors, about a centimetre outdoors. */
export const roundSpot = (floor: MarkFloor, [a, b]: XY): XY => {
  const places = floor === 'outdoors' ? 1e7 : 100
  return [Math.round(a * places) / places || 0, Math.round(b * places) / places || 0]
}

function freshId(marks: Marks, kind: string, building?: string) {
  const start = kind + '-' + (building ?? 'outdoors')
  const taken = new Set(marks.map((mark) => mark.id))
  let id = start
  for (let n = 2; taken.has(id); n++) id = start + '-' + n
  return id
}

const withAt = (marks: Marks, at: number, mark: CampusMark): Marks => [...marks.slice(0, at), mark, ...marks.slice(at)]

/** Where a mark is or goes. `building` is for a floor of the main building, which has several. */
export interface MarkSpot {
  floor: MarkFloor
  at: XY
  building?: string
}
const placed = ({ floor, at, building }: MarkSpot): MarkSpot =>
  floor === 'outdoors'
    ? { floor, at: roundSpot(floor, at) }
    : { floor, building: buildingOf(floor) ?? building, at: roundSpot(floor, at) }

/** Adds a mark named after its kind. `id` is the new one. */
export function addMark(marks: Marks, kind: CampusMark['kind'], spot: MarkSpot): { marks: Marks; id: string } {
  const own = placed(spot)
  // An id says what a mark was when it was added. It does not follow later changes.
  const id = freshId(marks, kind, own.building)
  return { id, marks: [...marks, { id, kind, name: markKinds[kind].label, ...own }] }
}

/** What only some kinds have outdoors: a front, a look in the campus model, a flag, a hydrant's colours and height, a
 * help phone's look and number, or a speed bump's width. */
function withFront(mark: CampusMark): CampusMark {
  if (onFloor(mark) || !canFace(mark.kind) || mark.faces === undefined) delete mark.faces
  if (mark.faces === undefined || !markKinds[mark.kind].front || !mark.bothSides) delete mark.bothSides
  if (onFloor(mark) || !markKinds[mark.kind].front) delete mark.shape
  if (onFloor(mark) || mark.kind !== 'flagpole' || !mark.flag) delete mark.flag
  const hydrant = !onFloor(mark) && mark.kind === 'hydrant'
  if (onFloor(mark) || !isPaint(mark.kind, mark.paint)) delete mark.paint
  if (onFloor(mark) || mark.kind !== 'emergency-phone' || mark.booth === undefined) delete mark.booth
  if (!hydrant || mark.height === undefined) delete mark.height
  if (onFloor(mark) || mark.kind !== 'speed-bump' || mark.width === undefined) delete mark.width
  return mark
}

/** Changes a mark. An empty optional field is left out of the file. */
export function editMark(marks: Marks, id: string, change: Partial<Omit<CampusMark, 'id'>>): Marks {
  return marks.map((mark) => {
    if (mark.id !== id) return mark
    const next: CampusMark = { ...mark, ...change }
    // A name still that of its kind follows the kind.
    if (change.kind && change.name === undefined && mark.name === markKinds[mark.kind].label)
      next.name = markKinds[change.kind].label
    for (const key of ['room', 'note', 'logo', 'source', 'checked'] as const) if (!next[key]?.trim()) delete next[key]
    return withFront(next)
  })
}

/** Moves a mark. On another floor its room is another one, so that is left out. */
export function moveMark(marks: Marks, id: string, spot: MarkSpot): Marks {
  return marks.map((mark) => {
    if (mark.id !== id) return mark
    const own = placed(spot)
    const next: CampusMark = { ...mark, ...own }
    if (!own.building) delete next.building
    if (next.floor !== mark.floor) delete next.room
    return withFront(next)
  })
}

/** A second one beside the first. The day it was checked was for the first. */
export function copyMark(marks: Marks, id: string, spot: MarkSpot): { marks: Marks; id: string } {
  const at = marks.findIndex((mark) => mark.id === id)
  if (at < 0) return { marks, id }
  const [first] = moveMark([marks[at]], id, spot)
  const copy: CampusMark = { ...first, id: freshId(marks, first.kind, first.building) }
  delete copy.checked
  return { id: copy.id, marks: withAt(marks, at + 1, copy) }
}

export const removeMark = (marks: Marks, id: string): Marks => marks.filter((mark) => mark.id !== id)

/** One mark as the project's file has it, in its place there. One that was added goes. */
export function revertMark(marks: Marks, file: Marks, id: string): Marks {
  const at = file.findIndex((mark) => mark.id === id)
  if (at < 0) return removeMark(marks, id)
  if (marks.some((mark) => mark.id === id)) return marks.map((mark) => (mark.id === id ? file[at] : mark))
  const before = new Set(file.slice(0, at).map((mark) => mark.id))
  const after = Math.max(-1, ...marks.flatMap((mark, i) => (before.has(mark.id) ? i : [])))
  return withAt(marks, after + 1, file[at])
}

/** The changes made to an older file, on a newer one. `both` were changed in each, and keep the change made here. */
export function ontoMarks(was: Marks, now: Marks, file: Marks): { marks: Marks; both: string[] } {
  const own = new Map(markChanges(was, now).map((change) => [change.id, change]))
  const theirs = new Set(markChanges(was, file).map((change) => change.id))
  const same = new Map(markChanges(file, now).map((change) => [change.id, change]))
  const kept = new Set(file.map((mark) => mark.id))
  const marks = file.flatMap((mark) => {
    const change = own.get(mark.id)
    return change ? (change.now ?? []) : mark
  })
  for (const { id, now: mark } of own.values()) if (mark && !kept.has(id)) marks.push(mark)
  return { marks, both: [...own.keys()].filter((id) => theirs.has(id) && same.has(id)) }
}

/** Marks from another file, over those here. Marks the file leaves out stay. */
export function takeMarks(marks: Marks, incoming: Marks) {
  const theirs = new Map(incoming.map((mark) => [mark.id, mark]))
  const here = new Set(marks.map((mark) => mark.id))
  const next = [...marks.map((mark) => theirs.get(mark.id) ?? mark), ...incoming.filter((mark) => !here.has(mark.id))]
  const changes = markChanges(marks, next)
  const added = changes.filter((change) => change.did === 'added').length
  return { marks: next, added, changed: changes.length - added, left: marks.filter((m) => !theirs.has(m.id)).length }
}

export interface PlaceProblem {
  id: string
  message: string
  /** The file cannot be saved like this. Anything else is only worth a look. */
  fix?: true
}
/** What the draft is checked against. A floor that is not read yet gives `undefined`. */
export interface PlaceChecks {
  hasRoom: (room: string, mark: CampusMark) => boolean
  covers: (mark: CampusMark) => boolean | undefined
  /** YYYY-MM-DD. */
  today: string
}
/** Closer than this, two marks hide each other. In metres. */
const SAME_SPOT = 0.3
const spread = (a: CampusMark, b: CampusMark) => {
  const [x, y] = [a.at[0] - b.at[0], a.at[1] - b.at[1]]
  // Degrees outdoors. A degree of longitude is shorter here than one of latitude.
  return onFloor(a) ? Math.hypot(x, y) : Math.hypot(x * 111_320 * Math.cos((a.at[1] * Math.PI) / 180), y * 111_320)
}
/** The same day a year before. */
const yearBefore = (day: string) => String(Number(day.slice(0, 4)) - 1).padStart(4, '0') + day.slice(4)

/** Everything worth a look, mark by mark. */
export function placeProblems(marks: Marks, { hasRoom, covers, today }: PlaceChecks): PlaceProblem[] {
  return marks.flatMap((mark, i) => {
    const { id, room, checked } = mark
    const found: PlaceProblem[] = markProblems(mark).map((message) => ({ id, message, fix: true }))
    if (found.length) return found
    const twin = marks.slice(0, i).find((other) => other.floor === mark.floor && spread(other, mark) < SAME_SPOT)
    if (twin) found.push({ id, message: `It is at the same spot as ${twin.name}.` })
    if (covers(mark) === false) found.push({ id, message: 'It is outside the floor’s drawing.' })
    if (room && !hasRoom(room, mark)) found.push({ id, message: `There is no room ${room} on this floor.` })
    if (checked && checked < yearBefore(today)) found.push({ id, message: `Nobody has checked it since ${checked}.` })
    if (checked && checked > today) found.push({ id, message: `It was last checked on a day to come, ${checked}.` })
    return found
  })
}

/** Whether a point is on one of a drawing's triangles, seen from above. Points are x, height, z. */
export function onTriangles([x, z]: XY, points: ArrayLike<number>, indices?: ArrayLike<number>) {
  const count = indices?.length ?? points.length / 3
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map((n) => 3 * (indices ? indices[n] : n))
    const side = (m: number, n: number) =>
      (points[n] - points[m]) * (z - points[m + 2]) - (points[n + 2] - points[m + 2]) * (x - points[m])
    const [s, t, u] = [side(a, b), side(b, c), side(c, a)]
    // A wall seen from above has no area.
    if (s + t + u && !(Math.min(s, t, u) < 0 && Math.max(s, t, u) > 0)) return true
  }
  return false
}
