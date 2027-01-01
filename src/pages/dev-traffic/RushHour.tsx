import { useMemo, useState } from 'react'
import { StyledSelect } from '@/components/ui/form-field'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import { Frame, Pin, type AnalysisProps } from './Frame'
import { dayNames, months, span, typicalWeek, years } from './model'
import { sourceUrl, query } from './database'
import type { Database } from 'sql.js'

export function stationPoint(db: Database): [number, number] {
  const [row] = query<{ geometry: string }>(
    db,
    `SELECT geometry FROM map_features WHERE layer='stations' AND json_extract(properties,'$.SITE_CODE')='P-42-1NS'`,
  )
  return JSON.parse(row.geometry).coordinates
}
const heat = ['#eef2ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#4338ca', '#312e81']
const days = [1, 2, 3, 4, 5, 6, 0]
export function RushHour(props: AnalysisProps) {
  const { db } = props
  const position = useMemo(() => stationPoint(db), [db])
  const options = useMemo(() => ({ years: years(db), months: months(db) }), [db])
  const [period, setPeriod] = useState('2025')
  const year = Number(period.slice(0, 4))
  const month = period.length === 4 ? 'annual' : period
  const rows = useMemo(() => typicalWeek(db, year, month), [db, year, month])
  const [weekday, setWeekday] = useState(5)
  const [hour, setHour] = useState(16)
  const selected = rows.find((r) => r.weekday === weekday && r.hour === hour)
  const daily = rows.filter((r) => r.weekday === weekday)
  const peak = daily.reduce<typeof selected>((a, b) => (!a || a.vehicles < b.vehicles ? b : a), undefined)
  const max = Math.max(...rows.map((r) => r.vehicles), 1)
  const text = selected ? formatNumber(selected.vehicles) + ' vehicles' : 'No count'
  const caption = dayNames[weekday] + ' · ' + span(hour * 60)
  const source = sourceUrl(
    db,
    month === 'annual' ? 'AV04-' + year + '-0' : 'MV03-' + year + '-' + Number(month.slice(-2)),
  )
  return (
    <Frame
      {...props}
      center={position}
      zoom={14}
      peek={text}
      subtitle={caption}
      mapContent={<Pin position={position} value={text} caption={caption} />}
    >
      <div>
        <div className="font-semibold">Hwy 97 north of Hwy 16</div>
        <div className="text-xs text-muted-foreground">Prince George · P-42-1NS · Both directions</div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_6.25rem] gap-2">
        <StyledSelect aria-label="Traffic period" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <optgroup label="Annual profile">
            {options.years.map((r) => (
              <option key={r.year} value={r.year}>
                {r.year} · Annual
              </option>
            ))}
          </optgroup>
          <optgroup label="Observed months">
            {options.months.map((r) => (
              <option key={r.month} value={r.month}>
                {new Date(r.month + '-15T12:00:00').toLocaleString('en-CA', { month: 'long', year: 'numeric' })}
              </option>
            ))}
          </optgroup>
        </StyledSelect>
        <StyledSelect aria-label="Day of week" value={weekday} onChange={(e) => setWeekday(+e.target.value)}>
          {days.map((i) => (
            <option key={i} value={i}>
              {dayNames[i]}
            </option>
          ))}
        </StyledSelect>
      </div>
      <div className="rounded-xl border bg-muted/25 p-3">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-2xl tracking-tight" aria-live="polite">
            {text}
          </strong>
          <span className="text-xs font-medium">{caption}</span>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">Hourly average · {selected?.days ?? 0} observed days</div>
        <div className="mt-4 flex h-20 items-end gap-0.5" aria-label="Day profile">
          {daily.map((r) => (
            <button
              key={r.hour}
              type="button"
              aria-label={span(r.hour * 60) + ' · ' + r.vehicles + ' vehicles'}
              onClick={() => setHour(r.hour)}
              className="flex h-full min-w-0 flex-1 items-end"
            >
              <span
                className={
                  'w-full rounded-t-sm ' +
                  (r.hour === hour
                    ? 'bg-indigo-600 dark:bg-indigo-400'
                    : 'bg-indigo-200 hover:bg-indigo-400 dark:bg-indigo-900')
                }
                style={{ height: (r.vehicles / max) * 100 + '%' }}
              />
            </button>
          ))}
        </div>
        <input
          aria-label="Hour of day"
          aria-valuetext={span(hour * 60)}
          className="mt-1 w-full accent-indigo-600"
          type="range"
          min="0"
          max="23"
          value={hour}
          onChange={(e) => setHour(+e.target.value)}
        />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>23:00</span>
        </div>
      </div>
      <section>
        <h3 className="mb-2 font-semibold">Average vehicles by hour</h3>
        <div className="grid items-center gap-[2px]" style={{ gridTemplateColumns: '30px repeat(24,minmax(0,1fr))' }}>
          <div />
          {Array.from({ length: 24 }, (_, h) => (
            <span className="text-[10px] text-muted-foreground" key={h}>
              {h % 4 === 0 ? String(h).padStart(2, '0') : ''}
            </span>
          ))}
          {days.map((d) => (
            <div className="contents" key={d}>
              <span className={'text-[11px] ' + (weekday === d ? 'font-bold' : 'text-muted-foreground')}>
                {dayNames[d]}
              </span>
              {Array.from({ length: 24 }, (_, h) => {
                const r = rows.find((v) => v.weekday === d && v.hour === h)
                const label = dayNames[d] + ' ' + span(h * 60) + ' · ' + (r ? formatNumber(r.vehicles) : 'No count')
                return (
                  <button
                    key={h}
                    type="button"
                    aria-label={label}
                    title={label}
                    disabled={!r}
                    aria-pressed={h === hour && d === weekday}
                    className="h-6 rounded-[3px] hover:z-10 hover:outline hover:outline-2 aria-pressed:z-10 aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-1"
                    style={{
                      backgroundColor: r ? heat[Math.round(((heat.length - 1) * r.vehicles) / max)] : 'transparent',
                    }}
                    onClick={() => {
                      setWeekday(d)
                      setHour(h)
                    }}
                  />
                )
              })}
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
          0
          <div className="flex overflow-hidden rounded">
            {heat.map((c) => (
              <span className="h-2 w-3" key={c} style={{ backgroundColor: c }} />
            ))}
          </div>
          {formatNumber(max)} vehicles/h
        </div>
      </section>
      {peak && (
        <button
          type="button"
          className="flex w-full justify-between rounded-lg bg-muted p-3 text-xs hover:underline"
          onClick={() => setHour(peak.hour)}
        >
          <span>
            {dayNames[weekday]} peak · {span(peak.hour * 60)}
          </span>
          <strong>{formatNumber(peak.vehicles)} vehicles</strong>
        </button>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {month === 'annual'
          ? 'Published annual weekday profile.'
          : 'Calculated from measured hours on available dates. Missing days are excluded.'}{' '}
        Each time is local to the station.
      </p>
      {source && <ExternalLink href={source}>Ministry report (CSV)</ExternalLink>}
    </Frame>
  )
}
