import { LocateFixed } from 'lucide-react'
import type { Map as MapLibre } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { coordinates } from '../inspector/locations'
import { compass } from '../inspector/measurements'
import { dateLabel, forecastIndex } from '../time'
import { loadMarine, MARINE_SOURCE, type MarineSeries } from './MarineData'

const note = 'text-[11px] leading-4 text-[var(--ws-dim)]'
const reading = (value: number, digits = 2, unit = '') => (Number.isFinite(value) ? value.toFixed(digits) + unit : '—')

function MarineReadings({ series, time }: { series: MarineSeries; time: number | null }) {
  const { times, current, values: v } = series
  const [index, select] = useState(current)
  const labels = useMemo(() => times.map((t) => dateLabel(t, 'utc', 'short')), [times])
  const match = time == null ? -1 : forecastIndex({ times, stepHours: 1 }, time)
  const heights = v.wave_height
  const peak = heights.indexOf(Math.max(...heights.filter(Number.isFinite)))
  const top = Math.max(1, Math.ceil(heights[peak]))
  const step = 236 / times.length
  const stamp = dateLabel(times[index], 'utc')
  const height = (i: number) => (Number.isFinite(heights[i]) ? reading(heights[i], 2, ' m') : 'No reading')
  const currentSpeed = reading(v.ocean_current_velocity[index], 1, ' km/h')
  const currentBearing = v.ocean_current_direction[index]
  const rows = [
    ['Combined', heights, v.wave_direction, v.wave_period],
    ['Swell', v.swell_wave_height, v.swell_wave_direction, v.swell_wave_period],
    ['Wind sea', v.wind_wave_height, v.wind_wave_direction, v.wind_wave_period],
  ] as const
  return (
    <div className="space-y-2">
      <KeyValueRows
        className="text-[11px]"
        rows={[
          { label: 'Sampled centre', value: coordinates(series.centre) },
          { label: 'Model cell', value: coordinates(series.cell) },
        ]}
      />
      <div className="flex items-center justify-between gap-1">
        <strong>Significant wave height</strong>
        <TextButton onClick={() => select(peak)} title={dateLabel(times[peak], 'utc')}>
          Peak {height(peak)}
        </TextButton>
      </div>
      <svg
        viewBox="0 0 266 82"
        className="w-full"
        role="img"
        aria-label={`Significant wave height peaks at ${height(peak)} on ${dateLabel(times[peak], 'utc')}. Use the slider to inspect each hour.`}
      >
        {[0, top / 2, top].map((tick) => (
          <g key={tick} transform={'translate(0 ' + (61 - (53 * tick) / top) + ')'}>
            <text x="21" y="3" textAnchor="end" fontSize="11" fill="var(--ws-dim)">
              {tick}
            </text>
            <line x1="27" x2="263" stroke="var(--ws-line)" />
          </g>
        ))}
        {heights.map((value, i) => {
          const h = (53 * value) / top
          return (
            <g key={times[i]} transform={'translate(' + (27 + step * i) + ' 0)'}>
              {i === index && <rect y="3" width={step} height="59" fill="currentColor" opacity=".15" />}
              {Number.isFinite(value) && (
                <rect
                  y={61 - h}
                  width={step - 1}
                  height={h}
                  fill={i === index ? 'var(--ws-amber)' : 'var(--ws-accent)'}
                />
              )}
              <rect width={step} height="65" fill="transparent" className="cursor-pointer" onClick={() => select(i)}>
                <title>
                  {labels[i]} UTC · {height(i)}
                </title>
              </rect>
            </g>
          )
        })}
        <g fontSize="11" fill="var(--ws-dim)">
          <text x="27" y="78">
            {labels[0]}
          </text>
          <text x="263" y="78" textAnchor="end">
            {labels[times.length - 1]}
          </text>
        </g>
      </svg>
      <NumericRangeField
        label={stamp}
        aria-label="Marine forecast hour"
        aria-valuetext={stamp + ' · ' + height(index)}
        value={index}
        max={times.length - 1}
        onChange={select}
        display={height(index)}
        className="text-[11px]"
        inputClassName="accent-[var(--ws-accent)] touch:h-5"
        valueClassName="font-semibold"
      />
      <div className="flex items-center justify-between gap-2">
        <TextButton onClick={() => select(0)} disabled={index === 0}>
          First hour
        </TextButton>
        {match >= 0 && (
          <TextButton onClick={() => select(match)} disabled={index === match} title={dateLabel(times[match], 'utc')}>
            Match map hour
          </TextButton>
        )}
      </div>
      <EngineeringTable>
        <caption className="sr-only">Waves at {stamp}. Direction is where waves come from.</caption>
        <thead>
          <tr>
            <ColumnHeader label="Waves" className="text-left" />
            <ColumnHeader label="Height" unit="m" />
            <ColumnHeader label="From" />
            <ColumnHeader label="Period" unit="s" />
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, heights, directions, periods]) => (
            <tr key={name}>
              <th scope="row" className="px-1.5 text-left font-medium">
                {name}
              </th>
              <td>{reading(heights[index])}</td>
              <td>{compass(directions[index])}</td>
              <td>{reading(periods[index])}</td>
            </tr>
          ))}
        </tbody>
      </EngineeringTable>
      <KeyValueRows
        className="text-[11px]"
        rows={[
          {
            label: 'Surface current',
            value: Number.isFinite(currentBearing) ? currentSpeed + ' to ' + compass(currentBearing) : currentSpeed,
          },
          { label: 'Sea surface', value: reading(v.sea_surface_temperature[index], 1, ' °C') },
        ]}
      />
      <p className={note}>
        <ExternalLink href={MARINE_SOURCE} className="text-[11px]">
          Open-Meteo Marine
        </ExternalLink>{' '}
        · Météo-France / EU Copernicus Marine, ECMWF, NOAA NCEP and DWD ·{' '}
        <ExternalLink href="https://creativecommons.org/licenses/by/4.0/" className="text-[11px]">
          CC BY 4.0
        </ExternalLink>
      </p>
    </div>
  )
}

type Result = 'loading' | { error: string } | MarineSeries

/** The map camera is read only when requested. Panning and timeline playback cannot start a new download. */
export function MarinePanel({ map, time }: { map: MapLibre | null; time: number | null }) {
  const [result, setResult] = useState<Result | null>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  async function sample() {
    if (!map) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setResult('loading')
    try {
      const series = await loadMarine(map.getCenter(), controller.signal)
      if (!controller.signal.aborted) setResult(series)
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({ error: error instanceof Error ? error.message : 'Marine forecast unavailable.' })
    }
  }
  return (
    <SidebarSection
      title="Marine forecast"
      headingLevel={3}
      className="mt-3 border-t border-b-0 bg-transparent px-0 pt-3 pb-0 text-xs"
      actions={
        <TextButton disabled={!map || result === 'loading'} onClick={sample}>
          <LocateFixed aria-hidden="true" className="size-3.5" /> Sample centre
        </TextButton>
      }
    >
      <div className="space-y-2">
        <p className={note}>
          Live 48-hour forecast, independent of map playback. The nearest sea cell can differ from the centre. Coastal
          accuracy is limited. Do not use for navigation.
        </p>
        {result === 'loading' ? (
          <InlineAlert loading>Loading wave forecast…</InlineAlert>
        ) : (
          result &&
          ('error' in result ? (
            <InlineAlert tone="warning">{result.error}</InlineAlert>
          ) : (
            <MarineReadings series={result} time={time} />
          ))
        )}
      </div>
    </SidebarSection>
  )
}
