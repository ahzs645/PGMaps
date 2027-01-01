import { finiteExtent, histogram } from '@/lib/histogram'
import type { CanueAggregateRow } from '../canueV2Aggregates'

/** Each area contributes once. Keep missing readings out of the ranking and the zero bin. */
export function canueGraphSeries(rows: readonly CanueAggregateRow[], key: string) {
  const values = rows.map((row) => row.values[key])
  const extent = finiteExtent(values)
  if (!extent) return null
  const [min, max] = extent
  const distribution = histogram(values, { domain: extent, bins: min === max ? 1 : 10 })
  const points = rows.flatMap((row, i) =>
    Number.isFinite(values[i]) ? [{ id: row.boundaryId, name: row.boundaryName, value: values[i] }] : [],
  )
  return { min, max, distribution, points }
}
