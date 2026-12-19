import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Layers } from 'lucide-react'
import { WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { useIsMobile } from '@/hooks/useIsMobile'
import { MapRoutePlayback, type RoutePlayback } from './MapRoutePlayback'
import { WorkspaceMapControls, pointFrame } from './WorkspaceMapControls'
import { pointBounds } from '@pgmaps/geo-toolkit/map/map-fit'
import { Map, MapMarker, MapPopup, MapScaleBar, MarkerContent, MarkerTooltip, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import {
  IMAGERY_BASEMAPS,
  SatelliteImagery,
  basemapStyles,
  type BasemapChoice,
  type ImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import { MapOverlay, MapLegendPanel, LegendItem } from '@/components/ui/map-panels'
import { BELOW_MAP_TOOLBAR, MapToolbar, MapToolbarGroup } from '@/components/ui/map-toolbar'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { MapToolToggle } from '@/components/ui/map-tool-toggle'
import { MapMeasureControl, MapMeasurePanel, useMeasureKeys } from '@/components/ui/map-measure'
import { useMapSketch, MapSketch } from '@/components/ui/map-sketch'
import { Button } from '@/components/ui/button'
import { BaseMapGroup, LayerSwitchGroup, type MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { MapLayersPane } from '@/components/map-layers/MapLayersPane'
import { defineTableSource, MapTableBridge, useMapTable } from './useMapTable'

type Position = { lng: number; lat: number }
export type WorkspacePoint = Position & { id: string; name: string; group: string; detail: string; sequence?: number }
export type PointGroup = { key: string; label: string; color: string }
export type PointConnection = { group: string; path: Position[]; dashed?: boolean }

type Props = {
  sourceKey: string
  title: string
  points: WorkspacePoint[]
  groups: PointGroup[]
  connections?: PointConnection[]
  replay?: RoutePlayback
  centerOnSelect?: boolean
  landmark?: Position & { name: string; icon: ReactNode }
  selected?: string
  onSelect: (id: string) => void
}

const coordinates = (point: Position): [number, number] => [point.lng, point.lat]
const byColor = ['get', 'color']
const noLines: PointConnection[] = []
const allVisible: Record<string, boolean> = {}

/** A workspace view for grouped locations and the links between them. Keep the camera
 * mounted as filters, layer visibility, selection and the table change. */
export function WorkspacePointMap({
  sourceKey,
  title,
  points,
  groups,
  connections = noLines,
  replay,
  centerOnSelect = true,
  landmark,
  selected,
  onSelect,
}: Props) {
  const ref = useRef<MapRef>(null)
  const { resolvedTheme, forcedTheme } = useTheme()
  const phone = useIsMobile()
  const [base, setBase] = useState<ImageryBasemap>('map')
  const [shown, setShown] = useState(true)
  const [failed, setFailed] = useState(false)
  const [layersOpen, showLayers] = useState(false)
  const [hiddenGroups, setHiddenGroups] = useState<Record<string, Record<string, boolean>>>({})
  const view = replay?.id ?? sourceKey
  const hidden = hiddenGroups[view] ?? allVisible
  function setVisible(key: string, visible: boolean) {
    setHiddenGroups((prev) => ({ ...prev, [view]: { ...prev[view], [key]: !visible } }))
  }
  const [playerHost, setPlayerHost] = useState<HTMLDivElement | null>(null)
  const [stackId, setStackId] = useState<string | null>(null)
  const sketch = useMapSketch()
  const measuring = sketch.state.mode !== 'idle'
  useMeasureKeys(sketch, { active: measuring, onClose: sketch.clear })
  const basemap = shown ? base : 'none'
  function changeBasemap(choice: BasemapChoice) {
    if (choice !== 'none') setBase(choice)
    setShown(choice !== 'none')
    setFailed(false)
  }
  const baseChoice = {
    value: base,
    options: IMAGERY_BASEMAPS,
    shown,
    onShownChange: (v: boolean) => changeBasemap(v ? base : 'none'),
    onChange: (v: string) => changeBasemap(v as ImageryBasemap),
  }
  const groupByKey = useMemo(() => Object.fromEntries(groups.map((g) => [g.key, g])), [groups])
  const rows = useMemo(() => points.filter((p) => !hidden[p.group]), [points, hidden])
  const sites = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: rows.map((point) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coordinates(point) },
        properties: { id: point.id, name: point.name, detail: point.detail, color: groupByKey[point.group].color },
      })),
    }),
    [rows, groupByKey],
  )
  const lines = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: connections
        .filter((c) => !hidden[c.group] && c.path.length > 1)
        .map((c) => ({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: c.path.map(coordinates) },
          properties: { color: groupByKey[c.group].color, dashed: !!c.dashed },
        })),
    }),
    [connections, hidden, groupByKey],
  )
  const switches: MapLayerSwitch[] = groups.map((group) => ({
    key: group.key,
    name: group.label,
    description: group.label,
    status: String(points.filter((p) => p.group === group.key).length),
    swatch: <span className="size-3 rounded-full" style={{ backgroundColor: group.color }} />,
    visible: !hidden[group.key],
    onVisibleChange: (visible) => setVisible(group.key, visible),
  }))
  const landmarkKey = 'landmark:' + sourceKey
  const showLandmark = landmark && !hidden[landmarkKey]
  if (landmark)
    switches.push({
      key: landmarkKey,
      name: landmark.name,
      description: landmark.name,
      swatch: landmark.icon,
      visible: !hidden[landmarkKey],
      onVisibleChange: (visible) => setVisible(landmarkKey, visible),
    })
  const locations = rows.map(coordinates)
  for (const connection of connections) {
    if (!hidden[connection.group]) for (const point of connection.path) locations.push(coordinates(point))
  }
  const canReplay = replay && !connections.some((c) => hidden[c.group])
  const hasDashes = connections.some((c) => c.dashed)
  if (showLandmark) locations.push(coordinates(landmark))
  const [bounds] = useState(() => pointBounds(locations, pointFrame) ?? undefined)
  const active = rows.find((point) => point.id === selected)
  const lng = active?.lng,
    lat = active?.lat
  useEffect(() => {
    if (centerOnSelect && lng !== undefined && lat !== undefined)
      ref.current?.easeTo({ center: [lng, lat], duration: 300 })
  }, [centerOnSelect, lng, lat])
  const sources = useMemo(
    () => [
      defineTableSource<WorkspacePoint>({
        id: sourceKey,
        label: title,
        rows,
        getRowId: (r) => r.id,
        getRowCenter: coordinates,
        columns: [
          { id: 'name', header: 'Name', getValue: (r) => r.name },
          { id: 'group', header: 'Layer', getValue: (r) => groupByKey[r.group].label },
          { id: 'detail', header: 'Details', getValue: (r) => r.detail },
          { id: 'lng', header: 'Longitude', type: 'numeric', getValue: (r) => r.lng },
          { id: 'lat', header: 'Latitude', type: 'numeric', getValue: (r) => r.lat },
        ],
      }),
    ],
    [sourceKey, title, rows, groupByKey],
  )
  const table = useMapTable({
    sources,
    inlineButton: true,
    buttonSize: 'field',
    buttonClassName: 'max-md:min-h-11 max-md:min-w-11',
    url: false,
    selectedRowId: selected,
    flyOnSelect: selected === undefined,
    onSelectRow: (row: WorkspacePoint) => onSelect(row.id),
  })
  const coincident = (id: string | null) => {
    const point = rows.find((p) => p.id === id)
    return point ? rows.filter((p) => p.lng === point.lng && p.lat === point.lat) : []
  }
  function toggleMeasure() {
    setStackId(null)
    if (measuring) sketch.clear()
    else sketch.start('line')
  }
  const stack = coincident(stackId)
  const numbered = rows.filter((point) => point.sequence !== undefined)
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded-lg" data-map-layout-root="true">
        <WorkspaceProvider
          eventTarget={window}
          placement="viewport"
          responsive="viewport"
          theme={(forcedTheme ?? resolvedTheme) === 'dark' ? 'dark' : 'light'}
        >
          <Map
            ref={ref}
            bounds={bounds}
            fitBoundsOptions={pointFrame}
            styles={basemapStyles(basemap)}
            fallbackStyles={basemapStyles('none')}
            onStyleFallback={() => {
              setFailed(true)
              setShown(false)
            }}
            showLoadingOverlay={false}
            deferResize={table.deferResize || undefined}
            controls={
              <WorkspaceMapControls
                basemap={basemap}
                onBasemapChange={changeBasemap}
                measuring={measuring}
                onMeasure={toggleMeasure}
                locations={locations}
                fitKey={replay?.id}
              />
            }
          >
            <MapTableBridge table={table} />
            <SatelliteImagery visible={basemap === 'satellite'} />
            <MapLineLayer
              data={lines}
              sourceKey={sourceKey}
              color={byColor}
              filter={hasDashes ? ['==', ['get', 'dashed'], false] : null}
              width={numbered.length ? 3.5 : 2.5}
              opacity={0.85}
              interactive={false}
              layerOrder={1}
            />
            {hasDashes && (
              <MapLineLayer
                data={lines}
                sourceKey={sourceKey}
                layerOrder={1}
                interactive={false}
                color={byColor}
                width={3.5}
                opacity={0.94}
                dashArray={[2, 1.4]}
                filter={['==', ['get', 'dashed'], true]}
              />
            )}
            <MapCircleLayer
              data={sites}
              sourceKey={sourceKey}
              color={byColor}
              radius={numbered.length ? 11 : points.length > 40 ? 5 : 8}
              strokeColor="#ffffff"
              strokeWidth={2}
              opacity={1}
              selectedId={selected}
              layerOrder={2}
              hoverEnabled={!measuring}
              hoverHtml={(props) => mapTooltipHtml({ title: String(props.name), subtitle: String(props.detail) })}
              onFeatureClick={
                measuring
                  ? undefined
                  : (id) => {
                      const hits = coincident(id)
                      if (hits.length > 1) setStackId(id)
                      else if (hits.length === 1) onSelect(id)
                    }
              }
            />
            {numbered.map((row) => (
              <MapMarker key={row.id} latitude={row.lat} longitude={row.lng} className="pointer-events-none">
                <MarkerContent>
                  <span className="text-xs font-bold text-white">{row.sequence}</span>
                </MarkerContent>
              </MapMarker>
            ))}
            {replay && playerHost && canReplay && <MapRoutePlayback key={replay.id} host={playerHost} route={replay} />}
            {showLandmark && (
              <MapMarker longitude={landmark.lng} latitude={landmark.lat}>
                <MarkerContent>
                  <span
                    className="flex size-8 items-center justify-center rounded-md border-2 border-white bg-slate-900 text-white shadow-md"
                    role="img"
                    aria-label={landmark.name}
                  >
                    {landmark.icon}
                  </span>
                </MarkerContent>
                <MarkerTooltip>{landmark.name}</MarkerTooltip>
              </MapMarker>
            )}
            {stack.length > 1 && !measuring && (
              <MapPopup longitude={stack[0].lng} latitude={stack[0].lat} closeButton onClose={() => setStackId(null)}>
                <div className="flex max-h-44 flex-col overflow-auto pr-5">
                  {stack.map((row) => (
                    <Button
                      key={row.id}
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setStackId(null)
                        onSelect(row.id)
                      }}
                    >
                      {row.name}
                    </Button>
                  ))}
                </div>
              </MapPopup>
            )}
            <MapSketch sketch={sketch} />
            {measuring && (
              <MapOverlay
                position="top-left"
                clearChrome
                className={
                  BELOW_MAP_TOOLBAR +
                  ' w-72 max-w-[calc(100%-4.5rem)] border-0 bg-transparent shadow-none backdrop-blur-none'
                }
              >
                <MapMeasurePanel sketch={sketch} onClose={sketch.clear} />
              </MapOverlay>
            )}
            {failed && !measuring && (
              <MapOverlay position="top-left" className={BELOW_MAP_TOOLBAR}>
                <span role="status">Basemap unavailable. </span>
                <Button size="sm" variant="outline" onClick={() => changeBasemap(base)}>
                  Retry
                </Button>
              </MapOverlay>
            )}
            <MapScaleBar
              position="bottom-left"
              className="left-2 bottom-[calc(var(--map-bottom-left-controls-height,0px)+0.5rem)]"
            />
            <MapLegendPanel
              title="Legend"
              width="sm"
              collapsible
              defaultCollapsed
              contentClassName="max-h-48 overflow-y-auto"
            >
              {switches.map((layer) => (
                <LegendItem
                  color={groupByKey[layer.key]?.color ?? 'currentColor'}
                  key={layer.key}
                  active={layer.visible}
                  swatch={layer.swatch}
                  label={layer.name}
                  value={layer.status}
                  onClick={() => layer.onVisibleChange(!layer.visible)}
                />
              ))}
            </MapLegendPanel>
          </Map>
          <MapToolbar label="Map tools">
            <MapToolbarGroup label="Map views">
              {table.button}
              <MapToolToggle
                icon={Layers}
                label="Layers"
                active={layersOpen}
                onToggle={() => showLayers(!layersOpen)}
              />
              {!phone && <MapMeasureControl active={measuring} onToggle={toggleMeasure} />}
            </MapToolbarGroup>
          </MapToolbar>
        </WorkspaceProvider>
      </div>
      {replay && <div className="pt-2 empty:hidden" ref={setPlayerHost} />}
      {phone
        ? table.layout.bottomPane
        : table.layout.bottomPane && (
            <div className="max-h-[65%] overflow-hidden" style={{ height: table.layout.bottomPaneHeight }}>
              {table.layout.bottomPane}
            </div>
          )}
      {layersOpen && (
        <MapLayersPane overlays={switches} basemap={baseChoice} onClose={() => showLayers(false)}>
          <LayerSwitchGroup name={title} title={title} icon={null} layers={switches} />
          <BaseMapGroup basemap={baseChoice} />
        </MapLayersPane>
      )}
    </div>
  )
}
