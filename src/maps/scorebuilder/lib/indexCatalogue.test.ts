import { describe, expect, it } from 'vitest'
import { SCORE_BUILDER_EXAMPLES, SCORE_METRICS, SCORE_PRESETS } from '../constants'
import { createInitialScoreBuilderState, getSelectedRegionLevel } from '../hooks/scoreBuilderReducer'
import {
  INDEX_CATALOGUE,
  INDEX_THEMES,
  filterIndexCatalogue,
  groupIndexEntries,
  indexEntryForRecipe,
} from './indexCatalogue'
import { isMetricAvailableOnBoundary } from './metrics'

const recipe = (key: string) =>
  SCORE_BUILDER_EXAMPLES.find((entry) => entry.key === key) ?? SCORE_PRESETS.find((entry) => entry.key === key)!

/** What a recipe scores with: its weights that count, and its method. */
const formula = (key: string) => {
  const { weights, methodSettings } = recipe(key)
  return { weights: Object.fromEntries(Object.entries(weights).filter(([, weight]) => weight !== 0)), methodSettings }
}

describe('the index catalogue', () => {
  it('holds every preset and example exactly once', () => {
    const listed = INDEX_CATALOGUE.flatMap((entry) => entry.recipeKeys)
    const recipes = [...SCORE_PRESETS, ...SCORE_BUILDER_EXAMPLES].map((entry) => entry.key)
    expect([...listed].sort()).toEqual([...recipes].sort())
    expect(new Set(INDEX_CATALOGUE.map((entry) => entry.id)).size).toBe(INDEX_CATALOGUE.length)
  })

  it('merges only exact copies, apart from the climate indices weighted for each region', () => {
    for (const entry of INDEX_CATALOGUE) {
      const [first, ...copies] = entry.recipeKeys
      if (!first || first.startsWith('climate') === (first !== 'climateCommunityHealth')) continue
      for (const copy of copies) expect(formula(copy), `${copy} against ${first}`).toEqual(formula(first))
    }
  })

  it('opens each recipe on the study area it names, with its own weights and method', () => {
    for (const entry of INDEX_CATALOGUE.filter((item) => item.kind === 'recipe')) {
      for (const variant of entry.variants) {
        const url = new URL(variant.href, 'https://pgmaps.test')
        expect(url.pathname).toBe('/score-builder')
        const state = createInitialScoreBuilderState(url.searchParams)
        const { weights, methodSettings } = recipe(variant.recipe!.key)
        expect(state.weights, variant.href).toEqual(weights)
        expect(state.methodSettings).toMatchObject(methodSettings ?? {})
        expect([state.boundarySource, getSelectedRegionLevel(state)]).toEqual([
          url.searchParams.get('src'),
          url.searchParams.get('level'),
        ])
      }
    }
  })

  it('opens each published index on a study area its metric covers', () => {
    for (const entry of INDEX_CATALOGUE.filter((item) => item.kind === 'published')) {
      for (const variant of entry.variants) {
        const url = new URL(variant.href, 'https://pgmaps.test')
        const state = createInitialScoreBuilderState(url.searchParams, 'density')
        expect(state.densityMetric).toBe(url.searchParams.get('dm'))
        const metric = SCORE_METRICS.find((item) => item.key === state.densityMetric)!
        expect(isMetricAvailableOnBoundary(metric, state.boundarySource, getSelectedRegionLevel(state))).toBe(true)
        expect(getSelectedRegionLevel(state)).toBe(url.searchParams.get('level'))
      }
    }
  })

  it('searches by topic, area and method, and groups what is left', () => {
    expect(filterIndexCatalogue({}).length).toBe(INDEX_CATALOGUE.length)
    expect(filterIndexCatalogue({ query: '  HEAT fraser ' }).map((entry) => entry.id)).toEqual(['climateHeatPg'])
    expect(filterIndexCatalogue({ theme: 'economy' }).map((entry) => entry.id)).toEqual([
      'forest-vulnerability',
      'economic-diversity',
    ])
    expect(filterIndexCatalogue({ query: 'not an index' })).toEqual([])
    const climate = groupIndexEntries(filterIndexCatalogue({ theme: 'climate', coverage: 'bc' }))
    expect(climate).toHaveLength(1)
    expect(climate[0].entries[0].id).toBe('mhcca-cvi')
    expect(climate[0].entries.every((entry) => entry.variants.some((variant) => variant.coverage === 'bc'))).toBe(true)
    expect(groupIndexEntries(INDEX_CATALOGUE).map((group) => group.theme)).toEqual([...INDEX_THEMES])
  })

  it('names the entry a recipe belongs to', () => {
    expect(indexEntryForRecipe('heatShadeNeedDa')?.id).toBe('heatShadeNeedProxy')
    expect(indexEntryForRecipe('nothing')).toBeNull()
    expect(indexEntryForRecipe(null)).toBeNull()
  })
})
