import { useLayoutEffect, useMemo, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Download, FileOutput, NotebookPen } from 'lucide-react'
import type { PublicationSource } from '@/features/publication/model'
import { usePublicationMaps } from '@/features/publication/usePublicationMaps'
import { ReportDates } from '@/components/map/ReportDates'
import { AppSelect } from '@/components/ui/select'
import {
  FilterChipGroup,
  InlineAlert,
  MapSidebarShell,
  SearchInput,
  SelectedItemCard,
  SidebarSection,
  ToggleChip,
} from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SIDEBAR_SCROLL_SELECTOR } from '@/components/ui/sidebar-scroll-fallback'
import { StatGroup } from '@/components/ui/stat-group'
import { StickyListToolbar, useRevealBelowSticky } from '@/components/ui/sticky-list-toolbar'
import { SelectAllActions, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { DATASETS } from '@/lib/dataCatalog'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { GEOMETRY_TYPE_LABEL, RELEVANCE_DESCRIPTION } from '../constants'
import type {
  ExplorerDatasetId,
  ExplorerDatasetStat,
  ExplorerGeometryType,
  ExplorerItem,
  SpatialFilter,
} from '../types'
import { ExplorerItemDetails, formatRelevance, formatRelevanceBreakdown } from './ExplorerItemDetails'

interface ExplorerSidebarProps {
  openField: () => void
  className?: string
  loading: boolean
  errors: string[]
  geometryFilters: ExplorerGeometryType[]
  onToggleGeometry: (geometryType: ExplorerGeometryType) => void
  datasetStats: ExplorerDatasetStat[]
  activeDatasetIds: ExplorerDatasetId[]
  onToggleDataset: (datasetId: ExplorerDatasetId) => void
  onSelectAllDatasets: () => void
  onClearDatasets: () => void
  searchQuery: string
  onSearchQueryChange: (query: string) => void
  sortMode: 'relevance' | 'name'
  onSortModeChange: (mode: 'relevance' | 'name') => void
  items: ExplorerItem[]
  selectedItem: ExplorerItem | null
  onSelectItem: (itemId: string) => void
  onClearSelection: () => void
  spatialFilter: SpatialFilter | null
  onClearSpatialFilter: () => void
  dateRange: { from: string; to: string }
  onDateRangeChange: (range: { from: string; to: string }) => void
  onExport: (format: 'csv' | 'geojson') => void
  publicationSources: PublicationSource[]
  showHeatmap: boolean
  onToggleHeatmap: () => void
}

export function ExplorerSidebar({
  openField,
  className,
  loading,
  errors,
  geometryFilters,
  onToggleGeometry,
  datasetStats,
  activeDatasetIds,
  onToggleDataset,
  onSelectAllDatasets,
  onClearDatasets,
  searchQuery,
  onSearchQueryChange,
  sortMode,
  onSortModeChange,
  items,
  selectedItem,
  onSelectItem,
  onClearSelection,
  spatialFilter,
  onClearSpatialFilter,
  dateRange,
  onDateRangeChange,
  onExport,
  publicationSources,
  showHeatmap,
  onToggleHeatmap,
}: ExplorerSidebarProps) {
  // Switching to Field notes unmounts the dataset sidebar and its WebMCP tools together.
  const publication = usePublicationMaps(publicationSources)
  const datasetSet = useMemo(() => new Set(activeDatasetIds), [activeDatasetIds])
  const toolbarRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const selectedCardRef = useRef<HTMLDivElement>(null)

  // Opening search from the map can leave the field at the bottom edge of the sheet.
  // Bring the whole toolbar and its results into the sidebar without scrolling the map.
  function revealSearch() {
    const toolbar = toolbarRef.current
    if (document.activeElement !== searchRef.current) return
    const pane = toolbar?.closest<HTMLElement>(SIDEBAR_SCROLL_SELECTOR)
    if (!toolbar || !pane) return
    const row = toolbar.getBoundingClientRect()
    const viewport = pane.getBoundingClientRect()
    if (row.bottom > viewport.bottom) pane.scrollTop += row.top - viewport.top
  }

  // Results can arrive after focus and move the field as the list mounts.
  useLayoutEffect(revealSearch, [loading, items.length])

  const geometryCounts = useMemo(
    () => ({
      point: items.filter((item) => item.geometryType === 'point').length,
      line: items.filter((item) => item.geometryType === 'line').length,
      polygon: items.filter((item) => item.geometryType === 'polygon').length,
    }),
    [items],
  )

  // Picking an item on the map inserts its card above the list, out of view
  // if the list was scrolled. Bring it in under the toolbar.
  useRevealBelowSticky(toolbarRef, selectedCardRef, selectedItem?.id)

  // A dataset that failed beside others that loaded must not hide their rows.
  const listError = !loading && items.length === 0 && errors.length > 0 ? errors.join(' ') : null

  return (
    <MapSidebarShell
      className={cn('w-full', className)}
      title="Explorer"
      subtitle="Showcase all point, line, and polygon datasets in one map."
      dataset={DATASETS.explorer}
      actions={
        <ToggleChip active={showHeatmap} onClick={onToggleHeatmap} tone="orange" className="font-medium touch:min-h-10">
          {showHeatmap ? 'Heatmap ON' : 'Heatmap'}
        </ToggleChip>
      }
    >
      <div className="px-3 py-2">
        <Button size="sm" variant="outline" className="w-full" onClick={openField}>
          <NotebookPen />
          Field notes
        </Button>
      </div>
      {/* Geometry filters */}
      <SidebarSection title="Geometry Types">
        <FilterChipGroup
          items={(['point', 'line', 'polygon'] as const).map((geometryType) => ({
            value: geometryType,
            label: GEOMETRY_TYPE_LABEL[geometryType],
          }))}
          selectedValues={geometryFilters}
          onToggle={onToggleGeometry}
          layout="grid"
          showDot={false}
          selectedClassName="border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100"
          chipClassName="justify-center rounded border px-2 py-1.5 font-medium"
        />
        <StatGroup
          className="mt-2"
          items={[
            { label: 'points', value: formatNumber(geometryCounts.point), valueClassName: 'text-sm md:text-sm' },
            { label: 'lines', value: formatNumber(geometryCounts.line), valueClassName: 'text-sm md:text-sm' },
            { label: 'polygons', value: formatNumber(geometryCounts.polygon), valueClassName: 'text-sm md:text-sm' },
          ]}
        />
      </SidebarSection>

      {/* Datasets */}
      <SidebarSection
        title="Datasets"
        subtitle={`${datasetSet.size} of ${datasetStats.length} active`}
        actions={<SelectAllActions onAll={onSelectAllDatasets} onNone={onClearDatasets} />}
      >
        {/* Fit five complete rows (3rem plus borders) and four gaps. */}
        <div
          role="group"
          aria-label="Dataset filters"
          className="max-h-[calc(16rem+10px)] snap-y space-y-1 overflow-y-auto pr-1"
        >
          {datasetStats.map((stat) => {
            const active = datasetSet.has(stat.dataset.id)
            return (
              <ToggleRow
                key={stat.dataset.id}
                className="snap-start"
                active={active}
                tone="cyan"
                onClick={() => onToggleDataset(stat.dataset.id)}
                leading={
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: stat.dataset.color }}
                    aria-hidden="true"
                  />
                }
                label={stat.dataset.label}
                description={`${GEOMETRY_TYPE_LABEL[stat.dataset.geometryType]} · ${
                  active ? `avg relevance ${formatRelevance(stat.averageRelevance)}` : 'click to load'
                }`}
                trailing={<span className="tabular-nums">{active ? formatNumber(stat.count) : 'Off'}</span>}
              />
            )
          })}
        </div>
      </SidebarSection>

      <SidebarSection className="space-y-2">
        <ReportDates dateRange={dateRange} onDateRangeChange={onDateRangeChange} />

        {/* Spatial filter indicator */}
        {spatialFilter && (
          <div className="flex items-center justify-between rounded-md border border-cyan-300/50 bg-cyan-50 px-2 py-1.5 text-xs dark:border-cyan-900/60 dark:bg-cyan-950/25">
            <span className="text-cyan-800 dark:text-cyan-200">Spatial filter active (draw on map)</span>
            <TextButton onClick={onClearSpatialFilter} className="text-cyan-600 hover:text-cyan-800 dark:text-cyan-400">
              Clear
            </TextButton>
          </div>
        )}

        <p className="text-xs leading-relaxed text-muted-foreground">{RELEVANCE_DESCRIPTION}</p>
      </SidebarSection>

      {/* Search and sort stay reachable while the list scrolls. */}
      <StickyListToolbar
        ref={toolbarRef}
        search={
          <SearchInput
            ref={searchRef}
            value={searchQuery}
            onFocus={revealSearch}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            onClear={() => onSearchQueryChange('')}
            icon
            placeholder="Search names, IDs, subtitles..."
            aria-label="Search explorer items"
            className="focus:ring-cyan-500"
          />
        }
        controls={
          <div className="flex flex-wrap gap-1">
            <Button
              type="button"
              size="field"
              touchSize="default"
              variant="outline"
              className="gap-1 px-1.5 [&_svg]:size-3.5"
              title="Publication map"
              aria-label="Publication map"
              disabled={!publicationSources.length}
              onClick={() =>
                publication.open(
                  selectedItem?.datasetId ??
                    (showHeatmap ? publicationSources.find((s) => s.geometry === 'point')?.id : undefined),
                )
              }
            >
              <FileOutput />
              Map
            </Button>
            {(['csv', 'geojson'] as const).map((format) => {
              const label = format === 'csv' ? 'CSV' : 'GeoJSON'
              return (
                <Button
                  key={format}
                  type="button"
                  size="field"
                  touchSize="default"
                  variant="outline"
                  className="gap-1 px-1.5 [&_svg]:size-3.5"
                  onClick={() => onExport(format)}
                  aria-label={`Export ${label}`}
                  title={`Export ${label}`}
                >
                  <Download />
                  {label}
                </Button>
              )
            })}
          </div>
        }
        sort={
          <AppSelect
            value={sortMode}
            onValueChange={(value) => onSortModeChange(value as 'relevance' | 'name')}
            options={[
              { value: 'relevance', label: 'Relevance' },
              { value: 'name', label: 'Name' },
            ]}
            className="w-28"
            triggerAriaLabel="Sort explorer items"
            triggerClassName="h-8 rounded text-xs focus:ring-2 focus:ring-cyan-500 touch:h-10"
          />
        }
        count={
          !loading ? (
            <>
              {formatNumber(items.length)} {items.length === 1 ? 'item' : 'items'} visible
            </>
          ) : undefined
        }
      />

      {/* Selected item panel */}
      {selectedItem && (
        <div ref={selectedCardRef}>
          <SidebarSection>
            <SelectedItemCard
              tone="cyan"
              title={selectedItem.name}
              subtitle={selectedItem.subtitle}
              onClear={onClearSelection}
            >
              <ExplorerItemDetails item={selectedItem} className="mt-2" />
            </SelectedItemCard>
          </SidebarSection>
        </div>
      )}

      {errors.length > 0 && !listError && (
        <InlineAlert tone="error" className="m-3">
          {errors.map((error, index) => (
            <div key={`${error}-${index}`}>{error}</div>
          ))}
        </InlineAlert>
      )}

      {/* Item list */}
      <ListState
        loading={loading}
        loadingLabel="Loading explorer datasets..."
        error={listError}
        errorTitle="Could not load explorer datasets"
        empty={items.length === 0}
        emptyLabel="No items match these filters."
        onReset={searchQuery ? () => onSearchQueryChange('') : undefined}
        resetLabel="Clear search"
      >
        <VirtualResultList items={items} getKey={(item) => item.id} estimateSize={68} label="Explorer results">
          {(item) => (
            <ResultRow
              accent="cyan"
              selected={selectedItem?.id === item.id}
              onClick={() => onSelectItem(item.id)}
              title={item.name}
              subtitle={item.subtitle}
              trailing={
                <span
                  className="cursor-help text-xs text-cyan-700 dark:text-cyan-300"
                  title={formatRelevanceBreakdown(item)}
                >
                  {formatRelevance(item.relevance)}
                </span>
              }
            />
          )}
        </VirtualResultList>
      </ListState>
      {publication.dialog}
    </MapSidebarShell>
  )
}
