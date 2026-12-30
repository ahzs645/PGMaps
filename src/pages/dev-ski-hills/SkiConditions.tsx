import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVisibleMapPanel } from '@pgmaps/geo-toolkit/workspace/visible-map-panels'
import { ArrowUpRight, CloudSun, Droplets, MountainSnow, Snowflake, Sun, Wind, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDismissLayer } from '@/components/ui/dismiss-layer'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapImageLayer } from '@/components/ui/map-layers'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { useFetchData } from '@/hooks/useFetchData'
import { useElementSize } from '@/hooks/useElementSize'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useMap } from '@/components/ui/map'
import { sunPosition } from '@/lib/geo/solarPosition'
import { ALERTS_REFRESH_MS } from '@/lib/weather/alerts'
import { formatTemperature, formatWind } from '@/lib/weather/forecastUnits'
import { FORECAST_HOURS, HOUR, hourIndex, snowfall, type SkiHour, type SnowPoint } from '@/lib/weather/skiConditions'
import { cn } from '@/lib/utils'
import type { WinterHill } from './winterHill'
import type { SkiHill } from './skiHill'
import { skiMaps, type SkiMapId } from './skiDestinations'
import { skiWeather } from './skiWeather'
import { SKI_TERRAIN_BELOW } from './SkiMapLayers'
import {
  conditionGrid,
  nordicGrid,
  conditionPixels,
  conditionKey,
  snowValue,
  type ConditionLayer,
  type SunWindow,
  type SnowWindow,
  type MapChoice,
} from './conditionMap'
import { cm, wind, Hourly, ModelCredit, ResortReport, SnowRanking } from './SnowPanel'
import { NordicConditions } from './NordicPanel'
import type { NordicReport } from './nordicPulse'

const LAYERS = [
  { id: 'sun', label: 'Sun', icon: Sun },
  { id: 'wind', label: 'Wind', icon: Wind },
  { id: 'powder', label: 'Powder', icon: MountainSnow },
  { id: 'snow', label: 'Snow', icon: Snowflake },
  { id: 'surface', label: 'Surface', icon: Droplets },
] as const
const TABS = [
  { value: 'map', label: 'Map' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'report', label: 'Report' },
  { value: 'rank', label: 'Compare' },
] as const
const SUN = [
  { value: 'before', label: 'Last 4 h' },
  { value: 'hour', label: 'Hour' },
  { value: 'after', label: 'Next 4 h' },
  { value: 'day', label: 'Day' },
] as const
const WINDOWS: Record<SnowWindow, string> = {
  depth: 'On the ground',
  '24': 'Past 24 hours',
  '48': 'Past 48 hours',
  '72': 'Past 72 hours',
  '168': 'Past 7 days',
  next24: 'Next 24 hours',
  next48: 'Next 48 hours',
  next72: 'Next 72 hours',
}
const warningsPage = 'https://weather.gc.ca/warnings/index_e.html?prov=bc'
const empty: SnowPoint[] = []

export function useSkiWeather(hill: SkiHill, id: SkiMapId) {
  const [checked, setChecked] = useState(() => Date.now())
  const source = useMemo(() => skiWeather(id, hill, checked), [id, hill, checked])
  const alerts = useFetchData(source.warnings.url, { transform: source.warnings.read, cache: false })
  const refresh = alerts.retry
  useEffect(() => {
    const timer = setInterval(() => {
      setChecked(Date.now())
      refresh()
    }, ALERTS_REFRESH_MS)
    return () => clearInterval(timer)
  }, [refresh])
  return { source, alerts }
}
type Weather = ReturnType<typeof useSkiWeather>

function Warnings({ alerts }: { alerts: Weather['alerts'] }) {
  return (
    <div className="space-y-1 text-xs">
      {alerts.data?.map(({ alert }) => (
        <InlineAlert key={alert.id} title={alert.name} tone="warning">
          <details>
            <summary className="cursor-pointer">{alert.area || 'Weather alert'}</summary>
            {alert.text}
            {alert.expires && (
              <div>Expires {new Date(alert.expires).toLocaleString('en-CA', { timeZone: 'America/Vancouver' })} PT</div>
            )}
          </details>
        </InlineAlert>
      ))}
      <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <a className="underline" target="_blank" rel="noreferrer" href={warningsPage}>
          Environment Canada <ArrowUpRight className="inline size-3" aria-hidden="true" />
        </a>
        {alerts.loading ? (
          'Checking alerts…'
        ) : alerts.error ? (
          <button type="button" className="underline" onClick={alerts.retry}>
            Alerts unavailable · Retry
          </button>
        ) : alerts.data?.length ? (
          'Hill centre'
        ) : (
          'No alerts at hill centre'
        )}
      </div>
    </div>
  )
}

export function SnowSummary({ weather, open, active }: { weather: Weather; open: () => void; active: boolean }) {
  const reports = weather.source.operator.reports
  const snapshot = reports[reports.length - 1]
  return (
    <div className="space-y-1.5">
      <Button className="w-full justify-between" variant="outline" aria-pressed={active} onClick={open}>
        <span className="flex items-center gap-2">
          <CloudSun className="size-4 text-info" />
          Snow & weather
        </span>
        <ArrowUpRight className="size-4" />
      </Button>
      {snapshot && (
        <p className="text-2xs text-muted-foreground">
          Resort · {snapshot.date} · Season <strong className="text-foreground">{cm(snapshot.seasonCm)}</strong>
        </p>
      )}
      {!active && <Warnings alerts={weather.alerts} />}
    </div>
  )
}

const dayLabel = new Intl.DateTimeFormat('en-CA', { weekday: 'short', timeZone: 'UTC' })
const dateLabel = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' })
function Times({
  times,
  at,
  onChange,
}: {
  times: { at: number; time: string }[]
  at: number
  onChange: (at: number) => void
}) {
  const date = (time: string) => time.slice(0, 10)
  const current = times.find((t) => t.at === at) ?? times[0]
  const day = date(current.time),
    days = [...new Set(times.map((t) => date(t.time)))]
  const hours = times.filter((t) => date(t.time) === day)
  return (
    <div className="space-y-1.5 border-t pt-2" role="group" aria-label="Seven-day forecast">
      <div className="flex justify-between gap-0.5">
        {days.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-label={d}
            aria-pressed={day === d}
            className="flex-1 rounded-md py-1.5 text-2xs font-semibold hover:bg-accent aria-pressed:bg-info aria-pressed:text-background"
            onClick={() => {
              const options = times.filter((t) => date(t.time) === d)
              const h = current.time.slice(11)
              onChange((options.find((t) => t.time.slice(11) >= h) ?? options[options.length - 1]).at)
            }}
          >
            {i === 0 ? 'Today' : dayLabel.format(Date.parse(d + 'T12:00Z'))}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="outline" onClick={() => onChange(times[0].at)}>
          Now
        </Button>
        <input
          type="range"
          className="min-w-0 flex-1 cursor-pointer accent-info"
          min={0}
          max={hours.length - 1}
          aria-label="Forecast hour"
          aria-valuetext={current.time + ' PT'}
          value={hours.indexOf(current)}
          onChange={(e) => onChange(hours[Number(e.target.value)].at)}
        />
        <span className="font-semibold tabular-nums">
          {dateLabel.format(Date.parse(day + 'T12:00Z'))} · {current.time.slice(11)} PT
        </span>
      </div>
    </div>
  )
}

function Details({
  choice,
  point,
  index,
  hour,
}: {
  choice: MapChoice
  point?: SnowPoint
  index: number
  hour?: SkiHour
}) {
  const { layer } = choice
  const note =
    layer === 'sun'
      ? 'Terrain shadows only. Trees and clouds are excluded.'
      : layer === 'wind'
        ? wind(hour) + ' · Gusts ' + (formatWind(hour?.gust) || '—') + ' · Exposure by slope direction'
        : layer === 'powder'
          ? '24 h snow ' + cm(point ? snowfall(point, index, 24) : null) + ' · ' + wind(hour)
          : layer === 'snow'
            ? 'Reference point ' +
              cm(point ? snowValue(point, index, choice.snow) : null) +
              ' · Nearest model sample, cm'
            : 'Estimated from slope temperature and sun. Grooming and ice are unknown.'
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-x-3 gap-y-1 font-medium">
        {conditionKey(choice).map(([color, label]) => (
          <span className="inline-flex items-center gap-1" key={label}>
            <span className="size-3 rounded-sm border border-foreground/30" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
      </div>
      <p className="text-2xs text-muted-foreground">{note}</p>
      {layer === 'powder' && (
        <p className="text-2xs">
          Potential wind loading only. Check closures and the{' '}
          <a className="underline" href="https://avalanche.ca/map" target="_blank" rel="noreferrer">
            avalanche forecast <ArrowUpRight className="inline size-3" aria-hidden="true" />
          </a>
          .
        </p>
      )}
    </div>
  )
}

/** The weather card sits above the sheet. Reserve both together when the card
 * spans most of the map. The framing hook still honours a pan made by hand. */
function useConditionsPanel() {
  const { map } = useMap()
  const panel = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(panel)
  const container = map?.getContainer()
  const size = useElementSize(container)
  useVisibleMapPanel(panel)
  useLayoutEffect(() => {
    const card = panel.current
    if (!container || !card) return
    const covered = container.getBoundingClientRect().bottom - card.getBoundingClientRect().top
    card.dataset.mapTargetVisibleHeight = String(Math.max(0, covered))
    return () => {
      delete card.dataset.mapTargetVisibleHeight
    }
  }, [container, height, size])
  return panel
}

export function SkiConditions({
  hill,
  nordicReport,
  id,
  winter,
  error,
  retry,
  weather,
  close,
  select,
  dark,
}: {
  hill: SkiHill
  nordicReport?: NordicReport | null
  id: SkiMapId
  winter: WinterHill | null
  error: string | null
  retry: () => void
  weather: Weather
  close: () => void
  select: (id: SkiMapId) => void
  dark: boolean
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('map')
  const [layer, setLayer] = useState<ConditionLayer>('sun')
  const [sun, setSun] = useState<SunWindow>('hour')
  const [snow, setSnow] = useState<SnowWindow>('depth')
  const [instant, setInstant] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const panel = useConditionsPanel()
  const mobile = useIsMobile()
  useDismissLayer({ open: true, layer: panel, outside: false, onDismiss: close })
  const { source, alerts } = weather
  const forecast = useFetchData(source.forecast.url, { transform: source.forecast.read, cache: false })
  const refresh = forecast.retry
  const [previous, setPrevious] = useState(forecast.data)
  if (forecast.data && previous !== forecast.data) setPrevious(forecast.data)
  useEffect(() => {
    const handle = setTimeout(
      () => {
        setNow(Date.now())
        refresh()
      },
      HOUR - (now % HOUR),
    )
    return () => clearTimeout(handle)
  }, [now, refresh])
  const centre = skiMaps[id].forecastPoint
  const points = forecast.data ?? (forecast.loading ? previous : null) ?? empty
  const point = points[0]
  const first = point ? hourIndex(point, now) : -1
  const start = Math.floor(now / HOUR) * HOUR
  // Keep the terrain sun clock independent of the weather provider.
  const times = useMemo(() => {
    if (point && first >= 0) return point.hours.slice(first, first + FORECAST_HOURS)
    const clock = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Vancouver',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    return Array.from({ length: FORECAST_HOURS }, (_, i) => {
      const at = start + i * HOUR
      return { at, time: clock.format(at).replace(' ', 'T') }
    })
  }, [point, first, start])
  const nowDark = sunPosition(now, { lng: centre[0], lat: centre[1] }).elevationDegrees <= 0
  const fixedSnowWindow = tab === 'map' && layer === 'snow'
  const picked = fixedSnowWindow
    ? times[0]
    : (times.find((t) => t.at === instant) ??
      (instant === null && nowDark ? times.find((t) => t.time.endsWith('T12:00')) : null) ??
      times[0])
  const localHour = Number(picked.time.slice(11, 13))
  const index = point ? hourIndex(point, picked.at) : -1
  const hour = point?.hours[index]
  const choice = useMemo(() => ({ layer, at: picked.at, sun, snow }), [layer, picked.at, sun, snow])
  const grid = useMemo(() => {
    if (hill.nordic) return nordicGrid(hill, centre)
    if (!winter) return null
    const { terrain, projection } = winter.hill
    return conditionGrid(
      {
        width: terrain.localWidth,
        height: terrain.localHeight,
        elevation: (x, z) => terrain.elevationAt(x, z),
        xy: winter.pointAt,
        location: (x, z) => {
          const { lon, lat } = projection.toLngLat(x, z)
          return [lon, lat]
        },
      },
      hill.boundary.map(([x, y]) => [x, y]),
      centre,
    )
  }, [winter, hill, centre])
  const picture = useMemo(() => {
    if (!grid) return null
    const { pixels, painted } = conditionPixels(grid, points, choice, localHour)
    return { image: new ImageData(pixels, grid.cols, grid.rows), painted }
  }, [grid, points, choice, localHour])
  const available = point && first >= 0
  const hasWeather = available && index >= 0
  const onMap = tab === 'map'
  const terrainCredit = hill.nordic
    ? 'Mapterhorn'
    : winter?.hill.meta.attribution?.some((a) => a.id === 'lidarbc')
      ? 'LiDARBC'
      : 'NRCan'
  const today = times[0].time.slice(0, 10)
  return (
    <>
      {picture && grid && (
        <MapImageLayer
          id="ski-conditions"
          image={picture.image}
          coordinates={grid.corners}
          beforeId={SKI_TERRAIN_BELOW}
          opacity={dark ? 0.66 : 0.74}
          resampling="nearest"
          visible={onMap && picture.painted > 0}
          attribution={
            'Terrain · ' + terrainCredit + ' · <a href="https://open-meteo.com/">ECCC GEM via Open-Meteo</a>'
          }
        />
      )}
      <MapFloatingPanel
        position="bottom-left"
        reserveLegendSpace={false}
        className={cn(
          'pointer-events-none right-3 top-[calc(var(--map-mobile-toolbar-height,0px)_+_4rem)] flex items-end',
          !mobile && 'pl-7',
        )}
      >
        <div
          ref={panel}
          role="region"
          data-floating-layer
          aria-label="Mountain conditions"
          data-testid="ski-conditions"
          className={cn(
            'pointer-events-auto flex w-full max-w-[26rem] flex-col rounded-xl border border-border bg-background/95 p-2.5 text-xs text-foreground shadow-lg backdrop-blur-md',
            mobile && onMap ? 'max-h-[min(100%,43dvh)]' : 'max-h-full',
          )}
        >
          <div className="mb-2 flex shrink-0 items-center gap-1">
            <SegmentedControl
              size="sm"
              label="Conditions view"
              options={TABS}
              value={tab}
              onChange={setTab}
              className="min-w-0 flex-1"
            />
            <Button variant="ghost" size="icon-sm" aria-label="Close conditions" onClick={close}>
              <X className="size-4" />
            </Button>
          </div>
          <div key={tab} className="-m-1 min-h-0 space-y-2 overflow-y-auto overscroll-contain p-1">
            {!!alerts.data?.length && <Warnings alerts={alerts} />}
            {onMap && (
              <>
                <div className="grid grid-cols-5 gap-1" role="group" aria-label="Condition layer">
                  {LAYERS.map(({ id: key, label, icon: Icon }) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={layer === key}
                      onClick={() => setLayer(key)}
                      className={cn(
                        'flex min-h-9 flex-col items-center justify-center gap-1 rounded-md border py-1.5 text-2xs font-semibold',
                        layer === key
                          ? 'border-info bg-info-surface text-info-foreground'
                          : 'border-border hover:bg-accent',
                      )}
                    >
                      <Icon className="size-4 [@media(max-height:750px)]:hidden" aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
                {layer === 'sun' && (
                  <SegmentedControl size="sm" label="Sun exposure" options={SUN} value={sun} onChange={setSun} />
                )}
                {layer === 'snow' && (
                  <StyledSelect
                    aria-label="Snow period"
                    value={snow}
                    onChange={(e) => setSnow(e.target.value as SnowWindow)}
                  >
                    {Object.entries(WINDOWS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </StyledSelect>
                )}
                {error ? (
                  <Button variant="outline" size="sm" onClick={retry}>
                    Retry hill terrain
                  </Button>
                ) : !grid ? (
                  <p role="status">Preparing terrain…</p>
                ) : picture?.painted ? (
                  <Details choice={choice} point={point} index={index} hour={hour} />
                ) : hasWeather ? (
                  <p>No estimate for this time or snow cover.</p>
                ) : null}
              </>
            )}
            {tab === 'report' && <ResortReport id={id} point={point} index={first} />}
            {tab === 'report' && nordicReport && <NordicConditions report={nordicReport} />}
            {tab === 'rank' && <SnowRanking today={today} now={now} select={select} />}
            {tab === 'hourly' && available && (
              <Hourly
                hours={point.hours
                  .slice(first, first + FORECAST_HOURS)
                  .filter((h) => h.time.slice(0, 10) === picked.time.slice(0, 10))}
                at={picked.at}
                choose={setInstant}
              />
            )}
            {fixedSnowWindow && <p>Model reference time · {times[0].time.replace('T', ' ')} PT</p>}
            {((onMap && !fixedSnowWindow) || tab === 'hourly') && (
              <>
                <Times times={times} at={picked.at} onChange={setInstant} />
                {hasWeather && (
                  <div className="flex flex-wrap items-center justify-between gap-1 font-medium tabular-nums">
                    <span>{formatTemperature(hour.temperature) || '—'}</span>
                    <span>{cm(hour.snow)} / h</span>
                    <span>{wind(hour)}</span>
                    {point.elevation !== null && (
                      <span className="text-muted-foreground">{Math.round(point.elevation)} m</span>
                    )}
                  </div>
                )}
              </>
            )}
            {tab !== 'rank' &&
              !available &&
              (forecast.loading ? (
                <p role="status">Loading the hourly forecast…</p>
              ) : (
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    setNow(Date.now())
                    refresh()
                  }}
                >
                  Weather unavailable · Retry
                </button>
              ))}
            <div className="text-2xs text-muted-foreground">
              <ModelCredit />
            </div>
            {!alerts.data?.length && <Warnings alerts={alerts} />}
          </div>
        </div>
      </MapFloatingPanel>
    </>
  )
}
