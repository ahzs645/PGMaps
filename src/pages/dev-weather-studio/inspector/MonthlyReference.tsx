import { useState } from 'react'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import type { WeatherPoint } from './locations'
import { displayValue, reading, validTime, type PointSeries, type Units } from './measurements'
import { MONTHS, climateUrl, readMonthlyClimate, surfaceReference, type ClimateMonth } from './monthlyClimate'
import { useRemote } from './useRemote'

const source = 'https://power.larc.nasa.gov/docs/services/api/temporal/climatology/'
const rows = [
  ['temperature', 'Temp · 2 m'],
  ['humidity', 'Humidity · 2 m'],
  ['wind', 'Wind · 10 m'],
] as const
const note = 'text-[11px] leading-4 text-muted-foreground'

interface Props {
  point: WeatherPoint
  units: Units
  series?: PointSeries | null
  index?: number
  label?: string
}

export function MonthlyReference(props: Props) {
  const url = climateUrl(props.point)
  // A new location must be opted into separately, even while a previous request is in flight.
  return <ReferencePanel key={url} {...props} url={url} />
}

function ReferencePanel(props: Props & { url: string }) {
  const [open, setOpen] = useState(false)
  const [attempt, retry] = useState(0)
  return (
    <CollapsibleSection
      label="Monthly climate"
      summary="1991–2020"
      open={open}
      onOpenChange={setOpen}
      className="rounded-md border bg-transparent"
      contentClassName="space-y-2 px-3 pb-3"
    >
      {open && (
        <>
          <ReferenceData {...props} key={attempt} onRetry={() => retry((n) => n + 1)} />
          <p className={note}>
            <ExternalLink href={source} className="text-[11px]">
              NASA POWER · MERRA-2
            </ExternalLink>{' '}
            · Gridded reanalysis. Coordinates rounded to 0.01°.
          </p>
        </>
      )}
    </CollapsibleSection>
  )
}

function ReferenceData({ url, units, series, index, label, onRetry }: Props & { url: string; onRetry: () => void }) {
  const reply = useRemote(url, readMonthlyClimate)
  const [chosen, choose] = useState<number | null>(null)
  const [today] = useState(() => new Date().getUTCMonth())
  if (!reply) return <InlineAlert loading>Loading NASA POWER climate data…</InlineAlert>
  if (!reply.value)
    return (
      <InlineAlert tone="warning">
        NASA POWER has no usable climate data for this request. <TextButton onClick={onRetry}>Retry</TextButton>
      </InlineAlert>
    )
  const forecast = series && index != null ? surfaceReference(series, index) : undefined
  const target = forecast && new Date(forecast.time).getUTCMonth()
  const month = chosen ?? target ?? today
  const reference = reply.value[month]
  const showForecast = forecast && month === target && rows.some(([id]) => Number.isFinite(forecast[id]))
  return (
    <>
      <SelectField
        label="Reference month"
        className="ws-select"
        value={chosen ?? (target == null ? today : '')}
        onChange={(event) => choose(event.currentTarget.value === '' ? null : Number(event.currentTarget.value))}
      >
        {target != null && <option value="">Follow forecast · {MONTHS[target]}</option>}
        {MONTHS.map((name, i) => (
          <option key={name} value={i}>
            {name}
          </option>
        ))}
      </SelectField>
      <TemperatureYear months={reply.value} selected={month} units={units} />
      <div className="overflow-x-auto">
        <EngineeringTable>
          <caption className="sr-only">Monthly means for 1991–2020 and any matching surface forecast</caption>
          <thead>
            <tr>
              <ColumnHeader label="Surface" className="text-left" />
              <ColumnHeader label={MONTHS[month] + ' mean'} />
              {showForecast && <ColumnHeader label="Forecast" />}
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, title]) => (
              <tr key={id}>
                <th scope="row" className="py-1 text-left font-medium">
                  {title}
                </th>
                <td>{reading(id, reference[id], units)}</td>
                {showForecast && <td>{reading(id, forecast[id], units)}</td>}
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </div>
      <p className={note}>
        {showForecast ? (
          <>
            {label} · {validTime(forecast.time)}. The forecast is for one instant. The means cover this month across 30
            years.
          </>
        ) : forecast && month !== target ? (
          'Choose ' + MONTHS[target!] + ' to match the selected forecast.'
        ) : forecast ? (
          'No matching surface values at this forecast time and level.'
        ) : (
          'Monthly means cover 30 years.'
        )}{' '}
        A dash indicates missing data.
      </p>
    </>
  )
}

function TemperatureYear({ months, selected, units }: { months: ClimateMonth[]; selected: number; units: Units }) {
  const temperatures = months.flatMap((m) => [m.minimum, m.temperature, m.maximum]).filter(Number.isFinite)
  if (!temperatures.length) return null
  const min = Math.min(...temperatures)
  const max = Math.max(...temperatures)
  const y = (t: number) => (min === max ? 31 : 56 - (49 * (t - min)) / (max - min))
  const format = (t: number) => reading('temperature', t, units)
  const current = months[selected]
  return (
    <figure>
      <svg
        role="img"
        aria-label="Monthly temperatures. Dots show means and bars show the reported minima and maxima from 1991 to 2020."
        viewBox="0 0 254 78"
        className="w-full"
      >
        {[...new Set([min, max])].map((t) => (
          <g key={t}>
            <text x="30" y={y(t) + 3} fontSize="10" textAnchor="end" fill="currentColor">
              {Math.round(displayValue('temperature', t, units))}°
            </text>
            <line x1="34" x2="252" y1={y(t)} y2={y(t)} stroke="var(--ws-line)" />
          </g>
        ))}
        {months.map(({ temperature, minimum, maximum }, i) => (
          <g
            key={i}
            transform={'translate(' + (44 + i * 18) + ' 0)'}
            fill={selected === i ? 'var(--ws-accent)' : 'currentColor'}
          >
            <title>
              {MONTHS[i]} · {format(temperature)} mean · {format(minimum)} to {format(maximum)}
            </title>
            {selected === i && <rect x="-8" width="16" height="77" rx="4" opacity=".14" />}
            {Number.isFinite(minimum) && Number.isFinite(maximum) && (
              <rect
                x="-2"
                y={y(maximum)}
                width="4"
                height={Math.max(1, y(minimum) - y(maximum))}
                rx="2"
                opacity=".45"
              />
            )}
            {Number.isFinite(temperature) && <circle cy={y(temperature)} r="2.8" />}
            <text y="72" textAnchor="middle" fontSize="10">
              {MONTHS[i][0]}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className={note}>
        Dots mark means. Bars span monthly extremes. {MONTHS[selected]} · {format(current.minimum)} to{' '}
        {format(current.maximum)}
      </figcaption>
    </figure>
  )
}
