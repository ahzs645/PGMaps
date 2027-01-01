import { useFieldCommands } from './components/useFieldCommands'
import { ExplorerCommands } from '@/components/map/mini-apps/display'
import { FieldNotesPanel } from './components/FieldNotesPanel'
import { useEffect, useMemo, useState } from 'react'
import type { PublicationSource } from '@/features/publication/model'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { HeatmapMashupLayer } from '@/components/HeatmapMashupLayer'
import { useIsMobile } from '@/hooks/useIsMobile'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { NeighborhoodReport } from '@/components/NeighborhoodReport'
import { formatNumber } from '@/lib/format'
import { EXPLORER_DATASETS } from './constants'
import { EXPLORER_TABLE_SHAPE, explorerTableColumns } from './explorerTable'
import { ExplorerLegend } from './components/ExplorerLegend'
import { ExplorerMap } from './components/ExplorerMap'
import { ExplorerSidebar } from './components/ExplorerSidebar'
import { MobileExplorerFeatureCard } from './components/MobileExplorerFeatureCard'
import { useExplorerExport } from './hooks/useExplorerExport'
import { ALL_DATASET_IDS, useExplorerFilters } from './hooks/useExplorerFilters'
import { useExplorerItems } from './hooks/useExplorerItems'
import { useExplorerMapData } from './hooks/useExplorerMapData'
import { useExplorerSearch } from './hooks/useExplorerSearch'
import type { ExplorerDatasetId, ExplorerItem } from './types'
import { ToolState } from '@/lib/state/web/ToolState'
import { restaurantBindings } from '@/maps/foodmap/state/web'
import { monitorBindings } from '@/maps/airquality/state/web'

function ExplorerPage() {
  const [field, setField] = useState(() => location.hash.startsWith('#field='))
  useEffect(() => {
    const receive = () => {
      if (location.hash.startsWith('#field=')) setField(true)
    }
    window.addEventListener('hashchange', receive)
    return () => window.removeEventListener('hashchange', receive)
  }, [])
  const commands = useFieldCommands()
  const isMobileViewport = useIsMobile()
  const [neighborhoodPoint, setNeighborhoodPoint] = useState<{ lat: number; lng: number } | null>(null)

  const {
    geometryFilters,
    toggleGeometry,
    activeDatasetIds,
    toggleDataset,
    selectAllDatasets,
    clearDatasets,
    searchQuery,
    setSearchQuery,
    sortMode,
    setSortMode,
    selectedItemId,
    setSelectedItemId,
    spatialFilter,
    setSpatialFilter,
    dateRange,
    setDateRange,
    showHeatmap,
    setShowHeatmap,
  } = useExplorerFilters()
  const { allItems, heatmapDatasets, loading, errors } = useExplorerItems(activeDatasetIds, dateRange)
  const { filteredItems, datasetStats, selectedItem, geometrySet, datasetSet } = useExplorerSearch({
    allItems,
    geometryFilters,
    activeDatasetIds,
    searchQuery,
    sortMode,
    spatialFilter,
    selectedItemId,
    setSelectedItemId,
  })
  const { pointCollections, lineCollections, polygonCollections, legendDatasets } = useExplorerMapData(
    filteredItems,
    datasetSet,
    geometrySet,
  )
  const handleExport = useExplorerExport(filteredItems)
  const publicationSources = useMemo<PublicationSource[]>(() => {
    if (field) return []
    const collections = [...pointCollections, ...lineCollections, ...polygonCollections]
    return legendDatasets.map((dataset) => {
      const features = collections.find((c) => c.datasetId === dataset.id)!.data.features
      return {
        id: dataset.id,
        name: dataset.label,
        credit: dataset.source,
        geometry: dataset.geometryType === 'polygon' ? 'fill' : dataset.geometryType,
        features,
        style: simpleStyle(dataset.color),
        attributes: inferAttributes(features, [
          { key: 'populationDensity', label: 'People / km²' },
          { key: 'areaKm2', label: 'Area (km²)' },
        ]).filter((field) => !['itemId', 'datasetId', 'relevance'].includes(field.key)),
      }
    })
  }, [field, pointCollections, lineCollections, polygonCollections, legendDatasets])

  // One table per dataset on the map: their items share no columns but name and relevance.
  const tableSources = useMemo(() => {
    const groups = new Map<ExplorerDatasetId, ExplorerItem[]>()
    for (const item of filteredItems) {
      const group = groups.get(item.datasetId)
      if (group) group.push(item)
      else groups.set(item.datasetId, [item])
    }
    return EXPLORER_DATASETS.filter(
      (dataset) => datasetSet.has(dataset.id) && geometrySet.has(dataset.geometryType),
    ).map((dataset) => {
      const rows = groups.get(dataset.id) ?? []
      return defineTableSource<ExplorerItem>({
        id: dataset.id,
        label: dataset.label,
        color: dataset.color,
        shape: EXPLORER_TABLE_SHAPE[dataset.geometryType],
        rows,
        columns: explorerTableColumns(rows),
        getRowId: (item) => item.id,
        getRowCenter: ({ bounds }) => [(bounds.minLng + bounds.maxLng) / 2, (bounds.minLat + bounds.maxLat) / 2],
        getRowBounds: ({ bounds }) => [bounds.minLng, bounds.minLat, bounds.maxLng, bounds.maxLat],
        status: loading ? 'loading' : 'ready',
        emptyMessage: 'No items match these filters.',
        exportFileName: `explorer-${dataset.id}`,
      })
    })
  }, [datasetSet, filteredItems, geometrySet, loading])
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedItem?.id ?? null,
    onSelectRow: (item: ExplorerItem) => setSelectedItemId(item.id),
    // ExplorerMap fits the selected item, which also covers a click on the map.
    flyOnSelect: false,
    inlineButton: true,
    buttonTouchSize: 'default',
  })

  const showLegend = showHeatmap || (activeDatasetIds.length > 0 && geometryFilters.length > 0)

  return (
    <ExplorerCommands
      value={{
        field,
        local: field && commands.local,
        editing: commands.editing,
        open(action) {
          setField(true)
          commands.start(action)
        },
      }}
    >
      <MapSectionLayout
        table={field ? undefined : table}
        desktopSidebarWidth={370}
        mobilePeekTitle={field ? 'Field notes' : <>Explorer · {formatNumber(filteredItems.length)} visible</>}
        mobilePeekSubtitle={
          field ? (
            'Open, draw and share'
          ) : (
            <>
              {activeDatasetIds.length === ALL_DATASET_IDS.length
                ? 'All datasets'
                : `${activeDatasetIds.length} datasets`}
              {selectedItem ? ` · ${selectedItem.name}` : searchQuery ? ` · "${searchQuery}"` : ''}
            </>
          )
        }
        sidebar={
          field ? (
            <FieldNotesPanel back={() => setField(false)} />
          ) : (
            <ExplorerSidebar
              openField={() => setField(true)}
              className={MAP_SIDEBAR_CLASS}
              loading={loading}
              errors={errors}
              geometryFilters={geometryFilters}
              onToggleGeometry={toggleGeometry}
              datasetStats={datasetStats}
              activeDatasetIds={activeDatasetIds}
              onToggleDataset={toggleDataset}
              onSelectAllDatasets={selectAllDatasets}
              onClearDatasets={clearDatasets}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              sortMode={sortMode}
              onSortModeChange={setSortMode}
              items={filteredItems}
              selectedItem={selectedItem}
              onSelectItem={setSelectedItemId}
              onClearSelection={() => setSelectedItemId(null)}
              spatialFilter={spatialFilter}
              onClearSpatialFilter={() => setSpatialFilter(null)}
              dateRange={dateRange}
              onDateRangeChange={setDateRange}
              onExport={handleExport}
              publicationSources={publicationSources}
              showHeatmap={showHeatmap}
              onToggleHeatmap={() => setShowHeatmap((current) => !current)}
            />
          )
        }
      >
        <div className="relative h-full">
          <ExplorerMap
            field={field}
            pointCollections={field || showHeatmap ? [] : pointCollections}
            lineCollections={field ? [] : lineCollections}
            polygonCollections={field ? [] : polygonCollections}
            selectedItem={field ? null : selectedItem}
            onItemSelect={(itemId) => {
              setSelectedItemId((current) => (current === itemId ? null : itemId))
              const datasetId = filteredItems.find((item) => item.id === itemId)?.datasetId
              if (datasetId) table.follow(datasetId)
            }}
            spatialFilter={spatialFilter}
            onSpatialFilterChange={setSpatialFilter}
            onMapRightClick={field ? undefined : (lng, lat) => setNeighborhoodPoint({ lat, lng })}
            heatmapLayer={!field && showHeatmap ? <HeatmapMashupLayer datasets={heatmapDatasets} visible /> : null}
            loading={!field && loading}
            table={table}
          />

          {!field && neighborhoodPoint && (
            <NeighborhoodReport
              lat={neighborhoodPoint.lat}
              lng={neighborhoodPoint.lng}
              onClose={() => setNeighborhoodPoint(null)}
            />
          )}

          {!field && showLegend && (
            <ExplorerLegend
              legendDatasets={legendDatasets}
              datasetStats={datasetStats}
              selectedItem={selectedItem}
              defaultDetailDisplay="count"
              allowDetailToggle
            />
          )}

          {!field && isMobileViewport && selectedItem && (
            <MobileExplorerFeatureCard item={selectedItem} onClose={() => setSelectedItemId(null)} />
          )}
        </div>
      </MapSectionLayout>
    </ExplorerCommands>
  )
}

const explorerBindings = [...restaurantBindings, ...monitorBindings]

/** The explorer, in its own registry (`docs/state-atoms.md`, **Registries**). */
export default function ExplorerSection() {
  return (
    <ToolState initialValues={explorerBindings}>
      <ExplorerPage />
    </ToolState>
  )
}
