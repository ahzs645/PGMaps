import { useRef } from 'react'
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { ScrubNumberField } from '@pgmaps/geo-toolkit/ui'
import { Button } from '@/components/ui/button'
import { MapSwatch } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import type { StreetEditor } from './history'
import { bandMax, bandMin, cm, distance, number, shiftDivider, zones, type Zone } from './profile'

/** One undo step per drag. Pointer deltas always refer to the pre-drag widths. */
export function ZoneStrip({ profile, selected, select, edit, finish }: StreetEditor) {
  const drag = useRef<{ pointer: number; left: number; start: number; metresPerPixel: number; bands: Zone[] } | null>(
    null,
  )
  const { bands } = profile
  const { width, positions } = layoutStreetBands(bands)
  const current = bands[selected]
  if (!current) return null
  const category = zones[current.kind]
  const end = () => {
    if (!drag.current) return
    drag.current = null
    finish()
  }
  return (
    <div className="space-y-2 rounded-xl border bg-background/95 p-2 shadow-sm" onPointerCancelCapture={finish}>
      <div className="relative flex h-10 rounded-md" role="group" aria-label="Street zones from left to right">
        {bands.map((band, i) => {
          const { label, color } = zones[band.kind]
          const title = `${i + 1}. ${label} · ${distance(band.width)}`
          return (
            <button
              key={i}
              type="button"
              title={title}
              aria-label={title}
              aria-pressed={i === selected}
              onClick={() => select(i)}
              style={{ width: `${(band.width / width) * 100}%`, backgroundColor: color }}
              className={cn(
                'flex min-w-0 items-center justify-center overflow-hidden border-r border-white/50 text-xs font-semibold text-slate-950 first:rounded-l-md last-of-type:rounded-r-md',
                i === selected && 'outline outline-2 -outline-offset-2 outline-slate-900',
              )}
            >
              {band.width / width > 0.064 && <span className="rounded bg-white/75 px-1 tabular-nums">{i + 1}</span>}
            </button>
          )
        })}
        {bands.slice(0, -1).map((a, i) => {
          const b = bands[i + 1]
          if (a.locked || b.locked) return null
          const left = positions[i].end
          return (
            <div
              key={i}
              tabIndex={0}
              role="separator"
              aria-label={`Divider after zone ${i + 1}`}
              aria-orientation="vertical"
              aria-valuenow={cm(left)}
              aria-valuemin={cm(left - Math.min(a.width - bandMin, bandMax - b.width))}
              aria-valuemax={cm(left + Math.min(b.width - bandMin, bandMax - a.width))}
              aria-valuetext={distance(left)}
              title="Drag to trade width with the next zone"
              style={{ left: `${(left / width) * 100}%` }}
              className="absolute inset-y-0 z-[1] flex w-3 -translate-x-1/2 touch-none cursor-col-resize items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-ring"
              onPointerDown={(event) => {
                if (event.button || drag.current) return
                const px = event.currentTarget.parentElement!.getBoundingClientRect().width
                drag.current = {
                  pointer: event.pointerId,
                  left: i,
                  start: event.clientX,
                  metresPerPixel: width / px,
                  bands,
                }
                event.currentTarget.setPointerCapture(event.pointerId)
                select(i)
              }}
              onPointerMove={(event) => {
                const origin = drag.current
                if (!origin || origin.pointer !== event.pointerId || origin.left !== i) return
                const delta = Math.round((event.clientX - origin.start) * origin.metresPerPixel * 20) / 20
                const next = shiftDivider(origin.bands, i, delta)
                if (next[i].width !== a.width) edit({ bands: next }, i, true)
              }}
              onPointerUp={end}
              onPointerCancel={end}
              onLostPointerCapture={end}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const step = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.5 : 0.05)
                const next = shiftDivider(bands, i, step)
                if (next[i].width !== a.width) edit({ bands: next }, i)
              }}
            >
              <span className="h-4 w-1 rounded-full border border-white bg-white shadow ring-1 ring-black/25" />
            </div>
          )
        })}
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          className="px-1"
          aria-label="Previous zone"
          disabled={selected === 0}
          onClick={() => select(selected - 1)}
        >
          <ChevronLeft />
        </Button>
        <MapSwatch color={category.color} />
        <span className="min-w-0 flex-1 truncate text-xs font-medium">
          {selected + 1} · {category.label}
        </span>
        {current.locked && <Lock className="size-3.5" />}
        <ScrubNumberField
          key={selected}
          label="Adjust selected width"
          unit="m"
          value={current.width}
          format={number}
          step={0.05}
          min={bandMin}
          max={bandMax}
          disabled={current.locked}
          style={{ width: 90, height: 34 }}
          onChange={(width) =>
            edit({ bands: bands.map((b, i) => (i === selected ? { ...b, width: cm(width) } : b)) }, selected, true)
          }
          onCommit={finish}
        />
        <Button
          size="sm"
          variant="ghost"
          className="px-1"
          aria-label="Next zone"
          disabled={selected === bands.length - 1}
          onClick={() => select(selected + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  )
}
