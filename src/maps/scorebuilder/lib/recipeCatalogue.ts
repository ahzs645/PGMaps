import { regions, type AreaLevel } from '@/lib/mapApps/boundaries'
import { SCORE_BUILDER_EXAMPLES } from '../constants/examples'
import type { ScoreDataSource } from '../types'
import { recipeSlug } from './recipeSlug'

export function getDataSourceLabel(source: ScoreDataSource): string {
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

// Keep source names, study areas and project identifiers with the same recipe on all clients.
export const exampleCatalogue = SCORE_BUILDER_EXAMPLES.map((example) => {
  const level = example.boundaryLevel
  const boundary = level in regions ? regions[level as AreaLevel].label : level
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
