import {
  compileCustomFormula,
  initialRecipeWeight,
  registeredRecipe,
  pointOperations,
} from '@/maps/scorebuilder/lib/customRecipes'
import { metricRecipeToDefinition } from '@/maps/scorebuilder/lib/metricDefinitions'
import { validateMetricRecipe, type MetricRecipe } from '@/maps/scorebuilder/lib/metricRecipes'
import { SCORE_BUILDER_DATASETS } from '@/maps/scorebuilder/lib/datasetCatalog'
import { SCORE_METRIC_REGISTRY } from '@/maps/scorebuilder/constants/metrics'
import type { Edits, Model } from './model'

// Derived columns are recomputed in recipe order. Other recipes retain the joined
// measurements only, never the selected file or the original point coordinates.
export type RecipeColumn = { recipe: MetricRecipe; values?: Record<string, number> }

export function validRecipeColumns(columns: RecipeColumn[]): boolean {
  if (!Array.isArray(columns)) return false
  const ids = new Set<string>()
  return columns.every((c) => {
    const r = c?.recipe
    if (
      !r ||
      typeof r.id !== 'string' ||
      !/^[A-Za-z_][A-Za-z0-9_]*$/.test(r.id) ||
      Object.hasOwn(Object.prototype, r.id) ||
      r.id === 'fieldPointCount' ||
      SCORE_METRIC_REGISTRY.has(r.id) ||
      ids.has(r.id)
    )
      return false
    ids.add(r.id)
    if (
      typeof r.label !== 'string' ||
      typeof r.source !== 'string' ||
      (r.expression != null && typeof r.expression !== 'string') ||
      !['count', 'density', 'ratio', 'percent', 'index'].includes(r.format) ||
      !['higherIsBetter', 'higherIsWorse'].includes(r.direction) ||
      !['official', 'proxy', 'experimental'].includes(r.proxyLevel) ||
      (r.filters !== undefined &&
        (!Array.isArray(r.filters) ||
          r.filters.some(
            (f) =>
              !f ||
              typeof f.field !== 'string' ||
              !['equals', 'notEquals', 'in', 'notIn', 'exists'].includes(f.operator),
          ))) ||
      (r.caveats !== undefined && !Array.isArray(r.caveats)) ||
      !validateMetricRecipe(r).ok
    )
      return false
    if (r.operation === 'derivedExpression') return r.source === 'custom' && c.values === undefined
    if (
      !c.values ||
      typeof c.values !== 'object' ||
      Array.isArray(c.values) ||
      !Object.values(c.values).every(Number.isFinite)
    )
      return false
    if (r.operation === 'censusVariable') return r.source === 'census'
    return (
      pointOperations.some((x) => x.value === r.operation) &&
      (r.source === 'user.field' ||
        r.source === 'restaurants' ||
        SCORE_BUILDER_DATASETS.some((d) => d.id === r.source && d.id.startsWith('healthyplanPg.')))
    )
  })
}

export function recipePlan(model: Model, columns: RecipeColumn[], points = false) {
  const keys = model.factors.map((f) => f.key)
  if (points) keys.push('fieldPointCount')
  return columns.map(({ recipe, values }) => {
    const definition = metricRecipeToDefinition(recipe)
    const formula = recipe.operation === 'derivedExpression' ? compileCustomFormula(recipe, keys) : undefined
    if (
      !formula &&
      (!values ||
        Object.keys(values).length !== model.rows.length ||
        model.rows.some(({ region }) => !Object.hasOwn(values, region.id)))
    )
      throw Error('The data does not match these areas. Import it again for this boundary.')
    if (recipe.source === 'census' && !['da', 'ct'].includes(model.rows[0].region.level))
      throw Error('Choose local census tracts or dissemination areas for census variables.')
    keys.push(recipe.id)
    return { definition, values, formula }
  })
}

export function editRecipe(model: Model, edits: Edits, column: RecipeColumn | undefined, replace?: string): Edits {
  const previous = edits.recipes ?? []
  const columns = previous.slice()
  const weights = { ...edits.weights }
  const index = replace ? previous.findIndex((c) => c.recipe.id === replace) : -1
  if (column) {
    const recipe =
      index >= 0
        ? { ...column.recipe, id: replace! }
        : registeredRecipe(
            column.recipe,
            previous.map((c) => c.recipe),
          )
    const next = { ...column, recipe }
    if (index >= 0) columns[index] = next
    else columns.push(next)
    if (index < 0 || previous[index].recipe.direction !== recipe.direction)
      weights[recipe.id] = initialRecipeWeight(recipe)
  } else if (index >= 0) {
    columns.splice(index, 1)
    delete weights[replace!]
  }
  if (!validRecipeColumns(columns)) throw Error('Check the recipe name, source and operation.')
  const plan = recipePlan(model, columns, !!edits.points)
  if (
    !model.factors.some((f) => weights[f.key] ?? model.weights[f.key]) &&
    !plan.some((p) => weights[p.definition.key]) &&
    !weights.fieldPointCount
  )
    throw Error('Include another factor first.')
  if (column?.recipe.operation === 'derivedExpression') {
    const target = index >= 0 ? index : columns.length - 1
    const formula = plan[target].formula!
    if (!formula.variables.length) throw Error('Add at least one factor to the formula.')
    if (
      !model.rows.some((row) => {
        const data = { ...row.metrics }
        if (edits.points) data.fieldPointCount = edits.points[row.region.id]
        for (const entry of plan.slice(0, target))
          data[entry.definition.key] = entry.formula?.evaluate(data) ?? entry.values?.[row.region.id] ?? 0
        return formula.evaluate(data) != null
      })
    )
      throw Error('This formula has no finite values in the study area.')
  }
  return { ...edits, weights, recipes: columns.length ? columns : undefined }
}
