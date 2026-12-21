import { selectResearch, activeResearchDecade, toggleResearchId } from './researchMap'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { fetchJson } from '@/lib/fetchJson'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'

import type {
  ResearchRecord,
  ResearchRecordsLocation,
  ResearchRecordsOverview,
  ResearchRecordsTimelineBucket,
} from './researchRecordsTypes'
import { researchLocationDisplayName } from './researchLocationNames'
import { loadGeoJsonPoints } from './geoJsonPoints'

export function useResearchRecordsAdapter(config: ProjectMapExplorerWorkspaceDef, timelineMode = false) {
  const [overview, setOverview] = useState<ResearchRecordsOverview | null>(null)
  const [submissions, setSubmissions] = useState<ResearchRecord[]>([])
  const [locations, setLocations] = useState<ResearchRecordsLocation[]>([])
  const [decades, setDecades] = useState<ResearchRecordsTimelineBucket[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [selectedDecade, setSelectedDecade] = useState<number | null>(null)
  const [timelineDecade, setTimelineDecade] = useState<number | null>(null)
  const effectiveDecade = activeResearchDecade(decades, timelineMode, selectedDecade, timelineDecade)
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set())
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null)
  const [locationFilterId, setLocationFilterId] = useState<string | null>(null)
  const [excludedLocationIds, setExcludedLocationIds] = useState<Set<string>>(new Set())
  const resourceTypeLabels = useMemo(
    () => Object.fromEntries(config.data.categories.map((type) => [type.id, type.label])),
    [config.data.categories],
  )
  const regionalLocationIds = useMemo(
    () => new Set(config.data.aggregateLocationIds),
    [config.data.aggregateLocationIds],
  )
  const searchFields = useMemo(
    () => config.features.find((feature) => feature.type === 'search')?.fields ?? [],
    [config.features],
  )

  useEffect(() => {
    const controller = new AbortController()
    const source = config.data
    const signal = controller.signal
    const load =
      source.adapter === 'geojson-points-v1'
        ? loadGeoJsonPoints(source, signal)
        : Promise.all([
            fetchJson<ResearchRecordsOverview>(`${source.baseUrl}${source.files.overview}`, signal),
            fetchJson<ResearchRecord[]>(`${source.baseUrl}${source.files.records}`, signal),
            fetchJson<ResearchRecordsLocation[]>(`${source.baseUrl}${source.files.locations}`, signal),
            fetchJson<ResearchRecordsTimelineBucket[]>(`${source.baseUrl}${source.files.timeline}`, signal),
          ])

    load
      .then(([nextOverview, nextSubmissions, nextLocations, nextDecades]) => {
        if (signal.aborted) return
        setOverview(nextOverview)
        setSubmissions(nextSubmissions)
        setLocations(
          nextLocations.map((location) => ({
            ...location,
            name: source.adapter === 'research-records-v1' ? researchLocationDisplayName(location) : location.name,
          })),
        )
        setDecades(nextDecades)
        setLoading(false)
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : 'The research data could not be loaded.')
        setLoading(false)
      })

    return () => controller.abort()
  }, [config.data, reloadKey])

  const {
    filteredDecades,
    filteredSubmissions,
    filteredLocations,
    locationGeoJSON,
    regionalOnlySubmissions,
    resourceTypeColors,
    filteredStats,
    allResourceTypes,
    availableLocations,
  } = useMemo(
    () =>
      selectResearch({
        submissions,
        locations,
        regionalLocationIds,
        categories: config.data.categories,
        decades,
        searchFields,
        searchQuery,
        selectedTypes,
        effectiveDecade,
        locationFilterId,
        excludedLocationIds,
      }),
    [
      submissions,
      locations,
      regionalLocationIds,
      config.data.categories,
      decades,
      searchFields,
      searchQuery,
      selectedTypes,
      effectiveDecade,
      locationFilterId,
      excludedLocationIds,
    ],
  )

  const focusLocation = useCallback((id: string) => {
    setLocationFilterId((current) => (current === id ? null : id))
    setSelectedLocationId(id)
    setExcludedLocationIds((current) => new Set([...current].filter((excluded) => excluded !== id)))
  }, [])

  const toggleExcludedLocation = useCallback((id: string) => {
    setExcludedLocationIds((current) => toggleResearchId(current, id))
    setLocationFilterId((current) => (current === id ? null : current))
    setSelectedLocationId((current) => (current === id ? null : current))
  }, [])

  const selectedLocation = useMemo(
    () => filteredLocations.find((location) => location.id === selectedLocationId) ?? null,
    [filteredLocations, selectedLocationId],
  )

  const toggleResourceType = useCallback((type: string) => {
    setSelectedTypes((current) => toggleResearchId(current, type))
  }, [])

  const clearFilters = useCallback(() => {
    setSelectedDecade(null)
    setSelectedTypes(new Set())
    setSearchQuery('')
    setLocationFilterId(null)
    setExcludedLocationIds(new Set())
    setSelectedLocationId(null)
  }, [])

  return {
    overview,
    submissions,
    decades: filteredDecades,
    loading,
    error,
    retry: () => {
      setLoading(true)
      setError(null)
      setReloadKey((current) => current + 1)
    },
    filteredSubmissions,
    filteredLocations,
    availableLocations,
    locationFilterId,
    excludedLocationIds,
    focusLocation,
    toggleExcludedLocation,
    locationGeoJSON,
    filteredStats,
    allResourceTypes,
    regionalOnlySubmissions,
    selectedDecade: effectiveDecade,
    setSelectedDecade: timelineMode ? setTimelineDecade : setSelectedDecade,
    timelineDecade: effectiveDecade,
    setTimelineDecade,
    selectedTypes,
    setSelectedTypes,
    toggleResourceType,
    searchQuery,
    setSearchQuery,
    selectedLocationId,
    setSelectedLocationId,
    selectedLocation,
    clearFilters,
    resourceTypeColors,
    resourceTypeLabels,
  }
}

export type ResearchRecordsAdapterData = ReturnType<typeof useResearchRecordsAdapter>
