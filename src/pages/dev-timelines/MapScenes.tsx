import { useLayoutEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { GripVertical } from 'lucide-react'
import { MapEffects } from '@pgmaps/geo-toolkit/map/map-effects'
import { glowingLine, windStreaks } from '@pgmaps/geo-toolkit/map/map-effect-drawings'
import { ImageryFrameLayers, type ImageryFrameHandoffs } from '@/components/ui/imagery-timeline'
import { MapCanvasLayer, MapCircleLayer, MapFillLayer, MapLineLayer, boundsToQuad } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { sentinelScene } from '@/lib/forestry/sentinel'
import { withBase } from '@/lib/dataUrl'
import { cn } from '@/lib/utils'
import { DROUGHT_LEVELS, droughtMissing, droughtPaint } from '@/maps/drought/constants'
import { conditions, footprints, reading } from '@/pages/dev-corridor/scenario'
import { route } from '@/pages/dev-corridor/mcbride'
import type { DataKind } from './catalogue'
import type { InspectionPlace, YearOfRecords } from './data'
import { MONTHS, niceDate } from './dates'
import { HOT } from './kit'
import type { TimelineData } from './useTimelineData'
import type { Scene } from './variants/base'
import { TRAIL_DAYS } from './variants/track'
import { datesOf, type SentinelGrid } from './variants/twoDates'

export type Bounds = [west: number, south: number, east: number, north: number]
type SceneOf<K extends Scene['kind']> = Extract<Scene, { kind: K }>
type Data<K extends DataKind> = Extract<TimelineData, { kind: K }>

const PRINCE_GEORGE: Bounds = [-122.86, 53.855, -122.66, 53.985]
const GRID = { centre: [-121.23, 39.975], half: 960 }
const burnBounds = (() => {
  const [lng, lat] = GRID.centre
  const north = GRID.half / 111_195
  const east = north / Math.cos((lat * Math.PI) / 180)
  return { west: lng - east, south: lat - north, east: lng + east, north: lat + north }
})()

/** What the map frames for each kind of record. */
export const VIEWS: Record<DataKind, Bounds> = {
  year: PRINCE_GEORGE,
  months: PRINCE_GEORGE,
  imagery: [-122.7535, 53.9135, -122.7435, 53.9195],
  burn: [burnBounds.west, burnBounds.south, burnBounds.east, burnBounds.north],
  corridor: [-120.4, 53.275, -120.08, 53.4],
  drought: [-138.5, 48.4, -114.5, 59.9],
  zoning: PRINCE_GEORGE,
}

const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })
const point = (lng: number, lat: number, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lng, lat] },
  properties,
})
const inkOf = (dark: boolean) => (dark ? '#f1f5f9' : '#1e293b')
const paperOf = (dark: boolean) => (dark ? '#0f172a' : '#ffffff')

/** A name over the place the scrubber is on. It never takes the pointer from the map. */
function PlaceLabel({ lng, lat, title, detail }: { lng: number; lat: number; title: string; detail: string }) {
  return (
    <MapMarker longitude={lng} latitude={lat} anchor="bottom" offset={[0, -12]}>
      <MarkerContent className="pointer-events-none max-w-56 rounded-md border border-border bg-background/95 px-2 py-1 text-center shadow-md">
        <div className="truncate text-xs font-semibold text-foreground">{title}</div>
        <div className="truncate text-xs text-muted-foreground">{detail}</div>
      </MarkerContent>
    </MapMarker>
  )
}

interface LayerProps {
  dark: boolean
  visible: boolean
}

export function YearScene({
  record,
  scene,
  dark,
  visible,
  onPick,
}: LayerProps & { record: YearOfRecords; scene: SceneOf<'inspection'> | null; onPick: (index: number) => void }) {
  const data = useMemo(
    () =>
      collection(
        record.items.map((item, index) =>
          point(item.lng, item.lat, {
            index,
            day: item.dayOfYear,
            name: item.name,
            date: `${MONTHS[item.month]} ${item.day}, ${record.year}`,
          }),
        ),
      ),
    [record],
  )
  const index = scene?.index ?? 0
  const item = record.items[index]
  const day = item.dayOfYear
  const paint = useMemo(() => {
    const behind = ['-', day, ['get', 'day']]
    const isCurrent = ['==', ['get', 'index'], index]
    const isDay = ['==', behind, 0]
    const isTrail = ['all', ['>', behind, 0], ['<', behind, TRAIL_DAYS]]
    return {
      color: ['case', isDay, HOT[dark ? 'dark' : 'light'], inkOf(dark)],
      radius: ['case', isCurrent, 9, isDay, 6.5, isTrail, 5.5, 3.5],
      opacity: ['case', isDay, 1, isTrail, ['interpolate', ['linear'], behind, 0, 0.85, TRAIL_DAYS, 0.3], 0.16],
      strokeWidth: ['case', isDay, 1.5, isTrail, 1, 0],
    }
  }, [day, index, dark])
  return (
    <>
      <MapCircleLayer
        data={data}
        idProperty="index"
        visible={visible}
        strokeColor={paperOf(dark)}
        {...paint}
        onFeatureClick={(id) => onPick(Number(id))}
        hoverHtml={({ name, date }) => mapTooltipHtml({ title: String(name), rows: [['Inspected', String(date)]] })}
      />
      {visible && (
        <PlaceLabel
          lng={item.lng}
          lat={item.lat}
          title={item.name}
          detail={item.critical ? `${item.critical} critical` : 'No critical violations'}
        />
      )}
    </>
  )
}

export function MonthsScene({
  places,
  scene,
  dark,
  visible,
}: LayerProps & { places: InspectionPlace[]; scene: SceneOf<'months'> | null }) {
  const data = useMemo(
    () => collection(places.map(({ lng, lat, ...properties }) => point(lng, lat, properties))),
    [places],
  )
  const { from, to, season } = scene ?? { from: 0, to: 1, season: null }
  const paint = useMemo(() => {
    const count = [
      '-',
      ['at', to, ['array', 'number', ['get', 'before']]],
      ['at', from, ['array', 'number', ['get', 'before']]],
    ]
    const sameMonth = season === null ? false : ['>', ['at', season, ['array', 'number', ['get', 'season']]], 0]
    const hot = HOT[dark ? 'dark' : 'light']
    return {
      color: ['case', ['>', count, 0], hot, inkOf(dark)],
      radius: ['case', ['>', count, 0], ['+', 3, ['*', 2.6, ['sqrt', count]]], sameMonth, 4, 2.5],
      opacity: ['case', ['>', count, 0], 0.82, 0.16],
      strokeColor: ['case', ['>', count, 0], paperOf(dark), hot],
      strokeWidth: ['case', ['>', count, 0], 1, sameMonth, 1.25, 0],
    }
  }, [from, to, season, dark])
  return (
    <MapCircleLayer
      data={data}
      visible={visible}
      {...paint}
      hoverHtml={({ id }) => {
        const place = places[Number(id)]
        const count = place.before[to] - place.before[from]
        return mapTooltipHtml({ title: place.name, rows: [['Inspections in the window', String(count)]] })
      }}
    />
  )
}

export function ImageryScene({ handoffs }: { handoffs: ImageryFrameHandoffs }) {
  return <ImageryFrameLayers handoffs={handoffs} />
}

/** Burn ratio colours, burned to green. The legend reads the same stops. */
export const BURN_STOPS: [value: number, color: [number, number, number]][] = [
  [-0.4, [97, 25, 16]],
  [-0.1, [196, 84, 36]],
  [0.15, [241, 205, 122]],
  [0.4, [143, 180, 92]],
  [0.7, [24, 92, 56]],
]
function burnColor(value: number) {
  const last = BURN_STOPS.length - 1
  if (value <= BURN_STOPS[0][0]) return BURN_STOPS[0][1]
  for (let i = 0; i < last; i++) {
    const [[a, from], [b, to]] = [BURN_STOPS[i], BURN_STOPS[i + 1]]
    if (value <= b) return from.map((channel, k) => channel + ((to[k] - channel) * (value - a)) / (b - a))
  }
  return BURN_STOPS[last][1]
}

const CELL_PX = 10
function paintDate(grid: SentinelGrid, date: string) {
  const { size } = grid
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  const image = context.createImageData(size, size)
  const { read } = sentinelScene(grid, date)
  // Cells run west to east, then south to north; a canvas starts at the north.
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      const value = read(row * size + col)?.nbr
      if (value !== undefined) image.data.set([...burnColor(value), 255], ((size - 1 - row) * size + col) * 4)
    }
  context.putImageData(image, 0, 0)
  return canvas
}

/** Both dates in one picture, split at a divider you can drag. */
export function BurnScene({
  grid,
  scene,
  dark,
  visible,
}: LayerProps & { grid: SentinelGrid; scene: SceneOf<'pair'> | null }) {
  const dates = useMemo(() => datesOf(grid), [grid])
  const painted = useMemo(() => dates.map((date) => paintDate(grid, date)), [grid, dates])
  const [canvas] = useState(() => {
    const element = document.createElement('canvas')
    element.width = element.height = grid.size * CELL_PX
    return element
  })
  const { west, east, south, north } = burnBounds
  const [split, setSplit] = useState((west + east) / 2)
  const { left, right } = scene ?? { left: 0, right: dates.length - 1 }
  // Before the layer's own effect, which uploads the canvas when `revision` changes.
  useLayoutEffect(() => {
    const context = canvas.getContext('2d')!
    const wide = canvas.width
    const at = Math.round(((split - west) / (east - west)) * wide)
    context.imageSmoothingEnabled = false
    context.clearRect(0, 0, wide, wide)
    for (const [source, from, width] of [
      [painted[left], 0, at],
      [painted[right], at, wide - at],
    ] as const) {
      context.save()
      context.beginPath()
      context.rect(from, 0, width, wide)
      context.clip()
      context.drawImage(source, 0, 0, wide, wide)
      context.restore()
    }
  }, [canvas, painted, left, right, split, west, east])
  const divider = useMemo(
    () =>
      collection([
        {
          type: 'Feature',
          properties: { id: 'divider' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [split, south],
              [split, north],
            ],
          },
        },
      ]),
    [split, south, north],
  )
  const quad = useMemo(() => boundsToQuad(burnBounds), [])
  const middle = (south + north) / 2
  return (
    <>
      <MapCanvasLayer
        canvas={canvas}
        coordinates={quad}
        revision={`${left} ${right} ${split}`}
        opacity={0.9}
        resampling="nearest"
        visible={visible}
      />
      <MapLineLayer data={divider} color={paperOf(dark)} width={3} visible={visible} interactive={false} />
      {visible && (
        <>
          <MapMarker
            longitude={split}
            latitude={middle}
            draggable
            onDrag={({ lng }) => setSplit(Math.min(east, Math.max(west, lng)))}
          >
            <MarkerContent className="flex size-9 cursor-ew-resize items-center justify-center rounded-full border border-border bg-background text-foreground shadow-lg">
              <GripVertical className="size-4" aria-hidden />
            </MarkerContent>
          </MapMarker>
          {[left, right].map((date, side) => (
            <MapMarker
              key={side}
              longitude={side ? east : west}
              latitude={north}
              anchor={side ? 'bottom-right' : 'bottom-left'}
              offset={[0, -6]}
            >
              <MarkerContent
                className={cn(
                  'pointer-events-none whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold shadow',
                  !side && 'bg-foreground text-background',
                )}
                style={
                  side ? { background: HOT[dark ? 'dark' : 'light'], color: dark ? '#1c1206' : '#ffffff' } : undefined
                }
              >
                {niceDate(dates[date])}
              </MarkerContent>
            </MapMarker>
          ))}
        </>
      )}
    </>
  )
}

const ROUTE_LINE = collection([
  { type: 'Feature', properties: { id: 'line' }, geometry: { type: 'LineString', coordinates: route } },
])
export function CorridorScene({
  day,
  scene,
  dark,
  visible,
}: LayerProps & { day: Data<'corridor'>['day']; scene: SceneOf<'corridor'> | null }) {
  const step = scene?.step ?? day.now
  const hour = step / 4
  const forecast = step > day.now
  const areas = useMemo(() => footprints(hour), [hour])
  const outlines = useMemo(
    () =>
      collection(
        areas.features.map((feature) => ({
          ...feature,
          geometry: { type: 'LineString', coordinates: (feature.geometry as GeoJSON.Polygon).coordinates[0] },
        })),
      ),
    [areas],
  )
  const wind = day.wind[step]
  const effects = useMemo(
    () =>
      visible ? [glowingLine(route, inkOf(dark)), windStreaks({ bearing: 70, speed: wind, color: inkOf(dark) })] : [],
    [visible, wind, dark],
  )
  return (
    <>
      <MapLineLayer data={ROUTE_LINE} color={inkOf(dark)} width={3} visible={visible} interactive={false} />
      <MapFillLayer
        data={areas}
        fillColor={['get', 'color']}
        fillOpacity={forecast ? 0.16 : 0.45}
        lineOpacity={0}
        visible={visible}
        interactive={false}
      />
      <MapLineLayer
        data={outlines}
        color={['get', 'color']}
        width={2.5}
        visible={visible && !forecast}
        interactive={false}
      />
      <MapLineLayer
        data={outlines}
        color={['get', 'color']}
        width={2.5}
        dashArray={[1.5, 1.5]}
        visible={visible && forecast}
        interactive={false}
      />
      <MapEffects effects={effects} paused={!visible} />
      {visible &&
        conditions.map((condition) => {
          const { value, risk } = reading(condition, hour)
          return (
            <PlaceLabel
              key={condition.id}
              lng={condition.point[0]}
              lat={condition.point[1]}
              title={condition.name}
              detail={`${value} ${condition.unit}, ${risk.toLowerCase()} risk`}
            />
          )
        })}
    </>
  )
}

const BASINS = withBase('/data/drought/basins.geojson')
const DROUGHT_FILL = [
  'match',
  ['coalesce', ['feature-state', 'level'], -2],
  ...DROUGHT_LEVELS.flatMap(({ level, color }) => [level, color]),
  -1,
  droughtPaint.noLevelColor,
  droughtMissing.noReport.color,
]
export function DroughtScene({
  reports,
  scene,
  visible,
}: LayerProps & { reports: Data<'drought'>['reports']; scene: SceneOf<'drought'> | null }) {
  const report = reports[scene?.report ?? 0]
  const state = useMemo(
    () => Object.fromEntries(Object.entries(report.levels).map(([basin, level]) => [basin, { level: level ?? -1 }])),
    [report],
  )
  return (
    <MapFillLayer
      data={BASINS}
      idProperty="basinId"
      featureState={state}
      fillColor={DROUGHT_FILL}
      fillOpacity={0.75}
      lineColor={droughtPaint.lineColor}
      visible={visible}
      hoverHtml={({ basinId, basinName }) => {
        const level = report.levels[String(basinId)]
        const label =
          level === undefined
            ? droughtMissing.noReport.label
            : (DROUGHT_LEVELS[level ?? -1]?.label ?? droughtMissing.noLevel.label)
        return mapTooltipHtml({ title: String(basinName), rows: [[niceDate(report.date), label]] })
      }}
    />
  )
}

export function ZoningScene({
  exhibits,
  scene,
  dark,
  visible,
  onPick,
}: LayerProps & {
  exhibits: Data<'zoning'>['exhibits']
  scene: SceneOf<'zoning'> | null
  onPick: (stop: number) => void
}) {
  const { areas, middles, stops } = useMemo(() => {
    const dates = [...new Set(exhibits.map(({ adopted }) => adopted))].sort()
    const rows = exhibits.map((entry) => {
      const stop = dates.indexOf(entry.adopted)
      const [[west, south], [east, north]] = extentOf(entry.geometry)
      return { entry, stop, lng: (west + east) / 2, lat: (south + north) / 2 }
    })
    const properties = ({ entry, stop }: (typeof rows)[number]) => ({
      stop,
      name: entry.subject,
      zone: entry.expected,
      date: niceDate(entry.adopted),
    })
    return {
      areas: collection(
        rows.map((row) => ({ type: 'Feature', geometry: row.entry.geometry, properties: properties(row) })),
      ),
      middles: collection(rows.map((row) => point(row.lng, row.lat, properties(row)))),
      stops: dates.map((_, stop) => rows.filter((row) => row.stop === stop)),
    }
  }, [exhibits])
  const stop = scene?.stop ?? -1
  const on = !!scene?.on
  const paint = useMemo(() => {
    const isCurrent = on ? ['==', ['get', 'stop'], stop] : false
    const isPast = ['<=', ['get', 'stop'], stop]
    return {
      color: ['case', isCurrent, HOT[dark ? 'dark' : 'light'], inkOf(dark)],
      opacity: ['case', isCurrent, 1, isPast, 0.75, 0.15],
      radius: ['case', isCurrent, 9, isPast, 5.5, 4],
    }
  }, [stop, on, dark])
  const hover = ({ name, zone, date }: Record<string, unknown>) =>
    mapTooltipHtml({ title: String(name), rows: [[String(date), `Rezoned to ${String(zone)}`]] })
  return (
    <>
      <MapFillLayer
        data={areas}
        idProperty="stop"
        fillColor={paint.color}
        fillOpacity={0.35}
        lineColor={paint.color}
        lineWidth={1.5}
        lineOpacity={0.9}
        visible={visible}
        onFeatureClick={(id) => onPick(Number(id))}
        hoverHtml={hover}
      />
      <MapCircleLayer
        data={middles}
        idProperty="stop"
        visible={visible}
        strokeColor={paperOf(dark)}
        strokeWidth={1}
        {...paint}
        onFeatureClick={(id) => onPick(Number(id))}
        hoverHtml={hover}
      />
      {visible &&
        on &&
        stops[stop]?.map(({ entry, lng, lat }) => (
          <PlaceLabel
            key={`${entry.number}-${entry.expected}`}
            lng={lng}
            lat={lat}
            title={entry.subject}
            detail={`Rezoned to ${entry.expected}`}
          />
        ))}
    </>
  )
}

function extentOf(geometry: Data<'zoning'>['exhibits'][number]['geometry']) {
  const points = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flat(2)
  const [lngs, lats] = [points.map(([lng]) => lng), points.map(([, lat]) => lat)]
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ]
}

/** Frame a kind's area above the panel, which covers `covered` px of the map's foot. */
export function frameView(map: MapLibreMap, kind: DataKind, covered: number, animate: boolean) {
  const [west, south, east, north] = VIEWS[kind]
  const { clientWidth, clientHeight } = map.getContainer()
  const edge = clientWidth < 640 ? 14 : 36
  // A phone's title bar and the legend lie over the map's top.
  const top = clientWidth < 640 ? 132 : 60
  map.fitBounds(
    [
      [west, south],
      [east, north],
    ],
    {
      padding: {
        top,
        left: edge,
        right: edge,
        bottom: Math.min(covered + edge, clientHeight - top - 60),
      },
      duration: animate ? 900 : 0,
    },
  )
}
