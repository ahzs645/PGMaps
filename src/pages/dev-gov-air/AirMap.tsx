import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react'
import { type StyleSpecification } from 'maplibre-gl'
import { type BBox } from '@pgmaps/geo-toolkit/calculations'
import { Map, MapControls, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { MapCircleLayer, MapFillLayer, MapPolygonLabels, MapRasterLayer } from '@/components/ui/map-layers'
import { IMAGERY_BASEMAPS, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { FullscreenButton, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { DashboardMapTools } from '@/components/map/DashboardMapTools'
import { type MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { readableTextColor } from '@pgmaps/geo-toolkit/scales'
import { withBase } from '@/lib/dataUrl'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { METRO_VANCOUVER_AQHI_AREAS } from './metroVancouverAreas'
import { startFrame, type AirRecord, type REGIONS } from './dashboard'
import outlineUrl from './bc-overview.geojson?url'
import { type AirView } from './views'
import { MapClassLegend } from './Legend'
import { useRead } from '@/lib/state/web/hooks'
import { airZonesAtom, idleSmoke, idleZones, smokeTimesAtom } from './state/air'
import { SmokeControls, SmokeRaster } from './Smoke'

// Fit close to both sides, with space for the toolbar and the lower-left legend.
const provincePadding = { left: 16, right: 16, top: 56, bottom: 100 }
const outline = withBase(outlineUrl)
const provinceLabel = [{ name: 'British Columbia', anchor: [-127.2, 57.75] as const }]
const boundaryWidth = ['interpolate', ['linear'], ['zoom'], 3, 1, 5, 1.5, 8, 0] as const
const provinceTint = ['interpolate', ['linear'], ['zoom'], 4.5, 0.08, 7, 0] as const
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

export const DEFAULT_LAYERS = {
  readings: true,
  areas: true,
  labels: true,
  legend: true,
  border: true,
  zones: false,
  smoke: false,
}

/** A click this close to other points also lists them, as the source's "N stations selected" pager did. */
const NEARBY_PX = 10

/** The CAAQS pollutant whose air-zone management level a view colours the zones by. */
const zonePollutant = (field: string | undefined) =>
  field?.startsWith('PM25')
    ? 'pm25'
    : field?.startsWith('O3')
      ? 'ozone'
      : field === 'NO2'
        ? 'no2'
        : field === 'SO2'
          ? 'so2'
          : 'pm25'
const ZONE_NAMES: Record<string, string> = { pm25: 'PM2.5', ozone: 'ozone', no2: 'NO₂', so2: 'SO₂' }

/** Interior label points for the six Lower Mainland sub-areas: the mean of each ring's vertices. */
const SUB_AREA_LABELS = METRO_VANCOUVER_AQHI_AREAS.map((area) => {
  const ring = area.ring.slice(0, -1)
  const lon = ring.reduce((sum, [x]) => sum + x, 0) / ring.length
  const lat = ring.reduce((sum, [, y]) => sum + y, 0) / ring.length
  return { id: area.id, name: area.name, anchor: [lon, lat] as [number, number] }
})
export type AirLayers = typeof DEFAULT_LAYERS
type Basemap = 'map' | 'satellite' | 'topo'

export type CameraTarget = (typeof REGIONS)[number] | { bbox: BBox; maxZoom: number }

const NO_TIMES: string[] = []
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

export function AirMap({
  view,
  records,
  shown,
  selectedId,
  onSelect,
  target,
  onShowProvince,
  onBounds,
  tableAction,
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
  /** `others` are the shown records drawn within a few pixels of the clicked one. */
  onSelect: (id: string | null, others?: string[]) => void
  target: CameraTarget
  onShowProvince: () => void
  onBounds: (bounds: BBox) => void
  tableAction?: ToolbarAction
  tableBridge: ReactNode
  deferResize: boolean
  periodLabel?: string
}) {
  const [map, setMap] = useState<MapRef | null>(null)
  const [basemap, setBasemap] = useState<Basemap>('map')
  const { resolvedTheme } = useTheme()
  const darkMap = basemap === 'satellite' || (basemap === 'map' && resolvedTheme === 'dark')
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

  const overview = 'id' in target && target.id === 'province'
  const padding = overview ? provincePadding : 36
  // Read the current legend choice when fitting. Toggling the legend itself
  // must never move the camera. On slim panes the card reaches Vancouver Island.
  const fitPadding = useEffectEvent((canvas: HTMLCanvasElement) =>
    overview && layers.legend && canvas.clientWidth < 520
      ? { ...provincePadding, bottom: Math.min(176, canvas.clientHeight * 0.42) }
      : padding,
  )
  useEffect(() => {
    if (!map) return
    const fit = () =>
      map.fitBounds(target.bbox, {
        padding: fitPadding(map.getCanvas()),
        maxZoom: 'maxZoom' in target ? target.maxZoom : 11,
        duration: 0,
      })
    fit()
    if (!overview) return

    // Follow pane/fullscreen size changes only while the camera is still at
    // the fitted overview. Keep a person's pan, zoom or bookmark untouched.
    let center = map.getCenter()
    let zoom = map.getZoom()
    const resize = () => {
      if (
        map.isMoving() ||
        map.getPitch() ||
        map.getBearing() ||
        map.getZoom() !== zoom ||
        map.getCenter().distanceTo(center) > 1
      )
        return
      fit()
      center = map.getCenter()
      zoom = map.getZoom()
    }
    map.on('resize', resize)
    return () => {
      map.off('resize', resize)
    }
  }, [map, target, overview])

  const hover = (properties: Record<string, unknown>) => {
    const record = byId.get(String(properties.id))
    if (!record) return null
    return mapTooltipHtml({
      title: record.name,
      subtitle: aqhi ? `${periodLabel ?? 'Observed'} AQHI` : view.field ? view.tab : record.subtitle,
      footer: aqhi ? `${record.text} · ${record.subtitle}` : record.text || record.subtitle,
    })
  }
  const select = (id: string | number) => {
    const picked = byId.get(String(id))
    if (!map || !picked) return onSelect(String(id))
    const at = map.project([picked.longitude, picked.latitude])
    const others = records
      .filter((r) => r.id !== picked.id && shown.has(r.id))
      .filter((r) => {
        const p = map.project([r.longitude, r.latitude])
        return Math.hypot(p.x - at.x, p.y - at.y) <= NEARBY_PX
      })
      .map((r) => r.id)
    onSelect(picked.id, others)
  }
  const zones = useRead(layers.zones ? airZonesAtom : idleZones)
  const smoke = useRead(layers.smoke ? smokeTimesAtom : idleSmoke)
  const smokeTimes = smoke.data?.times ?? NO_TIMES
  const [smokeFrame, setSmokeFrame] = useState<number | null>(null)
  const [smokePlaying, setSmokePlaying] = useState(false)
  const frame = smokeFrame ?? startFrame(smokeTimes, smoke.data?.loaded.getTime() ?? 0)
  const pollutant = zonePollutant(view.field)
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
      ['border', 'B.C. boundary', 'Province outline, fades as you zoom in'],
      [
        'zones',
        'CAAQS air zones (2022–2024)',
        `Management level for ${ZONE_NAMES[pollutant]}${zones.error ? ` · ${zones.error}` : ''}`,
      ],
      ['smoke', 'PM2.5 forecast (ECCC)', 'Hourly surface PM2.5, wildfire smoke included, up to 72 hours ahead'],
    ] as const
  ).map(([key, name, description]) => ({
    key,
    name,
    description,
    visible: layers[key],
    status: key === 'zones' && zones.loading ? 'Loading' : key === 'smoke' && smoke.loading ? 'Loading' : undefined,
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
        bounds={target.bbox}
        fitBoundsOptions={{ padding }}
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
        {/* Keep the scale in flow below both cards, inside the map that publishes the status bar height. */}
        <MapFloatingPanel
          position="bottom-left"
          className="pointer-events-none right-3 top-16 flex flex-col items-start gap-2 [container-type:inline-size]"
        >
          <div className="flex min-h-0 w-full flex-1 flex-col items-start justify-end gap-2 [@container(min-width:37rem)]:flex-row [@container(min-width:37rem)]:items-end [@container(min-width:37rem)]:justify-between">
            {layers.legend && (
              <MapClassLegend view={view} onHide={() => setLayers((previous) => ({ ...previous, legend: false }))} />
            )}
            {layers.smoke && (
              <SmokeControls
                times={smokeTimes}
                frame={frame}
                onFrame={setSmokeFrame}
                playing={smokePlaying}
                onPlaying={setSmokePlaying}
                error={smoke.error && !smoke.data ? `GeoMet's forecast hours could not be read: ${smoke.error}` : ''}
              />
            )}
          </div>
          <MapScaleBar className="static shrink-0" />
        </MapFloatingPanel>
        {layers.smoke && smokeTimes.length > 0 && <SmokeRaster times={smokeTimes} frame={frame} layerOrder={1} />}
        {zones.data && (
          <MapFillLayer
            data={zones.data}
            layerOrder={2}
            visible={layers.zones}
            idProperty="id"
            pickPriority={-2}
            fillColor={['coalesce', ['get', `${pollutant}_source_color`], '#94a3b8'] as never}
            fillOpacity={0.22}
            lineColor="#475569"
            lineWidth={1.2}
            lineOpacity={0.8}
            hoverHtml={(p) =>
              mapTooltipHtml({
                title: `${String(p.name)} air zone`,
                subtitle: `CAAQS 2022–2024 · ${ZONE_NAMES[pollutant]}`,
                footer: String(p[`${pollutant}_management_level`] ?? 'No assessment'),
              })
            }
          />
        )}
        <MapFillLayer
          data={outline}
          sourceKey="gov-air-bc"
          layerOrder={2.5}
          interactive={false}
          visible={layers.border}
          fillColor="#5285ac"
          fillOpacity={layers.zones || layers.smoke ? 0 : provinceTint}
          lineColor={darkMap ? '#c4deee' : '#3e627d'}
          lineWidth={boundaryWidth}
          lineOpacity={0.8}
        />
        <MapPolygonLabels
          items={provinceLabel}
          visible={layers.border && layers.labels && basemap === 'map'}
          getId={(item) => item.name}
          getAnchor={(item) => item.anchor}
          getLabel={(item) => item.name}
          minZoom={2.8}
          maxZoom={5}
          className="w-24 whitespace-normal bg-transparent text-center text-[10px] font-semibold uppercase tracking-widest text-muted-foreground sm:w-auto sm:text-xs"
        />
        <MapFillLayer
          data={subAreas}
          layerOrder={3}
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
          layerOrder={4}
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
          layerOrder={5}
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
        {/* The source labelled the six Lower Mainland AQHI areas on every map, in grey, from 1:1.5M. */}
        <MapPolygonLabels<(typeof SUB_AREA_LABELS)[number]>
          visible={layers.labels}
          items={SUB_AREA_LABELS}
          getId={(a) => a.id}
          getAnchor={(a) => a.anchor}
          getLabel={(a) => a.name}
          minZoom={nameZoom}
          className="bg-transparent text-xs font-bold uppercase tracking-wider text-muted-foreground"
        />
      </Map>
      <DashboardMapTools
        map={map}
        tableAction={fullscreen ? undefined : tableAction}
        eyebrow="Ministry of Environment and Parks"
        groupName={view.tab}
        layers={switches}
        basemaps={[...IMAGERY_BASEMAPS, { value: 'topo', label: 'Topographic' }]}
        basemap={basemap}
        setBasemap={(next) => setBasemap(next as Basemap)}
        fit={onShowProvince}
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
    </div>
  )
}
