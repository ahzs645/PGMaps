/**
 * British Columbia's historic air photo frames, as the province's catalogue records them
 * (`WHSE_IMAGERY_AND_BASE_MAPS.AIMG_PHOTO_CENTROIDS_SP`, BC Data Catalogue "Airphoto Centroids"):
 * one point a frame, where the camera was, with the frame's date, scale, film roll and number, and
 * links to its thumbnail and flight log. The catalogue's licence is "Access Only", so records are
 * read live from DataBC and never stored in the repository or a project file beyond the reviewer's
 * own sighting (a frame's tag, date and scale).
 *
 * The field names and their pitfalls (`SCALE`, not `PHOTO_SCALE`, which is all null; a digital
 * frame's `SCALE` is a derived nominal figure, never its true scale) are from the fly R package's
 * documentation (MIT, New Graph Environment Ltd.; `NOTICE-FLY.md`).
 *
 * DOM- and network-free.
 */

/** The catalogue's recording media sized from a 9-inch film negative (fly#89 measured the infrared stocks). */
export const FILM_MEDIA = ['Film - BW', 'Film - Colour', 'Film - BW IR', 'Film - Colour IR'] as const

export interface AirphotoFrame {
  /** The catalogue's `AIRP_ID`: stable, and the id the stac-airphoto-bc catalogue keys its items by. */
  id: number
  /** `PHOTO_TAG`, as printed on the film: `bc5291_072`. */
  tag: string
  /** YYYY-MM-DD. */
  date: string
  year: number
  /** `1:31680` as the catalogue prints it. */
  scale: string
  /** The scale's denominator, or null where the catalogue's string does not read. */
  scaleNumber: number | null
  media: string
  roll: string
  frame: number | null
  /** Millimetres. */
  focalLengthMm: number | null
  /** Metres above sea level, as catalogued. */
  flyingHeightM: number | null
  /** Ground sample distance of a digital frame, centimetres. */
  gsdCm: number | null
  thumbnailUrl: string | null
  flightLogUrl: string | null
  cameraCalibrationUrl: string | null
  /** Where the camera was, WGS84. */
  lon: number
  lat: number
}

/** The catalogue's fields the reader asks for; nothing else is requested. */
export const CENTROID_FIELDS = [
  'AIRP_ID',
  'PHOTO_TAG',
  'PHOTO_DATE',
  'PHOTO_YEAR',
  'SCALE',
  'MEDIA',
  'FILM_ROLL',
  'FRAME_NUMBER',
  'FOCAL_LENGTH',
  'FLYING_HEIGHT',
  'GROUND_SAMPLE_DISTANCE',
  'THUMBNAIL_IMAGE_URL',
  'FLIGHT_LOG_URL',
  'CAMERA_CALIBRATION_URL',
  'SHAPE',
] as const

/** `"1:12000"` to 12000; null for anything else. */
export function scaleNumber(scale: unknown): number | null {
  if (typeof scale !== 'string') return null
  const m = /^\s*1\s*:\s*([0-9][0-9,]*)\s*$/.exec(scale)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
/** Only the province's own https hosts are kept as links. */
const link = (v: unknown): string | null => {
  const s = text(v)
  return s && /^https:\/\/[a-z0-9.-]+\.gov\.bc\.ca\//i.test(s) ? s : null
}

/** A catalogue record as a frame; null when it has no position, id or date. */
export function parseCentroid(feature: unknown): AirphotoFrame | null {
  if (!feature || typeof feature !== 'object') return null
  const f = feature as { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown } }
  const p = f.properties ?? {}
  const coords = f.geometry?.type === 'Point' ? (f.geometry.coordinates as unknown[]) : null
  const lon = num(coords?.[0])
  const lat = num(coords?.[1])
  const id = num(p.AIRP_ID)
  const rawDate = text(p.PHOTO_DATE)
  const date = rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : null
  if (lon === null || lat === null || id === null || !date) return null
  if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null
  const scale = text(p.SCALE) ?? ''
  return {
    id,
    tag: text(p.PHOTO_TAG) ?? String(id),
    date,
    year: num(p.PHOTO_YEAR) ?? Number(date.slice(0, 4)),
    scale,
    scaleNumber: scaleNumber(scale),
    media: text(p.MEDIA) ?? '',
    roll: text(p.FILM_ROLL) ?? '',
    frame: num(p.FRAME_NUMBER),
    focalLengthMm: num(p.FOCAL_LENGTH),
    flyingHeightM: num(p.FLYING_HEIGHT),
    gsdCm: num(p.GROUND_SAMPLE_DISTANCE),
    thumbnailUrl: link(p.THUMBNAIL_IMAGE_URL),
    flightLogUrl: link(p.FLIGHT_LOG_URL),
    cameraCalibrationUrl: text(p.CAMERA_CALIBRATION_URL),
    lon,
    lat,
  }
}

/** Every record that reads, each id once. */
export function parseCentroids(features: unknown): AirphotoFrame[] {
  if (!Array.isArray(features)) return []
  const seen = new Set<number>()
  const out: AirphotoFrame[] = []
  for (const f of features) {
    const frame = parseCentroid(f)
    if (!frame || seen.has(frame.id)) continue
    seen.add(frame.id)
    out.push(frame)
  }
  return out
}

export const isFilm = (frame: Pick<AirphotoFrame, 'media'>) => (FILM_MEDIA as readonly string[]).includes(frame.media)
