import { memo, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { resolveRamp, type Ramp, type Range } from '../../attributes'
import { num } from '../../viewState'
import type { Bin, Distribution, InventoryField } from './distribution'

function rangeLabels([lo, hi]: Range, digits: number) {
  const format = (value: number) => {
    const rounded = num(value, digits)
    return value !== 0 && (rounded === '0' || rounded === '-0') ? String(value) : rounded
  }
  const a = format(lo),
    b = format(hi)
  return lo !== hi && a === b ? [String(lo), String(hi)] : [a, b]
}

export function rangeText(domain: Range | null, unit = '', digits = 3) {
  if (!domain) return 'No values'
  const suffix = unit === '°' ? unit : unit ? ' ' + unit : ''
  const [a, b] = rangeLabels(domain, digits)
  return (domain[0] === domain[1] ? a : a + ' – ' + b) + suffix
}

function share(count: number, total: number) {
  const percent = (100 * count) / total
  if (count > 0 && percent < 0.01) return '<0.01%'
  if (count < total && percent > 99.99) return '>99.99%'
  return num(percent, 2) + '%'
}

export interface ChartProps {
  field: InventoryField
  ramp: Ramp
  reverse: boolean
}

function useBarColours({ field, ramp, reverse }: ChartProps, d: Distribution) {
  return useMemo(() => {
    const scale = d.bins.every((b) => d.colour || b.colour) ? null : resolveRamp(field.colourDomain, ramp, reverse)
    return d.bins.map((b) => b.colour ?? d.colour ?? scale!.colorForValue(b.start / 2 + b.end / 2))
  }, [field, ramp, reverse, d])
}

function Bars({
  data,
  colours,
  width,
  height,
  active,
}: {
  data: Distribution
  colours: string[]
  width: number
  height: number
  active?: number
}) {
  const peak = Math.max(...data.bins.map((b) => b.count), 1)
  const step = width / data.bins.length
  return data.bins.map((bin, i) => {
    const h = bin.count ? Math.max(1, ((height - 1) * bin.count) / peak) : 0
    return (
      <rect
        key={i}
        x={i * step}
        y={height - h}
        width={Math.max(1, step - 1)}
        height={h}
        rx={1}
        opacity={active === undefined || active === i ? 1 : 0.65}
        fill={colours[i]}
      />
    )
  })
}

function MiniSeries({ data, ...props }: ChartProps & { data: Distribution }) {
  const colours = useBarColours(props, data)
  return (
    <svg viewBox="0 0 90 24" preserveAspectRatio="none" style={{ width: 0, flex: '1 1 0%', height: 24 }} aria-hidden>
      <Bars data={data} colours={colours} width={90} height={24} />
    </svg>
  )
}
export const MiniChart = memo(function MiniChart(props: ChartProps) {
  return (
    <span className="flex h-6 w-full min-w-0 items-end gap-0.5">
      {props.field.distributions.map((d, i) => (
        <MiniSeries key={i} {...props} data={d} />
      ))}
    </span>
  )
})

function IdLookup({ data }: { data: Distribution }) {
  const [id, setId] = useState(data.bins[0].start)
  const count = useMemo(() => data.lookup!(id), [data, id])
  return (
    <div className="flex items-center gap-2 border-t pt-2">
      <NumberField
        label="Look up ID"
        value={id}
        onValueChange={setId}
        updateOn="commit"
        precision={0}
        step={1}
        min={0}
        max={2147483647}
        inputClassName="h-8 text-xs md:text-xs"
        className="w-28"
      />
      <output className="mt-4 text-[11px] tabular-nums">
        {num(count)} {count === 1 ? 'return' : 'returns'}
      </output>
    </div>
  )
}

function binText(bin: Bin, d: Distribution, unit: string, digits: number) {
  if (bin.title) return bin.title
  const text = rangeText([bin.start, bin.end], unit, digits)
  return d.integers || bin.start === bin.end || bin === d.bins[d.bins.length - 1] ? text : text.replace(' – ', ' to <')
}

function FocusedChart({ data, ...props }: ChartProps & { data: Distribution }) {
  const { field } = props
  const colours = useBarColours(props, data)
  const [current, setIndex] = useState(() =>
    data.bins.reduce((top, b, i) => (b.count > data.bins[top].count ? i : top), 0),
  )
  const index = Math.min(current, data.bins.length - 1)
  const selected = data.bins[index]
  const domain = data.domain!
  // Keep singleton and neighbouring interval labels consistent for sub-microsecond GPS bins.
  const digits = !data.integers && domain[1] - domain[0] < data.bins.length * 1e-6 ? 17 : 6
  const title = binText(selected, data, field.unit, digits)
  const total = field.missing + field.valid
  const count = num(selected.count) + ' of ' + num(total) + ' returns · ' + share(selected.count, total)
  const endpoints = rangeLabels(domain, digits)
  const label = (data.band ?? field.label) + (field.model ? ' · ' + field.model.label : '')
  const last = data.bins.length - 1
  const move = (next: number) => setIndex(Math.min(last, Math.max(0, next)))
  return (
    <>
      {last > 0 && (
        <div>
          <SizedChart height={64}>
            {(width) => (
              <svg
                width={width}
                height={64}
                role="slider"
                tabIndex={0}
                aria-label={label + ' distribution'}
                aria-valuemin={1}
                aria-valuemax={last + 1}
                aria-valuenow={index + 1}
                aria-valuetext={title + ', ' + count}
                className="block cursor-crosshair touch-pan-y rounded-sm focus-visible:outline focus-visible:outline-teal-500"
                onKeyDown={(event) => {
                  if (event.altKey || event.ctrlKey || event.metaKey) return
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? last
                        : ['ArrowLeft', 'ArrowDown'].includes(event.key)
                          ? index - 1
                          : ['ArrowRight', 'ArrowUp'].includes(event.key)
                            ? index + 1
                            : null
                  if (next !== null) {
                    event.preventDefault()
                    move(next)
                  }
                }}
                onPointerMove={(event) => {
                  if (event.pointerType === 'mouse')
                    move(
                      Math.floor(
                        ((event.clientX - event.currentTarget.getBoundingClientRect().left) / width) * (last + 1),
                      ),
                    )
                }}
                onPointerDown={(event) =>
                  move(
                    Math.floor(
                      ((event.clientX - event.currentTarget.getBoundingClientRect().left) / width) * (last + 1),
                    ),
                  )
                }
              >
                <rect
                  x={(width * index) / (last + 1)}
                  y={0}
                  width={width / (last + 1)}
                  height={64}
                  rx={2}
                  className="fill-teal-600/15"
                />
                <Bars data={data} colours={colours} width={width} height={63} active={index} />
              </svg>
            )}
          </SizedChart>
          <div className="mt-1 flex justify-between gap-2 text-[10px] tabular-nums text-muted-foreground">
            {data.distinct !== undefined ? (
              <>
                <span>{data.other ? 'Top ' + data.bins.length + ' by count' : 'Most frequent first'}</span>
                <span>{num(data.distinct)} distinct</span>
              </>
            ) : (
              <>
                <span>{endpoints[0]}</span>
                <span>{endpoints[1]}</span>
              </>
            )}
          </div>
        </div>
      )}
      <div className="flex items-center gap-1.5">
        {last > 0 && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Previous bar"
            className="shrink-0"
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <ChevronLeft />
          </Button>
        )}
        <output className="flex-1 text-center text-[11px] leading-4 tabular-nums">
          <span className="block break-words font-medium">{title}</span>
          <span className="text-muted-foreground">{count}</span>
        </output>
        {last > 0 && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Next bar"
            className="shrink-0"
            disabled={index === last}
            onClick={() => move(index + 1)}
          >
            <ChevronRight />
          </Button>
        )}
      </div>
      {data.lookup && (
        <>
          <p className="text-[11px] tabular-nums text-muted-foreground">
            Other {num(data.distinct! - data.bins.length)} values · {num(data.other!)} returns
          </p>
          <IdLookup data={data} />
        </>
      )}
    </>
  )
}

export function DistributionView(props: ChartProps) {
  const { field } = props
  const [band, setBand] = useState('Red')
  const data = field.distributions.find((d) => d.band === band) ?? field.distributions[0]
  return (
    <>
      {field.key === 'rgb' && (
        <SegmentedControl
          size="sm"
          label="Colour band"
          value={band}
          onChange={setBand}
          options={field.distributions.map((d) => ({ value: d.band!, label: d.band! }))}
        />
      )}
      <FocusedChart key={data.band} {...props} data={data} />
    </>
  )
}
