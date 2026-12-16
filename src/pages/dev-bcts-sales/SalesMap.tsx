import { useEffect, useMemo, useState } from 'react'
import { type StyleSpecification } from 'maplibre-gl'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { type BBox } from '@pgmaps/geo-toolkit/calculations'
import {
  Map,
  MapControls,
  MapScaleBar,
  MapMarker,
  MarkerContent,
  type MapRef,
  type MapViewState,
} from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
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

function raster(service: string, attribution: string) {
  const style: StyleSpecification = {
    version: 8,
    sources: {
      tiles: {
        type: 'raster',
        tileSize: 256,
        maxzoom: 19,
        attribution,
        tiles: [`https://services.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`],
      },
    },
    layers: [{ id: 'basemap', type: 'raster', source: 'tiles' }],
  }
  return { light: style, dark: style }
}
const styles = {
  streets: undefined,
  topo: raster('World_Topo_Map', 'Tiles © Esri and the GIS User Community'),
  imagery: raster('World_Imagery', 'Tiles © Esri, Vantor, Earthstar Geographics and the GIS User Community'),
}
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

// Use sparse labels even on raster basemaps without a glyph service.
function Labels({ items, view, map }: { items: (Office | Area | Block)[]; view: MapViewState; map: MapRef }) {
  const {
    bounds: { west, south, east, north },
  } = view
  const placed: { x: number; y: number; width: number }[] = []
  return items.map((item) => {
    const [lng, lat] = item.anchor
    if (lng < west || lng > east || lat < south || lat > north) return null
    const p = item.properties
    const label =
      'BLOCK_ID' in p ? blockName(p) : 'BCTS_NAME' in p ? p.BUSINESS_AREA_DIVISION_CODE : p.OPERATING_AREA_NAME
    const { x, y } = map.project([lng, lat])
    const width = label.length * 7 + 16
    if (placed.some((pt) => Math.abs(pt.y - y) < 30 && Math.abs(pt.x - x) < (width + pt.width) / 2)) return null
    placed.push({ x, y, width })
    return (
      <MapMarker key={p.OBJECTID} longitude={lng} latitude={lat}>
        <MarkerContent className="pointer-events-none whitespace-nowrap rounded bg-background/80 px-1 text-[10px] font-semibold tracking-wide text-foreground">
          {label}
        </MarkerContent>
      </MapMarker>
    )
  })
}

export interface CameraTarget {
  items: Framed[]
}
interface Props {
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
  const [view, setView] = useState<MapViewState>()
  const [basemap, setBasemap] = useState<Basemap>('streets')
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
  const zoom = view?.zoom ?? 4
  const detailed = zoom >= 10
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
  const showAreas = visibility.areas && (zoom >= 7 || !!area || !!office)
  const showOffices = visibility.offices && zoom < 10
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
        className="[&_.maplibregl-marker]:pointer-events-none"
        bounds={province}
        fitBoundsOptions={{ padding: 25 }}
        renderWorldCopies={false}
        dragRotate={false}
        touchPitch={false}
        styles={styles[basemap]}
        fallbackStyles={fallback}
        controls={<MapControls position="top-right" showZoom showLocate showCompass={false} />}
        onMoveEnd={(v) => {
          setView(v)
          const { west, south, east, north } = v.bounds
          onBounds([west, south, east, north])
        }}
      >
        <MapScaleBar position="bottom-left" className="-translate-y-1.5" />
        <MapFillLayer
          data={boundaries}
          layerOrder={1}
          visible={showOffices}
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
          visible={showAreas}
          idProperty="OBJECTID"
          fillColor="#64748b"
          fillOpacity={0.07}
          lineColor="#475569"
          lineWidth={1}
          lineOpacity={0.85}
          {...selection}
          selectedId={pulse ? null : selected && !blockId ? selectedId : area ? Number(area) : null}
          onFeatureClick={(id, event) => {
            if (
              event.lngLat &&
              map
                ?.queryRenderedFeatures(map.project(event.lngLat))
                .some((f) => f.properties && 'BLOCK_ID' in f.properties)
            )
              return
            select(areas.find((a) => a.properties.OBJECTID === Number(id)) ?? null)
          }}
        />
        <MapFillLayer
          data={sales}
          layerOrder={3}
          visible={visibility.blocks && detailed}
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
          visible={visibility.blocks && !detailed}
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
        {map && view && visibility.labels && (
          <Labels
            map={map}
            view={view}
            items={
              zoom >= 12 && visibility.blocks ? filtered : zoom >= 8 && showAreas ? areas : showOffices ? offices : []
            }
          />
        )}
      </Map>
      <MapTools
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
      <div className="absolute bottom-0 left-0 bg-background/80 px-1 text-[10px] leading-3 text-muted-foreground">
        © Province of British Columbia
      </div>
    </div>
  )
}
