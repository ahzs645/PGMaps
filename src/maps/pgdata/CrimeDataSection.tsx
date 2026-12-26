import { pointDensityKeys } from '@/lib/mapApps/densityLegend'
import { useCallback, useMemo, useState } from 'react'
import { useMapTimeline } from '@/hooks/useMapTimeline'
import { countTimeline, inSpan, timelineParams, timelineRange } from '@/lib/mapApps/mapTimelines'
import { reportDay } from '@/lib/mapApps/reportRange'
import { useSearchParams } from 'react-router-dom'
import { useUrlParamSync } from '@/hooks/useUrlState'
import { formatNumber } from '@/lib/format'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { LegendItem, MapGradientLegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { CrimeMap } from './components/CrimeMap'
import { CrimeSidebar } from './components/CrimeSidebar'
import { CRIME_TABLE_COLUMNS } from './components/CrimeTable'
import { MapRecordTimeline } from '@/components/map/MapRecordTimeline'
import { getCrimeCategory, CRIME_CATEGORY_COLORS } from './constants'
import { useCrimeData } from './hooks/useCrimeData'
import type { CrimeIncident, CrimeCategory } from './types'

const ALL_CATEGORIES = Object.keys(CRIME_CATEGORY_COLORS) as CrimeCategory[]

export default function CrimeDataSection() {
  const [searchParams] = useSearchParams()
  const currentTab = searchParams.get('tab')
  const { incidents, loading, error } = useCrimeData()

  // Layer visibility
  const [showCrimeLayer, setShowCrimeLayer] = useState(true)

  // Crime filters
  const [selectedCategories, setSelectedCategories] = useState<CrimeCategory[]>(ALL_CATEGORIES)
  // null means "no explicit selection yet" and resolves to every year, so no
  // initialization effect is needed once incidents load.
  const [selectedYearsOverride, setSelectedYearsOverride] = useState<number[] | null>(null)
  const [selectedCommunity, setSelectedCommunity] = useState(() => searchParams.get('community') || '')
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '')
  const [showHeatmap, setShowHeatmap] = useState(() => searchParams.get('heatmap') === '1')
  const [selectedIncident, setSelectedIncident] = useState<CrimeIncident | null>(null)

  const allYears = useMemo(() => {
    const years = new Set(incidents.map((inc) => inc.date.getUTCFullYear()))
    return Array.from(years).sort((a, b) => b - a)
  }, [incidents])

  const selectedYears = selectedYearsOverride ?? allYears

  const allCommunities = useMemo(() => {
    const communities = new Set(incidents.map((inc) => inc.community).filter(Boolean))
    return Array.from(communities).sort()
  }, [incidents])

  const baseFilteredIncidents = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()
    return incidents.filter((inc) => {
      const category = getCrimeCategory(inc.crimeType)
      if (!selectedCategories.includes(category)) return false
      if (selectedYears.length > 0 && !selectedYears.includes(inc.date.getUTCFullYear())) return false
      if (selectedCommunity && inc.community !== selectedCommunity) return false
      if (normalizedQuery) {
        const text = [inc.address, inc.fileNumber, inc.community, inc.crimeType].join(' ').toLowerCase()
        if (!text.includes(normalizedQuery)) return false
      }
      return true
    })
  }, [incidents, selectedCategories, selectedYears, selectedCommunity, searchQuery])

  // The day the source recorded, not the reader's: its dates are midnight in British Columbia.
  const days = useMemo(() => new Map(incidents.map((inc) => [inc, reportDay(inc.date)])), [incidents])
  const timeline = useMapTimeline(
    'crime',
    useMemo(() => timelineRange(days.values()), [days]),
    searchParams,
  )
  const { span } = timeline
  const monthCounts = useMemo(
    () => countTimeline('month', baseFilteredIncidents, (inc) => days.get(inc)),
    [baseFilteredIncidents, days],
  )

  const filteredIncidents = useMemo(
    () => (span ? baseFilteredIncidents.filter((inc) => inSpan(days.get(inc), span)) : baseFilteredIncidents),
    [baseFilteredIncidents, days, span],
  )

  // Sync filters to URL for shareable links. This used to build from an empty
  // URLSearchParams, which silently dropped every param this section does not
  // own; useUrlParamSync writes through the current params instead.
  useUrlParamSync({
    tab: currentTab,
    q: searchQuery,
    community: selectedCommunity,
    heatmap: showHeatmap ? '1' : null,
    ...timelineParams('crime', timeline.link),
  })

  const toggleCategory = useCallback((category: CrimeCategory) => {
    setSelectedCategories((current) =>
      current.includes(category) ? current.filter((c) => c !== category) : [...current, category],
    )
  }, [])

  const toggleYear = useCallback(
    (year: number) => {
      setSelectedYearsOverride((current) => {
        const base = current ?? allYears
        return base.includes(year) ? base.filter((y) => y !== year) : [...base, year]
      })
    },
    [allYears],
  )

  // A selection that filters drop out of view simply stops rendering; the
  // stored state is harmless and avoids an effect-driven clear.
  const visibleSelectedIncident = useMemo(() => {
    if (!selectedIncident) return null
    return filteredIncidents.some((inc) => inc.id === selectedIncident.id) ? selectedIncident : null
  }, [filteredIncidents, selectedIncident])

  const tableSources = useMemo(
    () =>
      showCrimeLayer
        ? [
            defineTableSource<CrimeIncident>({
              id: 'incidents',
              label: 'Crime incidents',
              color: '#f43f5e',
              shape: 'point',
              rows: filteredIncidents,
              columns: CRIME_TABLE_COLUMNS,
              getRowId: (incident) => String(incident.id),
              getRowCenter: (incident) => [incident.longitude, incident.latitude],
              flyZoom: 15,
              status: loading ? 'loading' : error ? 'error' : 'ready',
              emptyMessage: error ?? 'No incidents match the current filters.',
              exportFileName: 'pg-crime-incidents',
            }),
          ]
        : [],
    [error, filteredIncidents, loading, showCrimeLayer],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: visibleSelectedIncident ? String(visibleSelectedIncident.id) : null,
    onSelectRow: setSelectedIncident,
    // CrimeMap flies to the selected incident, which also covers a click on a point.
    flyOnSelect: false,
  })

  // Build legend items for active layers
  const legendItems = useMemo(() => {
    const items: Array<{ color: string; label: string }> = []

    if (showCrimeLayer && !showHeatmap) {
      selectedCategories.forEach((cat) => {
        items.push({ color: CRIME_CATEGORY_COLORS[cat], label: cat })
      })
    }

    return items
  }, [showCrimeLayer, showHeatmap, selectedCategories])

  const showLegend = (showCrimeLayer && showHeatmap) || legendItems.length > 0

  return (
    <MapSectionLayout
      table={table}
      mobilePeekTitle={<>PG Data · {formatNumber(filteredIncidents.length)} incidents</>}
      mobilePeekSubtitle={
        <>{visibleSelectedIncident?.crimeType || selectedCommunity || `${selectedCategories.length} categories`}</>
      }
      sidebar={
        <CrimeSidebar
          className={MAP_SIDEBAR_CLASS}
          incidents={incidents}
          filteredIncidents={filteredIncidents}
          selectedIncident={visibleSelectedIncident}
          selectedCategories={selectedCategories}
          selectedYears={selectedYears}
          selectedCommunity={selectedCommunity}
          searchQuery={searchQuery}
          showHeatmap={showHeatmap}
          timelineEnabled={timeline.open}
          loading={loading}
          error={error}
          allYears={allYears}
          allCommunities={allCommunities}
          onToggleCategory={toggleCategory}
          onSelectAllCategories={() => setSelectedCategories(ALL_CATEGORIES)}
          onClearCategories={() => setSelectedCategories([])}
          onToggleYear={toggleYear}
          onSelectAllYears={() => setSelectedYearsOverride(null)}
          onCommunityChange={setSelectedCommunity}
          onSearchChange={setSearchQuery}
          onToggleHeatmap={() => setShowHeatmap((h) => !h)}
          onToggleTimeline={timeline.toggle}
          onIncidentClick={setSelectedIncident}
          onClearSelection={() => setSelectedIncident(null)}
          // Layers
          showCrimeLayer={showCrimeLayer}
          onToggleCrimeLayer={() => setShowCrimeLayer((v) => !v)}
        />
      }
    >
      <div className="relative h-full">
        <CrimeMap
          incidents={filteredIncidents}
          selectedIncident={visibleSelectedIncident}
          showHeatmap={showHeatmap}
          onIncidentClick={setSelectedIncident}
          onIncidentClear={() => setSelectedIncident(null)}
          showCrimeLayer={showCrimeLayer}
          loading={loading}
          table={table}
        />

        {/* Timeline */}
        {!loading && (
          <MapRecordTimeline
            timeline={timeline}
            counts={monthCounts}
            summary={`${formatNumber(filteredIncidents.length)} incidents`}
          />
        )}

        {/* Legend */}
        {showLegend && (
          <MapLegendPanel
            title={showCrimeLayer && showHeatmap ? pointDensityKeys.crime.title : 'Legend'}
            collapsible
            defaultCollapsed="mobile"
          >
            {showCrimeLayer && showHeatmap ? (
              <MapGradientLegendItem {...pointDensityKeys.crime.gradient} />
            ) : (
              <div className="space-y-2">
                {/* Point legends */}
                {legendItems.length > 0 && (
                  <MapLegendSection>
                    {legendItems.map((item) => (
                      <LegendItem key={item.label} color={item.color} label={item.label} />
                    ))}
                  </MapLegendSection>
                )}
              </div>
            )}
          </MapLegendPanel>
        )}
      </div>
    </MapSectionLayout>
  )
}
