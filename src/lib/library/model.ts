/**
 * The personal library: routes, tracks, areas, waypoints and notes a person keeps, in folders and
 * ordered lists (docs/library-and-sharing.md). Pure and DOM-free: the web keeps it in IndexedDB,
 * PGMaps Field in SQLite, and both run this file (Hermes included).
 *
 * The local model carries what a server store would need later (ids, `updatedAt`, `revision`,
 * tombstones), so a sync adapter can be added without changing it. None of that ever goes in a
 * link or a shared file: a share is a copy (src/lib/share/envelope.ts).
 */

export const LIBRARY_KINDS = ['route', 'track', 'area', 'waypoint', 'note'] as const
export type LibraryKind = (typeof LIBRARY_KINDS)[number]

export const LIBRARY_KIND_LABELS: Record<LibraryKind, string> = {
  route: 'Route',
  track: 'Track',
  area: 'Area',
  waypoint: 'Waypoint',
  note: 'Note',
}

/** WGS84 longitude and latitude, rounded to `COORDINATE_DECIMALS`; a track may add metres above sea level. */
export type Position = [number, number] | [number, number, number]

export type LibraryGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'Polygon'; coordinates: Position[][] }

/** Where an item came from, shown with it and carried in a share. Never a local id. */
export interface LibrarySource {
  /** A name: "Outdoors planner", "GPX file", "Shared list". */
  name?: string
  /** Credit owed to the data's publisher, shown wherever the item is. */
  attribution?: string
  /** An http(s) page the item was taken from. */
  url?: string
}

/** Fields every local record has. A sync adapter merges by `id` and keeps both on a conflict. */
export interface LibraryRecordBase {
  id: string
  createdAt: string
  updatedAt: string
  /** Starts at 1 and goes up by one with every local change. */
  revision: number
  /** A tombstone: the record stays so a later sync can carry the deletion. */
  deleted?: boolean
}

export interface LibraryItem extends LibraryRecordBase {
  kind: LibraryKind
  title: string
  notes: string
  tags: string[]
  /** Only a note may have no place. */
  geometry: LibraryGeometry | null
  /** `#rrggbb`, or none for the kind's own colour. */
  colour?: string
  source?: LibrarySource
  trail?: TrailData
  folderId: string | null
  /** `contentHash(item)`: what a share is matched on (src/lib/library/hash.ts). */
  contentHash: string
  /**
   * The sender's hash when this item came from a share whose geometry was simplified to fit a
   * link, so a later full copy of the same item still matches it.
   */
  originHash?: string
  /** The journal: when the person was here, newest first (docs/library-and-sharing.md, **Journal**). */
  visits?: LibraryVisit[]
  stages?: StageStop[]
  relief?: string
  topo?: string
}

/** One time the person was at a place, in their own words. Kept on this device: no share or export has it. */
export interface Completion {
  metres: number
  seconds: number
  climb?: number
}
function readCompletion(value: unknown): Completion | undefined {
  const c = asRecord(value)
  const valid = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1e8
  if (c && valid(c.metres) && valid(c.seconds))
    return { metres: c.metres, seconds: c.seconds, ...(valid(c.climb) ? { climb: c.climb } : {}) }
}
export interface LibraryVisit {
  completion?: Completion
  at: string
  note: string
}

export interface LibraryFolder extends LibraryRecordBase {
  name: string
}

export interface LibraryList extends LibraryRecordBase {
  name: string
  description: string
  folderId: string | null
  /** Items in the person's order. An id may name an item deleted since; readers skip it. */
  itemIds: string[]
  /**
   * The list's random share id, made the first time it is shared or taken from the share it was
   * imported from. Importing a newer copy with the same id replaces this list.
   */
  shareId?: string
  /** The `updatedAt` the imported copy carried, to say whether a link is newer. */
  sharedUpdatedAt?: string
}

export interface LibraryRecords {
  items: LibraryItem[]
  folders: LibraryFolder[]
  lists: LibraryList[]
}

export const EMPTY_LIBRARY: LibraryRecords = { items: [], folders: [], lists: [] }

// --- Budgets -------------------------------------------------------------------------------------

/** 5 decimal places, about 1 m: the outdoors planner's precision (src/maps/outdoors/plan.ts). */
export const COORDINATE_DECIMALS = 5
export const MAX_TITLE_LENGTH = 120
export const MAX_NOTES_LENGTH = 2000
export const MAX_TAGS = 20
export const MAX_TAG_LENGTH = 40
/** Per line or ring kept on the device: a field note's limit (src/lib/fieldNotes/notebook.ts). */
export const MAX_VERTICES = 5000
export const MAX_RINGS = 20
/** Items one list, import or share may hold. */
export const MAX_LIST_ITEMS = 500
export const MAX_FOLDER_NAME_LENGTH = 80
/** Visits one item's journal keeps. */
export const MAX_VISITS = 500
const MAX_SOURCE_LENGTH = 200

// --- Ids -----------------------------------------------------------------------------------------

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * A random id for a local record or a share. Not a secret and not guessable-proof: a share id only
 * says "the same list". Pass a better random source where one exists (expo-crypto, crypto).
 */
export function randomId(length = 16, random: () => number = Math.random): string {
  let id = ''
  for (let i = 0; i < length; i++) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length) % ID_ALPHABET.length]
  return id
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
export const validRecordId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value)

// --- Normalising untrusted values ----------------------------------------------------------------

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value != null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export function roundCoordinate(value: number): number {
  const factor = 10 ** COORDINATE_DECIMALS
  // `+ 0` turns -0 into 0, so a hash never tells the two apart.
  return Math.round(value * factor) / factor + 0
}

/** Trimmed, NFC, without control characters, at most `max` characters. */
export function cleanText(value: unknown, max: number, multiline = false): string {
  if (typeof value !== 'string') return ''
  const stripped = value
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, ' ')
  const text = multiline ? stripped.replace(/\r\n?/g, '\n').trim() : stripped.replace(/\s+/g, ' ').trim()
  return text.slice(0, max)
}

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const tags: string[] = []
  for (const entry of value) {
    const tag = cleanText(entry, MAX_TAG_LENGTH).toLowerCase()
    if (tag && !tags.includes(tag)) tags.push(tag)
    if (tags.length >= MAX_TAGS) break
  }
  return tags
}

export const validColour = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

function cleanSource(value: unknown): LibrarySource | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const name = cleanText(record.name, MAX_SOURCE_LENGTH)
  const attribution = cleanText(record.attribution, MAX_SOURCE_LENGTH)
  const url = typeof record.url === 'string' && /^https?:\/\/[^\s]{1,500}$/.test(record.url) ? record.url : ''
  if (!name && !attribution && !url) return undefined
  return { ...(name ? { name } : {}), ...(attribution ? { attribution } : {}), ...(url ? { url } : {}) }
}

function position(entry: unknown, withElevation: boolean): Position | null {
  if (!Array.isArray(entry)) return null
  const [lng, lat, elevation] = entry
  if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) return null
  if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return null
  const x = roundCoordinate(lng)
  const y = roundCoordinate(lat)
  // Exact (0, 0) is the placeholder GPS and KML tools write for a missing fix.
  if (x === 0 && y === 0) return null
  if (withElevation && typeof elevation === 'number' && Number.isFinite(elevation) && Math.abs(elevation) < 12000)
    return [x, y, Math.round(elevation * 10) / 10]
  return [x, y]
}

/** Uniformly thin a vertex list so it never holds more than `max`, keeping both ends. */
export function downsample<T>(points: T[], max: number): T[] {
  if (points.length <= max) return points
  const step = (points.length - 1) / (max - 1)
  return Array.from({ length: max }, (_, index) => points[Math.round(index * step)])
}

function line(value: unknown, max: number, withElevation: boolean): Position[] {
  if (!Array.isArray(value)) return []
  const points: Position[] = []
  for (const entry of value) {
    const point = position(entry, withElevation)
    if (!point) continue
    const previous = points[points.length - 1]
    // Rounding can make neighbours equal; keep the line clean.
    if (previous && previous[0] === point[0] && previous[1] === point[1]) continue
    points.push(point)
  }
  return downsample(points, max)
}

function ring(value: unknown, max: number): Position[] | null {
  const points = line(value, max - 1, false)
  const last = points[points.length - 1]
  if (last && points[0][0] === last[0] && points[0][1] === last[1]) points.pop()
  if (points.length < 3) return null
  return [...points, points[0]]
}

export const KIND_GEOMETRY: Record<LibraryKind, LibraryGeometry['type'] | 'Point?'> = {
  waypoint: 'Point',
  note: 'Point?',
  route: 'LineString',
  track: 'LineString',
  area: 'Polygon',
}

/**
 * The geometry a kind takes, cleaned: rounded, without (0, 0) or repeated vertices, at most
 * `maxVertices` a line or ring, rings closed. `undefined` when the value cannot be one.
 */
export function normaliseGeometry(
  kind: LibraryKind,
  value: unknown,
  maxVertices = MAX_VERTICES,
): LibraryGeometry | null | undefined {
  const record = asRecord(value)
  if (!record) return kind === 'note' ? null : undefined
  const expected = KIND_GEOMETRY[kind]
  if (record.type === 'Point' && (expected === 'Point' || expected === 'Point?')) {
    const point = position(record.coordinates, false)
    return point ? { type: 'Point', coordinates: point } : kind === 'note' ? null : undefined
  }
  if (record.type === 'LineString' && expected === 'LineString') {
    const coordinates = line(record.coordinates, maxVertices, kind === 'track')
    return coordinates.length >= 2 ? { type: 'LineString', coordinates } : undefined
  }
  if (record.type === 'Polygon' && expected === 'Polygon') {
    const rings = (Array.isArray(record.coordinates) ? record.coordinates : [])
      .slice(0, MAX_RINGS)
      .map((entry) => ring(entry, maxVertices))
    // A polygon without its outer ring is not the same shape; holes alone are dropped.
    if (!rings[0]) return undefined
    return { type: 'Polygon', coordinates: rings.filter((r): r is Position[] => r != null) }
  }
  return kind === 'note' && record.type == null ? null : undefined
}

/** What a person (or an import) gives to make or change an item. */
export interface LibraryItemInput {
  kind: LibraryKind
  title?: string
  notes?: string
  tags?: readonly string[]
  geometry: unknown
  colour?: string
  source?: LibrarySource
  trail?: TrailData
}

/** The content of an item without its local bookkeeping, cleaned; `null` when it cannot be one. */
export interface LibraryContent {
  kind: LibraryKind
  title: string
  notes: string
  tags: string[]
  geometry: LibraryGeometry | null
  colour?: string
  source?: LibrarySource
  trail?: TrailData
}

export type TrailStop = [type: string, name: string, km: number | null, point: [number, number]]
export type TrailData = {
  oneWay?: string
  ref?: string
  area?: string
  stops?: TrailStop[]
  terrain?: { metres: number; gain: number; loss: number; profile: number[]; credit: string }
}
export type StageStop = { km: number; name: string; kind: 'camp' | 'water' }
export function readStages(value: unknown): StageStop[] {
  if (!Array.isArray(value)) return []
  return value
    .slice(0, 100)
    .flatMap((v): StageStop[] => {
      const s = asRecord(v)
      return s && (s.kind === 'water' || s.kind === 'camp') && typeof s.km === 'number' && s.km >= 0 && s.km < 100000
        ? [{ kind: s.kind, km: s.km, name: cleanText(s.name, 100) || s.kind }]
        : []
    })
    .sort((a, b) => a.km - b.km)
}

/** A route may be exported without some or all of its waypoints. */
export function exportedTrail(item: LibraryContent, items: readonly LibraryContent[]) {
  const data = item.trail
  if (!data?.stops) return data
  const keys = new Set(
    items.flatMap((p) => (p.geometry?.type === 'Point' ? [JSON.stringify([p.title, p.geometry.coordinates])] : [])),
  )
  return { ...data, stops: data.stops.filter(([, name, , point]) => keys.has(JSON.stringify([name, point]))) }
}

export function readTrail(value: unknown): TrailData | undefined {
  const r = asRecord(value)
  if (!r) return
  const data: TrailData = {}
  const oneWay = cleanText(r.oneWay, 180)
  if (oneWay) data.oneWay = oneWay
  if (typeof r.ref === 'string' && /^[a-z0-9-]{1,180}\/[\w.-]{1,250}$/.test(r.ref)) data.ref = r.ref
  if (r.area) data.area = cleanText(r.area, 120)
  if (Array.isArray(r.stops))
    data.stops = r.stops.slice(0, 100).flatMap((s): TrailStop[] => {
      if (!Array.isArray(s)) return []
      const [type, name, km, pt] = s
      const p = position(pt, false)
      return p && (km === null || (typeof km === 'number' && km >= 0 && km <= 100000))
        ? [[cleanText(type, 40), cleanText(name, MAX_TITLE_LENGTH), km, [p[0], p[1]]]]
        : []
    })
  const t = asRecord(r.terrain)
  if (t) {
    const { metres, gain, loss, profile } = t
    const ok = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1e7
    if (
      ok(metres) &&
      metres > 0 &&
      ok(gain) &&
      ok(loss) &&
      Array.isArray(profile) &&
      profile.length >= 2 &&
      profile.length <= 512 &&
      profile.every((z) => typeof z === 'number' && Math.abs(z) < 12000)
    )
      data.terrain = { metres, gain, loss, profile, credit: cleanText(t.credit, 500) }
  }
  return Object.keys(data).length ? data : undefined
}

export function normaliseContent(value: unknown, maxVertices = MAX_VERTICES): LibraryContent | null {
  const record = asRecord(value)
  if (!record || !LIBRARY_KINDS.includes(record.kind as LibraryKind)) return null
  const kind = record.kind as LibraryKind
  const geometry = normaliseGeometry(kind, record.geometry, maxVertices)
  if (geometry === undefined) return null
  const source = cleanSource(record.source)
  const trail = kind === 'route' ? readTrail(record.trail) : undefined
  return {
    kind,
    title: cleanText(record.title, MAX_TITLE_LENGTH),
    notes: cleanText(record.notes, MAX_NOTES_LENGTH, true),
    tags: cleanTags(record.tags),
    geometry,
    ...(validColour(record.colour) ? { colour: record.colour.toLowerCase() } : {}),
    ...(source ? { source } : {}),
    ...(trail ? { trail } : {}),
  }
}

const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/
export const validTime = (value: unknown): value is string =>
  typeof value === 'string' && ISO_TIME.test(value) && Number.isFinite(Date.parse(value))

function recordBase(record: Record<string, unknown>): LibraryRecordBase | null {
  if (!validRecordId(record.id) || !validTime(record.createdAt) || !validTime(record.updatedAt)) return null
  const revision = typeof record.revision === 'number' && Number.isInteger(record.revision) ? record.revision : 0
  if (revision < 1) return null
  return {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    revision,
    ...(record.deleted === true ? { deleted: true } : {}),
  }
}

/** A journal, checked: newest first, one entry a moment. */
export function readVisits(value: unknown): LibraryVisit[] {
  const visits = new Map<string, LibraryVisit>()
  for (const entry of Array.isArray(value) ? value : []) {
    const visit = asRecord(entry)
    if (visit && validTime(visit.at) && !visits.has(visit.at)) {
      const completion = readCompletion(visit.completion)
      visits.set(visit.at, {
        at: visit.at,
        note: cleanText(visit.note, MAX_NOTES_LENGTH, true),
        ...(completion ? { completion } : {}),
      })
    }
  }
  return [...visits.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, MAX_VISITS)
}

const optionalId = (value: unknown) => (validRecordId(value) ? value : null)

/** A stored item read back (a database row, a backup): checked, never trusted. */
export function readItem(value: unknown, hash: (content: LibraryContent) => string): LibraryItem | null {
  const record = asRecord(value)
  const base = record && recordBase(record)
  const content = record && normaliseContent(record)
  if (!record || !base || !content) return null
  const originHash = typeof record.originHash === 'string' && /^[0-9a-f]{16}$/.test(record.originHash)
  const visits = readVisits(record.visits)
  const stages = readStages(record.stages)
  return {
    ...base,
    ...content,
    folderId: optionalId(record.folderId),
    contentHash: hash(content),
    ...(originHash ? { originHash: record.originHash as string } : {}),
    ...(visits.length ? { visits } : {}),
    ...(stages.length ? { stages } : {}),
    ...(typeof record.topo === 'string' && record.topo.length > 0 && record.topo.length <= 1200000
      ? { topo: record.topo }
      : {}),
    ...(typeof record.relief === 'string' && record.relief.length < 64000 ? { relief: record.relief } : {}),
  }
}

export function readFolder(value: unknown): LibraryFolder | null {
  const record = asRecord(value)
  const base = record && recordBase(record)
  if (!record || !base) return null
  return { ...base, name: cleanText(record.name, MAX_FOLDER_NAME_LENGTH) || 'Folder' }
}

export function readList(value: unknown): LibraryList | null {
  const record = asRecord(value)
  const base = record && recordBase(record)
  if (!record || !base) return null
  const itemIds = (Array.isArray(record.itemIds) ? record.itemIds : []).filter(validRecordId).slice(0, MAX_LIST_ITEMS)
  return {
    ...base,
    name: cleanText(record.name, MAX_TITLE_LENGTH) || 'List',
    description: cleanText(record.description, MAX_NOTES_LENGTH, true),
    folderId: optionalId(record.folderId),
    itemIds: [...new Set(itemIds)],
    ...(validRecordId(record.shareId) ? { shareId: record.shareId } : {}),
    ...(validTime(record.sharedUpdatedAt) ? { sharedUpdatedAt: record.sharedUpdatedAt } : {}),
  }
}

/** The name an item shows: its title, or its kind. */
export function itemLabel(item: Pick<LibraryItem, 'title' | 'kind'>): string {
  return item.title || LIBRARY_KIND_LABELS[item.kind]
}

/** "Visited 3 times, last 2 July 2026", in the device's own date format. */
export function visitSummary(visits: readonly LibraryVisit[]): string {
  if (!visits.length) return ''
  const last = new Date(visits[0].at).toLocaleDateString()
  return visits.length === 1 ? 'Visited ' + last : 'Visited ' + visits.length + ' times, last ' + last
}

/** A list's items in its order, without tombstones or ids that name nothing. */
export function listItems(list: LibraryList, items: readonly LibraryItem[]): LibraryItem[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  return list.itemIds.map((id) => byId.get(id)).filter((item): item is LibraryItem => !!item && !item.deleted)
}
