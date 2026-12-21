import { describe, expect, it } from 'vitest'
import {
  createInitialScoreBuilderState,
  getSelectedRegionLevel,
  scoreBuilderReducer,
  type ScoreBuilderControlState,
} from './scoreBuilderReducer'
import { isReportFidelityTuning } from '../lib/walkabilitySurface'

function baseState(): ScoreBuilderControlState {
  return {
    ...createInitialScoreBuilderState(new URLSearchParams('w=0&ds=parks,census')),
    enabledDataSources: ['parks', 'census'],
    selectedNetworks: [],
    pendingNetworkSelectAll: false,
    showPoints: false,
  }
}

describe('scoreBuilderReducer correlation lens data sources', () => {
  it('enables the selected metric source for correlation axes', () => {
    const state = baseState()

    const next = scoreBuilderReducer(state, {
      type: 'setCorrelateMetricY',
      metric: 'commercialShare',
      allNetworks: [],
    })

    expect(next.correlateMetricY).toBe('commercialShare')
    expect(next.enabledDataSources).toContain('bcAssessment')
  })

  it('enables both sources when applying a top correlation pair', () => {
    const state = baseState()

    const next = scoreBuilderReducer(state, {
      type: 'applyCorrelatePair',
      metricX: 'commercialShare',
      metricY: 'crimePerCapita',
      allNetworks: [],
    })

    expect(next.correlateMetricX).toBe('commercialShare')
    expect(next.correlateMetricY).toBe('crimePerCapita')
    expect(next.enabledDataSources).toEqual(expect.arrayContaining(['bcAssessment', 'crime', 'census']))
  })

  it('selects available networks when an air-quality correlation metric is selected', () => {
    const state = baseState()

    const next = scoreBuilderReducer(state, {
      type: 'setCorrelateMetricX',
      metric: 'overallDensity',
      allNetworks: ['PurpleAir', 'AQHI'],
    })

    expect(next.enabledDataSources).toContain('airQuality')
    expect(next.selectedNetworks).toEqual(['PurpleAir', 'AQHI'])
    expect(next.showPoints).toBe(true)
  })
})

describe('scoreBuilderReducer derives data sources from the equation', () => {
  it('turns a source on when its first metric starts counting', () => {
    const next = scoreBuilderReducer(baseState(), { type: 'setWeight', metric: 'crimeDensity', value: 30 })

    expect(next.enabledDataSources).toContain('crime')
  })

  it('turns a source off when its last metric leaves the equation', () => {
    const state = { ...baseState(), weights: { ...baseState().weights, parkDensity: 25 } }

    const next = scoreBuilderReducer(state, { type: 'setWeight', metric: 'parkDensity', value: 0 })

    expect(next.enabledDataSources).not.toContain('parks')
    expect(next.enabledDataSources).toContain('census')
  })

  it('keeps a source that still backs another weighted metric', () => {
    const base = baseState()
    const state = { ...base, weights: { ...base.weights, parkDensity: 25, trailDensity: 20 } }

    const next = scoreBuilderReducer(state, { type: 'setWeight', metric: 'parkDensity', value: 0 })

    expect(next.enabledDataSources).toContain('parks')
  })

  it('keeps census while per-capita crime still borrows its population denominator', () => {
    const base = baseState()
    const state = {
      ...base,
      weights: { ...base.weights, populationDensity: 20, crimePerCapita: -30 },
      enabledDataSources: ['census', 'crime'] as typeof base.enabledDataSources,
    }

    const next = scoreBuilderReducer(state, { type: 'setWeight', metric: 'populationDensity', value: 0 })

    expect(next.enabledDataSources).toContain('census')
  })

  it('leaves sources alone when a weight only changes magnitude', () => {
    const base = baseState()
    const state = { ...base, weights: { ...base.weights, parkDensity: 25 } }

    const next = scoreBuilderReducer(state, { type: 'setWeight', metric: 'parkDensity', value: 60 })

    expect(next.enabledDataSources).toEqual(state.enabledDataSources)
  })
})

describe('scoreBuilderReducer enableDataSource', () => {
  it('adds a source without touching the rest', () => {
    const next = scoreBuilderReducer(baseState(), { type: 'enableDataSource', source: 'transit', allNetworks: [] })

    expect(next.enabledDataSources).toEqual(['parks', 'census', 'transit'])
  })

  it('is a no-op when the source is already on', () => {
    const state = baseState()

    expect(scoreBuilderReducer(state, { type: 'enableDataSource', source: 'parks', allNetworks: [] })).toBe(state)
  })

  it('selects every network when air quality is switched back on with none chosen', () => {
    const next = scoreBuilderReducer(baseState(), {
      type: 'enableDataSource',
      source: 'airQuality',
      allNetworks: ['PurpleAir', 'AQHI'],
    })

    expect(next.selectedNetworks).toEqual(['PurpleAir', 'AQHI'])
  })
})

describe('economic region boundary selection', () => {
  it('restores economic regions independently and preserves the selected census level', () => {
    const initial = createInitialScoreBuilderState(new URLSearchParams('src=economicRegion&level=economicRegion&w=0'))
    expect(initial.boundarySource).toBe('economicRegion')
    expect(getSelectedRegionLevel(initial)).toBe('economicRegion')
    const census = scoreBuilderReducer(initial, { type: 'setBoundarySource', source: 'census' })
    expect(getSelectedRegionLevel(census)).toBe('ct')
    const economic = scoreBuilderReducer(census, { type: 'setBoundarySource', source: 'economicRegion' })
    expect(getSelectedRegionLevel(economic)).toBe('economicRegion')
  })
})

describe('createInitialScoreBuilderState for the lens labs', () => {
  it('leaves both lenses off in the Index Lab', () => {
    const state = createInitialScoreBuilderState(new URLSearchParams('w=0&ds=parks&dm=parkDensity'))

    expect(state.densityMode).toBe(false)
    expect(state.correlateMode).toBe(false)
  })

  it('turns the density lens on, reads its metric, and enables its source', () => {
    const state = createInitialScoreBuilderState(new URLSearchParams('w=0&ds=census&dm=parkDensity'), 'density')

    expect(state.densityMode).toBe(true)
    expect(state.correlateMode).toBe(false)
    expect(state.densityMetric).toBe('parkDensity')
    expect(state.enabledDataSources).toEqual(expect.arrayContaining(['census', 'parks']))
    expect(state.mapSurface).toBe('boundary')
  })

  it('maps any metric, and ignores a name that is not one', () => {
    const state = createInitialScoreBuilderState(new URLSearchParams('w=0&dm=commercialShare'), 'density')
    expect(state.densityMetric).toBe('commercialShare')
    expect(state.enabledDataSources).toContain('bcAssessment')

    const unknown = createInitialScoreBuilderState(new URLSearchParams('w=0&dm=notAMetric'), 'density')
    expect(unknown.densityMetric).toBe('overallDensity')
  })

  it('turns the correlation lens on with both axes, the style, and their sources', () => {
    const state = createInitialScoreBuilderState(
      new URLSearchParams('w=0&ds=parks&cx=commercialShare&cy=crimePerCapita&cstyle=residual'),
      'correlate',
    )

    expect(state.correlateMode).toBe(true)
    expect(state.densityMode).toBe(false)
    expect(state.correlateMetricX).toBe('commercialShare')
    expect(state.correlateMetricY).toBe('crimePerCapita')
    expect(state.correlateVisStyle).toBe('residual')
    expect(state.enabledDataSources).toEqual(expect.arrayContaining(['parks', 'bcAssessment', 'crime', 'census']))
  })

  it('reads the cluster map, its variable and the FDR option from the URL', () => {
    const correlate = createInitialScoreBuilderState(
      new URLSearchParams('w=0&cx=commercialShare&cy=crimePerCapita&cstyle=clusters&ccv=residual&cfdr=1'),
      'correlate',
    )
    expect(correlate.correlateVisStyle).toBe('clusters')
    expect(correlate.correlateClusterVariable).toBe('residual')
    expect(correlate.clusterFdr).toBe(true)

    const unknown = createInitialScoreBuilderState(new URLSearchParams('w=0&cstyle=lisa&ccv=z'), 'correlate')
    expect(unknown.correlateVisStyle).toBe('bivariate')
    expect(unknown.correlateClusterVariable).toBe('y')
    expect(unknown.clusterFdr).toBe(false)

    expect(createInitialScoreBuilderState(new URLSearchParams('w=0&map=clusters'), 'density').clusterMap).toBe(true)
    expect(createInitialScoreBuilderState(new URLSearchParams('w=0'), 'index').clusterMap).toBe(false)
  })

  it('switches off the index score filters, which would hide regions the lens maps', () => {
    const state = createInitialScoreBuilderState(new URLSearchParams('w=0'), 'density')

    expect(Object.values(state.scoreFilters).every((enabled) => !enabled)).toBe(true)
  })
})

describe('walkability surface model from recipes', () => {
  it('applies the report-fidelity surface with the Pedestrian Network Study preset and resets it after', () => {
    const state = baseState()
    const pedestrian = scoreBuilderReducer(state, {
      type: 'applyPreset',
      presetKey: 'pedestrianNetworkStudyMi',
      allNetworks: [],
    })
    expect(pedestrian.mapSurface).toBe('source')
    expect(isReportFidelityTuning(pedestrian.walkabilitySurfaceTuning)).toBe(true)

    const other = scoreBuilderReducer(pedestrian, {
      type: 'applyPreset',
      presetKey: 'livabilityIndex',
      allNetworks: [],
    })
    expect(other.walkabilitySurfaceTuning.enabled).toBe(false)
  })
})

describe('air-quality networks on first use', () => {
  const start = () => createInitialScoreBuilderState(new URLSearchParams(), 'index')

  it('retains project networks through the initial empty catalogue and validates them once loaded', () => {
    const state = createInitialScoreBuilderState(
      new URLSearchParams('src=census&level=da&w=15,35&ds=airQuality,census&networks=PA,EGG'),
    )
    const loading = scoreBuilderReducer(state, { type: 'networksLoaded', allNetworks: [] })
    expect(loading.selectedNetworks).toEqual(['PA', 'EGG'])
    const loaded = scoreBuilderReducer(loading, { type: 'networksLoaded', allNetworks: ['PA', 'BC', 'EGG'] })
    expect(loaded.selectedNetworks).toEqual(['PA', 'EGG'])
    expect(scoreBuilderReducer(loaded, { type: 'networksLoaded', allNetworks: ['PA', 'BC'] }).selectedNetworks).toEqual(
      ['PA'],
    )
  })

  it('defers select-all when a sensor recipe applies before monitors have loaded', () => {
    const next = scoreBuilderReducer(start(), { type: 'applyExample', exampleKey: 'airQualityGapsCt', allNetworks: [] })
    expect(next.selectedNetworks).toEqual([])
    expect(next.pendingNetworkSelectAll).toBe(true)

    const loaded = scoreBuilderReducer(next, { type: 'networksLoaded', allNetworks: ['PA', 'BC'] })
    expect(loaded.selectedNetworks).toEqual(['PA', 'BC'])
  })

  it('defers select-all when a sensor metric is added before monitors have loaded', () => {
    const next = scoreBuilderReducer(start(), {
      type: 'addMetric',
      metric: 'overallDensity',
      value: 10,
      allNetworks: [],
    })
    expect(next.pendingNetworkSelectAll).toBe(true)
  })
})

describe('postal and BCER study areas', () => {
  it.each([
    ['postal', 'fsa'],
    ['bcEr', 'bcerAdminZone'],
  ] as const)('selects a real level for %s rather than falling through to watersheds', (source, level) => {
    const start = createInitialScoreBuilderState(new URLSearchParams(), 'index')
    const next = scoreBuilderReducer(start, { type: 'setBoundarySource', source })
    expect(getSelectedRegionLevel(next)).toBe(level)
  })

  it('moves between postal levels', () => {
    const start = createInitialScoreBuilderState(new URLSearchParams('src=postal&level=fsa&w=1'), 'index')
    expect(start.boundarySource).toBe('postal')
    const next = scoreBuilderReducer(start, { type: 'setRegionLevel', level: 'postalRegion' })
    expect(getSelectedRegionLevel(next)).toBe('postalRegion')
  })
})

describe('a study area in the URL without weights', () => {
  it.each(['index', 'density', 'correlate'] as const)('outranks the starting example in the %s lab', (lab) => {
    const state = createInitialScoreBuilderState(new URLSearchParams('src=census&level=da'), lab)
    expect(state.boundarySource).toBe('census')
    expect(getSelectedRegionLevel(state)).toBe('da')
  })
})

describe('opening a recipe from a link', () => {
  const open = (query: string) => createInitialScoreBuilderState(new URLSearchParams(query))

  it('applies an example or a preset by its key', () => {
    const example = open('recipe=climateHeatPg')
    expect(example.activeExampleKey).toBe('climateHeatPg')
    expect(example.methodSettings.aggregation).toBe('climateHealthCategories')
    const preset = open('recipe=cumulativeEquityBurden')
    expect(preset.activeExampleKey).toBeNull()
    expect(preset.methodSettings.aggregation).toBe('cumulativeBurden')
    expect([preset.boundarySource, getSelectedRegionLevel(preset)]).toEqual(['census', 'da'])
  })

  it('lets a study area in the link outrank the recipe, and weights outrank both', () => {
    const placed = open('recipe=balancedCoverage&src=bcHealth&level=lha')
    expect([placed.boundarySource, getSelectedRegionLevel(placed)]).toEqual(['bcHealth', 'lha'])
    expect(placed.weights.overallDensity).toBe(40)
    expect(open('recipe=balancedCoverage&w=7').weights.overallDensity).toBe(7)
  })

  it('falls back to the starting example for a key it does not know', () => {
    expect(open('recipe=gone')).toEqual(open(''))
  })
})

describe('applying a preset', () => {
  const start = (query: string) => createInitialScoreBuilderState(new URLSearchParams(query))
  const apply = (state: ScoreBuilderControlState, presetKey: string) =>
    scoreBuilderReducer(state, { type: 'applyPreset', presetKey, allNetworks: ['PA'] })

  it('keeps a study area it covers and leaves one it does not', () => {
    const health = start('src=bcHealth&level=chsa&w=0')
    expect(getSelectedRegionLevel(apply(health, 'balancedCoverage'))).toBe('chsa')
    const moved = apply(health, 'housingAffordability')
    expect([moved.boundarySource, getSelectedRegionLevel(moved)]).toEqual(['census', 'da'])
  })

  it('never scores a preset that names no method by the one before it', () => {
    const burden = apply(start('src=census&level=da&w=0'), 'cumulativeEquityBurden')
    expect(burden.methodSettings.aggregation).toBe('cumulativeBurden')
    expect(apply(burden, 'transitAccess').methodSettings).toMatchObject({
      aggregation: 'additive',
      normalization: 'percentile',
    })
  })
})

describe('BC EnviroScreen component weights in the URL', () => {
  it('start at their defaults when the URL has none, and keep an explicit zero', () => {
    const weights = (query: string) =>
      createInitialScoreBuilderState(new URLSearchParams(query)).methodSettings.bcEnviroScreenComponentWeights
    const defaults = { exposures: 1, environmentalEffects: 0.5, sensitivePopulations: 1, socioeconomicFactors: 1 }
    expect(weights('w=0')).toEqual(defaults)
    expect(weights('w=0&bcExp=0&bcEff=2')).toEqual({ ...defaults, exposures: 0, environmentalEffects: 2 })
  })
})
