import { memo, useState } from 'react'
import { SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { StyledSelect } from '@/components/ui/form-field'
import { SELECT } from '../../DisplayControls'
import { num } from '../../viewState'
import type { HeightBand } from './dateData'

export const SIDES = [0, 1] as const
export const YEARS = ['2024', '2025']
export const COLORS = ['#14b8a6', '#f59e0b']
export const interval = (b: HeightBand) => num(b.low) + ' to ' + (b.last ? '' : '< ') + num(b.high) + ' m'
function value(b: HeightBand, i: 0 | 1) {
  const percent = 100 * b.shares[i]
  return num(b.counts[i]) + ' (' + (percent > 0 && percent < 0.01 ? '< 0.01' : num(percent, 2)) + '%)'
}
type BinWidth = 1 | 2 | 5
export const Distribution = memo(function Distribution({
  bands,
  active,
  choose,
  step,
  setStep,
}: {
  bands: HeightBand[]
  active: number | null
  choose: (band: number | null) => void
  step: BinWidth
  setStep: (width: BinWidth) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const detail = bands[hover ?? active ?? -1]
  const top = 5 * Math.ceil(20 * Math.max(...bands.flatMap((b) => b.shares)))
  return (
    <section
      className="shrink-0 space-y-1.5 border-b px-3 py-2 text-xs sm:px-5"
      aria-label="Return height distribution"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="font-semibold">Sampled returns by height</h3>
        <span className="flex items-center gap-3">
          {SIDES.map((i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: COLORS[i] }} />
              {YEARS[i]}
            </span>
          ))}
        </span>
        <div className="flex items-center gap-2 sm:ml-auto">
          <StyledSelect
            aria-label="Height band width"
            className={SELECT + ' touch:min-h-10'}
            value={step}
            onChange={(e) => {
              setHover(null)
              setStep(Number(e.target.value) as BinWidth)
            }}
          >
            {[1, 2, 5].map((w) => (
              <option value={w} key={w}>
                {w} m bands
              </option>
            ))}
          </StyledSelect>
          <StyledSelect
            aria-label="Show a height band in both scenes"
            className={SELECT + ' touch:min-h-10'}
            value={active ?? 'all'}
            onChange={(e) => choose(e.target.value === 'all' ? null : Number(e.target.value))}
          >
            <option value="all">All heights</option>
            {bands.map((b, i) => (
              <option key={i} value={i}>
                {interval(b)}
              </option>
            ))}
          </StyledSelect>
        </div>
      </div>
      <SizedChart height={110}>
        {(width) => {
          const left = 38,
            right = 12,
            plot = width - left - right
          if (plot <= 0) return null
          const stride = plot / bands.length
          const every = Math.max(1, Math.ceil(30 / stride))
          const slot = Math.min(22, stride * 0.38)
          return (
            <div
              className="relative h-full"
              role="group"
              aria-label="Share of sampled returns. Select an interval to isolate it in both scenes."
            >
              <svg width={width} height={110} aria-hidden className="absolute inset-0 text-muted-foreground">
                {[0, 0.5, 1].map((f) => {
                  const y = 88 - 78 * f
                  return (
                    <g key={f}>
                      <line
                        x1={left}
                        x2={width - right}
                        y1={y}
                        y2={y}
                        stroke="currentColor"
                        strokeOpacity={f ? 0.2 : 0.5}
                        strokeDasharray={f ? '3,3' : undefined}
                      />
                      <text textAnchor="end" fill="currentColor" x={left - 5} y={y + 4} fontSize="10">
                        {num(top * f, 1)}%
                      </text>
                    </g>
                  )
                })}
                {bands.map(
                  (b, i) =>
                    i % every === 0 &&
                    bands.length - i >= every && (
                      <text key={i} fill="currentColor" textAnchor="middle" x={left + i * stride} y={104} fontSize="10">
                        {num(b.low)}
                      </text>
                    ),
                )}
                <text fill="currentColor" textAnchor="end" x={width - 1} y={104} fontSize="10">
                  {num(bands[bands.length - 1].high)} m
                </text>
              </svg>
              {bands.map((b, i) => (
                <button
                  type="button"
                  key={i}
                  aria-pressed={active === i}
                  className="absolute flex items-end justify-center gap-px rounded-t hover:bg-muted/60 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-teal-600 aria-pressed:bg-teal-100/70 dark:aria-pressed:bg-teal-950/70"
                  aria-label={interval(b) + '. 2024 ' + value(b, 0) + '. 2025 ' + value(b, 1)}
                  style={{ top: 10, left: left + i * stride, width: stride, height: 78 }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      choose(null)
                      setHover(null)
                      return
                    }
                    const to =
                      e.key === 'ArrowRight'
                        ? e.currentTarget.nextElementSibling
                        : e.key === 'ArrowLeft'
                          ? e.currentTarget.previousElementSibling
                          : null
                    if (to instanceof HTMLButtonElement) {
                      e.preventDefault()
                      to.focus()
                    }
                  }}
                  onClick={() => choose(i === active ? null : i)}
                >
                  {SIDES.map((j) => (
                    <span
                      aria-hidden
                      key={j}
                      className="pointer-events-none rounded-t-[2px]"
                      style={{
                        width: slot,
                        height: ((b.shares[j] * 100) / top) * 78,
                        background: COLORS[j],
                        opacity: active === null || active === i ? 1 : 0.42,
                      }}
                    />
                  ))}
                </button>
              ))}
            </div>
          )
        }}
      </SizedChart>
      <div
        role="status"
        className="flex min-h-5 flex-wrap items-center gap-x-4 text-[11px] tabular-nums text-muted-foreground"
      >
        {detail ? (
          <>
            <strong className="text-foreground">{interval(detail)}</strong>
            {SIDES.map((i) => (
              <span key={i}>
                <strong>{YEARS[i]}</strong> {value(detail, i)}
              </span>
            ))}
          </>
        ) : (
          <span>
            Select a band to isolate the same height range in both scenes. Shares use all loaded returns for each date.
          </span>
        )}
      </div>
    </section>
  )
})
