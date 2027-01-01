import { useId, type ReactNode } from 'react'
import { ChartViewport, SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { ACTION, SELECT } from '../../DisplayControls'
import { num } from '../../viewState'
import { COLORS, SIDES, YEARS } from './Distribution'
import type { SurveyPair } from './dateData'
import { useDateChoice } from './dateSession'
import { BAND_HEIGHT, MEASURES, profileLevel, profileLimit, type Measure, type Profiles } from './dateVoxels'

const measures = Object.keys(MEASURES) as Measure[]
const compact = new Intl.NumberFormat('en-CA', { notation: 'compact', maximumFractionDigits: 2 })
const interval = (level: number) => level * BAND_HEIGHT + ' to < ' + (level + 1) * BAND_HEIGHT + ' m'

function label(value: number | undefined, key: Measure, difference = false) {
  if (value === undefined) return 'No band'
  const sign = difference && value > 0 ? '+' : ''
  if (key !== 'share') return sign + num(value)
  return sign + num(value, Math.abs(value) < 0.01 ? 5 : 2) + (difference ? ' pp' : '%')
}

interface ChartProps {
  data: Profiles
  first: number
  active: number
  measure: Measure
  select: (level: number) => void
}

/** Mirror two histograms at a common zero, with native half-metre bands running upwards. */
function ProfileChart({ data, first, active, measure, select }: ChartProps) {
  const stripe = useId()
  const { sides, length } = data
  const limit = profileLimit(data, measure, first)
  const top = 10,
    bottom = 24
  const labels = SIDES.map((side) => YEARS[side] + ' ' + label(sides[side].bands[active]?.[measure], measure))
  return (
    <ChartViewport className="min-h-[355px] min-w-0 flex-1" minHeight={355}>
      {(height) => (
        <SizedChart height={height}>
          {(width) => {
            const middle = width / 2,
              across = Math.max(1, middle - 37)
            const step = (height - top - bottom) / (length - first)
            const y = (level: number) => top + (length - level) * step
            const axis = [
              first,
              ...Array.from({ length: Math.floor(length / 10) }, (_, i) => (i + 1) * 10).filter(
                (n) => n > first + 2 && n < length - 2,
              ),
              length,
            ]
            const inspect = (target: HTMLDivElement, clientY: number) => {
              const relative = (clientY - target.getBoundingClientRect().top - top) / (height - top - bottom)
              select(profileLevel(relative, first, length))
            }
            return (
              <div
                role="slider"
                aria-orientation="vertical"
                tabIndex={0}
                aria-label="Height band above the digital terrain model"
                aria-valuenow={active}
                aria-valuemin={first}
                aria-valuemax={length - 1}
                aria-valuetext={[interval(active), MEASURES[measure], ...labels].join(' · ')}
                className="h-full cursor-crosshair select-none focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-white"
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse') inspect(e.currentTarget, e.clientY)
                }}
                onClick={(e) => {
                  if (e.detail) inspect(e.currentTarget, e.clientY)
                }}
                onKeyDown={(e) => {
                  const targets: Record<string, number> = {
                    Home: first,
                    End: length - 1,
                    ArrowUp: active + 1,
                    ArrowDown: active - 1,
                    ArrowRight: active + 1,
                    ArrowLeft: active - 1,
                    PageUp: active + 10,
                    PageDown: active - 10,
                  }
                  const to = targets[e.key]
                  if (typeof to !== 'number') return
                  e.preventDefault()
                  select(Math.max(first, Math.min(length - 1, to)))
                }}
              >
                <svg width={width} height={height} aria-hidden className="block text-[10px] tabular-nums">
                  <defs>
                    <pattern id={stripe} width={6} height={6} patternUnits="userSpaceOnUse">
                      <path d="M-1 1L1 -1 M0 6L6 0 M5 7L7 5" stroke="#718498" strokeOpacity="0.5" />
                    </pattern>
                  </defs>
                  <rect
                    x={5}
                    y={y(active + 1)}
                    width={Math.max(1, width - 10)}
                    height={step}
                    fill="#ffffff"
                    opacity={0.14}
                  />
                  {axis.map((i) => (
                    <g key={i}>
                      <path
                        d={'M12 ' + y(i) + 'H' + (middle - 22) + 'M' + (middle + 22) + ' ' + y(i) + 'H' + (width - 12)}
                        stroke="#587485"
                        strokeOpacity="0.5"
                      />
                      <text x={middle} y={y(i) + 3} textAnchor="middle" fill="#d7e6f0">
                        {i * BAND_HEIGHT} m
                      </text>
                    </g>
                  ))}
                  {SIDES.map((side) => {
                    const direction = side ? 1 : -1,
                      zero = middle + direction * 24
                    const { bands } = sides[side]
                    const gap = Math.min(1, step * 0.18)
                    return (
                      <g key={side}>
                        {(width > 550 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]).map((portion) => {
                          const x = zero + direction * portion * across
                          return (
                            <g key={portion}>
                              <line
                                x1={x}
                                x2={x}
                                y1={top}
                                y2={height - bottom}
                                stroke="#879da9"
                                opacity={portion ? 0.22 : 0.8}
                              />
                              <text
                                x={x}
                                y={height - 6}
                                fill="#c5d5df"
                                textAnchor={portion === 1 ? (side ? 'end' : 'start') : 'middle'}
                              >
                                {compact.format(portion * limit)}
                                {measure === 'share' ? '%' : ''}
                              </text>
                            </g>
                          )
                        })}
                        {bands.length < length && (
                          <g>
                            <rect
                              x={side ? zero : zero - across}
                              y={top}
                              width={across}
                              height={step * (length - bands.length)}
                              fill={'url(#' + stripe + ')'}
                            />
                            {step * (length - bands.length) > 14 && (
                              <text
                                x={zero + (direction * across) / 2}
                                textAnchor="middle"
                                fill="white"
                                y={top + (step * (length - bands.length)) / 2 + 3}
                              >
                                No band
                              </text>
                            )}
                          </g>
                        )}
                        {bands.map((band, i) => {
                          if (i < first) return null
                          const size = (across * band[measure]) / limit
                          return (
                            <rect
                              key={i}
                              x={side ? zero : zero - size}
                              y={y(i + 1) + gap / 2}
                              width={size}
                              height={step - gap}
                              fill={i === active ? 'white' : COLORS[side]}
                              opacity={i === active ? 1 : 0.93}
                            />
                          )
                        })}
                        <path
                          d={[
                            'M',
                            zero - direction * 7,
                            y(active + 0.5) - 3,
                            'l',
                            direction * 5,
                            3,
                            -direction * 5,
                            3,
                            'Z',
                          ].join(' ')}
                          fill="white"
                        />
                      </g>
                    )
                  })}
                </svg>
              </div>
            )
          }}
        </SizedChart>
      )}
    </ChartViewport>
  )
}

function Accounting({ data }: { data: Profiles }) {
  const summaries = data.sides.map((s) => s.summary)
  const row = (title: string, get: (s: Profiles['sides'][number]['summary']) => number | string) => (
    <tr className="border-b border-border/60">
      <th scope="row" className="py-1 text-left font-normal text-muted-foreground">
        {title}
      </th>
      {summaries.map((s, i) => {
        const v = get(s)
        return (
          <td key={i} className="whitespace-nowrap pl-2">
            {typeof v === 'string' ? v : num(v)}
          </td>
        )
      })}
    </tr>
  )
  return (
    <table className="w-full text-right text-[11px] leading-4 tabular-nums">
      <caption className="pb-1.5 text-left text-xs font-semibold">Whole-flight accounting</caption>
      <thead>
        <tr>
          <th scope="col" className="text-left font-medium">
            Source totals
          </th>
          {YEARS.map((year) => (
            <th scope="col" key={year}>
              {year}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {row('Returns read', (s) => s.point_accounting.read)}
        {row('Outside domain', (s) => s.point_accounting.excluded_domain)}
        {row('Below DTM', (s) => s.point_accounting.negative_height)}
        {row('Invalid DTM', (s) => s.point_accounting.invalid_dtm)}
        {row('Nonfinite', (s) => s.point_accounting.nonfinite)}
        {row('Included returns', (s) => s.point_accounting.included)}
        {row('Included share', (s) => num((100 * s.point_accounting.included) / s.point_accounting.read, 2) + '%')}
        {row('Occupied cubes', (s) => s.occupied_voxels)}
        {row('Height bands', (s) => s.band_count)}
        {row('Valid XY cells', (s) => s.domain_cells.valid)}
        {row('Noise mask applied', (s) => (s.noise_mask_applied_to_counts ? 'Yes' : 'No'))}
      </tbody>
    </table>
  )
}

export function VoxelProfiles({ pair, data, children }: { pair: SurveyPair; data: Profiles; children: ReactNode }) {
  const [measure, setMeasure] = useDateChoice('measure', 'cubes')
  const [selected, select] = useDateChoice('level', 0)
  const [hideLowest, setHideLowest] = useDateChoice('hideLowest', false)
  const first = hideLowest && data.length > 1 ? 1 : 0
  const active = Math.min(data.length - 1, Math.max(first, selected))
  const values = data.sides.map((s) => s.bands[active])
  const [pre, post] = values
  const diff = pre && post ? post[measure] - pre[measure] : undefined
  const legend = MEASURES[measure]
  return (
    <>
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2 text-xs sm:px-4">
        {children}
        <div className="flex max-w-full flex-wrap items-center gap-2 md:ml-auto">
          <StyledSelect
            aria-label="Voxel profile measure"
            value={measure}
            className={SELECT + ' max-w-full touch:min-h-10'}
            onChange={(e) => setMeasure(e.target.value as Measure)}
          >
            {measures.map((m) => (
              <option value={m} key={m}>
                {MEASURES[m]}
              </option>
            ))}
          </StyledSelect>
          <Button
            variant={first ? 'secondary' : 'outline'}
            size="field"
            touchSize="default"
            className={ACTION}
            aria-pressed={!!first}
            disabled={data.length <= 1}
            onClick={() => setHideLowest(!hideLowest)}
          >
            Hide lowest band
          </Button>
        </div>
      </header>
      <div className="grid min-h-0 shrink-0 md:min-h-[550px] md:flex-1 md:grid-cols-[minmax(0,1fr)_325px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_365px]">
        <section
          aria-label="Vertical distribution"
          className="flex min-w-0 flex-col bg-[#0b1821] text-xs text-slate-200"
        >
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#102534] px-3 py-2 sm:px-4">
            <span className="font-semibold">Height above DTM</span>
            <StyledSelect
              aria-label="Selected voxel height band"
              value={active}
              className={SELECT + ' touch:min-h-10'}
              onChange={(e) => select(Number(e.target.value))}
            >
              {Array.from({ length: data.length - first }, (_, i) => data.length - 1 - i).map((i) => (
                <option key={i} value={i}>
                  {interval(i)}
                </option>
              ))}
            </StyledSelect>
          </div>
          <div className="grid shrink-0 grid-cols-2 gap-4 px-3 py-2 sm:px-5" role="status">
            {SIDES.map((i) => (
              <div key={i} className={i ? 'text-right' : ''}>
                <div className={'flex items-center gap-1.5 text-[11px] ' + (i ? 'justify-end' : '')}>
                  <span className="size-2.5 rounded-sm" style={{ background: COLORS[i] }} />
                  {pair.samples[i].record.date}
                </div>
                <strong className="text-lg font-medium tabular-nums text-white">
                  {label(values[i]?.[measure], measure)}
                </strong>
              </div>
            ))}
          </div>
          <ProfileChart data={data} first={first} active={active} measure={measure} select={select} />
          <div className="shrink-0 space-y-1 px-3 pb-3 pt-2 text-center text-[11px] text-slate-300">
            <strong className="text-xs text-white">{legend} per 0.5 m band</strong>
            <p>Each side starts at zero in the centre. Choose a band or use the arrow keys.</p>
          </div>
        </section>
        <aside
          aria-label="Profile values and totals"
          className="space-y-4 border-b px-3 py-3 text-xs md:overflow-auto md:border-l lg:px-4"
        >
          <table className="w-full text-right text-[11px] tabular-nums">
            <caption className="pb-2 text-left text-xs font-semibold">{interval(active)} above DTM</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left font-medium">
                  Selected band
                </th>
                {YEARS.map((year) => (
                  <th scope="col" key={year}>
                    {year}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {measures.map((key) => (
                <tr
                  key={key}
                  className={'border-t ' + (key === measure ? 'font-semibold text-teal-800 dark:text-teal-200' : '')}
                >
                  <th className="py-1 text-left font-normal" scope="row">
                    {key === 'share' ? 'Return share' : MEASURES[key]}
                  </th>
                  {values.map((band, i) => (
                    <td key={i} className="whitespace-nowrap pl-2">
                      {label(band?.[key], key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between gap-1 rounded-md bg-muted px-2 py-2 text-[11px]">
            <span>2025 − 2024 · {measure === 'share' ? 'Percentage points' : legend}</span>
            <strong className="whitespace-nowrap tabular-nums">
              {diff === undefined ? 'Unavailable' : label(diff, measure, true)}
            </strong>
          </div>
          <Accounting data={data} />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            The lowest band holds {label(data.sides[0].bands[0].share, 'share')} of included returns in 2024 and{' '}
            {label(data.sides[1].bands[0].share, 'share')} in 2025. Hiding it rescales the chart. Shares still use all
            included returns from each flight.
          </p>
        </aside>
      </div>
      <p className="shrink-0 border-b px-3 py-2 text-[11px] leading-relaxed text-muted-foreground sm:px-5">
        The full-run grids count 0.5 m cubes above each flight’s digital terrain model (DTM). Hatching marks heights
        outside a grid. Zero means no recorded cubes in a published band. Coverage of individual gaps is unknown.
        Sampling density and occlusion differ between flights. This comparison cannot establish tree loss or a thinning
        effect.
      </p>
    </>
  )
}
