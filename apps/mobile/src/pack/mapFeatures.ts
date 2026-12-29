/**
 * GeoJSON for the map: the issued lines, their printed station ticks, the checks, and the
 * observations recorded. Pure, so the map draws exactly what the pack and the store hold.
 */
import type { PhoneObservation } from '../observations/model'
import { FIELD_CHECK_KINDS, issuedPositionAt, type FieldIssue } from '../shared/roadDesigner'
import { checkStretch } from './readPack'

type Collection = GeoJSON.FeatureCollection

export const KIND_COLOURS: Record<string, string> = {
  crossing: '#1f6fd8',
  landing: '#2e9d57',
  rock: '#8a5a2b',
  'wet-ground': '#0f9fa8',
  other: '#7a4fb5',
}

export function packFeatures(issues: readonly FieldIssue[], activeIssueId: string | null) {
  const lines: Collection = { type: 'FeatureCollection', features: [] }
  const ticks: Collection = { type: 'FeatureCollection', features: [] }
  const checkPoints: Collection = { type: 'FeatureCollection', features: [] }
  const checkRanges: Collection = { type: 'FeatureCollection', features: [] }
  for (const issue of issues) {
    const active = issue.id === activeIssueId
    lines.features.push({
      type: 'Feature',
      properties: { issue: issue.label, active },
      geometry: { type: 'LineString', coordinates: issue.centreline },
    })
    for (const tick of issue.ticks)
      ticks.features.push({
        type: 'Feature',
        properties: { label: tick.label, active },
        geometry: { type: 'Point', coordinates: issuedPositionAt(issue, tick.chainage) },
      })
    for (const check of issue.checks) {
      const properties = {
        id: check.id,
        label: `${check.label} ${FIELD_CHECK_KINDS[check.kind].label}`,
        colour: KIND_COLOURS[check.kind] ?? KIND_COLOURS.other,
        active,
      }
      const stretch = checkStretch(issue, check)
      if (stretch)
        checkRanges.features.push({
          type: 'Feature',
          properties,
          geometry: { type: 'LineString', coordinates: stretch },
        })
      checkPoints.features.push({
        type: 'Feature',
        properties,
        geometry: { type: 'Point', coordinates: check.coordinate },
      })
    }
  }
  return { lines, ticks, checkPoints, checkRanges }
}

export function observationFeatures(observations: readonly PhoneObservation[]): Collection {
  return {
    type: 'FeatureCollection',
    features: observations.map((o) => ({
      type: 'Feature',
      properties: { id: o.id, color: o.color, hasPhoto: !!o.photo, linked: !!o.checkId },
      geometry: { type: 'Point', coordinates: o.coordinate },
    })),
  }
}

/** [west, south, east, north] round an issue's line, or null. */
export function issueBounds(issue: FieldIssue | undefined | null): [number, number, number, number] | null {
  if (!issue?.centreline.length) return null
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity
  for (const [x, y] of issue.centreline) {
    w = Math.min(w, x)
    s = Math.min(s, y)
    e = Math.max(e, x)
    n = Math.max(n, y)
  }
  return [w, s, e, n]
}
