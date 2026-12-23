import { levels } from './facilityRoutes'
import { venueOf, type Storey } from './mapFloors'
import type { XY } from './walking'

/**
 * campus-marks.json: small things worth finding that the drawing has no room for, such as a pay
 * station, an emergency exit or a fountain. A person checks each one before it is added. No DOM.
 */
export interface CampusMark {
  /** Letters, digits and dashes, starting with a letter. It stays the same when the mark moves. */
  id: string
  kind: MarkKind
  name: string
  floor: Storey
  /** Two digits, such as 07. */
  building: string
  /** The floor drawing's own metres: x right, z down the plan. */
  at: XY
  /** The room it is in or serves, such as 07-204. Directions end there when they can. */
  room?: string
  note?: string
  /** Where the position comes from. */
  source?: string
}

/** The colours of the marks, white in the middle in either appearance. */
export const markGroups = {
  safety: { label: 'Safety', colour: '#b42318' },
  service: { label: 'Services', colour: '#1f5f8b' },
  feature: { label: 'Features', colour: '#7a5230' },
} as const
export type MarkGroup = keyof typeof markGroups

interface KindInfo {
  label: string
  group: MarkGroup
  /** Other words it is searched by. */
  words?: string
  /** Not a place to walk to: directions never end at it. */
  avoid?: true
}
const kinds = {
  'emergency-exit': { label: 'Emergency exit', group: 'safety', words: 'fire door', avoid: true },
  aed: { label: 'Defibrillator', group: 'safety', words: 'AED heart' },
  naloxone: { label: 'Naloxone kit', group: 'safety', words: 'Narcan overdose' },
  'first-aid': { label: 'First aid', group: 'safety', words: 'kit medical' },
  'fire-extinguisher': { label: 'Fire extinguisher', group: 'safety' },
  'fire-alarm': { label: 'Fire alarm', group: 'safety', words: 'pull station' },
  'emergency-phone': { label: 'Emergency phone', group: 'safety', words: 'telephone help' },
  'assembly-point': { label: 'Assembly point', group: 'safety', words: 'muster evacuation' },
  information: { label: 'Information desk', group: 'service', words: 'help reception' },
  'bank-machine': { label: 'Bank machine', group: 'service', words: 'ATM ABM cash' },
  'pay-station': { label: 'Parking pay station', group: 'service', words: 'meter ticket' },
  'service-window': { label: 'Service window', group: 'service', words: 'counter' },
  food: { label: 'Food and coffee', group: 'service', words: 'cafe counter' },
  vending: { label: 'Vending machines', group: 'service', words: 'snacks drinks pop' },
  water: { label: 'Bottle filler', group: 'service', words: 'water drinking fountain refill' },
  washroom: { label: 'Washroom', group: 'service', words: 'toilet restroom WC' },
  lockers: { label: 'Lockers', group: 'service' },
  directory: { label: 'Directory board', group: 'service', words: 'map sign' },
  'notice-board': { label: 'Notice board', group: 'feature', words: 'bulletin posters' },
  fireplace: { label: 'Fireplace', group: 'feature' },
  artwork: { label: 'Artwork', group: 'feature', words: 'sculpture painting' },
} satisfies Record<string, KindInfo>
export type MarkKind = keyof typeof kinds
export const markKinds: Readonly<Record<MarkKind, KindInfo>> = kinds
export const markColour = (mark: CampusMark) => markGroups[markKinds[mark.kind].group].colour

export const isMark = (value: object): value is CampusMark => 'kind' in value && 'building' in value && 'at' in value

export interface MarksFile {
  format: 'campus-marks'
  version: 1
  marks: CampusMark[]
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const fields = ['id', 'kind', 'name', 'floor', 'building', 'at', 'room', 'note', 'source']
const filled = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const isStorey = (value: unknown): value is Storey =>
  typeof value === 'string' && ['B', '1', '2', '3', '4', ...Object.keys(levels)].includes(value)

/** What is wrong with one mark, in words for the person who made it. */
export function markProblems(value: unknown): string[] {
  if (!record(value)) return ['It is not a mark.']
  const { id, kind, name, floor, building, at, room } = value
  const problems: string[] = []
  if (typeof id !== 'string' || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id))
    problems.push('The id must be lowercase letters, digits and dashes, starting with a letter.')
  if (typeof kind !== 'string' || !Object.keys(kinds).includes(kind))
    problems.push(`The kind "${String(kind)}" is not known.`)
  if (!filled(name)) problems.push('It needs a name.')
  if (!isStorey(floor)) problems.push(`There is no floor "${String(floor)}".`)
  if (typeof building !== 'string' || !/^\d\d$/.test(building)) problems.push('The building must be two digits.')
  else if (isStorey(floor) && venueOf(floor) !== (building === '14' || building === '11' ? building : 'main'))
    problems.push(`Floor ${floor} is not in building ${building}.`)
  if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => Number.isFinite(n) && Math.abs(n) < 1000))
    problems.push('The position must be two distances in metres.')
  if (room !== undefined && (typeof room !== 'string' || !/^\d\d-[\w.-]+( \w+)?$/.test(room)))
    problems.push('The room must be a room number such as 07-204.')
  for (const key of ['note', 'source'])
    if (value[key] !== undefined && !filled(value[key])) problems.push(`The ${key} is empty.`)
  for (const key of Object.keys(value)) if (!fields.includes(key)) problems.push(`"${key}" is not part of a mark.`)
  return problems
}

/** Reads the file, or throws with everything that has to be put right. */
export function readMarks(value: unknown): CampusMark[] {
  if (!record(value) || value.format !== 'campus-marks' || value.version !== 1 || !Array.isArray(value.marks))
    throw new Error('This is not a campus marks file.')
  const seen = new Set<unknown>()
  const problems = value.marks.flatMap((mark: unknown, i) => {
    const id = record(mark) ? mark.id : undefined
    const found = markProblems(mark)
    if (seen.has(id)) found.push('Another mark has the same id.')
    seen.add(id)
    return found.map((problem) => `${typeof id === 'string' ? id : 'Mark ' + (i + 1)}: ${problem}`)
  })
  if (problems.length) throw new Error(problems.join('\n'))
  return value.marks as CampusMark[]
}

/** The file as it is saved: one field order, and a position on one line. */
export function formatMarks(marks: readonly CampusMark[]) {
  const file = { format: 'campus-marks', version: 1, marks }
  return (
    JSON.stringify(file, ['format', 'version', 'marks', ...fields], 2).replace(
      /\[\s+(-?[\d.e-]+),\s+(-?[\d.e-]+)\s+\]/g,
      '[$1, $2]',
    ) + '\n'
  )
}

const words = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? []

/** Marks whose name or kind has every word typed. */
export function searchMarks(marks: readonly CampusMark[], query: string): CampusMark[] {
  const asked = words(query)
  if (asked.join('').length < 2) return []
  return marks.filter(({ kind, name }) => {
    const { label, words: more = '', avoid } = markKinds[kind]
    const own = words([name, label, more].join(' '))
    // "Exit" alone asks for a way out, which this is not.
    if (avoid && !asked.some((word) => word.length > 2 && ['emergency', 'fire'].some((w) => w.startsWith(word))))
      return false
    return asked.every((word) => own.some((w) => w.startsWith(word)))
  })
}
