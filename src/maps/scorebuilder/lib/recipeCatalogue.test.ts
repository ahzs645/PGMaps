import { describe, expect, it } from 'vitest'
import { SCORE_BUILDER_EXAMPLES, getScoreDataSourcesForWeights, ZERO_WEIGHTS } from '../constants'
import {
  createInitialScoreBuilderState,
  getSelectedRegionLevel,
  scoreBuilderReducer,
} from '../hooks/scoreBuilderReducer'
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
})
