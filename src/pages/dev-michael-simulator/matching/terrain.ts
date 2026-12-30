/**
 * Film views use the same pinhole projection, terrain hit buffer and full-circle
 * skyline checks as Visual Quality. No GPS, imagery service or browser APIs are
 * needed. The caller supplies the trip's USGS grid once and each still
 * only when asking for a heading search.
 */
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import type { PointPairs } from '@/lib/photoMatching/pointPairs'
import { fitLandmarks, type LandmarkFit } from './landmarks'
import {
  believableSkyline,
  MIN_SKYLINE_COLUMNS,
  readPhotoSkyline,
  SKYLINE_READERS,
  terrainLinesAt,
  terrainProfile,
  type Pixels,
  type ProfilePoint,
} from '@/lib/photoMatching/skylineFit'
import { hasLocationRelief, searchByOneReader } from '@/lib/photoMatching/photoLocationSearch'
import { renderModelView, type ImagerySampler } from '@/lib/photoMatching/photoViews'
import { terrainNormal } from '@/lib/forestry/terrain/terrainNormal'
import {
  frameHalfDiagonal,
  HORIZON_STEP,
  horizonSlice,
  searchOrientation,
  type WideSearchResult,
} from '@/lib/photoMatching/wideOrientation'
import { east, north, south, spacingAt, terrainElevation, west } from './terrainElevation'

type Trace = Array<{ x: number; y: number } | null>
export type TerrainRequest =
  | { kind: 'grid'; data: Uint8ClampedArray; fine?: Uint16Array }
  | { kind: 'view'; id: number; pose: PhotoPose }
  | { kind: 'search'; id: number; pose: PhotoPose; pixels: Pixels }
  | { kind: 'landmarks'; id: number; pose: PhotoPose; points: PointPairs; refine: boolean }
export type TerrainResponse =
  | { kind: 'view'; id: number; model: Pixels; ridge: Trace }
  | { kind: 'search'; id: number; best: WideSearchResult | null; line: Trace; reason?: string; candidate?: Pixels }
  | { kind: 'landmarks'; id: number; fit: LandmarkFit; candidate?: Pixels }
  | { kind: 'error'; id: number; message: string }

const rangeMetres = 75000
const inBounds = (lng: number, lat: number) => lng >= west && lng <= east && lat >= south && lat <= north

/** Synthetic relief shaded from the northwest, like the route map. Bare
 * slopes only. Distance haze and the sky come from renderModelView. */
type ReliefGrid = ElevationSource & { detailed: boolean }
function relief(source: ReliefGrid): ImagerySampler {
  return (lng, lat) => {
    const [x, y, z] = terrainNormal(source, lng, lat, source.detailed ? spacingAt(lng, lat) : 375)
    const slope = Number.isFinite(z) ? Math.max(-62, Math.min(76, 180 * (y - x) + 120 * (z - 1))) : 0
    const high = Math.max(0, Math.min(1, (source.elevationAt(lng, lat) - 1100) / 1600))
    return [163 + slope - 50 * high, 125 + slope - 36 * high, 91 + slope - 6 * high]
  }
}

function terrainView(pose: PhotoPose, source: ReliefGrid, profile: ProfilePoint[]) {
  const model = renderModelView(
    pose,
    source,
    relief(source),
    Math.min(512, Math.round((640 * pose.width) / pose.height)),
    rangeMetres,
  )
  // Trace in original photo coordinates even if the view has been downsampled.
  const xs = Array.from({ length: model.width }, (_, i) => ((i + 0.5) * pose.width) / model.width)
  const slice = horizonSlice(profile, pose.bearing, frameHalfDiagonal(pose) + 1)
  const ridge = terrainLinesAt(pose, slice, xs, 0).map(({ bare }, i) =>
    bare === null || !Number.isFinite(bare) || bare < 0 || bare > pose.height ? null : { x: xs[i], y: bare },
  )
  return { model, ridge }
}

function noMatch(reason: string, line: Trace = []) {
  return { best: null, line, reason }
}

/** Match only the heading, tilt and roll at the selected eye. A fit with
 * competing headings is returned as a tie, never promoted to an accepted pose. */
export async function searchFrame(pose: PhotoPose, pixels: Pixels, profile: ProfilePoint[]) {
  if (!hasLocationRelief(profile)) return noMatch('The surrounding terrain is too level to determine a direction.')
  // Keep the colour reader first even if it found nothing. Only that reader
  // may settle the search early. Brightness readers often return identical
  // rows at every column in small stills, needing just one full-circle search.
  const seen = new Set<string>()
  const lines = SKYLINE_READERS.map((reader) => {
    const line = readPhotoSkyline(pixels, reader, Math.min(200, pixels.width))
    const points = line.filter((point) => point !== null)
    if (points.length < MIN_SKYLINE_COLUMNS) return null
    // A fade to black also reads as a perfectly horizontal brightness edge.
    if (points.every((p) => p.y === points[0].y) || !believableSkyline(pixels, line)) return null
    const rows = line.map((p) => p?.y).join(',')
    if (seen.has(rows)) return null
    seen.add(rows)
    return line.map((p) => p && { x: (p.x * pose.width) / pixels.width, y: (p.y * pose.height) / pixels.height })
  })
  const first = lines.find((line) => line !== null)
  if (!first) return noMatch('Too little visible sky or ridge detail. Try a wider outdoor view.')
  const chosen = await searchByOneReader(lines, 1, async (skyline) => {
    if (!skyline) return null
    const result = searchOrientation({
      pose,
      profile,
      skyline,
      // The road footage includes hand-held cameras pointed uphill and
      // downhill. Search both directions equally, with the selected lens.
      pitchRange: [-35, 35],
    })
    if (!result || result.fit.agreeing < MIN_SKYLINE_COLUMNS) return null
    return hasLocationRelief(horizonSlice(profile, result.bearing, frameHalfDiagonal(pose))) ? result : null
  })
  const best = chosen?.results[0]
  if (!best || !chosen?.reader)
    return noMatch('No distinctive ridge agrees with enough of this frame. Check the position or lens.', first)
  return { best, line: chosen.reader }
}

/** Retain just the panorama for the current eye while the reviewer turns,
 * adjusts the lens or compares a nearby frame. Moving the eye invalidates it. */
export function createTerrainHost() {
  let source: ReliefGrid | undefined
  let horizon: { pose: PhotoPose; profile: ProfilePoint[] } | undefined
  return async (request: TerrainRequest): Promise<TerrainResponse | undefined> => {
    if (request.kind === 'grid') {
      const at = terrainElevation(request.data, request.fine)
      source = { detailed: !!request.fine, elevationAt: (lng, lat) => (inBounds(lng, lat) ? at(lng, lat) : NaN) }
      horizon = undefined
      return
    }
    const { id, pose } = request
    try {
      if (!source) throw Error('Waiting for the trip elevation grid.')
      if (!inBounds(pose.lng, pose.lat)) throw Error('Move the camera inside the trip elevation grid.')
      if (!(pose.altitudeMeters > source.elevationAt(pose.lng, pose.lat)))
        throw Error('Raise the camera above the terrain.')
      if (!(pose.width > 0 && pose.height > 0 && pose.focalPx > 0 && pose.focalPx / pose.width < 100))
        throw Error('Check the camera lens and picture size.')
      if (request.kind === 'landmarks') {
        const fit = fitLandmarks(pose, request.points, request.refine, source)
        const candidate = fit.ok ? renderModelView(fit.pose, source, relief(source), 240, rangeMetres) : undefined
        return { kind: 'landmarks', id, fit, candidate }
      }
      if (
        !horizon ||
        horizon.pose.lng !== pose.lng ||
        horizon.pose.lat !== pose.lat ||
        horizon.pose.altitudeMeters !== pose.altitudeMeters
      ) {
        const profile = terrainProfile(pose, source, {
          from: 0,
          to: 360 - HORIZON_STEP,
          step: HORIZON_STEP,
          maxDistanceMeters: rangeMetres,
        })
        horizon = { pose, profile }
      }
      const { profile } = horizon
      if (request.kind === 'view') return { kind: 'view', id, ...terrainView(pose, source, profile) }
      const result = await searchFrame(pose, request.pixels, profile)
      const candidate = result.best?.trustworthy
        ? renderModelView({ ...pose, ...result.best }, source, relief(source), 240, rangeMetres)
        : undefined
      return { kind: 'search', id, ...result, candidate }
    } catch (error) {
      return { kind: 'error', id, message: error instanceof Error ? error.message : 'Could not compare this frame.' }
    }
  }
}
