import type { Shape } from '@/lib/geo/albersOverlay'
import { boundsOf } from './cityLayers'
import records from '../../../../packages/legal-rules/spatial/prince-george-zoning-exhibits.json'
export interface ZoningExhibit {
  number: string
  subject: string
  adopted: string
  expected: string
  method: 'native' | 'cadastre' | 'trace'
  source: string
  adoptionSource: string | null
  edgeReviewMetres: number
  scopeNote?: string
  scopeReview?: boolean
  geometry: Shape
}

export const ZONING_EXHIBITS = (records as ZoningExhibit[]).map((entry) => ({
  ...entry,
  id: `zoning-exhibit-${entry.number}-${entry.expected}`,
  extent: boundsOf(entry.geometry),
}))
export const MAPPED_AMENDMENT_NUMBERS = new Set(ZONING_EXHIBITS.map(({ number }) => number))

export function exhibitsForYear(year: string): GeoJSON.Feature[] {
  return ZONING_EXHIBITS.flatMap(({ adopted, geometry }) =>
    year === 'all' || adopted.startsWith(year) ? [{ type: 'Feature', geometry, properties: { precise: true } }] : [],
  )
}
