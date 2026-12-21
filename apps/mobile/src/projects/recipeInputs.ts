import type { ScoreBuilderRegion } from '@/maps/scorebuilder/types'
import type { CensusCategoryData } from '@/maps/census/types'
import {
  censusVariableDataPath,
  computeCensusMetricValue,
  getCensusRecipeCategories,
} from '@/maps/scorebuilder/lib/censusComposer'
import { SCORE_BUILDER_DATASETS } from '@/maps/scorebuilder/lib/datasetCatalog'
import { PointGrid } from '@/maps/scorebuilder/lib/pointGrid'
import {
  computePointMetricRecipe,
  pointRecordsFromFeatureCollection,
  type MetricRecipe,
} from '@/maps/scorebuilder/lib/metricRecipes'
import { foodPremises } from './indexPoints'
import type { Reader } from '../maps/source'
import type { Model } from './model'

export async function censusValues(
  recipe: MetricRecipe,
  model: Model,
  source: Reader,
): Promise<Record<string, number>> {
  const { level, source: kind } = model.rows[0].region
  if (kind !== 'census' || (level !== 'da' && level !== 'ct'))
    throw Error('Choose local census tracts or dissemination areas first.')
  const categories: Record<string, CensusCategoryData> = {}
  for (const category of getCensusRecipeCategories([recipe])) {
    const table = await source.json<CensusCategoryData>(censusVariableDataPath(level, category))
    if (!Array.isArray(table.vectors) || !table.data) throw Error('Census variables are unavailable.')
    categories[category] = table
  }
  for (const ref of [recipe.censusNumerator, recipe.censusDenominator]) {
    if (!ref) continue
    const table = categories[ref.category]
    const index = table.vectors.indexOf(ref.vector)
    if (
      index < 0 ||
      !model.rows.some(({ region }) => Number.isFinite(table.data[region.id.split(':').at(-1)!]?.[index]))
    )
      throw Error('This variable is unavailable for these census areas.')
  }
  return Object.fromEntries(
    model.rows.map(({ region }) => [region.id, computeCensusMetricValue(recipe, region.id, categories)]),
  )
}

export async function pointSource(recipe: MetricRecipe, source: Reader) {
  if (recipe.source === 'restaurants') return foodPremises(source)
  const dataset = SCORE_BUILDER_DATASETS.find((d) => d.id === recipe.source && d.id.startsWith('healthyplanPg.'))
  if (!dataset?.path) throw Error('Choose a supported point data source.')
  return source.json<GeoJSON.FeatureCollection>(dataset.path)
}

export async function pointValues(
  recipe: MetricRecipe,
  regions: ScoreBuilderRegion[],
  collection: GeoJSON.FeatureCollection,
  signal: AbortSignal,
) {
  const records = pointRecordsFromFeatureCollection(collection)
  if (!records.length) throw Error('No usable points were found.')
  if (
    recipe.operation === 'averagePropertyInPolygon' &&
    !records.some((p) => {
      const cell = p.properties[recipe.propertyField ?? '']
      return cell != null && cell !== '' && Number.isFinite(Number(cell))
    })
  )
    throw Error('Choose a numeric field for the average.')
  const grid = new PointGrid(records, (p) => [p.longitude, p.latitude])
  const radius = recipe.operation === 'countWithinCentroidRadius' || recipe.operation === 'accessWithinCentroidRadius'
  const values: Record<string, number> = {}
  let matched = 0,
    last = Date.now()
  for (const region of regions) {
    if (Date.now() - last > 16) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      last = Date.now()
    }
    if (signal.aborted) return
    // The centroid is inside the bounding box, but its buffer may extend outside it.
    // Widen candidates conservatively. The shared recipe applies the precise distance test.
    const [w, s, e, n] = region.bounds
    const dy = radius ? (recipe.radiusMeters ?? 0) / 110000 : 0
    const maxLat = Math.max(Math.abs(s), Math.abs(n)) + dy
    const dx = maxLat >= 90 ? 360 : dy / Math.cos((maxLat * Math.PI) / 180)
    const nearby = radius && (w - dx < -180 || e + dx > 180) ? records : grid.near([w - dx, s - dy, e + dx, n + dy])
    const result = computePointMetricRecipe(recipe, [region], nearby)[0]
    if (result.matchedFeatureCount) matched++
    values[region.id] = result.value
  }
  if (!matched) throw Error('No points fall inside the project boundaries or match the filter.')
  return { values, matched }
}
