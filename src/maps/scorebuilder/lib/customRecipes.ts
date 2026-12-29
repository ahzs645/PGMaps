import type { MetricRecipe, MetricRecipeFilter } from './metricRecipes'
import { SCORE_METRIC_REGISTRY } from '../constants/metrics'
import { compileMetricExpression } from './bcEnviroScreenFormula'
import { getScoreDataSourcesForWeights } from '../constants/presets'
import type { ScoreMetricWeightMap, ScoreDataSource } from '../types'

export const pointOperations = [
  { value: 'pointCountInPolygon', label: 'Count inside each area', format: 'count' },
  { value: 'pointDensityInPolygon', label: 'Density per km²', format: 'density' },
  { value: 'countWithinCentroidRadius', label: 'Count near the centre', format: 'count' },
  { value: 'accessWithinCentroidRadius', label: 'Access near the centre', format: 'ratio' },
  { value: 'averagePropertyInPolygon', label: 'Average a numeric field', format: 'index' },
] as const

export function registeredRecipe(recipe: MetricRecipe, existing: readonly MetricRecipe[]) {
  const ids = new Set(existing.map((r) => r.id))
  const base = recipe.id || 'custom_metric_' + (existing.length + 1)
  let id = base
  let suffix = 2
  while (ids.has(id) || SCORE_METRIC_REGISTRY.has(id) || id in Object.prototype) id = base + '_' + suffix++
  return { ...recipe, id }
}

export const initialRecipeWeight = (recipe: MetricRecipe) => (recipe.direction === 'higherIsWorse' ? -35 : 35)

// Compile once for the whole boundary using the existing arithmetic parser. No JS code generation on Hermes.
// The browser may restore an older recipe with missing inputs. Preserve its zero fallback.
export function compileCustomFormula(recipe: Pick<MetricRecipe, 'expression'>, keys: readonly string[]) {
  return compileMetricExpression((recipe.expression ?? '').replace(/\*\*/g, '^'), keys)
}

export function recipeKeys(recipes: readonly MetricRecipe[]) {
  return [...SCORE_METRIC_REGISTRY.byKey.keys(), ...recipes.map((r) => r.id)]
}

/** A formula can depend on factors with a zero weight. Request their data as well. */
export function recipeSources(recipes: readonly MetricRecipe[]): ScoreDataSource[] {
  const sources = new Set<ScoreDataSource>()
  const keys = recipeKeys(recipes)
  const inputs: Record<string, number> = {}
  for (const recipe of recipes) {
    if (recipe.source === 'restaurants' || recipe.source === 'census') sources.add(recipe.source)
    if (recipe.source.startsWith('healthyplanPg.')) sources.add('healthyPlanPg')
    if (recipe.operation === 'derivedExpression') {
      try {
        for (const key of compileCustomFormula(recipe, keys).variables) inputs[key] = 1
      } catch {
        // Older links may name a metric that is no longer available.
      }
    }
  }
  for (const source of getScoreDataSourcesForWeights(inputs as ScoreMetricWeightMap)) sources.add(source)
  return [...sources]
}

export function slugifyMetricId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(?=[0-9])/, 'm_')
    .slice(0, 48)
}

export const pointFilterOperators = [
  { value: 'equals', label: 'Equals', symbol: '=' },
  { value: 'in', label: 'One of', symbol: 'in' },
  { value: 'exists', label: 'Exists', symbol: 'exists' },
  { value: 'notEquals', label: 'Does not equal', symbol: '≠' },
  { value: 'notIn', label: 'None of', symbol: 'not in' },
] as const

export type PointFilterDraft = { field: string; operator: MetricRecipeFilter['operator']; value: string }

export function pointFilterDraft(filter?: MetricRecipeFilter): PointFilterDraft {
  return { field: filter?.field ?? '', operator: filter?.operator ?? 'equals', value: String(filter?.value ?? '') }
}

export function pointFilters(drafts: readonly PointFilterDraft[]): MetricRecipeFilter[] | undefined {
  const filters = drafts.flatMap(({ field, operator, value }) =>
    field.trim()
      ? [
          {
            field: field.trim(),
            operator,
            value: parseFilterValue(value, operator),
          },
        ]
      : [],
  )
  return filters.length ? filters : undefined
}

export function parseFilterValue(value: string, operator: string) {
  if (operator === 'exists') return undefined
  if (operator === 'in' || operator === 'notIn') {
    return value
      .split(',')
      .map((entry) => parseFilterScalar(entry.trim()))
      .filter((entry) => entry !== '')
  }
  return parseFilterScalar(value.trim())
}

function parseFilterScalar(value: string): string | number | boolean {
  if (value === 'true') return true
  if (value === 'false') return false
  const numeric = Number(value)
  return value !== '' && Number.isFinite(numeric) ? numeric : value
}

export function parseCustomMetricRecipes(value: string | null): MetricRecipe[] {
  if (!value) return []
  try {
    const decoded = decodeURIComponent(value)
    const parsed = JSON.parse(decoded)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((recipe): recipe is MetricRecipe => {
      return (
        recipe &&
        typeof recipe.id === 'string' &&
        typeof recipe.label === 'string' &&
        typeof recipe.source === 'string' &&
        typeof recipe.operation === 'string'
      )
    })
  } catch {
    return []
  }
}

export function encodeCustomMetricRecipes(recipes: MetricRecipe[]): string {
  return encodeURIComponent(JSON.stringify(recipes))
}

export function parseCustomMetricWeights(value: string | null): Record<string, number> {
  if (!value) return {}
  try {
    const parsed = JSON.parse(decodeURIComponent(value))
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.entries(parsed)
        .map(([key, raw]) => [key, Math.max(-100, Math.min(100, Math.round(Number(raw))))] as const)
        .filter(([, weight]) => Number.isFinite(weight)),
    )
  } catch {
    return {}
  }
}

export function encodeCustomMetricWeights(weights: ScoreMetricWeightMap, recipes: MetricRecipe[]): string {
  const customWeights = Object.fromEntries(
    recipes.map((recipe) => [recipe.id, weights[recipe.id] ?? 0]).filter(([, value]) => value !== 0),
  )
  return encodeURIComponent(JSON.stringify(customWeights))
}
