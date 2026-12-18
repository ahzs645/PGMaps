import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { type StyleSpecification } from 'maplibre-gl'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { type BBox } from '@pgmaps/geo-toolkit/calculations'
import { Map, MapControls, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapPolygonLabels, MapRasterLayer } from '@/components/ui/map-layers'
import { IMAGERY_BASEMAPS, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { FullscreenButton, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { DashboardMapTools } from '@/components/map/DashboardMapTools'
import { type MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { readableTextColor } from '@pgmaps/geo-toolkit/scales'
import { METRO_VANCOUVER_AQHI_AREAS } from './metroVancouverAreas'
import { type AirRecord } from './dashboard'
import { type AirView } from './views'
import { MapClassLegend } from './Legend'

const province: BBox = [-139.1, 48.2, -114, 60]
const topo = ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}']
const offline: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e2e8f0' } }],
}
const fallback = { light: offline, dark: offline }
/** Station names appear from the zoom the source's hand-placed labels did (1:1.5M, about zoom 7.6). */
const nameZoom = 7.6
/** The source hides AQHI area names when zoomed past 1:300,000 (about zoom 10). */
const areaLabelMaxZoom = 10

export const DEFAULT_LAYERS = { readings: true, areas: true, labels: true, legend: true }
export type AirLayers = typeof DEFAULT_LAYERS
type Basemap = 'map' | 'satellite' | 'topo'

export interface CameraTarget {
  bbox: BBox
  maxZoom?: number
}

const collection = <T extends GeoJSON.Feature>(features: T[]) => ({ type: 'FeatureCollection' as const, features })
const point = (record: Pick<AirRecord, 'id' | 'name' | 'longitude' | 'latitude'>) => ({
  type: 'Feature' as const,
  properties: { id: record.id, name: record.name },
  geometry: { type: 'Point' as const, coordinates: [record.longitude, record.latitude] },
})

/** One colour per record, by its ID, so a view or period change repaints the same source in place. */
function paint(records: AirRecord[], pick: (record: AirRecord) => string | number, fallbackValue: string | number) {
  if (!records.length) return fallbackValue
  return ['match', ['get', 'id'], ...records.flatMap((r) => [r.id, pick(r)]), fallbackValue] as const
}

export function fitRecords(map: MapRef | null, target: CameraTarget) {
  if (!map) return
  const [w, s, e, n] = target.bbox
  fitMapToPoints(
    map,
    [
      [w, s],
      [e, n],
    ],
    { minSpan: 0.05, pad: 0, maxZoom: target.maxZoom ?? 11, padding: 36, duration: 0 },
  )
}

export function AirMap({
  view,
  records,
  shown,
  selectedId,
  onSelect,
  target,
  onBounds,
  tableButton,
  tableBridge,
  deferResize,
  periodLabel,
}: {
  view: AirView
  /** Every record of the view, so the map's sources never change with a filter. */
  records: AirRecord[]
  /** IDs the filters leave on the map. */
  shown: Set<string>
  selectedId: string | null
  onSelect: (id: string | null) => void
  target: CameraTarget
  onBounds: (bounds: BBox) => void
  tableButton: ReactNode
  tableBridge: ReactNode
  deferResize: boolean
  periodLabel?: string
}) {
  const [map, setMap] = useState<MapRef | null>(null)
  const [basemap, setBasemap] = useState<Basemap>('map')
  // A phone starts without the legend card, which would cover a third of the map.
  const [layers, setLayers] = useState(() => ({
    ...DEFAULT_LAYERS,
    legend: typeof window === 'undefined' || window.matchMedia('(min-width: 640px)').matches,
  }))
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLDivElement>()
  const aqhi = view.kind === 'aqhi'

  // Sources follow the identity of the records, never the view or a filter.
  const stationKey = aqhi ? '' : records.map((r) => r.id).join('|')
  const areaKey = aqhi ? records.map((r) => r.id).join('|') : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stationPoints = useMemo(() => collection(aqhi ? [] : records.map(point)), [stationKey])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const areaPoints = useMemo(() => collection(aqhi ? records.map(point) : []), [areaKey])
  const subAreas = useMemo(
    () =>
      collection(
        METRO_VANCOUVER_AQHI_AREAS.map((area) => ({
          type: 'Feature' as const,
          properties: { id: area.id, name: area.name },
          geometry: { type: 'Polygon' as const, coordinates: [area.ring] },
        })),
      ),
    [],
  )
  const byId = useMemo(() => new globalThis.Map(records.map((r) => [r.id, r])), [records])
  const filter = useMemo(() => ['in', ['get', 'id'], ['literal', [...shown]]], [shown])

  useEffect(() => fitRecords(map, target), [map, target])

  const hover = (properties: Record<string, unknown>) => {
    const record = byId.get(String(properties.id))
    if (!record) return null
    return mapTooltipHtml({
      title: record.name,
      subtitle: aqhi ? `${periodLabel ?? 'Observed'} AQHI` : view.field ? view.tab : record.subtitle,
      footer: aqhi ? `${record.text} · ${record.subtitle}` : record.text || record.subtitle,
    })
  }
  const select = (id: string | number) => onSelect(String(id))
  const switches: MapLayerSwitch[] = (
    [
      [
        'readings',
        aqhi ? 'AQHI areas' : 'Monitoring stations',
        aqhi ? 'Observed or forecast AQHI by area' : view.title,
      ],
      ['areas', 'Lower Mainland AQHI areas', 'Six sub-areas, coloured by their AQHI'],
      ['labels', 'Map labels', aqhi ? 'AQHI values and area names' : 'Station names from zoom 8'],
      ['legend', 'Legend', 'Class colours and objective'],
    ] as const
  )
    .filter(([key]) => aqhi || key !== 'areas')
    .map(([key, name, description]) => ({
      key,
      name,
      description,
      visible: layers[key],
      onVisibleChange: (visible: boolean) => setLayers((previous) => ({ ...previous, [key]: visible })),
    }))

  return (
    <div
      ref={ref}
      data-fullscreen={fullscreen || undefined}
      aria-label="Air quality map"
      role="region"
      className="relative min-h-0 flex-1 overflow-hidden rounded-xl border bg-muted [&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-[1400] [&[data-fullscreen]]:rounded-none"
    >
      <Map
        ref={setMap}
        deferResize={deferResize}
        bounds={province}
        fitBoundsOptions={{ padding: 25 }}
        renderWorldCopies={false}
        dragRotate={false}
        touchPitch={false}
        attributionControl={{ customAttribution: 'Readings © Province of British Columbia', compact: true }}
        fallbackStyles={fallback}
        controls={<MapControls position="top-right" showZoom showLocate showCompass={false} />}
        onMoveEnd={(v) => {
          const { west, south, east, north } = v.bounds
          onBounds([west, south, east, north])
        }}
      >
        {tableBridge}
        <SatelliteImagery visible={basemap === 'satellite'} />
        <MapRasterLayer
          tiles={topo}
          visible={basemap === 'topo'}
          layerOrder={0}
          maxZoom={19}
          attribution="Tiles © Esri and the GIS User Community"
        />
        <MapScaleBar position="bottom-left" />
        <MapFillLayer
          data={subAreas}
          layerOrder={1}
          visible={aqhi && layers.areas}
          idProperty="id"
          fillColor={paint(records, (r) => r.color ?? '#9c9c9c', '#9c9c9c') as never}
          fillOpacity={0.35}
          lineColor="#334155"
          lineWidth={0.8}
          lineOpacity={0.7}
          pickPriority={-1}
          selectedId={aqhi ? selectedId : null}
          selectionColor="#e11d48"
          onFeatureClick={select}
          hoverHtml={hover}
        />
        <MapCircleLayer
          data={stationPoints}
          layerOrder={2}
          visible={!aqhi && layers.readings}
          filter={filter as never}
          idProperty="id"
          color={paint(records, (r) => (view.field ? (r.color ?? 'rgba(0,0,0,0)') : '#ffffff'), '#ffffff') as never}
          radius={['interpolate', ['linear'], ['zoom'], 4, 4.5, 9, 7.5] as never}
          strokeColor={paint(records, (r) => (r.color || !view.field ? '#1f2937' : '#64748b'), '#1f2937') as never}
          strokeWidth={paint(records, (r) => (r.color ? 1 : 1.4), 1) as never}
          opacity={paint(records, (r) => (r.stale ? 0.4 : 0.95), 0.95) as never}
          selectedId={aqhi ? null : selectedId}
          selectionColor="#e11d48"
          onFeatureClick={select}
          hoverHtml={hover}
        />
        <MapCircleLayer
          data={areaPoints}
          layerOrder={3}
          visible={aqhi && layers.readings}
          filter={filter as never}
          idProperty="id"
          color={paint(records, (r) => r.color ?? '#9b9b9b', '#9b9b9b') as never}
          radius={['interpolate', ['linear'], ['zoom'], 4, 9, 9, 13] as never}
          strokeColor="#ffffff"
          strokeWidth={1.5}
          opacity={paint(records, (r) => (r.stale ? 0.55 : 1), 1) as never}
          selectedId={aqhi ? selectedId : null}
          selectionColor="#e11d48"
          onFeatureClick={select}
          hoverHtml={hover}
        />
        <MapPolygonLabels<AirRecord>
          visible={aqhi && layers.labels && layers.readings}
          items={records.filter((r) => shown.has(r.id))}
          getId={(r) => r.id}
          getAnchor={(r) => [r.longitude, r.latitude]}
          getLabel={(r) => r.text}
          labelWidth={() => 26}
          labelHeight={22}
          className="flex size-[22px] items-center justify-center rounded-full bg-transparent p-0 text-[11px] font-bold"
          getStyle={(r) => (r.color ? { color: readableTextColor(r.color) } : { color: '#fff' })}
        />
        <MapPolygonLabels<AirRecord>
          visible={layers.labels && layers.readings}
          items={records.filter((r) => shown.has(r.id))}
          getId={(r) => `${r.id}-name`}
          getAnchor={(r) => [r.longitude, r.latitude]}
          getLabel={(r) => r.name}
          minZoom={aqhi ? undefined : nameZoom}
          maxZoom={aqhi ? areaLabelMaxZoom : undefined}
          labelHeight={34}
          labelWidth={(label) => label.length * 6.5 + 40}
          className="translate-y-[18px]"
        />
      </Map>
      <DashboardMapTools
        map={map}
        tableButton={fullscreen ? null : tableButton}
        eyebrow="Ministry of Environment and Parks"
        groupName={view.tab}
        layers={switches}
        basemaps={[...IMAGERY_BASEMAPS, { value: 'topo', label: 'Topographic' }]}
        basemap={basemap}
        setBasemap={(next) => setBasemap(next as Basemap)}
        fit={() => fitRecords(map, { bbox: province })}
        fitLabel="Show the whole province"
        layersFooter={
          <p className="text-muted-foreground">
            {aqhi
              ? 'AQHI areas are drawn at their reference points; the Lower Mainland sub-areas carry their own AQHI.'
              : 'Hollow circles measure other things but not this one. Faded circles have not reported in the last 3 hours.'}
          </p>
        }
      />
      <div className="absolute right-2 top-40 z-10 rounded-md border bg-background shadow-sm lg:top-32">
        <FullscreenButton compact title="air quality map" fullscreen={fullscreen} onClick={toggle} />
      </div>
      {layers.legend && (
        <MapClassLegend view={view} onHide={() => setLayers((previous) => ({ ...previous, legend: false }))} />
      )}
    </div>
  )
}
