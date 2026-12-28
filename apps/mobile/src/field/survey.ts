import { arrowHead } from '@/lib/fieldNotes/markup'
import {
  validFixes,
  type TrackFix,
  validId,
  validGeometry,
  validDetails,
  maxPoints,
  type Details,
} from '@/lib/fieldNotes/notebook'
import { sketchFeatures, sketchPolygon, type LngLat } from '@/lib/geo/mapSketch'
import { describeMeasurement, drawingStats, type DrawingMode } from '@/lib/fieldNotes/drawing'
import { distanceKm } from '@/lib/geo'
import { validPoint } from './sheets'
import { DEFAULT_FIX_POLICY, fixQualifies, type FixPolicy } from '@/lib/activity/fixPolicy'
import { isRecordingActivity, type RecordingActivity } from '@/lib/activity/activities'
import type { Fix } from '../location/useLocation'

export type Kind = 'line' | 'polygon' | 'track'
export const surveyId = (s: Survey) => s.id ?? 'survey-' + Date.parse(s.at)
export type Survey = Details & {
  fixes?: TrackFix[]
  id?: string
  note?: string
  photo?: string
  kind: Kind
  points: LngLat[]
  at: string
  /** What a GPS track was recorded as (kept on this phone; field-note files do not carry it yet). */
  activity?: RecordingActivity
  /** The fixes' heights are the phone's barometer, set by its GPS (`@/lib/activity/barometer`). */
  barometric?: true
}
export const labels = { line: 'Distance', polygon: 'Area', track: 'GPS track' }
export const pointLimit = maxPoints
/** A background recording's fixes: about three days at one every five seconds. It is saved in parts of `pointLimit`. */
export const recordingLimit = 50_000
export function validSurvey(s: Survey) {
  return (
    !!s &&
    Object.hasOwn(labels, s.kind) &&
    (s.id === undefined || validId(s.id)) &&
    (s.activity === undefined || (s.kind === 'track' && isRecordingActivity(s.activity))) &&
    (s.barometric === undefined || (s.kind === 'track' && s.barometric === true)) &&
    typeof s.at === 'string' &&
    Number.isFinite(Date.parse(s.at)) &&
    validGeometry(s) &&
    validFixes(s) &&
    (s.note === undefined || (typeof s.note === 'string' && s.note.length <= 2000)) &&
    (s.photo === undefined ||
      (typeof s.photo === 'string' && /^[A-Za-z0-9_-]+\.(jpe?g|png|webp|heic)$/i.test(s.photo))) &&
    validDetails(s, !!s.photo)
  )
}
/** Whether a fix joins a track under the fix policy; the default policy is the rule Field always used. */
export function acceptsFix(points: LngLat[], fix: Fix, now: number, policy: FixPolicy = DEFAULT_FIX_POLICY) {
  const p: LngLat = [fix.lon, fix.lat]
  if (!validPoint(p) || !fixQualifies(fix, now, null, policy)) return false
  return (
    points.length < pointLimit && (!points.length || distanceKm(points[points.length - 1], p) >= policy.minStepM / 1000)
  )
}
export function description(s: Survey, mode: DrawingMode = 'complete') {
  const measurement = describeMeasurement(s, mode)
  if (!measurement) return labels[s.kind] + ' · ' + s.points.length + ' points'
  return s.kind === 'polygon' ? measurement : labels[s.kind] + ' · ' + measurement
}
export function surveyData(items: Survey[], draft?: Survey, activeVertex?: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const s of draft ? [...items, draft] : items) {
    const { points, kind, at } = s
    const drawing = s === draft
    const stats = drawingStats(s, drawing ? 'drawing' : 'complete')
    const preview = drawing && kind === 'polygon' ? sketchFeatures(kind, 'drawing', points, null) : null
    const polygon = preview ? preview.fill.features[0]?.geometry : kind === 'polygon' ? sketchPolygon(points) : null
    const properties = {
      kind,
      started: at,
      id: surveyId(s),
      hasPhoto: !!s.photo,
      color: s.color ?? '#007c76',
      draft: drawing,
      metres: stats ? stats.length * 1000 : 0,
      ...(polygon ? { squareMetres: stats?.area } : {}),
    }
    if (preview) {
      // The preview fill closes for area, while the measured outline ends at the last tap.
      for (const feature of [...preview.fill.features, ...preview.outline.features])
        features.push({ ...feature, properties })
    } else if (points.length >= 2)
      features.push({ type: 'Feature', properties, geometry: polygon ?? { type: 'LineString', coordinates: points } })
    const head = s.arrow && kind === 'line' ? arrowHead(points) : null
    if (head)
      features.push({
        type: 'Feature',
        properties: { ...properties, decoration: true },
        geometry: { type: 'LineString', coordinates: head },
      })
    if (s === draft && points.length)
      features.push({
        type: 'Feature',
        properties,
        geometry: { type: 'MultiPoint', coordinates: kind === 'track' ? points.slice(-1) : points },
      })
    if (s === draft && activeVertex !== undefined && points[activeVertex])
      features.push({
        type: 'Feature',
        properties: { ...properties, selectedVertex: true },
        geometry: { type: 'Point', coordinates: points[activeVertex] },
      })
  }
  return { type: 'FeatureCollection', features }
}
