import type { ProjectLabRecipe } from '@/lib/projectTypes'
import { getStudyAreaLevelLabel } from '@/lib/studyArea/options'
import { regions, type AreaLevel } from '@/lib/mapApps/boundaries'
import { SCORE_BUILDER_EXAMPLES } from '../constants/examples'
import { getScoreDataSourcesForWeights } from '../constants/presets'
import { METRIC_CATEGORY_LABELS, type ScoreDataSource, type ScoreMetricWeightMap } from '../types'
import { AREA_MEASURE_LABEL, AREA_MEASURE_METRICS } from '../constants/areaMeasureMetrics'
import { recipeSlug } from './recipeSlug'

export function getDataSourceLabel(source: ScoreDataSource): string {
  if (source === 'climateHealth') return 'Climate & Health'
  if (source === 'publishedIndex') return 'Published'
  if (source === 'areaMeasure') return AREA_MEASURE_LABEL
  if (source === 'bcEnviroScreen') return 'BC EnviroScreen'
  if (source === 'deprivation') return 'Deprivation'
  if (source === 'airQuality') return 'Air'
  if (source === 'parks') return 'Parks'
  if (source === 'heatShade') return 'Heat/Shade'
  if (source === 'restaurants') return 'Food'
  if (source === 'census') return 'Census'
  if (source === 'bcAssessment') return 'Property'
  if (source === 'crime') return 'Crime'
  if (source === 'transit') return 'Transit'
  if (source === 'walkability') return 'Walk'
  if (source === 'healthyPlanPg') return 'HealthyPlan PG'
  return source
}

/** The sources a recipe reads. Figures from PGMaps' own pages go by the page, which readers know. */
export const sourceLabelsForWeights = (weights: ScoreMetricWeightMap): string[] =>
  getScoreDataSourcesForWeights(weights).flatMap((source) =>
    source === 'areaMeasure'
      ? [
          ...new Set(
            AREA_MEASURE_METRICS.filter((metric) => weights[metric.key]).map(
              (metric) => METRIC_CATEGORY_LABELS[metric.category],
            ),
          ),
        ]
      : [getDataSourceLabel(source)],
  )

export function recipeBoundaryLabel(level: string): string {
  return Object.prototype.hasOwnProperty.call(regions, level)
    ? regions[level as AreaLevel].label
    : getStudyAreaLevelLabel(level)
}

// Keep source names, study areas and project identifiers with the same recipe on all clients.
export const exampleCatalogue = SCORE_BUILDER_EXAMPLES.map((example) => {
  const level = example.boundaryLevel
  const boundary = recipeBoundaryLabel(level)
  const sources = example.dataSources.map(getDataSourceLabel)
  const keywords = [level, boundary, ...sources, ...example.dataSources, example.question, example.description]
  return {
    example,
    boundary,
    sources,
    keywords,
    slug: 'score-example-' + recipeSlug(example.key),
    search: [example.label, ...keywords].join(' ').toLowerCase(),
  }
})

export function exampleGroups(query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  const groups = new Map<string, typeof exampleCatalogue>()
  for (const item of exampleCatalogue) {
    if (!terms.every((term) => item.search.includes(term))) continue
    const group = groups.get(item.boundary)
    if (group) group.push(item)
    else groups.set(item.boundary, [item])
  }
  return Array.from(groups, ([boundary, items]) => ({ boundary, items }))
}

// The first published climate packages omitted this part of the method. Restore
// it only for the original boundary and indicator weights, including cached guides.
export function completeLabRecipe(slug: string, lab: ProjectLabRecipe): ProjectLabRecipe {
  if (lab.aggregation !== 'climateHealthCategories' || lab.climateHealth) return lab
  const recipe = exampleCatalogue.find((entry) => entry.slug === slug)?.example
  if (
    !recipe?.methodSettings?.climateHealth ||
    recipe.boundarySource !== lab.boundarySource ||
    recipe.boundaryLevel !== lab.boundaryLevel
  )
    return lab
  const active = Object.entries(recipe.weights).filter(([, weight]) => weight !== 0)
  if (active.length !== Object.keys(lab.weights).length || active.some(([key, weight]) => lab.weights[key] !== weight))
    return lab
  return { ...lab, climateHealth: recipe.methodSettings.climateHealth }
}
