import { colorForKey } from '@/lib/color'

export const ALL_CATEGORIES = 'all'
export const ALL_OBJECTS = 'all'
export interface LitterTags {
  categoryNames: string[]
  objectNames: string[]
  litterCount: number
}
type LitterRecord = { properties: Pick<LitterTags, 'categoryNames'> & Partial<LitterTags> }
const CATEGORY_COLORS: Record<string, string> = {
  alcohol: '#7c3aed',
  art: '#db2777',
  brands: '#0f766e',
  coffee: '#92400e',
  dumping: '#475569',
  food: '#f97316',
  industrial: '#4d7c0f',
  other: '#64748b',
  plastic: '#2563eb',
  sanitary: '#be123c',
  smoking: '#dc2626',
  softdrinks: '#0891b2',
  marine: '#1d4ed8',
  // About a fifth of records carry no tag. Neutral, as the food map's "Not
  // inspected" wedge is, so missing data does not read as a real category.
  unknown: '#9ca3af',
}

/** Heatmap density stops above the transparent floor, shared with the legend for the same reason. */
export const HEATMAP_RAMP = ['#fde68a', '#fb923c', '#ef4444', '#7f1d1d'] as const

const FALLBACK_COLORS = ['#0d9488', '#9333ea', '#ca8a04', '#0369a1', '#be185d', '#65a30d', '#ea580c', '#4f46e5']

export function getCategoryColor(category: string): string {
  return colorForKey(category, CATEGORY_COLORS, FALLBACK_COLORS)
}

// OpenLitterMap ships raw snake_case / lowercase tags (e.g. "beer_can",
// "softdrinks"). These overrides cover names that a plain title-casing pass
// would leave awkward; everything else falls through to the generic formatter.
const LITTER_NAME_OVERRIDES: Record<string, string> = {
  softdrinks: 'Soft drinks',
  petfood: 'Pet food',
  fastfood: 'Fast food',
  dogpoo: 'Dog waste',
  dumping: 'Illegal dumping',
  ppe: 'PPE',
  sup: 'Single-use plastic',
  tv: 'TV',
  diy: 'DIY',
  bbq: 'BBQ',
  other: 'Other',
}

/** Turn a raw litter tag into a human-readable label without losing its identity. */
export function formatLitterName(name: string | null | undefined): string {
  if (!name) return 'Unknown'
  const key = name.trim().toLowerCase()
  if (LITTER_NAME_OVERRIDES[key]) return LITTER_NAME_OVERRIDES[key]
  const spaced = name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!spaced) return 'Unknown'
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Join a list of raw litter tags into a display string, formatting each. */
export function formatLitterNames(names: string[] | null | undefined, fallback = 'Unknown'): string {
  if (!names || names.length === 0) return fallback
  return names.map((name) => formatLitterName(name)).join(', ')
}

function getPrimaryCategory(feature: LitterRecord): string {
  return feature.properties.categoryNames?.[0] || 'Unknown'
}

export function getCategories(feature: LitterRecord): string[] {
  return feature.properties.categoryNames?.length ? feature.properties.categoryNames : ['Unknown']
}

/**
 * The category a record is drawn as. Records carry several tags, so while one
 * category is filtered a record that leads with another tag still counts as
 * the filtered one; otherwise the filter would show wedges for categories
 * nobody asked for.
 */
export function getDrawnCategory(feature: LitterRecord, selectedCategory: string): string {
  return selectedCategory === ALL_CATEGORIES ? getPrimaryCategory(feature) : selectedCategory
}

/**
 * Donut bands for the whole extract, most common category first. Taken before
 * any filter because MapPieClusterLayer rebuilds its source when the bands
 * change, which would blink every donut on each timeline step.
 */
export function buildLitterBands(features: LitterRecord[]): { categories: string[]; colors: string[] } {
  const counts = new Map<string, number>()
  for (const feature of features) {
    for (const category of getCategories(feature)) counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  const categories = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([category]) => category)
  return { categories, colors: categories.map(getCategoryColor) }
}

export function litterIncludes(feature: LitterRecord, category: string, object = ALL_OBJECTS) {
  return (
    (category === ALL_CATEGORIES || getCategories(feature).includes(category)) &&
    (object === ALL_OBJECTS || feature.properties.objectNames?.includes(object))
  )
}
export function litterWeight(feature: LitterRecord) {
  return Math.max(1, Number(feature.properties.litterCount) || 1)
}

export const litterDensity = {
  intensityStops: [
    [9, 0.75],
    [12, 1.45],
    [15, 2.2],
  ],
  radiusStops: [
    [9, 14],
    [12, 26],
    [15, 42],
  ],
  opacity: [
    [9, 0.56],
    [15, 0.76],
  ],
  colorRamp: [
    [0, 'rgba(248, 113, 113, 0)'],
    [0.2, HEATMAP_RAMP[0]],
    [0.45, HEATMAP_RAMP[1]],
    [0.7, HEATMAP_RAMP[2]],
    [1, HEATMAP_RAMP[3]],
  ],
} as const
export const litterWeightStops = [1, 0.35, 8, 1] as const
