import {
  CLIMATE_HEALTH_CATEGORIES,
  type ClimateHealthCategory,
} from '@/maps/scorebuilder/constants/climateHealthMetrics'
import { formatMetricValue } from '@/maps/scorebuilder/lib/metrics'
import type { PaintedLayer } from './sources'
import { SCORE_METRIC_REGISTRY } from '@/maps/scorebuilder/constants/metrics'
import { equationTermEffect } from '@/maps/scorebuilder/lib/termEffect'
import { scoreScale } from '@/maps/scorebuilder/lib/scoreScale'
import {
  BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS,
  BC_ENVIRO_SCREEN_DEFAULT_MAP_VARIABLE,
  buildBcEnviroScreenMapView,
  getBcEnviroScreenMapValue,
  type BcEnviroScreenMapVariable,
} from '@/maps/scorebuilder/lib/bcEnviroScreenMapView'
import { summarizeScores } from '@/maps/scorebuilder/lib/scoreSummaries'
import { indexPaint } from '@/lib/mapApps/projectScene'
import { toByteArray } from 'base64-js'
import { gunzipSync, strFromU8 } from 'fflate'
import type { ScorePaletteProfile } from '@/maps/scorebuilder/constants'
import type { ScoreMethodSettings, ScoreMetricKey, ScoreMetricWeightMap } from '@/maps/scorebuilder/types'
import { buildMetricRanges, buildMetricValueLists, type RegionMetricRow } from '@/maps/scorebuilder/lib/scoring'
import { scoreProjectRegions } from '@/maps/scorebuilder/lib/scoreProjectRegions'
import {
  encodeWalkabilitySurfaceTuning,
  parseWalkabilitySurfaceTuning,
} from '@/maps/scorebuilder/lib/walkabilitySurface'
import type inputs from './inputs.generated'
import type { Package } from './book'

// The packed inputs are one compressed module, and this file is imported as the app starts (the kept document checks a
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
export type Edits = {
  weights: Record<string, number>
  categories?: Record<ClimateHealthCategory, number>
  normal?: keyof typeof methods
  additive?: boolean
  surface?: string
}
export function validEdits(e: Edits) {
  return (
    !!e &&
    (e.surface === undefined ||
      (typeof e.surface === 'string' &&
        (e.surface === '' ||
          encodeWalkabilitySurfaceTuning(parseWalkabilitySurfaceTuning(e.surface)) === e.surface))) &&
    (!e.normal || Object.hasOwn(methods, e.normal)) &&
    (e.additive === undefined || typeof e.additive === 'boolean') &&
    (!e.categories ||
      (CLIMATE_HEALTH_CATEGORIES.every(
        (k) => Number.isFinite(e.categories![k]) && e.categories![k] >= 0 && e.categories![k] <= 100,
      ) &&
        CLIMATE_HEALTH_CATEGORIES.some((k) => e.categories![k] > 0))) &&
    !!e.weights &&
    typeof e.weights === 'object' &&
    !Array.isArray(e.weights) &&
    Object.values(e.weights).every((w) => Number.isFinite(w) && Math.abs(w) <= 100)
  )
}
type Encoded = {
  chunks?: string[]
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
  const metrics = keys.map((key) => ({ key, label: SCORE_METRIC_REGISTRY.get(key)?.label ?? key }))
  return {
    ...input,
    slug,
    rows,
    factors: metrics,
    metricValueLists: buildMetricValueLists(rows),
    metricRanges: buildMetricRanges(rows),
  }
}
export type Model = NonNullable<ReturnType<typeof modelFor>>
export const baseEdits: Edits = { weights: {} }

// Share the equation bar's definition of which terms affect the score.
// Some methods ignore direction, others ignore the weight altogether.
export function modelTerms(model: Model, edits: Edits) {
  const method = edits.additive ? 'additive' : model.settings.aggregation
  const terms = model.factors.map(({ key, label }) => {
    const metric = SCORE_METRIC_REGISTRY.get(key)!
    const weight = edits.weights[key] ?? model.weights[key]
    const effect = equationTermEffect(method, metric, weight || model.weights[key])
    return { key, label, weight, effect }
  })
  const total = terms.reduce((n, t) => n + (t.effect.counted && t.effect.usesWeight ? Math.abs(t.weight) : 0), 0)
  return terms.map((t) => ({
    ...t,
    share: total && t.effect.counted && t.effect.usesWeight ? Math.round((100 * Math.abs(t.weight)) / total) : 0,
  }))
}
export function computeScores(model: Model, edits = baseEdits) {
  const { rows, metricRanges, metricValueLists, paletteProfile } = model
  const weights = { ...model.weights }
  if (validEdits(edits)) for (const { key } of model.factors) weights[key] = edits.weights[key] ?? weights[key]
  if (!Object.values(weights).some(Boolean)) throw Error('Choose at least one nonzero weight.')
  const settings = { ...model.settings }
  if (settings.aggregation === 'climateHealthCategories' && edits.categories && validEdits(edits))
    settings.climateHealth = { ...settings.climateHealth, categoryWeights: edits.categories }
  if (edits.additive) settings.aggregation = 'additive'
  if (edits.normal) settings.normalization = edits.normal
  const args = { weights, rows, settings, paletteProfile, metricRanges, metricValueLists }
  return scoreProjectRegions(args)
}
export type Results = ReturnType<typeof computeScores>
export function scoreMap(
  scores: Results,
  fc: GeoJSON.FeatureCollection,
  id: string,
  model: Model,
  variable: BcEnviroScreenMapVariable = BC_ENVIRO_SCREEN_DEFAULT_MAP_VARIABLE,
  bins = BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS,
) {
  const { paletteProfile, settings } = model
  const scale = scoreScale(paletteProfile, settings, summarizeScores(scores))
  const enviro = scores.some((row) => row.bcEnviroScreen)
    ? buildBcEnviroScreenMapView(scores, variable, bins)
    : undefined
  const legend =
    enviro?.bands.map(({ color, label }) => ({ color, label })) ??
    paletteProfile.colors.map((color, i) => ({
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
    const value = enviro && getBcEnviroScreenMapValue(match, variable)
    readings[key] = {
      score: match.score,
      detail:
        enviro && variable !== 'overallScore'
          ? enviro.label + ' · ' + (value == null ? 'No value' : value.toLocaleString('en-CA')) + '\n' + detail
          : detail,
      color: enviro?.regionFillColors[match.region.id] ?? scale.color(match.score),
    }
  }
  if (scores.length && !matched)
    throw Error('These boundaries no longer match the index. Open the updated project on the web.')
  if (matched < fc.features.length || enviro?.missingCount)
    legend.push({ label: enviro ? 'No value' : 'Unranked', color: '#94a3b8' })
  return { readings, fillColor: indexPaint(id, readings), legend: matched ? legend : legend.slice(-1) }
}

/** Reuse the browser's raw units. Scores and raw inputs have different ranges. */
export function factorMap(model: Model, layer: PaintedLayer): PaintedLayer {
  const { source, style } = layer
  const metric = model.factors.find((f) => 'factor-' + f.key === style.layer.id)
  if (!source || !metric) return layer
  const values = new Map(model.rows.map((row) => [row.region.id.split(':').at(-1), row.metrics[metric.key]]))
  const finite = [...values.values()].filter(Number.isFinite)
  const lo = Math.min(...finite),
    hi = Math.max(...finite)
  const colors = ['#f0f9e8', '#bae4bc', '#7bccc4', '#43a2ca', '#0868ac']
  const missing = '#94a3b8'
  const format = (value: number) => formatMetricValue(metric.key, value)
  const legend = finite.length
    ? lo === hi
      ? [{ color: colors[2], label: format(lo) }]
      : colors.map((color, i) => ({
          color,
          label: (i === 0 ? '' : '≥ ') + format(lo + (i * (hi - lo)) / colors.length),
        }))
    : []
  let gaps = !finite.length
  const features = source.features.map((feature) => {
    const p = feature.properties
    const value = values.get(String(p?.[style.layer.idProperty]))
    const valid = typeof value === 'number' && Number.isFinite(value)
    if (!valid) gaps = true
    const color = !valid
      ? missing
      : hi === lo
        ? colors[2]
        : colors[Math.min(colors.length - 1, Math.floor(((value - lo) / (hi - lo)) * colors.length))]
    return { ...feature, properties: { ...p, factorColor: color, factorValue: valid ? format(value) : 'No value' } }
  })
  if (gaps) legend.push({ label: 'No value', color: missing })
  return { ...layer, source: { ...source, features }, style: { ...style, fillColor: ['get', 'factorColor'] }, legend }
}
