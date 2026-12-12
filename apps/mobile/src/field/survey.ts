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
import { sketchStats, sketchPolygon, formatSketchArea, formatSketchDistance, type LngLat } from '@/lib/geo/mapSketch'
import { distanceKm } from '@/lib/geo'
import { validPoint } from './sheets'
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
}
export const labels = { line: 'Distance', polygon: 'Area', track: 'GPS track' }
export const pointLimit = maxPoints
export const shape = (kind: Kind) => (kind === 'polygon' ? 'polygon' : 'line')
export function validSurvey(s: Survey) {
  return (
    !!s &&
    Object.hasOwn(labels, s.kind) &&
    (s.id === undefined || validId(s.id)) &&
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
export function acceptsFix(points: LngLat[], fix: Fix, now: number) {
  const p: LngLat = [fix.lon, fix.lat]
  if (
    !validPoint(p) ||
    !Number.isFinite(fix.at) ||
    fix.at > now + 1000 ||
    now - fix.at > 15000 ||
    fix.accuracyM == null ||
    !Number.isFinite(fix.accuracyM) ||
    fix.accuracyM < 0 ||
    fix.accuracyM > 25
  )
    return false
  return points.length < pointLimit && (!points.length || distanceKm(points[points.length - 1], p) >= 0.005)
}
export function description({ points, kind }: Survey) {
  const stats = sketchStats(shape(kind), points, true)
  if (!stats) return labels[kind] + ' · ' + points.length + ' points'
  return [
    kind === 'polygon' && stats.area ? formatSketchArea(stats.area) : labels[kind],
    formatSketchDistance(stats.length),
  ].join(' · ')
}
export function surveyData(items: Survey[], draft?: Survey, activeVertex?: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const s of draft ? [...items, draft] : items) {
    const { points, kind, at } = s
    const stats = sketchStats(shape(kind), points, true)
    const polygon = kind === 'polygon' ? sketchPolygon(points) : null
    const properties = {
      kind,
      started: at,
      id: surveyId(s),
      hasPhoto: !!s.photo,
      color: s.color ?? '#007c76',
      draft: s === draft,
      metres: stats ? stats.length * 1000 : 0,
      ...(polygon ? { squareMetres: stats?.area } : {}),
    }
    if (points.length >= 2)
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
