import { categoryPath } from '../variables'
import { useFetchData } from '@/hooks/useFetchData'
import type { CensusCategoryData, CensusHierarchyLevel } from '../types'

/**
 * Fetches census variable data for a specific category and geographic level.
 * useFetchData's module-level cache makes switching back to a previously
 * loaded category instant, and keys requests by URL so a slow response for an
 * abandoned category cannot land over the current one.
 */
export function useCensusVariableData(level: CensusHierarchyLevel, categoryId: string | null) {
  return useFetchData<CensusCategoryData>(categoryId ? categoryPath(level, categoryId) : null)
}
