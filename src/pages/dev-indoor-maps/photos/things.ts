/**
 * Things seen in photos that the campus map lacks, has wrong, or has right: what each is, where, and which photos show
 * it. They are kept in the library's file beside its photos, and scripts can write them (`docs/indoor-maps.md`,
 * **Things seen in photos**). No DOM.
 */
import { stemOf } from '@/lib/photoMatching/matchedCamera'
import { sweepOf } from '@/lib/photoMatching/photoPose'
import {
  finite,
  levelName,
  onCampus,
  readLevel,
  words,
  type LibraryPhoto,
  type PhotoCamera,
  type PhotoLevel,
} from './library'
import { metresBetween, offset, type Place } from './walks'
import { csvPlain } from '@/lib/csv'

export const kinds = {
  path: 'Path',
  stairs: 'Stairs',
  ramp: 'Ramp',
  'curb ramp': 'Curb ramp',
  door: 'Door',
  railing: 'Railing',
  wall: 'Wall',
  lamp: 'Lamp',
  bench: 'Bench',
  bin: 'Bin',
  'bike rack': 'Bike rack',
  sign: 'Sign',
  planter: 'Planter',
  'building front': 'Building front',
  canopy: 'Canopy',
  surface: 'Ground surface',
  room: 'Room',
  other: 'Something else',
} as const
export type ThingKind = keyof typeof kinds
export const thingStates = {
  'to add': 'To add',
  'to fix': 'To fix',
  'not sure': 'Not sure',
  'on the map': 'On the map',
} as const
export type ThingState = keyof typeof thingStates
export const stateColours: Record<ThingState, string> = {
  'to add': '#c026d3',
  'to fix': '#7c3aed',
  'not sure': '#a16207',
  'on the map': '#0f766e',
}
/** Kinds that run along the ground, so they can be a line. */
export const LINES: readonly ThingKind[] = ['path', 'stairs', 'ramp', 'railing', 'wall', 'building front', 'canopy']

export type LngLat = [number, number]
export type Fact = string | number | boolean
export interface Thing {
  id: string
  kind: ThingKind
  state: ThingState
  title?: string
  /** Where it is: a point, or a line for something long. */
  at?: LngLat
  line?: LngLat[]
  level?: PhotoLevel
  /** What was measured or read, by name: `steps`, `width_m`. */
  facts?: Record<string, Fact>
  notes?: string
  /** The ids of the photos that show it. A name stays until its photo is in the library. */
  photos: string[]
  /** ISO time of the last change. The later of two is kept. */
  changed?: string
}

/** Words other lists use for the same. */
const KINDS: Record<string, ThingKind> = {
  connection: 'path',
  walkway: 'path',
  sidewalk: 'path',
  steps: 'stairs',
  'indoor door': 'door',
  'indoor room': 'room',
  'curb cut': 'curb ramp',
  handrail: 'railing',
}
const STATES: Record<string, ThingState> = {
  missing: 'to add',
  wrong: 'to fix',
  extra: 'to fix',
  right: 'on the map',
}
const plain = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .trim()
const oneOf = <K extends string>(names: Record<K, string>, text: string) =>
  (Object.keys(names) as K[]).find((key) => key === text || names[key].toLowerCase() === text)

const readPoint = (value: unknown): LngLat | undefined => {
  if (!Array.isArray(value) || !finite(value[0]) || !finite(value[1])) return
  const [lng, lat] = value
  return onCampus({ lng, lat }) ? [lng, lat] : undefined
}
const listed = <T>(value: T | undefined): T[] => (value === undefined ? [] : [value])
const isFact = (value: unknown): value is Fact =>
  finite(value) || typeof value === 'boolean' || (typeof value === 'string' && !!value.trim())
const OWN = new Set('id kind state title at line level facts notes photos changed'.split(' '))

function readThing(raw: unknown): Thing | undefined {
  if (!raw || typeof raw !== 'object') return
  const value = raw as Record<string, unknown>
  if (!value.kind) return
  const [kind, state] = [plain(value.kind), plain(value.state)]
  const level = readLevel(value.level)
  const facts: Record<string, Fact> = {}
  const put = (name: string, fact: unknown) => {
    // A list or a group of facts is kept as it is written.
    const kept = fact && typeof fact === 'object' ? JSON.stringify(fact) : fact
    if (isFact(kept)) facts[name.slice(0, 60)] = typeof kept === 'string' ? kept.trim().slice(0, 2000) : kept
  }
  if (value.facts && typeof value.facts === 'object' && !Array.isArray(value.facts))
    for (const [name, fact] of Object.entries(value.facts)) put(name, fact)
  // What a script adds beside the known names is a fact too, and so is a kind or floor this page does not have.
  for (const [name, fact] of Object.entries(value)) if (!OWN.has(name)) put(name, fact)
  const known = oneOf(kinds, kind) ?? KINDS[kind]
  if (!known) put('kind', value.kind)
  if (value.level && !level) put('floor', value.level)
  const line = Array.isArray(value.line) ? value.line.flatMap((point): LngLat[] => listed(readPoint(point))) : []
  const at = readPoint(value.at)
  const [title, notes, changed] = [words(value.title), words(value.notes), words(value.changed, 40)]
  return {
    id: words(value.id, 64) ?? '',
    kind: known ?? 'other',
    state: oneOf(thingStates, state) ?? STATES[state] ?? 'not sure',
    ...(title && { title }),
    ...(line.length > 1 ? { line } : at && { at }),
    ...(level && { level }),
    ...(Object.keys(facts).length && { facts }),
    ...(notes && { notes }),
    photos: Array.isArray(value.photos)
      ? [...new Set(value.photos.filter((one) => typeof one === 'string' || finite(one)).map(String))]
      : [],
    ...(changed && { changed }),
  }
}

/** The things in a library's file, a file of `things` alone, or a bare list of them. None when it has none. */
export function readThings(text: string): Thing[] {
  let root: unknown
  try {
    root = JSON.parse(text)
  } catch {
    return []
  }
  const list = Array.isArray(root) ? root : (root as { things?: unknown } | null)?.things
  return Array.isArray(list) ? list.flatMap((one) => readThing(one) ?? []) : []
}

/** Finds a photo's id by its id, its file's name, or the number a camera gave it. Null when two could be meant. */
export function photoFinder(photos: readonly LibraryPhoto[]) {
  const ids = new Set(photos.map(({ id }) => id))
  const named = new Map<string, string | null>()
  const put = (name: string, id: string) => named.set(name, named.has(name) && named.get(name) !== id ? null : id)
  for (const { id, name } of photos) {
    const stem = stemOf(name)
    put(stem, id)
    const number = /(\d+)$/.exec(stem)?.[1]
    if (number && number !== stem) put(number, id)
  }
  return (ref: string) => (ids.has(ref) ? ref : (named.get(stemOf(ref)) ?? undefined))
}
/** The things with the names of their photos turned into ids, where the photo is here now. The same list if none is. */
export function withPhotos(things: readonly Thing[], photos: readonly LibraryPhoto[]): readonly Thing[] {
  const find = photoFinder(photos)
  let changed = false
  const next = things.map((thing) => {
    const ids = [...new Set(thing.photos.map((ref) => find(ref) ?? ref))]
    if (ids.length === thing.photos.length && ids.every((id, i) => id === thing.photos[i])) return thing
    changed = true
    return { ...thing, photos: ids }
  })
  return changed ? next : things
}

/** One thing said twice: what `top` says, with its gaps filled. Its place is one of the two, never half of each. */
function over({ at, line, ...under }: Thing, top: Thing): Thing {
  const placed = !!top.at || !!top.line
  return { ...under, ...(!placed && at && { at }), ...(!placed && line && { line }), ...top }
}
/** The list with what a file says. `added` counts things that were not there. */
export function mergedThings(things: readonly Thing[], more: readonly Thing[], newId: () => string) {
  const next = [...things]
  let added = 0
  for (const one of more) {
    const i = one.id ? next.findIndex(({ id }) => id === one.id) : -1
    if (i < 0) {
      added++
      next.push({ ...one, id: one.id || newId() })
      continue
    }
    const known = next[i]
    // The later wins. A script's file with no time in it does not undo what a person changed here.
    const mine = !!known.changed && (!one.changed || one.changed <= known.changed)
    next[i] = {
      ...(mine ? over(one, known) : over(known, one)),
      photos: [...new Set([...known.photos, ...one.photos])],
    }
  }
  return { things: next, added }
}

const middleOf = (line: readonly LngLat[]) => line[(line.length - 1) >> 1]
/** The point a thing is shown at. */
export function pointOf({ at, line }: Pick<Thing, 'at' | 'line'>): Place | undefined {
  const point = at ?? (line?.length ? middleOf(line) : undefined)
  return point && { lng: point[0], lat: point[1] }
}

/** Metres before the camera that something new is first put. */
const AHEAD = 6
const RAD = Math.PI / 180
const rounded = (value: number) => Number(value.toFixed(7))
export function ahead({ lng, lat, bearing }: Pick<PhotoCamera, 'lng' | 'lat' | 'bearing'>, metres = AHEAD): LngLat {
  const [east, north] = [Math.sin(bearing * RAD), Math.cos(bearing * RAD)]
  return [rounded(lng + (east * metres) / (111320 * Math.cos(lat * RAD))), rounded(lat + (north * metres) / 110574)]
}

/** How far to look for a thing that the photo may show too, metres, and how close counts whatever the direction. */
const FAR = 40
const CLOSE = 6
/** Things of other photos that this one may show: near its camera and before it, the nearest first. */
export function nearbyThings(photo: LibraryPhoto, things: readonly Thing[], most = 5) {
  const { camera } = photo
  if (!camera) return []
  const { bearing, hfov } = sweepOf(camera)
  return things
    .flatMap((thing) => {
      if (thing.photos.includes(photo.id)) return []
      const points = (thing.line ?? (thing.at ? [thing.at] : [])).map(([lng, lat]) => ({ lng, lat }))
      const seen = points.flatMap((point) => {
        const metres = metresBetween(camera, point)
        const [east, north] = offset(camera, point)
        const turn = Math.abs((((Math.atan2(east, north) / RAD - bearing) % 360) + 540) % 360) - 180
        return metres < CLOSE || (metres < FAR && Math.abs(turn) < hfov / 2 + 15) ? [metres] : []
      })
      return seen.length ? [{ thing, metres: Math.min(...seen) }] : []
    })
    .sort((a, b) => a.metres - b.metres)
    .slice(0, most)
}

/** How near a spot something on the list is taken to belong to it, metres. */
const BESIDE = 4
/** What is on the list by a spot of the same floor, the nearest first. */
export function thingsBy(spot: Place & { floor?: PhotoLevel }, things: readonly Thing[], most = 5) {
  return things
    .flatMap((thing) => {
      if (thing.level && thing.level !== (spot.floor ?? 'outdoors')) return []
      const points = (thing.line ?? (thing.at ? [thing.at] : [])).map(([lng, lat]) => ({ lng, lat }))
      const metres = Math.min(...points.map((point) => metresBetween(spot, point)))
      return metres <= BESIDE ? [{ thing, metres }] : []
    })
    .sort((a, b) => a.metres - b.metres)
    .slice(0, most)
    .map(({ thing }) => thing)
}

export const thingName = ({ title, kind }: Thing) => title ?? kinds[kind]

/** Things to add and to fix are what is left to do. */
export const isToDo = ({ state }: Thing) => state !== 'on the map'
export interface ThingFilter {
  text: string
  kind: string
  /** A state, `todo` for all that is left to do, or nothing for every one. */
  state: string
}
export const toDo: ThingFilter = { text: '', kind: '', state: 'todo' }
export function filteredThings(things: readonly Thing[], { text, kind, state }: ThingFilter) {
  const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
  return things.filter((thing) => {
    if (kind && thing.kind !== kind) return false
    if (state === 'todo' ? !isToDo(thing) : state && thing.state !== state) return false
    const all = [thingName(thing), kinds[thing.kind], thing.notes, ...Object.values(thing.facts ?? {})]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => all.includes(term))
  })
}

/** Each thing as a line of the library's file. */
export const thingRow = ({ at, line, ...rest }: Thing) => ({
  ...rest,
  ...(at && { at: at.map(rounded) }),
  ...(line && { line: line.map((point) => point.map(rounded)) }),
})

/** The names of its photos' files, for whoever does not have this library. */
const photoNames = (photos: readonly LibraryPhoto[]) => {
  const names = new Map(photos.map(({ id, name }) => [id, name]))
  return (thing: Thing) => thing.photos.map((id) => names.get(id) ?? id)
}

const factWords = (facts: Thing['facts']) =>
  Object.entries(facts ?? {})
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')
/** A table with a row a thing. A line's place is its middle, and its points are in a column of their own. */
export function thingsTable(things: readonly Thing[], photos: readonly LibraryPhoto[]) {
  const names = photoNames(photos)
  const rows = things.map((thing) => {
    const place = pointOf(thing)
    return [
      thing.id,
      kinds[thing.kind],
      thingStates[thing.state],
      thing.title,
      thing.level && levelName(thing.level),
      place?.lng.toFixed(7),
      place?.lat.toFixed(7),
      thing.line && `LINESTRING(${thing.line.map((point) => point.map(rounded).join(' ')).join(', ')})`,
      factWords(thing.facts),
      thing.notes,
      names(thing).join(' '),
      thing.changed,
    ]
      .map(csvPlain)
      .join(',')
  })
  const titles = 'Id,Kind,State,What it is,Floor,Longitude,Latitude,Line,Facts,Notes,Photos,Changed'
  return '\uFEFF' + [titles, ...rows].join('\r\n') + '\r\n'
}

/** For a map editor. One with no place yet has no geometry, as GeoJSON allows. */
export function thingsGeoJson(things: readonly Thing[], photos: readonly LibraryPhoto[]) {
  const names = photoNames(photos)
  const features = things.map((thing) => {
    const { id, kind, state, title, at, line, level, facts, notes, changed } = thing
    return {
      type: 'Feature' as const,
      id,
      geometry: line
        ? { type: 'LineString' as const, coordinates: line.map((point) => point.map(rounded)) }
        : at
          ? { type: 'Point' as const, coordinates: at.map(rounded) }
          : null,
      // The facts first, so none of them can stand in for a thing's own words.
      properties: { ...facts, id, kind, state, title, level, notes, photos: names(thing).join(' '), changed },
    }
  })
  return JSON.stringify({ type: 'FeatureCollection', features })
}
