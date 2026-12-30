import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Download, Flag, MapPin } from 'lucide-react'
import type { MapMouseEvent } from 'maplibre-gl'
import { csvRows } from '@pgmaps/geo-toolkit/export/csv'
import { Button } from '@/components/ui/button'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardPanel,
  DashboardWorkspace,
  TabbedDashboard,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { CheckboxField, NumberField } from '@/components/ui/form-field'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapPaneLegend } from '@/components/ui/map-key'
import { MapCircleLayer, MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { InlineAlert } from '@/components/ui/map-panels'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import { downloadText } from '@/lib/download'
import type { Reach } from '@/lib/goldflow/network'
import { lonLatFrom } from '@/lib/goldflow/study'
import { networkRows, type TracedCreek, type TraceOptions } from '@/lib/goldflow/terrain'
import { SectionPlot } from '../../../vendor/graph-kit/src/react/SectionPlot'
import { AXIS_INK, digits, pointFeatures, roundTicks } from './look'
import type { TerrainSession } from './terrainFiles'
import { DRAW, DRAW_COLUMNS } from './workspaces'

const CREEK = '#c026d3'
const STREAM = '#2563eb'
/** How far above the creek's low line widths are read, metres: goldflow's documents use the same. */
const RISE_M = 0.35
type Place = 'head' | 'mouth'
type Corners = [[number, number], [number, number], [number, number], [number, number]]

function Fit({ corners }: { corners: Corners }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const [lons, lats] = [corners.map(([lon]) => lon), corners.map(([, lat]) => lat)]
    map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], {
      padding: 16,
      animate: false,
    })
  }, [map, isLoaded, corners])
  return null
}

/** While a place is being chosen, the next click on the map gives it. */
function Clicks({ on, onClick }: { on: boolean; onClick: (lon: number, lat: number) => void }) {
  const { map } = useMap()
  const latest = useRef(onClick)
  useEffect(() => {
    latest.current = onClick
  })
  useEffect(() => {
    if (!map || !on) return
    const canvas = map.getCanvas()
    const cursor = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    const click = ({ lngLat }: MapMouseEvent) => latest.current(lngLat.lng, lngLat.lat)
    map.on('click', click)
    return () => {
      map.off('click', click)
      canvas.style.cursor = cursor
    }
  }, [map, on])
  return null
}

/** Draws a creek from bare ground, for the rest of the page to run. */
export function DrawCreek({
  session,
  options,
  onOptions,
  onUse,
  busy,
  problem,
  aside,
}: {
  session: TerrainSession
  options: TraceOptions
  onOptions: (options: TraceOptions) => void
  onUse: (reaches: Reach[]) => void
  /** The creek is being opened. */
  busy: boolean
  problem: string | null
  aside: ReactNode
}) {
  const layout = useDashboardLayout(DRAW)
  const [traced, setTraced] = useState<{ of: TraceOptions; creek: TracedCreek } | null>(null)
  const [failed, setFailed] = useState<{ of: TraceOptions; reason: string } | null>(null)
  const [placing, setPlacing] = useState<Place | null>(null)
  useEffect(() => {
    let current = true
    session.trace(options).then(
      (creek) => current && setTraced({ of: options, creek }),
      (error: unknown) =>
        current &&
        setFailed({ of: options, reason: error instanceof Error ? error.message : 'No creek could be drawn.' }),
    )
    return () => {
      current = false
    }
  }, [session, options])
  const reason = failed?.of === options ? failed.reason : null
  // The last creek stays on the map until the next is ready, but only a creek of these settings can be used.
  const creek = reason ? null : (traced?.creek ?? null)
  const ready = traced?.of === options
  const set = (more: Partial<TraceOptions>) => onOptions({ ...options, ...more })
  const { ground, picture, label } = session
  const place = useMemo(() => lonLatFrom(ground.epsg === null ? null : `EPSG:${ground.epsg}`), [ground])
  const image = useMemo(() => new ImageData(picture.rgba, picture.width, picture.height), [picture])
  const corners = useMemo<Corners>(() => {
    const { west, north, east, south } = picture
    const { toLonLat } = place
    return [toLonLat(west, north), toLonLat(east, north), toLonLat(east, south), toLonLat(west, south)]
  }, [picture, place])
  const line = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (creek?.reaches ?? []).map(({ x0, y0, x1, y1 }, id) => ({
        type: 'Feature',
        properties: { id },
        geometry: { type: 'LineString', coordinates: [place.toLonLat(x0, y0), place.toLonLat(x1, y1)] },
      })),
    }),
    [creek, place],
  )
  const ends = useMemo(() => {
    const [first, last] = [creek?.reaches[0], creek?.reaches.at(-1)]
    return pointFeatures(
      first && last
        ? [
            { place: place.toLonLat(first.x0, first.y0), properties: { id: 'Top', fill: '#ffffff' } },
            { place: place.toLonLat(last.x1, last.y1), properties: { id: 'Mouth', fill: CREEK } },
          ]
        : [],
    )
  }, [creek, place])
  const length = creek?.reaches.reduce((sum, reach) => sum + reach.length, 0) ?? 0
  const fall = creek ? creek.reaches[0].z0! - creek.reaches.at(-1)!.z1! : 0
  const widths = creek?.reaches.map(({ width }) => width) ?? []
  const button = (which: Place, icon: ReactNode, text: string) => (
    <Button
      size="sm"
      variant={placing === which ? 'default' : 'outline'}
      aria-pressed={placing === which}
      onClick={() => setPlacing(placing === which ? null : which)}
    >
      {icon}
      {text}
    </Button>
  )
  return (
    <TabbedDashboard
      title="Creek gold model"
      tabs={<p className="px-1.5 text-sm font-semibold">Draw a creek from terrain</p>}
      aside={aside}
    >
      <DashboardPanel role="region" aria-label="Draw a creek from terrain">
        <DashboardActions width={480}>
          <Button
            size="sm"
            variant="outline"
            disabled={!creek || !ready}
            onClick={() =>
              creek && downloadText(csvRows(networkRows(creek.reaches), { quote: 'needed' }), 'network.csv', 'text/csv')
            }
          >
            <Download className="mr-1.5 size-4" aria-hidden />
            Save network.csv
          </Button>
          <Button size="sm" disabled={!creek || !ready || busy} onClick={() => creek && onUse(creek.reaches)}>
            Use this creek
          </Button>
          <DashboardLayoutPicker config={DRAW} layout={layout} label="Drawing layout" />
        </DashboardActions>
        {(problem ?? reason) && <InlineAlert tone="error">{problem ?? reason}</InlineAlert>}
        <DashboardWorkspace
          columns={DRAW_COLUMNS}
          layout={layout}
          contents={{
            settings: (
              <TilePane
                title="The creek to draw"
                className="p-2"
                help="The creek follows the ground downhill, cell by cell. Hollows are filled to find the way out of them. It is a reading of the ground’s shape: a culvert, a bridge or a tailings pile can send it the wrong way, so look at it over the map before using it."
              >
                {() => (
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-1">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {button('head', <Flag className="mr-1.5 size-4" aria-hidden />, 'Choose its top')}
                        {button('mouth', <MapPin className="mr-1.5 size-4" aria-hidden />, 'Choose its mouth')}
                        {(options.head ?? options.mouth) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              set({ head: null, mouth: null })
                              setPlacing(null)
                            }}
                          >
                            Clear both
                          </Button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground" aria-live="polite">
                        {placing
                          ? `Click the map where the creek ${placing === 'head' ? 'starts' : 'ends'}. The nearest stream within 30 m is taken.`
                          : options.head
                            ? 'Runs downhill from the top you chose.'
                            : 'Takes the biggest stream. For a river that comes in over the edge, choose its top: the ground it drains outside is not counted here.'}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                      {!options.head && (
                        <NumberField
                          label="Starts where (ha) drain to it"
                          min={0.1}
                          max={100000}
                          step={0.5}
                          value={options.startHa}
                          updateOn="commit"
                          onValueChange={(startHa) => set({ startHa })}
                        />
                      )}
                      <NumberField
                        label="Length of a reach (m)"
                        min={5}
                        max={500}
                        value={options.step}
                        updateOn="commit"
                        onValueChange={(step) => set({ step })}
                      />
                      <NumberField
                        label={options.rise === null ? 'Width (m)' : 'Width where not read (m)'}
                        min={0.5}
                        max={200}
                        step={0.5}
                        value={options.width}
                        updateOn="commit"
                        onValueChange={(width) => set({ width })}
                      />
                      <NumberField
                        label="Roughness (Manning’s n)"
                        min={0.01}
                        max={0.2}
                        step={0.005}
                        value={options.manning}
                        updateOn="commit"
                        onValueChange={(manning) => set({ manning })}
                      />
                    </div>
                    <CheckboxField
                      label="Read widths from the ground"
                      checked={options.rise !== null}
                      onCheckedChange={(on) => set({ rise: on ? RISE_M : null })}
                      description={`How wide the ground is ${RISE_M} m above the creek’s lowest line.`}
                    />
                    {creek && (
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-t pt-3 text-xs tabular-nums">
                        {[
                          ['Length', `${digits(length)} m in ${digits(creek.reaches.length)} reaches`],
                          ['Falls', `${digits(fall, 1)} m`],
                          [
                            'Width',
                            options.rise === null
                              ? `${digits(options.width, 1)} m`
                              : `${digits(Math.min(...widths), 1)} to ${digits(Math.max(...widths), 1)} m`,
                          ],
                          ['Drains to its top', `${digits(creek.topHa, 1)} ha here`],
                          ['Drains to its mouth', `${digits(creek.mouthHa, 1)} ha here`],
                          ['Reaches levelled', digits(creek.levelled)],
                        ].map(([name, value]) => (
                          <div key={name} className="contents">
                            <dt className="text-muted-foreground">{name}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {!!creek?.levelled && (
                      <p className="text-xs text-muted-foreground">
                        On the reaches levelled the ground rises downstream, as at a bridge, so they are given a very
                        gentle fall.
                      </p>
                    )}
                  </div>
                )}
              </TilePane>
            ),
            map: (
              <TilePane title="Terrain" className="p-2" aside={label} loading={!ready && !reason}>
                {() => (
                  <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border">
                    <Map
                      center={corners[0]}
                      zoom={13}
                      styles={basemapStyles(place.located ? 'map' : 'none')}
                      essentials={place.located}
                      controls={<MapControls position="top-right" showZoom showCompass={false} />}
                    >
                      <Fit corners={corners} />
                      <MapScaleBar position="bottom-left" />
                      <Clicks
                        on={placing !== null}
                        onClick={(lon, lat) => {
                          set({ [placing!]: place.fromLonLat(lon, lat) })
                          setPlacing(null)
                        }}
                      />
                      <MapImageLayer id="terrain" image={image} coordinates={corners} opacity={0.9} layerOrder={1} />
                      <MapLineLayer data={line} color={CREEK} width={4} layerOrder={2} />
                      <MapCircleLayer
                        data={ends}
                        color={['get', 'fill']}
                        strokeColor={CREEK}
                        strokeWidth={2.5}
                        radius={6}
                        layerOrder={3}
                        hoverHtml={({ id }) => mapTooltipHtml({ title: String(id), rows: [] })}
                      />
                      <MapPaneLegend
                        legend={{
                          title: 'Terrain',
                          items: [
                            { label: 'The creek drawn', color: CREEK, shape: 'line' },
                            { label: 'Where 1 ha or more drains', color: STREAM, shape: 'line' },
                          ],
                        }}
                      />
                    </Map>
                  </div>
                )}
              </TilePane>
            ),
            profile: <Profile reaches={creek?.reaches ?? []} length={length} />,
          }}
        />
      </DashboardPanel>
    </TabbedDashboard>
  )
}

function Profile({ reaches, length }: { reaches: readonly Reach[]; length: number }) {
  const box = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(box)
  const points = useMemo(() => {
    let along = 0
    return reaches.length
      ? [{ x: 0, y: reaches[0].z0! }, ...reaches.map((reach) => ({ x: (along += reach.length), y: reach.z1! }))]
      : []
  }, [reaches])
  const [top, bottom] = [points[0]?.y ?? 1, points.at(-1)?.y ?? 0]
  const room = (top - bottom || 1) * 0.08
  const [low, high] = [bottom - room, top + room]
  const describe = (stop: number | null) => {
    if (stop === null) return `The creek’s level over ${digits(length)} m`
    const at = points.findIndex(({ x }) => x === stop)
    const slope = reaches[Math.min(at, reaches.length - 1)]?.slope ?? 0
    return `${digits(stop)} m along: ${digits(points[at]?.y ?? 0, 1)} m, falling ${digits(slope * 100, 2)} m in 100`
  }
  return (
    <TilePane title="Levels along it" className="p-2" aside="from its top to its mouth">
      {() => (
        <div ref={box} className="min-h-0 flex-1">
          {points.length > 1 && (
            <SectionPlot
              label="The creek’s level from its top to its mouth"
              layers={[
                { kind: 'area', points, color: '#78716c', opacity: 0.25 },
                { kind: 'line', points, color: CREEK, size: 1.75 },
              ]}
              x={[0, length]}
              y={[low, high]}
              height={Math.max(120, height)}
              inset={{ left: 48, bottom: 34, top: 10, right: 12 }}
              ink={AXIS_INK}
              xAxis={(frame) => ({
                title: 'Metres along the creek',
                ticks: roundTicks(0, length, (frame.right - frame.left) / 90).map((value) => ({
                  value,
                  label: digits(value),
                })),
              })}
              yAxis={(frame) => ({
                grid: true,
                ticks: roundTicks(low, high, (frame.bottom - frame.top) / 36).map((value) => ({
                  value,
                  label: digits(value, 1),
                })),
              })}
              stops={points.map(({ x }) => x)}
              describe={describe}
              tip={describe}
              tipClassName="rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
            />
          )}
        </div>
      )}
    </TilePane>
  )
}
