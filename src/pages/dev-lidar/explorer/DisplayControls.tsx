import { useMemo, type ReactNode } from 'react'
import { ArrowLeftRight, RotateCcw } from 'lucide-react'
import { SidebarSection } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { StyledSelect, NumberField } from '@/components/ui/form-field'
import { Slider } from '@/components/ui/slider'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import { RAMPS, resolveRamp, type Range, type Ramp } from './attributes'
import type { Patch, ViewState } from './viewState'
import { num } from './viewState'
export const SELECT = 'h-8 min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground'
export const ACTION = 'px-2.5 text-xs'

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <SidebarSection
      title={title}
      headingLevel={3}
      actions={action}
      className="space-y-3 px-4 py-3.5 text-xs [&_h3]:text-xs [&_h3]:whitespace-normal"
    >
      {children}
    </SidebarSection>
  )
}
export function Interval({
  label,
  domain,
  value,
  onChange,
  unit = '',
  step,
  showTrack = true,
  values,
}: {
  label: string
  domain: Range
  value: Range | null
  onChange: (next: Range | null) => void
  unit?: string
  step: number
  showTrack?: boolean
  values?: ArrayLike<number>
}) {
  const [lo, hi] = value ?? domain
  const bins = useMemo(() => {
    if (!values || domain[0] === domain[1]) return null
    const counts = new Uint32Array(52)
    for (let i = 0; i < values.length; i++) {
      const t = (values[i] - domain[0]) / (domain[1] - domain[0])
      if (t >= 0 && t <= 1) counts[Math.min(51, Math.floor(t * 52))]++
    }
    const top = Math.max(...counts, 1)
    return Array.from(counts, (n) => n / top)
  }, [values, domain])
  const fmt = step < 0.01 ? 4 : step < 1 ? 2 : 0
  const update = ([a, b]: number[]) => onChange(a === domain[0] && b === domain[1] ? null : [a, b])
  return (
    <div role="group" aria-label={label} className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>
          {label}
          {unit && ' (' + unit + ')'}
        </span>
        <button
          type="button"
          disabled={!value}
          aria-label={'Reset ' + label}
          className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-muted disabled:opacity-40"
          onClick={() => onChange(null)}
        >
          <RotateCcw className="size-3" />
          Reset
        </button>
      </div>
      {bins && (
        <svg
          viewBox="0 0 260 36"
          className="block w-full"
          role="img"
          aria-label={'Distribution of ' + label.toLowerCase() + ' in the entire plot'}
        >
          {bins.map((b, i) => {
            const mid = domain[0] + ((domain[1] - domain[0]) * (i + 0.5)) / bins.length
            return (
              <rect
                key={i}
                x={i * 5}
                width="4"
                y={36 - 36 * b}
                height={36 * b}
                rx="0.7"
                fill={mid < lo || mid > hi ? '#a5b1ba' : '#15958d'}
              />
            )
          })}
        </svg>
      )}
      {showTrack && domain[0] < domain[1] && (
        <Slider
          className="h-5 [&_[role=slider]]:size-4 [&_[role=slider]]:border-teal-600 [&>span:first-child>span]:bg-teal-600"
          value={[lo, hi]}
          thumbLabels={['Lower ' + label, 'Upper ' + label]}
          min={domain[0]}
          max={domain[1]}
          step={step}
          onValueChange={update}
        />
      )}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <NumberField
          label={'Minimum ' + label}
          hideLabel
          value={lo}
          updateOn="commit"
          precision={fmt}
          step={step}
          min={domain[0]}
          max={hi}
          inputClassName="h-8 text-xs tabular-nums md:text-xs"
          onValueChange={(v) => update([v, hi])}
        />
        <span className="text-muted-foreground">to</span>
        <NumberField
          label={'Maximum ' + label}
          hideLabel
          value={hi}
          updateOn="commit"
          precision={fmt}
          step={step}
          min={lo}
          max={domain[1]}
          inputClassName="h-8 text-xs tabular-nums md:text-xs"
          onValueChange={(v) => update([lo, v])}
        />
      </div>
    </div>
  )
}

export function ScaleBar({
  gradient,
  domain,
  format,
  picked,
}: {
  gradient: string
  domain: Range
  format?: (v: number) => string
  /** A source value, before clipping to the colour range. */
  picked?: number | null
}) {
  const fmt = format ?? ((v: number) => num(v, 2))
  const [lo, hi] = domain
  const value =
    picked != null && Number.isFinite(picked) && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo ? picked : null
  const side = value === null ? null : value < lo ? 'Below range' : value > hi ? 'Above range' : null
  const fraction = value === null ? 0 : Math.max(0, Math.min(1, (value - lo) / (hi - lo)))
  const left = fraction * 100 + '%'
  return (
    <div className="min-w-0">
      {value !== null && (
        <div className="relative mb-1 flex text-[11px] leading-4 tabular-nums" role="status" aria-atomic="true">
          <span
            className={
              'relative max-w-full rounded px-1.5 font-semibold [overflow-wrap:anywhere] ' +
              (side ? 'bg-amber-100 text-amber-950' : 'bg-teal-100 text-teal-950')
            }
            style={{ left, transform: 'translateX(-' + left + ')' }}
          >
            <span className="sr-only">Selected value </span>
            {side && side + ' · '}
            {fmt(value)}
          </span>
        </div>
      )}
      <div className="relative h-2.5 rounded-sm" style={{ background: gradient }}>
        {value !== null && (
          <span
            aria-hidden="true"
            className="absolute -inset-y-0.5 w-[3px] -translate-x-1/2 rounded-sm bg-white ring-1 ring-slate-950"
            style={{ left }}
          />
        )}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-1 text-[11px] tabular-nums [overflow-wrap:anywhere]">
        <span>{fmt(lo)}</span>
        {lo !== hi && <span className="text-right">{fmt(hi)}</span>}
      </div>
    </div>
  )
}

export function PaletteControls({
  s,
  patch,
  domain,
  unit = '',
  values,
  allowMask = false,
}: {
  s: ViewState
  patch: Patch
  domain: Range
  unit?: string
  values?: ArrayLike<number>
  allowMask?: boolean
}) {
  const range = s.scale ?? domain
  const changeRange = (scale: Range | null) =>
    patch(allowMask && s.filters.field ? { scale, filters: { ...s.filters, field: scale } } : { scale })
  const scale = useMemo(() => resolveRamp(range, s.ramp, s.reverse), [range, s.ramp, s.reverse])
  const step = domain[1] - domain[0] > 100 ? 1 : domain[1] - domain[0] > 2 ? 0.1 : 0.001
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <StyledSelect
          className={SELECT + ' flex-1'}
          aria-label="Colour palette"
          value={s.ramp}
          onChange={(e) => patch({ ramp: e.target.value as Ramp })}
        >
          {Object.keys(RAMPS).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </StyledSelect>
        <Button
          variant={s.reverse ? 'secondary' : 'outline'}
          size="field"
          touchSize="default"
          className={ACTION}
          aria-pressed={s.reverse}
          title="Reverse palette"
          aria-label="Reverse palette"
          onClick={() => patch({ reverse: !s.reverse })}
        >
          <ArrowLeftRight />
        </Button>
      </div>
      <ScaleBar domain={range} gradient={scale.gradient} format={(v) => num(v, 3) + (unit ? ' ' + unit : '')} />
      {domain[0] < domain[1] && (
        <details className="text-[11px]">
          <summary className="cursor-pointer py-1 font-medium text-teal-800 dark:text-teal-300">
            Adjust colour range
          </summary>
          <div className="space-y-2 pt-1">
            <Interval
              label="Colour limits"
              step={step}
              unit={unit}
              domain={domain}
              value={s.scale}
              onChange={changeRange}
            />
            {values && (
              <Button
                size="field"
                variant="outline"
                touchSize="default"
                className={ACTION + ' w-full'}
                onClick={() => changeRange(numericDomain(values, [0.05, 0.95]))}
              >
                Use 5th–95th percentiles
              </Button>
            )}
            {allowMask && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!s.filters.field}
                  disabled={!s.scale && !s.filters.field}
                  onChange={(e) => patch({ filters: { ...s.filters, field: e.target.checked ? range : null } })}
                />
                Hide outside this range
              </label>
            )}
          </div>
        </details>
      )}
    </div>
  )
}
