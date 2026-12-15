import { useAtomMount, useAtomSet, useAtomValue } from '@effect/atom-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { BoundarySource, RegionLevel } from '@/maps/airquality/types'
import { getLevelOptionsForSource } from '@/lib/studyArea'
import { SCORE_METRICS, SCORE_PRESETS, encodeWeightsToParams } from '../constants'
import { metricRecipeToDefinition } from '../lib/metricDefinitions'
import type { MetricRecipe } from '../lib/metricRecipes'
import { createSavedIndexId, loadSavedIndexes, persistSavedIndexes, type SavedIndexEntry } from '../lib/savedIndexes'
import { encodeScoreBuilderShareState, type ScoreBuilderShareState } from '../lib/shareState'
import { applyAction, dispatchAction, redo as redoStep, undo as undoStep } from '../lib/controlHistory'
import { controlHistoryAtom, controlStateAtom, historyStatusAtom, shareLinkAppliedAtom } from '../state/controls'
import { encodeCustomMetricRecipes, encodeCustomMetricWeights, getQuickIndexLabPresetKey } from '../lib/urlState'
import { encodeWalkabilitySurfaceTuning, type WalkabilitySurfaceTuning } from '../lib/walkabilitySurface'
import { rememberLabStudyArea } from '../lib/labStudyArea'
import {
  LAB_URL_PARAMS,
  isOnLabPath,
  type CorrelateClusterVariable,
  type CorrelateVisStyle,
  type ScoreLabKind,
} from '../lib/labs'
import type {
  ScoreDataSource,
  ScoreFilterKey,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMethodSettings,
} from '../types'
import {
  canUseWalkabilitySourceSurface as deriveCanUseWalkabilitySourceSurface,
  getSelectedRegionLevel,
  hasUrlWeightParams,
  showsWalkabilitySourceSurface,
  type ScoreBuilderAction,
  type ScoreBuilderControlState,
} from './scoreBuilderReducer'

/**
 * The URL form of the control state. Every lab writes the shared study state (boundary,
 * sources, weights, method) so switching labs keeps it; the lens labs add their metrics.
 */
export function buildScoreBuilderSearchParams(
  state: ScoreBuilderControlState,
  selectedRegionLevel: RegionLevel,
  lab: ScoreLabKind,
): URLSearchParams {
  const params = new URLSearchParams()
  params.set('src', state.boundarySource)
  params.set('level', selectedRegionLevel)
  params.set('w', encodeWeightsToParams(state.weights))
  if (state.customMetricRecipes.some((recipe) => (state.weights[recipe.id] ?? 0) !== 0)) {
    params.set('cw', encodeCustomMetricWeights(state.weights, state.customMetricRecipes))
  }
  params.set('ds', state.enabledDataSources.join(','))
  params.set('norm', state.methodSettings.normalization)
  params.set('agg', state.methodSettings.aggregation)
  params.set('missing', state.methodSettings.missingData)
  params.set('sens', state.methodSettings.sensitivity ? 'on' : 'off')
  params.set('scope', state.methodSettings.normalizationScope)
  params.set('vis', state.methodSettings.visualOutput)
  params.set('cscale', state.methodSettings.mapColorScale)
  if (state.enabledDataSources.includes('airQuality')) {
    if (state.pendingNetworkSelectAll) params.set('networks', 'all')
    else if (state.selectedNetworks.length) params.set('networks', state.selectedNetworks.join(','))
  }
  if (state.methodSettings.paletteOverride) params.set('pal', state.methodSettings.paletteOverride)
  params.set('surface', state.mapSurface)
  if (state.customMetricRecipes.length) params.set('recipes', encodeCustomMetricRecipes(state.customMetricRecipes))
  if (state.methodSettings.healthyPlanPriority.demographicMetric) {
    params.set('hpDemo', state.methodSettings.healthyPlanPriority.demographicMetric)
  }
  if (state.methodSettings.healthyPlanPriority.environmentMetric) {
    params.set('hpEnv', state.methodSettings.healthyPlanPriority.environmentMetric)
  }
  params.set('accessMin', String(state.methodSettings.accessThreshold.minimumAccess))
  params.set('accessHits', String(state.methodSettings.accessThreshold.minimumHits))
  params.set('bcExp', String(state.methodSettings.bcEnviroScreenComponentWeights.exposures))
  params.set('bcEff', String(state.methodSettings.bcEnviroScreenComponentWeights.environmentalEffects))
  params.set('bcSens', String(state.methodSettings.bcEnviroScreenComponentWeights.sensitivePopulations))
  params.set('bcSoc', String(state.methodSettings.bcEnviroScreenComponentWeights.socioeconomicFactors))
  params.set('bcFormulaMode', state.methodSettings.bcEnviroScreenFormula.mode)
  if (state.methodSettings.bcEnviroScreenFormula.mode === 'custom') {
    params.set('bcFormula', state.methodSettings.bcEnviroScreenFormula.expression)
  }
  if (state.methodSettings.aggregation === 'climateHealthCategories') {
    const { region, categoryWeights } = state.methodSettings.climateHealth
    params.set('chRegion', region)
    params.set('chExp', String(categoryWeights.exposure))
    params.set('chSens', String(categoryWeights.sensitivity))
    params.set('chAc', String(categoryWeights.adaptiveCapacity))
  }
  const walkabilitySurfaceToken = encodeWalkabilitySurfaceTuning(state.walkabilitySurfaceTuning)
  if (walkabilitySurfaceToken) params.set('wsurf', walkabilitySurfaceToken)
  if (lab === 'density') {
    params.set(LAB_URL_PARAMS.densityMetric, state.densityMetric)
  } else if (lab === 'correlate') {
    params.set(LAB_URL_PARAMS.correlateMetricX, state.correlateMetricX)
    params.set(LAB_URL_PARAMS.correlateMetricY, state.correlateMetricY)
    params.set(LAB_URL_PARAMS.correlateVisStyle, state.correlateVisStyle)
    if (state.correlateVisStyle === 'clusters' || state.correlateClusterVariable !== 'y') {
      params.set(LAB_URL_PARAMS.correlateClusterVariable, state.correlateClusterVariable)
    }
  }
  if (lab !== 'correlate' && state.clusterMap) params.set(LAB_URL_PARAMS.clusterMap, 'clusters')
  if (state.clusterFdr) params.set(LAB_URL_PARAMS.clusterFdr, '1')
  return params
}

/**
 * Every piece of sidebar/control state for the score builder (boundary focus, weights, data
 * sources, presets/examples, map surface, analysis modes, selection): the reducer's state and its
 * undo history are `controlHistoryAtom` (`state/controls.ts`), started from the lab's address by
 * `ToolState`; this hook reads them, gives the page its handlers, and keeps the address in step.
 */
export function useScoreBuilderState(lab: ScoreLabKind = 'index') {
  const [searchParams, setSearchParams] = useSearchParams()
  const state = useAtomValue(controlStateAtom)
  const updateHistory = useAtomSet(controlHistoryAtom)
  // A view-only action, or one the page applies without an undo step (a quick preset, the networks).
  const dispatch = useCallback(
    (action: ScoreBuilderAction) => updateHistory((history) => applyAction(history, action)),
    [updateHistory],
  )
  // The share link's state, decoded once and applied over the state, with no undo step.
  useAtomMount(shareLinkAppliedAtom)

  // A mount-time URL fact; intentionally keeps its first-render value.
  const [initializedFromUrlWeights] = useState(() => hasUrlWeightParams(searchParams))
  const appliedQuickPreset = useRef<string | null>(null)

  // The latest known air-monitor networks, fed in by the section once monitors load.
  const allNetworksRef = useRef<string[]>([])

  // Undo/redo history (`lib/controlHistory.ts`): a snapshot is taken just before each
  // composition-changing action, against the state as it stands when the action is applied.
  const dispatchTracked = useCallback(
    (action: ScoreBuilderAction) => updateHistory((history) => dispatchAction(history, action, Date.now())),
    [updateHistory],
  )
  const undo = useCallback(() => updateHistory(undoStep), [updateHistory])
  const redo = useCallback(() => updateHistory(redoStep), [updateHistory])
  const { canUndo, canRedo } = useAtomValue(historyStatusAtom)

  // Cmd/Ctrl+Z to undo, Shift+Cmd/Ctrl+Z (or Ctrl+Y) to redo, except while typing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      if (key === 'y' || event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redo, undo])

  // Quick links from other modules land with a `quick` param that maps to a preset.
  useEffect(() => {
    const quickKey = getQuickIndexLabPresetKey(searchParams.get('quick'))
    if (!quickKey || appliedQuickPreset.current === quickKey) return
    if (!SCORE_PRESETS.some((preset) => preset.key === quickKey)) return
    appliedQuickPreset.current = quickKey
    dispatch({ type: 'applyQuickPreset', presetKey: quickKey })
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('quick')
    setSearchParams(nextParams, { replace: true })
  }, [dispatch, searchParams, setSearchParams])

  const selectedRegionLevel = getSelectedRegionLevel(state)

  // URL persistence. Keyed on the serialized query so selection and search edits, which
  // are not in the URL, do not rewrite it.
  const urlQuery = buildScoreBuilderSearchParams(state, selectedRegionLevel, lab).toString()
  const quickPending = searchParams.has('quick')
  useEffect(() => {
    if (quickPending) return
    // Router navigations render in a transition, so a lab being switched away from stays
    // mounted for a moment after the address changes. Its relative search-param write would
    // then pull the browser back to this lab's path.
    if (!isOnLabPath(window.location.pathname, lab)) return
    const params = new URLSearchParams(urlQuery)
    // Params other code owns are carried from the address as it stands, never from the router's
    // params, which can lag it (AGENTS.md, **Shared UI**).
    const current = new URLSearchParams(window.location.search)
    // The build/explore view param is owned by the section; carry it through rewrites.
    const view = current.get('view')
    if (lab === 'index' && (view === 'build' || view === 'explore')) params.set('view', view)
    // So are the map table's own params: dropping them here would close an open table.
    for (const key of ['table', 'row']) {
      const value = current.get(key)
      if (value) params.set(key, value)
    }
    setSearchParams(params, { replace: true })
  }, [lab, quickPending, setSearchParams, urlQuery])

  // The Labs cards reopen on this study area; each lab still owns its own metrics.
  const { boundarySource } = state
  useEffect(() => {
    rememberLabStudyArea({ source: boundarySource, level: selectedRegionLevel })
  }, [boundarySource, selectedRegionLevel])

  const customMetricDefinitions = useMemo(
    () => state.customMetricRecipes.map(metricRecipeToDefinition),
    [state.customMetricRecipes],
  )
  const activeMetricDefinitions = useMemo<ScoreMetricDefinition[]>(
    () => [...SCORE_METRICS, ...customMetricDefinitions],
    [customMetricDefinitions],
  )
  const totalAbsoluteWeight = useMemo(
    () => activeMetricDefinitions.reduce((sum, metric) => sum + Math.abs(state.weights[metric.key] ?? 0), 0),
    [activeMetricDefinitions, state.weights],
  )

  const enabledSourceSet = useMemo(() => new Set(state.enabledDataSources), [state.enabledDataSources])

  const boundaryLevelOptions = useMemo<Array<{ value: RegionLevel; label: string }>>(() => {
    const options = getLevelOptionsForSource(state.boundarySource)
    return options.map((option) => ({ value: option.value, label: option.label }))
  }, [state.boundarySource])

  const onNetworksLoaded = useCallback(
    (allNetworks: string[]) => {
      allNetworksRef.current = allNetworks
      dispatch({ type: 'networksLoaded', allNetworks })
    },
    [dispatch],
  )

  const setBoundarySource = useCallback(
    (source: BoundarySource) => {
      dispatchTracked({ type: 'setBoundarySource', source })
    },
    [dispatchTracked],
  )
  const handleRegionLevelChange = useCallback(
    (level: RegionLevel) => {
      dispatchTracked({ type: 'setRegionLevel', level })
    },
    [dispatchTracked],
  )
  const handleWeightChange = useCallback(
    (metric: ScoreMetricKey, value: number) => {
      dispatchTracked({ type: 'setWeight', metric, value })
    },
    [dispatchTracked],
  )
  const handleAddMetric = useCallback(
    (metric: ScoreMetricKey, value: number) => {
      dispatchTracked({ type: 'addMetric', metric, value, allNetworks: allNetworksRef.current })
    },
    [dispatchTracked],
  )
  const applyExample = useCallback(
    (exampleKey: string) => {
      dispatchTracked({ type: 'applyExample', exampleKey, allNetworks: allNetworksRef.current })
    },
    [dispatchTracked],
  )
  const handleApplyPreset = useCallback(
    (presetKey: string) => {
      dispatchTracked({ type: 'applyPreset', presetKey, allNetworks: allNetworksRef.current })
    },
    [dispatchTracked],
  )
  const handleCreateCustomMetric = useCallback(
    (recipe: MetricRecipe) => {
      dispatchTracked({ type: 'createCustomMetric', recipe })
    },
    [dispatchTracked],
  )
  const handleRemoveCustomMetric = useCallback(
    (id: string) => {
      dispatchTracked({ type: 'removeCustomMetric', id })
    },
    [dispatchTracked],
  )
  const toggleDataSource = useCallback(
    (source: ScoreDataSource) => {
      dispatchTracked({ type: 'toggleDataSource', source })
    },
    [dispatchTracked],
  )
  const enableDataSource = useCallback(
    (source: ScoreDataSource) => {
      dispatchTracked({ type: 'enableDataSource', source, allNetworks: allNetworksRef.current })
    },
    [dispatchTracked],
  )
  const toggleNetwork = useCallback(
    (network: string) => {
      dispatchTracked({ type: 'toggleNetwork', network })
    },
    [dispatchTracked],
  )
  const selectAllNetworks = useCallback(() => {
    dispatchTracked({ type: 'setSelectedNetworks', networks: allNetworksRef.current })
  }, [dispatchTracked])
  const clearNetworks = useCallback(() => {
    dispatchTracked({ type: 'setSelectedNetworks', networks: [] })
  }, [dispatchTracked])
  const togglePoints = useCallback(() => {
    dispatch({ type: 'togglePoints' })
  }, [dispatch])
  const handleMapSurfaceChange = useCallback(
    (surface: 'source' | 'boundary') => {
      dispatch({ type: 'setMapSurface', surface })
    },
    [dispatch],
  )
  const setWalkabilitySurfaceTuning = useCallback(
    (tuning: WalkabilitySurfaceTuning) => {
      dispatch({ type: 'setWalkabilitySurfaceTuning', tuning })
    },
    [dispatch],
  )
  const handleMapRegionClick = useCallback(
    (regionId: string) => {
      dispatch({ type: 'mapRegionClick', regionId })
    },
    [dispatch],
  )
  const selectRegion = useCallback(
    (regionId: string | null) => {
      dispatch({ type: 'selectRegion', regionId })
    },
    [dispatch],
  )
  const clearRegionSelection = useCallback(() => {
    dispatch({ type: 'selectRegion', regionId: null })
  }, [dispatch])
  const handleOpenRegionInsight = useCallback(
    (regionId: string) => {
      dispatch({ type: 'openRegionInsight', regionId })
    },
    [dispatch],
  )
  const handleRegionInsightOpenChange = useCallback(
    (open: boolean) => {
      dispatch({ type: 'setRegionInsightOpen', open })
    },
    [dispatch],
  )
  const closeRegionInsight = useCallback(() => {
    dispatch({ type: 'closeRegionInsight' })
  }, [dispatch])
  const toggleComparison = useCallback(
    (regionId: string) => {
      dispatch({ type: 'toggleComparison', regionId })
    },
    [dispatch],
  )
  const clearComparison = useCallback(() => {
    dispatch({ type: 'clearComparison' })
  }, [dispatch])
  const setSearchQuery = useCallback(
    (query: string) => {
      dispatch({ type: 'setSearchQuery', query })
    },
    [dispatch],
  )
  const setDensityMetric = useCallback(
    (metric: ScoreMetricKey) => {
      dispatch({ type: 'setDensityMetric', metric, allNetworks: allNetworksRef.current })
    },
    [dispatch],
  )
  const setCorrelateMetricX = useCallback(
    (metric: ScoreMetricKey) => {
      dispatch({ type: 'setCorrelateMetricX', metric, allNetworks: allNetworksRef.current })
    },
    [dispatch],
  )
  const setCorrelateMetricY = useCallback(
    (metric: ScoreMetricKey) => {
      dispatch({ type: 'setCorrelateMetricY', metric, allNetworks: allNetworksRef.current })
    },
    [dispatch],
  )
  const setCorrelateVisStyle = useCallback(
    (style: CorrelateVisStyle) => {
      dispatch({ type: 'setCorrelateVisStyle', style })
    },
    [dispatch],
  )
  const setCorrelateClusterVariable = useCallback(
    (variable: CorrelateClusterVariable) => {
      dispatch({ type: 'setCorrelateClusterVariable', variable })
    },
    [dispatch],
  )
  const setClusterMap = useCallback(
    (on: boolean) => {
      dispatch({ type: 'setClusterMap', on })
    },
    [dispatch],
  )
  const setClusterFdr = useCallback(
    (on: boolean) => {
      dispatch({ type: 'setClusterFdr', on })
    },
    [dispatch],
  )
  const applyCorrelatePair = useCallback(
    (metricX: ScoreMetricKey, metricY: ScoreMetricKey) => {
      dispatch({ type: 'applyCorrelatePair', metricX, metricY, allNetworks: allNetworksRef.current })
    },
    [dispatch],
  )
  const toggleScoreFilter = useCallback(
    (filter: ScoreFilterKey) => {
      dispatchTracked({ type: 'toggleScoreFilter', filter })
    },
    [dispatchTracked],
  )
  const setMethodSettings = useCallback(
    (settings: ScoreMethodSettings) => {
      dispatchTracked({ type: 'setMethodSettings', settings })
    },
    [dispatchTracked],
  )

  const buildShareState = useCallback(
    (): ScoreBuilderShareState => ({
      version: 1,
      boundarySource: state.boundarySource,
      healthBoundaryLevel: state.healthBoundaryLevel,
      censusBoundaryLevel: state.censusBoundaryLevel,
      communityBoundaryLevel: state.communityBoundaryLevel,
      regionalDistrictBoundaryLevel: state.regionalDistrictBoundaryLevel,
      municipalityBoundaryLevel: state.municipalityBoundaryLevel,
      cityBoundaryLevel: state.cityBoundaryLevel,
      watershedBoundaryLevel: state.watershedBoundaryLevel,
      drainageBoundaryLevel: state.drainageBoundaryLevel,
      fireZoneBoundaryLevel: state.fireZoneBoundaryLevel,
      nrAdminBoundaryLevel: state.nrAdminBoundaryLevel,
      postalBoundaryLevel: state.postalBoundaryLevel,
      bcerBoundaryLevel: state.bcerBoundaryLevel,
      enabledDataSources: state.enabledDataSources,
      selectedNetworks: state.selectedNetworks,
      weights: state.weights,
      methodSettings: state.methodSettings,
      mapSurface: state.mapSurface,
      customMetricRecipes: state.customMetricRecipes,
      walkabilitySurfaceTuning: state.walkabilitySurfaceTuning.enabled ? state.walkabilitySurfaceTuning : undefined,
    }),
    [state],
  )

  const handleShareUrl = useCallback(async () => {
    const token = await encodeScoreBuilderShareState(buildShareState())
    const url = new URL(window.location.href)
    url.search = ''
    url.searchParams.set('s', token)
    window.history.replaceState(null, '', url)
    return url.toString()
  }, [buildShareState])

  // Named index recipes saved on this device.
  const [savedIndexes, setSavedIndexes] = useState<SavedIndexEntry[]>(() => loadSavedIndexes())

  const saveCurrentIndex = useCallback(
    (label: string) => {
      const trimmed = label.trim()
      if (!trimmed) return
      const entry: SavedIndexEntry = {
        id: createSavedIndexId(),
        label: trimmed,
        savedAt: new Date().toISOString(),
        state: buildShareState(),
      }
      setSavedIndexes((current) => persistSavedIndexes([entry, ...current]))
    },
    [buildShareState],
  )

  const applySavedIndex = useCallback(
    (id: string) => {
      const entry = savedIndexes.find((candidate) => candidate.id === id)
      if (!entry) return
      dispatchTracked({ type: 'applyShareState', share: entry.state })
    },
    [dispatchTracked, savedIndexes],
  )

  const deleteSavedIndex = useCallback((id: string) => {
    setSavedIndexes((current) => persistSavedIndexes(current.filter((entry) => entry.id !== id)))
  }, [])

  return {
    state,
    selectedRegionLevel,
    enabledSourceSet,
    boundaryLevelOptions,
    customMetricDefinitions,
    activeMetricDefinitions,
    totalAbsoluteWeight,
    canUseWalkabilitySourceSurface: deriveCanUseWalkabilitySourceSurface(state),
    showWalkabilitySourceSurface: showsWalkabilitySourceSurface(state),
    initializedFromUrlWeights,
    onNetworksLoaded,
    setBoundarySource,
    handleRegionLevelChange,
    handleWeightChange,
    handleAddMetric,
    applyExample,
    handleApplyPreset,
    handleCreateCustomMetric,
    handleRemoveCustomMetric,
    toggleDataSource,
    enableDataSource,
    toggleNetwork,
    selectAllNetworks,
    clearNetworks,
    togglePoints,
    handleMapSurfaceChange,
    setWalkabilitySurfaceTuning,
    handleMapRegionClick,
    selectRegion,
    clearRegionSelection,
    handleOpenRegionInsight,
    handleRegionInsightOpenChange,
    closeRegionInsight,
    toggleComparison,
    clearComparison,
    setSearchQuery,
    setDensityMetric,
    setCorrelateMetricX,
    setCorrelateMetricY,
    setCorrelateVisStyle,
    setCorrelateClusterVariable,
    setClusterMap,
    setClusterFdr,
    applyCorrelatePair,
    toggleScoreFilter,
    setMethodSettings,
    buildShareState,
    handleShareUrl,
    undo,
    redo,
    canUndo,
    canRedo,
    savedIndexes,
    saveCurrentIndex,
    applySavedIndex,
    deleteSavedIndex,
  }
}

export type ScoreBuilderStateApi = ReturnType<typeof useScoreBuilderState>
