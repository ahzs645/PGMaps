import { numericDomain, resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { formatTileValue, pairTiles, tileValue, type TileMetric, type TilePair } from '../../tileMetrics'
import type { TileMode } from '../../viewState'
import type { SurveyPair } from './dateData'

/** Grid metadata round-off only. This tolerance says nothing about the alignment of the flights. */
const CORNER_TOLERANCE_M = 0.001
const models = ['fm', 'sat'] as const

function validate(rows: TilePair[]) {
  return pairTiles({ fm: rows.map((row) => row.fm), sat: rows.map((row) => row.sat) }, 4)
}

/** Recheck the source grid for each model, including ID order and edge flags, before matching dates. */
export function matchDateTiles(pair: SurveyPair) {
  const [a, b] = pair.samples.map((s) => s.cloud.tiles)
  if (!a || !b) return null
  const grids: [TilePair[], TilePair[]] = [validate(a), validate(b)]
  let maxOffset = 0
  for (const [index, row] of grids[0].entries()) {
    for (const model of models) {
      const pre = row[model],
        post = grids[1][index][model]
      const offset = Math.hypot(post.tile_xmin - pre.tile_xmin, post.tile_ymin - pre.tile_ymin)
      if (offset > CORNER_TOLERANCE_M)
        throw Error('The two survey grids differ by more than 1 mm at tile ' + pre.tile_id + '.')
      maxOffset = Math.max(maxOffset, offset)
    }
  }
  return { grids, maxOffset }
}
export type MatchedTiles = NonNullable<ReturnType<typeof matchDateTiles>>

/** The temporal subtraction is independent of the FM − SAT comparison within a flight. */
export function tileDifference(pre: number | null, post: number | null) {
  return pre === null || post === null ? null : post - pre
}

export function formatDifference(metric: TileMetric, value: number | null) {
  // The existing tile formatter expresses differences between percentages in percentage points.
  const label = formatTileValue(metric, value, 'delta')
  return value !== null && value > 0 && Number.parseFloat(label) > 0 ? '+' + label : label
}

/** Only additive counts can be summed. Missing tile counts leave the whole-plot result unknown. */
export function acceptanceTotals(rows: TilePair[]) {
  const count = (model: 'fm' | 'sat') => {
    let n = 0
    for (const row of rows) {
      const value = row[model].n_trees
      if (value === null) return null
      n += value
    }
    return n
  }
  const fm = count('fm'),
    sat = count('sat')
  return { fm, sat, delta: tileDifference(sat, fm) }
}

/** One colour domain over all observed tiles of both dates. Model residuals centre on zero. */
export function dateTileScale(data: MatchedTiles, key: TileMetric, mode: TileMode) {
  const values = data.grids.map((rows) => rows.map((pair) => tileValue(pair, key, mode)))
  const domain = numericDomain(values.flat())
  const span = domain ? Math.max(...domain.map(Math.abs)) : 0
  const scale = domain
    ? resolveContinuousScale({
        domain: mode === 'delta' ? [-span, span] : domain,
        colors:
          mode === 'delta'
            ? ['#8c50aa', '#c193e4', '#f3eee7', '#50c9b4', '#08796c']
            : ['#302770', '#3865a1', '#168f9b', '#54c886', '#e8e878'],
      })
    : null
  return { scale, values, colors: values.map((row) => row.map((value) => scale?.colorForValue(value) ?? '#94a3b8')) }
}
