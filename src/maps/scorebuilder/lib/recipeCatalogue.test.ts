import { describe, expect, it } from 'vitest'
import {
  SCORE_BUILDER_EXAMPLES,
  SCORE_METRICS,
  SCORE_PRESETS,
  getScoreDataSourcesForWeights,
  ZERO_WEIGHTS,
} from '../constants'
import { METRIC_PARTS } from '../constants/metricParts'
import {
  createInitialScoreBuilderState,
  getSelectedRegionLevel,
  scoreBuilderReducer,
} from '../hooks/scoreBuilderReducer'
import { getUnavailableWeightedMetrics, metricToDataSource } from './metrics'
import { exampleCatalogue, exampleGroups } from './recipeCatalogue'

describe('Index Lab recipes', () => {
  it('lists every example once, including the starting recipe after switching boundaries', () => {
    const listed = exampleGroups('').flatMap((group) => group.items.map((item) => item.example.key))
    expect(listed.sort()).toEqual(SCORE_BUILDER_EXAMPLES.map((example) => example.key).sort())
    expect(new Set(exampleCatalogue.map((item) => item.slug)).size).toBe(listed.length)
    let state = createInitialScoreBuilderState(new URLSearchParams())
    for (const { example } of [...exampleCatalogue.slice(1), exampleCatalogue[0]]) {
      state = scoreBuilderReducer(state, { type: 'applyExample', exampleKey: example.key, allNetworks: ['PA', 'EGG'] })
      expect(getSelectedRegionLevel(state)).toBe(example.boundaryLevel)
      expect(state.weights).toEqual(example.weights)
      expect(state.enabledDataSources).toEqual(example.dataSources)
      expect(state.methodSettings).toMatchObject(example.methodSettings!)
    }
  })
  it('searches by question, data source and actual geography', () => {
    expect(exampleGroups('  PARKS   communities ')[0].items[0].example.key).toBe('greenestNeighbourhoods')
    expect(exampleGroups('air hsda').map((group) => group.boundary)).toEqual(['Health service delivery areas'])
    expect(exampleGroups('not a recipe')).toEqual([])
  })
  it('keeps supporting sources for composite access metrics when adding, sharing and removing other metrics', () => {
    let state = createInitialScoreBuilderState(new URLSearchParams('w=0&ds=census'))
    state = scoreBuilderReducer(state, {
      type: 'addMetric',
      metric: 'serviceAccessComposite',
      value: 10,
      allNetworks: [],
    })
    const required = ['parks', 'heatShade', 'transit']
    expect(getScoreDataSourcesForWeights({ ...ZERO_WEIGHTS, serviceAccessComposite: 10 })).toEqual(required)
    expect(getScoreDataSourcesForWeights({ ...ZERO_WEIGHTS, parkTransit20Access: 10 })).toEqual(['parks', 'transit'])
    for (const value of [10, 0]) {
      state = scoreBuilderReducer(state, { type: 'setWeight', metric: 'parkDensity', value })
      expect(state.enabledDataSources).toEqual(expect.arrayContaining(required))
    }
  })
  it('switches on every dataset the parts of a metric come from', () => {
    const sourceOf = (key: string) => metricToDataSource(SCORE_METRICS.find((metric) => metric.key === key)!.category)!
    for (const [key, parts] of Object.entries(METRIC_PARTS)) {
      const sources = getScoreDataSourcesForWeights({ ...ZERO_WEIGHTS, [key]: 10 })
      expect(sources, key).toEqual(expect.arrayContaining([sourceOf(key), ...parts!.map(sourceOf)]))
    }
    expect(getScoreDataSourcesForWeights({ ...ZERO_WEIGHTS, shadeGap: 100 })).toEqual(['heatShade', 'deprivation'])
  })
  it('opens every preset and example with no dataset missing', () => {
    const recipes = [
      ...SCORE_BUILDER_EXAMPLES,
      ...SCORE_PRESETS.map((preset) => ({ ...preset, dataSources: getScoreDataSourcesForWeights(preset.weights) })),
    ]
    for (const { key, weights, dataSources } of recipes) {
      // Boundary mismatches are not about sources: a preset is offered where its metrics exist.
      const off = [...getUnavailableWeightedMetrics(SCORE_METRICS, weights, dataSources, 'census')]
        .filter(([, problem]) => problem.source)
        .map(([metric, problem]) => `${metric} needs ${problem.source}`)
      expect(off, key).toEqual([])
    }
  })
})
