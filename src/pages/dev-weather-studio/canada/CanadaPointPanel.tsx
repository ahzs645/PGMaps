import { useEffect, useRef, useState } from 'react'
import { CollapsibleSection, InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import type { WeatherPoint } from '../inspector/locations'
import { dateLabel } from '../time'
import { RELAY_CREDIT } from './cityForecasts'
import { compassPoint, OBSERVATION_UNITS, SWOB_ITEMS, type ObservationValue } from '@/lib/weather/observations'
import {
  CITY_AGE,
  CITY_WARNING_AGE,
  inWest,
  loadCity,
  loadStation,
  RADIUS_KM,
  STATION_AGE,
  type CityReport,
  type StationReport,
} from './reports'

const note = 'text-[11px] leading-4 text-muted-foreground'
const labels: Record<ObservationValue, string> = {
  temperature: 'Temperature',
  dewPoint: 'Dew point',
  humidity: 'Humidity',
  windSpeed: 'Wind',
  windDirection: 'Wind from',
  windGust: 'Gust',
  precipitation: 'Precipitation · 1 h',
  snowDepth: 'Snow depth',
  pressure: 'Sea-level pressure',
}

function Station({ report, now }: { report: StationReport; now: number }) {
  const { place, distance } = report
  const time = Date.parse(place.time)
  if (now - time >= STATION_AGE)
    return <InlineAlert tone="warning">Station report expired. Reload nearby reports.</InlineAlert>
  return (
    <div className="space-y-1.5">
      <strong>
        {place.name} · {distance.toFixed(1)} km
      </strong>
      <p className={note}>
        <ExternalLink href={SWOB_ITEMS} className="text-[11px]">
          SWOB station
        </ExternalLink>
        {place.provider && ' · ' + place.provider} · {dateLabel(time, 'utc')}
      </p>
      <KeyValueRows
        className="text-[11px]"
        rows={(Object.keys(labels) as ObservationValue[]).map((key) => {
          const value = place.values[key]
          if (value === undefined) return false
          const bearing = key === 'windDirection'
          const gap = bearing || key === 'humidity' || key === 'temperature' || key === 'dewPoint' ? '' : ' '
          return {
            label: labels[key],
            value: (bearing ? compassPoint(value) + ' ' : '') + value + gap + OBSERVATION_UNITS[key],
          }
        })}
      />
    </div>
  )
}

function City({ report, now }: { report: CityReport; now: number }) {
  const { place, distance, relay } = report
  const age = now - place.updated
  if (age >= CITY_AGE) return <InlineAlert tone="warning">City forecast expired. Reload nearby reports.</InlineAlert>
  const url =
    'https://weather.gc.ca/en/location/index.html?coords=' +
    place.latitude.toFixed(2) +
    ',' +
    place.longitude.toFixed(2)
  const periods = place.periods.map(({ name, summary }, i) => (
    <div key={i} className="space-y-1">
      <strong>{name}</strong>
      <p className="leading-4">{summary}</p>
    </div>
  ))
  return (
    <div className="space-y-2 border-t pt-2">
      <ExternalLink href={url}>
        {place.name} forecast · {distance.toFixed(1)} km
      </ExternalLink>
      <p className={note}>
        {relay ? (
          <ExternalLink href={RELAY_CREDIT} className="text-[11px]">
            Esri Canada relay
          </ExternalLink>
        ) : (
          'ECCC City Page'
        )}
        {' updated '}
        {dateLabel(place.updated, 'utc')}
      </p>
      {age >= CITY_WARNING_AGE && (
        <InlineAlert tone="warning">Over 12 hours old. Check the city page for updates.</InlineAlert>
      )}
      {periods[0]}
      {periods.length > 1 && (
        <CollapsibleSection
          label="More periods"
          summary={String(periods.length - 1)}
          className="rounded-md border bg-transparent"
          contentClassName="space-y-2 px-3 pb-3"
        >
          {periods.slice(1)}
        </CollapsibleSection>
      )}
    </div>
  )
}

type Reports = { station?: StationReport | string; city?: CityReport | string }

function unavailable(error: unknown, service: string) {
  const message = error instanceof Error ? error.message : ''
  if (message.startsWith('No nearby') || message.startsWith('No recent')) return message
  const status = /^HTTP \d+$/.test(message) ? ' (' + message + ')' : ''
  return service + ' unavailable' + status + '. Try again later.'
}

/** Reset immediately when the inspected point changes. Neither map playback nor
 * the expiry check starts a request. The two sources succeed independently. */
function Lookup({ point }: { point: WeatherPoint }) {
  const [reports, setReports] = useState<Reports>()
  const [now, setNow] = useState(Date.now)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const requested = !!reports
  useEffect(() => {
    if (!requested) return
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [requested])
  const busy = requested && (!reports.station || !reports.city)

  function load() {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setReports({})
    setNow(Date.now())
    const show = (result: Reports) => {
      if (!controller.signal.aborted) setReports((current) => ({ ...current, ...result }))
    }
    loadStation(point, controller.signal).then(
      (station) => show({ station }),
      (error: unknown) => show({ station: unavailable(error, 'ECCC station reports') }),
    )
    loadCity(point, controller.signal).then(
      (city) => show({ city }),
      (error: unknown) => show({ city: unavailable(error, 'City forecasts') }),
    )
  }
  return (
    <SidebarSection
      title="ECCC nearby"
      headingLevel={3}
      className="border-t border-b-0 bg-transparent px-0 pt-3 pb-0 text-xs"
      actions={
        <TextButton disabled={busy} onClick={load}>
          {requested ? 'Reload nearby' : 'Load nearby'}
        </TextButton>
      }
    >
      <div className="space-y-2.5">
        <p className={note}>
          Nearest reporting station and city forecast within {RADIUS_KM} km in western Canada. Observations use a recent
          UTC hour, independent of map playback.
        </p>
        {reports && (
          <>
            {!reports.station ? (
              <InlineAlert loading>Checking station reports…</InlineAlert>
            ) : typeof reports.station === 'string' ? (
              <InlineAlert tone="warning">{reports.station}</InlineAlert>
            ) : (
              <Station report={reports.station} now={now} />
            )}
            {!reports.city ? (
              <InlineAlert loading>Checking city forecasts…</InlineAlert>
            ) : typeof reports.city === 'string' ? (
              <InlineAlert tone="warning">{reports.city}</InlineAlert>
            ) : (
              <City report={reports.city} now={now} />
            )}
            <p className={note}>
              Contains information licenced under the{' '}
              <ExternalLink className="text-[11px]" href="https://eccc-msc.github.io/open-data/en/licence/">
                Data Server End-use Licence
              </ExternalLink>{' '}
              of Environment and Climate Change Canada.
            </p>
          </>
        )}
      </div>
    </SidebarSection>
  )
}

export function CanadaPointPanel({ point }: { point: WeatherPoint }) {
  if (!inWest(point)) return <p className={note}>ECCC local reports cover western Canada from 48–70°N and 141–110°W.</p>
  return <Lookup key={point.lat + ',' + point.lng} point={point} />
}
