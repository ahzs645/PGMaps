import { FigureMenu } from '@/components/FigureMenu'
import { panelsFigure, axisLabels } from '@/lib/analysisFigures'
import * as plots from '@/lib/plotExport'
import { memo, useMemo, useState } from 'react'
import {
  TimeSeriesChart,
  TimelineColumnChart,
  regularColumns,
  type ChartReference,
  type ChartSeries,
  type NumericRange,
} from '@pgmaps/geo-toolkit/visualizations/react'
import { SeriesLegend } from '@pgmaps/geo-toolkit/ui'
import { PaneChart } from '@/components/ui/pane-chart'
import { ListState } from '@/components/ui/result-list'
import { InlineAlert } from '@/components/ui/map-panels'
import { useRead } from '@/lib/state/web/hooks'
import { historyAtom } from './state/air'
import { historyFields, historyRows, maxObserved } from './dashboard'
import { aqhiColor, AQHI_COLORS } from '@/lib/airQuality/aqhi'
import { fieldLabel, fieldUnit, OBJECTIVES } from './views'
import { dayTick, hourTip } from './time'

const HOUR = 3_600_000
const SERIES_COLORS = ['#2b8cbe', '#d95f02', '#7570b3', '#1b9e77', '#e7298a', '#66a61e']
const MAX_SERIES = 4

const aqhiTicks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const aqhiTick = (value: number) => (value >= 11 ? '10+' : String(value))

/** The AQHI area's 30 days, as the source's AQHI page draws them: one column per hour in its class colour. */
export const AreaHistory = memo(function AreaHistory({ id }: { id: string }) {
  const read = useRead(historyAtom(id))
  const [range, setRange] = useState<NumericRange>(null)
  const history = read.data
  const rows = useMemo(() => {
    if (!history) return []
    const field = history.fields.includes('AQHI_INT') ? 'AQHI_INT' : 'AQHI'
    const observations = history.records.map((r) => {
      const value = r.values[field]
      return { x: r.x, y: value == null ? null : Math.min(11, Math.max(1, Math.round(value))) }
    })
    return regularColumns(observations, HOUR)
  }, [history])
  const missing = rows.filter((r) => r.y == null).length
  return (
    <section aria-label="AQHI history" className="space-y-2">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Hourly AQHI, last 30 days</h3>
        {rows.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {missing ? `${missing} ${missing === 1 ? 'hour' : 'hours'} missing (hatched)` : 'No missing hours'}
          </span>
        )}
      </header>
      <ListState loading={read.loading && !history} loadingLabel="Reading history…" className="min-h-[260px]">
        {read.error && !history ? (
          <InlineAlert tone="error" title="History unavailable">
            {read.error}
          </InlineAlert>
        ) : (
          <PaneChart>
            <FigureMenu
              build={() =>
                plots.lines(
                  'Hourly AQHI',
                  'Time',
                  'AQHI',
                  [
                    {
                      name: 'AQHI (11 means 10+)',
                      points: rows.filter((r) => !range || (r.x >= range[0] && r.x <= range[1])).map((r) => [r.x, r.y]),
                    },
                  ],
                  (x) => new Date(x).toISOString().slice(0, 16),
                )
              }
            >
              <TimelineColumnChart
                label="Hourly AQHI"
                rows={rows}
                colorFor={(value) => aqhiColor(value) ?? AQHI_COLORS[0]}
                range={range}
                onRange={setRange}
                height={260}
                yDomain={[0, 11]}
                yAxis={{ ticks: aqhiTicks, format: aqhiTick, width: 34 }}
                xAxis={{ time: true, format: dayTick }}
                formatTooltipX={hourTip}
                formatValue={aqhiTick}
                missingLabel="No AQHI this hour"
              />
            </FigureMenu>
          </PaneChart>
        )}
      </ListState>
    </section>
  )
})

/**
 * A station's 30 days of hourly readings with up to four measurements at once. Objective lines come from
 * the same table as the map; gaps stay gaps. Wind direction is left out of the lines: an angle that wraps
 * through north is not a line.
 */
export const StationHistory = memo(function StationHistory({
  id,
  initialField,
}: {
  id: string
  initialField?: string
}) {
  const read = useRead(historyAtom(id))
  const [range, setRange] = useState<NumericRange>(null)
  const history = read.data
  const fields = useMemo(() => (history ? historyFields(history) : []), [history])
  const [picked, setPicked] = useState<string[] | null>(null)
  const chosen = useMemo(() => {
    const wanted = picked ?? (initialField && fields.includes(initialField) ? [initialField] : fields.slice(0, 1))
    return wanted.filter((field) => fields.includes(field))
  }, [picked, initialField, fields])
  const unitFor = (field: string) => fieldUnit(field) || fieldLabel(field)
  const units = new Set(chosen.map(unitFor))
  const series: ChartSeries[] = chosen.map((field) => ({
    id: field,
    label: `${fieldLabel(field)}${fieldUnit(field) ? ` (${fieldUnit(field)})` : ''}`,
    color: SERIES_COLORS[fields.indexOf(field) % SERIES_COLORS.length],
  }))
  const rows = useMemo(() => (history ? historyRows(history, chosen) : []), [history, chosen])
  const references: ChartReference[] = chosen.flatMap((field) => {
    const objective = OBJECTIVES[field]
    if (!objective || !history) return []
    const max = maxObserved(history, field)
    return [
      {
        id: field,
        value: objective.value,
        label: `${fieldLabel(field)} objective ${objective.value} ${objective.unit}`,
        color: '#dc2626',
        // Keep the line in view when the readings come within a fifth of it, as the source's first draw did.
        extendScale: max != null && max >= objective.value * 0.8,
      },
    ]
  })
  const groups = [...units].map((unit) => ({
    unit,
    lines: series.filter((item) => unitFor(item.id) === unit),
    guides: references.filter((item) => unitFor(item.id) === unit),
  }))
  // Reference guides use the left scale. Two independent objectives or three or
  // more units need linked panels so each guide stays with its measurement.
  const right = groups.length === 2 ? [...groups].reverse().find((group) => !group.guides.length) : undefined
  const panels = groups.filter((group) => group !== right)
  const toggle = (field: string) => {
    const next = chosen.includes(field) ? chosen.filter((f) => f !== field) : [...chosen, field].slice(-MAX_SERIES)
    setPicked(next.length ? next : chosen)
  }
  return (
    <section aria-label="Station history" className="space-y-2">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Hourly readings, last 30 days</h3>
        {panels.length > 1 && <span className="text-xs text-muted-foreground">Linked time range</span>}
      </header>
      <ListState loading={read.loading && !history} loadingLabel="Reading history…" className="min-h-[270px]">
        {read.error && !history ? (
          <InlineAlert tone="error" title="History unavailable">
            {read.error}
          </InlineAlert>
        ) : (
          <>
            {history && !fields.length ? (
              <InlineAlert>No measurements are available to plot for this station.</InlineAlert>
            ) : history && initialField && !fields.includes(initialField) ? (
              <InlineAlert tone="info">
                {fieldLabel(initialField)} is unavailable in this station’s history. Showing{' '}
                {chosen.map(fieldLabel).join(', ')}.
              </InlineAlert>
            ) : null}
            <SeriesLegend
              label="Measurements"
              items={fields.map((field) => ({
                id: field,
                label: fieldLabel(field),
                color: SERIES_COLORS[fields.indexOf(field) % SERIES_COLORS.length],
                visible: chosen.includes(field),
                detail: fieldUnit(field),
              }))}
              onToggle={toggle}
            />
            <PaneChart>
              <FigureMenu
                build={() => {
                  const selected = rows.filter((row) => !range || (row.x >= range[0] && row.x <= range[1]))
                  return panelsFigure(
                    'Hourly observations',
                    'UTC',
                    groups.map(({ unit, lines, guides }) => ({
                      label:
                        groups.length === 1
                          ? 'Hourly observations'
                          : lines.map((item) => fieldLabel(item.id)).join(', '),
                      unit,
                      references: guides,
                      series: lines.map((item) => ({
                        name: item.label,
                        color: item.color,
                        points: selected.map((row) => ({ x: row.x, y: row[item.id] ?? null })),
                      })),
                    })),
                    {
                      ticks: axisLabels(
                        selected.map((row) => row.x),
                        (x) => new Date(x).toISOString().slice(0, 16),
                      ),
                    },
                    'Station ' + id + ' · selected observations in UTC',
                  )
                }}
                disabled={!groups.length}
              >
                {panels.map(({ unit, lines, guides }) => {
                  const visible = right
                    ? [...lines, ...right.lines.map((item) => ({ ...item, axis: 'right' as const }))]
                    : lines
                  return (
                    <TimeSeriesChart
                      key={unit}
                      label={`Hourly ${visible.map((item) => fieldLabel(item.id)).join(', ')}`}
                      rows={rows}
                      series={visible}
                      range={range}
                      onRange={setRange}
                      height={270}
                      references={guides}
                      xAxis={{ time: true, format: dayTick }}
                      yAxis={{ label: unit }}
                      rightAxis={right && { label: right.unit, width: 68 }}
                      formatTooltipX={hourTip}
                      empty="No readings in this file."
                    />
                  )
                })}
              </FigureMenu>
            </PaneChart>
          </>
        )}
      </ListState>
    </section>
  )
})
