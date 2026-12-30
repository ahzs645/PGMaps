import { toByteArray } from 'base64-js'
import { gunzipSync, strFromU8 } from 'fflate'
import { regions, type LabLevel } from '@/lib/mapApps/boundaries'
import { openingViews } from '@/lib/mapApps/defaults'
import type { Place } from '@/lib/mapApps/places'
import { decodeWeightsFromParams, encodeWeightsToParams } from '@/maps/scorebuilder/constants/params'
import { getScorePaletteProfile } from '@/maps/scorebuilder/constants/palettes'
import { computeCorrelation } from '@/maps/scorebuilder/lib/correlation'
import { correlationColors, densityColors } from '@/maps/scorebuilder/lib/lensColors'
import { LAB_URL_PARAMS, type ScoreLabKind, type CorrelateClusterVariable } from '@/maps/scorebuilder/lib/labs'
import { SCORE_METRIC_REGISTRY } from '@/maps/scorebuilder/constants/metrics'
import {
  getMetricFormat,
  getMetricLabel,
  formatMetricValue,
  metricToDataSource,
  SPARSE_DENSITY_METRICS,
} from '@/maps/scorebuilder/lib/metrics'
import { withoutUnmeasured } from '@/maps/scorebuilder/lib/unmeasured'
import { additionalMetricSources } from '@/maps/scorebuilder/constants/presets'
import { scoreScale } from '@/maps/scorebuilder/lib/scoreScale'
import { summarizeScores } from '@/maps/scorebuilder/lib/scoreSummaries'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import type { ScoreMetricKey } from '@/maps/scorebuilder/types'
import {
  baseEdits,
  methods,
  computeScores,
  editedWeights,
  hasJoinedValues,
  labSources,
  measuredFactors,
  prepareModel,
  type Edits,
  type Model,
} from '../projects/model'
import snapshot from './labInputs.generated'
import { acceptsStudy, boundaryRegion, projectStudy } from '../projects/projectStudy'
import {
  encodeCustomMetricRecipes,
  encodeCustomMetricWeights,
  parseCustomMetricRecipes,
  parseCustomMetricWeights,
} from '@/maps/scorebuilder/lib/customRecipes'

export type LabSelection = {
  edits: Edits
  sparse: boolean
  density: ScoreMetricKey
  x: ScoreMetricKey
  y: ScoreMetricKey
  style: 'bivariate' | 'residual'
  clusters: boolean
  clusterVariable: CorrelateClusterVariable
  fdr: boolean
}
const opening = openingViews.labs
export const labDefaults: LabSelection = {
  edits: baseEdits,
  sparse: false,
  density: opening.density,
  x: opening.x,
  y: opening.y,
  style: 'bivariate',
  clusters: false,
  clusterVariable: 'y',
  fdr: false,
}
export const labDate = snapshot.date

/** The snapshot holds the datasets the web Labs open with. A composite that also reads another one,
 * as the shade gap reads tree canopy and deprivation, was captured without it and is not offered. */
function withoutPartlyCaptured(keys: ScoreMetricKey[]) {
  const sourceOf = (key: ScoreMetricKey) => metricToDataSource(SCORE_METRIC_REGISTRY.get(key)?.category ?? '')
  const captured = new Set(keys.filter((key) => !additionalMetricSources(key).length).map(sourceOf))
  return keys.filter((key) => [sourceOf(key), ...additionalMetricSources(key)].every((source) => captured.has(source)))
}

/** Measured inputs always span the full study area, including polygons omitted
 * by the current search and low-coverage filter. Never use a score as an input. */
export function prepareLab(level: LabLevel, kind: ScoreLabKind, features: GeoJSON.Feature[]) {
  const area = regions[level]
  const input = snapshot.data[level]
  const { settings, weights, ...packed } = JSON.parse(strFromU8(gunzipSync(toByteArray(input.inputs)))) as Pick<
    Model,
    'rows' | 'settings' | 'weights'
  >
  // The same rule as the web: only the Index Lab reads an average of nothing as 0.
  const rows = kind === 'index' ? packed.rows : withoutUnmeasured(packed.rows)
  const available = withoutPartlyCaptured(measuredFactors(rows))
  const model = prepareModel(
    'index-lab-' + level.toLowerCase(),
    {
      weights,
      settings,
      mergedLabSources: kind === 'index',
      paletteProfile: getScorePaletteProfile(null, opening.recipe),
      recipe: undefined,
      reference: input.index.map(([id, n]) => [id, n]),
    },
    rows,
    available,
  )
  const boundaries = features.map(({ properties: p, geometry }) => ({
    id: String(p![area.id]),
    title: String(p![area.name] || p![area.id]),
    geometry,
    layer: area.label,
  }))
  const density = available.filter((k) => getMetricFormat(k) === 'density')
  const geometry = new Map(boundaries.map((b) => [b.id, b.geometry]))
  const spatial = rows.flatMap((row) => {
    const region = boundaryRegion(row.region, geometry.get(sourceId(row)))
    return region ? [region] : []
  })
  return { level, kind, model, available, density, boundaries, spatial, captured: labDate }
}
export type LabInput = ReturnType<typeof prepareLab>

function display(key: ScoreMetricKey) {
  const format = getMetricFormat(key)
  const label = getMetricLabel(key)
  if (format === 'density')
    return SPARSE_DENSITY_METRICS.has(key)
      ? { label, unit: 'per 1,000 km²', factor: 1000 }
      : { label, unit: 'per km²', factor: 1 }
  if (key === 'crimePerCapita') return { label, unit: 'per 1,000 residents', factor: 1000 }
  if (format === 'ratio' || format === 'percent') return { label, unit: '%', factor: 100 }
  if (format === 'minutes') return { label, unit: 'min', factor: 1 }
  return { label, unit: '', factor: 1 }
}
const sourceId = (row: { region: { id: string } }) => row.region.id.split(':').at(-1)!
const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })

/** Keep derived values alongside their exact units so saved areas, the legend
 * and exported table do not silently fall back to the default lens. */
export function calculateLab(
  input: LabInput,
  selection: LabSelection = labDefaults,
  model = projectStudy(input.model, undefined, undefined, selection.edits.recipes),
) {
  const { level, kind, boundaries } = input
  const { rows, metricRanges } = model
  const { edits, sparse, style, density, x, y } = selection
  const ix = kind === 'index',
    pair = kind === 'correlate'
  const key = pair ? x : density
  const first = display(key),
    second = display(y)
  const ranking = ix ? visibleRankings(computeScores(model, edits), !sparse) : []
  const activeFactors = ix ? model.definitions.filter(({ key }) => edits.weights[key] ?? model.weights[key]) : []
  const ranks = new Map(ranking.map((r) => [r.region.id, r]))
  const scale = scoreScale(model.paletteProfile, model.settings, summarizeScores(ranking))
  const correlation = pair ? computeCorrelation(rows, x, y) : undefined
  const points = new Map(correlation?.points.map((p) => [p.regionId, p]))
  const fills = correlation ? correlationColors(style, correlation) : ix ? {} : densityColors(key, metricRanges, rows)
  const mapped = new Map(rows.map((row) => [sourceId(row), row]))
  const title = ix
    ? edits === baseEdits
      ? opening.index
      : 'Edited index'
    : pair
      ? first.label + ' vs ' + second.label
      : first.label
  const axis = ix
    ? { title, unit: '' }
    : pair
      ? { title, unit: first.unit, x: first.label, y: second.label, yUnit: second.unit, residual: style === 'residual' }
      : { title, unit: first.unit }
  const places: Place[] = boundaries.map(({ id, ...place }) => {
    const row = mapped.get(id)
    const score = row && ranks.get(row.region.id)
    const point = row && points.get(row.region.id)
    const raw = pair ? point?.x : row?.metrics[key]
    const value = ix ? (score?.score ?? null) : raw != null && Number.isFinite(raw) ? raw * first.factor : null
    const color = score ? scale.color(score.score) : row && value != null ? fills[row.region.id] : undefined
    const detail = score
      ? [
          title + ' · ' + format(score.score) + ' / 100',
          'Rank · ' + score.rank + ' of ' + ranking.length,
          'Coverage · ' + Math.round(100 * score.dataCoverageScore) + '%',
          ...activeFactors.map((factor) => factor.label + ' · ' + formatMetricValue(factor, score.metrics[factor.key])),
        ]
      : value == null
        ? [ix && row ? 'Below the coverage threshold' : 'No measurement for this area']
        : [
            first.label + ' · ' + formatMetricValue(key, raw!),
            ...(point
              ? [
                  second.label + ' · ' + formatMetricValue(y, point.y),
                  'Residual · ' + format(point.residual * second.factor) + ' ' + second.unit,
                ]
              : []),
          ]
    return {
      ...place,
      color,
      detail,
      facts: {
        boundary: level,
        lab: {
          kind,
          value,
          id,
          axis,
          y: point ? point.y * second.factor : undefined,
          residual: point ? point.residual * second.factor : undefined,
        },
      },
    }
  })
  const measured = places.filter((p) => p.facts!.lab!.value !== null)
  if (!measured.length && !boundaries.some((b) => mapped.has(b.id)))
    throw Error('The lab snapshot no longer matches these areas.')
  const note = title + ' · PGMaps-derived · ' + labDate + ' · ' + measured.length + ' of ' + places.length + ' areas'
  return { places, note, ranking, correlation }
}

export function labLinkDetails(input: LabInput, selection: LabSelection) {
  const joined = input.kind === 'index' && hasJoinedValues(selection.edits)
  return {
    joined,
    label: joined
      ? 'Share starting model link'
      : input.kind === 'index'
        ? 'Share recipe link'
        : 'Share lab settings link',
    detail: joined
      ? 'The link opens the starting model. Use a ranked export to share results calculated with local values.'
      : 'Field inputs from ' + input.captured + '. The link uses current web data, so results may differ.',
  }
}

/** Use the browser's metric IDs and weight encoding. Share no location rows. */
export function labWebLink(url: string, input: LabInput, selection: LabSelection, active?: Model) {
  const page = new URL(url)
  const params = page.searchParams
  const { model, level, kind } = input
  // A previously shared URL may still contain settings the user switched
  // off. Replace the lab parameters while preserving camera and location.
  for (const key of Object.values(LAB_URL_PARAMS)) params.delete(key)
  params.delete('cw')
  params.delete('recipes')
  params.set('src', model.rows[0].region.source)
  params.set('level', level)
  if (kind === 'index') {
    // Local point values and their dependent formulas must never enter a shared URL.
    const shared = hasJoinedValues(selection.edits) ? baseEdits : selection.edits
    const custom = shared.recipes
    const portable = custom?.length
    const weights = editedWeights(
      portable ? (active ?? projectStudy(model, undefined, undefined, custom)) : model,
      shared,
    )
    const sources = labSources(weights, shared)
    if (portable) {
      const recipes = custom.map((c) => c.recipe)
      params.set('recipes', encodeCustomMetricRecipes(recipes))
      params.set('cw', encodeCustomMetricWeights(weights, recipes))
    }
    params.set('w', encodeWeightsToParams(weights))
    params.set('ds', [...sources].join(','))
    params.set('norm', shared.normal ?? model.settings.normalization)
    params.set('agg', shared.additive ? 'additive' : model.settings.aggregation)
    params.set('missing', model.settings.missingData)
    params.set('vis', model.settings.visualOutput)
    params.set('cscale', model.settings.mapColorScale)
    params.set('networks', 'all')
    params.set('pal', model.paletteProfile.key)
  } else if (kind === 'density') params.set(LAB_URL_PARAMS.densityMetric, selection.density)
  else {
    params.set(LAB_URL_PARAMS.correlateMetricX, selection.x)
    params.set(LAB_URL_PARAMS.correlateMetricY, selection.y)
    params.set(LAB_URL_PARAMS.correlateVisStyle, selection.clusters ? 'clusters' : selection.style)
    if (selection.clusters) params.set(LAB_URL_PARAMS.correlateClusterVariable, selection.clusterVariable)
  }
  if (kind !== 'correlate' && selection.clusters) params.set(LAB_URL_PARAMS.clusterMap, 'clusters')
  if (selection.clusters && selection.fdr) params.set(LAB_URL_PARAMS.clusterFdr, '1')
  return page.toString()
}

/** Restore only recipes supported by this geography. Applying a subset of
 * weights would produce credible-looking scores for a different model. */
export function readLabSelection(input: LabInput, params: URLSearchParams): LabSelection | undefined {
  const { model, kind } = input
  if (params.has('src') && params.get('src') !== model.rows[0].region.source) return
  if (params.has('level') && params.get('level') !== input.level) return
  const mode = params.get(LAB_URL_PARAMS.correlateVisStyle)
  const variable = params.get(LAB_URL_PARAMS.correlateClusterVariable)
  const next: LabSelection = {
    ...labDefaults,
    clusters: kind === 'correlate' ? mode === 'clusters' : params.get(LAB_URL_PARAMS.clusterMap) === 'clusters',
    fdr: params.get(LAB_URL_PARAMS.clusterFdr) === '1',
    clusterVariable: variable === 'x' || variable === 'residual' ? variable : 'y',
  }
  if (kind === 'index') {
    const normal = params.get('norm')
    const agg = params.get('agg')
    if (normal && !Object.hasOwn(methods, normal)) return
    if (agg && agg !== model.settings.aggregation && agg !== 'additive') return
    if (params.has('missing') && params.get('missing') !== model.settings.missingData) return
    const weights = params.has('w') ? decodeWeightsFromParams(params.get('w')!) : model.weights
    if (!weights) return
    const recipes = parseCustomMetricRecipes(params.get('recipes'))
    const userWeights = parseCustomMetricWeights(params.get('cw'))
    if (params.has('recipes') && (!recipes.length || recipes.some((r) => r.operation !== 'derivedExpression'))) return
    if (Object.keys(userWeights).some((id) => !recipes.some((r) => r.id === id))) return
    if (!Object.values(weights).some(Boolean) && !Object.values(userWeights).some(Boolean)) return
    const keys = new Set<string>(model.factors.map((f) => f.key))
    if (Object.entries(weights).some(([key, value]) => value && !keys.has(key))) return
    const changed = Object.fromEntries(
      model.factors.flatMap(({ key }) => (weights[key] !== model.weights[key] ? [[key, weights[key]]] : [])),
    )
    if (
      recipes.length ||
      Object.keys(changed).length ||
      (normal && normal !== model.settings.normalization) ||
      (agg && agg !== model.settings.aggregation)
    )
      next.edits = {
        weights: { ...changed, ...userWeights },
        ...(recipes.length ? { recipes: recipes.map((recipe) => ({ recipe })) } : {}),
        normal: (normal ?? model.settings.normalization) as Edits['normal'],
        additive: agg === 'additive',
      }
    if (!acceptsStudy(model, next.edits, labDate)) return
  } else if (kind === 'density') {
    const metric = params.get(LAB_URL_PARAMS.densityMetric) ?? next.density
    const supported = input.density.find((k) => k === metric)
    if (!supported) return
    next.density = supported
  } else {
    const x = input.available.find((k) => k === (params.get(LAB_URL_PARAMS.correlateMetricX) ?? next.x))
    const y = input.available.find((k) => k === (params.get(LAB_URL_PARAMS.correlateMetricY) ?? next.y))
    if (!x || !y || x === y) return
    next.x = x
    next.y = y
    if (mode === 'residual') next.style = 'residual'
  }
  return next
}
