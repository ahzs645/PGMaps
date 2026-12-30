import { useEffect, useRef } from 'react'
import { Slider } from '@/components/ui/slider'
import { metres, rise } from '../skiHill'
import { legend, pullText, SCALE, SHAPE_NAMES, type RibbonRow } from './ribbon'

/** A horizontal slice viewed looking downhill, at the true vertical scale. */
function CrossSection({ row }: { row: RibbonRow }) {
  const { sample, cuts } = row
  const scale = Math.min(
    116 / Math.max(1, sample.left + sample.right),
    25 / Math.max(1, ...cuts.map((p) => Math.abs(p.y - sample.y))),
  )
  const points = cuts.map(({ across, y }) => ({
    x: 64 + ((sample.left - sample.right) / 2 + across) * scale,
    y: 36 - (y - sample.y) * scale,
  }))
  const mid = points[(points.length - 1) / 2]
  return (
    <svg aria-hidden="true" viewBox="0 0 128 72" className="w-24 shrink-0">
      <path d="M4 36H124" stroke="currentColor" strokeDasharray="3 3" opacity="0.45" />
      {points.slice(1).map((p, i) => (
        <line
          key={i}
          x1={points[i].x}
          y1={points[i].y}
          x2={p.x}
          y2={p.y}
          stroke={cuts[i].colour}
          strokeWidth="5"
          strokeLinecap="round"
        />
      ))}
      <circle cx={mid.x} cy={mid.y - 5} r="4" fill="currentColor" />
      <g fill="currentColor" fontSize="12" fontWeight="600">
        <text x="4" y="68">
          L
        </text>
        <text x="114" y="68">
          R
        </text>
      </g>
    </svg>
  )
}

export function Reading({ row, compact = false }: { row: RibbonRow; compact?: boolean }) {
  const { sample } = row
  if (compact)
    return (
      <div className="flex items-center justify-center gap-2 px-2 py-1 text-xs tabular-nums" data-testid="fall-reading">
        <span className="text-muted-foreground">{rise(sample.at)}</span>
        <strong>{pullText(sample.pull)}</strong>
        <span>Pitch {Math.round(sample.pitch)}°</span>
      </div>
    )
  return (
    <div
      className="pointer-events-none flex items-center gap-3 rounded-lg border border-white/30 bg-slate-950/85 px-3 py-2 text-white shadow-md"
      data-testid="fall-reading"
    >
      <div className="min-w-24 space-y-0.5 tabular-nums">
        <div className="text-2xs font-medium text-slate-200">
          {SHAPE_NAMES[sample.shape]} · {rise(sample.at)}
        </div>
        <div className="text-lg font-semibold leading-tight">{pullText(sample.pull)}</div>
        <div className="text-xs">Pitch {Math.round(sample.pitch)}°</div>
      </div>
      <CrossSection row={row} />
    </div>
  )
}

/** Top edge is skier's left. One observation per column, smoothed to the width on screen. */
export function RunStrip({
  ribbon,
  index,
  compact,
  onSeek,
}: {
  ribbon: RibbonRow[]
  index: number
  compact: boolean
  onSeek: (index: number) => void
}) {
  const end = ribbon.length - 1
  const strip = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = strip.current?.getContext('2d')
    if (!ctx) return
    for (const [i, row] of ribbon.entries()) {
      row.cuts.forEach(({ colour }, j) => {
        ctx.fillStyle = colour
        ctx.fillRect(i, j, 1, 1)
      })
    }
  }, [ribbon])
  return (
    <div
      className={
        'shrink-0 border-t border-border bg-background ' + (compact ? 'space-y-1 px-2 py-1' : 'space-y-2 px-4 py-3')
      }
    >
      <div className="flex items-center justify-between gap-2 text-xs font-medium">
        <span>Skier’s left</span>
        <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 text-2xs text-muted-foreground">
          <span>{SCALE}°</span>
          <span className="h-2 max-w-56 flex-1 rounded-full border border-border" style={{ background: legend }} />
          <span>{SCALE}°</span>
        </div>
        <span>Skier’s right</span>
      </div>
      <div className="relative ml-3 rounded-md focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
        <div
          className="absolute -left-3 inset-y-0 flex flex-col justify-between text-2xs text-muted-foreground"
          aria-hidden="true"
        >
          <span>L</span>
          <span>R</span>
        </div>
        <canvas
          ref={strip}
          width={ribbon.length}
          height={11}
          className={'w-full rounded-md border border-border ' + (compact ? 'h-9' : 'h-12 md:h-16')}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -inset-y-1 w-1 -translate-x-1/2 rounded-sm border border-background bg-foreground shadow"
          style={{ left: (index / end) * 100 + '%' }}
        />
        <Slider
          aria-label="Position down this section"
          min={0}
          max={end}
          step={1}
          value={[Math.round(index)]}
          onValueChange={([value]) => onSeek(value)}
          formatValue={(value) => {
            const { at, pitch, pull } = ribbon[value].sample
            return rise(at) + ', pitch ' + Math.round(pitch) + '°, ' + pullText(pull)
          }}
          className="absolute inset-0 size-full cursor-crosshair opacity-0"
        />
      </div>
      <div className="ml-3 flex justify-between gap-1 text-2xs text-muted-foreground">
        <span>Top · 0 m</span>
        <span>Drag to inspect</span>
        <span>End · {metres(ribbon[end].sample.at)}</span>
      </div>
    </div>
  )
}
