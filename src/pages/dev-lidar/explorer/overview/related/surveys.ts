// Acquisition dates use the documented point timestamps in UTC. DataCite lists 8 May for the second survey.
export const REVELSTOKE = {
  '3792': {
    id: '3792',
    date: '6 Apr 2024',
    stage: 'Pre-thinning',
    url: 'https://3dtrees.earth/datasets/3792',
    count: 24_348_492,
  },
  '3793': {
    id: '3793',
    date: '10 May 2025',
    stage: 'Post-thinning',
    url: 'https://3dtrees.earth/datasets/3793',
    count: 36_579_544,
  },
} as const
export const COLLECTION = 'https://3dtrees.earth/collections/210'
export const SOURCE = 'https://doi.org/10.5281/zenodo.16413783'
export const LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
export type SurveyId = keyof typeof REVELSTOKE
export function isRevelstoke(id: string): id is SurveyId {
  return id === '3792' || id === '3793'
}
export const hasDates = (ids: readonly string[]) => ids.includes('3792') && ids.includes('3793')

// build_tree_inventory.py assigns each support square an easting index and a northing index
// relative to the same UTM origin. Equal 50 m cell widths give exact grid-centre distances.
const coreId = /^\d{1,3}-\d{1,3}$/
export function nearestCores(id: string, plots: readonly string[]) {
  if (!coreId.test(id)) return []
  const [x, y] = id.split('-').map(Number)
  return Array.from(new Set(plots))
    .filter((key) => key !== id && coreId.test(key))
    .map((key) => {
      const [east, north] = key.split('-').map(Number)
      return { id: key, metres: 50 * Math.hypot(east - x, north - y) }
    })
    .sort((a, b) => a.metres - b.metres || a.id.localeCompare(b.id, 'en', { numeric: true }))
}
