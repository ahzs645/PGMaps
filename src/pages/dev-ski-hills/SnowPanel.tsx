import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Sparkline } from '@pgmaps/geo-toolkit/ui/sparkline'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useFetchData } from '@/hooks/useFetchData'
import { formatSnowfall, formatTemperature, formatWind } from '@/lib/weather/forecastUnits'
import { POINT_FORECAST_CREDIT } from '@/lib/weather/pointForecast'
import {
  depthTrend,
  hourIndex,
  seasonSnow,
  snowfall,
  snowForecast,
  type SnowPoint,
  type SkiHour,
} from '@/lib/weather/skiConditions'
import { operators } from './snowReports'
import { resorts, centres } from './skiWeather'
import { hasRide, type SkiMapId } from './skiDestinations'

export function cm(n: number | null | undefined) {
  if (n != null && n > 0 && n < 0.05) return '<0.1 cm'
  return formatSnowfall(n) || '—'
}
export function wind(hour?: SkiHour) {
  if (hour?.wind == null) return 'Wind unavailable'
  const direction =
    hour.from == null || hour.wind === 0
      ? ''
      : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(hour.from / 45) % 8] + ' '
  return direction + formatWind(hour.wind)
}

export function ModelCredit() {
  return (
    <a className="underline underline-offset-2" target="_blank" rel="noreferrer" href={POINT_FORECAST_CREDIT.url}>
      ECCC GEM via Open-Meteo · {POINT_FORECAST_CREDIT.licence}
    </a>
  )
}

function Readings({ items }: { items: [string, string][] }) {
  return (
    <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted p-2 text-center tabular-nums">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-2xs text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ResortReport({ id, point, index }: { id: SkiMapId; point?: SnowPoint; index: number }) {
  const operator = operators[id]
  const report = operator.reports[operator.reports.length - 1]
  const trend = point && index >= 0 ? depthTrend(point, index) : []
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <strong>{hasRide(id) ? 'Resort report' : 'Nordic trails'}</strong>
        <a className="underline" target="_blank" rel="noreferrer" href={operator.reportUrl}>
          {hasRide(id) ? 'Resort site' : 'Club site'} <ArrowUpRight className="inline size-3" aria-hidden="true" />
        </a>
      </div>
      {report ? (
        <div className="space-y-2">
          <p>
            Recorded {report.date} · {report.surface ?? 'Surface not reported'}
          </p>
          <Readings
            items={[
              ['New · 24 h', cm(report.new24Cm)],
              ['Base', cm(report.baseCm)],
              ['Season', cm(report.seasonCm)],
            ]}
          />
          <p>
            {hasRide(id) && (
              <>
                Lifts open <b>{report.liftsOpen ?? '—'}</b> ·{' '}
              </>
            )}
            Trails open <b>{report.trailsOpen ?? '—'}</b> ·{' '}
            <a href={operator.operationsUrl} className="underline" target="_blank" rel="noreferrer">
              Check status <ArrowUpRight className="inline size-3" aria-hidden="true" />
            </a>
          </p>
          {report.operationsNote && <p>{report.operationsNote}</p>}
          <p className="text-muted-foreground">Dated snapshot. A dash means no verified total.</p>
        </div>
      ) : (
        <p>
          {hasRide(id) ? 'No operator snow report available.' : 'Check the club’s latest grooming before heading out.'}{' '}
          <a className="underline" href={operator.operationsUrl} target="_blank" rel="noreferrer">
            {hasRide(id) ? 'Check operating hours' : 'Nordic Pulse grooming report'}{' '}
            <ArrowUpRight className="inline size-3" aria-hidden="true" />
          </a>
        </p>
      )}
      {operator.seasons && (
        <div className="space-y-2">
          <a className="underline" href={operator.historyUrl} target="_blank" rel="noreferrer">
            Resort winter totals <ArrowUpRight className="inline size-3" aria-hidden="true" />
          </a>
          <Readings items={Object.entries(operator.seasons).map(([k, v]) => [k, cm(v)])} />
        </div>
      )}
      <div className="space-y-2 border-t pt-3">
        <strong>30-day trend · modelled snow depth</strong>
        {trend.length > 0 ? (
          <>
            <Trend dates={trend.map((t) => t.date)} values={trend.map((t) => t.value)} name="Depth" show={cm} />
            {(['liftsOpen', 'trailsOpen'] as const).map((field) => {
              if (field === 'liftsOpen' && !hasRide(id)) return null
              const counts = trend.map((t) => operator.reports.find((r) => r.date === t.date)?.[field] ?? null)
              const label = field === 'liftsOpen' ? 'Lifts open' : 'Trails open'
              return counts.filter((n) => n !== null).length >= 2 ? (
                <Trend
                  key={field}
                  dates={trend.map((t) => t.date)}
                  values={counts}
                  name={label}
                  show={(n) => (n == null ? '—' : String(n))}
                />
              ) : null
            })}
          </>
        ) : (
          <p>Model history unavailable.</p>
        )}
        <p className="text-muted-foreground">
          {hasRide(id) ? 'Lift and trail' : 'Trail'} trends need at least two dated operating counts. Missing days stay
          blank.
        </p>
      </div>
    </div>
  )
}
function Trend({
  dates,
  values,
  name,
  show,
}: {
  dates: string[]
  values: (number | null)[]
  name: string
  show: (n: number | null) => string
}) {
  const known = values.filter((n): n is number => n !== null)
  if (!known.length) return <p>{name} unavailable.</p>
  return (
    <div>
      <div className="flex justify-between">
        <span>{name}</span>
        <span>
          {show(Math.min(...known))} – {show(Math.max(...known))}
        </span>
      </div>
      <Sparkline values={values} width={360} height={50} className="w-full text-info" label={name + ' trend'} />
      <div className="flex justify-between text-2xs text-muted-foreground">
        <span>{dates[0]}</span>
        <span>{dates[dates.length - 1]}</span>
      </div>
    </div>
  )
}

const PERIODS = [
  { value: '24', label: '24 h' },
  { value: '48', label: '48 h' },
  { value: '72', label: '72 h' },
  { value: 'season', label: 'Season' },
] as const
const comparison = snowForecast(centres, 3)

export function SnowRanking({ today, now, select }: { today: string; now: number; select: (id: SkiMapId) => void }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('24')
  const [previous, setPrevious] = useState(0)
  const season = seasonSnow(centres, today, previous)
  const seasons = period === 'season'
  const history = useFetchData(seasons && season ? season.url : null, { transform: season?.read })
  const fresh = useFetchData(comparison.url, { cache: false, transform: comparison.read })
  const status = seasons ? history : fresh
  const ranking = resorts
    .map((hill, i) => {
      const p = fresh.data?.[i]
      const total = seasons ? (history.data?.[i] ?? null) : p ? snowfall(p, hourIndex(p, now), Number(period)) : null
      return { ...hill, total }
    })
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1))
  const max = Math.max(1, ...ranking.map((r) => r.total ?? 0))
  return (
    <div className="space-y-3">
      <strong>Snowfall leaderboard · model estimates</strong>
      <SegmentedControl size="sm" label="Snowfall period" value={period} options={PERIODS} onChange={setPeriod} />
      {seasons && (
        <>
          <SegmentedControl
            size="sm"
            label="Winter"
            value={String(previous)}
            onChange={(n) => setPrevious(Number(n))}
            options={[0, 1, 2, 3].map((i) => ({
              label: seasonSnow(centres, today, i)?.season ?? 'New',
              value: String(i),
            }))}
          />
          <p>October 1 through {season?.through ?? 'the last full day'}</p>
        </>
      )}
      {status.error ? (
        <Button size="sm" variant="outline" onClick={status.retry}>
          Retry comparison
        </Button>
      ) : status.loading ? (
        <p role="status">Loading hill totals…</p>
      ) : (
        ranking.map((h) => (
          <button
            className="block w-full space-y-1 text-left hover:text-primary"
            key={h.id}
            type="button"
            onClick={() => select(h.id)}
          >
            <span className="flex justify-between">
              <span>{h.name}</span>
              <b>{cm(h.total)}</b>
            </span>
            <span className="block overflow-hidden rounded-full bg-muted">
              <span
                className="block h-1.5 rounded-full bg-info"
                style={{ width: ((h.total ?? 0) / max) * 100 + '%' }}
              />
            </span>
          </button>
        ))
      )}
      <p className="text-muted-foreground">
        Model snowfall at each hill’s reference point. Resort measurements can differ. Incomplete totals show a dash.
      </p>
    </div>
  )
}

export function Hourly({ hours, at, choose }: { hours: SkiHour[]; at: number; choose: (at: number) => void }) {
  const chosen = hours.find((h) => h.at === at)
  const metrics: [string, (h: SkiHour) => number | null, (v: number | null) => string][] = [
    ['Snow', (h) => h.snow, cm],
    ['Air', (h) => h.temperature, formatTemperature],
    ['Wind', (h) => h.wind, formatWind],
  ]
  if (!chosen) return <p>Hourly forecast unavailable.</p>
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <strong>{chosen.time.slice(0, 10)}</strong>
        <span>Gusts {formatWind(chosen.gust) || '—'}</span>
      </div>
      {metrics.map(([name, read, format]) => (
        <div key={name} className="flex items-center justify-between gap-3">
          <span className="w-10">{name}</span>
          <div className="relative flex h-8 flex-1 items-center bg-muted/60">
            <Sparkline
              className="h-8 w-full text-info"
              values={hours.map(read)}
              label={name + ' by hour'}
              width={176}
              height={30}
            />
            <span
              className="absolute inset-y-0 w-px bg-foreground"
              style={{ left: (100 * hours.indexOf(chosen)) / Math.max(1, hours.length - 1) + '%' }}
            />
            <input
              type="range"
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              aria-label={name + ' hour'}
              min={0}
              max={hours.length - 1}
              value={hours.indexOf(chosen)}
              onChange={(e) => choose(hours[Number(e.target.value)].at)}
            />
          </div>
          <b className="w-20 text-right tabular-nums">{format(read(chosen)) || '—'}</b>
        </div>
      ))}
      <p className="text-muted-foreground">
        Wind {wind(chosen)} · Depth {cm(chosen.depth)}
      </p>
    </div>
  )
}
