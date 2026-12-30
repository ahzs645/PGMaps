import { useEffect, useState } from 'react'
import { TimeSeriesChart, type NumericRange } from '@pgmaps/geo-toolkit/visualizations/react'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { tickIndexes } from '../time'
import { stationPm25, type SmokeRun } from './cams'
import { loadHistory, utc, type AirStation } from './stations'

const observed = { id: 'pm25', label: 'Observed', color: 'var(--ws-cyan)' }
const model = { id: 'cams', label: 'CAMS estimate', color: 'var(--ws-amber)' }

/** Mounted only after a station and its history have been explicitly selected. */
export default function History({ station, smoke }: { station: AirStation; smoke?: SmokeRun }) {
  const [history, setHistory] = useState<Awaited<ReturnType<typeof loadHistory>>>()
  const [range, setRange] = useState<NumericRange>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadHistory(station.id, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setHistory(data)
      },
      () => {
        if (!controller.signal.aborted) setHistory([])
      },
    )
    return () => controller.abort()
  }, [station.id])

  if (!history) return <InlineAlert loading>Reading hourly PM2.5…</InlineAlert>
  if (!history.length)
    return <InlineAlert tone="warning">Hourly PM2.5 history is unavailable at this station.</InlineAlert>
  const rows = history.map((row) => ({
    ...row,
    cams: stationPm25(smoke, station, row.x, row.pm25),
  }))
  const values = rows.flatMap((row) => (row.pm25 === null ? [] : [row.pm25]))
  const matched = rows.flatMap((row) => (row.cams === null ? [] : [row.cams]))
  const series = matched.length ? [observed, smoke?.replay ? { ...model, label: 'CAMS replay' } : model] : [observed]
  const end = rows[rows.length - 1].x
  const visible = rows.filter((row) => !range || (row.x >= range[0] && row.x <= range[1]))
  const ticks = tickIndexes(visible.length, 3).map((i) => visible[i].x)
  return (
    <div className="space-y-1 text-[11px] text-muted-foreground">
      <p>{values.length} of 24 hours reported · µg/m³</p>
      <p>Ending {utc(end)}</p>
      {smoke &&
        !!values.length &&
        (matched.length ? (
          <p className="flex flex-wrap gap-x-3">
            <span style={{ color: observed.color }}>Observed</span>
            <span style={{ color: model.color }}>
              {series[1].label} · {matched.length} matched
            </span>
          </p>
        ) : (
          <p>No CAMS estimates match these observation hours.</p>
        ))}
      {!!values.length && (
        <TimeSeriesChart
          label={`Observed hourly PM2.5 at ${station.name}, µg/m³. ${matched.length ? 'Includes matched CAMS estimates. ' : ''}Drag to zoom.`}
          rows={rows}
          series={series}
          range={range}
          onRange={setRange}
          height={170}
          showPoints
          yAxis={{ width: 32 }}
          yDomain={[0, Math.max(5, Math.ceil(Math.max(...values, ...matched) / 5) * 5)]}
          xAxis={{ ticks, format: (x: number) => new Date(x).toISOString().slice(11, 16) }}
          formatTooltipX={utc}
          formatValue={(v: number) => `${v.toFixed(1)} µg/m³`}
        />
      )}
      {range && <TextButton onClick={() => setRange(null)}>Reset chart zoom</TextButton>}
      {/* The plotted values otherwise appear only in a hover tooltip. */}
      <table className="sr-only">
        <caption>{station.name} hourly PM2.5 in µg/m³</caption>
        <thead>
          <tr>
            <th scope="col">Hour ending</th>
            {series.map((item) => (
              <th key={item.id} scope="col">
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.x}>
              <th scope="row">{utc(row.x)}</th>
              <td>{row.pm25?.toFixed(1) ?? 'No reading'}</td>
              {!!matched.length && <td>{row.cams?.toFixed(1) ?? 'No match'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
