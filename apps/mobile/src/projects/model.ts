import { scoreScale } from '@/maps/scorebuilder/lib/scoreScale'
import { summarizeScores } from '@/maps/scorebuilder/lib/scoreSummaries'
import { indexPaint } from '@/lib/mapApps/projectScene'
import { toByteArray } from 'base64-js'
import { gunzipSync, strFromU8 } from 'fflate'
import { SCORE_METRICS, type ScorePaletteProfile } from '@/maps/scorebuilder/constants'
import type { ScoreMethodSettings, ScoreMetricKey, ScoreMetricWeightMap } from '@/maps/scorebuilder/types'
import {
  buildMetricRanges,
  buildMetricValueLists,
  scoreRegionRows,
  type RegionMetricRow,
} from '@/maps/scorebuilder/lib/scoring'
import { scoreRegionRowsWithBcEnviroScreen } from '@/maps/scorebuilder/lib/bcEnviroScreenScoring'
import { scoreRegionRowsWithModulePercentiles } from '@/maps/scorebuilder/lib/modulePercentileScoring'
import { scoreRegionRowsWithHealthyPlanPriority } from '@/maps/scorebuilder/lib/healthyPlanPriorityScoring'
import type inputs from './inputs.generated'
import type { Package } from './book'

// The packed inputs are one 480 KB module, and this file is imported as the app starts (the kept document checks a
// saved model's edits with `validEdits`). They are read when a model is first asked for, so a start that opens no Index
// Lab project never evaluates them.
let loaded: typeof inputs | undefined
const bundle = (): typeof inputs => (loaded ??= (require('./inputs.generated') as { default: typeof inputs }).default)
/** The day the inputs were captured from the web app. */
export const inputsDate = () => bundle().date
export const methods = {
  percentile: 'Percentile',
  minMax: 'Min–max',
  winsorizedMinMax: 'Winsorized min–max',
  zScore: 'Z-score',
}
export type Edits = { weights: Record<string, number>; normal?: keyof typeof methods; additive?: boolean }
export function validEdits(e: Edits) {
  return (
    !!e &&
    (!e.normal || Object.hasOwn(methods, e.normal)) &&
    (e.additive === undefined || typeof e.additive === 'boolean') &&
    !!e.weights &&
    typeof e.weights === 'object' &&
    !Array.isArray(e.weights) &&
    Object.values(e.weights).every((w) => Number.isFinite(w) && Math.abs(w) <= 100)
  )
}
type Encoded = {
  recipe: Package['lab']
  settings: ScoreMethodSettings
  weights: ScoreMetricWeightMap
  paletteProfile: ScorePaletteProfile
  reference: [string, number][]
  regions: number
  counts: Record<string, number>
  metrics: Record<string, number>
}
const unpack = (s: string) => JSON.parse(strFromU8(gunzipSync(toByteArray(s))))
// Only expand one model, retaining the web comparison universe through every edit.
// Region geometry is joined separately by its source ID after calculation.
export function modelFor(slug: string, recipe?: Package['lab']) {
  const { models: packed, pool } = bundle()
  if (!Object.hasOwn(packed, slug)) return
  const input: Encoded = unpack(packed[slug])
  if (recipe && JSON.stringify(recipe) !== JSON.stringify(input.recipe)) return
  const rows: RegionMetricRow[] = unpack(pool[input.regions])
  const cache = new Map<number, number[]>()
  for (const kind of ['counts', 'metrics'] as const) {
    const values = rows.map(() => ({}) as Record<string, number>)
    for (const [key, index] of Object.entries(input[kind])) {
      if (!cache.has(index)) cache.set(index, unpack(pool[index]))
      const column = cache.get(index)!
      for (let i = 0; i < rows.length; i++) values[i][key] = column[i]
    }
    rows.forEach((r, i) => Object.assign(r, { [kind]: values[i] }))
  }
  const keys = (Object.keys(input.weights) as ScoreMetricKey[]).filter((k) => input.weights[k] !== 0)
  const metrics = keys.map((key) => ({ key, label: SCORE_METRICS.find((m) => m.key === key)?.label ?? key }))
  return {
    ...input,
    rows,
    factors: metrics,
    metricValueLists: buildMetricValueLists(rows),
    metricRanges: buildMetricRanges(rows),
  }
}
export type Model = NonNullable<ReturnType<typeof modelFor>>
export const baseEdits: Edits = { weights: {} }
export function computeScores(model: Model, edits = baseEdits) {
  const { rows, metricRanges, metricValueLists, paletteProfile } = model
  const weights = { ...model.weights }
  if (validEdits(edits)) for (const { key } of model.factors) weights[key] = edits.weights[key] ?? weights[key]
  if (!Object.values(weights).some(Boolean)) throw Error('Choose at least one nonzero weight.')
  const settings = { ...model.settings }
  if (edits.additive) settings.aggregation = 'additive'
  if (edits.normal) settings.normalization = edits.normal
  const args = { weights, rows, settings, paletteProfile, metricRanges, metricValueLists }
  switch (settings.aggregation) {
    case 'healthyPlanPairwisePriority':
      return scoreRegionRowsWithHealthyPlanPriority({
        ...args,
        demographicMetricKey: settings.healthyPlanPriority.demographicMetric,
        environmentMetricKey: settings.healthyPlanPriority.environmentMetric,
      })
    case 'modulePercentileRankedSum':
      return scoreRegionRowsWithModulePercentiles(args)
    case 'bcEnviroScreenProduct':
      return scoreRegionRowsWithBcEnviroScreen(args)
    default:
      return scoreRegionRows(args)
  }
}
export type Results = ReturnType<typeof computeScores>
export function scoreMap(scores: Results, fc: GeoJSON.FeatureCollection, id: string, model: Model) {
  const { paletteProfile, settings } = model
  const scale = scoreScale(paletteProfile, settings, summarizeScores(scores))
  const legend = paletteProfile.colors.map((color, i) => ({
    color,
    label: scale.binned
      ? i * 20 + '–' + (i + 1) * 20
      : String(Math.round(scale.min + ((scale.max - scale.min) * i) / (paletteProfile.colors.length - 1))),
  }))

  const byId = new Map(scores.map((s) => [s.region.id.split(':').at(-1), s]))
  let matched = 0
  const readings: Record<string, { score: number; detail: string; color: string }> = {}
  for (const f of fc.features) {
    const key = String(f.properties?.[id])
    const match = byId.get(key)
    if (!match) continue
    matched++
    const detail =
      'Rank ' + match.rank + ' of ' + scores.length + ' · ' + Math.round(100 * match.dataCoverageScore) + '% coverage'
    readings[key] = { score: match.score, detail, color: scale.color(match.score) }
  }
  if (scores.length && !matched)
    throw Error('These boundaries no longer match the index. Open the updated project on the web.')
  if (matched < fc.features.length) legend.push({ label: 'Unranked', color: '#94a3b8' })
  return { readings, fillColor: indexPaint(id, readings), legend: matched ? legend : legend.slice(-1) }
}
