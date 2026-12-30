import { haversineKm } from '@/lib/geo'
import { shiftOf, type LensShift } from './photoPose'
/**
 * A camera matched outside the page, by the photo-matching bench (`scripts/forestry/photo-matching/`), read from its
 * case file so the road view can stand exactly there: position, absolute altitude, heading, pitch, roll and lens.
 *
 * The bench fits heading, pitch and roll to the photo's skyline (a phone's recorded heading is often far out from an
 * aircraft) and can refine the position against mapped features. Its altitude is above sea level, on the same
 * Terrarium terrain the road view stands on. The case file also carries how the camera was found and its held-out
 * accuracy, which the panel shows beside it.
 *
 * Free of DOM and network access: the file's text is passed in.
 */

export type MatchedCamera = {
  lng: number
  lat: number
  /** Metres above sea level. */
  altitudeMeters: number
  /** Degrees clockwise from true north. */
  bearing: number
  /** Degrees above the horizon. */
  pitch: number
  /** Degrees; positive raises the photo's right side. */
  roll: number
  /** Degrees across the photo's width. */
  hfov: number
  /** Optional PhotoPose radial terms on the focal-length-normalised image plane. */
  k1?: number
  k2?: number
  /** How far the lens looks off the picture's middle, where it was cropped or straightened: see `LensShift`. */
  shiftX?: number
  shiftY?: number
  /** How the bench found it, as it recorded it ("skyline", "solve (skyline + controls; held hfov)"). */
  method: string
  /** Whether the bench marked the camera as trustworthy; null when the file does not say. */
  trusted: boolean | null
  /** Held-out error of each control group, metres across the view at its distance. */
  heldOut: Array<{ name: string; metres: number }>
  /** Relative transfer error at 1,050 px in the bench, when the correspondence fit measured it. */
  overlapP90Px?: number
  /** The photo file the case was made for, by name only. */
  photoName: string | null
}

/** Picture widths. A crop that leaves the lens looking farther out than this keeps almost nothing of the photo. */
export const MOST_SHIFT = 1

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** Rectilinear cameras keep the original case format. A missing term means zero. */
function radialTerms(k1: unknown = 0, k2: unknown = 0) {
  if (!finite(k1) || !finite(k2)) throw Error('The camera’s radial lens coefficients must be finite numbers.')
  return k1 === 0 && k2 === 0 ? {} : { k1, k2 }
}

/**
 * Reads a bench case file (or a bare `{ lng, lat, alt, bearing, pitch, roll, hfov }` camera). Throws with a reason a
 * reviewer can act on when the text is not one.
 */
export function parseMatchedCamera(text: string): MatchedCamera {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw Error('This is not a photo-matching case file (it is not JSON).')
  }
  const root = record(parsed)
  if (!root) throw Error('This is not a photo-matching case file.')
  const pose = record(root.pose) ?? (finite(root.lng) && finite(root.bearing) ? root : null)
  if (!pose) throw Error('This case file has no camera yet: run the bench’s orient.ts (or match.ts) on it first.')
  const { lng, lat, alt, bearing, pitch, roll, hfov } = pose
  if (!finite(lng) || !finite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    throw Error('The camera’s position is missing or out of range.')
  if (!finite(alt) || alt < -500 || alt > 9000) throw Error('The camera’s altitude is missing or out of range.')
  if (!finite(bearing) || !finite(pitch) || !finite(roll) || Math.abs(pitch) > 90 || Math.abs(roll) > 90)
    throw Error('The camera’s heading, pitch or roll is missing or out of range.')
  if (!finite(hfov) || hfov < 3 || hfov > 150) throw Error('The camera’s field of view is missing or out of range.')
  const shift = (key: 'shiftX' | 'shiftY') => {
    const share = pose[key] ?? 0
    if (!finite(share) || Math.abs(share) > MOST_SHIFT) throw Error('The camera’s lens shift is out of range.')
    return share
  }

  const results = record(root.results)
  const orientation = record(results?.orientation)
  const solve = record(results?.solve)
  const overlap = record(results?.overlap)
  const transfer = overlap?.model === 'fixed' || overlap?.model === 'adjusted' ? record(overlap[overlap.model]) : null
  const overlapP90Px =
    pose.source === 'photo-overlap' && finite(transfer?.p90Px) && transfer.p90Px >= 0 ? transfer.p90Px : undefined
  const groups = Array.isArray(solve?.groups) ? solve.groups : []
  const heldOut = groups.flatMap((group) => {
    const g = record(group)
    if (!g || typeof g.name !== 'string' || !finite(g.heldOut) || !finite(g.mPerPx)) return []
    return [{ name: g.name.slice(0, 80), metres: g.heldOut * g.mPerPx }]
  })
  const photo = typeof root.photo === 'string' ? root.photo.split(/[\\/]/).pop() || null : null
  return {
    lng,
    lat,
    altitudeMeters: alt,
    bearing: ((bearing % 360) + 360) % 360,
    pitch,
    roll,
    hfov,
    ...radialTerms(pose.k1, pose.k2),
    ...shiftOf({ shiftX: shift('shiftX'), shiftY: shift('shiftY') }),
    method: typeof pose.source === 'string' ? pose.source.slice(0, 120) : 'not stated',
    trusted:
      pose.source === 'photo-overlap' || pose.source === 'review-candidate'
        ? false
        : typeof orientation?.trustworthy === 'boolean'
          ? orientation.trustworthy
          : null,
    heldOut,
    ...(overlapP90Px != null ? { overlapP90Px } : {}),
    photoName: photo ? photo.slice(0, 200) : null,
  }
}

/** Metres between two lon/lat points (haversine). */
const metresBetween = (a: { lng: number; lat: number }, b: { lng: number; lat: number }) =>
  haversineKm(a.lat, a.lng, b.lat, b.lng) * 1000

/** A matched camera moves tens of metres from a phone's GPS fix; past this it is likely another photo's. */
export const MATCHED_CAMERA_MAX_SHIFT_METERS = 300

/** A file's name without its ending: a photo keeps it when it is saved in another format. */
export const stemOf = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase()

export function matchedCameraNamesPhoto(camera: MatchedCamera, name: string): boolean {
  return camera.photoName !== null && stemOf(camera.photoName) === stemOf(name)
}

/** What the reviewer should know before trusting a matched camera on this photo; empty when nothing stands out. */
export function matchedCameraChecks(
  camera: MatchedCamera,
  photo: { name: string; gpsPosition: { lng: number; lat: number } | null },
): string[] {
  const out: string[] = []
  if (camera.photoName && !matchedCameraNamesPhoto(camera, photo.name))
    out.push(`This camera was matched for ${camera.photoName}, not ${photo.name}.`)
  if (photo.gpsPosition) {
    const shift = metresBetween(camera, photo.gpsPosition)
    if (shift > MATCHED_CAMERA_MAX_SHIFT_METERS)
      out.push(
        `The camera stands ${Math.round(shift)} m from this photo’s GPS position; a matched camera usually moves tens of metres.`,
      )
  }
  if (camera.method === 'photo-overlap')
    out.push('This camera came from an overlapping photo. Check independent landmarks before accepting it.')
  else if (camera.method === 'review-candidate')
    out.push('This is a starting camera from photo review. Compare landmarks before accepting it.')
  else if (camera.trusted === false)
    out.push('The bench did not trust this camera’s skyline fit (too few columns, or another heading fits as well).')
  return out
}

// Keep each estimate in the bench's case format so either kind of scene
// can read an individual camera. Never serialise the original photo or EXIF.
type SavedView = {
  name: string
  pose: Pick<
    MatchedCamera,
    'lng' | 'lat' | 'altitudeMeters' | 'bearing' | 'pitch' | 'roll' | 'hfov' | 'k1' | 'k2' | keyof LensShift
  >
}
export function cameraCase({ name, pose }: SavedView) {
  const { lng, lat, altitudeMeters: alt, bearing, pitch, roll, hfov } = pose
  return {
    photo: name,
    pose: {
      lng,
      lat,
      alt,
      bearing,
      pitch,
      roll,
      hfov,
      ...shiftOf(pose),
      ...radialTerms(pose.k1, pose.k2),
      source: 'review-candidate',
    },
  }
}

export function cameraFile(views: SavedView[]) {
  const cases = views.map(cameraCase)
  return JSON.stringify(cases.length === 1 ? cases[0] : { format: 'pgmaps-photo-cameras-v1', cases }, null, 2)
}

/** A photo library's file: more than cameras, and its cameras read like any other file's. */
export const PHOTO_LIBRARY_FORMAT = 'pgmaps-photo-library-v1'

export function readCameraFile(text: string) {
  const parsed: unknown = JSON.parse(text)
  const root = record(parsed)
  if (root?.format === PHOTO_LIBRARY_FORMAT) {
    const placed = Array.isArray(root.photos) ? root.photos.filter((photo) => record(photo)?.pose) : []
    if (!placed.length) throw Error('No saved cameras in this file.')
    return placed.map((value) => parseMatchedCamera(JSON.stringify(value)))
  }
  if (root?.format !== 'pgmaps-photo-cameras-v1') return [parseMatchedCamera(text)]
  if (!Array.isArray(root.cases) || !root.cases.length) throw Error('No saved cameras in this file.')
  return root.cases.map((value) => parseMatchedCamera(JSON.stringify(value)))
}
