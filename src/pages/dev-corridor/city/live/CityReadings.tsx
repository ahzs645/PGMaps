import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Activity, ArrowUpRight, FileCheck2, Flame, RefreshCw, Thermometer, Wind } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { formatCurrency, formatNumber } from '@/lib/format'
import { PERMIT_DAYS } from '@/lib/feeds/cityPermits'
import { useOnline } from '@/lib/offline/useOnline'
import { useRead } from '@/lib/state/web/hooks'
import { CITY_PAGE_CREDIT } from '@/lib/weather/cityForecasts'
import { POINT_FORECAST_CREDIT } from '@/lib/weather/pointForecast'
import { aqhiCategory, aqhiLabel } from '@/lib/airQuality/aqhi'
import { cityReadingAtom, cityReadingTime, modelWeatherAtom, noModelWeather } from '../state/liveReadings'
import { pgDay, pgTimeFormatter } from '@/lib/pgTime'
import { FIRE_KM, OBSERVATION_MAX_AGE, QUAKE_DAYS, QUAKE_KM, type Reading, type ReadingId } from './readings'
import './readings.css'

const BC_LICENCE = 'Contains information licensed under the Open Government Licence – British Columbia.'
const rows = {
  weather: {
    title: 'Temperature',
    icon: Thermometer,
    link: 'https://www.env.gov.bc.ca/epd/bcairquality/readings/map_stations.html',
    source: 'B.C. Air Monitoring',
    licence: BC_LICENCE,
  },
  air: {
    title: 'Air quality',
    icon: Wind,
    link: 'https://www.env.gov.bc.ca/epd/bcairquality/data/aqhi.html?id=AQHI-PRINCE_GEORGE',
    source: 'B.C. Air Monitoring',
    licence: BC_LICENCE,
  },
  permits: {
    title: 'Permits issued',
    icon: FileCheck2,
    link: 'https://www.arcgis.com/home/item.html?id=049db296451a4ec29d3de58858de871a',
    source: 'City of Prince George',
    licence: 'Contains information licensed under the Open Government License – City of Prince George.',
  },
  fires: {
    title: 'Active fires',
    icon: Flame,
    link: 'https://wildfiresituation.nrs.gov.bc.ca/map',
    source: 'BC Wildfire Service',
    licence: BC_LICENCE,
  },
  quakes: {
    title: 'Earthquakes',
    icon: Activity,
    link: 'https://earthquake.usgs.gov/fdsnws/event/1/',
    source: 'USGS earthquake catalogue',
    licence: '',
  },
} as const

const timestamp = pgTimeFormatter({
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const clock = pgTimeFormatter({
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const fullDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', dateStyle: 'medium' })
const date = (day: string, today: string) =>
  (day.slice(0, 4) === today.slice(0, 4) ? calendar : fullDate).format(Date.parse(day))

function describe(item: Reading, today: string) {
  const time = (at: number) => (pgDay(at) === today ? clock(at) : timestamp(at))
  switch (item.kind) {
    case 'weather': {
      const wind = item.wind === null ? '' : ` · Wind ${formatNumber(item.wind)} km/h`
      return {
        value: `${formatNumber(item.temperature, { maximumFractionDigits: 1 })} °C`,
        brief: `Observed ${time(item.at)}${wind}`,
        note: `${item.place} · ${timestamp(item.at)}.`,
      }
    }
    case 'air':
      return {
        value: `AQHI ${aqhiLabel(item.index)}`,
        brief: `${aqhiCategory(item.index)?.label} risk · ${time(item.at)}`,
        note: `Prince George Air Quality Health Index observed ${timestamp(item.at)}.`,
      }
    case 'permits': {
      const values = item.priced
        ? ` ${formatNumber(item.priced)} reported a combined value of ${formatCurrency(item.total)}.`
        : ''
      return {
        value: formatNumber(item.count),
        brief: `Citywide · ${PERMIT_DAYS} days${item.latest ? ` · Last ${date(item.latest, today)}` : ''}`,
        note: `Distinct City permit files issued ${fullDate.format(Date.parse(item.start))} – ${fullDate.format(Date.parse(item.end))}.${values} Issuance does not imply completion.`,
      }
    }
    case 'fires':
      return {
        value: formatNumber(item.nearby),
        brief: `Within ${FIRE_KM} km · ${formatNumber(item.province)} in B.C.`,
        note: `Incident locations around downtown, including fires under control.${
          item.priorYears
            ? ` B.C. total includes ${formatNumber(item.priorYears)} still listed as active from earlier years.`
            : ''
        } Check BC Wildfire Service for alerts.`,
      }
    case 'quakes':
      return {
        value: formatNumber(item.count),
        brief: `${QUAKE_KM} km · ${QUAKE_DAYS} days${item.largest === null ? '' : ` · Max M${item.largest.toFixed(1)}`}`,
        note: `Within ${QUAKE_KM} km of downtown from ${timestamp(item.start)} to ${timestamp(item.end)}.`,
      }
  }
}

function LargestEarthquake({ item }: { item: Extract<Reading, { kind: 'quakes' }> }) {
  const event = item.largestEvent
  if (!event || item.largest === null) return item.count ? <span>No magnitudes reported.</span> : null
  return (
    <span>
      <strong>Largest reported · M{item.largest.toFixed(1)}</strong>
      {event.place && ' · ' + event.place}
      <br />
      Occurred <time dateTime={new Date(event.at).toISOString()}>{timestamp(event.at)}</time>.
      {event.url && (
        <>
          {' '}
          <a href={event.url} target="_blank" rel="noreferrer">
            USGS event details <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        </>
      )}
    </span>
  )
}

function Credit({ id, item }: { id: ReadingId; item?: Reading }) {
  const eccc = item?.kind === 'weather' && item.via === 'eccc'
  const { source, link, licence } = eccc
    ? { source: 'Environment Canada', link: 'https://weather.gc.ca/', licence: CITY_PAGE_CREDIT }
    : rows[id]
  return (
    <span>
      <a href={link} target="_blank" rel="noreferrer">
        {source} <ArrowUpRight size={12} aria-hidden="true" />
      </a>
      {licence && <span className="city-readings-licence">{licence}</span>}
    </span>
  )
}

/** Offered when no recent observation is available. Open-Meteo is asked only on this click. */
function ModelEstimate() {
  const [asked, setAsked] = useState(false)
  const { data, error, loading, retry } = useRead(asked ? modelWeatherAtom('downtown') : noModelWeather)
  // A read nobody asked for also reads as loading.
  const waiting = asked && loading
  if (!data)
    return (
      <span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          touchSize="sm"
          disabled={waiting}
          onClick={() => (error ? retry() : setAsked(true))}
        >
          {waiting ? 'Asking Open-Meteo…' : 'Get a model estimate'}
        </Button>
        {error && !waiting && ' Open-Meteo could not supply one.'}
      </span>
    )
  return (
    <span>
      <strong>Model estimate · {formatNumber(data.temperature, { maximumFractionDigits: 1 })} °C</strong>
      {data.wind !== null && ` · Wind ${formatNumber(data.wind)} km/h`} · {timestamp(data.at)}. Not an observation.{' '}
      <a href={POINT_FORECAST_CREDIT.url} target="_blank" rel="noreferrer">
        {POINT_FORECAST_CREDIT.label} <ArrowUpRight size={12} aria-hidden="true" />
      </a>{' '}
      ·{' '}
      <a href={POINT_FORECAST_CREDIT.licenceUrl} target="_blank" rel="noreferrer">
        {POINT_FORECAST_CREDIT.licence}
      </a>
    </span>
  )
}

function ReadingRow({
  id,
  online,
  now,
  children,
}: {
  id: ReadingId
  online: boolean
  now?: number
  children?: ReactNode
}) {
  const { data, error, loading, retry } = useRead(cityReadingAtom(id))
  const { title, icon: Icon } = rows[id]
  const minutes = id === 'permits' ? 60 : 15
  const period = minutes * 60_000
  const item = data?.reading
  const current = Math.max(now ?? 0, data?.checked ?? 0)
  const today = useMemo(() => pgDay(current), [current])
  const text = useMemo(() => item && describe(item, today), [item, today])
  const partial = item && 'partial' in item && item.partial
  const old = item && 'at' in item && current - item.at > OBSERVATION_MAX_AGE
  const responseTime = item?.kind === 'quakes' ? item.generated : null
  const oldResponse = responseTime !== null && current - responseTime > OBSERVATION_MAX_AGE
  // An unchanged ArcGIS layer can still be current. Show its date separately from
  // the browser's successful check and the last permit or fire in the records.
  const earlierEdit =
    item &&
    'modified' in item &&
    item.modified !== null &&
    responseTime === null &&
    current - item.modified > 86_400_000
      ? fullDate.format(Date.parse(pgDay(item.modified)))
      : null
  const previousWindow = item?.kind === 'permits' && item.end < today
  const overdue = data && current - data.checked > period + 60_000
  const stale = old || oldResponse || previousWindow || overdue
  const warning =
    (!online && 'Offline') ||
    (error && (data ? 'Last check failed' : 'Unavailable')) ||
    (partial && 'Partial count') ||
    (stale && 'Stale')
  useEffect(() => {
    // A suspended tab can miss even its deferred callback. Also roll the 90-day
    // window at local midnight, without waiting for the next hourly request.
    if ((overdue || previousWindow) && online && !document.hidden && !loading && !error) retry()
  }, [overdue, previousWindow, online, loading, error, retry])
  useEffect(() => {
    if (loading) return
    // When hidden, defer a due request until the user returns. Avoid a burst of missed checks.
    let deferred = false
    const check = () => {
      deferred = document.hidden || !navigator.onLine
      if (!deferred) retry()
    }
    const resume = () => {
      if (deferred) check()
    }
    const timer = window.setInterval(check, period)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [loading, period, retry])

  return (
    <CollapsibleSection
      className="city-readings-row border-b-0 bg-transparent"
      contentClassName="city-readings-info"
      toggleProps={{ 'data-city-feed': id, 'aria-busy': loading }}
      label={
        <span className="city-readings-line">
          <Icon aria-hidden="true" size={15} strokeWidth={1.7} />
          <span>{title}</span>
          <strong>
            {partial && '≥ '}
            {text?.value ?? '–'}
          </strong>
          <span className="city-readings-brief">
            {warning && <span className="city-readings-warning">{warning}</span>}
            {loading && online && 'Checking… '}
            {text?.brief}
            {earlierEdit && ' · Response last modified ' + earlierEdit}
          </span>
        </span>
      }
      actions={
        (error || partial || stale) &&
        online &&
        !loading && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            touchSize="sm"
            onClick={retry}
            aria-label={`Retry ${title.toLowerCase()}`}
            title="Retry"
          >
            <RefreshCw aria-hidden="true" size={13} />
          </Button>
        )
      }
    >
      {item?.kind === 'quakes' && <LargestEarthquake item={item} />}
      {text && <span>{text.note}</span>}
      {old && <span>The reading is over three hours old.</span>}
      {oldResponse && <span>The catalogue response is over three hours old.</span>}
      {previousWindow && <span>The permit window ends before today.</span>}
      {partial && <span>Only verified records are counted.</span>}
      {error && online && (
        <span>
          {error}
          {data && ' Showing an earlier result.'}
        </span>
      )}
      {item?.kind === 'quakes' && item.generated !== null ? (
        <span>USGS response generated {timestamp(item.generated)}.</span>
      ) : item && 'modified' in item && item.modified !== null ? (
        <span>Response last modified {timestamp(item.modified)}.</span>
      ) : null}
      {id === 'weather' && online && (error || old) && <ModelEstimate />}
      {data && <span>Last successful check {timestamp(data.checked)}. All times in Prince George.</span>}
      <span>
        Checks {minutes === 60 ? 'hourly' : `every ${minutes} minutes`}
        {id === 'permits' && ' and at local midnight'} while this tab is visible and online.
      </span>
      <Credit id={id} item={item} />
      {children}
    </CollapsibleSection>
  )
}

export function CityReadings({ permitAction }: { permitAction?: ReactNode }) {
  const online = useOnline()
  const { data: now, retry: tick } = useRead(cityReadingTime)
  useEffect(() => {
    const update = () => {
      if (!document.hidden) tick()
    }
    const timer = window.setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [tick])
  return (
    <div className="city-readings">
      {(Object.keys(rows) as ReadingId[]).map((id) => (
        <ReadingRow key={id} id={id} online={online} now={now}>
          {id === 'permits' && permitAction}
        </ReadingRow>
      ))}
    </div>
  )
}
