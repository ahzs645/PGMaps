import area from '@turf/area'
import { featuresBounds, type ViewportBounds } from '@/lib/featureBounds'
import { rowsInView } from '@/lib/mapApps/table'
import { pointValues } from './recipeInputs'
import { metricRecipeToDefinition } from '@/maps/scorebuilder/lib/metricDefinitions'
import { type MetricRecipe } from '@/maps/scorebuilder/lib/metricRecipes'
import { buildMetricRanges, buildMetricValueLists } from '@/maps/scorebuilder/lib/scoring'
import { parseUserDatasetText } from '@/maps/scorebuilder/lib/parseUserDataset'
import type { ScoreBuilderRegion } from '@/maps/scorebuilder/types'
import { type Edits, type Model, inputsDate, validEdits } from './model'
import type { PaintedLayer } from './sources'
import { recipePlan, type RecipeColumn } from './recipeColumns'

const countRecipe: MetricRecipe = {
  id: 'fieldPointCount',
  label: 'Imported point count',
  source: 'user.field',
  operation: 'pointCountInPolygon',
  direction: 'higherIsBetter',
  format: 'count',
  proxyLevel: 'experimental',
}
export const countMetric = metricRecipeToDefinition(countRecipe)

/** Match saved edits to the same input snapshot and to *all* region ids. A
 * partial join would silently change both the scores and the percentiles. */
export function acceptsStudy(model: Model, saved: Edits, standaloneDate?: string) {
  if (!validEdits(saved) || (saved.captured && saved.captured !== (standaloneDate ?? inputsDate()))) return false
  if (standaloneDate && (saved.study || saved.points || saved.boundary)) return false
  if (saved.boundary && saved.boundary !== model.slug) return false
  if (
    (saved.recipes?.length || saved.points) &&
    !saved.additive &&
    !['additive', 'geometric'].includes(model.settings.aggregation)
  )
    return false
  const keys = new Set(model.factors.map(({ key }) => key))
  if (saved.points) keys.add(countMetric.key)
  try {
    for (const { definition } of recipePlan(model, saved.recipes ?? [], !!saved.points)) keys.add(definition.key)
  } catch {
    return false
  }
  if (Object.keys(saved.weights).some((key) => !keys.has(key))) return false
  if (![...keys].some((key) => saved.weights[key] ?? model.weights[key])) return false
  if (!saved.study && !saved.points) return true
  const ids = new Set(model.rows.map(({ region }) => region.id))
  return (
    (!saved.study || saved.study.every((id) => ids.has(id))) &&
    (!saved.points ||
      (Object.keys(saved.points).length === ids.size && Object.keys(saved.points).every((id) => ids.has(id))))
  )
}

/** Rebuild normalization only when a study area or data column changes.
 * Ordinary weight edits and the low-coverage filter use these tables unchanged. */
export function projectStudy(
  model: Model,
  study?: string[],
  points?: Record<string, number>,
  recipes?: RecipeColumn[],
): Model {
  if (!study && !points && !recipes?.length) return model
  const selected = study && new Set(study)
  let rows = selected ? model.rows.filter(({ region }) => selected.has(region.id)) : model.rows
  const plan = recipePlan(model, recipes ?? [], !!points)
  const custom = [...(points ? [countMetric] : []), ...plan.map(({ definition }) => definition)]
  if (custom.length)
    rows = rows.map((row) => {
      const metrics = { ...row.metrics }
      if (points) metrics[countMetric.key] = points[row.region.id]
      for (const { definition, values, formula } of plan)
        metrics[definition.key] = formula?.evaluate(metrics) ?? values?.[row.region.id] ?? 0
      return { ...row, metrics }
    })
  const definitions = [...model.definitions, ...custom]
  return {
    ...model,
    rows,
    definitions,
    factors: [...model.factors, ...custom.map(({ key, label }) => ({ key, label }))],
    weights: { ...model.weights, ...Object.fromEntries(custom.map(({ key }) => [key, 0])) },
    metricRanges: buildMetricRanges(rows, definitions),
    metricValueLists: buildMetricValueLists(rows, definitions),
  }
}

export function boundaryRegion(region: ScoreBuilderRegion, geometry?: GeoJSON.Geometry | null) {
  if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return
  const feature: ScoreBuilderRegion['feature'] = { type: 'Feature', geometry, properties: {} }
  const bounds = featuresBounds([feature])
  if (bounds)
    return {
      ...region,
      code: region.id.split(':').at(-1)!,
      feature,
      bounds,
      areaKm2: area(feature) / 1_000_000,
    }
}

export function layerBoundaries(model: Model, layer: PaintedLayer) {
  const map = new Map<string, GeoJSON.Polygon | GeoJSON.MultiPolygon>()
  for (const { geometry, properties } of layer.source?.features ?? []) {
    const code = String(properties?.[layer.style.layer.idProperty])
    if (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') {
      if (map.has(code)) throw Error('Duplicate area code in the map. Reload the project.')
      map.set(code, geometry)
    }
  }
  return model.rows.map(({ region }) => {
    const code = region.id.split(':').at(-1)!
    const matched = boundaryRegion(region, map.get(code))
    if (!matched) throw Error('The map boundaries no longer match these inputs. Reload the project.')
    return matched
  })
}

export function studyInView(model: Model, layer: PaintedLayer, bounds: ViewportBounds) {
  return rowsInView(layerBoundaries(model, layer), bounds, { getRowBounds: (region) => region.bounds }).map(
    ({ id }) => id,
  )
}

/** Use the exact parser and point-in-polygon recipe as Index Lab. Only a
 * count for each region survives the file picker, even in a saved edit. */
export async function importPointCounts(
  model: Model,
  layer: PaintedLayer,
  text: string,
  name: string,
  signal: AbortSignal,
) {
  const parsed = parseUserDatasetText(text, name)
  const result = await pointValues(countRecipe, layerBoundaries(model, layer), parsed.collection, signal)
  if (result) return { counts: result.values, matched: result.matched, warnings: parsed.warnings }
}
