import {
  CLIMATE_HEALTH_CATEGORIES,
  type ClimateHealthCategory,
} from '@/maps/scorebuilder/constants/climateHealthMetrics'
import { formatMetricValue, isMetricAvailableOnBoundary, metricToDataSource } from '@/maps/scorebuilder/lib/metrics'
import { getScoreDataSourcesForWeights } from '@/maps/scorebuilder/constants/presets'
import { recipeSources } from '@/maps/scorebuilder/lib/customRecipes'
import type { PaintedLayer } from './sources'
import { SCORE_METRIC_REGISTRY, SCORE_METRICS } from '@/maps/scorebuilder/constants/metrics'
import { ZERO_WEIGHTS } from '@/maps/scorebuilder/constants/weights'
import { buildEquationModel, findEquationTerm, termShareText } from '@/maps/scorebuilder/lib/equationModel'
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
import { validRecipeColumns, type RecipeColumn } from './recipeColumns'
import type { Package } from './book'

// The packed inputs are one compressed module, and this file is imported as the app starts (the kept document checks a
// saved model's edits with `validEdits`). They are read when a model is first asked for, so a start that opens no Index
// Lab project never evaluates them.
let loaded: typeof inputs | undefined
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro loads the packed data only when a model opens.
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
  /** Region identifiers and aggregate counts only. No file names, attributes or point locations. */
  boundary?: string
  recipes?: RecipeColumn[]
  study?: string[]
  points?: Record<string, number>
  captured?: string
}

/** Area values cannot be reconstructed from a public recipe URL. */
export function hasJoinedValues(edits: Edits) {
  return !!edits.points || !!edits.recipes?.some((column) => column.values)
}

export function validEdits(e: Edits) {
  return (
    !!e &&
    (e.captured === undefined || (typeof e.captured === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.captured))) &&
    (e.boundary === undefined || (typeof e.boundary === 'string' && /^[a-z0-9-]+$/.test(e.boundary))) &&
    (e.recipes === undefined || validRecipeColumns(e.recipes)) &&
    (e.study === undefined ||
      (Array.isArray(e.study) &&
        e.study.length >= 2 &&
        e.study.every((id) => typeof id === 'string') &&
        new Set(e.study).size === e.study.length)) &&
    (e.points === undefined ||
      (e.points &&
        typeof e.points === 'object' &&
        !Array.isArray(e.points) &&
        Object.values(e.points).every((count) => Number.isSafeInteger(count) && count >= 0))) &&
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
// Read only headers while the boundary picker is open. Keep the regional data pool compressed.
type StudySource = {
  slug: string
  level: string
  recipe: NonNullable<Package['lab']>
  settings: Pick<ScoreMethodSettings, 'aggregation' | 'missingData'>
}
let catalogue: StudySource[] | undefined
export function studySources() {
  return (catalogue ??= Object.entries(bundle().models).flatMap(([slug, header]) => {
    const { recipe, settings } = unpack(header) as Encoded
    const { aggregation, missingData } = settings
    return recipe?.boundaryLevel
      ? [{ slug, level: recipe.boundaryLevel, recipe, settings: { aggregation, missingData } }]
      : []
  }))
}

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
  return prepareModel(slug, input, rows, measuredFactors(rows))
}

/** Ignore constant placeholders from unloaded sources. The source columns in
 * both captures use the web registry, so they need the same availability test. */
export function measuredFactors(rows: RegionMetricRow[]) {
  if (!rows.length) return []
  const { source, level } = rows[0].region
  return Object.keys(rows[0].metrics).filter((key) => {
    const metric = SCORE_METRIC_REGISTRY.get(key)
    if (!metric || !isMetricAvailableOnBoundary(metric, source, level)) return false
    let first: number | undefined
    return rows.some(({ metrics }) => {
      const value = metrics[key]
      if (!Number.isFinite(value)) return false
      first ??= value
      return value !== first
    })
  })
}

export function prepareModel(
  slug: string,
  input: Omit<Encoded, 'regions' | 'metrics' | 'counts'> & { mergedLabSources?: boolean },
  rows: RegionMetricRow[],
  available: ScoreMetricKey[] = [],
) {
  const published = Object.keys(input.weights).filter((key) => input.weights[key])
  const keys = [...new Set([...published, ...available])]
  const metrics = keys.map((key) => ({ key, label: SCORE_METRIC_REGISTRY.get(key)?.label ?? key }))
  return {
    ...input,
    // A capture holds the metrics that existed when it was made; one added since has no weight in it.
    weights: { ...ZERO_WEIGHTS, ...input.weights },
    slug,
    rows,
    definitions: SCORE_METRICS,
    factors: metrics,
    metricValueLists: buildMetricValueLists(rows),
    metricRanges: buildMetricRanges(rows),
  }
}
export type Model = NonNullable<ReturnType<typeof modelFor>>
export const baseEdits: Edits = { weights: {} }

// The web's equation model says what each term counts for: a method may ignore a
// sign or a weight, or weigh a term by its group first. A factor set to 0 keeps
// its published effect, so its control still says what it would do.
export function modelTerms(model: Model, edits: Edits) {
  const settings = modelSettings(model, edits)
  const metrics = model.factors.map(({ key }) => model.definitions.find((metric) => metric.key === key)!)
  const weights = Object.fromEntries(
    model.factors.map(({ key }) => [key, edits.weights[key] ?? model.weights[key] ?? 0]),
  ) as ScoreMetricWeightMap
  const equation = buildEquationModel({ metrics, weights, settings })
  return model.factors.map(({ key, label }, i) => {
    const found = findEquationTerm(equation, key)
    return {
      key,
      label,
      weight: weights[key],
      effect:
        found?.term.effect ?? equationTermEffect(settings.aggregation, metrics[i], weights[key] || model.weights[key]),
      share: found?.term.effect.usesWeight ? Math.round(100 * (found.term.share ?? 0)) : 0,
      shareText: found ? termShareText(found.group, found.term) : null,
    }
  })
}
export function editedWeights(model: Model, edits: Edits) {
  const weights = { ...model.weights }
  if (validEdits(edits)) for (const { key } of model.factors) weights[key] = edits.weights[key] ?? weights[key] ?? 0
  if (!Object.values(weights).some(Boolean)) throw Error('Choose at least one nonzero weight.')
  return weights
}

export function labSources(weights: ScoreMetricWeightMap, edits: Edits) {
  const sources = new Set(getScoreDataSourcesForWeights(weights))
  if (edits.recipes?.length)
    for (const source of recipeSources(edits.recipes.map((column) => column.recipe))) sources.add(source)
  return sources
}

type Matrix = Pick<Model, 'rows' | 'metricRanges' | 'metricValueLists'>
const scoped = new WeakMap<Model, { key: string; matrix: Matrix }>()

/** Field stores the three standalone Labs in one matrix. A switched-off
 * source is zero on the web, including during reference scoring and density
 * tie breaks. Keep the full matrix available when the next edit enables it. */
function indexMatrix(model: Model, weights: ScoreMetricWeightMap, edits: Edits): Matrix {
  if (!model.mergedLabSources) return model
  const sources = labSources(weights, edits)
  const key = [...sources].sort().join(',')
  const previous = scoped.get(model)
  if (previous?.key === key) return previous.matrix
  const disabled = model.definitions.filter((metric) => {
    const source = metricToDataSource(metric.category)
    return source && !sources.has(source)
  })
  const zeros = Object.fromEntries(disabled.map((metric) => [metric.key, 0]))
  const rows = model.rows.map((row) => ({ ...row, metrics: { ...row.metrics, ...zeros } }))
  const matrix = {
    rows,
    metricRanges: buildMetricRanges(rows, model.definitions),
    metricValueLists: buildMetricValueLists(rows, model.definitions),
  }
  scoped.set(model, { key, matrix })
  return matrix
}

function modelSettings(model: Model, edits: Edits): ScoreMethodSettings {
  const settings = { ...model.settings }
  if (settings.aggregation === 'climateHealthCategories' && edits.categories && validEdits(edits))
    settings.climateHealth = { ...settings.climateHealth, categoryWeights: edits.categories }
  if (edits.additive) settings.aggregation = 'additive'
  if (edits.normal) settings.normalization = edits.normal
  return settings
}
export function modelInput(model: Model, edits = baseEdits) {
  const { paletteProfile } = model
  const weights = editedWeights(model, edits)
  const { rows, metricRanges, metricValueLists } = indexMatrix(model, weights, edits)
  const settings = modelSettings(model, edits)
  return { weights, rows, settings, paletteProfile, metricRanges, metricValueLists, metrics: model.definitions }
}
export function computeScores(model: Model, edits = baseEdits) {
  return scoreProjectRegions(modelInput(model, edits))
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
  const definition = model.definitions.find((d) => d.key === metric.key) ?? metric.key
  const format = (value: number) => formatMetricValue(definition, value)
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
