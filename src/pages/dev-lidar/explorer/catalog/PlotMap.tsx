import { useEffect, useMemo, useRef, useState } from 'react'
import type { ErrorEvent, MapSourceDataEvent } from 'maplibre-gl'
import type { FeatureCollection, Polygon } from 'geojson'
import { Maximize } from 'lucide-react'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapControlButton } from '@/components/ui/map-control-button'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { InlineAlert, MapGradientLegendItem, MapOverlay } from '@/components/ui/map-panels'
import {
  basemapStyles,
  IMAGERY_BASEMAPS,
  MapBasemapControl,
  SatelliteImagery,
  useStoredImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import { useScreenPointClusters } from '@/components/ui/screen-point-clusters'
import { useIsMobile } from '@/hooks/useIsMobile'
import { cn } from '@/lib/utils'
import type { InventoryData } from '../../inventory/types'
import { SURVEYS, type MapCell } from './catalogData'
import { squareAt, tileEdge } from '../squares/squares'
import {
  canopyGrid,
  footprints,
  stands,
  treeTops,
  unionBounds,
  type Bounds,
  type PlotPlace,
  type Stand,
} from './plotPlaces'
import { TOP_COLORS, TOP_DOMAIN } from './PlotThumbnail'

interface Props {
  /** Every published plot, for the opening view and Fit all plots. */
  places: PlotPlace[]
  /** The ones the filters leave. */
  shown: PlotPlace[]
  currentId: string
  /** A new object moves the map, also to the plot it already shows. */
  selection: { id: string } | null
  hover: string | null
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
  onBounds: (bounds: Bounds) => void
  cells: MapCell[]
  inventory: InventoryData | null
  needsFile: (id: string) => boolean
}

const CANOPY = ['#172d40', '#274867', '#21606a', '#298570', '#92be70']
const ramp = (property: string, [from, to]: [number, number], colors: string[]) => [
  'interpolate',
  ['linear'],
  ['get', property],
  ...colors.flatMap((color, i) => [from + ((to - from) * i) / (colors.length - 1), color]),
]
const CANOPY_FILL = ramp('canopy', [0, 100], CANOPY)
const TOP_FILL = ramp('height', TOP_DOMAIN, TOP_COLORS)
const OUTLINE = ['case', ['boolean', ['feature-state', 'hot'], false], 4, 2]
// Room for the markers' labels, which are wider than the plots.
const OPENING = { top: 90, right: 110, bottom: 70, left: 90 }
const PLAIN = basemapStyles('none')
let tile: FeatureCollection<Polygon> | undefined
const surveyTile = () =>
  (tile ??= {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { id: '093G086' }, geometry: { type: 'Polygon', coordinates: [tileEdge()] } },
    ],
  })
const standId = (stand: Stand) => stand.id
const standAt = (stand: Stand) => stand.anchor

/** The card covers part of the map, so a plot is centred in what stays visible. */
function platePadding(map: { getContainer: () => HTMLElement }, card: boolean, phone: boolean) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const edge = Math.min(64, w / 6, h / 6)
  if (!card) return edge
  return phone
    ? { top: edge, left: edge, right: edge, bottom: h * 0.6 }
    : { top: edge, right: edge, bottom: edge, left: Math.min(w * 0.55, 380) }
}

function Camera({ places, selection }: Pick<Props, 'places' | 'selection'>) {
  const { map } = useMap()
  const phone = useIsMobile()
  const latest = useRef({ places, phone })
  useEffect(() => {
    latest.current = { places, phone }
  })
  const placed = !!selection && places.some((p) => p.id === selection.id)
  useEffect(() => {
    if (!map || !selection || !placed) return
    const place = latest.current.places.find((p) => p.id === selection.id)
    if (place)
      map.fitBounds(place.bounds, {
        padding: platePadding(map, true, latest.current.phone),
        maxZoom: 16.5,
        duration: 1400,
      })
  }, [map, selection, placed])
  return null
}

/** True while the chosen basemap answers with errors. The plots are drawn from local data and never depend on it. */
function useBasemapFailure(basemap: string, lost: boolean) {
  const { map } = useMap()
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    if (!map) return
    const onError = (event: ErrorEvent) => {
      if ((event.error as Partial<Error>).name !== 'AbortError') setFailed(basemap)
    }
    const onData = (event: MapSourceDataEvent) => {
      const tile = event.tile as { state?: string } | undefined
      if (event.source?.type !== 'geojson' && tile?.state === 'loaded') setFailed(null)
    }
    map.on('error', onError)
    map.on('sourcedata', onData)
    return () => {
      map.off('error', onError)
      map.off('sourcedata', onData)
    }
  }, [map, basemap])
  return failed === basemap || (lost && basemap === 'map')
}

function BasemapNotice({ basemap, lost }: { basemap: string; lost: boolean }) {
  if (!useBasemapFailure(basemap, lost)) return null
  return (
    <div role="status" className="absolute right-14 top-3 z-10 max-w-60">
      <InlineAlert tone="warning" className="shadow-md">
        The online basemap could not load. The plots and the list still work.
      </InlineAlert>
    </div>
  )
}

const pill =
  'inline-flex h-7 items-center gap-1 rounded-full border border-slate-400 bg-background px-2.5 text-xs font-semibold text-foreground shadow-md touch:h-9'
const button = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500'

function Markers({ shown, selection, hover, onHover, onSelect, currentId, needsFile }: Omit<Props, 'places'>) {
  const { map } = useMap()
  const phone = useIsMobile()
  const all = useMemo(() => stands(shown), [shown])
  const clusters = useScreenPointClusters(map, all, {
    getId: standId,
    getCoordinates: standAt,
    radius: 46,
    padding: 80,
    idPrefix: 'plots',
  })
  return clusters.map(({ items, longitude, latitude }) => {
    const places = items.flatMap((stand) => stand.places)
    const holds = (id?: string | null) => !!id && places.some((p) => p.id === id)
    const hot = holds(hover)
    const selected = holds(selection?.id)
    const ring = cn(hot && 'ring-2 ring-teal-500', selected && 'border-amber-500 ring-2 ring-amber-400')
    const enter = (id: string) => ({
      onMouseEnter: () => onHover(id),
      onMouseLeave: () => onHover(null),
      onFocus: () => onHover(id),
      onBlur: () => onHover(null),
    })
    let content
    if (items.length > 1) {
      const surveys = [...new Set(places.map((p) => SURVEYS[p.survey].name))]
      content = (
        <button
          type="button"
          className={cn(pill, button, 'border-teal-700 bg-teal-700 text-white', ring)}
          aria-label={'Zoom to ' + places.length + ' plots: ' + places.map((p) => p.label).join(', ')}
          onClick={() => {
            const bounds = unionBounds(places)
            if (map && bounds)
              map.fitBounds(bounds, { padding: platePadding(map, !!selection, phone), maxZoom: 16.5, duration: 900 })
          }}
        >
          {surveys.length === 1 && surveys[0] + ' · '}
          {places.length}
        </button>
      )
    } else {
      const named = places[0].stand !== places[0].id
      content = (
        <div className={cn(pill, places.every((p) => needsFile(p.id)) && 'border-dashed', ring, 'px-0')}>
          {named && <span className="pl-2.5">{places[0].stand}</span>}
          {places.map((place) => (
            <button
              key={place.id}
              type="button"
              data-map-plot={place.id}
              aria-pressed={place.id === selection?.id}
              aria-label={'Show ' + place.label + (needsFile(place.id) ? ' · File needed' : '')}
              className={cn(
                button,
                'h-full rounded-full px-2.5',
                place.id === hover && 'bg-teal-100 text-teal-950',
                place.id === selection?.id && 'bg-amber-300 text-amber-950',
              )}
              {...enter(place.id)}
              onClick={() => onSelect(place.id)}
            >
              {place.short}
              {place.id === currentId && ' · current'}
            </button>
          ))}
        </div>
      )
    }
    return (
      <MapMarker key={items.map((stand) => stand.id).join()} longitude={longitude} latitude={latitude} anchor="bottom">
        <MarkerContent className="flex flex-col items-center">
          {content}
          <span aria-hidden className="h-2 w-0.5 bg-slate-600 shadow" />
        </MarkerContent>
      </MapMarker>
    )
  })
}

function BoundsReader({ onBounds }: Pick<Props, 'onBounds'>) {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const read = () => {
      const b = map.getBounds()
      onBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])
    }
    read()
    map.on('moveend', read)
    map.on('resize', read)
    return () => {
      map.off('moveend', read)
      map.off('resize', read)
    }
  }, [map, onBounds])
  return null
}

/** The cores' positions load after the map opens. Take them into the opening view until the reader moves it. */
function OpeningView({ opening, places, still }: { opening?: Bounds; places: PlotPlace[]; still: boolean }) {
  const { map } = useMap()
  const moved = useRef(false)
  const key = unionBounds(places)?.join()
  const framed = useRef(opening?.join())
  useEffect(() => {
    if (!map) return
    const move = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) moved.current = true
    }
    map.on('movestart', move)
    return () => void map.off('movestart', move)
  }, [map])
  useEffect(() => {
    if (!still) moved.current = true
    if (!map || !key || key === framed.current) return
    framed.current = key
    if (!moved.current) map.fitBounds(key.split(',').map(Number) as Bounds, { padding: OPENING, duration: 0 })
  }, [map, key, still])
  return null
}

function FitAll({ places, card }: { places: PlotPlace[]; card: boolean }) {
  const { map } = useMap()
  const phone = useIsMobile()
  return (
    <MapControlButton
      label="Fit all plots"
      onClick={() => {
        const bounds = unionBounds(places)
        if (map && bounds) map.fitBounds(bounds, { padding: platePadding(map, card, phone), duration: 900 })
      }}
    >
      <Maximize className="size-4" aria-hidden />
    </MapControlButton>
  )
}

/** Published plots on the site's own online map. Nothing about an opened file is passed in. */
export function PlotMap(props: Props) {
  const { places, shown, selection, hover, onHover, onSelect, onBounds, cells, inventory } = props
  const [basemap, setBasemap] = useStoredImageryBasemap('pgmaps-lidar-finder-basemap')
  const [canopyOn, setCanopy] = useState(false)
  const [topsOn, setTops] = useState(false)
  const [lost, setLost] = useState(false)
  const [broken, setBroken] = useState(false)
  const [opening] = useState(() => unionBounds(places) ?? undefined)
  const ground = useMemo(() => footprints(shown), [shown])
  const canopy = useMemo(() => (canopyOn ? canopyGrid(cells) : null), [canopyOn, cells])
  const tops = useMemo(() => (topsOn && inventory ? treeTops(inventory) : null), [topsOn, inventory])
  const hot = useMemo(() => (hover ? { [hover]: { hot: true } } : {}), [hover])
  if (broken)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <InlineAlert tone="warning">This browser could not start the map. Choose a plot from the list.</InlineAlert>
      </div>
    )
  return (
    <Map
      className="absolute inset-0"
      bounds={opening}
      fitBoundsOptions={{ padding: OPENING }}
      renderWorldCopies
      fallbackStyles={PLAIN}
      onStyleFallback={() => setLost(true)}
      onCreateError={() => setBroken(true)}
      containerProps={{ 'aria-label': 'Plot map' }}
      showLoadingOverlay={false}
      // Saving the map opens a page-level dialog, which this dialog would cover.
      essentials={{ saveHtml: false }}
      controls={
        <MapControls position="top-right" showZoom showCompass={false}>
          <FitAll places={places} card={!!selection} />
          <MapBasemapControl
            label="Map layers"
            value={basemap}
            onChange={setBasemap}
            choices={IMAGERY_BASEMAPS}
            overlays={[
              {
                id: 'canopy',
                label: 'Canopy above 5 m',
                description: 'Prince George, 50 m squares',
                checked: canopyOn,
                disabled: !cells.length,
                onCheckedChange: setCanopy,
              },
              {
                id: 'tops',
                label: 'Candidate tree tops',
                description: 'SegmentAnyTree, in the cores',
                checked: topsOn,
                disabled: !inventory,
                onCheckedChange: setTops,
              },
            ]}
          />
        </MapControls>
      }
    >
      <SatelliteImagery visible={basemap === 'satellite'} />
      {/* Anywhere in the survey tile opens as a square. The plots lie on top and are picked first. */}
      <MapFillLayer
        data={surveyTile()}
        layerOrder={0}
        pickPriority={-2}
        fillColor="#14b8a6"
        fillOpacity={0.06}
        lineColor={basemap === 'satellite' ? '#5eead4' : '#0f766e'}
        lineWidth={1}
        lineOpacity={0.7}
        onFeatureClick={(_, { lngLat }) => {
          const id = lngLat && squareAt(...lngLat)
          if (id) onSelect(id)
        }}
      />
      {canopy && (
        <MapFillLayer
          data={canopy}
          layerOrder={0}
          pickPriority={-1}
          fillColor={CANOPY_FILL}
          fillOpacity={0.65}
          lineColor="#0b1821"
          lineWidth={0.5}
          lineOpacity={0.25}
        />
      )}
      <MapFillLayer
        data={ground}
        layerOrder={1}
        fillColor="#14b8a6"
        fillOpacity={0.2}
        lineColor={basemap === 'satellite' ? '#5eead4' : '#0f766e'}
        lineWidth={OUTLINE}
        lineOpacity={1}
        selectedId={selection?.id ?? null}
        selectionColor="#f59e0b"
        selectionWidth={3.5}
        featureState={hot}
        onFeatureHover={onHover}
        onFeatureClick={(id) => onSelect(id)}
      />
      {tops && (
        <MapCircleLayer
          data={tops}
          layerOrder={2}
          minZoom={14}
          color={TOP_FILL}
          radius={3}
          strokeColor="#071e21"
          strokeWidth={0.75}
          hoverEnabled={false}
        />
      )}
      <Markers {...props} />
      <Camera places={places} selection={selection} />
      <OpeningView opening={opening} places={places} still={!selection} />
      <BoundsReader onBounds={onBounds} />
      <MapScaleBar />
      <BasemapNotice basemap={basemap} lost={lost} />
      {(canopy || tops) && (
        <MapOverlay position="bottom-right" clearChrome className="space-y-1.5 p-2 text-xs">
          {canopy && (
            <div>
              Canopy above 5 m
              <MapGradientLegendItem colors={CANOPY} minLabel="0%" maxLabel="100%" />
            </div>
          )}
          {tops && (
            <div>
              Candidate top height
              <MapGradientLegendItem colors={TOP_COLORS} minLabel="5 m" maxLabel="35+ m" />
            </div>
          )}
        </MapOverlay>
      )}
    </Map>
  )
}
