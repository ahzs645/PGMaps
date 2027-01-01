import type { EstimatedTree } from './summary'

export const candidateMetrics = {
  height: { label: 'Height (m)', digits: 2, read: (r) => r.tree.properties.height_m },
  area: { label: 'Crown area (m²)', digits: 2, read: (r) => r.tree.properties.crown_area_m2 },
  dbh: { label: 'DBH (cm)', digits: 2, read: (r) => r.dbh },
  volume: { label: 'Modelled stem (m³)', digits: 3, read: (r) => r.total },
  returns: { label: 'Assigned returns', digits: 0, read: (r) => r.tree.properties.point_count },
} satisfies Record<string, { label: string; digits: number; read: (row: EstimatedTree) => number | null }>

export type CandidateMetric = keyof typeof candidateMetrics
export type CandidateColumn = 'candidate' | CandidateMetric | 'review'
export interface CandidateRange {
  metric: CandidateMetric
  minimum: number | null
  maximum: number | null
  linked: boolean
}
export const DEFAULT_CANDIDATE_RANGE: CandidateRange = { metric: 'height', minimum: null, maximum: null, linked: false }

/** A display filter only. Keep the original order for map layering and the review queue. */
export function filterCandidates(rows: EstimatedTree[], { metric, minimum, maximum }: CandidateRange) {
  if (minimum === null && maximum === null) return { rows, invalid: false }
  if (minimum !== null && maximum !== null && minimum > maximum) return { rows, invalid: true }
  return {
    rows: rows.filter((row) => {
      const value = candidateMetrics[metric].read(row)
      return value !== null && (minimum === null || value >= minimum) && (maximum === null || value <= maximum)
    }),
    invalid: false,
  }
}

export function sortCandidates(rows: EstimatedTree[], column: CandidateColumn, descending: boolean) {
  const direction = descending ? -1 : 1
  return [...rows].sort((a, b) => {
    if (column === 'candidate') {
      const p = a.tree.properties,
        q = b.tree.properties
      return direction * (p.chunk.localeCompare(q.chunk, 'en', { numeric: true }) || p.label - q.label)
    }
    if (column === 'review') return direction * a.review.status.localeCompare(b.review.status)
    const read = candidateMetrics[column].read,
      left = read(a),
      right = read(b)
    // Missing estimates belong at the end in either direction. Zero remains sortable.
    if (left === null || right === null) return Number(left === null) - Number(right === null)
    return direction * (left - right)
  })
}
