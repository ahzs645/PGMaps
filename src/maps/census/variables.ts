import type { CensusCategory, CensusCategoryData, CensusVariable } from './types'

export const CENSUS_CATALOG_URL = '/data/census/variables/catalog.json'

export function categoryPath(level: string, id: string) {
  if (!/^[a-z]{2,3}$/.test(level) || !/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('Invalid census category.')
  return '/data/census/variables/' + level + '/' + id + '.json'
}

export function filterVariables(category: CensusCategory, type: CensusVariable['type'] | 'all', search: string) {
  const query = search.trim().toLowerCase()
  return category.variables.filter(
    (v) =>
      (type === 'all' || v.type === type) &&
      (!query || v.label.toLowerCase().includes(query) || v.id.toLowerCase().includes(query)),
  )
}

/**
 * Given category data and a vector ID, returns a map of GeoUID -> value.
 */
export function getVariableValues(
  categoryData: CensusCategoryData | null,
  variableId: string,
): Map<string, number | null> {
  const result = new Map<string, number | null>()
  if (!categoryData) return result

  const vectorIndex = categoryData.vectors.indexOf(variableId)
  if (vectorIndex === -1) return result

  for (const [geoUid, values] of Object.entries(categoryData.data)) {
    result.set(geoUid, values[vectorIndex] ?? null)
  }

  return result
}

/** The vector table may contain more geographic units than the clipped map.
 * Both clients anchor the scale to the whole published vector. */
export function censusExtent(values: Iterable<number | null | undefined>) {
  let min = Infinity,
    max = -Infinity
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) continue
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return min === Infinity ? { min: 0, max: 1 } : { min, max }
}
