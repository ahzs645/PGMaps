import { useViewWindowRead } from '@/components/ui/map-view-read'
import { fetchJson } from '@/lib/fetchJson'
import { createStreamRead } from './dev-cambio/state/streamRead'
import { useNow } from '@/components/ui/light-conditions'
import { useRead } from '@/lib/state/web/hooks'
import { stationsAtom } from './dev-cambio/state/reads'
import { BC_RFC_ARCGIS_ROOT } from '@/lib/studyArea'
import { floodEndpoints } from '@/maps/pgdata/floodData'
import { MapTableBridge, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { tables } from './dev-cambio/tables'
import { ToolState } from '@/lib/state/web/ToolState'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import {
  ChartSpline,
  ArrowDownRight,
  Check,
  Database,
  Download,
  Gauge as GaugeIcon,
  Layers as LayersIcon,
  Mountain,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Table2,
  Upload,
  Waves,
} from 'lucide-react'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { Map, MapControls, MapScaleBar, type MapRef, type MapViewState } from '@/components/ui/map'
import { InlineAlert, MapSidebarShell, MapSwatch, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { LayerSwitchRow } from '@/components/map-layers/LayerTree'
import { useIsMobile } from '@/hooks/useIsMobile'
import { downloadText } from '@/lib/download'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { MAX_DEM_ZOOM, TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@pgmaps/geo-toolkit/terrain'
import { Browser } from './dev-cambio/Browser'
import { Details, updateTime, type Selection } from './dev-cambio/Details'
import { Guide } from './dev-cambio/Guide'
import {
  isStream,
  itemKey,
  locationOf,
  ORDER_COLORS,
  UNKNOWN,
  gaugeColor,
  PERIODS,
  readLocalFile,
  stale,
  type Gauge,
  type Item,
  type Stream,
} from './dev-cambio/hydrology'
import { HydrologyLayer, MapTerrain } from '@/components/ui/map-layers'
import { SOURCE_CREDIT, intersectsView, minOrder, MIN_ZOOM, streamUrl } from './dev-cambio/sources'

import { DialogShell } from '@/components/ui/dialog-shell'
const Analysis = lazy(() => import('./dev-cambio/analysis/Analysis'))
const CURRENT_STATIONS_URL = floodEndpoints(BC_RFC_ARCGIS_ROOT).current
const PLACES: { name: string; center: [number, number]; zoom: number }[] = [
  { name: 'Marguerite · Fraser River', center: [-122.441, 52.505], zoom: 11.9 },
  { name: 'Prince George · Nechako', center: [-122.736, 53.918], zoom: 11.5 },
  { name: 'Quesnel · Baker Creek', center: [-122.5, 52.975], zoom: 11.9 },
  { name: 'Horsefly · Horsefly River', center: [-121.417, 52.333], zoom: 11.6 },
  { name: 'Kamloops · Thompson River', center: [-120.344, 50.68], zoom: 11.6 },
  { name: 'Squamish · Mamquam River', center: [-123.155, 49.737], zoom: 11.6 },
  { name: 'British Columbia · All gauges', center: [-125, 54.2], zoom: 5 },
]
const STYLES = { light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json' }
// One level coarser for context shading only. The analysis reads its own native pixels.
const RELIEF = {
  tiles: [TERRARIUM_TILE_URL],
  encoding: 'terrarium' as const,
  tileSize: 512,
  maxZoom: MAX_DEM_ZOOM,
  attribution: TERRAIN_ATTRIBUTION,
}
function configureZoom(map: MapRef) {
  // Keep the native pointer anchor and easing. Fast trackpad bursts can otherwise
  // jump several levels before even the first wider stream window has arrived.
  map.scrollZoom.setZoomRate(1 / 180)
  map.scrollZoom.setWheelZoomRate(1 / 600)
}
const FALLBACK = {
  light: {
    version: 8 as const,
    sources: {},
    layers: [{ id: 'paper', type: 'background' as const, paint: { 'background-color': '#eef3ec' } }],
  },
}
const NO_STREAMS: Stream[] = []
const NO_GAUGES: Gauge[] = []
type Local = ReturnType<typeof readLocalFile> & { name: string; source: string }

export default function DevCambio() {
  return (
    <ToolState>
      <StreamExplorer />
    </ToolState>
  )
}
function StreamExplorer() {
  const mobile = useIsMobile()
  const now = useNow(true).getTime()
  const [map, setMap] = useState<MapRef | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<MapViewState>()
  const [analysis, setAnalysis] = useState(false)
  const [panel, setPanel] = useState(!mobile)
  const [tab, setTab] = useState<'layers' | 'data'>('layers')
  const [showStreams, setStreams] = useState(true)
  const [showGauges, setGauges] = useState(true)
  const [arrows, setArrows] = useState(true)
  const [relief, setRelief] = useState(true)
  const [order, setOrder] = useState(1)
  const [selection, select] = useState<Selection | null>(null)
  const [local, setLocal] = useState<Local | null>(null)
  const fileRequest = useRef(0)
  const [fileError, setFileError] = useState('')
  const [fallback, setFallback] = useState(false)

  const [revision, retry] = useState(0)
  const liveStreams = showStreams && !local
  const readStreams = useMemo(() => {
    if (!liveStreams) return null
    return createStreamRead((url, signal) => fetchJson(url, AbortSignal.any([signal, AbortSignal.timeout(20000)])))
  }, [liveStreams])
  const network = useViewWindowRead(map, {
    enabled: liveStreams,
    minZoom: MIN_ZOOM,
    readKey: String(revision),
    read: readStreams ?? (async () => ({ streams: NO_STREAMS, partial: false })),
  })
  const stations = useRead(stationsAtom(local ? null : CURRENT_STATIONS_URL))
  const streams = local?.streams ?? (network.belowMinZoom ? NO_STREAMS : (network.data?.streams ?? NO_STREAMS))
  const gauges = local?.gauges ?? stations.data?.gauges ?? NO_GAUGES
  const visible = useMemo(
    () =>
      !showStreams ? NO_STREAMS : order === 1 ? streams : streams.filter((f) => (f.properties.order ?? 0) >= order),
    [streams, order, showStreams],
  )
  const updated = useMemo(
    () => gauges.reduce((latest, f) => Math.max(latest, Date.parse(f.properties.updatedAt || '') || 0), 0),
    [gauges],
  )
  const date = updated ? new Date(updated).toISOString() : null
  const floor = !local && view ? minOrder(view.zoom) : 1
  const inView = useMemo(
    () =>
      gauges.filter((g) => {
        if (local || !view) return true
        const [lng, lat] = g.geometry.coordinates
        const { west, south, east, north } = view.bounds
        return lng >= west && lng <= east && lat >= south && lat <= north
      }),
    [gauges, view, local],
  )
  // The request includes a buffer to keep streams drawn while panning. Export
  // full reaches whose bounds intersect the view, excluding the buffer alone.
  const nearby = useMemo(
    () => (local || !view ? visible : visible.filter((f) => intersectsView(f, view.bounds))),
    [visible, local, view],
  )
  const sources = useMemo(() => tables(nearby, showGauges ? inView : NO_GAUGES), [nearby, inView, showGauges])
  const tableState = useMapTableState({ url: false })
  const table = useMapTable({
    sources,
    state: tableState,
    url: false,
    inlineButton: true,
    defaultSourceId: !nearby.length && showGauges ? 'gauges' : 'streams',
    buttonLabel: 'Open hydrology table',
    buttonText: null,
    flyOnSelect: false,
    selectedRowId: selection ? itemKey(selection.item) : null,
    onSelectRow: (item: Item) => {
      tableState.close()
      goTo(item)
    },
  })
  const message =
    !showStreams || local || !view
      ? ''
      : view.zoom < MIN_ZOOM
        ? 'Zoom in to level 8 for streams.'
        : !streamUrl(view)
          ? 'Stream coverage is limited to B.C.'
          : network.loading
            ? 'Loading streams…'
            : network.error
              ? network.data
                ? 'Stream update failed. Showing the last area loaded.'
                : 'Stream service unavailable.'
              : network.data?.partial
                ? 'Partial network. Zoom in for more detail.'
                : !nearby.length
                  ? 'No matching segments. Zoom in or lower the order.'
                  : floor > 1
                    ? `Showing orders ${Math.max(floor, order)}+. Zoom in for smaller streams.`
                    : ''

  function pick(item: Item, point?: [number, number] | null) {
    select({ item, point: point ?? locationOf(item) })
    if (mobile) setPanel(false)
  }
  function goTo(item: Item) {
    if (isStream(item)) {
      setStreams(true)
      if ((item.properties.order ?? 0) < order) setOrder(1)
    } else setGauges(true)
    map?.easeTo({
      center: locationOf(item),
      zoom: isStream(item) ? Math.max(view?.zoom ?? 12, 12) : 12,
      duration: 450,
    })
    pick(item)
  }
  function reset() {
    fileRequest.current++
    setLocal(null)
    select(null)
    setOrder(1)
    setStreams(true)
    setGauges(true)
    setFileError('')
    setTab('layers')
  }
  function jump(index: number) {
    reset()
    const { center, zoom } = PLACES[index]
    map?.easeTo({ center, zoom, duration: 500 })
    if (mobile) setPanel(false)
  }
  async function openFile(file: File) {
    const request = ++fileRequest.current
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Choose a file under 20 MB.')
      const json = JSON.parse(await file.text())
      const data = readLocalFile(json)
      if (request !== fileRequest.current) return
      reset()
      setLocal({ ...data, name: file.name, source: typeof json.source === 'string' ? json.source : file.name })
      setStreams(!!data.streams.length)
      setGauges(!!data.gauges.length)
      const coords = [
        ...data.streams.flatMap((f) => f.geometry.coordinates),
        ...data.gauges.map((g) => g.geometry.coordinates),
      ]
      if (map)
        fitMapToPoints(
          map,
          coords.map((p) => [p[0], p[1]]),
          { minSpan: 0.005, maxZoom: 15, padding: 42 },
        )
      if (mobile) setPanel(false)
    } catch (e) {
      if (request !== fileRequest.current) return
      setFileError(
        e instanceof Error && !(e instanceof SyntaxError)
          ? e.message
          : 'Could not read GeoJSON. See the field guide for the format.',
      )
    }
  }
  function save() {
    const features: Item[] = [...nearby, ...(showGauges ? inView : [])]
    downloadText(
      JSON.stringify({
        type: 'FeatureCollection',
        source: local?.source ?? SOURCE_CREDIT,
        features,
      }),
      'stream-map.geojson',
      'application/geo+json',
    )
  }

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden">
      <DialogShell
        size="xl"
        open={analysis}
        onOpenChange={setAnalysis}
        title="Watershed analysis"
        eyebrow="Stream explorer · Screening only"
      >
        {analysis && (
          <Suspense fallback={<InlineAlert loading>Preparing analysis…</InlineAlert>}>
            <Analysis center={view?.center ?? PLACES[0].center} />
          </Suspense>
        )}
      </DialogShell>
      <aside
        className={cn(
          'absolute inset-y-0 left-0 z-30 w-full pt-[calc(env(safe-area-inset-top)+3.5rem)] md:relative md:w-[322px] md:shrink-0 md:pt-0',
          !panel && 'hidden',
        )}
      >
        <MapSidebarShell
          title="Stream explorer"
          subtitle={local ? 'Local GeoJSON' : 'British Columbia'}
          icon={Waves}
          iconClassName="bg-teal-700 text-white"
          titleClassName="text-base tracking-tight"
          className="bg-background shadow-sm"
          actions={
            <>
              <Guide />
              <Button
                aria-label="Hide panel"
                title="Hide panel"
                variant="ghost"
                size="icon-sm"
                onClick={() => setPanel(false)}
              >
                <PanelLeftClose className="size-4" />
              </Button>
            </>
          }
          metadata={
            <div className="flex items-center gap-2 p-4 pb-3">
              <div className="min-w-0 flex-1">
                <SegmentedControl
                  label="Stream explorer"
                  options={[
                    { label: 'Layers', value: 'layers', icon: LayersIcon },
                    { label: 'Browse data', value: 'data', icon: Database },
                  ]}
                  value={tab}
                  onChange={setTab}
                />
              </div>
              {mobile ? (
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label="Open hydrology table"
                  onClick={() => {
                    setPanel(false)
                    table.open()
                  }}
                >
                  <Table2 className="size-4" />
                </Button>
              ) : (
                table.button
              )}
            </div>
          }
        >
          {tab === 'data' ? (
            <Browser
              streams={nearby}
              gauges={gauges}
              selected={selection?.item ?? null}
              local={!!local}
              onPick={goTo}
            />
          ) : (
            <>
              <SidebarSection className="space-y-2 pt-0">
                <Button variant="outline" size="sm" className="w-full" onClick={() => setAnalysis(true)}>
                  <ChartSpline className="size-4" />
                  Watershed analysis
                </Button>
                {local ? (
                  <div className="space-y-1">
                    <p className="truncate text-sm font-medium">{local.name}</p>
                    <TextButton onClick={() => jump(0)}>Return to B.C. feeds</TextButton>
                  </div>
                ) : (
                  <StyledSelect aria-label="Jump to area" value="" onChange={(e) => jump(Number(e.target.value))}>
                    <option value="" disabled>
                      Jump to an area…
                    </option>
                    {PLACES.map(({ name }, index) => (
                      <option key={name} value={index}>
                        {name}
                      </option>
                    ))}
                  </StyledSelect>
                )}
              </SidebarSection>
              <SidebarSection className="space-y-3">
                <ul>
                  <LayerSwitchRow
                    layer={{
                      name: 'Stream network',
                      key: 'streams',
                      description: 'Streams by Strahler order',
                      alone: true,
                      visible: showStreams,
                      status: showStreams
                        ? formatNumber(nearby.length) + (nearby.length === 1 ? ' segment' : ' segments')
                        : 'Off',
                      swatch: <Waves className="size-4 text-teal-600" />,
                      onVisibleChange: (next) => {
                        setStreams(next)
                        if (selection && isStream(selection.item)) select(null)
                      },
                    }}
                  />
                </ul>
                {showStreams && (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">Minimum Strahler order</span>
                      <TextButton
                        onClick={() => {
                          setOrder(1)
                          select(null)
                        }}
                      >
                        {order === 1 ? 'All orders' : 'Reset'}
                      </TextButton>
                    </div>
                    <div className="flex" aria-label="Minimum Strahler order" role="group">
                      {ORDER_COLORS.map((color, i) => (
                        <button
                          key={color}
                          className={cn(
                            'flex min-h-10 flex-1 flex-col items-center justify-center gap-1 rounded text-xs tabular-nums hover:bg-muted',
                            i + 1 < Math.max(order, floor) && 'opacity-35',
                            order === i + 1 && 'bg-muted font-bold',
                          )}
                          title={i ? `Order ${i + 1} and higher` : 'All orders'}
                          aria-label={`Minimum order ${i + 1}`}
                          aria-pressed={order === i + 1}
                          onClick={() => {
                            setOrder(i + 1)
                            select(null)
                          }}
                        >
                          <span style={{ backgroundColor: color }} className="h-2 w-[92%] rounded-sm" />
                          {i + 1}
                        </button>
                      ))}
                    </div>
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>Headwaters</span>
                      <span>Main rivers</span>
                    </div>
                    <button
                      className="flex w-full items-center gap-2 text-xs touch:min-h-10"
                      aria-pressed={arrows}
                      onClick={() => setArrows(!arrows)}
                    >
                      <span
                        className={cn(
                          'flex size-4 items-center justify-center rounded border',
                          arrows && 'border-teal-700 bg-teal-700 text-white',
                        )}
                      >
                        {arrows && <Check className="size-3" />}
                      </span>
                      Flow arrows <ArrowDownRight className="size-4 text-teal-600" />
                    </button>
                    {network.error && <TextButton onClick={() => retry((n) => n + 1)}>Retry streams</TextButton>}
                  </>
                )}
              </SidebarSection>
              <SidebarSection className="space-y-3">
                <ul>
                  <LayerSwitchRow
                    layer={{
                      name: 'Flow gauges',
                      key: 'gauges',
                      description: 'Gauges by reported return period',
                      alone: true,
                      visible: showGauges,
                      status: !showGauges ? 'Off' : local ? `${gauges.length} stations` : `${inView.length} in view`,
                      swatch: <GaugeIcon className="size-4 text-teal-600" />,
                      onVisibleChange: (next) => {
                        setGauges(next)
                        if (selection && !isStream(selection.item)) select(null)
                      },
                    }}
                  />
                </ul>
                {showGauges && (
                  <>
                    <div className="text-xs font-medium">Flow return period</div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {PERIODS.map((p) => (
                        <div key={p.min} className="flex items-center gap-2">
                          <MapSwatch color={p.color} shape="dot" />
                          {p.label}
                        </div>
                      ))}
                    </div>
                    {!local && (
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <div className="text-muted-foreground">
                          {stations.error ? (
                            'Gauge feed unavailable.'
                          ) : stations.loading ? (
                            'Loading gauges…'
                          ) : (
                            <>
                              <p>{gauges.length} stations · Latest RFC update</p>
                              <p className={cn(stale(date, now) && 'font-medium text-warning')}>
                                {updateTime(date)}
                                {stale(date, now) && ' · Stale'}
                              </p>
                            </>
                          )}
                          {stations.data?.partial && <p>Partial station coverage</p>}
                        </div>
                        <Button
                          size="icon-sm"
                          variant="outline"
                          title="Refresh gauges"
                          aria-label="Refresh gauges"
                          disabled={stations.loading}
                          onClick={() => {
                            if (selection && !isStream(selection.item)) select(null)
                            stations.retry()
                          }}
                        >
                          <RefreshCw className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </SidebarSection>
              <SidebarSection className="space-y-3 border-0 pb-8">
                <ul>
                  <LayerSwitchRow
                    layer={{
                      name: 'Shaded relief',
                      key: 'relief',
                      description: 'Terrain hillshade',
                      alone: true,
                      visible: relief,
                      status: relief ? 'On' : 'Off',
                      swatch: <Mountain className="size-4 text-teal-600" />,
                      onVisibleChange: (next) => {
                        setRelief(next)
                      },
                    }}
                  />
                </ul>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 gap-1 text-xs"
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload className="size-3.5" />
                    Open GeoJSON
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 gap-1 text-xs"
                    onClick={save}
                    disabled={!(nearby.length || (showGauges && inView.length))}
                  >
                    <Download className="size-3.5" />
                    Save GeoJSON
                  </Button>
                </div>
                <input
                  type="file"
                  ref={fileInput}
                  accept=".geojson,.json"
                  className="hidden"
                  aria-label="Open local GeoJSON"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void openFile(file)
                  }}
                />
                {fileError && <InlineAlert tone="error">{fileError}</InlineAlert>}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {local
                    ? 'Saves enabled layers from this file.'
                    : 'Saves enabled gauges in view and whole streams whose bounds overlap the view.'}{' '}
                  See the field guide for sources and file format.
                </p>
              </SidebarSection>
            </>
          )}
        </MapSidebarShell>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 [container-type:size]">
          <Map
            deferResize={table.deferResize}
            ref={setMap}
            center={PLACES[0].center}
            zoom={PLACES[0].zoom}
            onMapCreate={configureZoom}
            styles={STYLES}
            fallbackStyles={FALLBACK}
            onStyleFallback={() => setFallback(true)}
            controls={
              <>
                <MapControls position="top-right" showCompass showLocate className="max-md:top-16" />
                <MapScaleBar />
              </>
            }
            onMoveEnd={setView}
          >
            <MapTableBridge table={table} />
            <MapTerrain
              id="forestry"
              dem={RELIEF}
              reliefOnly
              hillshade={relief}
              hillshadeIntensity={0.36}
              hillshadeShadowColor="#1e293b"
              hillshadeHighlightColor="#f8fafc"
            />
            <HydrologyLayer
              streams={showStreams ? streams : NO_STREAMS}
              orderColors={ORDER_COLORS}
              unknownColor={UNKNOWN}
              minOrder={order}
              gaugeColor={gaugeColor}
              gauges={showGauges ? gauges : NO_GAUGES}
              arrows={arrows && showStreams}
              selected={selection?.item ?? null}
              onSelect={pick}
            />
            {selection && (
              <Details
                selection={selection}
                local={!!local}
                source={local?.source ?? SOURCE_CREDIT}
                onClose={() => select(null)}
              />
            )}
          </Map>
          {!panel && (
            <Button
              aria-label="Open layers and data"
              className="absolute left-3 top-[calc(env(safe-area-inset-top)+4rem)] z-10 gap-2 shadow-md md:top-3"
              variant="outline"
              onClick={() => {
                if (mobile) select(null)
                setPanel(true)
              }}
            >
              <PanelLeftOpen className="size-4" />
              Layers & data
            </Button>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-10 flex justify-center px-3 md:px-28">
            <div className="rounded-lg border bg-background/95 px-3 py-2 text-center text-xs shadow-sm" role="status">
              {fallback && 'Basemap unavailable. '}
              {message || (selection ? selection.item.properties.name : 'Select a stream or gauge to inspect it')}
            </div>
          </div>
        </div>
        {table.layout.bottomPane}
      </div>
    </div>
  )
}
