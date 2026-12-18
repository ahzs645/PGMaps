import { useState } from 'react'
import { ExternalLink as LinkIcon, LocateFixed, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ExternalLink } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { AqhiCard } from './AqhiCard'
import { AreaHistory, StationHistory } from './History'
import { caaqsAtom, CAAQS_POLLUTANTS, type CaaqsPollutant } from './state/air'
import { formatReading, stationReadings, type AirRecord, type Period } from './dashboard'
import { classify, OBJECTIVES, VIEWS, type AirView } from './views'
import { observedText } from './time'

/** Chips shown at once when many points share a spot; the rest open on request. */
const NEARBY_SHOWN = 8
const GRAPH_PAGE = 'https://www.env.gov.bc.ca/epd/bcairquality/data/'
const CAAQS_NAMES: Record<CaaqsPollutant, string> = { pm25: 'PM2.5', ozone: 'Ozone', no2: 'NO₂', so2: 'SO₂' }

export function Details({
  record,
  view,
  period,
  onPeriod,
  now,
  onClose,
  onZoom,
  nearby = [],
  onPick,
}: {
  record: AirRecord
  view: AirView
  period: Period
  onPeriod: (period: Period) => void
  now: number
  onClose: () => void
  onZoom: () => void
  /** Every record drawn at the clicked spot, the selected one included; empty when it stood alone. */
  nearby?: AirRecord[]
  onPick?: (id: string) => void
}) {
  const [allNearby, setAllNearby] = useState(false)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-start gap-2 border-b px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{record.kind === 'area' ? 'AQHI area' : 'Monitoring station'}</p>
          <h2 className="truncate text-base font-semibold">{record.name}</h2>
          {record.subtitle && record.kind === 'station' && (
            <p className="truncate text-xs text-muted-foreground">{record.subtitle}</p>
          )}
        </div>
        <Button size="sm" variant="ghost" className="size-8 p-0" aria-label="Zoom to selection" onClick={onZoom}>
          <LocateFixed className="size-4" />
        </Button>
        <Button size="sm" variant="ghost" className="size-8 p-0" aria-label="Close details" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </header>
      {nearby.length > 1 && (
        <nav aria-label="Also at this spot" className="flex flex-wrap items-center gap-1 border-b px-3 py-2 text-xs">
          <span className="text-muted-foreground">{nearby.length} at this spot:</span>
          {(allNearby ? nearby : nearby.slice(0, NEARBY_SHOWN)).map((r) => (
            <Button
              key={r.id}
              size="sm"
              variant={r.id === record.id ? 'secondary' : 'ghost'}
              aria-current={r.id === record.id ? 'true' : undefined}
              className="h-auto px-1.5 py-0.5 text-xs"
              onClick={() => onPick?.(r.id)}
            >
              {r.name}
            </Button>
          ))}
          {!allNearby && nearby.length > NEARBY_SHOWN && (
            <Button
              size="sm"
              variant="ghost"
              className="h-auto px-1.5 py-0.5 text-xs"
              onClick={() => setAllNearby(true)}
            >
              +{nearby.length - NEARBY_SHOWN} more
            </Button>
          )}
        </nav>
      )}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3" data-map-sidebar-scroll="true">
        {record.area ? (
          <>
            <AqhiCard area={record.area} period={period} onPeriod={onPeriod} now={now} />
            <AreaHistory id={record.area.id} />
            <p className="flex flex-wrap gap-3 text-xs">
              <ExternalLink href={`${GRAPH_PAGE}aqhi.html?id=${record.area.id}`}>Source AQHI page</ExternalLink>
            </p>
          </>
        ) : record.station ? (
          <StationDetails record={record} view={view} now={now} />
        ) : null}
      </div>
    </div>
  )
}

function StationDetails({ record, view, now }: { record: AirRecord; view: AirView; now: number }) {
  const station = record.station!
  const readings = stationReadings(station)
  const groups = [
    ['pollutant', 'Hourly averages'],
    ['average', 'Rolling averages'],
    ['weather', 'Weather'],
  ] as const
  return (
    <>
      <p className="text-xs text-muted-foreground">
        Readings for the hour ending {observedText(station.observed, now)}
        {record.stale && <strong className="ml-1 text-warning">· not current</strong>}
      </p>
      {readings.length === 0 ? (
        <p className="text-sm text-muted-foreground">This station published no current readings.</p>
      ) : (
        groups.map(([group, title]) => {
          const rows = readings.filter((r) => r.group === group)
          if (!rows.length) return null
          return (
            <section key={group} aria-label={title}>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
              <dl className="grid grid-cols-2 gap-1">
                {rows.map((r) => {
                  const objective = OBJECTIVES[r.field]
                  const over = objective && r.value >= objective.value
                  const mapView = VIEWS.find((v) => v.field === r.field)
                  const swatch = mapView ? classify(mapView, r.value)?.color : null
                  return (
                    <div
                      key={r.field}
                      className={`rounded-md border px-2 py-1 ${r.field === view.field ? 'border-primary' : ''}`}
                      title={objective ? `Objective ${objective.value} ${objective.unit}` : undefined}
                    >
                      <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        {swatch && (
                          <span className="inline-block size-2 rounded-full border" style={{ background: swatch }} />
                        )}
                        {r.label}
                      </dt>
                      <dd className={`text-sm font-semibold tabular-nums ${over ? 'text-danger' : ''}`}>
                        {formatReading(r.value)} <span className="text-xs font-normal">{r.unit}</span>
                        {over && <span className="ml-1 text-[11px] font-normal">over objective</span>}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            </section>
          )
        })
      )}
      <StationHistory key={station.id} id={station.id} initialField={view.field} />
      <Caaqs name={station.name} />
      <section aria-label="Station facts" className="space-y-1 text-xs text-muted-foreground">
        <p>
          EMS ID {station.id}
          {station.serial && ` · Envista ${station.serial}`}
          {station.owner && ` · ${station.owner}`}
          {station.pm25Instrument && ` · PM2.5 by ${station.pm25Instrument}`}
        </p>
        {station.notes && <p>{station.notes}</p>}
        <p className="flex flex-wrap gap-3">
          <ExternalLink href={`${GRAPH_PAGE}station.html?id=${station.id}`}>Source graph</ExternalLink>
          {station.reportUrl && <ExternalLink href={station.reportUrl}>Download data</ExternalLink>}
          {station.detailsUrl && <ExternalLink href={station.detailsUrl}>Station details</ExternalLink>}
        </p>
      </section>
    </>
  )
}

/** The station's 2022–2024 CAAQS result, matched by the exact published name. */
function Caaqs({ name }: { name: string }) {
  const read = useRead(caaqsAtom)
  const rows = read.data ? CAAQS_POLLUTANTS.flatMap((p) => read.data!.stations[p].get(name) ?? []).length : 0
  if (!read.data || !rows) return null
  return (
    <section aria-label="Canadian Ambient Air Quality Standards" className="space-y-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        CAAQS 2022–2024 {read.data.updated && <span className="normal-case">· published {read.data.updated}</span>}
      </h3>
      <ul className="space-y-1 text-xs">
        {CAAQS_POLLUTANTS.map((pollutant) => {
          const row = read.data!.stations[pollutant].get(name)
          if (!row) return null
          const metrics = row.details
            .split('\n')
            .filter((line) => /average\)$/.test(line))
            .join(' · ')
          return (
            <li key={pollutant} className="rounded-md border px-2 py-1.5">
              <strong>{CAAQS_NAMES[pollutant]}</strong> · {row.level}
              {metrics && <span className="block text-muted-foreground">{metrics}</span>}
            </li>
          )
        })}
      </ul>
      <a
        className="inline-flex items-center gap-1 text-xs underline underline-offset-2"
        href="https://www.env.gov.bc.ca/soe/indicators/air/fine-pm.html"
        target="_blank"
        rel="noopener noreferrer"
      >
        Air zone management levels <LinkIcon className="size-3" />
      </a>
    </section>
  )
}
