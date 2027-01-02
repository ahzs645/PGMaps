import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { Box, Crosshair, LocateFixed, Map as MapIcon, Pencil, X } from 'lucide-react'
import { geometryBounds } from '@pgmaps/geo-toolkit/calculations'
import { buildingHeightM } from '@pgmaps/geo-toolkit/planning'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { MOTION_DURATION, useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { Map, MapControls, MapScaleBar, useMap, type MapRef } from '@/components/ui/map'
import { MapFillLayer, MapRasterLayer } from '@/components/ui/map-layers'
import { MapOverlay, InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Button } from '@/components/ui/button'
import { TextButton } from '@/components/ui/text-button'
import { formatMeasure } from '@/lib/format'
import { CITIES } from '../dev-flatten/cities'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import { BuildingLayers, ContextLayers, SiteOutline, metricGrid } from './Layers'
import { baseStyles, styledBuildings, type StudioLayers, type Basemap } from './style'
import { streetFeatures } from './project'
import type { StreetProfile } from './street/profile'
import type { ColorMode, ContextData, SelectBuilding, SiteBuilding, Study, UrbanScenario } from './types'

const CityTrees = lazy(() => import('./CityTrees'))
const SATELLITE_LAYER = 'urban-satellite'
const credits = {
  compact: true,
  customAttribution: [
    CITIES.pg.attribution,
    'City of Prince George · Open Data',
    'Province of British Columbia · LiDAR',
  ],
}
const NONE: SiteBuilding[] = []
const dimensions = [
  { value: 'flat', label: '2D', icon: MapIcon },
  { value: 'pitched', label: '3D', icon: Box },
] as const
const comparison = [
  { value: 'existing', label: 'Existing' },
  { value: 'proposed', label: 'Proposed' },
] as const

export function frameGeometry(map: MapRef | null, geometry: SiteBuilding['geometry'], close = false) {
  const box = geometryBounds(geometry)
  if (!map || !box) return
  const [w, s, e, n] = box
  fitMapToPoints(
    map,
    [
      [w, s],
      [e, n],
    ],
    {
      minSpan: close ? 0.0007 : 0.00015,
      pad: close ? 0.18 : 0.035,
      padding: close ? 84 : 64,
      maxZoom: close ? 18 : 20,
      duration: 0,
    },
  )
}

/** Apply an intentional site or selection change once. Never recenter after an unrelated edit. */
function Camera({
  site,
  focus,
  selected,
}: {
  selected?: SiteBuilding
  site: GeoJSON.Polygon
  focus: { id: string } | null
}) {
  const { map, isLoaded } = useMap()
  const last = useRef<{ site: GeoJSON.Polygon; focus: typeof focus } | undefined>(undefined)
  useEffect(() => {
    if (!map || !isLoaded) return
    if (last.current?.site !== site) frameGeometry(map, site)
    else if (focus && selected?.id === focus.id && focus !== last.current.focus)
      frameGeometry(map, selected.geometry, true)
    last.current = { site, focus }
  }, [site, map, isLoaded, focus, selected])
  return null
}

/** The satellite style is bundled, so style.load can succeed while its remote tiles all fail. */
function ImageryStatus({ onLocal }: { onLocal: () => void }) {
  const { map } = useMap()
  const [incomplete, setIncomplete] = useState(false)
  useEffect(() => {
    if (!map) return
    const subscription = map.on('error', (event) => {
      if ('sourceId' in event && event.sourceId === SATELLITE_LAYER) setIncomplete(true)
    })
    return () => subscription.unsubscribe()
  }, [map])
  if (!incomplete) return null
  return (
    <InlineAlert tone="warning">
      Some satellite tiles could not load. <TextButton onClick={onLocal}>Use local map</TextButton>
    </InlineAlert>
  )
}

interface StudioMapProps {
  mapRef: RefObject<MapRef | null>
  study: Study
  scenario: UrbanScenario
  baseline: boolean
  onBaseline: (value: boolean) => void
  selected: SiteBuilding | undefined
  focus: { id: string } | null
  onSelect: SelectBuilding
  onEdit: () => void
  street: StreetProfile
  colorMode: ColorMode
  context: ContextData | null
  show: StudioLayers
  opacity: number
  terrain: boolean
  scan: boolean
  basemap: Basemap
  onBasemap: (basemap: Basemap) => void
  drawing: boolean
  controls: ReactNode
  children: ReactNode
}

export function StudioMap({
  mapRef,
  study,
  scenario,
  baseline,
  onBaseline,
  selected,
  focus,
  onSelect,
  onEdit,
  street,
  colorMode,
  context,
  show,
  opacity,
  terrain,
  scan,
  basemap,
  onBasemap,
  drawing,
  controls,
  children,
}: StudioMapProps) {
  const [pitched, setPitched] = useState(false)
  const reduced = useReducedMotion()
  const { resolvedTheme } = useTheme()
  // Treat a new style or theme as a fresh attempt, even after switching back.
  const request = useMemo(() => ({ basemap, resolvedTheme }), [basemap, resolvedTheme])
  const [failedRequest, setFailedRequest] = useState<typeof request>()
  const fallback = request === failedRequest
  const buildings = useMemo(
    () => styledBuildings(study, scenario, baseline, colorMode),
    [study, scenario, baseline, colorMode],
  )
  const corridor = useMemo(() => streetFeatures(scenario, street), [scenario, street])
  const grid = useMemo(() => (show.grid ? metricGrid(study.bounds) : undefined), [show.grid, study.bounds])
  // The landform colours lie on flat ground, which standing trees would hide.
  const standingTrees = pitched && show.trees && !terrain
  const shownBuildings = show.buildings ? (baseline ? study.baseline : study.proposed) : NONE
  const height = selected && buildingHeightM(selected, study.floorHeightM)
  const local = basemap === 'local' || fallback
  const dimension = (value: 'pitched' | 'flat') => {
    const map = mapRef.current
    if (!map) return
    const tilt = value === 'pitched'
    setPitched(tilt)
    map.easeTo({ pitch: tilt ? 54 : 0, bearing: tilt ? -28 : 0, duration: reduced ? 0 : MOTION_DURATION.camera })
  }
  return (
    <Map
      ref={mapRef}
      className="[&_.maplibregl-ctrl-bottom-right]:max-w-[min(16rem,calc(100%_-_7rem))] [&_.maplibregl-ctrl-attrib-inner]:text-[11px] [&_.maplibregl-ctrl-attrib-inner]:leading-[14px]"
      styles={baseStyles[basemap]}
      bounds={study.bounds}
      fitBoundsOptions={{ padding: 55, maxZoom: 20 }}
      fallbackStyles={basemap === 'streets' ? baseStyles.local : undefined}
      onStyleFallback={() => setFailedRequest(request)}
      styleTimeoutMs={5000}
      maxPitch={70}
      attributionControl={credits}
      onMoveEnd={({ pitch }) => setPitched(pitch > 1)}
      controls={drawing ? null : <MapControls position="top-right" showCompass />}
    >
      {/* Keep the offline style and editable features in place even when satellite tiles fail. */}
      {basemap === 'imagery' && (
        <MapRasterLayer
          id={SATELLITE_LAYER}
          tiles={SATELLITE_SOURCE.tiles}
          tileSize={SATELLITE_SOURCE.tileSize}
          maxZoom={SATELLITE_SOURCE.maxzoom}
          attribution={SATELLITE_SOURCE.attribution}
          layerOrder={0}
        />
      )}
      <Camera site={study.site} focus={focus} selected={selected} />
      <ContextLayers
        data={context}
        show={show}
        dark={resolvedTheme === 'dark'}
        terrain={terrain}
        local={local}
        standingTrees={standingTrees}
      />
      <SiteOutline site={study.site} grid={grid} />
      {!baseline && corridor.features.length > 0 && (
        <MapFillLayer
          data={corridor}
          fillColor={['get', 'color']}
          fillOpacity={0.96}
          lineWidth={0.7}
          lineOpacity={0.67}
          interactive={false}
          layerOrder={22}
        />
      )}
      {children}
      {show.buildings && (
        <BuildingLayers
          collection={buildings}
          pitched={pitched}
          terrain={terrain}
          drawing={drawing}
          selectedId={selected?.id ?? null}
          opacity={(opacity / 100) * (terrain && !pitched ? 0.32 : 1)}
          onClick={(id) => onSelect(id)}
        />
      )}
      {standingTrees && context && (
        <Suspense fallback={null}>
          <CityTrees trees={context.trees} buildings={shownBuildings} />
        </Suspense>
      )}
      <MapScaleBar maxWidth={80} />
      {drawing ? (
        controls
      ) : (
        <MapOverlay className="left-2 top-[calc(var(--map-mobile-toolbar-height,0px)_+_0.5rem)] flex max-w-[calc(100%_-_4rem)] flex-col gap-1.5 border-0 bg-transparent shadow-none backdrop-blur-none">
          <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg border bg-background/95 p-1 shadow-sm">
            <SegmentedControl
              options={dimensions}
              label="Map view"
              value={pitched ? 'pitched' : 'flat'}
              onChange={dimension}
              size="sm"
              fullWidth={false}
            />
            <Button
              size="icon-field"
              variant="ghost"
              touchSize="default"
              aria-label="Frame study area"
              title="Frame study area"
              onClick={() => frameGeometry(mapRef.current, study.site)}
            >
              <Crosshair />
            </Button>
            {!terrain && (
              <SegmentedControl
                options={comparison}
                label="Visible scenario"
                value={baseline ? 'existing' : 'proposed'}
                onChange={(v) => onBaseline(v === 'existing')}
                variant="solid"
                fullWidth={false}
                size="sm"
              />
            )}
          </div>
          {selected && !terrain && show.buildings && (
            <div className="flex w-fit max-w-full items-center gap-1 rounded-lg border bg-background/95 py-1 pl-3 pr-1 text-xs shadow-sm">
              <span className="min-w-0">
                <strong className="block max-w-48 truncate">{selected.name}</strong>
                <span className="text-muted-foreground">
                  {height != null && selected.heightM == null ? '≈ ' : ''}
                  {formatMeasure(height, 'm', { fallback: 'Height unknown' })}
                </span>
              </span>
              {scan && (
                <TextButton className="ml-2" onClick={onEdit}>
                  <Pencil className="size-3.5" />
                  Site plan
                </TextButton>
              )}
              <Button
                size="icon-field"
                variant="ghost"
                touchSize="default"
                aria-label="Zoom to selection"
                title="Zoom to selection"
                onClick={() => frameGeometry(mapRef.current, selected.geometry, true)}
              >
                <LocateFixed />
              </Button>
              <Button
                size="icon-field"
                variant="ghost"
                touchSize="default"
                aria-label="Dismiss selection"
                title="Dismiss selection"
                onClick={() => onSelect(null)}
              >
                <X />
              </Button>
            </div>
          )}
          {basemap === 'imagery' && !local && <ImageryStatus onLocal={() => onBasemap('local')} />}
          {fallback && <InlineAlert tone="warning">Showing the local map. The online style did not load.</InlineAlert>}
        </MapOverlay>
      )}
    </Map>
  )
}
