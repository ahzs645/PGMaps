import { parseDate } from './openHours.ts'

/**
 * campus-marks.json: small things worth finding that the drawing has no room for, such as a pay
 * station, an emergency exit or a fountain. A person checks each one before it is added. No DOM, and
 * nothing only a bundler can load: the local dev server reads it too.
 */

export const storeys = ['B', '1', '2', '3', '4', '14-1', '14-2', '14-3', '11-1', '11-2'] as const
/** As in `mapFloors.ts`, which only a bundler can load. */
type Storey = (typeof storeys)[number]
export type MarkFloor = Storey | 'outdoors'
export interface CampusMark {
  /** Letters, digits and dashes, starting with a letter. It stays the same when the mark moves. */
  id: string
  kind: MarkKind
  name: string
  floor: MarkFloor
  /** Two digits, such as 07. A mark outdoors has none. */
  building?: string
  /** The floor drawing's own metres: x right, z down the plan. Outdoors, longitude and latitude. */
  at: [number, number]
  /** The room it is in or serves, such as 07-204. Directions end there when they can. */
  room?: string
  note?: string
  /** Which way the front of a sign, a board, a fire hydrant or a help phone outdoors looks, in whole degrees clockwise from north. For
   * a speed bump, the way along the road. */
  faces?: number
  /** The back of it can be read too. */
  bothSides?: true
  /** What it looks like, so that the campus model can stand it there. It has to face a way too. */
  shape?: SignShape
  /** The words on a `slim` one, a line of it to a line. Without them it has plain lines. */
  says?: string
  /** What flies from a flagpole outdoors. */
  flag?: Flag
  /** The colours of a fire hydrant outdoors, or how a help phone looks. Without them it is as most of the campus's own. */
  paint?: HydrantPaint | PhonePaint
  /** The number on the sticker inside a help phone outdoors. */
  booth?: number
  /** Metres to the top of a fire hydrant outdoors, where it was measured. */
  height?: number
  /** Metres from one side of the road to the other, of a speed bump outdoors. */
  width?: number
  /** Left off the map until it is searched for, whatever its kind. */
  searchOnly?: true
  /** A picture in `logos/`, which stands for it in place of its kind's icon. */
  logo?: string
  /** Where the position comes from. */
  source?: string
  /** YYYY-MM-DD, the day somebody last saw it there. */
  checked?: string
}
/** The same mark, known to be on a floor. */
export type FloorMark = CampusMark & { floor: Storey }
export const onFloor = (mark: CampusMark): mark is FloorMark => mark.floor !== 'outdoors'

/** The marks' colours on light ground, printed plans and white, and brighter ones for a dark map: the light ones all but
 * vanish there. `markInk` is what goes on them. */
export const markGroups = {
  safety: { label: 'Safety', colour: '#b42318', dark: '#e0483f' },
  service: { label: 'Services', colour: '#1f5f8b', dark: '#3d8fd1' },
  feature: { label: 'Features', colour: '#7a5230', dark: '#b9921c' },
} as const
export type MarkGroup = keyof typeof markGroups
export const groupIds = Object.keys(markGroups) as MarkGroup[]
export const groupColour = (group: MarkGroup, dark: boolean) => markGroups[group][dark ? 'dark' : 'colour']
/** The symbol or number on a mark, and the rim that sets it off from the ground. */
export const markInk = (dark: boolean) => (dark ? '#0d1013' : '#ffffff')

interface KindInfo {
  label: string
  group: MarkGroup
  /** Other words it is searched by. */
  words?: string
  /** Not a place to walk to: directions never end at it, and it is found only by name. */
  avoid?: true
  /** It is found like any other, but directions never end at it: it is for an emergency only, or for drivers. */
  noWalk?: true
  /** Big enough to find the way by: outdoors its name stands under it. */
  landmark?: true
  /** Left off the map until it is searched for or asked for: there are many, and few people need them. */
  quiet?: true
  /** It has a front to read, so outdoors it can say which way that looks. */
  front?: true
  /** It has a front that can look any way outdoors, with nothing to read on it. */
  turns?: true
}
const kinds = {
  'emergency-exit': { label: 'Emergency exit', group: 'safety', words: 'fire door', avoid: true },
  aed: { label: 'Defibrillator', group: 'safety', words: 'AED heart' },
  naloxone: { label: 'Naloxone kit', group: 'safety', words: 'Narcan overdose', quiet: true },
  'first-aid': { label: 'First aid', group: 'safety', words: 'kit medical' },
  'fire-extinguisher': { label: 'Fire extinguisher', group: 'safety', noWalk: true },
  'fire-alarm': { label: 'Fire alarm', group: 'safety', words: 'pull station', noWalk: true },
  'emergency-phone': {
    label: 'Help phone',
    group: 'safety',
    words: 'emergency telephone line booth',
    quiet: true,
    turns: true,
  },
  'assembly-point': { label: 'Assembly point', group: 'safety', words: 'muster evacuation', noWalk: true, quiet: true },
  'refuge-area': { label: 'Refuge area', group: 'safety', words: 'rescue wait evacuation', noWalk: true },
  'evacuation-chair': { label: 'Evacuation chair', group: 'safety', words: 'stairs' },
  'bleeding-control': { label: 'Bleeding control kit', group: 'safety', words: 'tourniquet' },
  hydrant: { label: 'Fire hydrant', group: 'safety', words: 'hydrants', noWalk: true, quiet: true, turns: true },
  eyewash: { label: 'Eyewash station', group: 'safety', words: 'eye wash shower' },
  information: { label: 'Information desk', group: 'service', words: 'help reception' },
  'bank-machine': { label: 'Bank machine', group: 'service', words: 'ATM ABM cash' },
  'pay-station': { label: 'Parking pay station', group: 'service', words: 'meter ticket' },
  mailbox: { label: 'Mailbox', group: 'service', words: 'Canada Post letters mail box', turns: true },
  'service-window': { label: 'Service window', group: 'service', words: 'counter' },
  food: { label: 'Food and coffee', group: 'service', words: 'cafe counter' },
  vending: { label: 'Vending machines', group: 'service', words: 'snacks drinks pop' },
  water: { label: 'Bottle filler', group: 'service', words: 'water drinking fountain refill' },
  washroom: { label: 'Washroom', group: 'service', words: 'toilet restroom WC' },
  lockers: { label: 'Lockers', group: 'service' },
  directory: { label: 'Directory board', group: 'service', words: 'map sign', front: true },
  sign: { label: 'Sign', group: 'service', words: 'signs signpost signage wayfinding', quiet: true, front: true },
  'road-sign': {
    label: 'Road sign',
    group: 'service',
    words: 'signs traffic',
    noWalk: true,
    quiet: true,
    front: true,
  },
  'accessible-parking': { label: 'Accessible parking', group: 'service', words: 'disabled wheelchair', quiet: true },
  'pregnancy-parking': {
    label: 'Pregnancy parking',
    group: 'service',
    words: 'pregnant expectant baby car',
    quiet: true,
  },
  'visitor-parking': { label: 'Visitor parking', group: 'service', words: 'car' },
  'car-charger': { label: 'Car charger', group: 'service', words: 'EV electric charging' },
  'bike-rack': { label: 'Bike rack', group: 'service', words: 'bicycle cycle parking' },
  'bike-shelter': { label: 'Bike shelter', group: 'service', words: 'bicycle cycle rack parking' },
  'bike-lockers': { label: 'Bike lockers', group: 'service', words: 'bicycle cycle storage parking' },
  'bike-repair': { label: 'Bike repair stand', group: 'service', words: 'bicycle cycle maintenance pump tires tools' },
  shower: { label: 'Shower', group: 'service', words: 'bike bicycle cycling change' },
  'parking-lot': { label: 'Parking lot', group: 'service', words: 'car', landmark: true },
  'campus-building': { label: 'Campus building', group: 'feature', landmark: true },
  path: { label: 'Path', group: 'feature', words: 'trail walk bike' },
  bridge: { label: 'Bridge', group: 'feature', words: 'footbridge' },
  garden: { label: 'Garden', group: 'feature', words: 'David Douglas botanical plants flowers', landmark: true },
  'tree-farm': { label: 'Tree farm', group: 'feature', words: 'Xmas trees forestry club', landmark: true },
  'bus-stop': { label: 'Bus stop', group: 'service', words: 'transit' },
  ramp: { label: 'Ramp', group: 'service', words: 'wheelchair step-free' },
  'hearing-help': { label: 'Hearing assistance', group: 'service', words: 'loop listening' },
  'quiet-space': { label: 'Quiet space', group: 'service', words: 'prayer rest' },
  printer: { label: 'Printer and copier', group: 'service', words: 'print photocopier scan' },
  computers: { label: 'Computers', group: 'service', words: 'PC lab' },
  'self-checkout': { label: 'Self-checkout', group: 'service', words: 'library borrow books' },
  collection: { label: 'Library collection', group: 'feature', words: 'books shelves stacks' },
  recycling: { label: 'Recycling', group: 'service', words: 'bin garbage waste' },
  'notice-board': { label: 'Notice board', group: 'feature', words: 'bulletin posters', front: true },
  fireplace: { label: 'Fireplace', group: 'feature' },
  flagpole: { label: 'Flagpole', group: 'feature', words: 'flagpoles flags poles', noWalk: true, quiet: true },
  'speed-bump': {
    label: 'Speed bump',
    group: 'feature',
    words: 'speed bumps humps',
    noWalk: true,
    quiet: true,
    turns: true,
  },
  artwork: { label: 'Artwork', group: 'feature', words: 'sculpture painting' },
} satisfies Record<string, KindInfo>
export type MarkKind = keyof typeof kinds
export const markKinds: Readonly<Record<MarkKind, KindInfo>> = kinds
/** Whether directions never end at this kind of mark. */
export const noDirections = (kind: MarkKind) => !!(markKinds[kind].avoid || markKinds[kind].noWalk)

/** What a visitor can leave the labels of off the map (`state/mapLabels.ts`). */
export type LabelGroup = 'buildings' | 'rooms' | 'washrooms' | 'parking' | 'places'
/** The labels a visitor can leave off the map, in the order of their switches. */
export const labelGroups: Readonly<Record<LabelGroup, string>> = {
  buildings: 'Buildings',
  rooms: 'Rooms',
  washrooms: 'Washrooms',
  parking: 'Parking, bus, bikes',
  places: 'Other places',
}
export const isLabelGroup = (name: unknown): name is LabelGroup => typeof name === 'string' && name in labelGroups
const labelled: Partial<Record<MarkKind, LabelGroup>> = {
  'campus-building': 'buildings',
  washroom: 'washrooms',
  shower: 'washrooms',
  'parking-lot': 'parking',
  'accessible-parking': 'parking',
  'pregnancy-parking': 'parking',
  'visitor-parking': 'parking',
  'pay-station': 'parking',
  'car-charger': 'parking',
  'bus-stop': 'parking',
  'bike-rack': 'parking',
  'bike-shelter': 'parking',
  'bike-lockers': 'parking',
  'bike-repair': 'parking',
}
export const labelGroupOf = (kind: MarkKind): LabelGroup => labelled[kind] ?? 'places'
const isSign = (kind: MarkKind) => kind === 'sign' || kind === 'road-sign'
/** The campus model always shows these, so they need no symbol on the map. */
export const isModelled = (kind: MarkKind) => kind === 'flagpole' || kind === 'hydrant' || kind === 'speed-bump'
/** Whether a mark of this kind can say which way its front looks. */
export const canFace = (kind: MarkKind) => !!(markKinds[kind].front || markKinds[kind].turns)
/**
 * The marks a map shows by itself. The one that is chosen shows whatever its kind. `safety` adds the safety
 * points and the reserved parking, which leaves out only the signs and what the model shows. The visitor
 * turned those in `off` off.
 */
export const plainMarks = (
  marks: readonly CampusMark[],
  chosen?: string,
  safety = false,
  off?: ReadonlySet<LabelGroup>,
) =>
  marks.filter(({ id, kind, searchOnly }) => {
    if (id === chosen) return true
    if (searchOnly) return false
    const { quiet, group } = markKinds[kind]
    // Safety points that were asked for are not among the other places that can be off.
    if (quiet) return safety && !isSign(kind) && !isModelled(kind)
    return !off?.has(labelGroupOf(kind)) || (safety && group === 'safety')
  })
export const isMarkKind = (value: unknown): value is MarkKind =>
  typeof value === 'string' && Object.keys(kinds).includes(value)
export const markColour = (mark: Pick<CampusMark, 'kind'>, dark: boolean) =>
  groupColour(markKinds[mark.kind].group, dark)

const winds = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const
/** The eight ways a sign can be said to face, by their degrees. */
export const waysToFace = winds.map((name, i) => ({ name, degrees: i * 45 }))
/** The closest of them. */
export const wayFaced = (degrees: number) => waysToFace[Math.round(degrees / 45) % 8]

/** The signs and boards that the campus model can build (`signPieces.ts`), by what they look like. */
export const signShapes = {
  upright: 'Tall panel on a base',
  slim: 'Tall narrow panel on a base',
  entrance: 'Long entrance sign',
  'map-board': 'Map in a frame',
  board: 'Large board on a post',
  small: 'Small sign on a post',
  'on-post': 'Small sign on a lamp post',
  plate: 'Plate on a fence or gate',
  'wall-map': 'Map in a frame on a wall',
  'wall-board': 'Pay parking board on a wall',
  'wall-plaque': 'Bronze plaque on a wall',
  'office-hung': 'Green office sign under a canopy',
  'office-wall': 'Green office sign on a wall',
  'rail-board': 'Green board on a deck’s railing',
  pillar: 'Pillar with a plaque',
  // Of the road. Those on a lamp post stand at its middle, so their own post is inside it.
  stop: 'Stop sign',
  'stop-plate': 'Stop sign with a small plate',
  yield: 'Yield sign',
  crossing: 'Pedestrian crossing',
  charging: 'Blue electric vehicle charging sign over an arrow',
  speed: 'Speed limit, 30 km/h',
  'speed-board': 'Board that shows your speed',
  arrow: 'Keep right',
  'no-parking': 'No parking',
  'no-parking-words': 'No parking over a notice',
  reserved: 'Red parking sign',
  accessible: 'Accessible parking',
  words: 'White notice',
  symbol: 'Small white sign with a symbol',
  idling: 'No idling, yellow over blue',
  'lot-plate': 'Green sign on a parking lot’s lamp post',
  ways: 'Building directions on a lamp post',
  directions: 'Green board on two posts',
  'street-name': 'Street name',
  // In the gardens and by the greenhouse.
  welcome: 'White welcome board on two posts',
  round: 'Round sign in a square frame',
  society: 'Pale green panel between two posts',
  donors: 'Brown board on two posts',
  gabled: 'Gabled building sign',
  stand: 'Dark slanted stand with a plaque',
} as const
export type SignShape = keyof typeof signShapes
export const isSignShape = (value: unknown): value is SignShape =>
  typeof value === 'string' && Object.keys(signShapes).includes(value)

/** What can fly from a flagpole (`flagPieces.ts`). One whose design is not known is plain cloth. */
export const flags = {
  canada: 'Canadian flag',
  blue: 'Plain blue',
  red: 'Plain dark red',
  green: 'Plain green',
} as const
export type Flag = keyof typeof flags
export const isFlag = (value: unknown): value is Flag => typeof value === 'string' && Object.keys(flags).includes(value)

/** The colours of a fire hydrant (`hydrantPieces.ts`). */
export const hydrantPaints = {
  cream: 'Cream with red caps',
  red: 'Red',
  yellow: 'Yellow',
  'yellow-red': 'Yellow with red caps',
} as const
export type HydrantPaint = keyof typeof hydrantPaints
export const isHydrantPaint = (value: unknown): value is HydrantPaint =>
  typeof value === 'string' && Object.keys(hydrantPaints).includes(value)
/** How a help phone looks (`phonePieces.ts`). */
export const phonePaints = {
  yellow: 'Yellow',
  bare: 'Yellow and worn, without the band round its roof',
  olive: 'Worn olive',
} as const
export type PhonePaint = keyof typeof phonePaints
/** The paints that a kind of mark can have, with their names. */
export const paintsOf = (kind: unknown): Readonly<Record<string, string>> =>
  kind === 'hydrant' ? hydrantPaints : kind === 'emergency-phone' ? phonePaints : {}
export const isPaint = (kind: unknown, value: unknown): value is HydrantPaint | PhonePaint =>
  typeof value === 'string' && Object.keys(paintsOf(kind)).includes(value)
/** Metres that a fire hydrant can be tall. */
export const hydrantHeights = [0.4, 1.5] as const
/** Metres that a speed bump can be, across the road. */
export const bumpWidths = [2, 20] as const

/** The number a muster point is told by, which its symbol shows. */
export const markNumber = ({ kind, name }: Pick<CampusMark, 'kind' | 'name'>) =>
  kind === 'assembly-point' ? /\d+$/.exec(name)?.[0] : undefined

/** From this zoom the marks outdoors show. Further out the campus has its buildings' names only. */
export const OUTDOOR_ZOOM = 16

export const isMark = (value: object): value is CampusMark => 'kind' in value && 'floor' in value && 'at' in value

export interface MarksFile {
  format: 'campus-marks'
  version: 1
  marks: CampusMark[]
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const fields = [
  'id',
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
  'says',
  'flag',
  'paint',
  'booth',
  'height',
  'width',
  'searchOnly',
  'logo',
  'source',
  'checked',
]
const filled = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const isStorey = (value: unknown): value is Storey => storeys.some((storey) => storey === value)
/** The building a floor is only in: the Sport Centre's and the Forestry Laboratory's floors name theirs. */
export const buildingOf = (floor: Storey) => (floor.includes('-') ? floor.slice(0, 2) : undefined)

/** Roughly the campus and its roads: a latitude given first, or metres, falls outside. */
const onCampus = ([lng, lat]: number[]) => Math.abs(lng + 122.81) < 0.05 && Math.abs(lat - 53.89) < 0.03

/** What is wrong with one mark, in words for the person who made it. */
export function markProblems(value: unknown): string[] {
  if (!record(value)) return ['It is not a mark.']
  const {
    id,
    kind,
    name,
    floor,
    building,
    at,
    room,
    faces,
    bothSides,
    shape,
    says,
    flag,
    paint,
    booth,
    height,
    width,
    searchOnly,
    logo,
    checked,
  } = value
  const outdoors = floor === 'outdoors'
  const problems: string[] = []
  if (typeof id !== 'string' || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id))
    problems.push('The id must be lowercase letters, digits and dashes, starting with a letter.')
  if (!isMarkKind(kind)) problems.push(`The kind "${String(kind)}" is not known.`)
  if (!filled(name)) problems.push('It needs a name.')
  if (!isStorey(floor) && !outdoors) problems.push(`There is no floor "${String(floor)}".`)
  if (outdoors) {
    if (building !== undefined) problems.push('A place outdoors has no building.')
    if (room !== undefined) problems.push('A place outdoors has no room.')
  } else if (typeof building !== 'string' || !/^\d\d$/.test(building)) problems.push('The building must be two digits.')
  else if (isStorey(floor) && buildingOf(floor) !== (building === '14' || building === '11' ? building : undefined))
    problems.push(`Floor ${floor} is not in building ${building}.`)
  if (outdoors) {
    if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite) || !onCampus(at))
      problems.push('The position must be a longitude and a latitude on campus.')
  } else if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => Number.isFinite(n) && Math.abs(n) < 1000))
    problems.push('The position must be two distances in metres.')
  if (room !== undefined && !outdoors && (typeof room !== 'string' || !/^\d\d-[\w.-]+( \w+)?$/.test(room)))
    problems.push('The room must be a room number such as 07-204.')
  if (logo !== undefined && (typeof logo !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(logo)))
    problems.push('The logo must be the name of a file in logos, without its ending.')
  if (faces !== undefined) {
    if (!Number.isInteger(faces) || Number(faces) < 0 || Number(faces) > 359)
      problems.push('The way it faces must be whole degrees from north, 0 to 359.')
    if (!outdoors || (isMarkKind(kind) && !canFace(kind)))
      problems.push('Only a sign, a board, a fire hydrant, a help phone or a speed bump outdoors faces a way.')
  }
  if (
    bothSides !== undefined &&
    (bothSides !== true || faces === undefined || (isMarkKind(kind) && !markKinds[kind].front))
  )
    problems.push('Both sides can only be true, for a sign that faces a way.')
  if (shape !== undefined) {
    if (!isSignShape(shape)) problems.push(`There is no 3D sign "${String(shape)}".`)
    if (!outdoors || (isMarkKind(kind) && !markKinds[kind].front))
      problems.push('Only a sign or a board outdoors is shown in 3D.')
  }
  if (says !== undefined && (!filled(says) || shape !== 'slim'))
    problems.push('Only a tall narrow sign can say something.')
  if (searchOnly !== undefined && searchOnly !== true) problems.push('Found by a search only can only be true.')
  if (flag !== undefined) {
    if (!isFlag(flag)) problems.push(`There is no flag "${String(flag)}".`)
    if (!outdoors || (isMarkKind(kind) && kind !== 'flagpole')) problems.push('Only a flagpole outdoors has a flag.')
  }
  if (paint !== undefined && isMarkKind(kind) && Object.keys(paintsOf(kind)).length && !isPaint(kind, paint))
    problems.push(`There is no ${markKinds[kind].label.toLowerCase()} "${String(paint)}".`)
  if (
    height !== undefined &&
    !(typeof height === 'number' && height >= hydrantHeights[0] && height <= hydrantHeights[1])
  )
    problems.push(`The height must be ${hydrantHeights.join(' to ')} metres.`)
  const painted = paint === undefined || (isMarkKind(kind) && Object.keys(paintsOf(kind)).length > 0)
  if (
    (paint !== undefined || height !== undefined) &&
    (!outdoors || (isMarkKind(kind) && !(painted && (height === undefined || kind === 'hydrant'))))
  )
    problems.push('Only a fire hydrant outdoors has colours and a height, and only a help phone outdoors a look.')
  if (booth !== undefined) {
    if (!Number.isInteger(booth) || Number(booth) < 0 || Number(booth) > 99)
      problems.push('The number in a help phone must be 0 to 99.')
    if (!outdoors || (isMarkKind(kind) && kind !== 'emergency-phone'))
      problems.push('Only a help phone outdoors has a number in it.')
  }
  if (width !== undefined) {
    if (!(typeof width === 'number' && width >= bumpWidths[0] && width <= bumpWidths[1]))
      problems.push(`The width must be ${bumpWidths.join(' to ')} metres.`)
    if (!outdoors || (isMarkKind(kind) && kind !== 'speed-bump'))
      problems.push('Only a speed bump outdoors has a width.')
  }
  for (const key of ['note', 'source'])
    if (value[key] !== undefined && !filled(value[key])) problems.push(`The ${key} is empty.`)
  if (checked !== undefined)
    try {
      parseDate(checked, 'The day it was last checked')
    } catch (error) {
      problems.push((error as Error).message.replace(/^Hours: /, ''))
    }
  for (const key of Object.keys(value)) if (!fields.includes(key)) problems.push(`"${key}" is not part of a mark.`)
  return problems
}

export interface MarkFault {
  /** Its id, or where it is in the list. */
  mark: string
  message: string
}
/** The marks of a file that can be used, and what is wrong with each of the others. Throws for any other file. */
export function checkMarks(value: unknown): { marks: CampusMark[]; faults: MarkFault[] } {
  if (!record(value) || value.format !== 'campus-marks' || value.version !== 1 || !Array.isArray(value.marks))
    throw new Error('This is not a campus marks file.')
  const seen = new Set<unknown>()
  const marks: CampusMark[] = []
  const faults: MarkFault[] = []
  value.marks.forEach((mark: unknown, i) => {
    const id = record(mark) ? mark.id : undefined
    const found = markProblems(mark)
    if (seen.has(id)) found.push('Another mark has the same id.')
    seen.add(id)
    if (!found.length) marks.push(mark as CampusMark)
    for (const message of found) faults.push({ mark: typeof id === 'string' ? id : 'Mark ' + (i + 1), message })
  })
  return { marks, faults }
}

/** Reads the file, or throws with everything that has to be put right. */
export function readMarks(value: unknown): CampusMark[] {
  const { marks, faults } = checkMarks(value)
  if (faults.length) throw new Error(faults.map(({ mark, message }) => mark + ': ' + message).join('\n'))
  return marks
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
    // Nor does a lot's name ask for the sign that points to it, or for a flagpole, a hydrant or a speed bump beside it.
    const forSign = (word: string) => word.length > 2 && words(more).some((w) => w.startsWith(word))
    if ((isSign(kind) || isModelled(kind)) && !asked.some(forSign)) return false
    // There are so many on the roads that "sign" alone does not ask for them.
    if (kind === 'road-sign' && asked.every((word) => 'signs'.startsWith(word))) return false
    return asked.every((word) => own.some((w) => w.startsWith(word)))
  })
}
