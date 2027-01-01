import { FileOutput } from 'lucide-react'
import { useState } from 'react'

import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { Button } from '@/components/ui/button'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'

import type { ResearchRecordsAdapterData } from './adapters/useResearchRecordsAdapter'
import { AggregateRecordsDialog, AggregateRecordsFeature } from './features/AggregateRecordsFeature'
import { CategoryFilterFeature } from './features/CategoryFilterFeature'
import { RankedListFeature } from './features/RankedListFeature'
import { SearchFeature } from './features/SearchFeature'
import { SummaryStatsFeature } from './features/SummaryStatsFeature'
import { TimelineFeature } from './features/TimelineFeature'
import { LineOverlaysFeature, type LineOverlayState } from './features/LineOverlaysFeature'
import { PointTableFeature } from './features/PointTableFeature'
import { AggregateBoundaryFeature, type AggregateBoundaryState } from './features/AggregateBoundaryFeature'

export function ProjectExplorerSidebar({
  title,
  onBack,
  backLabel,
  onPublication,
  config,
  data,
  boundary,
  lines,
  timelineMode,
  onToggleTimeline,
}: {
  title: string
  onBack: () => void
  backLabel?: string
  onPublication?: () => void
  config: ProjectMapExplorerWorkspaceDef
  data: ResearchRecordsAdapterData
  boundary: AggregateBoundaryState
  lines: LineOverlayState
  timelineMode: boolean
  onToggleTimeline: () => void
}) {
  const {
    overview,
    decades,
    filteredStats,
    allResourceTypes,
    regionalOnlySubmissions,
    selectedDecade,
    setSelectedDecade,
    selectedTypes,
    toggleResourceType,
    searchQuery,
    setSearchQuery,
    availableLocations,
    clearFilters,
  } = data
  const [showRegionalDialog, setShowRegionalDialog] = useState(false)
  const hasFilters =
    selectedDecade !== null ||
    selectedTypes.size > 0 ||
    searchQuery !== '' ||
    data.locationFilterId !== null ||
    data.excludedLocationIds.size > 0
  const summaryFeature = config.features.find((feature) => feature.type === 'summary-stats')
  const aggregateFeature = config.features.find((feature) => feature.type === 'aggregate-records')
  const boundaryFeature = config.features.find((feature) => feature.type === 'aggregate-boundary')

  return (
    <div className="flex h-full flex-col bg-background">
      {/* Leave room for the mobile sheet's collapse button above the right edge. */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b pl-2 pr-16 md:pr-2">
        <ProjectBackButton onBack={onBack} label={backLabel} className="shrink-0" />
        <div className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground" title={title}>
          {title}
        </div>
        {config.data.adapter === 'research-records-v1' && (
          <Button
            type="button"
            variant="outline"
            size="icon-field"
            touchSize="default"
            aria-label="Publication map"
            title={onPublication ? 'Publication map' : 'No mapped places match these filters'}
            disabled={!onPublication}
            onClick={onPublication}
          >
            <FileOutput aria-hidden="true" />
          </Button>
        )}
      </div>

      {summaryFeature?.type === 'summary-stats' ? (
        <SummaryStatsFeature
          feature={summaryFeature}
          overview={overview}
          filteredStats={filteredStats}
          hasFilters={hasFilters}
          onClearFilters={clearFilters}
        />
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto" data-explorer-sidebar-scroll>
        {config.features.map((feature, index) => {
          const key = `${feature.type}-${index}`
          switch (feature.type) {
            case 'summary-stats':
            case 'map-legend':
            case 'location-popup':
              return null
            case 'timeline':
              return (
                <TimelineFeature
                  key={key}
                  feature={feature}
                  decades={decades}
                  selectedDecade={selectedDecade}
                  onSelectDecade={setSelectedDecade}
                  timelineMode={timelineMode}
                  onToggleTimeline={onToggleTimeline}
                />
              )
            case 'category-filter':
              return (
                <CategoryFilterFeature
                  key={key}
                  feature={feature}
                  categories={allResourceTypes}
                  selectedCategories={selectedTypes}
                  colors={data.resourceTypeColors}
                  labels={data.resourceTypeLabels}
                  onToggle={toggleResourceType}
                />
              )
            case 'line-overlays':
              return <LineOverlaysFeature key={key} title={feature.title} state={lines} />
            case 'point-table':
              return <PointTableFeature key={key} feature={feature} data={data} />
            case 'aggregate-boundary':
              return (
                <AggregateBoundaryFeature
                  key={key}
                  feature={feature}
                  state={boundary}
                  records={
                    aggregateFeature ? (
                      <AggregateRecordsFeature
                        feature={aggregateFeature}
                        count={regionalOnlySubmissions.length}
                        onOpen={() => setShowRegionalDialog(true)}
                        embedded
                      />
                    ) : undefined
                  }
                />
              )
            case 'aggregate-records':
              if (boundaryFeature || regionalOnlySubmissions.length === 0) return null
              return (
                <AggregateRecordsFeature
                  key={key}
                  feature={feature}
                  count={regionalOnlySubmissions.length}
                  onOpen={() => setShowRegionalDialog(true)}
                />
              )
            case 'search':
              return <SearchFeature key={key} feature={feature} query={searchQuery} onQueryChange={setSearchQuery} />
            case 'ranked-list':
              return (
                <RankedListFeature
                  key={key}
                  feature={feature}
                  locations={availableLocations}
                  locationPlural={config.labels.locationPlural}
                  onSelect={data.focusLocation}
                  selectedId={data.locationFilterId}
                  excludedIds={data.excludedLocationIds}
                  onExclude={data.toggleExcludedLocation}
                />
              )
          }
        })}
      </div>

      {aggregateFeature?.type === 'aggregate-records' ? (
        <AggregateRecordsDialog
          open={showRegionalDialog}
          feature={aggregateFeature}
          submissions={regionalOnlySubmissions}
          resourceTypeLabels={data.resourceTypeLabels}
          recordSingular={config.labels.recordSingular}
          onOpenChange={setShowRegionalDialog}
        />
      ) : null}
    </div>
  )
}
