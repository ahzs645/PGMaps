/** Offline exchange. Only explicit, portable properties cross the file boundary.
 * Coordinates are WGS84. Ink is relative to the oriented photo, never the screen. */
import { validCapture, type Capture, validAlignment, type Alignment } from './alignment'
import { validColor, validInk, maxPhotos, type Ink, type Attachment } from './markup'
import { formError, type Submission } from './forms'
import { geometryError } from './geometry'
export { maxSamples, maxStrokes, type Ink } from './markup'
import { sketchStats, type LngLat } from '@/lib/geo/mapSketch'

export const categories = [
  'Access',
  'Crossing',
  'Drainage',
  'Vegetation',
  'Wildlife',
  'Water',
  'Hazard',
  'Other',
] as const
export type Category = (typeof categories)[number]
export type Details<K extends 'photo' | 'image' = 'photo'> = {
  title?: string
  category?: Category
  caption?: string
  capture?: Capture
  alignment?: Alignment
  ink?: Ink
  morePhotos?: Attachment<K>[]
  color?: string
  arrow?: boolean
  sketch?: boolean
  submission?: Submission
}
export type TrackFix = { time?: string; accuracyM?: number; elevationM?: number }
export function validFixes(n: { kind: string; points: LngLat[]; fixes?: TrackFix[] }) {
  return (
    n.fixes === undefined ||
    (n.kind === 'track' &&
      Array.isArray(n.fixes) &&
      n.fixes.length === n.points.length &&
      n.fixes.every(
        (f) =>
          !!f &&
          typeof f === 'object' &&
          !Array.isArray(f) &&
          Object.keys(f).every((k) => ['time', 'accuracyM', 'elevationM'].includes(k)) &&
          (f.time === undefined ||
            (typeof f.time === 'string' &&
              /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(f.time) &&
              Number.isFinite(Date.parse(f.time)))) &&
          (f.accuracyM === undefined || (Number.isFinite(f.accuracyM) && f.accuracyM >= 0)) &&
          (f.elevationM === undefined || Number.isFinite(f.elevationM)),
      ))
  )
}
export type FieldNote = Details<'image'> & {
  id: string
  at: string
  kind: 'point' | 'line' | 'polygon' | 'track'
  points: LngLat[]
  note: string
  source?: 'gps' | 'map'
  accuracyM?: number
  fixes?: TrackFix[]
  image?: string
}
export const maxImage = 6 * 1024 * 1024
export const maxFile = 32 * 1024 * 1024
export const largeFile = 'Field notes must fit in 32 MB. Share fewer items at a time.'
export const imageHint = 'Choose a JPEG, PNG or WebP photo up to 6 MB.'
export const maxPoints = 5000
// Bound the number of full image decodes on map surfaces. All geometries stay selectable.
export const previewLimit = 12
const legacyFormat = 'pgmaps-field-notes/v1'
const extendedFormat = 'pgmaps-field-notes/v2'
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/
export const validId = (v: unknown): v is string => typeof v === 'string' && idPattern.test(v)
const short = (v: unknown, n: number) => typeof v === 'string' && v.length <= n
const pair = (p: unknown): p is LngLat => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
export const validLocation = (p: unknown): p is LngLat => pair(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) < 85
export function validDetails(d: Details | Details<'image'>, photo: boolean, portable = false) {
  return (
    (d.title === undefined || short(d.title, 120)) &&
    (d.category === undefined || categories.includes(d.category)) &&
    (d.color === undefined || validColor(d.color)) &&
    (d.arrow === undefined || typeof d.arrow === 'boolean') &&
    !formError(d.submission) &&
    (d.caption === undefined || (photo && short(d.caption, 1000))) &&
    (d.capture === undefined || (photo && validCapture(d.capture))) &&
    (d.alignment === undefined || (photo && validAlignment(d.alignment))) &&
    (d.ink === undefined || (photo && validInk(d.ink))) &&
    (d.morePhotos === undefined ||
      (photo &&
        Array.isArray(d.morePhotos) &&
        d.morePhotos.length < maxPhotos &&
        d.morePhotos.every(
          (a) =>
            a &&
            Object.keys(a).every(
              (k) =>
                k === 'capture' ||
                k === 'alignment' ||
                k === 'caption' ||
                k === 'ink' ||
                k === (portable ? 'image' : 'photo'),
            ) &&
            (a.caption === undefined || short(a.caption, 1000)) &&
            (a.capture === undefined || validCapture(a.capture)) &&
            (a.alignment === undefined || validAlignment(a.alignment)) &&
            (a.ink === undefined || validInk(a.ink)) &&
            (portable
              ? 'image' in a && typeof a.image === 'string'
              : 'photo' in a &&
                typeof a.photo === 'string' &&
                /^[a-zA-Z0-9_-]{1,100}\.(jpe?g|png|webp)$/i.test(a.photo)),
        )))
  )
}
export function validGeometry({ kind, points }: Pick<FieldNote, 'kind' | 'points'>) {
  if (!Array.isArray(points) || points.length > maxPoints || !points.every(validLocation)) return false
  if (kind === 'point') return points.length === 1
  if (kind !== 'line' && kind !== 'track' && kind !== 'polygon') return false
  const stats = sketchStats(kind === 'polygon' ? 'polygon' : 'line', points, true)
  return !!stats && (kind === 'polygon' ? stats.area > 0 : stats.length > 0)
}

export function photoData(base64: string) {
  const type = base64.startsWith('/9j/')
    ? 'jpeg'
    : base64.startsWith('iVBORw0KGgo')
      ? 'png'
      : base64.startsWith('UklGR') && base64.slice(12, 16) === 'RUJQ'
        ? 'webp'
        : null
  if (
    !type ||
    base64.length < 20 ||
    base64.length > (maxImage * 4) / 3 ||
    base64.length % 4 ||
    !/^[A-Za-z0-9+/]+=*$/.test(base64) ||
    base64.endsWith('===')
  )
    throw Error(imageHint)
  return 'data:image/' + type + ';base64,' + base64
}
export function imageBody(image: string) {
  if (typeof image !== 'string') throw Error(imageHint)
  const body = image.slice(image.indexOf(',') + 1)
  if (photoData(body) !== image) throw Error(imageHint)
  return body
}

function check(n: FieldNote, seen: Set<string>) {
  if (
    !validId(n.id) ||
    seen.has(n.id) ||
    !short(n.at, 40) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(n.at) ||
    !Number.isFinite(Date.parse(n.at)) ||
    !short(n.note, 2000) ||
    !validDetails(n, n.image !== undefined, true) ||
    (n.sketch !== undefined && (n.sketch !== true || n.kind !== 'line' || n.arrow)) ||
    (n.arrow && n.kind !== 'line') ||
    !validGeometry(n) ||
    !validFixes(n) ||
    (n.source !== undefined && (n.kind !== 'point' || (n.source !== 'gps' && n.source !== 'map'))) ||
    (n.accuracyM !== undefined && (n.source !== 'gps' || !Number.isFinite(n.accuracyM) || n.accuracyM < 0))
  )
    throw Error('Invalid or duplicate field note at item ' + (seen.size + 1) + '.')
  const error = geometryError(n)
  if (error) throw Error(error)
  if (n.image !== undefined) imageBody(n.image)
  for (const p of n.morePhotos ?? []) imageBody(p.image)
  seen.add(n.id)
}
function fields(n: FieldNote) {
  const {
    at,
    kind,
    title,
    category,
    note,
    source,
    accuracyM,
    caption,
    capture,
    alignment,
    ink,
    image,
    morePhotos,
    fixes,
    color,
    arrow,
    sketch,
    submission,
  } = n
  return {
    at,
    kind,
    title,
    category,
    note,
    source,
    accuracyM,
    caption,
    capture,
    alignment,
    ink,
    image,
    morePhotos,
    fixes,
    color,
    arrow,
    sketch,
    submission,
  }
}
export function serializeNotes(notes: FieldNote[]) {
  const seen = new Set<string>()
  if (!notes.length || notes.length > 2000) throw Error('Share between 1 and 2,000 items.')
  let total = 0
  const features = notes.map((n) => {
    total += (n.image?.length ?? 0) + (n.morePhotos?.reduce((sum, p) => sum + p.image.length, 0) ?? 0)
    if (total > maxFile) throw Error(largeFile)
    check(n, seen)
    const { points, kind } = n
    const geometry =
      kind === 'point'
        ? { type: 'Point', coordinates: points[0] }
        : kind === 'polygon'
          ? { type: 'Polygon', coordinates: [[...points, points[0]]] }
          : { type: 'LineString', coordinates: points }
    return { type: 'Feature', id: n.id, properties: fields(n), geometry }
  })
  // Refuse to let a v1 editor silently drop new metadata on a return trip.
  const extended = notes.some(
    (n) =>
      n.capture ||
      n.alignment ||
      n.submission ||
      n.morePhotos?.length ||
      n.fixes ||
      n.color ||
      n.arrow ||
      n.sketch ||
      n.ink?.some((m) => !Array.isArray(m)),
  )
  const result = JSON.stringify({
    type: 'FeatureCollection',
    pgmaps: extended ? extendedFormat : legacyFormat,
    features,
  })
  // Count non-ASCII text as UTF-8 without depending on TextEncoder in Hermes.
  if (
    result.length > maxFile ||
    result.replace(/[\u0080-\u{10ffff}]+/gu, (s) => encodeURIComponent(s).replace(/%../g, 'x')).length > maxFile
  )
    throw Error(largeFile)
  return result
}
export function readNotes(text: string): FieldNote[] {
  if (text.length > maxFile) throw Error(largeFile)
  const root = JSON.parse(text)
  if (
    (root?.pgmaps !== legacyFormat && root?.pgmaps !== extendedFormat) ||
    root.type !== 'FeatureCollection' ||
    !Array.isArray(root.features) ||
    !root.features.length ||
    root.features.length > 2000
  )
    throw Error('Open a PGMaps Field notes GeoJSON file with 1–2,000 items.')
  const seen = new Set<string>()
  return root.features.map((f: GeoJSON.Feature) => {
    const p = f?.properties as FieldNote
    const g = f?.geometry
    if (f?.type !== 'Feature' || !p || !g || typeof f.id !== 'string')
      throw Error('Missing field note properties or geometry.')
    let points
    if (p.kind === 'polygon' && g.type === 'Polygon' && g.coordinates?.length === 1) {
      const ring = g.coordinates[0]
      const first = ring?.[0],
        last = Array.isArray(ring) ? ring[ring.length - 1] : null
      if (!pair(first) || !pair(last) || first[0] !== last[0] || first[1] !== last[1])
        throw Error('The polygon must have one closed ring.')
      points = ring.slice(0, -1)
    } else if (p.kind === 'point' && g.type === 'Point') points = [g.coordinates]
    else if ((p.kind === 'line' || p.kind === 'track') && g.type === 'LineString') points = g.coordinates
    else throw Error('Geometry does not match the field note.')
    const n = { ...fields(p), id: f.id, points: points as LngLat[] }
    check(n, seen)
    return n
  })
}
/** Return two corners for fitting a whole file without spreading thousands of vertices as arguments. */
export function noteBounds(notes: Pick<FieldNote, 'points'>[]): [number, number, number, number] {
  let west = 180,
    east = -180,
    south = 90,
    north = -90
  for (const n of notes)
    for (const [x, y] of n.points) {
      west = Math.min(west, x)
      east = Math.max(east, x)
      south = Math.min(south, y)
      north = Math.max(north, y)
    }
  if (west > east) throw Error('No locations to show.')
  return [west, south, east, north]
}
export function mergeNotes(current: FieldNote[], incoming: FieldNote[]) {
  const ids = new Set(incoming.map((n) => n.id))
  return [...incoming, ...current.filter((n) => !ids.has(n.id))]
}
