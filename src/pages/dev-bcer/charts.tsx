import { liveMarks } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Text,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatValue } from '@/lib/bcer/data'

// Recharts supplies scales and interactions. GraphKit draws the series in both themes.
const AXIS_TICK = { fontSize: 11, fill: 'currentColor' }
const TOOLTIP_STYLE = {
  background: 'hsl(var(--background))',
  color: 'hsl(var(--foreground))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 8,
  fontSize: 12,
}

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

function ChartFrame({ height, label, children }: { height: number; label: string; children: ReactNode }) {
  return (
    <div className="w-full min-w-0 text-muted-foreground" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        {children as never}
      </ResponsiveContainer>
    </div>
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
  height?: number
  angle?: number
}) {
  return (
    <>
      <ChartFrame height={height} label={label}>
        <BarChart data={data as ChartPoint[]} margin={{ top: 8, right: 8, bottom: angle ? 24 : 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" opacity={0.15} />
          <XAxis
            {...liveMarks.axis}
            dataKey="label"
            tick={AXIS_TICK}
            angle={-angle}
            tickMargin={angle ? 9 : 5}
            textAnchor={angle ? 'end' : 'middle'}
            height={angle ? 44 : 24}
            minTickGap={8}
          />
          <YAxis {...liveMarks.axis} tick={AXIS_TICK} tickFormatter={compact} width={48} />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value) => [`${formatValue(Number(value), 1)} ${unit}`, '']}
            separator=""
          />
          <Bar shape={liveMarks.bar} dataKey="value" fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ChartFrame>
      <AnalysisFigureButton
        build={() =>
          plots.categories(
            label,
            unit,
            data.map((d) => d.label),
            [{ name: label, color, values: data.map((d) => d.value) }],
          )
        }
      />
    </>
  )
}

export interface LineSpec {
  key: string
  name: string
  color: string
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
  height?: number
}) {
  return (
    <>
      <ChartFrame height={height} label={label}>
        <LineChart
          data={data as Array<Record<string, number | string | null>>}
          margin={{ top: 8, right: 12, bottom: 4, left: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} />
          <XAxis
            {...liveMarks.axis}
            dataKey={xKey}
            tick={AXIS_TICK}
            tickFormatter={formatX}
            minTickGap={24}
            height={xLabel ? 48 : 30}
            label={
              xLabel
                ? { value: xLabel, position: 'insideBottom', offset: 6, fontSize: 10, fill: 'currentColor' }
                : undefined
            }
          />
          <YAxis {...liveMarks.axis} tick={AXIS_TICK} tickFormatter={compact} width={48} />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            labelFormatter={(value) => formatX(value as number | string)}
            formatter={(value, name) => [`${formatValue(Number(value), 2)} ${unit}`, name]}
          />
          {lines.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
          {lines.map((line) => (
            <Line
              shape={liveMarks.line}
              key={line.key}
              type="monotone"
              dataKey={line.key}
              name={line.name}
              stroke={line.color}
              dot={false}
              strokeWidth={2}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartFrame>
      <AnalysisFigureButton
        build={() =>
          plots.lines(
            label,
            xLabel || 'Period',
            unit,
            lines.map((l) => ({
              name: l.name,
              color: l.color,
              points: data.map((d, i) => [i, typeof d[l.key] === 'number' ? Number(d[l.key]) : null] as const),
            })),
            (i) => formatX(data[i][xKey] ?? ''),
          )
        }
      />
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
  height?: number
}) {
  return (
    <>
      <ChartFrame height={height} label={label}>
        <BarChart
          data={data as Array<Record<string, number | string | null>>}
          margin={{ top: 8, right: 8, bottom: 4, left: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" opacity={0.15} />
          <XAxis {...liveMarks.axis} dataKey="label" tick={AXIS_TICK} tickMargin={5} minTickGap={8} />
          <YAxis {...liveMarks.axis} tick={AXIS_TICK} tickFormatter={compact} width={48} />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value, name) => [`${formatValue(Number(value), 1)} ${unit}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {bars.map((bar) => (
            <Bar
              shape={liveMarks.bar}
              key={bar.key}
              dataKey={bar.key}
              name={bar.name}
              fill={bar.color}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartFrame>
      <AnalysisFigureButton
        build={() =>
          plots.categories(
            label,
            unit,
            data.map((d) => String(d.label)),
            bars.map((b) => ({
              name: b.name,
              color: b.color,
              values: data.map((d) => (typeof d[b.key] === 'number' ? Number(d[b.key]) : null)),
            })),
          )
        }
      />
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
}: {
  data: readonly RankedPoint[]
  color: string
  label: string
  unit?: string
  onSelect?: (key: string) => void
  /** Values are fractions shown as percentages (a gas composition). */
  percent?: boolean
}) {
  const height = Math.max(120, data.length * 30 + 38)
  return (
    <>
      <ChartFrame height={height} label={label}>
        <BarChart data={data as RankedPoint[]} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="currentColor" opacity={0.15} />
          <XAxis
            {...liveMarks.axis}
            type="number"
            tick={AXIS_TICK}
            tickFormatter={(value: number) => (percent ? `${formatValue(value * 100, 0)}%` : compact(value))}
          />
          <YAxis
            {...liveMarks.axis}
            dataKey="label"
            type="category"
            width={128}
            interval={0}
            tick={({ x, y, payload }) => (
              <g>
                <title>{payload.value}</title>
                <Text
                  x={x}
                  y={y}
                  width={118}
                  textAnchor="end"
                  verticalAnchor="middle"
                  maxLines={2}
                  style={{ fontSize: 10 }}
                  fill="currentColor"
                >
                  {payload.value}
                </Text>
              </g>
            )}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            cursor={{ fill: 'currentColor', opacity: 0.06 }}
            formatter={(value) => [
              percent ? `${formatValue(Number(value) * 100, 3)}%` : `${formatValue(Number(value), 1)} ${unit}`.trim(),
              '',
            ]}
            separator=""
          />
          <Bar
            shape={liveMarks.bar}
            dataKey="value"
            radius={[0, 3, 3, 0]}
            isAnimationActive={false}
            cursor={onSelect ? 'pointer' : undefined}
            onClick={
              onSelect ? (entry: { payload?: RankedPoint }) => entry.payload && onSelect(entry.payload.key) : undefined
            }
          >
            {data.map((item) => (
              <Cell key={item.key} fill={item.color ?? color} />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>
      <AnalysisFigureButton
        build={() =>
          plots.categories(
            label,
            percent ? '%' : unit,
            data.map((d) => d.label),
            [{ name: label, color, values: data.map((d) => (percent ? 100 * d.value : d.value)) }],
          )
        }
      />
    </>
  )
}
