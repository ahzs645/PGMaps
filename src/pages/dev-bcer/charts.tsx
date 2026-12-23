import { CartesianChart } from '@/components/CartesianChart'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useState, type ReactNode } from 'react'
import { formatValue } from '@/lib/bcer/data'

/** A pane's chart takes the pane's height; a number keeps a fixed one. */
type ChartHeight = number | 'fill'
const chartSize = (height: ChartHeight) =>
  height === 'fill'
    ? { menu: 'flex min-h-0 min-w-0 flex-1 basis-0 flex-col', chart: undefined }
    : { menu: undefined, chart: height }
/** The least height of a ranked bar that still reads with its label. */
const RANKED_ROW_PX = 18

const compact = (value: number) =>
  new Intl.NumberFormat('en-CA', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

/** A titled card around a chart or table. */
export function Panel({
  title,
  aside,
  children,
  className = '',
}: {
  title: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`min-w-0 rounded-xl border bg-card p-3 ${className}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

export interface ChartPoint {
  label: string
  value: number | null
}

/** Vertical bars over labelled periods (fiscal years, calendar years). */
export function ColumnChart({
  data,
  color,
  unit,
  label,
  height = 240,
  angle = 0,
}: {
  data: readonly ChartPoint[]
  color: string
  unit: string
  label: string
  height?: ChartHeight
  angle?: number
}) {
  return (
    <>
      <FigureMenu
        className={chartSize(height).menu}
        build={() =>
          plots.categories(
            label,
            unit,
            data.map((d) => d.label),
            [{ name: label, color, values: data.map((d) => d.value) }],
          )
        }
      >
        <CartesianChart
          height={chartSize(height).chart}
          label={label}
          angle={angle}
          labels={data.map((d) => d.label)}
          formatTick={compact}
          formatValue={(value) => `${formatValue(value, 1)} ${unit}`.trim()}
          series={[{ id: 'value', label, color, kind: 'bar', values: data.map((d) => d.value) }]}
        />
      </FigureMenu>
    </>
  )
}

export interface LineSpec {
  key: string
  name: string
  color: string
}

/** The on-screen legend and the editable copy use the same visible series. */
function useVisibility(items: readonly LineSpec[]) {
  const [hidden, setHidden] = useState<string[]>([])
  const visible = items.filter((item) => !hidden.includes(item.key))
  const show = visible.length ? visible : items
  function onVisibilityChange(id: string, enabled: boolean) {
    const retained = items.filter((item) => !show.includes(item) && item.key !== id).map((item) => item.key)
    setHidden(enabled ? retained : [...retained, id])
  }
  return { show, onVisibilityChange }
}

/** Lines over a numeric or labelled x axis, e.g. months from first production. */
export function SeriesChart({
  data,
  xKey,
  lines,
  unit,
  label,
  xLabel,
  formatX = (value) => String(value),
  height = 240,
}: {
  data: ReadonlyArray<Record<string, number | string | null>>
  xKey: string
  lines: readonly LineSpec[]
  unit: string
  label: string
  xLabel?: string
  formatX?: (value: number | string) => string
  height?: ChartHeight
}) {
  const { show, onVisibilityChange } = useVisibility(lines)
  return (
    <>
      <FigureMenu
        className={chartSize(height).menu}
        build={() => ({
          ...plots.lines(
            label,
            xLabel || 'Period',
            unit,
            show.map((l) => ({
              name: l.name,
              color: l.color,
              points: data.map((d, i) => [i, typeof d[l.key] === 'number' ? Number(d[l.key]) : null] as const),
            })),
            (i) => formatX(data[i][xKey] ?? ''),
          ),
          verticalGrid: true,
          zeroBaseline: true,
        })}
      >
        <CartesianChart
          height={chartSize(height).chart}
          label={label}
          onVisibilityChange={onVisibilityChange}
          labels={data.map((d) => formatX(d[xKey] ?? ''))}
          formatTick={compact}
          formatValue={(value) => `${formatValue(value, 2)} ${unit}`.trim()}
          xTitle={xLabel}
          series={lines.map((item) => ({
            id: item.key,
            label: item.name,
            color: item.color,
            kind: 'line',
            hidden: !show.includes(item),
            curve: 'monotone',
            values: data.map((d) => (typeof d[item.key] === 'number' ? Number(d[item.key]) : null)),
          }))}
        />
      </FigureMenu>
    </>
  )
}

/** Side-by-side bars per period, e.g. oil and condensate by fiscal year. */
export function GroupedColumnChart({
  data,
  bars,
  unit,
  label,
  height = 240,
}: {
  data: ReadonlyArray<Record<string, number | string | null>>
  bars: readonly LineSpec[]
  unit: string
  label: string
  height?: ChartHeight
}) {
  const { show, onVisibilityChange } = useVisibility(bars)
  return (
    <>
      <FigureMenu
        className={chartSize(height).menu}
        build={() =>
          plots.categories(
            label,
            unit,
            data.map((d) => String(d.label)),
            show.map((b) => ({
              name: b.name,
              color: b.color,
              values: data.map((d) => (typeof d[b.key] === 'number' ? Number(d[b.key]) : null)),
            })),
          )
        }
      >
        <CartesianChart
          height={chartSize(height).chart}
          label={label}
          onVisibilityChange={onVisibilityChange}
          labels={data.map((d) => String(d.label))}
          formatTick={compact}
          formatValue={(value) => `${formatValue(value, 1)} ${unit}`.trim()}
          series={bars.map((item) => ({
            id: item.key,
            label: item.name,
            color: item.color,
            kind: 'bar',
            hidden: !show.includes(item),

            values: data.map((d) => (typeof d[item.key] === 'number' ? Number(d[item.key]) : null)),
          }))}
        />
      </FigureMenu>
    </>
  )
}

export interface RankedPoint {
  key: string
  label: string
  value: number
  color?: string
}

/** Horizontal ranked bars; a bar with `onSelect` opens that row (an area, an operator). */
export function RankedChart({
  data,
  color,
  label,
  unit = '',
  onSelect,
  percent = false,
  height = Math.max(120, data.length * 30 + 38),
}: {
  data: readonly RankedPoint[]
  color: string
  label: string
  unit?: string
  onSelect?: (key: string) => void
  /** Values are fractions shown as percentages (a gas composition). */
  percent?: boolean
  /** Every row at its full height by default; `fill` shows the leading rows its pane has room for. */
  height?: ChartHeight
}) {
  return (
    <>
      <FigureMenu
        className={chartSize(height).menu}
        build={() =>
          plots.categories(
            label,
            percent ? '%' : unit,
            data.map((d) => d.label),
            [
              {
                name: label,
                color,
                colors: data.map((d) => d.color),
                values: data.map((d) => (percent ? 100 * d.value : d.value)),
              },
            ],
            true,
          )
        }
      >
        <CartesianChart
          height={chartSize(height).chart}
          label={label}
          horizontal
          minRowHeight={height === 'fill' ? RANKED_ROW_PX : undefined}
          labels={data.map((d) => d.label)}
          formatTick={(v) => (percent ? `${formatValue(v, 0)}%` : compact(v))}
          formatValue={(v) => (percent ? `${formatValue(v, 3)}%` : `${formatValue(v, 1)} ${unit}`.trim())}
          series={[
            {
              id: 'value',
              kind: 'bar',
              label,
              color,
              colors: data.map((d) => d.color),
              values: data.map((d) => (percent ? 100 * d.value : d.value)),
            },
          ]}
          onSelect={onSelect ? (i) => onSelect(data[i].key) : undefined}
        />
      </FigureMenu>
    </>
  )
}
