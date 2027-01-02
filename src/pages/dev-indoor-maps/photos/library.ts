/**
 * The campus photo library: one record a photo, with where it was taken, which way it looks and what is known about it.
 * The photos stay ordinary files in the owner's own folder. Beside them goes one small file with every record, which
 * finds its photos by their contents, then by name (`docs/indoor-maps.md`, **Campus photo map**). No DOM.
 */
import {
  cameraCase,
  parseMatchedCamera,
  PHOTO_LIBRARY_FORMAT,
  stemOf,
  type MatchedCamera,
} from '@/lib/photoMatching/matchedCamera'
import { shiftOf, type LensShift } from '@/lib/photoMatching/photoPose'
import { readPairs, type PointPairs } from '@/lib/photoMatching/pointPairs'
import { parseCsvRows } from '@/lib/parseCsv'
import { storeys } from '../campusMarks'
import { storeyElevation, storeyName, venueNames, venueOf, type Storey } from '../mapFloors'
import { csvPlain } from '@/lib/csv'
import { fixLine, fixStateLine, readFix, type PhotoFix } from './fixes'

export type PhotoCamera = Pick<
  MatchedCamera,
  'lng' | 'lat' | 'altitudeMeters' | 'bearing' | 'pitch' | 'roll' | 'hfov' | keyof LensShift
>
/** How far a camera can be relied on. Only a person sets `checked`. */
export const checks = {
  checked: 'Checked by a person',
  good: 'Good match',
  rough: 'Rough match',
} as const
export type PhotoCheck = keyof typeof checks
/** Outdoors, on whatever level, the floor it was taken on, or indoors where that is not known. */
export type PhotoLevel = 'outdoors' | 'indoors' | Storey
export const levels: readonly PhotoLevel[] = ['outdoors', 'indoors', ...storeys]
export const floorOf = (level?: PhotoLevel): Storey | undefined =>
  level === 'outdoors' || level === 'indoors' ? undefined : level
export const levelName = (level: PhotoLevel) =>
  level === 'outdoors'
    ? 'Outdoors'
    : level === 'indoors'
      ? 'Indoors, floor not known'
      : (venueOf(level) === 'main' ? '' : venueNames[venueOf(level)] + ' · ') + storeyName(level)

/** What the phone itself recorded. It stays as it was when the photo's place is corrected. */
export interface PhoneRecord {
  lng?: number
  lat?: number
  /** Its own figure for how far out its place may be, metres. */
  error?: number
  /** Metres above sea level. Often several metres out: only good beside the heights of photos taken near it. */
  height?: number
  /** Degrees: the way it faced, up from level, its right side raised, and across the picture. */
  bearing?: number
  pitch?: number
  roll?: number
  hfov?: number
  /** The pull it felt, 1 when it was held still. Far from 1, its tilt and roll are not to be trusted. */
  g?: number
  /** Which north `bearing` is from, where that is not the true one. */
  compass?: 'magnetic' | 'unknown'
}

export interface LibraryPhoto {
  id: string
  /** The photo's file, by name. */
  name: string
  /** The first half of the SHA-256 of the file's bytes, in hex. */
  hash?: string
  /** The same of a smaller copy that is kept in its place, so the copy finds this record too. */
  copy?: string
  /** Where it was chosen from, when that was not a file: `immich:` and its id there. */
  from?: string
  /** The collection it came with. */
  set?: string
  /** What it shows, or where it was taken from, in words. */
  title?: string
  building?: string
  level?: PhotoLevel
  /** A date, or words where only a season is known. */
  taken?: string
  /** The exact time, to sort by: ISO 8601 with seconds and the zone the camera wrote. */
  time?: string
  phone?: PhoneRecord
  /** Who took it, and what may be done with it. */
  credit?: string
  notes?: string
  width?: number
  height?: number
  /** It shows all round, 360 by 180 degrees. Its camera's bearing is the middle of the picture. */
  pano?: boolean
  camera?: PhotoCamera
  /** Where only about where it was taken is known. */
  spot?: { lng: number; lat: number }
  /** Somebody looked, and it does not show where on campus it was taken. A place that it is given later counts. */
  cannotPlace?: true
  /** How its place was found, in words. For one that cannot be placed, why not. */
  how?: string
  check?: PhotoCheck
  /** What was paired with the model, so a match can be done again. */
  points?: PointPairs
  /** What a person says is wrong with its match, and what was done about it. */
  fix?: PhotoFix
  /** ISO time of the last change. The later of two records of a photo is kept. */
  changed?: string
}
export type PhotoFacts = Partial<Omit<LibraryPhoto, 'id'>> & Pick<LibraryPhoto, 'name'>

const WORDS = ['set', 'title', 'building', 'taken', 'credit', 'notes', 'how'] as const
type Word = (typeof WORDS)[number]

export const placeOf = ({ camera, spot }: Pick<LibraryPhoto, 'camera' | 'spot'>) => camera ?? spot
/** `how` for a camera that is only what the phone recorded: metres out, and often facing another way. */
export const BY_PHONE = 'Recorded by the phone'
/** `how` for a place that a person gave it. Its height is taken to be that of someone who stands there. */
export const BY_HAND = 'Placed by hand'
/** `how` for a camera that a person gave back to a photo after an agent moved it. */
export const PUT_BACK = 'Put back as it was'
/** `how` for one of a walk that was set between the placed photos taken just before and after it, at a standing person's height. */
export const BETWEEN = 'Set between the photos taken just before and after it'
/** Why nobody can say where a photo was taken. */
export const whyNoPlace = ({ how }: LibraryPhoto) => how ?? 'Said by hand, without a reason.'

export type PhotoState = PhotoCheck | 'phone' | 'area' | 'none' | 'cannot'
export function stateOf({ camera, spot, check, how, cannotPlace }: LibraryPhoto): PhotoState {
  if (!camera) return spot ? 'area' : cannotPlace ? 'cannot' : 'none'
  if (check && check !== 'rough') return check
  return how === BY_PHONE ? 'phone' : 'rough'
}
export const states: Record<PhotoState, string> = {
  ...checks,
  phone: 'Phone’s own place',
  area: 'Area only',
  none: 'No place yet',
  cannot: 'Cannot be placed',
}
/** Whether its camera was found some better way than by the phone. */
export const isMatched = (photo: LibraryPhoto) => ['checked', 'good', 'rough'].includes(stateOf(photo))

/** Only a camera found with care is measured from. One worked out from others is not, or their errors would add up. */
export const isTrusted = ({ check, camera }: Pick<LibraryPhoto, 'check' | 'camera'>) =>
  !!camera && (check === 'good' || check === 'checked')

/** Whether two cameras stand and look alike: to a centimetre or so and a fiftieth of a degree, more than sums lose. */
export function sameCamera(a: PhotoCamera | undefined, b: PhotoCamera | undefined): boolean {
  if (!a || !b) return false
  const turned = Math.abs(((a.bearing - b.bearing + 540) % 360) - 180)
  return (
    Math.abs(a.lng - b.lng) < 2e-7 &&
    Math.abs(a.lat - b.lat) < 1e-7 &&
    Math.abs(a.altitudeMeters - b.altitudeMeters) < 0.01 &&
    [turned, a.pitch - b.pitch, a.roll - b.roll, a.hfov - b.hfov].every((angle) => Math.abs(angle) < 0.02) &&
    // A ten-thousandth of the picture's width.
    Math.hypot((a.shiftX ?? 0) - (b.shiftX ?? 0), (a.shiftY ?? 0) - (b.shiftY ?? 0)) < 1e-4
  )
}

/**
 * What "I checked this place" makes of a photo, or takes back. `before` is the photo as it was when it was ticked: only
 * a camera that was good then, and is the same still, is good again. Taking a tick back says nothing good of any other.
 */
export const tickedCheck = (photo: LibraryPhoto, before?: LibraryPhoto): PhotoCheck =>
  photo.check !== 'checked'
    ? 'checked'
    : before?.check === 'good' && sameCamera(before.camera, photo.camera)
      ? 'good'
      : 'rough'

/** When a photo was taken, milliseconds. A time without a zone is read alike everywhere, so the order never changes. */
export function instantOf({ time }: Pick<LibraryPhoto, 'time'>): number | undefined {
  const at = time ? Date.parse(/([zZ]|[+-]\d{2}:\d{2})$/.test(time) ? time : time + 'Z') : NaN
  return Number.isFinite(at) ? at : undefined
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** The middle month of each. */
const SEASONS = { spring: 4, summer: 7, autumn: 10, fall: 10, winter: 1 }
/** The month a photo was taken in, 1 to 12, or the middle one of its season where only that is recorded. */
export function monthOf({ time, taken = '' }: Pick<LibraryPhoto, 'time' | 'taken'>): number | undefined {
  const [, digits] = /^\d{4}-(\d{2})/.exec(time ?? taken) ?? []
  if (digits) return Number(digits) || undefined
  const words: string[] = taken.toLowerCase().match(/[a-z]+/g) ?? []
  const named = words.map((word) => MONTHS.findIndex((month) => word.startsWith(month)) + 1).find(Boolean)
  return named ?? Object.entries(SEASONS).find(([season]) => words.includes(season))?.[1]
}
/** By time, the ones without one last and as they were. */
export const byTime = <P extends Pick<LibraryPhoto, 'time'>>(photos: readonly P[]): P[] =>
  photos
    .map((photo, i) => ({ photo, i, at: instantOf(photo) ?? Infinity }))
    .sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at))
    .map(({ photo }) => photo)

/** Which side of the walls a photo was taken on. One with nothing recorded is on neither. */
export type PhotoSide = 'outdoors' | 'indoors' | 'unknown'
export const sideOf = ({ level }: Pick<LibraryPhoto, 'level'>): PhotoSide =>
  !level ? 'unknown' : level === 'outdoors' ? 'outdoors' : 'indoors'
export const sides: Record<PhotoSide, string> = { outdoors: 'Outdoors', indoors: 'Indoors', unknown: 'Not known' }

export const compass = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
/** The closest of the eight, by its place in `compass`. */
export const compassOf = (bearing: number) => Math.round(bearing / 45) % 8

/** The eye's height for a place with none recorded, metres above sea level. */
export function eyeHeight(level: PhotoLevel | undefined, ground: number | null | undefined) {
  const floor = floorOf(level)
  return (floor ? storeyElevation(floor) : (ground ?? storeyElevation('1'))) + 1.6
}

const round = (value: number, places: number) => Number(value.toFixed(places))
export const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
export const words = (value: unknown, most = 2000) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : undefined
export const readLevel = (value: unknown): PhotoLevel | undefined => {
  const text = String(value ?? '').trim()
  return levels.find((level) =>
    [level, levelName(level), `Floor ${level}`].some((name) => name.toLowerCase() === text.toLowerCase()),
  )
}
export const onCampus = ({ lng, lat }: { lng: number; lat: number }) =>
  Math.abs(lng + 122.814) < 0.06 && Math.abs(lat - 53.893) < 0.04
const readCheck = (value: unknown) => (Object.keys(checks) as PhotoCheck[]).find((check) => check === value)

export function cameraOf(view: PhotoCamera): PhotoCamera {
  const { lng, lat, altitudeMeters, bearing, pitch, roll, hfov } = view
  return { lng, lat, altitudeMeters, bearing, pitch, roll, hfov, ...shiftOf(view) }
}

type PhoneNumber = Exclude<keyof PhoneRecord, 'compass'>
/** The phone's own numbers: how many decimals a file keeps, and what a table calls them. */
const PHONE: [PhoneNumber, number, string][] = [
  ['lng', 7, 'phone longitude'],
  ['lat', 7, 'phone latitude'],
  ['error', 1, 'gps error metres'],
  ['height', 1, 'phone height metres'],
  ['bearing', 1, 'phone faces'],
  ['pitch', 1, 'phone tilt'],
  ['roll', 1, 'phone roll'],
  ['hfov', 1, 'phone lens'],
  ['g', 2, 'phone pull'],
]
/** A phone's record from whatever has its numbers. Nothing when it has none. */
export function phoneOf(raw: unknown): PhoneRecord | undefined {
  if (!raw || typeof raw !== 'object') return
  const value = raw as Record<string, unknown>
  const phone: PhoneRecord = {}
  for (const [key, places] of PHONE) if (finite(value[key])) phone[key] = round(value[key], places)
  if (value.compass === 'magnetic' || value.compass === 'unknown') phone.compass = value.compass
  return Object.keys(phone).length ? phone : undefined
}
const readTime = (value: unknown) => {
  const time = words(value, 40)
  return time && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time) && instantOf({ time }) !== undefined ? time : undefined
}

function readPhoto(raw: unknown): (PhotoFacts & { id?: string }) | undefined {
  if (!raw || typeof raw !== 'object') return
  const value = raw as Record<string, unknown>
  const name = words(value.photo, 200)
  if (!name) return
  const facts: PhotoFacts & { id?: string } = { name }
  for (const key of WORDS) facts[key] = words(value[key])
  facts.id = words(value.id, 64)
  facts.hash = words(value.hash, 64)
  facts.copy = words(value.copy, 64)
  facts.from = words(value.from, 80)
  facts.time = readTime(value.time)
  facts.phone = phoneOf(value.phone)
  facts.level = readLevel(value.level)
  facts.check = readCheck(value.check)
  facts.changed = words(value.changed, 40)
  if (finite(value.width) && finite(value.height) && value.width > 0 && value.height > 0)
    Object.assign(facts, { width: value.width, height: value.height })
  if (value.pose)
    try {
      facts.camera = cameraOf(parseMatchedCamera(JSON.stringify({ pose: value.pose })))
    } catch {
      // A record with a camera that does not read still has its words.
    }
  if (value.pano === true) facts.pano = true
  if (value.cannotPlace === true) facts.cannotPlace = true
  const spot = value.spot as LibraryPhoto['spot']
  if (spot && finite(spot.lng) && finite(spot.lat) && onCampus(spot)) facts.spot = { lng: spot.lng, lat: spot.lat }
  const points = readPairs(value.points)
  if (points?.pairs.length) facts.points = points
  facts.fix = readFix(value.fix)
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined)) as typeof facts
}

const lines = (rows: readonly unknown[]) => rows.map((row) => JSON.stringify(row)).join(',\n')
/** The library's file: a line a photo, so two versions can be compared. `things` are `thingRow`s, a line each. */
export function libraryFile(photos: readonly LibraryPhoto[], saved: string, things: readonly unknown[] = []) {
  const rows = photos.map(({ name, camera, points, ...rest }) => ({
    photo: name,
    ...rest,
    ...(camera && {
      pose: {
        ...cameraCase({
          name,
          pose: {
            lng: round(camera.lng, 8),
            lat: round(camera.lat, 8),
            altitudeMeters: round(camera.altitudeMeters, 2),
            bearing: round(camera.bearing, 3),
            pitch: round(camera.pitch, 3),
            roll: round(camera.roll, 3),
            hfov: round(camera.hfov, 3),
            shiftX: round(camera.shiftX ?? 0, 4),
            shiftY: round(camera.shiftY ?? 0, 4),
          },
        }).pose,
      },
    }),
    ...(points?.pairs.length && { points }),
  }))
  return `{"format":"${PHOTO_LIBRARY_FORMAT}","saved":"${saved}","photos":[\n${lines(rows)}\n]${things.length ? `,"things":[\n${lines(things)}\n]` : ''}}\n`
}

/** Records from a library file, or cameras saved by the photo matching page or the matching bench. */
export function readLibraryFile(text: string): (PhotoFacts & { id?: string })[] {
  let root: { format?: unknown; photos?: unknown; things?: unknown; cases?: unknown }
  try {
    root = JSON.parse(text)
  } catch {
    throw Error('This file is not a photo library or a camera file.')
  }
  if (root?.format === PHOTO_LIBRARY_FORMAT && Array.isArray(root.photos)) {
    const photos = root.photos.flatMap((row) => readPhoto(row) ?? [])
    if (!photos.length && !(Array.isArray(root.things) && root.things.length))
      throw Error('This library has no photos in it.')
    return photos
  }
  const cases = Array.isArray(root?.cases) ? root.cases : [root]
  const found = cases.flatMap((one): PhotoFacts[] => {
    const view = parseMatchedCamera(JSON.stringify(one))
    return view.photoName ? [{ name: view.photoName, camera: cameraOf(view), how: 'From a camera file' }] : []
  })
  if (!found.length) throw Error('The cameras in this file do not name their photos.')
  return found
}

type Column =
  | Word
  | `phone ${keyof PhoneRecord}`
  | 'time'
  | 'name'
  | 'level'
  | 'check'
  | 'lng'
  | 'lat'
  | 'alt'
  | 'bearing'
  | 'pitch'
  | 'roll'
  | 'hfov'
  | 'correction'
  | 'correction state'
  | keyof LensShift
/** Headings a table may use, by how they start. The table saved from here uses the first of each. */
const HEADINGS: [Column, readonly string[]][] = [
  ['name', ['file', 'name', 'photo file', 'photo name']],
  ['set', ['collection', 'set', 'album']],
  ['title', ['shows', 'title', 'place', 'caption', 'description']],
  ['building', ['building']],
  ['level', ['floor', 'level']],
  ['taken', ['taken', 'date', 'season']],
  ['credit', ['credit', 'photographer', 'by', 'source']],
  ['notes', ['notes', 'note', 'comment']],
  ['check', ['match', 'check']],
  ['how', ['found by', 'how']],
  ['lng', ['longitude', 'lng', 'lon', 'long']],
  ['lat', ['latitude', 'lat']],
  ['alt', ['metres above sea level', 'altitude', 'elevation', 'alt']],
  ['bearing', ['faces', 'bearing', 'heading', 'direction']],
  ['pitch', ['tilt', 'pitch']],
  ['roll', ['roll']],
  ['hfov', ['lens', 'hfov', 'field of view', 'fov']],
  ['shiftX', ['shift right']],
  ['shiftY', ['shift down']],
  ['time', ['exact time', 'time']],
  ...PHONE.map(([key, , title]): [Column, readonly string[]] => [`phone ${key}`, [title]]),
  ['phone compass', ['phone compass']],
  // Written for people. They are not read back: a correction has more to it than its words.
  ['correction', ['correction']],
  ['correction state', ['state of correction']],
]
const columnOf = (heading: string): Column | undefined => {
  const text = heading.toLowerCase().replace(/[_-]+/g, ' ').trim()
  return HEADINGS.find(([, starts]) =>
    starts.some((s) => text === s || text.startsWith(s + ' ') || text.startsWith(s + ',')),
  )?.[0]
}
const readMatch = (cell: string): PhotoCheck | undefined =>
  /^check/i.test(cell) ? 'checked' : /^good/i.test(cell) ? 'good' : /^rough/i.test(cell) ? 'rough' : undefined

/** Degrees across, for a photo whose lens is not known. */
export const LENS = 65

/** Records from a table with a row a photo. Only a file name is needed. */
export function readLibraryTable(text: string, ground?: (at: [number, number]) => number | null): PhotoFacts[] {
  const [head = [], ...rows] = parseCsvRows(text.replace(/^\uFEFF/, ''))
  const columns = head.map(columnOf)
  if (!columns.includes('name')) throw Error('The table needs a column named File, with each photo’s file name.')
  return rows.flatMap((row): PhotoFacts[] => {
    const cell = (column: Column) => (row[columns.indexOf(column)]?.trim() ?? '').replace(/^'(?=\s*[=+@-])/, '')
    const number = (column: Column) => {
      const value = cell(column)
      return value && Number.isFinite(Number(value)) ? Number(value) : undefined
    }
    const name = cell('name')
    if (!name) return []
    const facts: PhotoFacts = { name }
    for (const key of WORDS) if (cell(key)) facts[key] = cell(key).slice(0, 2000)
    const level = readLevel(cell('level'))
    if (level) facts.level = level
    const time = readTime(cell('time'))
    if (time) facts.time = time
    const phone = phoneOf({
      ...Object.fromEntries(PHONE.map(([key]) => [key, number(`phone ${key}`)])),
      compass: cell('phone compass'),
    })
    if (phone) facts.phone = phone
    const [lng, lat, bearing] = [number('lng'), number('lat'), number('bearing')]
    if (lng === undefined || lat === undefined || !onCampus({ lng, lat })) return [facts]
    if (bearing === undefined) return [{ ...facts, spot: { lng, lat } }]
    const camera = {
      lng,
      lat,
      altitudeMeters: number('alt') ?? eyeHeight(level, ground?.([lng, lat])),
      bearing: ((bearing % 360) + 360) % 360,
      pitch: number('pitch') ?? 0,
      roll: number('roll') ?? 0,
      hfov: number('hfov') ?? LENS,
      ...shiftOf({ shiftX: number('shiftX'), shiftY: number('shiftY') }),
    }
    const check = readMatch(cell('check'))
    return [{ ...facts, camera, ...(check && { check }) }]
  })
}

export function libraryTable(photos: readonly LibraryPhoto[]) {
  const titles = HEADINGS.map(([, [first]]) => first[0].toUpperCase() + first.slice(1))
  const rows = photos.map((photo) => {
    const { camera, spot, level, check } = photo
    const cells: Record<Column, unknown> = {
      ...(Object.fromEntries(WORDS.map((key) => [key, photo[key]])) as Record<Word, string | undefined>),
      name: photo.name,
      level: level && levelName(level),
      check: camera && checks[check ?? 'rough'],
      lng: (camera ?? spot)?.lng.toFixed(7),
      lat: (camera ?? spot)?.lat.toFixed(7),
      alt: camera?.altitudeMeters.toFixed(2),
      bearing: camera?.bearing.toFixed(1),
      pitch: camera?.pitch.toFixed(1),
      roll: camera?.roll.toFixed(1),
      hfov: camera?.hfov.toFixed(1),
      shiftX: camera?.shiftX?.toFixed(3),
      shiftY: camera?.shiftY?.toFixed(3),
      time: photo.time,
      ...(Object.fromEntries(PHONE.map(([key]) => [`phone ${key}`, photo.phone?.[key]])) as Record<
        `phone ${PhoneNumber}`,
        number | undefined
      >),
      'phone compass': photo.phone?.compass,
      correction: photo.fix && fixLine(photo.fix),
      'correction state': photo.fix && fixStateLine(photo.fix),
    }
    return HEADINGS.map(([column]) =>
      typeof cells[column] === 'number' ? cells[column] : csvPlain(cells[column]),
    ).join(',')
  })
  return '\uFEFF' + [titles.join(','), ...rows].join('\r\n') + '\r\n'
}

/** The record a file belongs to: by its contents, else by a name that only one record without that file has. */
export function recordFor(
  photos: readonly LibraryPhoto[],
  { name, hash }: { name: string; hash?: string },
  /** Records that have their picture here. */
  pictured: ReadonlySet<string> = new Set(),
): LibraryPhoto | undefined {
  const same = hash && photos.find((photo) => photo.hash === hash || photo.copy === hash)
  if (same) return same
  const named = photos.filter((photo) => stemOf(photo.name) === stemOf(name))
  if (!hash) return named.length === 1 ? named[0] : undefined
  const free = named.filter((photo) => !pictured.has(photo.id))
  return free.length === 1 ? free[0] : undefined
}

const filled = <T extends object>(facts: T) =>
  Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined)) as Partial<T>

const without = <T extends object, K extends keyof T>(value: T, keys: readonly K[]) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>

/** One photo's record with what a file says of it. */
export function joined(photo: LibraryPhoto, facts: PhotoFacts & { id?: string }): LibraryPhoto {
  const { name, ...rest } = without(filled(facts) as PhotoFacts & { id?: string }, ['id'])
  // Two versions of a library: the later record wins, and the earlier fills its gaps.
  if (facts.changed && photo.changed && facts.changed <= photo.changed)
    return { ...rest, name, ...filled(photo) } as LibraryPhoto
  if (!rest.camera || photo.check !== 'checked' || rest.check === 'checked') {
    // A camera's own facts go with it.
    const { how, check, points, ...others } = photo
    return rest.camera ? { ...others, ...rest } : { ...others, ...filled({ how, check, points }), ...rest }
  }
  return { ...photo, ...without(rest, ['camera', 'check', 'how', 'points']) }
}

/** The library with what a file says. `added` counts records that were not there. */
export function merged(
  photos: readonly LibraryPhoto[],
  facts: readonly (PhotoFacts & { id?: string })[],
  newId: () => string,
) {
  const next = [...photos]
  let added = 0
  for (const one of facts) {
    const known = (one.id && next.find(({ id }) => id === one.id)) || recordFor(next, one)
    if (known) next[next.indexOf(known)] = joined(known, one)
    else {
      added++
      const id = one.id && !next.some((photo) => photo.id === one.id) ? one.id : newId()
      next.push({ ...one, id })
    }
  }
  return { photos: next, added }
}

export interface PhotoFilter {
  text: string
  set: string
  side: string
  level: string
  state: string
}
export const noFilter: PhotoFilter = { text: '', set: '', side: '', level: '', state: '' }
export function filtered(photos: readonly LibraryPhoto[], { text, set, side, level, state }: PhotoFilter) {
  const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
  return photos.filter((photo) => {
    if (set && photo.set !== set) return false
    if (side && sideOf(photo) !== side) return false
    if (level && (photo.level ?? 'unknown') !== level) return false
    if (state && stateOf(photo) !== state) return false
    const all = [photo.name, photo.title, photo.building, photo.notes, photo.taken, photo.credit]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => all.includes(term))
  })
}

/** The `at` of the first-person view for a photo. There is none indoors on a floor that is not known. */
export function standAt({ camera, level }: LibraryPhoto) {
  if (!camera || level === 'indoors') return
  const at = [camera.lng.toFixed(6), camera.lat.toFixed(6), Math.round(camera.bearing)]
  return [...at, floorOf(level) ?? []].flat().join()
}
