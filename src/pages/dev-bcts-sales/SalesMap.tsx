import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { type StyleSpecification } from 'maplibre-gl'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { type BBox } from '@pgmaps/geo-toolkit/calculations'
import { Map, MapControls, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapPolygonLabels, MapRasterLayer } from '@/components/ui/map-layers'
import { SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { FullscreenButton, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { defaults, MapTools, type Basemap } from './MapTools'
import { Details } from './Details'
import { blockName, number, officeColors, periodKey, quarterColors, type Block, type Area, type Office } from './data'

const province: BBox = [-133, 48, -114, 58]
type Framed = { bbox: BBox }

function fit(map: MapRef | null, items: Framed[]) {
  if (!map) return
  const points = (items.length ? items : [{ bbox: province }]).flatMap(
    ({ bbox: [w, s, e, n] }) =>
      [
        [w, s],
        [e, n],
      ] as const,
  )
  fitMapToPoints(map, points, { minSpan: 0, pad: 0, maxZoom: 15, padding: 48, duration: 0 })
}

const topo = ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}']
const blockZoom = 10
const areaLabelZoom = 8
const blockLabelZoom = 12
const offline: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e2e8f0' } }],
}
const fallback = { light: offline, dark: offline }
const dotRadius = ['interpolate', ['linear'], ['zoom'], 4, 3.5, 9, 6]
const colors = ['match', ['get', 'AUCTION_QUARTER'], ...Object.entries(quarterColors).flat(), '#64748b']
const officePaint = ['match', ['get', 'BUSINESS_AREA_DIVISION_CODE'], ...Object.entries(officeColors).flat(), '#94a3b8']
const collection = <T extends GeoJSON.Feature>(features: T[]) => ({ type: 'FeatureCollection' as const, features })
const hover = (properties: Record<string, unknown>) => {
  const p = properties as unknown as Block['properties']
  return mapTooltipHtml({
    title: blockName(p),
    subtitle: `${p.DIVI_SHORT_CODE} · FY ${periodKey(p)}`,
    footer: `${number(p.BLOCK_VOLUME)} m³`,
  })
}

const labelAccessors = {
  getAnchor: (feature: Office | Area | Block) => feature.anchor,
  getId: (feature: Office | Area | Block) => feature.properties.OBJECTID,
}

export interface CameraTarget {
  items: Framed[]
}
interface Props {
  tableAction?: ToolbarAction
  tableBridge: ReactNode
  deferResize: boolean
  blocks: Block[]
  filtered: Block[]
  offices: Office[]
  areas: Area[]
  office: string
  area: string
  target: CameraTarget
  selected: Block | Area | null
  select: (feature: Block | Area | null) => void
  onBounds: (bounds: BBox) => void
}

export function SalesMap({
  tableAction,
  tableBridge,
  deferResize,
  blocks,
  filtered,
  offices,
  areas,
  office,
  area,
  target,
  selected,
  select,
  onBounds,
}: Props) {
  const [map, setMap] = useState<MapRef | null>(null)
  const [basemap, setBasemap] = useState<Basemap>('map')
  const [visibility, setVisibility] = useState(defaults)
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLDivElement>()
  const sales = useMemo(() => collection(blocks), [blocks])
  const boundaries = useMemo(() => collection(offices), [offices])
  const operating = useMemo(() => collection(areas), [areas])
  const overview = useMemo(
    () =>
      collection(
        blocks.map((b) => ({
          type: 'Feature' as const,
          properties: b.properties,
          geometry: { type: 'Point' as const, coordinates: b.anchor },
        })),
      ),
    [blocks],
  )
  const filter = useMemo(
    () => ['in', ['get', 'OBJECTID'], ['literal', filtered.map((b) => b.properties.OBJECTID)]],
    [filtered],
  )
  const selectedId = selected?.properties.OBJECTID
  const blockId = selected && 'BLOCK_ID' in selected.properties ? selectedId : null
  const [pulse, setPulse] = useState(false)
  useEffect(() => {
    fit(map, target.items)
    if (!map || target.items.length !== 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timers = [180, 350, 530, 700, 880, 1050].map((ms, i) => window.setTimeout(() => setPulse(i % 2 === 0), ms))
    return () => {
      timers.forEach(clearTimeout)
      setPulse(false)
    }
  }, [map, target])
  const selection = { selectionColor: '#e11d48', selectionWidth: 3 }
  const chooseBlock = (id: string) => select(filtered.find((b) => b.properties.OBJECTID === Number(id)) ?? null)
  return (
    <div
      ref={ref}
      data-fullscreen={fullscreen || undefined}
      aria-label="Timber sale map"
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
        attributionControl={{ customAttribution: '© Province of British Columbia', compact: true }}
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
          data={boundaries}
          layerOrder={1}
          visible={visibility.offices}
          maxZoom={blockZoom}
          idProperty="BUSINESS_AREA_DIVISION_CODE"
          fillColor={officePaint}
          lineColor="#475569"
          lineWidth={1.25}
          fillOpacity={0.32}
          selectedId={pulse ? null : office || null}
          {...selection}
        />
        <MapFillLayer
          data={operating}
          layerOrder={2}
          visible={visibility.areas}
          minZoom={office || area ? undefined : 7}
          pickPriority={-1}
          idProperty="OBJECTID"
          fillColor="#64748b"
          fillOpacity={0.07}
          lineColor="#475569"
          lineWidth={1}
          lineOpacity={0.85}
          {...selection}
          selectedId={pulse ? null : selected && !blockId ? selectedId : area ? Number(area) : null}
          onFeatureClick={(id) => select(areas.find((a) => a.properties.OBJECTID === Number(id)) ?? null)}
        />
        <MapFillLayer
          data={sales}
          layerOrder={3}
          visible={visibility.blocks}
          minZoom={blockZoom}
          filter={filter}
          idProperty="OBJECTID"
          fillColor={colors}
          lineColor={colors}
          lineWidth={2}
          lineOpacity={1}
          fillOpacity={0.33}
          hoverFillOpacity={0.6}
          selectedId={pulse ? null : blockId}
          {...selection}
          onFeatureClick={chooseBlock}
          hoverHtml={hover}
        />
        <MapCircleLayer
          data={overview}
          layerOrder={4}
          visible={visibility.blocks}
          maxZoom={blockZoom}
          filter={filter}
          idProperty="OBJECTID"
          radius={dotRadius}
          opacity={0.92}
          strokeWidth={0.9}
          color={colors}
          selectedId={pulse ? null : blockId}
          selectionColor={selection.selectionColor}
          onFeatureClick={chooseBlock}
          hoverHtml={hover}
        />
        <MapPolygonLabels<Office>
          {...labelAccessors}
          visible={visibility.labels && visibility.offices}
          items={offices}
          maxZoom={visibility.areas ? areaLabelZoom : blockZoom}
          getLabel={(o) => o.properties.BUSINESS_AREA_DIVISION_CODE}
        />
        <MapPolygonLabels<Area>
          {...labelAccessors}
          visible={visibility.labels && visibility.areas}
          items={areas}
          minZoom={areaLabelZoom}
          maxZoom={visibility.blocks ? blockLabelZoom : undefined}
          getLabel={(a) => a.properties.OPERATING_AREA_NAME}
        />
        <MapPolygonLabels<Block>
          {...labelAccessors}
          visible={visibility.labels && visibility.blocks}
          items={filtered}
          minZoom={blockLabelZoom}
          getLabel={(b) => blockName(b.properties)}
        />
      </Map>
      <MapTools
        tableAction={fullscreen ? undefined : tableAction}
        offices={offices}
        areaCount={areas.length}
        map={map}
        fit={() => fit(map, filtered)}
        basemap={basemap}
        setBasemap={setBasemap}
        visibility={visibility}
        setVisibility={setVisibility}
      />
      <div className="absolute right-2 top-40 z-10 lg:top-32 rounded-md border bg-background shadow-sm">
        <FullscreenButton compact title="sales map" fullscreen={fullscreen} onClick={toggle} />
      </div>
      {selected && (
        <Details key={selectedId} item={selected} onClose={() => select(null)} onZoom={() => fit(map, [selected])} />
      )}
    </div>
  )
}
