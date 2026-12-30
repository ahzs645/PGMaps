import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { formatNumber } from '@/lib/format'
import { historyCsv, indexUrl, readIndex, seasonal, type Index, type Reading, type Region } from './enso'

function HistoryBars({ readings, index }: { readings: Reading[]; index: Index }) {
  const [selected, select] = useState(readings.length - 1)
  const values = readings.flatMap(({ value }) => (value === null ? [] : [value]))
  const absolute = index === 'sst'
  const min = absolute ? Math.floor(Math.min(...values)) - 1 : Math.min(-1, Math.floor(Math.min(...values)))
  const max = Math.max(1, Math.ceil(Math.max(...values)))
  const y = (v: number) => (62 * (max - v)) / (max - min) + 8
  const base = y(absolute ? min : 0)
  const digits = seasonal(index) ? 1 : 2
  const display = (v: number | null) =>
    v === null
      ? 'No reading'
      : formatNumber(v, {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
          signDisplay: absolute ? 'auto' : 'exceptZero',
        }) + ' °C'
  const current = readings[selected]
  const step = 225 / readings.length
  const inset = Math.min(1, step / 10)

  return (
    <div className="space-y-1">
      <svg
        viewBox="0 0 257 94"
        className="w-full"
        role="img"
        aria-label={`${readings[0].label} to ${readings[readings.length - 1].label}, °C. Use the slider to inspect each value.`}
      >
        {[max, ...(absolute ? [] : [0]), min].map((tick) => (
          <g key={tick}>
            <text x="23" y={y(tick) + 3} textAnchor="end" fontSize="11" fill="var(--ws-dim)">
              {tick}
            </text>
            <line x1="29" x2="254" y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? 'var(--ws-dim)' : 'var(--ws-line)'} />
          </g>
        ))}
        {readings.map(({ label, value }, i) => (
          <g key={label} transform={`translate(${29 + i * step} 0)`}>
            {i === selected && <rect width={step} height="78" rx="3" fill="currentColor" opacity="0.15" />}
            {value !== null && (
              <rect
                x={inset}
                y={Math.min(y(value), base)}
                width={step - 2 * inset}
                height={Math.max(1, Math.abs(y(value) - base))}
                fill={absolute ? 'var(--ws-accent)' : value > 0 ? '#e5704f' : value < 0 ? '#3d93dd' : 'var(--ws-dim)'}
              />
            )}
            <rect className="cursor-pointer" width={step} height="78" fill="transparent" onClick={() => select(i)}>
              <title>
                {label} · {display(value)}
              </title>
            </rect>
          </g>
        ))}
        <g fontSize="11" fill="var(--ws-dim)">
          <text x="29" y="90">
            {readings[0].label}
          </text>
          <text x="254" y="90" textAnchor="end">
            {readings[readings.length - 1].label}
          </text>
        </g>
      </svg>
      <NumericRangeField
        label={current.label}
        aria-label="Inspect NOAA period"
        aria-valuetext={`${current.label} · ${display(current.value)}`}
        value={selected}
        onChange={select}
        max={readings.length - 1}
        inputClassName="accent-[var(--ws-accent)] touch:h-5"
        valueClassName="font-semibold"
        display={display(current.value)}
      />
    </div>
  )
}

/** Parent keys by region and index so a new selection cannot inherit the old series. */
export function IndexHistory({ region, index }: { region: Region; index: Index }) {
  const [readings, setReadings] = useState<Reading[] | null>(null)
  const [attempt, retry] = useState(0)
  const [years, setYears] = useState('2')
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    // Avoid a duplicate request on a StrictMode remount. Initial map rendering
    // on software WebGL can delay reading the body even after headers arrive.
    const timeout = setTimeout(() => controller.abort(), 60_000)
    async function load() {
      await Promise.resolve()
      if (!active) return
      try {
        const response = await fetch(indexUrl(region, index), { signal: controller.signal })
        if (!response.ok) throw Error('NOAA data unavailable')
        const series = readIndex(await response.text(), region, index)
        if (active) setReadings(series)
      } catch {
        if (active) setReadings([])
      } finally {
        clearTimeout(timeout)
      }
    }
    void load()
    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt, region, index])
  if (!readings) return <InlineAlert loading>Reading NOAA history…</InlineAlert>
  if (!readings.length)
    return (
      <InlineAlert tone="warning">
        NOAA history unavailable.{' '}
        <TextButton
          onClick={() => {
            setReadings(null)
            retry(attempt + 1)
          }}
        >
          Retry
        </TextButton>
      </InlineAlert>
    )
  return (
    <div className="space-y-2">
      <HistoryBars key={years} readings={readings.slice(-12 * Number(years))} index={index} />
      <div className="flex flex-wrap items-center justify-between gap-1">
        <SegmentedControl
          label="NOAA history length"
          size="sm"
          fullWidth={false}
          options={['2', '5', '10'].map((value) => ({ value, label: value + ' yr' }))}
          value={years}
          onChange={setYears}
        />
        <TextButton
          title={`Download all ${readings.length} NOAA periods as a CSV`}
          onClick={() =>
            downloadText(historyCsv(readings, region, index), `noaa-nino-${region}-${index}.csv`, 'text/csv')
          }
        >
          <Download aria-hidden="true" className="size-3.5" /> Full CSV
        </TextButton>
      </div>
    </div>
  )
}
