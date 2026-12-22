import { LegendList } from '@/components/ui/legend-list'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { point as turfPoint } from '@turf/helpers'
import { Map, MapControls, MapPopup } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { useIsMobile } from '@/hooks/useIsMobile'
import { CENTER, YEAR_FILTER_DOMAIN, neighbourhoodFeatures, parkFeatures, routeFeatures } from './dev-interact/data'
import { DesktopFeaturePopup } from './dev-interact/DesktopFeaturePopup'
import { MapLegendPanel, LegendItem } from '@/components/ui/map-panels'
import { MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { interactTableSources } from './dev-interact/tableSources'
import { MobileFeatureInspector } from './dev-interact/FeatureInspector'
import {
  featureBounds,
  featureMatchesYearRange,
  filterCollection,
  layerLabel,
  relatedFeaturesAtPoint,
} from './dev-interact/geo'
import { CollapseInspectorOnMapDrag, DismissSelectionOnMapClick, ZoomToFeature } from './dev-interact/MapBehaviors'
import { MapSearchSheet } from './dev-interact/MapSearchSheet'
import { MapMeasureOverlay } from '@/components/ui/map-measure-overlay'
import { MapSketch, useMapSketch } from '@/components/ui/map-sketch'
import { Scale } from './dev-interact/Scale'
import { DevInteractSidebar } from './dev-interact/Sidebar'
import type {
  FeatureAction,
  InteractFeature,
  InteractFeatureProperties,
  LayerId,
  ScalePosition,
  YearRange,
} from './dev-interact/types'

type MobileSheetState = 'collapsed' | 'half' | 'full'
type MobilePanelMode =
  | 'controls'
  | 'controlsDocked'
  | 'featureExpanded'
  | 'featureCollapsed'
  | 'controlsOverFeatureExpanded'
  | 'controlsOverFeatureCollapsed'

interface MobilePanelState {
  mode: MobilePanelMode
  snapTo?: MobileSheetState
  snapKey: number
}

type MobilePanelAction =
  | { type: 'reset' }
  | { type: 'selectFeature' }
  | { type: 'dismissFeatureToControlsDock' }
  | { type: 'bringFeatureToFront' }
  | { type: 'expandFeature' }
  | { type: 'collapseFeature' }
  | { type: 'dockFeatureBehindControls' }
  | { type: 'dockControls' }
  | { type: 'syncControlsSheet'; sheetState: MobileSheetState }

const MOBILE_FEATURE_SHEET_VISIBLE_HEIGHT = 300
const MOBILE_FEATURE_COLLAPSED_VISIBLE_HEIGHT = 98
const MOBILE_CONTROLS_DOCKED_VISIBLE_HEIGHT = 56
const FEATURE_SELECT_DISMISS_SUPPRESS_MS = 150
const MAP_DRAG_DISMISS_SUPPRESS_MS = 650
const ROUTE_HIT_DISTANCE_DEGREES = 0.0012

const initialMobilePanelState: MobilePanelState = {
  mode: 'controls',
  snapKey: 0,
}

function bumpSnap(state: MobilePanelState, mode: MobilePanelMode, snapTo?: MobileSheetState): MobilePanelState {
  return { mode, snapTo, snapKey: state.snapKey + 1 }
}

function mobilePanelReducer(state: MobilePanelState, action: MobilePanelAction): MobilePanelState {
  switch (action.type) {
    case 'reset':
      return initialMobilePanelState
    case 'selectFeature':
      return { mode: 'featureExpanded', snapKey: state.snapKey }
    case 'dismissFeatureToControlsDock':
    case 'dockControls':
      return bumpSnap(state, 'controlsDocked', 'collapsed')
    case 'bringFeatureToFront':
      return bumpSnap(
        state,
        state.mode === 'controlsOverFeatureCollapsed' ? 'featureCollapsed' : 'featureExpanded',
        state.mode === 'controlsOverFeatureCollapsed' ? 'collapsed' : undefined,
      )
    case 'expandFeature':
      return { mode: 'featureExpanded', snapKey: state.snapKey }
    case 'collapseFeature':
      return bumpSnap(state, 'featureCollapsed', 'collapsed')
    case 'dockFeatureBehindControls':
      return bumpSnap(
        state,
        state.mode === 'featureCollapsed' || state.mode === 'controlsOverFeatureCollapsed'
          ? 'controlsOverFeatureCollapsed'
          : 'controlsOverFeatureExpanded',
      )
    case 'syncControlsSheet':
      if (state.mode !== 'controls' && state.mode !== 'controlsDocked') return state
      if (state.snapTo && action.sheetState !== state.snapTo) return state
      return {
        mode: action.sheetState === 'collapsed' ? 'controlsDocked' : 'controls',
        snapKey: state.snapKey,
      }
    default:
      return state
  }
}

function pointToSegmentDistance(point: [number, number], start: [number, number], end: [number, number]) {
  const [px, py] = point
  const [ax, ay] = start
  const [bx, by] = end
  const dx = bx - ax
  const dy = by - ay
  if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function pointNearLine(point: [number, number], coordinates: GeoJSON.Position[]) {
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1] as [number, number]
    const end = coordinates[index] as [number, number]
    if (pointToSegmentDistance(point, start, end) <= ROUTE_HIT_DISTANCE_DEGREES) return true
  }
  return false
}

function DevInteract() {
  const [visibleLayers, setVisibleLayers] = useState<Record<LayerId, boolean>>({
    parks: true,
    routes: true,
    neighbourhoods: true,
  })
  const [selectedFeature, setSelectedFeature] = useState<InteractFeature | null>(null)
  const [selectedFeatures, setSelectedFeatures] = useState<InteractFeature[]>([])
  const [selectedFeatureIndex, setSelectedFeatureIndex] = useState(0)
  const [selectedLngLat, setSelectedLngLat] = useState<[number, number] | null>(null)
  const [mobilePanel, dispatchMobilePanel] = useReducer(mobilePanelReducer, initialMobilePanelState)
  const [openInEnabled, setOpenInEnabled] = useState(true)
  const [scaleVisible, setScaleVisible] = useState(true)
  const [scalePosition, setScalePosition] = useState<ScalePosition>('bottom-center')
  const [hiddenFeatureIds, setHiddenFeatureIds] = useState<Set<string>>(() => new Set())
  const [isolatedFeatureId, setIsolatedFeatureId] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchMounted, setSearchMounted] = useState(false)
  const [zoomFeature, setZoomFeature] = useState<{ feature: InteractFeature; nonce: number } | null>(null)
  const [yearRange, setYearRange] = useState<YearRange>(YEAR_FILTER_DOMAIN)
  const measurement = useMapSketch()
  const measurementMode = measurement.state.mode
  const isMobileViewport = useIsMobile()
  const skipNextMapDismiss = useRef(false)
  const skipMapDismissUntil = useRef(0)

  const mobileInspectorCollapsed =
    mobilePanel.mode === 'featureCollapsed' || mobilePanel.mode === 'controlsOverFeatureCollapsed'
  const mobileControlsExpanded =
    mobilePanel.mode === 'controlsOverFeatureExpanded' || mobilePanel.mode === 'controlsOverFeatureCollapsed'
  const mobileControlsDocked = mobilePanel.mode === 'controlsDocked'
  const mobileFeatureExpandedInFront = selectedFeature && !mobileInspectorCollapsed && !mobileControlsExpanded
  const mobileSnapVisibleHeight = selectedFeature
    ? !mobileInspectorCollapsed || mobileControlsExpanded
      ? MOBILE_FEATURE_SHEET_VISIBLE_HEIGHT
      : MOBILE_FEATURE_COLLAPSED_VISIBLE_HEIGHT
    : mobileControlsDocked
      ? MOBILE_CONTROLS_DOCKED_VISIBLE_HEIGHT
      : undefined

  const filteredNeighbourhoodFeatures = useMemo(
    () => filterCollection(neighbourhoodFeatures, hiddenFeatureIds, isolatedFeatureId, yearRange),
    [hiddenFeatureIds, isolatedFeatureId, yearRange],
  )
  const filteredParkFeatures = useMemo(
    () => filterCollection(parkFeatures, hiddenFeatureIds, isolatedFeatureId, yearRange),
    [hiddenFeatureIds, isolatedFeatureId, yearRange],
  )
  const filteredRouteFeatures = useMemo(
    () => filterCollection(routeFeatures, hiddenFeatureIds, isolatedFeatureId, yearRange),
    [hiddenFeatureIds, isolatedFeatureId, yearRange],
  )

  const clearSelection = useCallback(() => {
    setSelectedFeature(null)
    setSelectedFeatures([])
    setSelectedFeatureIndex(0)
    setSelectedLngLat(null)
    dispatchMobilePanel({ type: 'reset' })
  }, [])

  const bringMobileInspectorToFront = useCallback(() => {
    dispatchMobilePanel({ type: 'bringFeatureToFront' })
  }, [])

  const dismissMobileSelection = useCallback(() => {
    setSelectedFeature(null)
    setSelectedFeatures([])
    setSelectedFeatureIndex(0)
    setSelectedLngLat(null)
    dispatchMobilePanel({ type: 'dismissFeatureToControlsDock' })
  }, [])

  const setSelection = useCallback(
    (feature: InteractFeature, point: [number, number]) => {
      if (selectedFeature?.properties.id === feature.properties.id) {
        return
      }

      skipNextMapDismiss.current = true
      skipMapDismissUntil.current = Date.now() + FEATURE_SELECT_DISMISS_SUPPRESS_MS
      const features = relatedFeaturesAtPoint(point, feature, (candidate) =>
        featureMatchesYearRange(candidate, yearRange),
      )
      setSelectedFeature(feature)
      setSelectedFeatures(features)
      setSelectedFeatureIndex(0)
      setSelectedLngLat(point)
      dispatchMobilePanel({ type: 'selectFeature' })
    },
    [selectedFeature?.properties.id, yearRange],
  )

  const tableSources = useMemo(
    () =>
      interactTableSources({
        parks: filteredParkFeatures.features,
        neighbourhoods: filteredNeighbourhoodFeatures.features,
        routes: filteredRouteFeatures.features,
      }),
    [filteredNeighbourhoodFeatures, filteredParkFeatures, filteredRouteFeatures],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedFeature?.properties.id ?? null,
    onSelectRow: (feature: InteractFeature) => {
      const bounds = featureBounds(feature)
      setSelection(feature, [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2])
    },
  })
  const { open: openTable } = table

  useEffect(() => {
    const openSearch = () => {
      setSearchMounted(true)
      setSearchOpen(true)
    }
    window.addEventListener('pgmaps:open-map-search', openSearch)
    return () => window.removeEventListener('pgmaps:open-map-search', openSearch)
  }, [])

  useEffect(() => {
    const hidden = measurementMode !== 'idle'
    window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))
    return () => {
      if (hidden) {
        window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden: false } }))
      }
    }
  }, [measurementMode])

  const selectPolygon = useCallback(
    (id: string, collection: GeoJSON.FeatureCollection<GeoJSON.Polygon, InteractFeatureProperties>) => {
      const feature = collection.features.find((candidate) => candidate.properties.id === id) ?? null
      if (feature) {
        const bounds = featureBounds(feature)
        setSelection(feature, [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2])
      } else {
        clearSelection()
      }
    },
    [clearSelection, setSelection],
  )

  const selectRoute = useCallback(
    (id: string) => {
      const feature = routeFeatures.features.find((candidate) => candidate.properties.id === id) ?? null
      if (feature) {
        const coordinates = feature.geometry.coordinates
        setSelection(feature, coordinates[Math.floor(coordinates.length / 2)] as [number, number])
      } else {
        clearSelection()
      }
    },
    [clearSelection, setSelection],
  )

  const suppressNextMapDismiss = useCallback((durationMs: number) => {
    skipNextMapDismiss.current = true
    skipMapDismissUntil.current = Date.now() + durationMs
  }, [])

  const shouldSuppressMapDismiss = useCallback(() => {
    const now = Date.now()
    if (now < skipMapDismissUntil.current) {
      if (skipNextMapDismiss.current) {
        skipNextMapDismiss.current = false
      }
      return true
    }
    if (!skipNextMapDismiss.current) return false
    skipNextMapDismiss.current = false
    return false
  }, [])

  const dismissSelectionForViewport = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false)
      return
    }
    if (selectedFeature) {
      if (isMobileViewport) {
        dismissMobileSelection()
        return
      }
      clearSelection()
      return
    }
    dispatchMobilePanel({ type: 'dockControls' })
  }, [clearSelection, dismissMobileSelection, isMobileViewport, searchOpen, selectedFeature])

  const selectFeature = useCallback(
    (feature: InteractFeature) => {
      if (feature.geometry.type === 'LineString') {
        const coordinates = feature.geometry.coordinates
        setSelection(feature, coordinates[Math.floor(coordinates.length / 2)] as [number, number])
        setZoomFeature({ feature, nonce: Date.now() })
        return
      }

      const bounds = featureBounds(feature)
      setSelection(feature, [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2])
      setZoomFeature({ feature, nonce: Date.now() })
    },
    [setSelection],
  )

  const findInteractFeature = useCallback((id: string) => {
    return (
      [...neighbourhoodFeatures.features, ...parkFeatures.features, ...routeFeatures.features].find(
        (feature) => feature.properties.id === id,
      ) ?? null
    )
  }, [])

  const handleRenderedFeatureTap = useCallback(
    (featureIds: string[]) => {
      const currentId = selectedFeature?.properties.id ?? null
      const targetId = featureIds.find((id) => id !== currentId) ?? featureIds[0] ?? null
      if (!targetId) return false

      if (targetId === currentId) {
        if (isMobileViewport) {
          dismissMobileSelection()
          return true
        }
        clearSelection()
        return true
      }

      const feature = findInteractFeature(targetId)
      if (!feature) return false
      selectFeature(feature)
      return true
    },
    [
      clearSelection,
      dismissMobileSelection,
      findInteractFeature,
      isMobileViewport,
      selectFeature,
      selectedFeature?.properties.id,
    ],
  )

  const handleMapFeatureTap = useCallback(
    (lngLat: [number, number]) => {
      const clickPoint = turfPoint(lngLat)
      const polygonHits = [...neighbourhoodFeatures.features, ...parkFeatures.features].filter((feature) =>
        booleanPointInPolygon(clickPoint, feature),
      )
      const routeHits = routeFeatures.features.filter((feature) => pointNearLine(lngLat, feature.geometry.coordinates))
      const hits = [...polygonHits, ...routeHits]
      if (hits.length === 0) return false

      const currentId = selectedFeature?.properties.id ?? null
      const target = hits.find((feature) => feature.properties.id !== currentId) ?? hits[0]
      if (target.properties.id === currentId) {
        if (isMobileViewport) {
          dismissMobileSelection()
          return true
        }
        clearSelection()
        return true
      }

      selectFeature(target)
      return true
    },
    [clearSelection, dismissMobileSelection, isMobileViewport, selectFeature, selectedFeature?.properties.id],
  )

  const toggleLayer = useCallback((layer: LayerId) => {
    setVisibleLayers((current) => ({ ...current, [layer]: !current[layer] }))
  }, [])

  const isolateLayer = useCallback((layer: LayerId) => {
    setVisibleLayers((current) => {
      const layers = Object.keys(current) as LayerId[]
      const alreadyIsolated = current[layer] && layers.every((id) => id === layer || !current[id])
      return Object.fromEntries(layers.map((id) => [id, alreadyIsolated ? true : id === layer])) as Record<
        LayerId,
        boolean
      >
    })
  }, [])

  const { start: startSketch, clear: clearMeasurement, finish: finishMeasurement } = measurement
  const startMeasurement = useCallback(() => {
    clearSelection()
    startSketch('polygon')
  }, [clearSelection, startSketch])

  const startCircleMeasurement = useCallback(() => {
    clearSelection()
    startSketch('circle')
  }, [clearSelection, startSketch])

  const handleFeatureAction = useCallback(
    (action: FeatureAction, feature: InteractFeature) => {
      if (action === 'hide') {
        setHiddenFeatureIds((current) => new Set(current).add(feature.properties.id))
        clearSelection()
        return
      }
      if (action === 'zoom') {
        setZoomFeature({ feature, nonce: Date.now() })
        return
      }
      if (action === 'show-only') {
        setIsolatedFeatureId(feature.properties.id)
        setHiddenFeatureIds(new Set())
        return
      }
      if (action === 'show-others') {
        setIsolatedFeatureId(null)
        setHiddenFeatureIds((current) => {
          if (!current.has(feature.properties.id)) return current
          const next = new Set(current)
          next.delete(feature.properties.id)
          return next
        })
        return
      }
      openTable(feature.properties.layer)
    },
    [clearSelection, openTable],
  )

  const sidebar = (
    <DevInteractSidebar
      className={MAP_SIDEBAR_CLASS}
      visibleLayers={visibleLayers}
      measurementMode={measurementMode}
      measurementStats={measurement.stats}
      measurementPointCount={measurement.state.points.length}
      onToggleLayer={toggleLayer}
      onIsolateLayer={isolateLayer}
      yearRange={yearRange}
      onYearRangeChange={(range) => {
        clearSelection()
        setYearRange(range)
      }}
      onOpenSearch={() => {
        setSearchMounted(true)
        setSearchOpen(true)
      }}
      onStartMeasurement={startMeasurement}
      onStartCircleMeasurement={startCircleMeasurement}
      onFinishMeasurement={finishMeasurement}
      onClearMeasurement={clearMeasurement}
      openInEnabled={openInEnabled}
      onOpenInEnabledChange={setOpenInEnabled}
      scaleVisible={scaleVisible}
      onScaleVisibleChange={setScaleVisible}
      scalePosition={scalePosition}
      onScalePositionChange={setScalePosition}
    />
  )

  return (
    <MapSectionLayout
      desktopSidebarWidth={320}
      mobileInitialSheetState="collapsed"
      suppressMobileSheet={measurementMode !== 'idle'}
      showMobilePeek={Boolean(selectedFeature && mobileControlsExpanded)}
      mobilePeek={
        mobileFeatureExpandedInFront ? (
          <div className="h-8" aria-hidden="true" />
        ) : (
          <button
            type="button"
            className="min-w-0 text-left"
            data-map-mobile-sheet-peek-action="true"
            aria-label={
              selectedFeature && mobileControlsExpanded ? 'Show selected feature card' : 'Interactive map controls'
            }
            onClick={
              selectedFeature && mobileControlsExpanded
                ? (event) => {
                    event.stopPropagation()
                    bringMobileInspectorToFront()
                  }
                : undefined
            }
            onTouchStart={selectedFeature && mobileControlsExpanded ? (event) => event.stopPropagation() : undefined}
            onPointerDown={selectedFeature && mobileControlsExpanded ? (event) => event.stopPropagation() : undefined}
            onMouseDown={selectedFeature && mobileControlsExpanded ? (event) => event.stopPropagation() : undefined}
          >
            <span className="block truncate text-xs font-semibold text-foreground">
              {selectedFeature && mobileControlsExpanded ? selectedFeature.properties.name : 'Interactive map controls'}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {selectedFeature && mobileControlsExpanded
                ? layerLabel(selectedFeature.properties.layer)
                : measurementMode === 'drawing'
                  ? `${measurement.state.points.length} measurement points`
                  : 'Legend, actions, and popup cards'}
            </span>
          </button>
        )
      }
      mobileSnapVisibleHeight={mobileSnapVisibleHeight}
      mobileSnapTo={mobilePanel.snapTo}
      mobileSnapKey={mobilePanel.snapKey}
      mobileSheetInteractive={!selectedFeature || mobileControlsExpanded}
      mobileScrimEnabled={false}
      onMobileSheetStateChange={(sheetState) => dispatchMobilePanel({ type: 'syncControlsSheet', sheetState })}
      sidebar={sidebar}
      table={table}
    >
      <div className="relative h-full">
        <Map
          center={CENTER}
          zoom={11.1}
          attributionControl={false}
          deferResize={table.deferResize}
          controls={<MapControls position="top-right" className="top-16 md:top-2" />}
        >
          <MapTableBridge table={table} />
          {Object.values(visibleLayers).some(Boolean) && measurementMode !== 'drawing' && (
            <MapLegendPanel title="Active layers" width="sm" collapsible defaultCollapsed="mobile">
              <LegendList>
                {tableSources.map(
                  (layer) =>
                    visibleLayers[layer.id as LayerId] &&
                    layer.color && (
                      <LegendItem
                        key={layer.id}
                        label={layer.label}
                        color={layer.color}
                        swatchShape={layer.shape === 'line' ? 'line' : 'square'}
                      />
                    ),
                )}
              </LegendList>
            </MapLegendPanel>
          )}
          {zoomFeature && <ZoomToFeature feature={zoomFeature.feature} nonce={zoomFeature.nonce} />}
          <CollapseInspectorOnMapDrag
            enabled={measurementMode !== 'drawing'}
            onCollapse={() => {
              suppressNextMapDismiss(MAP_DRAG_DISMISS_SUPPRESS_MS)
              dispatchMobilePanel({ type: 'collapseFeature' })
            }}
          />
          <DismissSelectionOnMapClick
            enabled={measurementMode !== 'drawing'}
            shouldSkip={shouldSuppressMapDismiss}
            onMapTap={handleMapFeatureTap}
            onFeatureTap={handleRenderedFeatureTap}
            onDismiss={dismissSelectionForViewport}
          />

          <MapFillLayer
            data={filteredNeighbourhoodFeatures}
            fillColor="#8b5cf6"
            fillOpacity={0.12}
            lineColor="#6d28d9"
            lineWidth={1}
            idProperty="id"
            selectedId={selectedFeature?.properties.layer === 'neighbourhoods' ? selectedFeature.properties.id : null}
            visible={visibleLayers.neighbourhoods}
            onFeatureClick={
              measurementMode === 'drawing' ? undefined : (id) => selectPolygon(id, neighbourhoodFeatures)
            }
          />
          <MapFillLayer
            data={filteredParkFeatures}
            fillColor="#22c55e"
            fillOpacity={0.32}
            lineColor="#15803d"
            lineWidth={1.3}
            idProperty="id"
            selectedId={selectedFeature?.properties.layer === 'parks' ? selectedFeature.properties.id : null}
            visible={visibleLayers.parks}
            onFeatureClick={measurementMode === 'drawing' ? undefined : (id) => selectPolygon(id, parkFeatures)}
          />
          <MapLineLayer
            data={filteredRouteFeatures}
            color="#0ea5e9"
            width={4}
            opacity={0.82}
            idProperty="id"
            selectedId={selectedFeature?.properties.layer === 'routes' ? selectedFeature.properties.id : null}
            visible={visibleLayers.routes}
            onFeatureClick={measurementMode === 'drawing' ? undefined : (id) => selectRoute(id)}
          />

          {/* On a phone the circle draws itself in MapMeasureOverlay, with a handle on its edge. */}
          <MapSketch sketch={measurement} circleOutline={!isMobileViewport} testId="measurement" />

          {measurementMode !== 'drawing' && selectedFeature && selectedLngLat && !isMobileViewport && (
            <MapPopup
              longitude={selectedLngLat[0]}
              latitude={selectedLngLat[1]}
              onClose={clearSelection}
              closeButton={false}
              className="hidden border-0 bg-transparent p-0 shadow-none md:block"
            >
              <DesktopFeaturePopup
                feature={selectedFeatures[selectedFeatureIndex] ?? selectedFeature}
                count={selectedFeatures.length}
                index={selectedFeatureIndex}
                onPrevious={() =>
                  setSelectedFeatureIndex((current) => {
                    const next = current <= 0 ? Math.max(0, selectedFeatures.length - 1) : current - 1
                    setSelectedFeature(selectedFeatures[next] ?? selectedFeature)
                    return next
                  })
                }
                onNext={() =>
                  setSelectedFeatureIndex((current) => {
                    const next = selectedFeatures.length === 0 ? 0 : (current + 1) % selectedFeatures.length
                    setSelectedFeature(selectedFeatures[next] ?? selectedFeature)
                    return next
                  })
                }
                onClose={clearSelection}
              />
            </MapPopup>
          )}

          <MapMeasureOverlay sketch={measurement} />
          {scaleVisible && <Scale position={scalePosition} />}
        </Map>

        {measurementMode !== 'drawing' && selectedFeature && (
          <MobileFeatureInspector
            feature={selectedFeatures[selectedFeatureIndex] ?? selectedFeature}
            openInPoint={selectedLngLat}
            openInEnabled={openInEnabled}
            collapsed={mobileInspectorCollapsed}
            controlsInFront={mobileControlsExpanded}
            onFeatureAction={(action) =>
              handleFeatureAction(action, selectedFeatures[selectedFeatureIndex] ?? selectedFeature)
            }
            onExpand={() => dispatchMobilePanel({ type: 'expandFeature' })}
            onCollapse={() => dispatchMobilePanel({ type: 'collapseFeature' })}
            onDock={() => dispatchMobilePanel({ type: 'dockFeatureBehindControls' })}
            onClose={isMobileViewport ? dismissMobileSelection : clearSelection}
          />
        )}

        {(searchOpen || searchMounted) && (
          <MapSearchSheet
            open={searchOpen}
            hiddenFeatureIds={hiddenFeatureIds}
            isolatedFeatureId={isolatedFeatureId}
            yearRange={yearRange}
            onClose={() => setSearchOpen(false)}
            onExited={() => setSearchMounted(false)}
            onSelect={selectFeature}
          />
        )}
      </div>
    </MapSectionLayout>
  )
}

export default DevInteract
