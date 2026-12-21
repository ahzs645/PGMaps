import { RotateCcw } from 'lucide-react'
import { useState } from 'react'

import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { Button } from '@/components/ui/button'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'
import { useResearchExplorerWebMCP } from '@/lib/projectWebMCP'

import { useResearchRecordsAdapter } from './adapters/useResearchRecordsAdapter'
import { ProjectExplorerMap } from './ProjectExplorerMap'
import { ProjectExplorerSidebar } from './ProjectExplorerSidebar'
import { useAggregateBoundary } from './features/AggregateBoundaryFeature'
import { DEFAULT_LOCALE } from '@/lib/format'

export function ProjectMapExplorer({
  title,
  config,
  onBack,
  backLabel,
}: {
  title: string
  config: ProjectMapExplorerWorkspaceDef
  onBack: () => void
  backLabel?: string
}) {
  const [timelineMode, setTimelineMode] = useState(false)
  const data = useResearchRecordsAdapter(config, timelineMode)
  const boundary = useAggregateBoundary(config.features.find((feature) => feature.type === 'aggregate-boundary'))
  useResearchExplorerWebMCP({ title, data })

  if (data.loading) {
    return (
      <div className="flex h-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="flex gap-1">
            <span className="size-2 animate-pulse rounded-full bg-primary" />
            <span className="size-2 animate-pulse rounded-full bg-primary [animation-delay:150ms]" />
            <span className="size-2 animate-pulse rounded-full bg-primary [animation-delay:300ms]" />
          </div>
          <span className="text-sm text-muted-foreground">{config.labels.loading}</span>
        </div>
      </div>
    )
  }

  if (data.error) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-6">
        <div className="max-w-sm rounded-lg border bg-card p-5 text-center shadow-sm">
          <h2 className="text-base font-semibold text-foreground">{config.labels.unavailable}</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{data.error}</p>
          <Button type="button" size="sm" className="mt-4" onClick={data.retry}>
            <RotateCcw className="h-4 w-4" />
            Try again
          </Button>
        </div>
      </div>
    )
  }

  const recordCount = data.filteredStats.totalPublications
  return (
    <MapSectionLayout
      sidebar={
        <ProjectExplorerSidebar
          title={title}
          onBack={onBack}
          backLabel={backLabel}
          config={config}
          data={data}
          boundary={boundary}
          timelineMode={timelineMode}
          onToggleTimeline={() => {
            data.setSelectedLocationId(null)
            setTimelineMode((current) => !current)
          }}
        />
      }
      desktopSidebarWidth={360}
      mobileInitialSheetState="collapsed"
      mobileCollapsedVisibleHeight={68}
      mobilePeek={
        <div className="flex min-w-0 items-center gap-2">
          {/* The way back stays on the sheet's face: opening the timeline collapses the sheet, and the
              sidebar's own back button is then out of reach. Its own tap, not a sheet drag. */}
          <div className="shrink-0" onPointerDown={(event) => event.stopPropagation()}>
            <ProjectBackButton onBack={onBack} label={backLabel} />
          </div>
          <div className="min-w-0 flex-1 text-left">
            <div className="truncate text-xs font-semibold text-foreground">{title}</div>
            <div className="truncate text-xs text-muted-foreground">
              {recordCount.toLocaleString(DEFAULT_LOCALE)}{' '}
              {recordCount === 1 ? config.labels.recordSingular : config.labels.recordPlural}
            </div>
          </div>
        </div>
      }
      showMobilePeek
    >
      <ProjectExplorerMap
        config={config}
        data={data}
        boundary={boundary}
        timelineMode={timelineMode}
        onExitTimeline={() => {
          data.setSelectedLocationId(null)
          setTimelineMode(false)
        }}
      />
    </MapSectionLayout>
  )
}
